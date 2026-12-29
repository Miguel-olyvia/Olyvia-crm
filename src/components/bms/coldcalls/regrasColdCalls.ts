// Cold calls (29/12/2026, migração 20270187000000 e função bmg-apollo): quem se liga hoje, o que deu cada chamada e a procura no Apollo.
import type { Tom } from "../pecas";
import { diaPorExtenso, normalizar } from "../tarefas/regrasTarefas";

export type EstadoFrio = "por_ligar" | "a_tentar" | "voltar" | "interessado" | "sem_interesse" | "nao_ligar";
export type ResultadoFrio = "nao_atendeu" | "voltar" | "interessado" | "sem_interesse" | "nao_ligar";
export interface Frio {
  id: string; apollo_id: string | null; nome: string; cargo: string | null; empresa: string | null; empresa_site: string | null; empresa_telefone: string | null; setor: string | null; trabalhadores: number | null;
  cidade: string | null; telefone: string | null; email: string | null; linkedin: string | null; notas: string | null; estado: EstadoFrio; chamadas: number; ultima_chamada_em: string | null; proximo_contacto: string | null;
  negocio_id: string | null; tem_email: boolean | null; tem_telemovel: boolean | null; revelado_em: string | null; telemovel: "nao_pedido" | "a_chegar" | "chegou" | "nao_ha"; created_at: string;
}
export interface ChamadaFria { id: string; resultado: ResultadoFrio; nota: string | null; quem_nome: string | null; created_at: string }
export interface EstadoFrios { gastos: number; limite: number; pode_limite: boolean; hoje: number }
export interface PessoaProcurada { id: string; nome: string; cargo: string | null; empresa: string | null; tem_email: boolean; tem_telemovel: boolean; na_lista: EstadoFrio | null }

export const NOME_ESTADO: Record<EstadoFrio, { nome: string; tom: Tom }> = {
  por_ligar: { nome: "Por ligar", tom: "azul" }, a_tentar: { nome: "Não atendeu", tom: "aviso" }, voltar: { nome: "Voltar a ligar", tom: "aviso" },
  interessado: { nome: "Interessado", tom: "ok" }, sem_interesse: { nome: "Sem interesse", tom: "neutro" }, nao_ligar: { nome: "Não contactar", tom: "alerta" },
};
export const NOME_RESULTADO: Record<ResultadoFrio, string> = { nao_atendeu: "Não atendeu", voltar: "Pediu para voltar a ligar", interessado: "Tem interesse", sem_interesse: "Não tem interesse", nao_ligar: "Não quer ser contactado" };
export const pedeDia = (r: ResultadoFrio | null): boolean => r === "nao_atendeu" || r === "voltar";
export const vivo = (f: Pick<Frio, "estado">): boolean => ["por_ligar", "a_tentar", "voltar"].includes(f.estado);
/** O número a que se liga: o da pessoa, ou o geral da empresa. */
export const numeroDe = (f: Pick<Frio, "telefone" | "empresa_telefone">): { numero: string; geral: boolean } | null => (f.telefone ? { numero: f.telefone, geral: false } : f.empresa_telefone ? { numero: f.empresa_telefone, geral: true } : null);

/** A fila de hoje: primeiro o que se combinou, pela data; depois quem nunca se ligou e já tem número. */
export function filaDeHoje<T extends Frio>(l: readonly T[], hoje: string): T[] {
  const combinados = l.filter((f) => (f.estado === "voltar" || f.estado === "a_tentar") && (!f.proximo_contacto || f.proximo_contacto <= hoje)).sort((a, b) => Number(b.estado === "voltar") - Number(a.estado === "voltar") || (a.proximo_contacto ?? "").localeCompare(b.proximo_contacto ?? ""));
  return [...combinados, ...l.filter((f) => f.estado === "por_ligar" && numeroDe(f)).sort((a, b) => Number(!!b.telefone) - Number(!!a.telefone) || a.created_at.localeCompare(b.created_at))];
}
export type GrupoFrio = "hoje" | "depois" | "sem_numero" | "fechados";
export function gruposFrios(l: readonly Frio[], hoje: string): Record<GrupoFrio, Frio[]> {
  const fila = filaDeHoje(l, hoje), ids = new Set(fila.map((f) => f.id)), resto = l.filter((f) => !ids.has(f.id));
  return {
    hoje: fila, sem_numero: resto.filter((f) => f.estado === "por_ligar"),
    depois: resto.filter((f) => f.estado === "voltar" || f.estado === "a_tentar").sort((a, b) => (a.proximo_contacto ?? "").localeCompare(b.proximo_contacto ?? "")),
    fechados: resto.filter((f) => !vivo(f)).sort((a, b) => (b.ultima_chamada_em ?? "").localeCompare(a.ultima_chamada_em ?? "")),
  };
}
export const procurarFrios = (l: readonly Frio[], t: string): Frio[] => { const q = normalizar(t.trim()); return q ? l.filter((f) => normalizar([f.nome, f.empresa, f.cargo, f.cidade, f.setor].filter(Boolean).join(" ")).includes(q)) : [...l]; };
export const notaDaData = (f: Pick<Frio, "estado" | "proximo_contacto">, hoje: string): string | null => {
  if (!f.proximo_contacto || !vivo(f)) return null;
  return f.proximo_contacto < hoje ? `Era para ${diaPorExtenso(f.proximo_contacto)}` : f.proximo_contacto === hoje ? "Combinado para hoje" : `A ${diaPorExtenso(f.proximo_contacto)}`;
};
/** Meta do dia: só para dar ritmo. */
export const META_DIA = 20;

