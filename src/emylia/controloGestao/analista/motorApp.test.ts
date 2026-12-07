import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() }, auth: { getSession: vi.fn() } } }));

import { criarMotorApp, ErroAnalista, MAX_RESULTADO, MAX_VOLTAS, MAX_VOLTAS_ANALISE, type Invocar, type PedidoIA, type RespostaIA } from "./motorApp";

type Sample = ((input: { role: string; content: string }[], o?: Record<string, unknown>) => Promise<{ text: string; truncated: boolean }>) & {
  limits: () => Promise<{ tools: { maxCount: number } }>;
};

/** functions.invoke falso: devolve as respostas por ordem e guarda uma cópia de cada corpo enviado. */
function falso(respostas: (RespostaIA | { erroHttp: number; corpo: unknown } | ((corpo: PedidoIA) => RespostaIA))[]) {
  const corpos: PedidoIA[] = [];
  const invocar: Invocar = vi.fn(async (_nome, { body }) => {
    const corpo = JSON.parse(JSON.stringify(body)) as PedidoIA;
    corpos.push(corpo);
    const r = respostas[Math.min(corpos.length - 1, respostas.length - 1)];
    if (typeof r === "function") return { data: r(corpo), error: null };
    if ("erroHttp" in r) {
      const context = new Response(JSON.stringify(r.corpo), { status: r.erroHttp, headers: { "Content-Type": "application/json" } });
      return { data: null, error: Object.assign(new Error("Edge Function returned a non-2xx status code"), { name: "FunctionsHttpError", context }) };
    }
    return { data: r, error: null };
  });
  return { invocar, corpos };
}
const auth = { getSession: async () => ({ data: { session: { user: { id: "u-1", user_metadata: { full_name: "Rafael Gromicho" } } } } }) };
const motor = (invocar: Invocar, registo = new Map<string, string>()) => criarMotorApp({ org: "org-1", invocar, auth, registo, rpc: null });
const sampleDe = (m: ReturnType<typeof criarMotorApp>) => m.use("sample") as Sample;
const input = [
  { role: "user", content: "REGRAS DO PAINEL" },
  { role: "user", content: "pergunta antiga" },
  { role: "assistant", content: "resposta antiga" },
  { role: "user", content: "Como está a empresa hoje?" },
];
const ferramenta = (name: string, run: (i: unknown) => unknown = () => ({ ok: true })) => ({
  name,
  description: "d " + name,
  inputSchema: { type: "object", properties: { x: { type: "number" } } },
  execute: vi.fn(async (i: unknown) => run(i)),
});

