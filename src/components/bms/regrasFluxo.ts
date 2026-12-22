// O fluxo simples da BMG (22/12/2026), sem React nem base de dados: Pipeline › Cliente › Edifícios › Ativos.
// As oito fases da base ficam como estão (bmg_beta_negocios.fase); o ecrã mostra quatro passos e, em cada negócio, só o seguinte.
import type { FaseNegocio, Negocio } from "@/lib/bms/tipos";

export type PassoVenda = "conhecer" | "proposta" | "arranque" | "servico";

export const PASSOS_VENDA: readonly { id: PassoVenda; nome: string; dica: string; fases: readonly FaseNegocio[]; entrada: FaseNegocio }[] = [
  { id: "conhecer", nome: "Conhecer", dica: "Quem é e o que precisa", fases: ["lead", "qualificacao"], entrada: "lead" },
  { id: "proposta", nome: "Proposta", dica: "O valor e a resposta", fases: ["orcamento", "proposta"], entrada: "orcamento" },
  { id: "arranque", nome: "Arranque", dica: "Já é cliente, falta preparar", fases: ["contrato", "levantamento"], entrada: "contrato" },
  { id: "servico", nome: "Em serviço", dica: "A trabalhar todos os dias", fases: ["em_servico"], entrada: "em_servico" },
];

/** O passo de uma fase; `null` num negócio perdido. */
export const passoDaFase = (f: FaseNegocio): PassoVenda | null => PASSOS_VENDA.find((p) => p.fases.includes(f))?.id ?? null;

/** Mudar de passo sem perder a fase exata: se já lá está, fica como está. */
export function faseAoMudarPara(passo: PassoVenda, atual: FaseNegocio): FaseNegocio {
  const p = PASSOS_VENDA.find((x) => x.id === passo)!;
  return p.fases.includes(atual) ? atual : p.entrada;
}

export type Seguinte =
  | { tipo: "fase"; rotulo: string; fase: FaseNegocio }
  | { tipo: "valor"; rotulo: string; fase: FaseNegocio }
  | { tipo: "cliente"; rotulo: string }
  | { tipo: "abrir"; rotulo: string; clienteId: string };

/** O único passo seguinte de um negócio. */
export function seguinteDoNegocio(n: Pick<Negocio, "fase" | "cliente_id">): Seguinte | null {
  switch (n.fase) {
    case "lead":
    case "qualificacao":
      return { tipo: "fase", rotulo: "Fazer proposta", fase: "orcamento" };
    case "orcamento":
      return { tipo: "valor", rotulo: "Proposta enviada", fase: "proposta" };
    case "proposta":
      return { tipo: "cliente", rotulo: "O cliente aceitou" };
    case "contrato":
    case "levantamento":
      return n.cliente_id ? { tipo: "abrir", rotulo: "Preparar o arranque", clienteId: n.cliente_id } : { tipo: "cliente", rotulo: "Criar o cliente" };
    case "em_servico":
      return n.cliente_id ? { tipo: "abrir", rotulo: "Abrir o cliente", clienteId: n.cliente_id } : { tipo: "cliente", rotulo: "Criar o cliente" };
    default:
      return null;
  }
}

/** O cliente que já existe com o mesmo nome do negócio (sem olhar a maiúsculas nem a acentos), para não o criar duas vezes. */
export function clienteComONome<T extends { nome: string }>(nome: string, clientes: readonly T[]): T | null {
  const limpo = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const alvo = limpo(nome);
  return alvo ? clientes.find((c) => limpo(c.nome) === alvo) ?? null : null;
}

export type IdArranque = "edificio" | "ativos" | "contrato" | "servico";
export interface PassoArranque {
  id: IdArranque;
  nome: string;
  feito: boolean;
}
export interface EstadoCliente {
  edificios: number;
  /** Edifícios ainda sem nenhum ativo. */
  semAtivos: number;
  contratosAtivos: number;
  /** Há um negócio deste cliente ainda no arranque. */
  porArrancar: boolean;
}

/** O que falta para o cliente estar em serviço, pela ordem natural. */
export function arranqueDoCliente(e: EstadoCliente): { passos: PassoArranque[]; seguinte: IdArranque | null } {
  const passos: PassoArranque[] = [
    { id: "edificio", nome: "Edifício", feito: e.edificios > 0 },
    { id: "ativos", nome: "Ativos", feito: e.edificios > 0 && e.semAtivos === 0 },
    { id: "contrato", nome: "Avença", feito: e.contratosAtivos > 0 },
    { id: "servico", nome: "Em serviço", feito: !e.porArrancar && e.edificios > 0 && e.semAtivos === 0 && e.contratosAtivos > 0 },
  ];
  return { passos, seguinte: passos.find((p) => !p.feito)?.id ?? null };
}

/** Os ativos agrupados por piso, do mais baixo para o mais alto; os que não têm piso ficam no fim. */
export function porPiso<T extends { piso: string | null }>(ativos: readonly T[]): { piso: string; nome: string; ativos: T[] }[] {
  const grupos = new Map<string, T[]>();
  for (const a of ativos) {
    const p = (a.piso ?? "").trim().toUpperCase();
    grupos.set(p, [...(grupos.get(p) ?? []), a]);
  }
  const altura = (p: string) => (p === "" ? Infinity : /^(RC|R\/C|0)$/.test(p) ? 0 : /^-?\d+$/.test(p) ? Number(p) : 900);
  return [...grupos].map(([piso, lista]) => ({ piso, nome: piso === "" ? "Sem piso" : /^-?\d+$/.test(piso) && piso !== "0" ? `Piso ${piso}` : /^(RC|R\/C|0)$/.test(piso) ? "Rés do chão" : `${piso.charAt(0)}${piso.slice(1).toLowerCase()}`, ativos: lista }))
    .sort((a, b) => altura(a.piso) - altura(b.piso) || a.piso.localeCompare(b.piso, "pt"));
}
