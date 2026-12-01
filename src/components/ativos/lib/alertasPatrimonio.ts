/**
 * O que `rpc_patrimonio_alertas(p_organization_id)` responde, lido com tolerância: os alertas do património em vigor numa organização (renovações de licenças, lugares por
 * usar, contratos de viaturas, inspeções, seguros, revisões e garantias). Quem vê o quê decide-se na base (licenças com `ativos.licencas.view`, viaturas com `fleet.view`,
 * ativos com `ativos.view`); aqui só se apresenta. Um marco que o ecrã não conhece, um alvo de pessoa (quem saiu tem a sua faixa) e uma linha sem identificador ou sem nome são
 * IGNORADOS, nunca inventados. Nunca há custos, fornecedores nem contactos nestes dados.
 */

/** Os marcos que o ecrã mostra (os de pessoas, as saídas, ficam na faixa «por devolver»). */
export const MARCOS_DO_ECRA = [
  "renovacao_atrasada", "renovacao_15", "renovacao_60", "lugares_livres_30", "viatura_fim_30", "viatura_fim_90", "inspecao_30", "seguro_30", "revisao_30", "garantia_30",
] as const;
export type MarcoAlerta = (typeof MARCOS_DO_ECRA)[number];

export type FamiliaAlerta = "licenca" | "viatura" | "ativo";
const FAMILIAS: readonly FamiliaAlerta[] = ["licenca", "viatura", "ativo"];

export interface AlertaPatrimonio {
  alvoTipo: FamiliaAlerta;
  /** A licença, a viatura ou o ativo. */
  alvoId: string;
  marco: MarcoAlerta;
  /** A data a que o alerta diz respeito (AAAA-MM-DD): a renovação, o fim do contrato, a validade… */
  referencia: string;
  /** O que falta, em dias (negativo = em atraso); nulo nos lugares por usar. */
  dias: number | null;
  /** Os lugares sem ninguém (só em `lugares_livres_30`). */
  n: number | null;
  /** O produto da licença, a matrícula da viatura ou o nome do ativo. */
  nome: string;
}

export type GravidadeAlerta = "urgente" | "aviso";

/** Para onde leva um alerta: o separador dos Ativos (licenças ou viaturas) ou o próprio ativo. */
export type DestinoAlerta = { tipo: "aba"; aba: "licencas" | "viaturas" } | { tipo: "ativo"; id: string };

const registo = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const numeroOuNull = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};

function alertaDaLinha(bruto: unknown): AlertaPatrimonio | null {
  const r = registo(bruto);
  if (!r) return null;
  const alvoTipo = FAMILIAS.find((f) => f === r.alvo_tipo);
  const marco = MARCOS_DO_ECRA.find((m) => m === r.marco);
  const alvoId = texto(r.alvo_id);
  const nome = texto(r.nome);
  if (!alvoTipo || !marco || !alvoId || !nome) return null;
  return { alvoTipo, alvoId, marco, referencia: texto(r.referencia) ?? "", dias: numeroOuNull(r.dias), n: numeroOuNull(r.n), nome };
}

/** O jsonb da base num formato seguro. Uma resposta vazia ou estranha dá lista vazia. */
export function alertasDaResposta(bruto: unknown): AlertaPatrimonio[] {
  const lista = registo(bruto)?.alertas;
  if (!Array.isArray(lista)) return [];
  return lista.map(alertaDaLinha).filter((a): a is AlertaPatrimonio => a !== null);
}

/** Urgente é o que está em atraso ou a 15 dias ou menos; os lugares por usar nunca são urgentes. */
export function gravidadeDoAlerta(a: Pick<AlertaPatrimonio, "marco" | "dias">): GravidadeAlerta {
  if (a.marco === "renovacao_atrasada") return "urgente";
  if (a.marco === "lugares_livres_30") return "aviso";
  return a.dias !== null && a.dias <= 15 ? "urgente" : "aviso";
}

/** A renovação em atraso primeiro, depois o que falta menos tempo (os sem dias no fim), depois o nome. Não altera a lista que recebe. */
export function ordenarAlertas(alertas: readonly AlertaPatrimonio[]): AlertaPatrimonio[] {
  const atrasada = (a: AlertaPatrimonio) => (a.marco === "renovacao_atrasada" ? 0 : 1);
  return [...alertas].sort((a, b) =>
    atrasada(a) - atrasada(b)
    || (a.dias ?? Number.MAX_SAFE_INTEGER) - (b.dias ?? Number.MAX_SAFE_INTEGER)
    || a.nome.localeCompare(b.nome, "pt")
    || a.alvoId.localeCompare(b.alvoId));
}

/** Os alertas de um ativo (nunca os de uma licença ou de uma viatura com o mesmo identificador). */
export function alertasDoAtivo(alertas: readonly AlertaPatrimonio[], ativoId: string): AlertaPatrimonio[] {
  return alertas.filter((a) => a.alvoTipo === "ativo" && a.alvoId === ativoId);
}

export function destinoDoAlerta(a: Pick<AlertaPatrimonio, "alvoTipo" | "alvoId">): DestinoAlerta {
  if (a.alvoTipo === "licenca") return { tipo: "aba", aba: "licencas" };
  if (a.alvoTipo === "viatura") return { tipo: "aba", aba: "viaturas" };
  return { tipo: "ativo", id: a.alvoId };
}

/** A chave do texto do marco («Renovação da licença», «Inspeção»…). */
export const chaveDoAlerta = (a: Pick<AlertaPatrimonio, "marco">): string => `ativos.alerta.${a.marco}`;

/** A chave do texto dos dias: «há N dias», «hoje», «amanhã» ou «daqui a N dias» (com `{n}`); `null` sem dias. */
export function chaveDosDias(dias: number | null): string | null {
  if (dias === null) return null;
  if (dias === -1) return "ativos.alerta.dias.atrasoUm";
  if (dias < 0) return "ativos.alerta.dias.atraso";
  if (dias === 0) return "ativos.alerta.dias.hoje";
  return dias === 1 ? "ativos.alerta.dias.amanha" : "ativos.alerta.dias.varios";
}
