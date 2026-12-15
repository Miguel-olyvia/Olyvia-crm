/**
 * Assistente do RH · o motor: o ciclo pergunta → modelo → ferramentas → modelo, contra a Edge Function `rh-assistente-ai`.
 *
 * O MESMO CONTRATO DO ANALISTA DO CG
 * ----------------------------------
 * A Edge `rh-assistente-ai` tem o contrato HTTP da `controlo-gestao-ai`: os tipos vêm de lá (`motorApp.ts`, só tipos, para
 * um não divergir do outro sem o `tsc` o dizer). O ciclo é o do `criarSample` do Analista (voltas, tiers, erros, cortes,
 * histórico que sai primeiro quando não cabe), copiado para aqui porque lá não é exportável sem mexer no Controlo de Gestão.
 * Diferenças: as ferramentas de uma volta correm em paralelo (são leituras independentes) e os erros saem por código (o
 * ecrã traduz), em vez de frases do Analista.
 *
 * NUNCA EXECUTA NADA
 * ------------------
 * As ferramentas só leem. Uma ferramenta que o modelo pede e não está na lista não corre: volta `{ erro }`.
 * Puro: sem Supabase nem React (quem chama dá o `invocar`).
 */
import type { ChamadaFerramenta, MensagemIA, PedidoIA, RespostaIA } from "@/emylia/controloGestao/analista/motorApp";

export type { ChamadaFerramenta, MensagemIA, PedidoIA, RespostaIA };

export const FUNCAO_ASSISTENTE = "rh-assistente-ai";
export const MAX_VOLTAS = 8;
export const MAX_VOLTAS_ANALISE = 16;
export const MAX_MENSAGENS = 60;
export const MAX_FERRAMENTAS = 28;
export const MAX_CONTEUDO = 4000;
export const MAX_RESULTADO = 30000;
/** Quantas trocas anteriores (pergunta + resposta) vão com cada pergunta. */
export const MAX_HISTORICO = 10;

export type Tier = "quick" | "default" | "analise";

/**
 * O único acrescento do RH ao contrato do CG: o que o ecrã sabe das permissões de quem pergunta (só booleanos; uma chave
 * desconhecida dá 400 na Edge). Só ajusta o tom e os ecrãs sugeridos: a segurança real é a RLS das ferramentas.
 */
export interface FlagsRh {
  pode_custos?: boolean;
  pode_ausencias?: boolean;
  pode_assiduidade?: boolean;
  pode_contratos?: boolean;
  pode_processamento?: boolean;
  pode_admissoes?: boolean;
  pode_denuncias?: boolean;
}
export type PedidoRh = PedidoIA & { flags?: FlagsRh };
export type Invocar = (nome: string, o: { body: unknown; signal?: AbortSignal }) => Promise<{ data: unknown; error: unknown }>;

/** Uma ferramenta de leitura: a declaração (JSON schema) que vai à Edge e a execução, que corre aqui no browser. */
export interface FerramentaRh {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  /** O que a ferramenta lê, para o chip «Leu: …» por baixo da resposta. */
  fonte: string;
  executar: (args: Record<string, unknown>, c: { signal?: AbortSignal }) => unknown;
}

export type CodigoErroRh =
  | "sem_sessao"
  | "sem_permissao"
  | "sem_creditos"
  | "limite"
  | "modelo_indisponivel"
  | "ocupado"
  | "pedido_invalido"
  | "falha"
  | "cancelado"
  /** O modelo pediu ferramentas em todas as voltas permitidas sem chegar a uma resposta (não é corte por tamanho). */
  | "voltas_esgotadas";

const CODIGOS_DA_FUNCAO: ReadonlySet<string> = new Set(["sem_sessao", "sem_permissao", "sem_creditos", "limite", "modelo_indisponivel", "ocupado", "pedido_invalido"]);
const POR_ESTADO: Record<number, CodigoErroRh> = { 400: "pedido_invalido", 401: "sem_sessao", 402: "sem_creditos", 403: "sem_permissao", 429: "limite", 503: "modelo_indisponivel" };

