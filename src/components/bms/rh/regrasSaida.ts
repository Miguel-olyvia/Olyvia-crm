// As regras da saída de uma pessoa (manual do RH, páginas 19, 20 e 22): aviso prévio, prazos e compensação. Puro.
export type Iniciativa = "pessoa" | "empresa" | "acordo" | "termo";

export const INICIATIVAS: readonly { v: Iniciativa; titulo: string; texto: string }[] = [
  { v: "pessoa", titulo: "A pessoa quer sair", texto: "Denúncia do contrato por quem trabalha." },
  { v: "termo", titulo: "O contrato a termo acaba", texto: "A empresa não renova no fim do prazo." },
  { v: "empresa", titulo: "A empresa decide", texto: "Extinção do posto, despedimento ou fim no período experimental." },
  { v: "acordo", titulo: "Acordo entre os dois", texto: "Revogação por acordo, com data combinada." },
];

export interface LinhaDaSaida {
  pessoa_id: string;
  iniciativa: Iniciativa;
  motivo: string;
  data_fim: string;
  aviso_exigido_dias: number | null;
  aviso_dado_dias: number | null;
}

const TEXTO: Record<Iniciativa, string> = {
  pessoa: "por iniciativa da pessoa",
  empresa: "por iniciativa da empresa",
  acordo: "por acordo",
  termo: "fim do contrato a termo, por iniciativa da empresa",
};

/** O texto para a contabilidade: iniciativa, motivo e aviso prévio. */
export function notaDaSaida(l: LinhaDaSaida): string {
  const partes = [TEXTO[l.iniciativa], l.motivo.trim()];
  if (l.aviso_exigido_dias !== null && l.aviso_exigido_dias > 0) {
    const dado = l.aviso_dado_dias ?? 0;
    partes.push(dado >= l.aviso_exigido_dias ? "aviso prévio cumprido" : `aviso prévio não cumprido: faltam ${l.aviso_exigido_dias - dado} dias`);
  }
  return partes.filter(Boolean).join(", ");
}

const dia = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
export const somarDias = (iso: string, n: number): string => new Date((dia(iso) + n) * 86_400_000).toISOString().slice(0, 10);
export const diasEntre = (de: string, ate: string): number => dia(ate) - dia(de);

/** Anos e meses completos entre duas datas. */
export function mesesCompletos(de: string, ate: string): number {
  const [a1, m1, d1] = de.split("-").map(Number);
  const [a2, m2, d2] = ate.split("-").map(Number);
  return Math.max(0, (a2 - a1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0));
}

export interface ContratoDaSaida {
  tipoContrato: string;
  dataInicio: string;
  /** A antiguidade, se for anterior ao contrato. */
  antiguidade: string | null;
  dataFim: string | null;
  experimentalAte: string | null;
}

/**
 * Os dias de aviso que a lei (e o manual, página 19) pedem. `null` = não há prazo fixo, ou tem de se confirmar.
 * No período experimental quem trabalha sai sem aviso. Com `fim` no último dia de um contrato a termo certo, quem trabalha só não o quer
 * renovar: bastam 8 dias (manual, página 22).
 */
export function avisoExigido(iniciativa: Iniciativa, c: ContratoDaSaida, comunicacao: string, fim?: string): number | null {
  if (iniciativa === "acordo") return 0;
  const emExperimental = c.experimentalAte !== null && comunicacao <= c.experimentalAte;
  const desde = c.antiguidade ?? c.dataInicio;
  const meses = mesesCompletos(desde, comunicacao);
  if (iniciativa === "pessoa") {
    if (emExperimental) return 0;
    if (c.tipoContrato === "termo_certo" && c.dataFim !== null && fim === c.dataFim) return 8;
    if (c.tipoContrato === "sem_termo") return meses > 24 ? 60 : 30;
    const duracao = c.tipoContrato === "termo_certo" && c.dataFim ? mesesCompletos(c.dataInicio, somarDias(c.dataFim, 1)) : mesesCompletos(c.dataInicio, comunicacao);
    return duracao >= 6 ? 30 : 15;
  }
  if (iniciativa === "termo") {
    if (c.tipoContrato !== "termo_incerto") return 15;
    return meses >= 24 ? 60 : meses >= 6 ? 30 : 7;
  }
  if (emExperimental) {
    const dias = diasEntre(c.dataInicio, comunicacao);
    return dias > 120 ? 30 : dias > 60 ? 7 : 0;
  }
  if (meses < 12) return 15;
  if (meses < 60) return 30;
  if (meses < 120) return 60;
  return 75;
}