describe("motorApp · sample", () => {
  it("limits: 24 ferramentas", async () => {
    expect(await sampleDe(motor(falso([]).invocar)).limits()).toEqual({ tools: { maxCount: 24 } });
  });

  it("(a) ciclo ferramentas → texto: regras no sistema, resultado como mensagem tool, onText uma vez", async () => {
    const { invocar, corpos } = falso([
      { tipo: "ferramentas", calls: [{ id: "c1", name: "resumo_empresa", args: { x: 1 } }] },
      { tipo: "texto", text: "**Bom.** Fonte: painel" },
    ]);
    const t = ferramenta("resumo_empresa", () => ({ margem: "38,1 %" }));
    const onText = vi.fn();
    const r = await sampleDe(motor(invocar))(input, { tools: [t], modelTier: "quick", onText });
    expect(r).toEqual({ text: "**Bom.** Fonte: painel", truncated: false });
    expect(onText).toHaveBeenCalledTimes(1);
    expect(onText).toHaveBeenCalledWith({ text: "**Bom.** Fonte: painel" });
    expect(t.execute).toHaveBeenCalledWith({ x: 1 }, expect.objectContaining({}));
    expect(corpos).toHaveLength(2);
    expect(corpos[0].org).toBe("org-1");
    expect(corpos[0].tier).toBe("quick");
    expect(corpos[0].sistema).toBe("REGRAS DO PAINEL");
    expect(corpos[0].messages).toEqual([
      { role: "user", content: "pergunta antiga" },
      { role: "assistant", content: "resposta antiga" },
      { role: "user", content: "Como está a empresa hoje?" },
    ]);
    expect(corpos[0].tools).toEqual([{ name: "resumo_empresa", description: "d resumo_empresa", parameters: { type: "object", properties: { x: { type: "number" } } } }]);
    expect(corpos[1].messages.slice(3)).toEqual([
      { role: "assistant", calls: [{ id: "c1", name: "resumo_empresa", args: { x: 1 } }] },
      { role: "tool", id: "c1", name: "resumo_empresa", result: { margem: "38,1 %" } },
    ]);
  });

  it("o id da call (com a assinatura do Gemini, KB) volta EXATAMENTE igual na mensagem assistant e na tool", async () => {
    const id = "cg_a1b2c3~" + "Zx9/+=".repeat(1200) + "~fim";
    const { invocar, corpos } = falso([{ tipo: "ferramentas", calls: [{ id, name: "obras", args: {} }] }, { tipo: "texto", text: "ok" }]);
    await sampleDe(motor(invocar))(input, { tools: [ferramenta("obras")] });
    const [asst, tool] = corpos[1].messages.slice(3) as unknown as [{ calls: { id: string }[] }, { id: string }];
    expect(asst.calls[0].id).toBe(id);
    expect(tool.id).toBe(id);
    expect(tool.id.length).toBe(id.length);
  });

  it("ferramenta que não existe na lista: não executa nada e devolve { ok:false, erro }", async () => {
    const { invocar, corpos } = falso([{ tipo: "ferramentas", calls: [{ id: "c9", name: "apagar_tudo", args: {} }] }, { tipo: "texto", text: "ok" }]);
    const t = ferramenta("obras");
    await sampleDe(motor(invocar))(input, { tools: [t] });
    expect(t.execute).not.toHaveBeenCalled();
    expect(corpos[1].messages[corpos[1].messages.length - 1]).toEqual({ role: "tool", id: "c9", name: "apagar_tudo", result: { ok: false, erro: "Ferramenta desconhecida: apagar_tudo" } });
  });

  it("erro de uma ferramenta vai como resultado e o ciclo continua; resultados grandes são cortados a MAX_RESULTADO", async () => {
    const { invocar, corpos } = falso([
      { tipo: "ferramentas", calls: [{ id: "a", name: "falha", args: {} }, { id: "b", name: "grande", args: {} }] },
      { tipo: "texto", text: "ok" },
    ]);
    await sampleDe(motor(invocar))(input, {
      tools: [ferramenta("falha", () => { throw new Error("rebentou"); }), ferramenta("grande", () => ({ l: "x".repeat(50000) }))],
    });
    const [ra, rb] = corpos[1].messages.slice(4) as { result: unknown }[];
    expect(ra.result).toEqual({ erro: "rebentou" });
    expect(typeof rb.result).toBe("string");
    expect((rb.result as string).length).toBeLessThanOrEqual(MAX_RESULTADO);
  });

  it("(b) 8 voltas sem texto final → devolve o texto que houver e truncated", async () => {
    const { invocar, corpos } = falso([{ tipo: "ferramentas", calls: [{ id: "c", name: "obras", args: {} }], text: "A ver…" }]);
    const t = ferramenta("obras");
    const onText = vi.fn();
    const r = await sampleDe(motor(invocar))(input, { tools: [t], onText });
    expect(corpos).toHaveLength(MAX_VOLTAS);
    expect(t.execute).toHaveBeenCalledTimes(MAX_VOLTAS - 1);
    expect(r.truncated).toBe(true);
    expect(r.text).toContain("A ver…");
    expect(onText).toHaveBeenCalledTimes(1);
    corpos.forEach((c) => expect(c.messages.length).toBeLessThanOrEqual(40));
  });

  it("modo análise: pede o tier «analise» e aceita mais voltas, até ao teto", async () => {
    const { invocar, corpos } = falso([{ tipo: "ferramentas", calls: [{ id: "c", name: "diagnostico", args: {} }] }]);
    const t = ferramenta("diagnostico");
    const r = await sampleDe(motor(invocar))(input, { tools: [t], modelTier: "analise", voltas: 99 });
    expect(corpos).toHaveLength(MAX_VOLTAS_ANALISE);
    expect(corpos.every((c) => c.tier === "analise")).toBe(true);
    expect(r.truncated).toBe(true);
  });

  it("voltas inválidas ficam nas 8 de sempre; tier desconhecido vai como default", async () => {
    const { invocar, corpos } = falso([{ tipo: "ferramentas", calls: [{ id: "c", name: "obras", args: {} }] }]);
    await sampleDe(motor(invocar))(input, { tools: [ferramenta("obras")], modelTier: "turbo", voltas: "x" });
    expect(corpos).toHaveLength(MAX_VOLTAS);
    expect(corpos[0].tier).toBe("default");
  });

  it.each([
    [402, "sem_creditos", "rate_limited", /créditos de IA/],
    [403, "sem_permissao", "not_granted", /permissão/],
    [429, "limite", "rate_limited", /Muitos pedidos/],
    [503, "modelo_indisponivel", "upstream_error", /Gemini/],
    [503, "ocupado", "upstream_error", /ocupada/],
    [401, "sem_sessao", "session_expired", /sessão expirou/],
  ])("(c) erro %i → mensagem pt-PT e código da maquete", async (status, codigo, code, msg) => {
    const { invocar } = falso([{ erroHttp: status, corpo: { erro: "detalhe do servidor", codigo } }]);
    const e = (await sampleDe(motor(invocar))(input, { tools: [] }).catch((x) => x)) as ErroAnalista;
    expect(e).toBeInstanceOf(ErroAnalista);
    expect(e.analistaApp).toBe(true);
    expect(e.code).toBe(code);
    expect(e.message).toMatch(msg);
    expect(e.message).not.toMatch(/Claude/);
    expect(e.detalhe).toContain(String(status));
    if (codigo === "sem_creditos") expect(e.reason).toBe("usage_limit");
  });

  it("(c) erro sem corpo JSON: mapeia pelo estado HTTP", async () => {
    const invocar: Invocar = async () => ({ data: null, error: Object.assign(new Error("x"), { context: new Response("boom", { status: 402 }) }) });
    const e = (await sampleDe(motor(invocar))(input, {}).catch((x) => x)) as ErroAnalista;
    expect(e.code).toBe("rate_limited");
    expect(e.message).toMatch(/créditos/);
  });

  it("(d) abort a meio do pedido → code cancelled, sem segunda volta", async () => {
    const ctl = new AbortController();
    const invocar = vi.fn<Invocar>(() => new Promise(() => {})); // nunca responde
    const p = sampleDe(motor(invocar))(input, { tools: [], signal: ctl.signal });
    ctl.abort();
    const e = (await p.catch((x) => x)) as ErroAnalista;
    expect(e.code).toBe("cancelled");
    expect(invocar).toHaveBeenCalledTimes(1);
  });

  it("(d) abort durante uma ferramenta → cancelled e não volta a pedir", async () => {
    const ctl = new AbortController();
    const { invocar, corpos } = falso([{ tipo: "ferramentas", calls: [{ id: "c", name: "lenta", args: {} }] }, { tipo: "texto", text: "não devia" }]);
    const t = ferramenta("lenta", () => { ctl.abort(); return new Promise(() => {}); });
    const e = (await sampleDe(motor(invocar))(input, { tools: [t], signal: ctl.signal }).catch((x) => x)) as ErroAnalista;
    expect(e.code).toBe("cancelled");
    expect(corpos).toHaveLength(1);
  });

  it("(d) já parado antes de começar: nem chama a função", async () => {
    const ctl = new AbortController();
    ctl.abort();
    const { invocar } = falso([{ tipo: "texto", text: "x" }]);
    await expect(sampleDe(motor(invocar))(input, { signal: ctl.signal })).rejects.toMatchObject({ code: "cancelled" });
    expect(invocar).not.toHaveBeenCalled();
  });
});

