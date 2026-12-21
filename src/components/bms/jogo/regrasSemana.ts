/**
 * A semana do edifício (fase D do plano 2.0) e os prazos dos ativos. Regras puras, sem React nem base de dados.
 *
 * - Prazos: a inspeção obrigatória e o fim da garantia que já se gravam em cada equipamento (secção 5.4), até aqui sem
 *   aparecerem em lado nenhum. Vencido, em breve, sem data (o ativo diz que tem inspeção, ou é de um tipo que costuma ter).
 * - Objetivos da semana: no primeiro olhar da semana tira-se uma «fotografia» do que está por fazer (problemas, inspeções,
 *   rotinas, dados). Os três objetivos saem daí e o progresso mede-se contra o estado de agora. Nada se inventa: cada
 *   objetivo é trabalho real que sobe a saúde ou cumpre a lei.
 * - Sequência: as semanas seguidas com os objetivos todos cumpridos.
 */
import type { Ativo } from "@/lib/bms/tipos";
import { camposEmFalta, type AtivoSaude, type SaudeEdificio } from "./regrasSaude";

/* ================================================================== datas ================================================================== */

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const DIAS_SEMANA = ["segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"];

const ehDia = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}/.test(s);
const utc = (dia: string) => {
  const [a, m, d] = dia.slice(0, 10).split("-").map(Number);
  return Date.UTC(a ?? 0, (m ?? 1) - 1, d ?? 1);
};
/** Dias de `de` até `ate` (AAAA-MM-DD): positivo se `ate` é depois. */
export const diasEntre = (de: string, ate: string): number => Math.round((utc(ate) - utc(de)) / 86_400_000);
/** «3 de março». */
export const diaPorExtenso = (dia: string): string => {
  const [, m, d] = dia.slice(0, 10).split("-").map(Number);
  return `${d ?? 1} de ${MESES[(m ?? 1) - 1] ?? ""}`;
};
/** A segunda-feira da semana de um dia (AAAA-MM-DD). */
export const segundaDe = (dia: string): string => {
  const t = new Date(utc(dia));
  const dSemana = (t.getUTCDay() + 6) % 7; // 0 = segunda
  t.setUTCDate(t.getUTCDate() - dSemana);
  return t.toISOString().slice(0, 10);
};
export const nomeDoDia = (dia: string): string => DIAS_SEMANA[(new Date(utc(dia)).getUTCDay() + 6) % 7] ?? "";
const daqui = (n: number) => (n === 0 ? "hoje" : n === 1 ? "amanhã" : `daqui a ${n} dias`);
const ha = (n: number) => (n === 1 ? "há 1 dia" : `há ${n} dias`);

/* ================================================================== prazos ================================================================== */

export type AtivoPrazo = Pick<Ativo, "id" | "nome" | "tipo" | "categoria" | "inspecao_obrigatoria" | "proxima_inspecao" | "fim_garantia">;
export type TipoPrazo = "inspecao" | "garantia";
export type EstadoPrazo = "vencido" | "sem_data" | "em_breve" | "futuro";

export interface Prazo {
  id: string;
  ativoId: string;
  nome: string;
  tipo: TipoPrazo;
  estado: EstadoPrazo;
  dia: string | null;
  /** Dias até ao prazo (negativo: já passou). */
  dias: number | null;
  texto: string;
}

/** Quantos dias antes um prazo passa a «em breve». */
export const DIAS_EM_BREVE: Record<TipoPrazo, number> = { inspecao: 30, garantia: 60 };

/**
 * Os equipamentos que costumam ter inspeção periódica obrigatória (segurança contra incêndio, elevadores, gás, pressão).
 * Só serve para avisar que falta a data: quem decide se há inspeção é a BMG Services, no campo «Inspeção obrigatória».
 */
const COSTUMA_TER_INSPECAO = /extintor|carretel|sprinkler|inc[eê]ndio|elevador|monta-?cargas|caldeira|\bg[aá]s\b|compressor|press[aã]o/i;