/** O que ainda se pode pedir ao Apollo sobre este contacto. */
export const podePedir = (f: Frio): { contacto: boolean; telemovel: boolean } => ({
  contacto: !!f.apollo_id && !f.revelado_em && f.estado !== "nao_ligar",
  telemovel: !!f.apollo_id && f.telemovel === "nao_pedido" && f.estado !== "nao_ligar" && !f.telefone && f.tem_telemovel !== false,
});
export const cabem = (e: EstadoFrios | undefined, creditos: number): boolean => !!e && e.gastos + creditos <= e.limite;

// ---------- a procura ----------
/** O texto que aparece e o que o Apollo entende: lá os cargos e os setores estão em inglês. */
export const CARGOS: readonly { nome: string; valores: string[] }[] = [
  { nome: "Facility manager", valores: ["facility manager", "facilities manager", "gestor de instalações"] },
  { nome: "Administrador de condomínios", valores: ["property manager", "condominium manager", "gestor de condomínios"] },
  { nome: "Diretor de operações", valores: ["operations director", "operations manager", "diretor de operações"] },
  { nome: "Diretor geral", valores: ["general manager", "managing director", "diretor geral"] },
  { nome: "Compras", valores: ["procurement manager", "diretor de compras"] },
  { nome: "Office manager", valores: ["office manager"] },
  { nome: "Diretor de hotel", valores: ["hotel manager", "diretor de hotel"] },
  { nome: "Manutenção", valores: ["maintenance manager", "responsável de manutenção"] },
];
export const LOCAIS: readonly { nome: string; valor: string }[] = [
  { nome: "Lisboa", valor: "Lisbon, Portugal" }, { nome: "Porto", valor: "Porto, Portugal" }, { nome: "Setúbal", valor: "Setúbal, Portugal" }, { nome: "Braga", valor: "Braga, Portugal" }, { nome: "Faro", valor: "Faro, Portugal" }, { nome: "Todo o país", valor: "Portugal" },
];
export const SETORES: readonly { nome: string; valor: string }[] = [
  { nome: "Imobiliário", valor: "real estate" }, { nome: "Hotéis", valor: "hospitality" }, { nome: "Saúde", valor: "hospital & health care" }, { nome: "Escolas", valor: "education management" }, { nome: "Ginásios", valor: "health, wellness & fitness" }, { nome: "Lojas", valor: "retail" }, { nome: "Tecnologia", valor: "information technology & services" },
];
export const TAMANHOS: readonly { nome: string; valor: string }[] = [{ nome: "Até 50", valor: "1,50" }, { nome: "51 a 200", valor: "51,200" }, { nome: "201 a 1000", valor: "201,1000" }, { nome: "Mais de 1000", valor: "1001,1000000" }];
export interface FormProcura { cargos: string[]; outroCargo: string; locais: string[]; setores: string[]; tamanhos: string[]; palavra: string }
export const PROCURA_VAZIA: FormProcura = { cargos: ["Facility manager"], outroCargo: "", locais: ["Lisbon, Portugal"], setores: [], tamanhos: [], palavra: "" };
export function pedidoDaProcura(f: FormProcura): { cargos: string[]; locais: string[]; setores: string[]; tamanhos: string[]; palavra: string } | null {
  const cargos = [...CARGOS.filter((c) => f.cargos.includes(c.nome)).flatMap((c) => c.valores), ...(f.outroCargo.trim() ? [f.outroCargo.trim()] : [])];
  if (!cargos.length && !f.setores.length && !f.palavra.trim()) return null;
  // sem lugar escolhido procura-se no país, nunca no mundo inteiro. A função só lê 20 valores de cada
  return { cargos: cargos.slice(0, 20), locais: f.locais.length ? f.locais : ["Portugal"], setores: f.setores, tamanhos: f.tamanhos, palavra: f.palavra.trim() };
}