/** Compensação da lei (artigos 344.º, 345.º e 366.º do Código do Trabalho, com a Lei 13/2023): dias de salário base por ano. */
const DIAS_FIM_DO_TERMO = 24;
const DIAS_EXTINCAO = 14;
/** Desde esta data os 14 dias por ano valem para o contrato todo. Os mais antigos têm regras próprias por partes. */
const REGRA_NOVA = "2023-05-01";

/** Os dias de compensação por ano, conforme quem decide. Sem `dias`, o valor escreve-se à mão, e `porque` diz a razão. */
export function diasDeCompensacao(iniciativa: Iniciativa, c: ContratoDaSaida, comunicacao: string, daEmpresa: number | null): { dias: number | null; porque: string } {
  if (iniciativa === "pessoa") return { dias: null, porque: "Quem decide sair não recebe compensação." };
  if (iniciativa === "acordo") return { dias: null, porque: "Escreva o valor combinado entre os dois." };
  if (iniciativa === "termo") {
    const dias = daEmpresa ?? DIAS_FIM_DO_TERMO;
    return { dias, porque: `Conta feita com ${String(dias).replace(".", ",")} dias de salário base por ano. Confirme com a contabilidade.` };
  }
  if (c.experimentalAte !== null && comunicacao <= c.experimentalAte) return { dias: null, porque: "No período experimental não há compensação." };
  if ((c.antiguidade ?? c.dataInicio) < REGRA_NOVA) return { dias: null, porque: "O contrato começou antes de maio de 2023 e tem regras próprias. Peça o valor aos advogados." };
  return { dias: DIAS_EXTINCAO, porque: `Conta para a extinção do posto: ${DIAS_EXTINCAO} dias de salário base por ano. Confirme com os advogados.` };
}

/** As férias marcadas para o fim cabem entre a comunicação e o último dia? Numa saída que ainda não aconteceu, só contam os dias a partir de hoje. */
export const feriasCabem = (desde: string | null, comunicada: string, fim: string, hoje: string): boolean =>
  desde !== null && desde >= (fim >= hoje && hoje > comunicada ? hoje : comunicada);

/** A compensação por fim do contrato: dias de salário base por cada ano, em proporção. `null` sem os dias confirmados ou sem salário. */
export function compensacao(diasPorAno: number | null, salarioMensal: number | null, desde: string, ate: string): number | null {
  if (diasPorAno === null || salarioMensal === null) return null;
  const anos = (diasEntre(desde, ate) + 1) / 365;
  return Math.round((salarioMensal / 30) * diasPorAno * anos * 100) / 100;
}

/** O primeiro dia de férias, se a pessoa gozar os `dias` úteis mesmo antes de sair. */
export function inicioDasFeriasFinais(dataFim: string, dias: number, feriados: ReadonlySet<string> = new Set()): string | null {
  let falta = Math.ceil(dias);
  if (falta <= 0) return null;
  let atual = dataFim;
  for (let i = 0; i < 400; i += 1) {
    const semana = new Date(`${atual}T00:00:00Z`).getUTCDay();
    if (semana !== 0 && semana !== 6 && !feriados.has(atual)) falta -= 1;
    if (falta === 0) return atual;
    atual = somarDias(atual, -1);
  }
  return null;
}
