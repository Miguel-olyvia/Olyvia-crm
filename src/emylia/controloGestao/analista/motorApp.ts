/**
 * Controlo de Gestão · motor do «Analista de Gestão» na app.
 *
 * A maquete aprovada usava `window.claude.use(nome)` (claude.ai). Este objeto tem a mesma forma (`{ use(nome) }`) e é passado
 * em `opts.claude` a `arrancarMaquete`: a UI e as ferramentas da maquete ficam iguais, só muda quem responde.
 *   - sample     → Edge Function `controlo-gestao-ai` (Gemini). As ferramentas correm aqui, no browser, sobre o que o painel já calculou.
 *   - db         → registo do CEO (ações confirmadas/recusadas/desfeitas, esboços aprovados) SÓ EM MEMÓRIA, nesta sessão do browser.
 *   - user       → id e primeiro nome da sessão da app.
 *   - downloads  → descarga no browser (Blob + <a download>).
 *   - dictation, tts → indisponíveis nesta fase (null): a maquete esconde os botões de voz.
 */
import { supabase } from "@/integrations/supabase/client";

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
export const MAX_FERRAMENTAS = 20;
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

/* ------------------------------------------------------------------ registo do CEO (db) — só em memória */
/**
 * NOTA: as lições do Analista calculam-se a partir deste registo (anAprender na maquete). Nesta fase o registo é só da sessão:
 * vive em memória (Map ao nível do módulo, chave = caminho da maquete «data/users/<uid>/analista») e perde-se ao recarregar a página.
 * Decisão do utilizador: nada guardado no servidor. Sobrevive aos redesenhos ao vivo do painel e à troca de separador da app.
 */
export type RegistoSessao = Map<string, string>;
const REGISTO_SESSAO: RegistoSessao = new Map();

function criarDb(registo: RegistoSessao) {
  return {
    collection(caminho: string) {
      return {
        doc(id: string) {
          const k = `${caminho}/${id}`;
          return {
            id,
            async get() {
              const v = registo.get(k);
              return { id, exists: v !== undefined, data: () => (v === undefined ? undefined : JSON.parse(v)) };
            },
            async set(obj: unknown) {
              registo.set(k, JSON.stringify(obj ?? null));
            },
          };
        },
      };
    },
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
export type MotorApp = { use: (nome: string) => unknown; notaRegisto: string };

export function criarMotorApp({
  org,
  invocar = (nome, o) => supabase.functions.invoke(nome, o as Parameters<typeof supabase.functions.invoke>[1]) as Promise<{ data: unknown; error: unknown }>,
  auth = supabase.auth as unknown as AuthSessao,
  registo = REGISTO_SESSAO,
}: {
  org: string;
  invocar?: Invocar;
  auth?: AuthSessao;
  registo?: RegistoSessao;
}): MotorApp {
  const sessao = async () => (await auth.getSession()).data.session?.user ?? null;
  const capacidades: Record<string, unknown> = {
    sample: criarSample(org, invocar),
    db: criarDb(registo),
    user: {
      id: async () => (await sessao())?.id ?? null,
      nome: async () => {
        const u = await sessao(), m = u?.user_metadata ?? {};
        const n = [m.first_name, m.full_name, m.name, m.nome].find((x) => typeof x === "string" && x.trim()) as string | undefined;
        return n ? n.trim().split(/\s+/)[0] : null;
      },
    },
    downloads: criarDownloads(),
    // voz: indisponível nesta fase (a maquete deixa o microfone escondido e não mostra «Ouvir»)
    dictation: null,
    tts: null,
  };
  return {
    use: (nome: string) => (nome in capacidades ? capacidades[nome] : null),
    notaRegisto: "Nesta fase o registo (ações decididas e esboços aprovados) só dura esta sessão do browser: nada é guardado no servidor, e ao recarregar a página começa do zero.",
  };
}
