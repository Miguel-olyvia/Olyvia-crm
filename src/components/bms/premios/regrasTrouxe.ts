// Quem trouxe: as regras do campo da lead e da mudança da avença. A base volta a verificar tudo.
import { numeroOuNulo } from "@/lib/bms/tipos";

export interface Colega { id: string; nome: string; empresa: string }
export interface Escrita { negocio_id: string | null; aumento_id: string | null; quem_id: string; quem: string; /** Foi o próprio que indicou, nos Prémios. */ pelo_colega: boolean; por_confirmar: boolean; recusada: boolean; paga: boolean }
export interface AumentoAvenca { id: string; contrato_id: string; antes: number; depois: number; desde: string; aplicado: boolean; nota: string | null }
export interface Trouxe { gere: boolean; pessoas: Colega[]; escritas: Escrita[]; aumentos: AumentoAvenca[] }

const simples = (t: string): string => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Os colegas que servem ao que se escreveu: cada palavra é o princípio de um nome. */
export function procurarColegas(l: readonly Colega[], texto: string, max = 6): Colega[] {
  const p = simples(texto).split(/\s+/).filter(Boolean);
  if (!p.length) return [];
  return l.filter((c) => { const nomes = simples(`${c.nome} ${c.empresa}`).split(/\s+/); return p.every((x) => nomes.some((n) => n.startsWith(x))); }).slice(0, max);
}
/** Porque é que já não se muda aqui, ou null. */
export const presoPorque = (e: Escrita | undefined, gere: boolean): string | null =>
  !e ? null : e.pelo_colega ? "Foi o próprio que indicou, nos Prémios." : e.paga ? "Já se registou um prémio por isto." : e.recusada && !gere ? "Quem gere os prémios decidiu que esta não conta." : !e.por_confirmar && !gere ? "Já foi confirmado por quem gere os prémios." : null;

export interface FormAvenca { valor: string; desde: string; nota: string; quem: string | null }
/** O dia 1 do mês que vem, que é quando uma avença costuma mudar. */
export const proximoMes = (hoje: string): string => { const [a, m] = hoje.split("-").map(Number) as [number, number]; return m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, "0")}-01`; };
/** Mais uma percentagem, ao cêntimo e como se escreve. */
export const comPercentagem = (valor: number, pct: number): string => (Math.round(valor * (100 + pct)) / 100).toFixed(2).replace(".", ",");
export function contaDaAvenca(antes: number, escrito: string): { valor: number; diferenca: number; pct: number } | null {
  const v = numeroOuNulo(escrito);
  if (v == null || !(v > 0) || !(antes > 0)) return null;
  const valor = Math.round(v * 100) / 100, diferenca = Math.round((valor - antes) * 100) / 100;
  return { valor, diferenca, pct: Math.round((diferenca / antes) * 1000) / 10 };
}
export function faltaNaAvenca(f: FormAvenca, antes: number, inicio: string, fim: string | null): string | null {
  const c = contaDaAvenca(antes, f.valor);
  if (!c) return "Escreve o valor novo.";
  if (c.diferenca === 0) return "A avença já é essa.";
  if (!f.desde) return "Escolhe a partir de que dia.";
  return f.desde < inicio || (fim && f.desde > fim) ? "Escolhe um dia dentro do contrato." : null;
}
