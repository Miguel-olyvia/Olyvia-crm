/**
 * Controlo de Gestão · motor do «Analista de Gestão» na app.
 *
 * A maquete aprovada usava `window.claude.use(nome)` (claude.ai). Este objeto tem a mesma forma (`{ use(nome) }`) e é passado
 * em `opts.claude` a `arrancarMaquete`: a UI e as ferramentas da maquete ficam iguais, só muda quem responde.
 *   - sample     → Edge Function `controlo-gestao-ai` (Gemini). As ferramentas correm aqui, no browser, sobre o que o painel já calculou.
 *   - db         → registo do CEO (ações decididas, esboços aprovados, notas «lembra-te»), guardado no servidor por pessoa e empresa
 *                  (cg_an_memoria_ler/gravar, 07/12). Sem as funções na base: fica só em memória, nesta sessão do browser.
 *   - conversas  → conversas guardadas no servidor (cg_an_conversa_*), para reabrir. Sem as funções: null.
 *   - diaria     → a análise de hoje feita no servidor às 7h (cg_an_analise_hoje), para não a pedir outra vez. Sem rpc: null.
 *   - acoes      → acompanhamento do que o CEO decidiu fazer (cg_an_acao*, bloco 3). O Analista nunca executa nada. Sem rpc: null.
 *   - user       → id e primeiro nome da sessão da app.
 *   - downloads  → descarga no browser (Blob + <a download>).
 *   - dictation, tts → a voz do browser (voz.ts, 07/12): ditar a pergunta e ouvir a resposta. Sem suporte no browser: null
 *                  (a maquete esconde os botões). No Chrome/Edge o ditado usa o serviço de voz do browser.
 */
import { supabase } from "@/integrations/supabase/client";
import { criarDitado, criarLeitura } from "./voz";

/* ------------------------------------------------------------------ contrato da Edge Function controlo-gestao-ai */
export type ChamadaFerramenta = { id: string; name: string; args?: Record<string, unknown> };
export type MensagemIA =
  | { role: "user"; content: string }
  | { role: "assistant"; content?: string; calls?: ChamadaFerramenta[] }
  | { role: "tool"; id: string; name: string; result: unknown };
export type PedidoIA = {
  org: string;
  tier?: "quick" | "default" | "analise";
  sistema?: string;
  messages: MensagemIA[];
  tools: { name: string; description: string; parameters: unknown }[];
};
export type RespostaIA = { tipo: "texto"; text: string; truncated?: boolean } | { tipo: "ferramentas"; calls: ChamadaFerramenta[]; text?: string };

export const FUNCAO_IA = "controlo-gestao-ai";
export const MAX_VOLTAS = 8;
/** perguntas de análise, apresentações e explicação do módulo: a maquete pede mais voltas (até este teto) */
export const MAX_VOLTAS_ANALISE = 16;
export const MAX_MENSAGENS = 60;
export const MAX_FERRAMENTAS = 28; // 07/12 · ponto 5: 25 do painel (previsao_mes, simular_decisao, comparar) e folga
export const MAX_CONTEUDO = 4000;
export const MAX_RESULTADO = 30000;

/* ------------------------------------------------------------------ o que a maquete passa e espera */
type FerramentaMaquete = {
  name: string;
  description: string;
  inputSchema?: unknown;
  execute: (input: unknown, c: { signal?: AbortSignal }) => unknown;
};
type OpcoesSample = {
  tools?: FerramentaMaquete[];
  signal?: AbortSignal;
  modelTier?: string;
  voltas?: number;
  onText?: (e: { text: string }) => void;
};
type MensagemMaquete = { role: string; content: unknown };

export type Invocar = (nome: string, o: { body: unknown; signal?: AbortSignal }) => Promise<{ data: unknown; error: unknown }>;
type AuthSessao = { getSession: () => Promise<{ data: { session: { user: { id: string; user_metadata?: Record<string, unknown> | null; email?: string | null } } | null } }> };

/* ------------------------------------------------------------------ erros: código que a maquete trata em anErro / AN_FORA */
/** Erro do motor: `code` é o da maquete; `message` já em pt-PT (a maquete mostra-a); `detalhe` é o técnico. */
export class ErroAnalista extends Error {
  readonly analistaApp = true;
  constructor(
    message: string,
    readonly code: string,
    readonly detalhe?: string,
    readonly reason?: string,
    readonly text?: string,
  ) {
    super(message);
    this.name = "ErroAnalista";
  }
}