/** Erro do motor: `code` diz o que aconteceu (o ecrã traduz); `textoParcial` é o que o modelo já tinha escrito. */
export class ErroAssistenteRh extends Error {
  constructor(
    readonly code: CodigoErroRh,
    readonly detalhe?: string,
    readonly textoParcial?: string,
  ) {
    super(code);
    this.name = "ErroAssistenteRh";
  }
}

function erroDaFuncao(codigo: unknown, estado: number | undefined, erro: unknown, texto?: string): ErroAssistenteRh {
  const c: CodigoErroRh =
    typeof codigo === "string" && CODIGOS_DA_FUNCAO.has(codigo) ? (codigo as CodigoErroRh) : estado != null ? (POR_ESTADO[estado] ?? "falha") : "falha";
  const detalhe = [estado != null ? `HTTP ${estado}` : null, typeof codigo === "string" ? codigo : null, typeof erro === "string" && erro ? erro : null].filter(Boolean).join(" · ") || undefined;
  return new ErroAssistenteRh(c, detalhe, texto);
}

const cancelado = (texto?: string) => new ErroAssistenteRh("cancelado", undefined, texto);

/** Lê o erro do `functions.invoke` (o FunctionsHttpError traz a Response em `context`). */
async function lerErroInvoke(error: unknown, texto?: string): Promise<ErroAssistenteRh> {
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

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : JSON.stringify(v));
const cortar = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

/** O resultado de uma ferramenta vai no máximo com MAX_RESULTADO caracteres (corta-se aqui, antes de enviar). */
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

