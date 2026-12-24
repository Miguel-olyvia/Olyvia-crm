// «Ver como»: as regras puras (23/12/2026).
export interface PapelDaConta { empresa_id: string; empresa: string; papel: string; codigo: string | null }
export interface ContaDaEquipa { id: string; nome: string; email: string | null; sou_eu: boolean; papeis: PapelDaConta[] }

export type GrupoVer = "equipa" | "tecnicos" | "clientes" | "fornecedores";
export const GRUPOS_VER: readonly { id: GrupoVer; nome: string; explica: string }[] = [
  { id: "equipa", nome: "Equipa", explica: "O menu e os ecrãs de quem tem conta na plataforma." },
  { id: "tecnicos", nome: "Técnicos", explica: "O que cada um está a fazer agora. Toca num para ver o ecrã dele." },
  { id: "clientes", nome: "Clientes", explica: "O portal, com os edifícios, a proposta e os pedidos." },
  { id: "fornecedores", nome: "Fornecedores", explica: "O portal onde gerem os serviços e os técnicos deles." },
];
export const lerGrupoVer = (v: string | null): GrupoVer => GRUPOS_VER.find((g) => g.id === v)?.id ?? "equipa";

/** Uma pessoa numa empresa: quem trabalha em duas aparece nas duas, porque vê coisas diferentes em cada uma. */
export interface EntradaDaEquipa { conta: ContaDaEquipa; empresaId: string; papeis: string }
/** A equipa por empresa, pela ordem em que a base as dá (a BMG Services primeiro). */
export function porEmpresa(contas: readonly ContaDaEquipa[], mae: string): { id: string; nome: string; pessoas: EntradaDaEquipa[] }[] {
  const grupos = new Map<string, { id: string; nome: string; pessoas: EntradaDaEquipa[] }>();
  for (const conta of contas) for (const p of conta.papeis) {
    const g = grupos.get(p.empresa_id) ?? { id: p.empresa_id, nome: p.empresa, pessoas: [] };
    const ja = g.pessoas.find((x) => x.conta.id === conta.id);
    if (ja) ja.papeis += `, ${p.papel}`; else g.pessoas.push({ conta, empresaId: p.empresa_id, papeis: p.papel });
    grupos.set(p.empresa_id, g);
  }
  return [...grupos.values()].sort((a, b) => Number(b.id === mae) - Number(a.id === mae) || a.nome.localeCompare(b.nome, "pt"));
}

const simples = (t: string): string => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Procura por qualquer das palavras escritas, sem ligar a acentos nem maiúsculas. */
export const procurar = <T,>(lista: readonly T[], texto: string, onde: (x: T) => readonly (string | null | undefined)[]): T[] => {
  const palavras = simples(texto).split(/\s+/).filter(Boolean);
  return palavras.length ? lista.filter((x) => { const t = simples(onde(x).filter(Boolean).join(" ")); return palavras.every((p) => t.includes(p)); }) : [...lista];
};