export function costumaTerInspecao(a: Pick<AtivoPrazo, "tipo" | "nome" | "categoria">): boolean {
  return a.tipo === "equipamento" && COSTUMA_TER_INSPECAO.test(`${a.nome} ${a.categoria ?? ""}`);
}

const ORDEM_ESTADO: Record<EstadoPrazo, number> = { vencido: 0, sem_data: 1, em_breve: 2, futuro: 3 };

/** Os prazos de inspeção e de garantia dos ativos, do mais urgente ao mais folgado. `hoje` é o dia de Lisboa (AAAA-MM-DD). */
export function prazosDosAtivos(ativos: readonly AtivoPrazo[], hoje: string): Prazo[] {
  const res: Prazo[] = [];
  for (const a of ativos) {
    if (a.tipo !== "equipamento") continue;
    const regra = a.inspecao_obrigatoria?.trim() || null;
    if (ehDia(a.proxima_inspecao)) {
      const dia = a.proxima_inspecao.slice(0, 10);
      const dias = diasEntre(hoje, dia);
      const estado: EstadoPrazo = dias < 0 ? "vencido" : dias <= DIAS_EM_BREVE.inspecao ? "em_breve" : "futuro";
      const texto = estado === "vencido"
        ? `Inspeção vencida ${ha(-dias)} (${diaPorExtenso(dia)})`
        : `Inspeção a ${diaPorExtenso(dia)}, ${daqui(dias)}`;
      res.push({ id: `inspecao:${a.id}`, ativoId: a.id, nome: a.nome, tipo: "inspecao", estado, dia, dias, texto });
    } else if (regra || costumaTerInspecao(a)) {
      res.push({
        id: `inspecao:${a.id}`, ativoId: a.id, nome: a.nome, tipo: "inspecao", estado: "sem_data", dia: null, dias: null,
        texto: regra ? `Falta a data da próxima inspeção (${regra})` : "Costuma ter inspeção obrigatória: falta a data",
      });
    }
    if (ehDia(a.fim_garantia)) {
      const dia = a.fim_garantia.slice(0, 10);
      const dias = diasEntre(hoje, dia);
      // uma garantia que já acabou deixa de ser prazo: é história
      if (dias >= 0) {
        const estado: EstadoPrazo = dias <= DIAS_EM_BREVE.garantia ? "em_breve" : "futuro";
        const texto = estado === "em_breve"
          ? `A garantia acaba a ${diaPorExtenso(dia)}, ${daqui(dias)}: vale a pena rever antes`
          : `Garantia até ${diaPorExtenso(dia)}`;
        res.push({ id: `garantia:${a.id}`, ativoId: a.id, nome: a.nome, tipo: "garantia", estado, dia, dias, texto });
      }
    }
  }
  return res.sort((x, y) =>
    ORDEM_ESTADO[x.estado] - ORDEM_ESTADO[y.estado]
    || (x.tipo === y.tipo ? 0 : x.tipo === "inspecao" ? -1 : 1)
    || (x.dias ?? 0) - (y.dias ?? 0)
    || x.nome.localeCompare(y.nome, "pt-PT"));
}

/** Um prazo que pede ação agora: inspeção vencida, sem data ou em breve; garantia a acabar. */
export const prazoPorTratar = (p: Prazo): boolean => p.estado !== "futuro";

/* ================================================================== a semana ================================================================== */

/** O que estava por fazer quando a semana começou para este edifício (e o que está agora: a mesma forma). */
export interface EstadoSemana {
  valor: number;
  problemas: string[];
  semRotina: string[];
  dados: string[];
  inspecoes: string[];
}
export interface FotoSemana extends EstadoSemana {
  /** A segunda-feira da semana (AAAA-MM-DD). */
  semana: string;
  /** O dia em que se tirou (a primeira visita da semana). */
  dia: string;
}

