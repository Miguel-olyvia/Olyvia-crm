// controlo-gestao-diaria · a análise do dia de UMA pessoa numa empresa, pedida pelo pg_cron (cg_an_diaria_disparar).
// Ordem: token do Vault → já feita hoje? → a pessoa quer receber? → reserva o dia → lê os dados «como» a pessoa →
// painel sem ecrã + Analista (no máximo TEMPO_TOTAL_MS) → grava a análise → cobra os créditos → email pelo SMTP da organização.
// 09/12: cobra-se DEPOIS de gravar. Antes cobrava antes do modelo: se a função morria por tempo, a linha ficava 'a_gerar' e a
// nova tentativa (8h/9h) voltava a cobrar. Agora só cobra quem passa a SUA reserva de 'a_gerar' a 'feita' (concluir, condicional
// à hora da reserva), e uma linha 'feita' nunca volta a ser reservada: no máximo uma cobrança por pessoa e dia. Se a função
// morrer entre gravar e cobrar, a análise desse dia fica sem cobrança (nunca o contrário).
// À segunda-feira (se a pessoa não desligou «semanal»), em vez da análise do dia faz o resumo da semana: as 5 decisões e
// quanto vale cada uma, a semana passada contra a anterior e o seguimento. Os alertas no momento NÃO vão por email.
// Nunca regista o texto da análise nem o email da pessoa nos registos da função.
import { contextoDiaria, contextoSemanal, conteudoEmail } from "./email.ts";
import { criarSampleServidor, type ChamarModelo, type Modelos } from "./modelo.ts";
import { LIMITES } from "../controlo-gestao-ai/conversao.ts";
import type { ApiPainel, DadosLidos, Motor } from "./painel.ts";

export const CUSTO_CREDITOS = 2;
export const CUSTO_SEMANAL = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CodigoFalha = "sem_acesso" | "leitura_falhou" | "sem_creditos" | "modelo_indisponivel" | "painel_falhou";
export type Analise = { estado: "a_gerar" | "feita" | "falhou"; criado_em: string; erro?: string | null };
export type ResultadoEnvio = "enviado" | "smtp_nao_configurado" | "smtp_falhou";

export interface DepsDiaria {
  segredoConfere(token: string): Promise<boolean>;
  agora(): Date;
  lerAnalise(org: string, user: string, dia: string): Promise<Analise | null>;
  /** Reserva o dia ('a_gerar'), nunca por cima de uma linha 'feita'. Devolve a marca desta reserva, ou null se já está feita. */
  reservar(org: string, user: string, dia: string, semNomes: boolean): Promise<string | null>;
  anterior(org: string, user: string, dia: string): Promise<{ dia: string; numeros: unknown } | null>;
  terminar(org: string, user: string, dia: string, campos: Record<string, unknown>): Promise<void>;
  /** Grava a análise só se a linha ainda é ESTA reserva em 'a_gerar' (atómico). true = gravou. */
  concluir(org: string, user: string, dia: string, reserva: string, campos: Record<string, unknown>): Promise<boolean>;
  /** cg_servidor_ler: a mesma função do ecrã, «como» a pessoa. Erro com `code` (42501 = sem acesso). */
  ler(fn: string, org: string, user: string, args?: Record<string, unknown>): Promise<unknown>;
  cobrar(org: string, n: number): Promise<{ blocked: boolean }>;
  /** testes: tempo máximo do ciclo do modelo (por omissão TEMPO_TOTAL_MS, modelo.ts) */
  tempoModeloMs?: number;
  emailDe(user: string): Promise<string | null>;
  enviar(org: string, msg: { to: string; subject: string; html: string; text: string }): Promise<ResultadoEnvio>;
  chamarModelo: ChamarModelo;
  modelos: Modelos;
  comPainel<T>(dados: DadosLidos, motor: Motor, semNomes: boolean, fn: (api: ApiPainel) => Promise<T>): Promise<T>;
  registar?(m: Record<string, unknown>): void;
}

