/**
 * Controlo de Gestão · comissões comerciais configuráveis · o acesso às RPCs (fatias S3 e S4 do frontend).
 *
 * As RPCs são do servidor (migrações 20270138800000, 20270138810000, 20270138820000):
 *  - cg_comissao_regras_ler(p_org)                   → versões da regra, códigos de processamento, pessoas, pode_gerir;
 *  - cg_comissao_regras_gravar(p_org, p_regra)       → uuid da versão (42501 sem permissão; 22023 com o código do erro na mensagem);
 *  - cg_comissoes_simular(p_org, p_regra, p_exemplo) → exemplo + os 6 meses completos anteriores com a regra simulada;
 *  - cg_ler_comissoes(p_org, 'AAAA-MM')              → o mês por comercial.
 * Este objeto é passado à maquete em `opts.comissoes` (maquete.js é JS simples e não importa nada: a Edge Function da análise
 * diária também a usa). Os erros chegam à maquete já em português (`ErroComissoes.message`).
 * Sem as funções na base (PGRST202 / 42883) as leituras devolvem null e a maquete mostra «—».
 */
import { supabase } from "@/integrations/supabase/client";
import { errosPorLinha, mensagemEscaloes, validarEscaloes, type Escalao } from "./escaloes";

export type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string; hint?: string } | null }>;

export type Base = "margem" | "venda";
export type MargemTipo = "proposta" | "real";
export type Modo = "unica" | "progressivo";
export type Vencimento = "fecho" | "pagamento" | "fim_obra";

/** A regra como vai para o servidor (cg_comissao_regras_gravar / cg_comissoes_simular). */
export interface RegraNormalizada {
  em_vigor_desde: string;
  base: Base;
  margem: MargemTipo;
  modo: Modo;
  vencimento: Vencimento;
  estorno: boolean;
  escaloes: Escalao[];
  excecoes: { pessoa_id: string; escaloes: Escalao[] }[];
  codigo_processamento_id: string | null;
  nota: string | null;
}

/** O que o formulário da maquete entrega (os números podem vir como texto, com vírgula). */
export interface RegraFormulario {
  em_vigor_desde?: string;
  base?: string;
  margem?: string;
  modo?: string;
  vencimento?: string;
  estorno?: boolean;
  escaloes?: readonly EscalaoFormulario[];
  excecoes?: readonly { pessoa_id?: string | null; escaloes?: readonly EscalaoFormulario[] }[];
  codigo_processamento_id?: string | null;
  nota?: string | null;
}
export interface EscalaoFormulario { de?: unknown; ate?: unknown; taxa?: unknown }

export interface VersaoRegra extends RegraNormalizada {
  id: string;
  criado_em: string | null;
  criado_por?: string | null;
  criado_por_nome?: string | null;
  excecoes: { pessoa_id: string; nome: string | null; escaloes: Escalao[] }[];
}
export interface RegrasLidas {
  pode_gerir: boolean;
  em_vigor_id: string | null;
  versoes: VersaoRegra[];
  codigos: { id: string; codigo: string; nome: string; activo: boolean }[];
  pessoas: { pessoa_id: string; nome: string; perfil_comercial: boolean }[];
}
export interface Simulacao {
  erro: string | null;
  exemplo: { venda: number; margem_eur: number; valor: number; margem_pct: number | null; escalao: (Escalao & { i: number }) | null; partes: unknown[]; motivo: string | null } | null;
  meses: { mes: string; total: number | null; n_negocios: number; por_comercial: { pessoa_id: string; nome: string | null; valor: number }[] | null }[];
}
export type MesComissoes = Record<string, unknown> & { mes: string; ver_valores: boolean; comerciais: Record<string, unknown>[] };

/** O custo do RH por comercial num mês (CustoRhComerciais.tsx): os mesmos números do RH › Custos. */
export interface CustoRhLinha {
  pessoaId: string;
  retribuicao: number | null;
  estimado: boolean;
  encargos: number;
  seguro: number;
  /** A provisão de férias e Natal do mês (parte do custo mensal do RH). */
  provisao?: number;
  avulsosMes: number;
  equipamentosMes: number;
  total: number | null;
  /** A comissão que o RH já somou ao total (`comissaoMes`): a maquete tira-a para não a contar duas vezes. */
  comissao?: number | null;
}
export interface CustoRh {
  mes: string;
  recusado: boolean;
  aCarregar: boolean;
  linhas: CustoRhLinha[];
}