type CodigoFuncao = "sem_sessao" | "sem_permissao" | "sem_creditos" | "limite" | "modelo_indisponivel" | "pedido_invalido" | "ocupado";
const ERROS: Record<CodigoFuncao, { code: string; reason?: string; pt: string }> = {
  sem_sessao: { code: "session_expired", pt: "A sessão expirou: volta a entrar na Olyvia." },
  // not_granted está em AN_FORA: a maquete esconde o Analista
  sem_permissao: { code: "not_granted", pt: "Não tens permissão para usar o Analista de Gestão: fica escondido." },
  sem_creditos: { code: "rate_limited", reason: "usage_limit", pt: "Acabaram os créditos de IA da empresa. O Analista volta quando forem renovados; o ⌘K continua a responder." },
  limite: { code: "rate_limited", pt: "Muitos pedidos seguidos. Espera um pouco e volta a perguntar." },
  modelo_indisponivel: { code: "upstream_error", pt: "O modelo de IA (Gemini) está indisponível neste momento. Tenta daqui a pouco." },
  // base ocupada a confirmar o acesso: falha passageira (não esconde o Analista; a maquete mostra «Tentar de novo»)
  ocupado: { code: "upstream_error", pt: "A base de dados está ocupada e não consegui confirmar o teu acesso. Tenta de novo daqui a pouco." },
  pedido_invalido: { code: "invalid_request", pt: "O pedido ao Analista não foi aceite (conversa longa demais ou dados inválidos). Começa uma nova conversa (botão +)." },
};
const POR_ESTADO: Record<number, CodigoFuncao> = { 400: "pedido_invalido", 401: "sem_sessao", 402: "sem_creditos", 403: "sem_permissao", 429: "limite", 503: "modelo_indisponivel" };
const FALHA = "Falha de ligação ao Analista de Gestão. Tenta de novo.";

function erroDaFuncao(codigo: unknown, estado: number | undefined, erro: unknown, texto?: string): ErroAnalista {
  const c = (typeof codigo === "string" && codigo in ERROS ? codigo : estado != null ? POR_ESTADO[estado] : undefined) as CodigoFuncao | undefined;
  const detalhe = [estado != null ? `HTTP ${estado}` : null, typeof codigo === "string" ? codigo : null, typeof erro === "string" && erro ? erro : null].filter(Boolean).join(" · ") || undefined;
  if (!c) return new ErroAnalista(FALHA, "upstream_error", detalhe, undefined, texto);
  const m = ERROS[c];
  return new ErroAnalista(m.pt, m.code, detalhe, m.reason, texto);
}
const cancelado = (texto?: string) => new ErroAnalista("Parado.", "cancelled", undefined, undefined, texto);

/** Lê o erro do `functions.invoke` (FunctionsHttpError traz a Response em `context`). */
async function lerErroInvoke(error: unknown, texto?: string): Promise<ErroAnalista> {
  const e = error as { message?: string; context?: unknown } | null;
  const ctx = e?.context as { status?: number; clone?: () => Response; json?: () => Promise<unknown> } | undefined;
  const estado = typeof ctx?.status === "number" ? ctx.status : undefined;
  let corpo: { erro?: unknown; codigo?: unknown } | null = null;
  if (ctx && typeof ctx.json === "function") {
    try {
      corpo = (await (typeof ctx.clone === "function" ? ctx.clone() : (ctx as Response)).json()) as typeof corpo;
    } catch {
      corpo = null;
    }
  }
  return erroDaFuncao(corpo?.codigo, estado, corpo?.erro ?? e?.message, texto);
}

/* ------------------------------------------------------------------ utilitários */
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : JSON.stringify(v));
const cortar = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

/** O `result` de uma ferramenta vai no máximo com MAX_RESULTADO caracteres (corta-se aqui, antes de enviar). */
export function cortarResultado(r: unknown): unknown {
  let s: string;
  try {
    s = JSON.stringify(r === undefined ? null : r);
  } catch {
    s = String(r);
  }
  if (s.length <= MAX_RESULTADO) return JSON.parse(s);
  const nota = " … [resultado cortado: pede menos de cada vez]";
  return s.slice(0, MAX_RESULTADO - nota.length) + nota;
}

/**
 * Cabe nas MAX_MENSAGENS mensagens? Sai primeiro o histórico mais antigo (nunca a pergunta atual nem as voltas de ferramentas desta pergunta).
 * `nFixas` = mensagens de histórico + pergunta atual (a última delas). Devolve null se nem assim couber.
 */
