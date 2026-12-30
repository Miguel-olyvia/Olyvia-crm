// As vendas como estão agora: em que passo vai cada negócio, o que se diz dele e o que se faz a seguir. Uma só conta para o Pipeline e
// para o «Hoje», para os dois dizerem sempre o mesmo.
import { useMemo } from "react";
import { diaMes } from "@/components/bms/cobrancas/regrasCobrancas";
import { hoje } from "@/components/bms/contratos/regrasContratos";
import { avisoDaEntrada } from "@/components/bms/percurso/regrasEntradas";
import { oQueFalta } from "@/components/bms/percurso/regrasLevantamento";
import { avisoDaEtapa, etapaDoLevantamento, passoDoNegocio, seguinteDaEtapa } from "@/components/bms/percurso/regrasVias";
import { avisoDoNegocio, passoDaFase, seguinteDoNegocio, type Seguinte } from "@/components/bms/regrasFluxo";
import { useNegocios } from "@/hooks/bms/useBms";
import { useFormularioBms } from "@/hooks/bms/useEntradasBms";
import { useMedidas } from "@/hooks/bms/useLevantamentoBms";
import { useNegociosUnicos } from "@/hooks/bms/useOrcamentoBms";
import { useSituacoesVenda } from "@/hooks/bms/usePercursoBms";
import { useTemVias } from "@/hooks/bms/useViasBms";
import type { Negocio } from "@/lib/bms/tipos";

export const diaCurto = diaMes;

export function useVendasBms({ refazerMs }: { /** Volta a ler os negócios sozinho, mesmo com a entrada automática desligada. */ refazerMs?: number } = {}) {
  const entrada = useFormularioBms();
  // com a entrada ligada, uma lead nova aparece sem ter de se atualizar a página
  const { data: todos, isLoading, isFetching, error, refetch } = useNegocios(undefined, { refazerMs: entrada.formulario?.ativo ? 60_000 : refazerMs });
  const unicos = useNegociosUnicos();
  /** Orçamenta-se um trabalho de uma só vez: não precisa de levantamento, só de se saber onde é. */
  const unico = (n: Pick<Negocio, "id" | "valor_unico">) => n.valor_unico != null || !!unicos.data?.unicos.has(n.id);
  /** Orçamenta-se à mão, sem ver primeiro o edifício. */
  const livre = (n: Pick<Negocio, "id" | "valor_unico">) => !unico(n) && !!unicos.data?.livres.has(n.id);
  // um trabalho de uma só vez já feito e pago sai daqui; um negócio renovado continua no novo: contá-lo outra vez dobrava o cliente
  const negocios = useMemo(() => todos?.filter((n) => !n.renovado_por && !n.concluido_em), [todos]);
  const vendas = useSituacoesVenda(), vias = useTemVias(), dia = hoje();
  // o levantamento vem antes do orçamento; sem o SQL dele, tudo segue como antes
  const idsEdificios = useMemo(() => (negocios ?? []).flatMap((n) => (n.edificio_id && n.fase !== "perdido" ? [n.edificio_id] : [])), [negocios]);
  const levantamento = useMedidas(idsEdificios);
  const medidasDe = (n: Negocio) => (n.edificio_id ? levantamento.porEdificio.get(n.edificio_id) : undefined);
  const falta = (n: Negocio) => unico(n) ? !n.edificio_id : livre(n) ? false : !levantamento.semSql && !levantamento.error && !!oQueFalta(n.servicos, n.edificio_id, medidasDe(n));
  // uma proposta já respondida a refazer fica no Orçamento; o levantamento é antes da primeira
  // (enquanto não se sabe tudo, ou se a base não tem as duas vias, o negócio fica no passo da fase dele, como antes)
  const etapa = (n: Negocio) => ((unico(n) && n.edificio_id) || livre(n) ? null : !vias.tem || !vendas.lidas || vendas.porNegocio.has(n.id) || (!levantamento.lidas && !(n.edificio_id && medidasDe(n))) ? null : etapaDoLevantamento(n, falta(n), Date.now()));
  const situacao = (n: Negocio) => vendas.porNegocio.get(n.id);
  /** Já se leu tudo o que decide o passo seguinte (ou já se sabe que falhou). */
  const lido = vendas.lidas && vias.lidas && (levantamento.lidas || !!levantamento.error || !levantamento.aLer);
  return {
    /** A base já deixa enviar um orçamento feito à mão (migração 20270191200000). */ temLivre: !todos?.length || todos.some((n) => n.fecha_pessoa_id !== undefined),
    negocios, /** Com os que já se renovaram: só para as contas do ano. */ todos, isLoading, /** Está a reler-se: um negócio acabado de criar pode ainda não estar na lista. */ aReler: isFetching, error, refetch, entrada, vendas, vias, levantamento, dia, medidasDe, unico, livre, falta, etapa, situacao, lido,
    erroParcial: vendas.error ?? levantamento.error ?? vias.error ?? entrada.error,
    passo: (n: Negocio) => passoDoNegocio(n, etapa(n)),
    /** O negócio como está agora na base (a janela pode ter sido aberta antes de ele mudar). */
    vivo: (n: Negocio): Negocio => (negocios ?? []).find((x) => x.id === n.id) ?? n,
    aviso: (n: Negocio) => { const e = etapa(n); return avisoDaEntrada(n, Date.now()) || (e && avisoDaEtapa(e, n, dia, diaCurto)) || avisoDoNegocio(n, situacao(n), dia, diaCurto); },
    /** O único passo seguinte. Sem saber se há proposta ou contrato, não se oferece um que podia estar errado (só ligar é sempre certo). */
    seguinte: (n: Negocio): Seguinte | null => {
      if (!lido && passoDaFase(n.fase) !== "ligar") return null;
      const e = etapa(n);
      return e ? seguinteDaEtapa(e, n, dia) : seguinteDoNegocio(n, situacao(n), dia, falta(n));
    },
  };
}
export type VendasVivas = ReturnType<typeof useVendasBms>;
