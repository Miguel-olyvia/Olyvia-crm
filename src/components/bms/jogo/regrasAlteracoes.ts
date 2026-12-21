// BMLar Beta (18/12/2026, especificação 20.2): o cliente pode PEDIR para juntar um equipamento novo ou apagar um que existe. O
// pedido fica em bmg_beta_alteracoes_ativos e só acontece depois de a equipa da BMG aceitar (pode mexer em serviços pagos).
// Aqui estão as regras puras: ler o que vem da base sem confiar, e o que se cria quando a equipa aceita.
import { modeloPorId } from "../tresd/catalogo";
import { categoriaDoModelo } from "../tresd/modeloDoAtivo";
import { nomeDoNivel } from "../tresd/regrasConstrucao";

export type AcaoAlteracao = "juntar" | "apagar";
export type EstadoAlteracao = "pendente" | "aceite" | "recusada";

/** O que o cliente escolheu ao pedir um equipamento novo (vai no JSON `dados`). */
export interface DadosJuntar {
  nome: string;
  /** A forma do equipamento no 3D (a de regrasPlanta: avac, elevador, quadro, extintor, ups, caixa). */
  forma: string;
  /** O modelo do catálogo que o cliente escolheu (só para o desenho enquanto espera). */
  modelo: string | null;
  /** O nível do piso (0 = rés-do-chão). */
  nivel: number;
  x: number;
  z: number;
  rot: 0 | 90 | 180 | 270;
}

export interface AlteracaoAtivo {
  id: string;
  edificioId: string;
  ativoId: string | null;
  acao: AcaoAlteracao;
  /** Só nos pedidos de «juntar», e só se os dados se conseguiram ler. */
  juntar: DadosJuntar | null;
  nota: string | null;
  estado: EstadoAlteracao;
  motivoRecusa: string | null;
  preVisualizacao: boolean;
  criadoEm: string;
  decididoEm: string | null;
}

export const FORMAS_PEDIVEIS = ["avac", "elevador", "quadro", "extintor", "ups", "caixa"] as const;
const NOME_FORMA: Record<string, string> = { avac: "AVAC", elevador: "Elevador", quadro: "Quadro elétrico", extintor: "Extintor", ups: "UPS" };
const num = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);
const texto = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, max) : null);

/** Lê o JSON `dados` de um pedido de «juntar». Devolve null se faltar o essencial (não se inventa um equipamento). */
export function lerDadosJuntar(bruto: unknown): DadosJuntar | null {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return null;
  const d = bruto as Record<string, unknown>;
  const nome = texto(d.nome, 120);
  const forma = texto(d.forma, 20);
  const nivel = num(d.nivel, -5, 60), x = num(d.x, -300, 300), z = num(d.z, -300, 300);
  if (!nome || !forma || !(FORMAS_PEDIVEIS as readonly string[]).includes(forma) || nivel == null || !Number.isInteger(nivel) || x == null || z == null) return null;
  const rot = d.rot === 90 || d.rot === 180 || d.rot === 270 ? d.rot : 0;
  return { nome, forma, modelo: texto(d.modelo, 40), nivel, x, z, rot };
}

/** Lê uma linha de bmg_beta_alteracoes_ativos. Devolve null se a linha não fizer sentido. */
export function lerAlteracao(l: unknown): AlteracaoAtivo | null {
  if (!l || typeof l !== "object") return null;
  const r = l as Record<string, unknown>;
  const id = texto(r.id, 40), edificioId = texto(r.edificio_id, 40), criadoEm = texto(r.created_at, 40);
  const acao = r.acao === "juntar" || r.acao === "apagar" ? r.acao : null;
  const estado = r.estado === "pendente" || r.estado === "aceite" || r.estado === "recusada" ? r.estado : null;
  if (!id || !edificioId || !criadoEm || !acao || !estado) return null;
  const ativoId = texto(r.ativo_id, 40);
  if (acao === "apagar" && !ativoId) return null;
  return {
    id, edificioId, ativoId, acao, estado, criadoEm,
    juntar: acao === "juntar" ? lerDadosJuntar(r.dados) : null,
    nota: texto(r.nota, 500),
    motivoRecusa: texto(r.motivo_recusa, 500),
    preVisualizacao: r.pre_visualizacao === true,
    decididoEm: texto(r.decidido_em, 40),
  };
}

/**
 * O ativo que se cria quando a equipa aceita um pedido de «juntar» (o resto da ficha completa-se depois). A subcategoria é o nome
 * do modelo escolhido («Chiller», «Gerador»): é por ela que o 3D volta a desenhar o mesmo modelo (modeloDoAtivo.idModeloDoAtivo).
 */
export function ativoDoPedido(d: DadosJuntar): { nome: string; tipo: "equipamento"; categoria: string | null; subcategoria: string | null; piso: string; pos_x: number; pos_z: number } {
  const m = d.modelo ? modeloPorId(d.modelo) : undefined;
  const categoria = m ? categoriaDoModelo(m.id) : null;
  return {
    nome: d.nome, tipo: "equipamento", categoria: categoria ?? NOME_FORMA[d.forma] ?? null, subcategoria: m && categoria ? m.nome.slice(0, 80) : null,
    // o piso escreve-se pelo nome («RC», «Piso 1», «Cave»), como os ativos criados na ficha; o número solto («0») não
    piso: nomeDoNivel(d.nivel), pos_x: d.x, pos_z: d.z,
  };
}

/** Os ativos com um pedido de «apagar» à espera (para a marca «à espera da BMG» no 3D). */
export function ativosAEsperaDeSair(lista: readonly AlteracaoAtivo[]): Set<string> {
  return new Set(lista.filter((a) => a.acao === "apagar" && a.estado === "pendente" && a.ativoId).map((a) => a.ativoId!));
}

/** Os equipamentos pedidos que ainda esperam pela BMG (para os desenhar no 3D, marcados). */
export function equipamentosAEspera(lista: readonly AlteracaoAtivo[]): (DadosJuntar & { pedidoId: string })[] {
  return lista.flatMap((a) => (a.acao === "juntar" && a.estado === "pendente" && a.juntar ? [{ ...a.juntar, pedidoId: a.id }] : []));
}

/** O texto de um pedido, para as listas. */
export function resumoDoPedido(a: AlteracaoAtivo, nomeDoAtivo?: string | null): string {
  if (a.acao === "apagar") return `Tirar ${nomeDoAtivo ?? "um equipamento"}`;
  return a.juntar ? `Juntar ${a.juntar.nome}` : "Juntar um equipamento (dados ilegíveis)";
}