function caber(msgs: MensagemIA[], nFixas: number): MensagemIA[] | null {
  if (msgs.length <= MAX_MENSAGENS) return msgs;
  const hist = msgs.slice(0, nFixas - 1), resto = msgs.slice(nFixas - 1);
  while (hist.length && hist.length + resto.length > MAX_MENSAGENS) hist.shift();
  while (hist.length && hist[0].role !== "user") hist.shift();
  const r = [...hist, ...resto];
  return r.length <= MAX_MENSAGENS ? r : null;
}

/** Espera pela promessa, mas solta logo se o pedido for parado. */
function abortavel<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  return new Promise<T>((ok, ko) => {
    const parar = () => ko(cancelado());
    if (signal.aborted) return parar();
    signal.addEventListener("abort", parar, { once: true });
    p.then(ok, ko).finally(() => signal.removeEventListener("abort", parar));
  });
}

/* ------------------------------------------------------------------ registo do CEO (db) e conversas — no servidor */
/**
 * As lições do Analista calculam-se a partir deste registo (anAprender na maquete). Desde 07/12 o registo vai para o servidor
 * (cg_analista_memoria, privado por pessoa e empresa, só pelas RPCs). O Map ao nível do módulo continua como cópia local:
 * serve de recuo quando as funções ainda não existem na base (PGRST202 / 42883) e sobrevive aos redesenhos ao vivo do painel.
 */
export type RegistoSessao = Map<string, string>;
const REGISTO_SESSAO: RegistoSessao = new Map();
export type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
const SEM_FUNCAO = new Set(["PGRST202", "42883"]);
type EstadoDb = { persistente: boolean | null };
const chaveDe = (id: string) => id.toLowerCase().replace(/[^a-z0-9_.-]/g, "_").slice(0, 64) || "analista";

function erroRpc(error: { code?: string; message?: string }) {
  const code = error.code === "54000" ? "quota_exceeded" : error.code || "erro";
  return Object.assign(new Error(error.message || "Falha a falar com o servidor."), { code });
}

function criarDb(registo: RegistoSessao, org: string, rpc: Rpc | null, estado: EstadoDb) {
  const remoto = () => !!rpc && estado.persistente !== false;
  return {
    collection(caminho: string) {
      return {
        doc(id: string) {
          const k = `${org}/${caminho}/${id}`;
          return {
            id,
            async get() {
              if (remoto()) {
                const { data, error } = await rpc!("cg_an_memoria_ler", { p_org: org, p_chave: chaveDe(id) });
                if (!error) {
                  estado.persistente = true;
                  if (data != null) registo.set(k, JSON.stringify(data));
                } else if (SEM_FUNCAO.has(error.code ?? "")) estado.persistente = false;
                else throw erroRpc(error);
              }
              const v = registo.get(k);
              return { id, exists: v !== undefined, data: () => (v === undefined ? undefined : JSON.parse(v)) };
            },
            async set(obj: unknown) {
              registo.set(k, JSON.stringify(obj ?? null));
              if (!remoto()) return;
              const { error } = await rpc!("cg_an_memoria_gravar", { p_org: org, p_chave: chaveDe(id), p_dados: obj ?? {} });
              if (!error) {
                estado.persistente = true;
                return;
              }
              if (SEM_FUNCAO.has(error.code ?? "")) {
                estado.persistente = false;
                return;
              }
              throw erroRpc(error);
            },
          };
        },
      };
    },
  };
}

export type ResumoConversa = { id: string; titulo: string; n: number; criado_em: string; atualizado_em: string };
function criarConversas(org: string, rpc: Rpc, estado: EstadoDb) {
  const chamar = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await rpc(fn, { p_org: org, ...args });
    if (error) {
      if (SEM_FUNCAO.has(error.code ?? "")) estado.persistente = false;
      throw erroRpc(error);
    }
    return data;
  };
  return {
    listar: async () => ((await chamar("cg_an_conversas_listar", {})) ?? []) as ResumoConversa[],
    ler: async (id: string) => (await chamar("cg_an_conversa_ler", { p_id: id })) as { id: string; titulo: string; mensagens: unknown[]; atualizado_em: string } | null,
    gravar: async ({ id, titulo, mensagens }: { id?: string | null; titulo: string; mensagens: unknown[] }) =>
      (await chamar("cg_an_conversa_gravar", { p_id: id ?? null, p_titulo: titulo, p_mensagens: mensagens })) as string,
    apagar: async (id: string) => !!(await chamar("cg_an_conversa_apagar", { p_id: id })),
  };
}