/** O estado de agora, pela saúde e pelos ativos. `dados` só conta para quem os pode completar (a equipa). */
export function estadoDaSemana(
  saude: Pick<SaudeEdificio, "valor" | "barras">,
  ativos: readonly (AtivoPrazo & Partial<AtivoSaude>)[],
  prazos: readonly Prazo[],
  comDados: boolean,
): EstadoSemana {
  const barras = Object.values(saude.barras);
  return {
    valor: saude.valor,
    problemas: barras.filter((b) => b.problema).map((b) => b.ativoId).sort(),
    semRotina: barras.filter((b) => b.semRotina).map((b) => b.ativoId).sort(),
    dados: comDados ? ativos.filter((a) => camposEmFalta(a as AtivoSaude).length > 0).map((a) => a.id).sort() : [],
    inspecoes: prazos.filter((p) => p.tipo === "inspecao" && p.estado !== "futuro").map((p) => p.ativoId).sort(),
  };
}

/**
 * A fotografia a usar: a guardada, se for desta semana; senão uma nova (com o estado de agora). `guardar` diz se é nova.
 */
export function fotoDaSemana(guardada: FotoSemana | null, hoje: string, agora: EstadoSemana): { foto: FotoSemana; guardar: boolean } {
  const semana = segundaDe(hoje);
  if (guardada && guardada.semana === semana) return { foto: guardada, guardar: false };
  return { foto: { ...agora, semana, dia: hoje }, guardar: true };
}

export type TipoObjetivo = "problemas" | "inspecoes" | "rotinas" | "dados" | "saude90";
export interface Objetivo {
  id: TipoObjetivo;
  texto: string;
  feitos: number;
  alvo: number;
  feito: boolean;
  /** Os ativos que ainda faltam (para «Ver» e «Tratar»). */
  porFazer: string[];
}

/** Quantos de cada se pedem numa semana: chega para mexer, sem desanimar. */
export const ALVOS: Record<Exclude<TipoObjetivo, "saude90">, number> = { problemas: 2, inspecoes: 2, rotinas: 2, dados: 3 };
export const SAUDE_OBJETIVO = 90;

const plural = (n: number, um: string, varios: string) => (n === 1 ? um : varios);
const TEXTO: Record<Exclude<TipoObjetivo, "saude90">, (n: number) => string> = {
  problemas: (n) => (n === 1 ? "Resolver um problema aberto" : `Resolver ${n} problemas abertos`),
  inspecoes: (n) => `Pôr em dia ${n} ${plural(n, "inspeção", "inspeções")}`,
  rotinas: (n) => `Dar rotina a ${n} ${plural(n, "ativo", "ativos")}`,
  dados: (n) => `Completar os dados de ${n} ${plural(n, "ativo", "ativos")}`,
};
const CAMPO: Record<Exclude<TipoObjetivo, "saude90">, keyof EstadoSemana> = { problemas: "problemas", inspecoes: "inspecoes", rotinas: "semRotina", dados: "dados" };

/** Os (até) três objetivos desta semana: o mais urgente primeiro; se faltar trabalho, a saúde a 90. */
export function objetivosDaSemana(foto: FotoSemana, agora: EstadoSemana, maximo = 3): Objetivo[] {
  const res: Objetivo[] = [];
  for (const id of ["problemas", "inspecoes", "rotinas", "dados"] as const) {
    if (res.length >= maximo) break;
    const antes = foto[CAMPO[id]] as string[];
    if (!antes.length) continue;
    const ainda = new Set(agora[CAMPO[id]] as string[]);
    const alvo = Math.min(antes.length, ALVOS[id]);
    const resolvidos = antes.filter((x) => !ainda.has(x)).length;
    const feitos = Math.min(alvo, resolvidos);
    res.push({ id, texto: TEXTO[id](alvo), feitos, alvo, feito: feitos >= alvo, porFazer: antes.filter((x) => ainda.has(x)) });
  }
  if (res.length < maximo) {
    const ok = agora.valor >= SAUDE_OBJETIVO;
    res.push({
      id: "saude90",
      texto: foto.valor >= SAUDE_OBJETIVO ? `Manter a saúde em ${SAUDE_OBJETIVO} ou mais` : `Pôr a saúde em ${SAUDE_OBJETIVO} ou mais (está em ${agora.valor})`,
      feitos: ok ? 1 : 0, alvo: 1, feito: ok, porFazer: [],
    });
  }
  return res;
}