describe("motorApp · outras capacidades", () => {
  it("(e) db em memória: get/set pela API da maquete, cópias independentes, partilhado entre motores da sessão", async () => {
    const registo = new Map<string, string>();
    const db = motor(falso([]).invocar, registo).use("db") as {
      collection: (p: string) => { doc: (id: string) => { get: () => Promise<{ exists: boolean; data: () => unknown }>; set: (o: unknown) => Promise<void> } };
    };
    const ref = db.collection("data/users/u-1").doc("analista");
    expect((await ref.get()).exists).toBe(false);
    const corpo = { v: 1, acoes: [{ id: "a1", estado: "confirmada" }], esbocos: [] };
    await ref.set(corpo);
    corpo.acoes[0].estado = "mudado fora";
    const s = await ref.get();
    expect(s.exists).toBe(true);
    expect(s.data()).toEqual({ v: 1, acoes: [{ id: "a1", estado: "confirmada" }], esbocos: [] });
    // um motor novo (redesenho ao vivo do painel) lê o mesmo registo da sessão
    const db2 = motor(falso([]).invocar, registo).use("db") as typeof db;
    expect((await db2.collection("data/users/u-1").doc("analista").get()).data()).toEqual(s.data());
    // outro utilizador não vê
    expect((await db2.collection("data/users/u-2").doc("analista").get()).exists).toBe(false);
  });

  it("user: id e primeiro nome da sessão; voz indisponível; capacidades desconhecidas = null", async () => {
    const m = motor(falso([]).invocar);
    const us = m.use("user") as { id: () => Promise<string>; nome: () => Promise<string> };
    expect(await us.id()).toBe("u-1");
    expect(await us.nome()).toBe("Rafael");
    expect(m.use("dictation")).toBeNull();
    expect(m.use("tts")).toBeNull();
    expect(m.use("qualquer")).toBeNull();
    expect(m.notaRegisto).toMatch(/sessão/);
  });

  it("downloads: descarrega com <a download> e Blob", async () => {
    const criar = vi.fn(() => "blob:x"), revogar = vi.fn();
    Object.assign(URL, { createObjectURL: criar, revokeObjectURL: revogar });
    const clique = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const dl = motor(falso([]).invocar).use("downloads") as { save: (o: { filename: string; data: unknown }) => Promise<void> };
    await dl.save({ filename: "analista/2026:11.csv", data: "a;b" });
    expect(clique).toHaveBeenCalledTimes(1);
    const a = clique.mock.contexts[0] as HTMLAnchorElement;
    expect(a.download).toBe("analista-2026-11.csv");
    expect(criar).toHaveBeenCalledWith(expect.any(Blob));
    expect((criar.mock.calls[0] as unknown as [Blob])[0].type).toBe("text/csv;charset=utf-8");
    clique.mockRestore();
  });
});

