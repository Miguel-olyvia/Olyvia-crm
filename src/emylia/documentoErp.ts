// 03/12/2026 (Rúben: «a Eticadata sai, passamos a usar o TOConline; ligar a fatura e as notas de crédito, saber se já foi paga, e
// se der, emitir logo»). As regras puras do documento que a Olyvia manda emitir no ERP (sem rede nem base): as linhas de uma parcela
// pela taxa de IVA, com a soma certa ao cêntimo. A emissão e a leitura estão em erpEticadata.ts (a Edge Function erp-fatura).
import { r2, totaisIva, type Estado, type Negocio, type TotaisIva } from "./motor";
import { totaisAdenda } from "./adendas";
import type { LinhaPagamento } from "./listaPagamentos";

export type TaxaIva = 0 | 6 | 23;
/** Uma linha do documento: a descrição, a base (sem IVA, positiva) e a taxa. */
export interface LinhaDoc { descricao: string; base: number; taxa: TaxaIva }

const PARTE: Record<TaxaIva, string> = { 6: "IVA a 6%", 23: "IVA a 23%", 0: "IVA autoliquidação" };

/** O total com IVA de umas linhas, como o ERP o faz (o IVA de cada linha arredondado ao cêntimo). */
export const totalDasLinhas = (L: readonly LinhaDoc[]): number =>
  r2(L.reduce((s, l) => s + l.base + r2((l.base * l.taxa) / 100), 0));

/** As linhas de uma parcela (o valor com IVA) pela parte de cada taxa no orçamento ou na adenda. A maior linha acerta o cêntimo para que
 *  o total do documento seja exatamente o valor da parcela (é o que a Olyvia regista e o que se compara na verificação automática). */
export function linhasDaParcela(T: Pick<TotaisIva, "mo" | "mat" | "isento" | "total">, valor: number, descricao: string): LinhaDoc[] {
  if (!(valor > 0) || !(T.total > 0)) return [];
  const f = valor / T.total;
  const partes: [TaxaIva, number][] = [[6, T.mo], [23, T.mat], [0, T.isento]];
  const L: LinhaDoc[] = partes.filter(([, b]) => b * f >= 0.005).map(([taxa, b]) => ({ descricao: "", base: r2(b * f), taxa }));
  if (!L.length) return [];
  const varias = L.length > 1;
  for (const l of L) l.descricao = varias ? `${descricao} · ${PARTE[l.taxa]}` : descricao;
  // o acerto ao cêntimo: na maior linha que o consiga (o IVA arredondado pode saltar dois cêntimos de uma vez), o acerto mais pequeno,
  // até 10 cêntimos para cada lado
  const alvo = r2(valor);
  for (const l of [...L].sort((a, b) => b.base - a.base)) {
    const b0 = l.base;
    for (let k = 1; k <= 10 && totalDasLinhas(L) !== alvo; k++) {
      for (const s of [1, -1]) {
        l.base = r2(b0 + (s * k) / 100);
        if (totalDasLinhas(L) === alvo) break;
      }
    }
    if (totalDasLinhas(L) === alvo) break;
    l.base = b0;
  }
  return L;
}

/** 03/12/2026: o documento de uma parcela (as linhas pela taxa de IVA do orçamento ou da adenda), para emitir no TOConline. */
export function documentoDaParcela(S: Estado, d: Negocio, x: LinhaPagamento): LinhaDoc[] {
  if (x.valor == null || x.valor <= 0) return [];
  const a = x.tipo === "adenda" ? d.adendas?.find((y) => y.n === x.adenda) : undefined;
  const T = a ? totaisAdenda(a) : totaisIva(d, S);
  return linhasDaParcela(T, x.valor, a ? `Obra ${d.id} · adenda ${a.n} · ${x.titulo}` : `Obra ${d.id} · ${x.titulo}`);
}
