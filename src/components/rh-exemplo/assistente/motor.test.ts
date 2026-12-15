import { describe, expect, it, vi } from "vitest";
import { criarMotorRh, cortarResultado, ErroAssistenteRh, escolherTier, MAX_RESULTADO, MAX_VOLTAS, type FerramentaRh, type Invocar, type PedidoRh } from "./motor";

type Resposta = Record<string, unknown> | { erroHttp: number; corpo: unknown } | ((c: PedidoRh) => Record<string, unknown>);

/** functions.invoke falso: devolve as respostas por ordem e guarda uma cópia de cada corpo enviado. */
function falso(respostas: Resposta[]) {
  const corpos: PedidoRh[] = [];
  const nomes: string[] = [];
  const invocar: Invocar = vi.fn(async (nome, { body }) => {
    nomes.push(nome);
    const corpo = JSON.parse(JSON.stringify(body)) as PedidoRh;
    corpos.push(corpo);
    const r = respostas[Math.min(corpos.length - 1, respostas.length - 1)];
    if (typeof r === "function") return { data: r(corpo), error: null };
    if ("erroHttp" in r) {
      const context = new Response(JSON.stringify(r.corpo), { status: r.erroHttp as number, headers: { "Content-Type": "application/json" } });
      return { data: null, error: Object.assign(new Error("Edge Function returned a non-2xx status code"), { name: "FunctionsHttpError", context }) };
    }
    return { data: r, error: null };
  });
  return { invocar, corpos, nomes };
}

const ferramenta = (name: string, run: (a: Record<string, unknown>) => unknown = () => ({ ok: true })): FerramentaRh & { executar: ReturnType<typeof vi.fn> } => ({
  name,
  description: `d ${name}`,
  parameters: { type: "object", properties: {} },
  fonte: `fonte_${name}`,
  executar: vi.fn(async (a: Record<string, unknown>) => run(a)),
});

const base = { sistema: "INSTRUÇÕES", historico: [], pergunta: "Quem está fora hoje?" };