/** O resumo da semana: como estava a saúde quando começou e o que se resolveu desde então. */
export interface ResumoSemana {
  desde: string;
  antes: number;
  agora: number;
  diferenca: number;
  resolvidos: { problemas: number; inspecoes: number; rotinas: number; dados: number };
  /** «2 problemas resolvidos, 1 rotina nova»: vazio se ainda nada mudou. */
  texto: string;
}
export function resumoDaSemana(foto: FotoSemana, agora: EstadoSemana): ResumoSemana {
  const fora = (antes: readonly string[], depois: readonly string[]) => { const s = new Set(depois); return antes.filter((x) => !s.has(x)).length; };
  const r = {
    problemas: fora(foto.problemas, agora.problemas),
    inspecoes: fora(foto.inspecoes, agora.inspecoes),
    rotinas: fora(foto.semRotina, agora.semRotina),
    dados: fora(foto.dados, agora.dados),
  };
  const partes = [
    r.problemas ? `${r.problemas} ${plural(r.problemas, "problema resolvido", "problemas resolvidos")}` : "",
    r.inspecoes ? `${r.inspecoes} ${plural(r.inspecoes, "inspeção em dia", "inspeções em dia")}` : "",
    r.rotinas ? `${r.rotinas} ${plural(r.rotinas, "rotina nova", "rotinas novas")}` : "",
    r.dados ? `${r.dados} ${plural(r.dados, "ativo completo", "ativos completos")}` : "",
  ].filter(Boolean);
  return {
    desde: foto.dia === foto.semana ? "segunda-feira" : nomeDoDia(foto.dia),
    antes: foto.valor, agora: agora.valor, diferenca: agora.valor - foto.valor, resolvidos: r,
    texto: partes.join(", "),
  };
}

/** As semanas seguidas com os objetivos todos cumpridos, a contar desta (se já está) ou da anterior. */
export function sequenciaDeObjetivos(feitas: readonly string[], semana: string, estaFeita: boolean): number {
  const s = new Set(feitas);
  if (estaFeita) s.add(semana);
  let atual = estaFeita ? semana : segundaDe(new Date(utc(semana) - 7 * 86_400_000).toISOString().slice(0, 10));
  let n = 0;
  while (s.has(atual)) {
    n++;
    atual = new Date(utc(atual) - 7 * 86_400_000).toISOString().slice(0, 10);
  }
  return n;
}

/** O que se guarda neste aparelho, por edifício. Lê com cuidado: pode vir de uma versão antiga ou estragado. */
export interface GuardadoSemana { foto: FotoSemana | null; feitas: string[] }
export function lerGuardadoSemana(bruto: string | null): GuardadoSemana {
  try {
    const v = bruto ? (JSON.parse(bruto) as Partial<GuardadoSemana>) : null;
    const f = v?.foto;
    const lista = (x: unknown): x is string[] => Array.isArray(x) && x.every((y) => typeof y === "string");
    const foto = f && typeof f.semana === "string" && typeof f.dia === "string" && typeof f.valor === "number"
      && lista(f.problemas) && lista(f.semRotina) && lista(f.dados) && lista(f.inspecoes) ? f : null;
    return { foto, feitas: lista(v?.feitas) ? v!.feitas!.slice(-60) : [] };
  } catch {
    return { foto: null, feitas: [] };
  }
}