/** Cabe nas MAX_MENSAGENS? Sai primeiro o histórico mais antigo (nunca a pergunta atual nem as voltas desta pergunta). */
function caber(msgs: MensagemIA[], nFixas: number): MensagemIA[] | null {
  if (msgs.length <= MAX_MENSAGENS) return msgs;
  const hist = msgs.slice(0, nFixas - 1);
  const resto = msgs.slice(nFixas - 1);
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

/** Navegar é rápido; «porquê», «compara», «analisa» pedem o modelo de análise e mais voltas; o resto é o normal. */
export function escolherTier(pergunta: string): Tier {
  const q = pergunta.trim();
  if (/^(abre|abrir|vai para|leva-me|onde (vejo|est[aá]|fica|trato|fa[cç]o))/i.test(q)) return "quick";
  if (/porqu|explica|analis|compar|causa|tend[eê]ncia|prioridad|o que (devo|fazer|decidir)|recomend|a fundo|ao detalhe/i.test(q)) return "analise";
  return "default";
}

export interface Troca {
  role: "user" | "assistant";
  content: string;
}

export interface PedidoPergunta {
  /** As instruções do ecrã (vão no campo `sistema`, subordinadas às regras fixas da Edge). */
  sistema: string;
  /** As trocas anteriores desta conversa (só texto). */
  historico: readonly Troca[];
  pergunta: string;
  ferramentas: readonly FerramentaRh[];
  /** As permissões reais de quem pergunta (campo `flags` da Edge). */
  flags?: FlagsRh;
  tier?: Tier;
  voltas?: number;
  signal?: AbortSignal;
  /** Avisa quando uma ferramenta começa e acaba (para os passos e o «Leu: …»). */
  aoUsarFerramenta?: (e: { nome: string; fonte: string; estado: "a_ler" | "lida" | "erro" }) => void;
}

export interface RespostaPergunta {
  texto: string;
  truncado: boolean;
  /** As fontes das ferramentas que correram, sem repetidos, pela ordem em que correram. */
  fontes: string[];
}

export interface MotorRh {
  perguntar: (p: PedidoPergunta) => Promise<RespostaPergunta>;
}

export function criarMotorRh({ org, invocar, funcao = FUNCAO_ASSISTENTE }: { org: string; invocar: Invocar; funcao?: string }): MotorRh {
  async function pedir(corpo: PedidoRh, signal: AbortSignal | undefined, texto: string): Promise<RespostaIA> {
    let r: { data: unknown; error: unknown };
    try {
      r = await abortavel(invocar(funcao, { body: corpo, signal }), signal);
    } catch (e) {
      if (signal?.aborted || (e instanceof ErroAssistenteRh && e.code === "cancelado")) throw cancelado(texto);
      throw new ErroAssistenteRh("falha", e instanceof Error ? e.message : String(e), texto);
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
    if (!d || typeof d !== "object") throw new ErroAssistenteRh("falha", "resposta vazia", texto);
    if (d.erro || d.codigo) throw erroDaFuncao(d.codigo, undefined, d.erro, texto);
    if (d.tipo === "texto") return { tipo: "texto", text: str(d.text), truncated: !!d.truncated };
    if (d.tipo === "ferramentas" && Array.isArray(d.calls) && d.calls.length) {
      return { tipo: "ferramentas", calls: d.calls as ChamadaFerramenta[], text: typeof d.text === "string" ? d.text : undefined };
    }
    throw new ErroAssistenteRh("falha", "resposta inesperada", texto);
  }

  async function perguntar(p: PedidoPergunta): Promise<RespostaPergunta> {
    const { signal, aoUsarFerramenta } = p;
    if (signal?.aborted) throw cancelado();
    const msgs: MensagemIA[] = [
      ...p.historico
        .slice(-MAX_HISTORICO * 2)
        .filter((m) => str(m.content).trim() !== "")
        .map((m): MensagemIA => ({ role: m.role, content: cortar(str(m.content), MAX_CONTEUDO) })),
      { role: "user", content: cortar(p.pergunta, MAX_CONTEUDO) },
    ];
    // O histórico tem de começar por uma pergunta (o Gemini não aceita uma conversa que começa pela resposta).
    while (msgs.length > 1 && msgs[0].role !== "user") msgs.shift();
    const nFixas = msgs.length;
    const ferramentas = p.ferramentas.slice(0, MAX_FERRAMENTAS);
    const tools = ferramentas.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
    const tier: Tier = p.tier ?? "default";
    const voltas = Math.min(MAX_VOLTAS_ANALISE, Math.max(1, Math.floor(Number(p.voltas) || (tier === "analise" ? MAX_VOLTAS_ANALISE : MAX_VOLTAS))));
    const textos: string[] = [];
    const fontes: string[] = [];
    const sistema = p.sistema.trim();

    for (let volta = 1; volta <= voltas; volta++) {
      if (signal?.aborted) throw cancelado(textos.join("\n\n"));
      const messages = caber(msgs, nFixas);
      if (!messages) break;
      const r = await pedir({ org, tier, ...(sistema ? { sistema } : {}), messages, tools, ...(p.flags ? { flags: p.flags } : {}) }, signal, textos.join("\n\n"));
      if (r.tipo === "texto") return { texto: r.text, truncado: !!r.truncated, fontes };
      if (r.text) textos.push(r.text);
      if (volta === voltas) break; // não se corre o que já não vai ser lido
      // As calls voltam tal e qual vieram: o id («rh_…», opaco) leva o selo da Edge e a assinatura do Gemini.
      msgs.push({ role: "assistant", ...(r.text ? { content: cortar(r.text, MAX_CONTEUDO) } : {}), calls: r.calls });
      const resultados = await Promise.all(
        r.calls.map(async (c) => {
          const t = ferramentas.find((f) => f.name === c.name);
          if (!t) return { erro: `Ferramenta desconhecida: ${c.name}` };
          aoUsarFerramenta?.({ nome: t.name, fonte: t.fonte, estado: "a_ler" });
          try {
            const valor = await abortavel(Promise.resolve().then(() => t.executar((c.args ?? {}) as Record<string, unknown>, { signal })), signal);
            if (!fontes.includes(t.fonte)) fontes.push(t.fonte);
            aoUsarFerramenta?.({ nome: t.name, fonte: t.fonte, estado: "lida" });
            return valor;
          } catch (e) {
            if (signal?.aborted) throw cancelado(textos.join("\n\n"));
            aoUsarFerramenta?.({ nome: t.name, fonte: t.fonte, estado: "erro" });
            return { erro: e instanceof Error ? e.message : "Erro na ferramenta." };
          }
        }),
      );
      r.calls.forEach((c, i) => msgs.push({ role: "tool", id: c.id, name: c.name, result: cortarResultado(resultados[i]) }));
    }
    // Voltas esgotadas: não é «cortada pelo tamanho». Erro próprio, com o texto que o modelo já tinha escrito.
    throw new ErroAssistenteRh("voltas_esgotadas", `${voltas} voltas sem resposta final`, textos.join("\n\n"));
  }

  return { perguntar };
}