describe("motorApp · registo e conversas no servidor (07/12)", () => {
  type Db = { collection: (p: string) => { doc: (id: string) => { get: () => Promise<{ exists: boolean; data: () => unknown }>; set: (o: unknown) => Promise<void> } } };
  const rpcFalso = (servidor: Record<string, (a: Record<string, unknown>) => { data?: unknown; error?: { code?: string; message?: string } }>) => {
    const chamadas: [string, Record<string, unknown>][] = [];
    const rpc = vi.fn(async (fn: string, a: Record<string, unknown>) => {
      chamadas.push([fn, a]);
      const h = servidor[fn];
      if (!h) return { data: null, error: { code: "PGRST202", message: "não existe" } };
      const r = h(a);
      return { data: r.data ?? null, error: r.error ?? null };
    });
    return { rpc, chamadas };
  };

  it("lê e grava o registo pelas RPCs, por empresa; a nota da sessão desaparece", async () => {
    let guardado: unknown = { v: 1, acoes: [{ id: "a1" }], esbocos: [], notas: [{ id: "n1", texto: "Curto." }] };
    const { rpc, chamadas } = rpcFalso({
      cg_an_memoria_ler: () => ({ data: guardado }),
      cg_an_memoria_gravar: (a) => { guardado = a.p_dados; return { data: "2026-12-07T10:00:00Z" }; },
    });
    const m = criarMotorApp({ org: "org-1", invocar: falso([]).invocar, auth, registo: new Map(), rpc });
    const ref = (m.use("db") as Db).collection("data/users/u-1").doc("analista");
    expect((await ref.get()).data()).toEqual(guardado);
    expect(chamadas[0]).toEqual(["cg_an_memoria_ler", { p_org: "org-1", p_chave: "analista" }]);
    expect(m.notaRegisto).toBe("");
    await ref.set({ v: 1, acoes: [], esbocos: [], notas: [] });
    expect(guardado).toEqual({ v: 1, acoes: [], esbocos: [], notas: [] });
  });

  it("sem as funções na base (PGRST202): fica em memória e avisa que é só da sessão", async () => {
    const { rpc } = rpcFalso({});
    const m = criarMotorApp({ org: "org-1", invocar: falso([]).invocar, auth, registo: new Map(), rpc });
    const ref = (m.use("db") as Db).collection("data/users/u-1").doc("analista");
    expect((await ref.get()).exists).toBe(false);
    await ref.set({ v: 1, acoes: [] });
    expect((await ref.get()).data()).toEqual({ v: 1, acoes: [] });
    expect(m.notaRegisto).toMatch(/sessão/);
    expect(rpc).toHaveBeenCalledTimes(1); // depois de saber que não existe, não volta a tentar
  });

  it("outro erro ao ler vai para a maquete; registo cheio vem como quota_exceeded", async () => {
    const { rpc } = rpcFalso({
      cg_an_memoria_ler: () => ({ error: { code: "42501", message: "Só para administradores" } }),
      cg_an_memoria_gravar: () => ({ error: { code: "54000", message: "passa de 256 KB" } }),
    });
    const ref = (criarMotorApp({ org: "org-1", invocar: falso([]).invocar, auth, registo: new Map(), rpc }).use("db") as Db).collection("data/users/u-1").doc("analista");
    await expect(ref.get()).rejects.toThrow("Só para administradores");
    await expect(ref.set({})).rejects.toMatchObject({ code: "quota_exceeded" });
  });

  it("conversas: listar, ler, gravar e apagar passam o org e os argumentos certos", async () => {
    const { rpc, chamadas } = rpcFalso({
      cg_an_conversas_listar: () => ({ data: [{ id: "c1", titulo: "T", n: 2 }] }),
      cg_an_conversa_ler: () => ({ data: { id: "c1", titulo: "T", mensagens: [] } }),
      cg_an_conversa_gravar: () => ({ data: "c1" }),
      cg_an_conversa_apagar: () => ({ data: true }),
    });
    const cv = criarMotorApp({ org: "org-1", invocar: falso([]).invocar, auth, registo: new Map(), rpc }).use("conversas") as {
      listar: () => Promise<unknown[]>; ler: (id: string) => Promise<unknown>; gravar: (o: object) => Promise<string>; apagar: (id: string) => Promise<boolean>;
    };
    expect(await cv.listar()).toHaveLength(1);
    expect(await cv.ler("c1")).toMatchObject({ id: "c1" });
    expect(await cv.gravar({ titulo: "T", mensagens: [{ role: "user", content: "a" }] })).toBe("c1");
    expect(await cv.apagar("c1")).toBe(true);
    expect(chamadas.map(([f, a]) => [f, a])).toEqual([
      ["cg_an_conversas_listar", { p_org: "org-1" }],
      ["cg_an_conversa_ler", { p_org: "org-1", p_id: "c1" }],
      ["cg_an_conversa_gravar", { p_org: "org-1", p_id: null, p_titulo: "T", p_mensagens: [{ role: "user", content: "a" }] }],
      ["cg_an_conversa_apagar", { p_org: "org-1", p_id: "c1" }],
    ]);
    expect(criarMotorApp({ org: "org-1", invocar: falso([]).invocar, auth, rpc: null }).use("conversas")).toBeNull();
  });

  it("acoes (bloco 3): listar, gravar e apagar só nas RPCs do acompanhamento do Controlo de Gestão", async () => {
    const { rpc, chamadas } = rpcFalso({
      cg_an_acoes_listar: () => ({ data: [{ id: "a1", estado: "a_tratar" }] }),
      cg_an_acao_gravar: () => ({ data: "a1" }),
      cg_an_acao_apagar: () => ({ data: true }),
    });
    const ac = criarMotorApp({ org: "org-1", invocar: falso([]).invocar, auth, registo: new Map(), rpc }).use("acoes") as {
      listar: () => Promise<unknown[]>; gravar: (id: string | null, d: object) => Promise<string>; apagar: (id: string) => Promise<boolean>;
    };
    expect(await ac.listar()).toHaveLength(1);
    expect(await ac.gravar(null, { tipo: "rever_margem", resumo: "x" })).toBe("a1");
    expect(await ac.gravar("a1", { estado: "feito" })).toBe("a1");
    expect(await ac.apagar("a1")).toBe(true);
    expect(chamadas.map(([f]) => f)).toEqual(["cg_an_acoes_listar", "cg_an_acao_gravar", "cg_an_acao_gravar", "cg_an_acao_apagar"]);
    expect(chamadas[1][1]).toEqual({ p_org: "org-1", p_id: null, p_dados: { tipo: "rever_margem", resumo: "x" } });
    expect(criarMotorApp({ org: "org-1", invocar: falso([]).invocar, auth, rpc: null }).use("acoes")).toBeNull();
  });
});