const resposta = (corpo: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

const naHora = (d: Date) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}`, segunda: p.weekday === "Mon" };
};
const codigo = (e: unknown) => (e && typeof e === "object" && "code" in e ? String((e as { code?: unknown }).code) : "");

export async function tratarDiaria(req: Request, deps: DepsDiaria): Promise<Response> {
  const inicio = Date.now();
  if (req.method !== "POST") return resposta({ erro: "Método não suportado." }, 405);
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || !(await deps.segredoConfere(token))) return resposta({ erro: "Não autorizado." }, 401);

  let corpo: { org?: unknown; user?: unknown };
  try {
    corpo = await req.json();
  } catch {
    return resposta({ erro: "Corpo inválido." }, 400);
  }
  const org = String(corpo.org ?? ""), user = String(corpo.user ?? "");
  if (!UUID.test(org) || !UUID.test(user)) return resposta({ erro: "Pedido inválido." }, 400);

  const { dia, hora, segunda } = naHora(deps.agora());
  const fim = (estado: string, extra: Record<string, unknown> = {}) => {
    deps.registar?.({ fn: "controlo-gestao-diaria", org, user, dia, estado, ms: Date.now() - inicio, ...extra });
    return resposta({ estado, ...extra });
  };

  const ja = await deps.lerAnalise(org, user, dia);
  if (ja?.estado === "feita") return fim("ja_feita");
  if (ja?.estado === "a_gerar" && Date.now() - Date.parse(ja.criado_em) < 30 * 60_000) return fim("em_curso");
  // sem créditos já hoje: não se volta a pôr o modelo a trabalhar às 8h/9h para nada (só se cobra no fim)
  if (ja?.estado === "falhou" && ja.erro === "sem_creditos") return fim("sem_creditos");

  // a preferência é lida «como» a pessoa: sem acesso ao Controlo de Gestão, não há análise
  let prefs: { email?: boolean; sem_nomes?: boolean; semanal?: boolean } | null;
  try {
    prefs = (await deps.ler("cg_an_memoria_ler", org, user, { chave: "diaria" })) as typeof prefs;
  } catch (e) {
    return fim(codigo(e) === "42501" ? "sem_acesso" : "leitura_falhou");
  }
  if (!prefs?.email) return fim("nao_subscrito");
  const semNomes = !!prefs.sem_nomes;
  const semanal = segunda && prefs.semanal !== false, custo = semanal ? CUSTO_SEMANAL : CUSTO_CREDITOS;

  const reserva = await deps.reservar(org, user, dia, semNomes);
  if (!reserva) return fim("ja_feita");
  // só mexe na linha se ainda for esta reserva (outra execução pode ter reservado o dia depois)
  const falhou = async (erro: CodigoFalha) => {
    await deps.concluir(org, user, dia, reserva, { estado: "falhou", erro });
    return fim("falhou", { erro });
  };

  // os mesmos dados que o ecrã lê (useDadosCG.ts)
  const opcional = (p: Promise<unknown>) => p.catch(() => null);
  let dados: DadosLidos, registo: unknown, acoes: unknown, alertas: unknown;
  try {
    const l = (fn: string, args?: Record<string, unknown>) => deps.ler(fn, org, user, args);
    const [base, oficios, saude, fontes, funil, operacao, compras, agentes, eqObras, reg, ac, al, qualidade, prazos] = await Promise.all([
      l("cg_ler_base", { sem_oficios: true }), l("cg_ler_oficios"), opcional(l("cg_ler_saude")), opcional(l("cg_ler_fontes")),
      l("cg_ler_funil"), l("cg_ler_operacao"), l("cg_ler_compras"), l("cg_ler_agentes"), opcional(l("cg_ler_equipamentos_obras")),
      opcional(l("cg_an_memoria_ler", { chave: "analista" })), opcional(l("cg_an_acoes_listar")),
      // as opções dos alertas no momento da pessoa (tipos e limite do desvio): a análise fala dos mesmos alertas que ela vê no sino
      opcional(l("cg_an_memoria_ler", { chave: "alertas" })),
      // 11/12 · cartão «Qualidade dos dados» (só contagens); opcional como as outras secundárias
      opcional(l("cg_ler_qualidade")),
      // 11/12 · cartão «Prazos das obras» (prometido ao cliente); opcional como as outras secundárias
      opcional(l("cg_ler_prazos")),
    ]);
    dados = { base: base as Record<string, unknown>, oficios, saude, fontes, funil, operacao, compras, agentes, eqObras, qualidade, prazos };
    registo = reg;
    acoes = ac;
    alertas = al;
  } catch (e) {
    return falhou(codigo(e) === "42501" ? "sem_acesso" : "leitura_falhou");
  }
  const anterior = await deps.anterior(org, user, dia).catch(() => null);

  // o motor do Analista no servidor: lê o registo e o acompanhamento da pessoa, não grava nada (só a análise, no fim)
  let texto = "", erroModelo = false;
  const sample = criarSampleServidor({
    org, chamarModelo: deps.chamarModelo, modelos: deps.modelos, tempoTotalMs: deps.tempoModeloMs, aoTerminar: (t) => { texto = t; },
  });
  const motor: Motor = {
    notaRegisto: "",
    use: (n: string) => ({
      sample: Object.assign(async (i: Parameters<typeof sample>[0], o: Parameters<typeof sample>[1]) => {
        try {
          return await sample(i, o);
        } catch (e) {
          erroModelo = true;
          throw e;
        }
      }, { limits: async () => ({ tools: { maxCount: LIMITES.ferramentas } }) }),
      db: { collection: () => ({ doc: (id: string) => {
        const v = id === "analista" ? registo : id === "diaria" ? prefs : id === "alertas" ? alertas : null;
        return { id, get: async () => ({ exists: v != null, data: () => v }), set: async () => {} };
      } }) },
      user: { id: async () => user, nome: async () => null },
      acoes: { listar: async () => (Array.isArray(acoes) ? acoes : []), gravar: async (id: string | null) => id ?? "servidor", apagar: async () => true },
    } as Record<string, unknown>)[n] ?? null,
  };

  let numeros: unknown = null, orgNome = "";
  try {
    const r = await deps.comPainel(dados, motor, semNomes, async (api) => {
      await api.diaria(semanal ? contextoSemanal(dia, anterior) : contextoDiaria(anterior), semanal);
      return { numeros: api.numeros() };
    });
    numeros = r.numeros;
    const b = dados.base as { sA?: { org?: { nome?: string } }; org?: { nome?: string } };
    orgNome = b.sA?.org?.nome ?? b.org?.nome ?? "";
  } catch {
    // ainda nada cobrado: não há o que devolver
    return falhou("painel_falhou");
  }
  if (!texto.trim()) return falhou(erroModelo ? "modelo_indisponivel" : "painel_falhou");

  if (numeros && typeof numeros === "object") numeros = { ...(numeros as Record<string, unknown>), tipo: semanal ? "semanal" : "diaria" };
  const gravou = await deps.concluir(org, user, dia, reserva, { estado: "feita", texto: texto.slice(0, 40000), numeros, feito_em: new Date().toISOString(), erro: null });
  // outra execução reservou o dia depois desta: é essa que grava, cobra e envia
  if (!gravou) return fim("substituida");

  // cobra só agora, com a análise gravada (a única passagem de 'a_gerar' a 'feita' deste dia)
  const c = await deps.cobrar(org, custo);
  if (c.blocked) {
    // sem créditos: a análise não fica nem vai por email (a linha 'feita' volta a 'falhou' sem texto)
    await deps.terminar(org, user, dia, { estado: "falhou", erro: "sem_creditos", texto: null, numeros: null, feito_em: null });
    return fim("falhou", { erro: "sem_creditos" });
  }

  // email: para a conta da pessoa, pelo SMTP da organização
  const para = await deps.emailDe(user).catch(() => null);
  if (!para) {
    await deps.terminar(org, user, dia, { erro: "sem_email" });
    return fim("feita", { email: "sem_email", ...(semanal ? { tipo: "semanal" } : {}) });
  }
  const e = conteudoEmail({ org: orgNome || "a empresa", dia, hora, texto, semNomes, semanal });
  const envio = await deps.enviar(org, { to: para, subject: e.assunto, html: e.html, text: e.texto });
  await deps.terminar(org, user, dia, envio === "enviado" ? { email_enviado: true } : { erro: envio });
  return fim("feita", { email: envio, ...(semanal ? { tipo: "semanal" } : {}) });
}
