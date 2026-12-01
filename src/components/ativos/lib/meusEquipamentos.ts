/**
 * O que `rpc_patrimonio_meus(p_organization_id)` responde, lido com tolerância: os equipamentos, as licenças, as linhas e as viaturas que a empresa entregou a quem está a usar a
 * aplicação (a pessoa vem da conta, nunca do pedido). NUNCA custos: o que a base mandar a mais (um valor, uma renda, uma mensalidade) não passa daqui, porque só se copiam os campos
 * conhecidos. Uma linha sem identificador, ou sem nome onde ele é obrigatório, é IGNORADA, nunca inventada; um termo desconhecido é «sem termo».
 */

/** O estado do termo de entrega de um equipamento: assinado, a aguardar a assinatura, ou sem termo (`null`). */
export type TermoDoItem = "assinado" | "por_assinar";

export interface MeuAtivo {
  id: string;
  codigo: string | null;
  nome: string;
  tipo: string | null;
  numSerie: string | null;
  /** O dia da entrega (AAAA-MM-DD). */
  desde: string | null;
  termo: TermoDoItem | null;
}

export interface MinhaLicenca {
  id: string;
  produto: string;
  desde: string | null;
}

export interface MinhaLinha {
  id: string;
  numero: string;
  /** Só quem pode ver fornecedores recebe o nome do operador. */
  operador: string | null;
  desde: string | null;
}

export interface MinhaViatura {
  id: string;
  matricula: string;
  descricao: string | null;
  codigo: string | null;
  desde: string | null;
}

export interface MeusEquipamentos {
  /** Falso: a conta não está ligada a uma ficha de RH (não é um erro). */
  temFicha: boolean;
  ativos: MeuAtivo[];
  licencas: MinhaLicenca[];
  linhas: MinhaLinha[];
  viaturas: MinhaViatura[];
}

/** O mesmo limite da base (a CHECK da nota do histórico e o ATV84). */
export const DESCRICAO_MIN = 5;
export const DESCRICAO_MAX = 500;

const SEM_NADA: MeusEquipamentos = { temFicha: false, ativos: [], licencas: [], linhas: [], viaturas: [] };

const registo = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

function lista<T>(bruto: unknown, ler: (r: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(bruto)) return [];
  return bruto.flatMap((x) => {
    const r = registo(x);
    const lido = r ? ler(r) : null;
    return lido ? [lido] : [];
  });
}

function ativoDaLinha(r: Record<string, unknown>): MeuAtivo | null {
  const id = texto(r.id);
  const nome = texto(r.nome);
  if (!id || !nome) return null;
  const termo: TermoDoItem | null = r.termo === "assinado" || r.termo === "por_assinar" ? r.termo : null;
  return { id, codigo: texto(r.codigo), nome, tipo: texto(r.tipo), numSerie: texto(r.num_serie), desde: texto(r.desde), termo };
}

function licencaDaLinha(r: Record<string, unknown>): MinhaLicenca | null {
  const id = texto(r.id);
  const produto = texto(r.produto);
  return id && produto ? { id, produto, desde: texto(r.desde) } : null;
}

function linhaDaLinha(r: Record<string, unknown>): MinhaLinha | null {
  const id = texto(r.id);
  const numero = texto(r.numero);
  return id && numero ? { id, numero, operador: texto(r.operador), desde: texto(r.desde) } : null;
}

function viaturaDaLinha(r: Record<string, unknown>): MinhaViatura | null {
  const id = texto(r.id);
  const matricula = texto(r.matricula);
  return id && matricula ? { id, matricula, descricao: texto(r.descricao), codigo: texto(r.codigo), desde: texto(r.desde) } : null;
}

/** O jsonb da base num formato seguro. Uma resposta vazia ou estranha dá «sem ficha» e listas vazias. */
export function meusDaResposta(bruto: unknown): MeusEquipamentos {
  const r = registo(bruto);
  if (!r) return SEM_NADA;
  return {
    temFicha: r.tem_ficha === true,
    ativos: lista(r.ativos, ativoDaLinha),
    licencas: lista(r.licencas, licencaDaLinha),
    linhas: lista(r.linhas, linhaDaLinha),
    viaturas: lista(r.viaturas, viaturaDaLinha),
  };
}

/** Quantos itens há ao todo (zero = estado vazio). */
export const totalDeItens = (m: MeusEquipamentos): number => m.ativos.length + m.licencas.length + m.linhas.length + m.viaturas.length;

/** Como a base trata a descrição: os caracteres de controlo (quebras de linha, tabulações) viram espaços e apara-se. */
export const normalizarDescricao = (texto: string): string => texto.replace(/\p{Cc}+/gu, " ").trim();

/** A descrição serve (entre 5 e 500 caracteres depois de normalizada): a mesma regra da base, para o erro aparecer no campo e não depois de enviar. */
export function descricaoValida(texto: string): boolean {
  const n = normalizarDescricao(texto).length;
  return n >= DESCRICAO_MIN && n <= DESCRICAO_MAX;
}
