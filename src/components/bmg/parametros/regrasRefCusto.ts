// Parâmetros do Método BMG (21/12): as regras da referência real do RH no «Custo por perfil» (RefCustoReal): que empresa serve
// cada €/h, os textos e o aviso de desvio. Só leitura: não muda nenhum cálculo.
import type { EmpresaRef, TipoEmpresaRef } from "@/hooks/bmg/useRefCustos";

/**
 * Os parâmetros com referência real e a empresa que faz o serviço (org_perfil.tipo_negocio).
 * taxaGestor: null — o RH não tem um cargo nem ofício de «Gestor FM» (não se inventa regra).
 */
export const REF_CUSTO_PARAMETRO: Readonly<Record<string, TipoEmpresaRef | null>> = {
  taxaTecnico: "manutencao",
  eurHoraLimpeza: "limpeza",
  taxaConcierge: "concierge",
  taxaGestor: null,
};

/** O parâmetro tem linha de referência real (só as chaves próprias do mapa). */
export const temRefCusto = (chave: string): boolean => Object.prototype.hasOwnProperty.call(REF_CUSTO_PARAMETRO, chave);

/** Sem permissão de ver retribuições, a média da empresa só aparece a partir de quantos técnicos (regra do servidor). */
export const MIN_TECNICOS_MEDIA = 3;

/** A nota da tabela dos ofícios quando o €/h não vem. */
export const NOTA_OFICIOS_OCULTOS = "€/h por ofício só para quem vê retribuições.";

/** A partir de quanto (fração) o desvio entre o valor da versão e o real dá aviso. */
export const LIMIAR_DESVIO = 0.1;

const f2 = new Intl.NumberFormat("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const eurHora = (v: number) => `${f2.format(v)} €/h`;

/** «BM24, Manutenção de Edifícios, Lda» → «BM24». */
export const nomeCurto = (nome: string) => nome.split(",")[0]!.trim() || nome;

const tecnicos = (n: number) => (n === 1 ? "1 técnico" : `${n} técnicos`);

/** O aviso de desvio (ou null): |valor − real| / real ≥ 10 %. */
export function avisoDesvio(valor: number | null, real: number | null, validada: boolean): string | null {
  if (valor == null || real == null || real <= 0) return null;
  const d = (valor - real) / real;
  if (Math.abs(d) < LIMIAR_DESVIO) return null;
  return `${validada ? "O valor validado" : "O valor desta versão"} está ${Math.round(Math.abs(d) * 100)} % ${d > 0 ? "acima" : "abaixo"} do real.`;
}

/** A linha de resumo da empresa. */
export function resumoEmpresa(e: EmpresaRef): string {
  const nome = nomeCurto(e.empresa);
  if (e.tecnicos === 0) return `Sem técnicos com custo no RH da ${nome}${e.sem_custo > 0 ? ` (${tecnicos(e.sem_custo)} sem custo)` : ""}.`;
  if (e.oculto || e.custo_hora == null) return `Real na ${nome} (RH, hoje): ${tecnicos(e.tecnicos)} — valor oculto (menos de ${MIN_TECNICOS_MEDIA} técnicos)`;
  return `Real na ${nome} (RH, hoje): ${eurHora(e.custo_hora)} — ${e.tecnicos === 1 ? "1 técnico" : `média de ${e.tecnicos} técnicos`}`;
}
