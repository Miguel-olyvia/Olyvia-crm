// BMLar Beta (18/12/2026, especificação 20.4 fase 4 «Edifício vivo» e 20.5 A): as regras do visor 3D do edifício na ficha e no
// portal. Puras e testadas; não importam React nem three.
//  - a cor de cada ativo no 3D (a da barra «Em dia»; um problema ou um estado de alerta ganha sempre) e a legenda com contagens;
//  - o marcador que cada ativo leva por cima (problema ou à espera da BMG; na vista «Todos» só os problemas);
//  - os equipamentos pedidos pelo cliente que ainda esperam pela BMG, no sítio pedido («fantasmas»);
//  - o que mudou entre duas leituras das tarefas: uma tarefa que deixou de estar em curso e aparece concluída festeja-se uma vez;
//  - os textos do cartão do ativo (o estado por palavras e as datas curtas).
import { NOME_ESTADO, type EstadoAtivo } from "@/lib/bms/tipos";
import type { DadosJuntar } from "../jogo/regrasAlteracoes";
import type { BarraAtivo, CorBarra } from "../jogo/regrasSaude";
import { MEDIDAS, temAlerta, type Forma, type Planta } from "./regrasPlanta";

/** O que a legenda diz de cada cor (nunca se mostra a cor sozinha: vai sempre com este texto ou com um ícone). */
export const NOME_COR: Record<CorBarra, string> = {
  verde: "Em dia",
  amarelo: "A aproximar-se",
  vermelho: "Atrasado ou com problema",
  cinza: "Sem rotina",
};
export const ORDEM_CORES: readonly CorBarra[] = ["verde", "amarelo", "vermelho", "cinza"];

type Barras = Readonly<Record<string, Pick<BarraAtivo, "cor" | "problema"> | undefined>>;
type Estados = Readonly<Record<string, EstadoAtivo | undefined>>;

/**
 * A cor de cada ativo no 3D. Vem da barra «Em dia»; um problema aberto ou um estado de alerta (avaria, reparação, fora de serviço)
 * é sempre vermelho. Um ativo sem barra (a saúde ainda não se leu, ou falhou) só aparece se estiver em alerta: não se inventa
 * «em dia» nem «sem rotina».
 */
export function coresDoVisor(ids: readonly string[], barras: Barras | null | undefined, estados: Estados): Record<string, CorBarra> {
  const out: Record<string, CorBarra> = {};
  for (const id of ids) {
    const b = barras?.[id];
    if (b?.problema || temAlerta(estados[id])) out[id] = "vermelho";
    else if (b) out[id] = b.cor;
  }
  return out;
}

/** Quantos ativos há de cada cor (para a legenda). */
export function contarCores(cores: Readonly<Record<string, CorBarra>>): Record<CorBarra, number> {
  const n: Record<CorBarra, number> = { verde: 0, amarelo: 0, vermelho: 0, cinza: 0 };
  for (const c of Object.values(cores)) n[c] += 1;
  return n;
}

export type MarcadorAtivo = "problema" | "espera";

/**
 * O marcador por cima de cada ativo: «problema» (barra com problema ou estado de alerta) ou «espera» (o cliente pediu para o tirar e
 * a BMG ainda não decidiu). O problema ganha. Na vista «Todos» ficam só os problemas, para os marcadores não taparem o edifício.
 */
