// BMG-Services (fase 1): as regras das ocorrências do lado do ecrã (o servidor volta a verificar tudo; aqui só se explica):
//  - só leitura: ocorrências de outras empresas (pode_editar = false);
//  - porta da corretiva: estimativa → aprovação do cliente → execução. «Iniciar» (e «Resolver») ficam desativados, com o porquê,
//    até haver uma estimativa aprovada (BMG010 no servidor);
//  - material só com a ocorrência por resolver;
//  - o SLA a partir de sla_limite (anel e texto).
import type { EstadoOcorrencia, OcorrenciaResumo } from "@/hooks/bmg/tipos";

export interface Porta {
  ok: boolean;
  /** O porquê, quando não pode (vazio quando pode). */
  porque: string;
}
const sim: Porta = { ok: true, porque: "" };
const nao = (porque: string): Porta => ({ ok: false, porque });

export const SO_LEITURA = "Só leitura: esta ocorrência é de outra empresa.";
export const SO_EXECUCAO = "Pode executar a ocorrência (estado, material e notas); os outros dados são do responsável.";

type Oc = Pick<OcorrenciaResumo, "tipo" | "estado" | "pode_editar" | "pode_aprovar" | "estimativa" | "pode_executar">;

/** Pode executar (avançar o estado, material, notas)? O técnico tem só isto. */
export const podeExecutarOc = (o: Pick<OcorrenciaResumo, "pode_editar" | "pode_executar">): boolean => o.pode_executar ?? o.pode_editar;
/** Nem editar nem executar: ocorrência de outra empresa. */
export const soLeitura = (o: Pick<OcorrenciaResumo, "pode_editar" | "pode_executar">): boolean => !o.pode_editar && !podeExecutarOc(o);

/** A corretiva já tem a estimativa aprovada pelo cliente? */
export const estimativaAprovada = (o: Oc): boolean => o.estimativa?.estado === "aprovada";

/** A porta da corretiva: sem estimativa aprovada não passa a «Em curso» nem a «Resolvida». */
export function portaCorretiva(o: Oc): Porta {
  if (o.tipo !== "corretiva" || estimativaAprovada(o)) return sim;
  const e = o.estimativa;
  if (!e || e.estado === "rascunho" || e.estado === "substituida") return nao("Falta a estimativa de custo: crie-a e envie-a ao cliente. Uma corretiva só arranca com a estimativa aprovada.");
  if (e.estado === "enviada") return nao("A estimativa foi enviada ao cliente e aguarda aprovação. Uma corretiva só arranca com a estimativa aprovada.");
  return nao("O cliente recusou a estimativa: crie uma nova versão e envie-a. Uma corretiva só arranca com a estimativa aprovada.");
}

const ORDEM_ESTADO: Record<EstadoOcorrencia, number> = { aberta: 0, em_curso: 1, resolvida: 2 };
/** Recuar no fluxo (resolvida → em curso/aberta, em curso → aberta): reabrir. */
export const recua = (de: EstadoOcorrencia, para: EstadoOcorrencia): boolean => ORDEM_ESTADO[para] < ORDEM_ESTADO[de];

/** Pode passar ao estado `para`? Avançar: executar ou editar. Recuar/reabrir: só editar (BMG002 no servidor). */
export function podeMudarPara(o: Oc, para: EstadoOcorrencia): Porta {
  if (!podeExecutarOc(o)) return nao(SO_LEITURA);
  if (o.estado === para) return nao("A ocorrência já está neste estado.");
  if (recua(o.estado, para)) return o.pode_editar ? sim : nao("Só o responsável reabre ou recua o estado da ocorrência.");
  if (para === "em_curso" || para === "resolvida") return portaCorretiva(o);
  return sim;
}

/** «Iniciar» (aberta → em curso). */
export const podeIniciar = (o: Oc): Porta => podeMudarPara(o, "em_curso");

/** Criar/alterar/enviar a estimativa (só corretivas por resolver, na própria empresa). */
export function podeEstimar(o: Oc): Porta {
  if (!o.pode_editar) return nao(soLeitura(o) ? SO_LEITURA : "A estimativa é feita pelo responsável da ocorrência.");
  if (o.tipo !== "corretiva") return nao("Só as corretivas têm estimativa.");
  if (o.estado === "resolvida") return nao("A ocorrência está resolvida.");
  if (estimativaAprovada(o)) return nao("A estimativa já foi aprovada pelo cliente.");
  return sim;
}