export interface ApiComissoes {
  podeGerir: () => boolean;
  lerRegras: () => Promise<RegrasLidas | null>;
  gravarRegra: (regra: RegraFormulario) => Promise<string>;
  simular: (regra: RegraFormulario, exemplo: { venda: number; margem_pct: number }) => Promise<Simulacao | null>;
  lerMes: (mes: string) => Promise<MesComissoes | null>;
  /** O último mês lido (para os redesenhos ao vivo não mostrarem «a carregar» outra vez). */
  emCache: (mes: string) => MesComissoes | null | undefined;
  normalizarRegra: (regra: RegraFormulario) => RegraNormalizada;
  normalizarEscaloes: (lista: readonly EscalaoFormulario[] | undefined) => Escalao[];
  validarEscaloes: (lista: unknown) => string | null;
  errosPorLinha: (lista: readonly unknown[]) => (string | null)[];
  mensagemEscaloes: (codigo: string, lista?: readonly unknown[]) => string;
  mensagemRegra: (codigo: string, regra?: RegraNormalizada) => string;
  /** Posto pela página: pede o custo do RH dos comerciais para o mês; devolve a função que deixa de ouvir. */
  custoRh?: (mes: string, aoChegar: (c: CustoRh) => void) => () => void;
}

/** Erro já traduzido: `message` em português, `code` o do servidor (42501, 22023…) e `codigo` o código da regra (retroativa…). */
export class ErroComissoes extends Error {
  constructor(message: string, readonly code: string, readonly codigo: string | null = null) {
    super(message);
    this.name = "ErroComissoes";
  }
}

const SEM_FUNCAO = new Set(["PGRST202", "42883"]);

/** Número escrito no formulário («2,5», « 10 », 7) → número; vazio → null; o resto fica como está (a validação diz formato). */
function numeroDe(v: unknown): unknown {
  if (typeof v === "number") return v;
  if (v === null || v === undefined) return null;
  const s = String(v).trim().replace(/\s+/g, "").replace(",", ".").replace(/^−/, "-");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : String(v);
}

export function normalizarEscaloes(lista: readonly EscalaoFormulario[] | undefined): Escalao[] {
  return (lista ?? []).map((e) => ({ de: numeroDe(e.de), ate: numeroDe(e.ate), taxa: numeroDe(e.taxa) }) as unknown as Escalao);
}

/** 1.º dia do mês: aceita «AAAA-MM» (input type=month) ou «AAAA-MM-DD». */
const primeiroDia = (s: string | undefined) => {
  const m = /^(\d{4})-(\d{2})/.exec(String(s ?? "").trim());
  return m ? `${m[1]}-${m[2]}-01` : String(s ?? "");
};

export function normalizarRegra(r: RegraFormulario): RegraNormalizada {
  const nota = typeof r.nota === "string" ? r.nota.trim() : "";
  const cod = typeof r.codigo_processamento_id === "string" ? r.codigo_processamento_id.trim() : "";
  return {
    em_vigor_desde: primeiroDia(r.em_vigor_desde),
    base: (r.base ?? "margem") as Base,
    margem: (r.margem ?? "proposta") as MargemTipo,
    modo: (r.modo ?? "unica") as Modo,
    vencimento: (r.vencimento ?? "fecho") as Vencimento,
    estorno: r.estorno !== false,
    escaloes: normalizarEscaloes(r.escaloes),
    excecoes: (r.excecoes ?? []).map((x) => ({ pessoa_id: String(x.pessoa_id ?? ""), escaloes: normalizarEscaloes(x.escaloes) })),
    codigo_processamento_id: cod || null,
    nota: nota || null,
  };
}

const ROTULOS: Record<string, string> = {
  formato: "A regra está mal formada.",
  base: "Escolhe a base da comissão: a margem ou a venda.",
  margem: "Escolhe a margem: a da proposta ou a real.",
  modo: "Escolhe o modo: taxa única ou progressivo.",
  vencimento: "Escolhe quando a comissão vence: no fecho, no pagamento ou no fim da obra.",
  estorno: "O estorno tem de ser sim ou não.",
  progressivo_so_margem: "O modo progressivo só funciona com a base na margem.",
  real_so_fim_obra: "Com a margem real a comissão só vence no fim da obra (é quando se conhece o custo real).",
  excecoes: "As exceções estão mal formadas.",
  excecoes_demasiadas: "No máximo 200 exceções.",
  em_vigor_desde: "A data de entrada em vigor tem de ser o dia 1 de um mês.",
  retroativa: "Não há versões retroativas: a regra só pode entrar em vigor neste mês ou num mês futuro.",
  nota: "A nota tem no máximo 400 caracteres.",
  codigo_outra_org: "O código de processamento não é desta empresa.",
  pessoa_outra_org: "Uma das exceções é de uma pessoa que não é desta empresa.",
  versao_com_confirmadas: "Já há comissões confirmadas com esta versão: cria uma versão nova a partir do mês seguinte.",
  mes_invalido: "O mês tem de ser AAAA-MM.",
};