/** Acompanhamento (bloco 3): o que o CEO marcou «Vou tratar». Só a tabela do Controlo de Gestão; nenhum outro módulo. */
function criarAcoes(org: string, rpc: Rpc) {
  const chamar = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await rpc(fn, { p_org: org, ...args });
    if (error) throw erroRpc(error);
    return data;
  };
  return {
    listar: async () => ((await chamar("cg_an_acoes_listar", {})) ?? []) as Record<string, unknown>[],
    gravar: async (id: string | null, dados: Record<string, unknown>) => (await chamar("cg_an_acao_gravar", { p_id: id ?? null, p_dados: dados })) as string,
    apagar: async (id: string) => !!(await chamar("cg_an_acao_apagar", { p_id: id })),
  };
}

/* ------------------------------------------------------------------ descargas */
const TIPOS: Record<string, string> = {
  csv: "text/csv;charset=utf-8",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  json: "application/json",
  txt: "text/plain;charset=utf-8",
};
const nomeFicheiro = (s: unknown) =>
  ([...String(s ?? "")].map((ch) => (ch.charCodeAt(0) < 32 ? "-" : ch)).join("").replace(/[\\/:*?"<>|]+/g, "-").trim().slice(0, 120) || "ficheiro");

function criarDownloads() {
  return {
    async save({ filename, data }: { filename: string; data: Blob | string | ArrayBuffer | Uint8Array }) {
      const nome = nomeFicheiro(filename);
      const ext = (nome.split(".").pop() || "").toLowerCase();
      const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type: TIPOS[ext] || "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nome;
      a.rel = "noopener";
      a.style.display = "none";
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    },
  };
}

/* ------------------------------------------------------------------ sample: o ciclo modelo ↔ ferramentas */
function criarSample(org: string, invocar: Invocar) {
  async function pedir(corpo: PedidoIA, signal: AbortSignal | undefined, texto: string): Promise<RespostaIA> {
    let r: { data: unknown; error: unknown };
    try {
      r = await abortavel(invocar(FUNCAO_IA, { body: corpo, signal }), signal);
    } catch (e) {
      if (signal?.aborted || (e instanceof ErroAnalista && e.code === "cancelled")) throw cancelado(texto);
      throw new ErroAnalista(FALHA, "upstream_error", e instanceof Error ? e.message : String(e), undefined, texto);
    }
    if (signal?.aborted) throw cancelado(texto);
    if (r.error) throw await lerErroInvoke(r.error, texto);
    let d = r.data as Record<string, unknown> | string | null;
    if (typeof d === "string") {
      try {
        d = JSON.parse(d) as Record<string, unknown>;
      } catch {
        d = null;
      }
    }
    if (!d || typeof d !== "object") throw new ErroAnalista(FALHA, "upstream_error", "resposta vazia", undefined, texto);
    if (d.erro || d.codigo) throw erroDaFuncao(d.codigo, undefined, d.erro, texto);
    if (d.tipo === "texto") return { tipo: "texto", text: str(d.text), truncated: !!d.truncated };
    if (d.tipo === "ferramentas" && Array.isArray(d.calls) && d.calls.length)
      return { tipo: "ferramentas", calls: d.calls as ChamadaFerramenta[], text: typeof d.text === "string" ? d.text : undefined };
    throw new ErroAnalista(FALHA, "upstream_error", "resposta inesperada", undefined, texto);
  }

  const sample = async (input: MensagemMaquete[], o: OpcoesSample = {}): Promise<{ text: string; truncated: boolean }> => {
    const { signal, onText } = o;
    if (signal?.aborted) throw cancelado();
    // a primeira mensagem é a das regras do painel (anRegras): vai no campo «sistema»
    const [regras, ...resto] = Array.isArray(input) ? input : [];
    const sistema = regras ? str(regras.content) : undefined;
    const msgs: MensagemIA[] = resto.map((m) =>
      m.role === "assistant" ? { role: "assistant", content: cortar(str(m.content), MAX_CONTEUDO) } : { role: "user", content: cortar(str(m.content), MAX_CONTEUDO) },
    );
    const nFixas = msgs.length;
    const ferramentas = (o.tools ?? []).slice(0, MAX_FERRAMENTAS);
    const tools = ferramentas.map((t) => ({ name: t.name, description: str(t.description), parameters: t.inputSchema ?? { type: "object", properties: {} } }));
    const tier: "quick" | "default" | "analise" = o.modelTier === "quick" ? "quick" : o.modelTier === "analise" ? "analise" : "default";
    const voltas = Math.min(MAX_VOLTAS_ANALISE, Math.max(1, Math.floor(Number(o.voltas) || MAX_VOLTAS)));
    const textos: string[] = [];
    const fim = (text: string, truncated: boolean) => {
      onText?.({ text });
      return { text, truncated };
    };

    for (let volta = 1; volta <= voltas; volta++) {
      if (signal?.aborted) throw cancelado(textos.join("\n\n"));
      const messages = caber(msgs, nFixas);
      if (!messages) break; // a cadeia de ferramentas já não cabe nas MAX_MENSAGENS mensagens
      const r = await pedir({ org, tier, ...(sistema ? { sistema } : {}), messages, tools }, signal, textos.join("\n\n"));
      if (r.tipo === "texto") return fim(r.text, !!r.truncated);
      if (r.text) textos.push(r.text);
      if (volta === voltas) break; // não se corre o que já não vai ser lido
      // as calls voltam tal e qual vieram (id com a assinatura do Gemini incluído)
      msgs.push({ role: "assistant", ...(r.text ? { content: cortar(r.text, MAX_CONTEUDO) } : {}), calls: r.calls });
      for (const c of r.calls) {
        if (signal?.aborted) throw cancelado(textos.join("\n\n"));
        const t = ferramentas.find((f) => f.name === c.name);
        let result: unknown;
        // o Gemini pode pedir uma ferramenta que não está na lista: não se executa nada
        if (!t) result = { ok: false, erro: `Ferramenta desconhecida: ${c.name}` };
        else {
          try {
            result = await abortavel(Promise.resolve().then(() => t.execute(c.args ?? {}, { signal })), signal);
          } catch (e) {
            if (signal?.aborted) throw cancelado(textos.join("\n\n"));
            result = { erro: e instanceof Error ? e.message : "Erro na ferramenta." };
          }
        }
        // o id leva a assinatura do Gemini (cg_<aleatório>~<assinatura>, pode ter KB): vai EXATAMENTE igual, sem cortes
        msgs.push({ role: "tool", id: c.id, name: c.name, result: cortarResultado(result) });
      }
    }
    return fim(textos.join("\n\n"), true);
  };
  return Object.assign(sample, { limits: async () => ({ tools: { maxCount: MAX_FERRAMENTAS } }) });
}

/* ------------------------------------------------------------------ o objeto «window.claude» da app */
export type MotorApp = { use: (nome: string) => unknown; readonly notaRegisto: string };
const NOTA_SESSAO =
  "O registo (ações decididas, esboços aprovados e o que pediste para lembrar) só dura esta sessão do browser: o servidor ainda não tem onde o guardar, e ao recarregar a página começa do zero.";

export function criarMotorApp({
  org,
  invocar = (nome, o) => supabase.functions.invoke(nome, o as Parameters<typeof supabase.functions.invoke>[1]) as Promise<{ data: unknown; error: unknown }>,
  auth = supabase.auth as unknown as AuthSessao,
  registo = REGISTO_SESSAO,
  rpc = (fn, args) => supabase.rpc(fn as never, args as never) as unknown as ReturnType<Rpc>,
}: {
  org: string;
  invocar?: Invocar;
  auth?: AuthSessao;
  registo?: RegistoSessao;
  /** null = sem servidor (só memória da sessão) */
  rpc?: Rpc | null;
}): MotorApp {
  const estado: EstadoDb = { persistente: rpc ? null : false };
  const sessao = async () => (await auth.getSession()).data.session?.user ?? null;
  const capacidades: Record<string, unknown> = {
    sample: criarSample(org, invocar),
    db: criarDb(registo, org, rpc, estado),
    conversas: rpc ? criarConversas(org, rpc, estado) : null,
    acoes: rpc ? criarAcoes(org, rpc) : null,
    diaria: rpc
      ? {
          hoje: async () => {
            const { data, error } = await rpc("cg_an_analise_hoje", { p_org: org });
            if (error) throw erroRpc(error);
            return data ?? null;
          },
        }
      : null,
    user: {
      id: async () => (await sessao())?.id ?? null,
      nome: async () => {
        const u = await sessao(), m = u?.user_metadata ?? {};
        const n = [m.first_name, m.full_name, m.name, m.nome].find((x) => typeof x === "string" && x.trim()) as string | undefined;
        return n ? n.trim().split(/\s+/)[0] : null;
      },
    },
    downloads: criarDownloads(),
    // voz do browser (07/12): sem suporte, null e a maquete esconde o microfone e o «Ouvir»
    dictation: criarDitado(),
    tts: criarLeitura(),
  };
  return {
    use: (nome: string) => (nome in capacidades ? capacidades[nome] : null),
    // lido pela maquete depois da 1.ª leitura do registo: vazio quando ficou guardado no servidor
    get notaRegisto() {
      return estado.persistente === true ? "" : NOTA_SESSAO;
    },
  };
}