/** Registar a decisão do cliente (aprovar/recusar) sobre a estimativa enviada. */
export function podeDecidirEstimativa(o: Oc): Porta {
  if (o.tipo !== "corretiva") return nao("Só as corretivas têm estimativa.");
  if (o.estimativa?.estado !== "enviada") return nao("Só se aprova ou recusa uma estimativa enviada ao cliente.");
  if (!o.pode_aprovar) return nao("Sem permissão para registar a aprovação do cliente.");
  return sim;
}

/** Acrescentar uma nota à linha do tempo (bmg_nota_ocorrencia). */
export const podeNota = (o: Oc): Porta => (podeExecutarOc(o) ? sim : nao(SO_LEITURA));

/** Registar material usado. */
export function podeRegistarMaterial(o: Oc): Porta {
  if (!podeExecutarOc(o)) return nao(SO_LEITURA);
  if (o.estado === "resolvida") return nao("A ocorrência está resolvida: reabra-a para registar material.");
  return sim;
}

/** Os passos da corretiva para o indicador (estimativa → aprovação → execução → resolvida) e o atual. */
export const PASSOS_CORRETIVA = ["Estimativa", "Aprovação do cliente", "Execução", "Resolvida"] as const;
export function passoCorretiva(o: Oc): number {
  if (o.estado === "resolvida") return 3;
  if (o.estado === "em_curso") return 2;
  if (estimativaAprovada(o)) return 2;
  if (o.estimativa?.estado === "enviada") return 1;
  return 0;
}

export type TomSla = "bom" | "info" | "medio" | "mau" | "sem";
export interface Sla {
  tom: TomSla;
  texto: string;
  /** Fração do prazo já gasta (0–1+); null sem SLA. */
  gasto: number | null;
}

function duracao(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h${m % 60 ? ` ${m % 60} min` : ""}`;
  return `${Math.floor(h / 24)} dias`;
}

/** O SLA da ocorrência (slaOc do protótipo, a partir de sla_limite). */
export function estadoSla(o: Pick<OcorrenciaResumo, "estado" | "sla_horas" | "sla_limite" | "criada_em" | "resolvida_em">, agora: number = Date.now()): Sla {
  if (!o.sla_limite || !o.sla_horas) return { tom: "sem", texto: "Sem SLA", gasto: null };
  const lim = new Date(o.sla_limite).getTime();
  const ini = new Date(o.criada_em).getTime();
  const total = Math.max(1, lim - ini);
  if (o.estado === "resolvida") {
    const r = o.resolvida_em ? new Date(o.resolvida_em).getTime() : agora;
    const fora = r > lim;
    return { tom: fora ? "medio" : "bom", texto: fora ? "Resolvida fora do SLA" : "Dentro do SLA", gasto: Math.min(1, (r - ini) / total) };
  }
  const falta = lim - agora;
  const gasto = (agora - ini) / total;
  if (falta < 0) return { tom: "mau", texto: `SLA ultrapassado há ${duracao(-falta)}`, gasto };
  return { tom: falta < total * 0.3 ? "medio" : "info", texto: `Faltam ${duracao(falta)}`, gasto };
}

/** Os estados pela ordem do fluxo (para o seletor do estado em linha). */
export const ESTADOS_OCORRENCIA: readonly EstadoOcorrencia[] = ["aberta", "em_curso", "resolvida"];

/**
 * As passagens permitidas a partir do estado atual (o seletor do estado em linha mostra só estas), pelas mesmas regras de
 * podeMudarPara: o técnico (só executar) avança; o responsável (editar) também recua; a corretiva sem estimativa aprovada não
 * passa a «Em curso» nem a «Resolvida»; ocorrências de outras empresas não mudam.
 */
export const passagensPermitidas = (o: Oc): EstadoOcorrencia[] => ESTADOS_OCORRENCIA.filter((e) => podeMudarPara(o, e).ok);