describe("motor do Assistente do RH", () => {
  it("chama a Edge rh-assistente-ai com o contrato do CG (org, tier, sistema, messages, tools) e as flags", async () => {
    const { invocar, corpos, nomes } = falso([{ tipo: "texto", text: "Ninguém." }]);
    const r = await criarMotorRh({ org: "org-1", invocar }).perguntar({
      ...base,
      historico: [
        { role: "assistant", content: "sem pergunta antes: sai" },
        { role: "user", content: "antes" },
        { role: "assistant", content: "resposta" },
      ],
      ferramentas: [ferramenta("fora_no_periodo")],
      flags: { pode_custos: false, pode_ausencias: true },
      tier: "quick",
    });
    expect(r).toEqual({ texto: "Ninguém.", truncado: false, fontes: [] });
    expect(nomes).toEqual(["rh-assistente-ai"]);
    expect(corpos[0]).toEqual({
      org: "org-1",
      tier: "quick",
      sistema: "INSTRUÇÕES",
      messages: [
        { role: "user", content: "antes" },
        { role: "assistant", content: "resposta" },
        { role: "user", content: "Quem está fora hoje?" },
      ],
      tools: [{ name: "fora_no_periodo", description: "d fora_no_periodo", parameters: { type: "object", properties: {} } }],
      flags: { pode_custos: false, pode_ausencias: true },
    });
  });

  it("voltas de ferramentas: corre as pedidas (em paralelo), devolve o id «rh_…» tal e qual e junta as fontes", async () => {
    const id1 = "rh_0123456789abcdef.1.1700000000000.mac~" + "Zx9/+=".repeat(300);
    const { invocar, corpos } = falso([
      { tipo: "ferramentas", calls: [{ id: id1, name: "a", args: { de: "2026-12-21" } }, { id: "rh_b.1.2.mac", name: "b", args: {} }] },
      { tipo: "texto", text: "Pronto." },
    ]);
    const a = ferramenta("a", () => ({ n: 1 }));
    const b = ferramenta("b", () => ({ n: 2 }));
    const eventos: string[] = [];
    const r = await criarMotorRh({ org: "org-1", invocar }).perguntar({ ...base, ferramentas: [a, b], aoUsarFerramenta: (e) => eventos.push(`${e.nome}:${e.estado}`) });
    expect(r).toEqual({ texto: "Pronto.", truncado: false, fontes: ["fonte_a", "fonte_b"] });
    expect(a.executar).toHaveBeenCalledWith({ de: "2026-12-21" }, expect.anything());
    expect(corpos[1].messages.slice(1)).toEqual([
      { role: "assistant", calls: [{ id: id1, name: "a", args: { de: "2026-12-21" } }, { id: "rh_b.1.2.mac", name: "b", args: {} }] },
      { role: "tool", id: id1, name: "a", result: { n: 1 } },
      { role: "tool", id: "rh_b.1.2.mac", name: "b", result: { n: 2 } },
    ]);
    expect(eventos).toEqual(expect.arrayContaining(["a:a_ler", "a:lida", "b:a_ler", "b:lida"]));
  });

  it("ferramenta desconhecida não corre nada; uma que falha devolve { erro } ao modelo", async () => {
    const { invocar, corpos } = falso([
      { tipo: "ferramentas", calls: [{ id: "rh_1", name: "aprovar_ferias", args: {} }, { id: "rh_2", name: "x", args: {} }] },
      { tipo: "texto", text: "ok" },
    ]);
    const x = ferramenta("x", () => {
      throw new Error("leitura falhou");
    });
    await criarMotorRh({ org: "o", invocar }).perguntar({ ...base, ferramentas: [x] });
    const tools = corpos[1].messages.filter((m) => m.role === "tool") as { result: unknown }[];
    expect(tools[0].result).toEqual({ erro: "Ferramenta desconhecida: aprovar_ferias" });
    expect(tools[1].result).toEqual({ erro: "leitura falhou" });
  });

  it("S8: voltas esgotadas dão o erro voltas_esgotadas (não «cortada pelo tamanho»), com o texto que já tinha", async () => {
    const { invocar, corpos } = falso([{ tipo: "ferramentas", calls: [{ id: "rh_1", name: "a", args: {} }], text: "a ver" }]);
    const e = await criarMotorRh({ org: "o", invocar }).perguntar({ ...base, ferramentas: [ferramenta("a")] }).catch((x) => x);
    expect(corpos).toHaveLength(MAX_VOLTAS);
    expect(e).toBeInstanceOf(ErroAssistenteRh);
    expect(e.code).toBe("voltas_esgotadas");
    expect(e.textoParcial).toContain("a ver");
  });

  it.each([
    [401, "sem_sessao", "sem_sessao"],
    [403, "sem_permissao", "sem_permissao"],
    [402, "sem_creditos", "sem_creditos"],
    [429, "limite", "limite"],
    [503, "ocupado", "ocupado"],
    [503, "modelo_indisponivel", "modelo_indisponivel"],
    [400, "pedido_invalido", "pedido_invalido"],
  ])("HTTP %i (%s) → erro %s", async (estado, codigo, esperado) => {
    const { invocar } = falso([{ erroHttp: estado, corpo: { erro: "x", codigo } }]);
    await expect(criarMotorRh({ org: "o", invocar }).perguntar({ ...base, ferramentas: [] })).rejects.toMatchObject({ code: esperado });
  });

  it("sem código no corpo, decide pelo estado HTTP; rede em baixo = falha", async () => {
    const { invocar } = falso([{ erroHttp: 429, corpo: {} }]);
    await expect(criarMotorRh({ org: "o", invocar }).perguntar({ ...base, ferramentas: [] })).rejects.toMatchObject({ code: "limite" });
    const caiu: Invocar = async () => {
      throw new Error("Failed to fetch");
    };
    await expect(criarMotorRh({ org: "o", invocar: caiu }).perguntar({ ...base, ferramentas: [] })).rejects.toMatchObject({ code: "falha" });
  });

  it("créditos acabados a meio: o texto já escrito vem no erro", async () => {
    const { invocar } = falso([
      { tipo: "ferramentas", calls: [{ id: "rh_1", name: "a", args: {} }], text: "Parte 1" },
      { erroHttp: 402, corpo: { erro: "sem créditos", codigo: "sem_creditos" } },
    ]);
    const e = await criarMotorRh({ org: "o", invocar }).perguntar({ ...base, ferramentas: [ferramenta("a")] }).catch((x) => x);
    expect(e).toBeInstanceOf(ErroAssistenteRh);
    expect(e.code).toBe("sem_creditos");
    expect(e.textoParcial).toBe("Parte 1");
  });

  it("parar: o pedido em curso acaba com «cancelado»", async () => {
    const ctl = new AbortController();
    const invocar: Invocar = () => new Promise(() => undefined);
    const p = criarMotorRh({ org: "o", invocar }).perguntar({ ...base, ferramentas: [], signal: ctl.signal });
    ctl.abort();
    await expect(p).rejects.toMatchObject({ code: "cancelado" });
  });

  it("corta resultados grandes e escolhe o tier pela pergunta", () => {
    const grande = cortarResultado({ x: "a".repeat(MAX_RESULTADO * 2) });
    expect(typeof grande).toBe("string");
    expect((grande as string).length).toBe(MAX_RESULTADO);
    expect(escolherTier("Onde vejo os contratos?")).toBe("quick");
    expect(escolherTier("Porque é que as faltas subiram?")).toBe("analise");
    expect(escolherTier("Quem está de férias na próxima semana?")).toBe("default");
  });
});