/** O texto de um código de erro da regra (o que vem na mensagem do 22023 ou no `erro` do simulador). */
export function mensagemRegra(codigo: string, regra?: RegraNormalizada): string {
  const c = String(codigo ?? "").trim();
  if (ROTULOS[c]) return ROTULOS[c];
  if (c.startsWith("escaloes:")) return mensagemEscaloes(c.slice("escaloes:".length), regra?.escaloes);
  let m = /^excecao:(\d+):pessoa$/.exec(c);
  if (m) return `Exceção ${Number(m[1]) + 1}: escolhe a pessoa.`;
  m = /^excecao_duplicada:(\d+)$/.exec(c);
  if (m) return `Exceção ${Number(m[1]) + 1}: essa pessoa já tem uma exceção.`;
  m = /^excecao:(\d+):(.+)$/.exec(c);
  if (m) return `Exceção ${Number(m[1]) + 1} — ${mensagemEscaloes(m[2] ?? "", regra?.excecoes[Number(m[1])]?.escaloes)}`;
  return "A regra de comissão não é válida.";
}

/** Traduz o erro de uma RPC para português. */
export function traduzirErro(error: { code?: string; message?: string } | null | undefined, regra?: RegraNormalizada): ErroComissoes {
  const code = error?.code ?? "erro";
  const msg = String(error?.message ?? "").trim();
  if (code === "42501") return new ErroComissoes("Não tens permissão para configurar as regras de comissão (precisa de «Controlo de Gestão: configurar regras de comissão»).", code);
  if (SEM_FUNCAO.has(code)) return new ErroComissoes("As comissões ainda não estão instaladas nesta base de dados.", code);
  if (code === "57014") return new ErroComissoes("O servidor demorou demasiado a responder. Tenta de novo.", code);
  if (code === "22023" || code === "P0001") return new ErroComissoes(mensagemRegra(msg, regra), code, msg || null);
  return new ErroComissoes(`Não foi possível falar com o servidor${msg ? `: ${msg}` : "."}`, code);
}

export function criarApiComissoes({ org, podeGerir, rpc }: { org: string; podeGerir: boolean | (() => boolean); rpc?: Rpc }): ApiComissoes {
  const chamarRpc: Rpc = rpc ?? ((fn, args) => supabase.rpc(fn as never, args as never) as unknown as ReturnType<Rpc>);
  const cache = new Map<string, MesComissoes | null>();
  const pode = typeof podeGerir === "function" ? podeGerir : () => podeGerir;

  /** Chama a RPC; sem a função na base devolve `semFuncao`; os outros erros chegam traduzidos. */
  async function chamar<T>(fn: string, args: Record<string, unknown>, opcoes: { semFuncao?: T; regra?: RegraNormalizada } = {}): Promise<T> {
    const { data, error } = await chamarRpc(fn, { p_org: org, ...args });
    if (error) {
      if (SEM_FUNCAO.has(error.code ?? "") && "semFuncao" in opcoes) return opcoes.semFuncao as T;
      throw traduzirErro(error, opcoes.regra);
    }
    return data as T;
  }

  return {
    podeGerir: () => !!pode(),
    lerRegras: () => chamar<RegrasLidas | null>("cg_comissao_regras_ler", {}, { semFuncao: null }),
    async gravarRegra(regra) {
      const r = normalizarRegra(regra);
      return chamar<string>("cg_comissao_regras_gravar", { p_regra: r }, { regra: r });
    },
    simular(regra, exemplo) {
      const r = normalizarRegra(regra);
      return chamar<Simulacao | null>("cg_comissoes_simular", { p_regra: r, p_exemplo: { venda: Number(exemplo.venda), margem_pct: Number(exemplo.margem_pct) } }, { semFuncao: null, regra: r });
    },
    async lerMes(mes) {
      const d = await chamar<MesComissoes | null>("cg_ler_comissoes", { p_mes: mes }, { semFuncao: null });
      cache.set(mes, d);
      return d;
    },
    emCache: (mes) => cache.get(mes),
    normalizarRegra,
    normalizarEscaloes,
    validarEscaloes,
    errosPorLinha,
    mensagemEscaloes,
    mensagemRegra,
  };
}