export function marcadoresDoVisor(p: {
  ids: readonly string[];
  barras: Barras | null | undefined;
  estados: Estados;
  aEsperaDeSair: ReadonlySet<string>;
  todos: boolean;
}): Record<string, MarcadorAtivo> {
  const out: Record<string, MarcadorAtivo> = {};
  for (const id of p.ids) {
    if (p.barras?.[id]?.problema || temAlerta(p.estados[id])) out[id] = "problema";
    else if (!p.todos && p.aEsperaDeSair.has(id)) out[id] = "espera";
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------- pedidos à espera

/** Um equipamento pedido pelo cliente, ainda por validar, no sítio pedido (x e z a contar do canto da laje, como as colocações). */
export interface FantasmaVisor {
  pedidoId: string;
  nome: string;
  /** A chave do piso na planta. */
  piso: string;
  x: number;
  z: number;
  rot: 0 | 90 | 180 | 270;
  forma: Exclude<Forma, "espaco" | "balcao">;
  /** O modelo do catálogo que o cliente escolheu (quem desenha confirma que existe). */
  modelo: string | null;
  larg: number;
  prof: number;
  alt: number;
}

const FORMAS_FANTASMA: readonly FantasmaVisor["forma"][] = ["avac", "elevador", "quadro", "extintor", "ups", "caixa"];

/**
 * Onde se desenha cada equipamento pedido. O pedido traz o nível do piso e a posição em metros absolutos (como pos_x e pos_z): se
 * o piso não existe na planta, o pedido não se desenha (continua na lista dos pedidos); a posição fica sempre dentro da laje.
 */
export function fantasmasDoVisor(pedidos: readonly (DadosJuntar & { pedidoId: string })[], planta: Pick<Planta, "pisos" | "largura" | "profundidade" | "origemX" | "origemZ">): FantasmaVisor[] {
  const out: FantasmaVisor[] = [];
  for (const d of pedidos) {
    const piso = planta.pisos.find((p) => p.nivel === d.nivel);
    if (!piso) continue;
    const forma = (FORMAS_FANTASMA as readonly string[]).includes(d.forma) ? (d.forma as FantasmaVisor["forma"]) : "caixa";
    const m = MEDIDAS[forma];
    out.push({
      pedidoId: d.pedidoId, nome: d.nome, piso: piso.chave, rot: d.rot, forma, modelo: d.modelo,
      x: Math.min(planta.largura, Math.max(0, d.x - planta.origemX)),
      z: Math.min(planta.profundidade, Math.max(0, d.z - planta.origemZ)),
      larg: m.larg, prof: m.prof, alt: m.alt,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------- tarefas entre leituras

/** Onde estava o boneco de uma tarefa. */
export interface SitioTarefa { tarefaId: string; piso: string; x: number; z: number }

/** O que se lembra entre duas leituras: as tarefas em curso e as que saíram há pouco (à espera de se saber se ficaram concluídas). */
export interface MemoriaTarefas {
  emCurso: Readonly<Record<string, SitioTarefa>>;
  aSair: Readonly<Record<string, SitioTarefa & { desde: number }>>;
}
export const MEMORIA_VAZIA: MemoriaTarefas = { emCurso: {}, aSair: {} };
/** Quanto tempo se espera pela leitura que diz que a tarefa ficou concluída (as duas leituras não chegam ao mesmo tempo). */
export const ESPERA_CONCLUSAO_MS = 120_000;

/**
 * Compara a leitura nova com a anterior. Uma tarefa que deixou de estar em curso fica «a sair»; festeja-se (uma vez, no sítio onde
 * o boneco estava) quando aparece nas concluídas. Se não aparecer a tempo (foi cancelada, ou voltou atrás), esquece-se sem festa.
 * A primeira leitura nunca festeja: o que já estava concluído ao abrir não é novidade.
 */
export function seguirTarefas(mem: MemoriaTarefas, emCursoAgora: readonly SitioTarefa[], concluidas: ReadonlySet<string>, agora: number): { mem: MemoriaTarefas; festejar: SitioTarefa[] } {
  const emCurso: Record<string, SitioTarefa> = {};
  for (const b of emCursoAgora) emCurso[b.tarefaId] = { tarefaId: b.tarefaId, piso: b.piso, x: b.x, z: b.z };
  const aSair: Record<string, SitioTarefa & { desde: number }> = {};
  for (const [id, s] of Object.entries(mem.aSair)) if (!emCurso[id]) aSair[id] = s;
  for (const [id, s] of Object.entries(mem.emCurso)) if (!emCurso[id] && !aSair[id]) aSair[id] = { ...s, desde: agora };
  const festejar: SitioTarefa[] = [];
  for (const [id, s] of Object.entries(aSair)) {
    if (concluidas.has(id)) {
      festejar.push({ tarefaId: s.tarefaId, piso: s.piso, x: s.x, z: s.z });
      delete aSair[id];
    } else if (agora - s.desde > ESPERA_CONCLUSAO_MS) {
      delete aSair[id];
    }
  }
  return { mem: { emCurso, aSair }, festejar };
}

/** Há tarefas que saíram e ainda não se sabe como acabaram (enquanto houver, continua-se a ler as concluídas). */
export const haTarefasASair = (mem: MemoriaTarefas): boolean => Object.keys(mem.aSair).length > 0;

// ---------------------------------------------------------------------------------------------------------------- cartão do ativo

/**
 * O estado do ativo por palavras (título do cartão): o estado de alerta do próprio ativo ganha; depois o problema reportado, o
 * atraso, o «quase», o «em dia» e o «sem rotina». Sem barra e sem alerta não se afirma nada (null).
 */
export function estadoEmPalavras(barra: Pick<BarraAtivo, "cor" | "problema" | "semRotina" | "valor"> | null | undefined, estado: EstadoAtivo): { cor: CorBarra; texto: string } | null {
  if (temAlerta(estado)) return { cor: "vermelho", texto: NOME_ESTADO[estado] };
  if (!barra) return null;
  if (barra.problema) return { cor: "vermelho", texto: "Com problema por resolver" };
  if (barra.semRotina) return { cor: "cinza", texto: "Sem rotina" };
  if (barra.cor === "vermelho") return { cor: "vermelho", texto: "Atrasado" };
  if (barra.cor === "amarelo") return { cor: "amarelo", texto: "A aproximar-se da data" };
  return { cor: "verde", texto: "Em dia" };
}

const DIA_MES = new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "long", timeZone: "Europe/Lisbon" });
const ANO = new Intl.DateTimeFormat("pt-PT", { year: "numeric", timeZone: "Europe/Lisbon" });

/** «12 de janeiro» (dia de Lisboa); com o ano quando não é o de agora: «12 de janeiro de 2027». Data inválida ou vazia: null. */
export function dataCurta(d: Date | null | undefined, agora: Date = new Date()): string | null {
  if (!d || Number.isNaN(d.getTime())) return null;
  const ano = ANO.format(d);
  return ano === ANO.format(agora) ? DIA_MES.format(d) : `${DIA_MES.format(d)} de ${ano}`;
}

/**
 * De que lado do 3D fica o cartão do ativo em ecrãs largos, para não tapar o ativo em que se tocou: `xToque` é onde foi o toque,
 * de 0 (esquerda) a 1 (direita). Sem toque (escolhido na lista: a câmara centra o ativo), fica à direita.
 */
export const ladoDoCartao = (xToque: number | null | undefined): "esquerda" | "direita" =>
  xToque != null && Number.isFinite(xToque) && xToque > 0.55 ? "esquerda" : "direita";
