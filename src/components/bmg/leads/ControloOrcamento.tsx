// BMG-Services (F2g, 16/12): os indicadores de controlo do orçamento e o nível de serviço único da lead.
// · Indicadores (chave `controlo` do cálculo, 20270163610000): S3 h/mês, ETI e €/m²·mês (+ custo/m² só a quem vê custos: o servidor
//   não o manda aos outros); S4 h/mês, ETI e € faturado por hora de posto; S1 € por mês por 1 000 m². Cada número leva um selo
//   (verde dentro, âmbar abaixo, vermelho acima) e, ao passar o rato ou com o foco, o intervalo normal. SÓ AVISO: não mexem no
//   preço, nas cores dos pacotes nem nos gates. Os orçamentos congelados antes da F2g não têm `controlo`: não se mostra nada.
// · Nível de serviço (20270163600000): a fonte é a lead (bmg_oportunidades.nivel), gravada por bmg_guardar_lead; a pergunta
//   «Nível do edifício» da ficha fica sincronizada pelo servidor. Gravar volta a ler o orçamento e a ficha (invalidarBmg).
import { Gauge } from "lucide-react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ControloOrcamento, DetalheLead, EstadoIndicador, IndicadorControlo, ServicoControlo } from "@/hooks/bmg/tiposF2";
import { ChipsAuto, focarAlvo } from "./camposAuto";
import { Estado } from "./pecasLead";
import { rpcLead, useGravacao } from "./autoGravar";
import { NIVEIS, type TomEstado } from "./regrasLeads";

export const ALVO_INDICADORES = "indicadores-controlo";

export const SELO_INDICADOR: Record<EstadoIndicador, { tom: TomEstado; texto: string }> = {
  dentro: { tom: "bom", texto: "Dentro" },
  abaixo: { tom: "medio", texto: "Abaixo" },
  acima: { tom: "mau", texto: "Acima" },
  sem_dados: { tom: "sem", texto: "Sem dados" },
};

const nf = (casas: number, min = 0) => new Intl.NumberFormat("pt-PT", { minimumFractionDigits: min, maximumFractionDigits: casas });
/** O número do indicador: € por m² e por hora com 2 casas; o resto com até 2 (horas com 1). */
export function fIndicador(v: number, unidade: string): string {
  if (unidade === "€/m²" || unidade === "€/h") return nf(2, 2).format(v);
  if (unidade === "h/mês") return nf(1).format(v);
  if (unidade === "€/mês") return nf(0).format(v);
  return nf(2).format(v);
}
/** «Normal: 14–21 €/h». */
export const textoIntervalo = (i: Pick<IndicadorControlo, "min" | "max" | "unidade">): string | null =>
  i.min == null || i.max == null ? null : `Normal: ${nf(2).format(i.min)}–${nf(2).format(i.max)} ${i.unidade}`;

export const foraDoNormal = (c: ControloOrcamento | null | undefined): IndicadorControlo[] =>
  (c?.servicos ?? []).flatMap((s) => (s.indicadores ?? []).filter((i) => i.estado === "abaixo" || i.estado === "acima"));

/** Um indicador: rótulo, número, selo e o intervalo normal (tooltip ao passar o rato/focar; também lido pelo leitor de ecrã). */
function Indicador({ i }: { i: IndicadorControlo }) {
  const selo = SELO_INDICADOR[i.estado] ?? SELO_INDICADOR.sem_dados;
  const intervalo = textoIntervalo(i);
  const conteudo = (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <span className="text-muted-foreground">{i.rotulo}</span>
      <b className="bmg-num">{i.valor != null ? `${fIndicador(i.valor, i.unidade)} ${i.unidade}` : "—"}</b>
      <Estado tom={selo.tom}>{selo.texto}</Estado>
      {intervalo ? <span className="sr-only">{` (${intervalo})`}</span> : null}
    </span>
  );
  return (
    <li data-indicador={i.chave} data-estado={i.estado} className="text-sm">
      {intervalo ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span tabIndex={0} className="cursor-help rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{conteudo}</span>
          </TooltipTrigger>
          <TooltipContent><span aria-hidden="true">{intervalo}</span></TooltipContent>
        </Tooltip>
      ) : conteudo}
    </li>
  );
}

/** O contexto do serviço (área, horas de posto, segurança noturna fora do €/h, pacote usado no preço). */
function contexto(s: ServicoControlo): string {
  const p: string[] = [];
  if (s.area_m2 != null) p.push(`${nf(0).format(s.area_m2)} m²`);
  if (s.horas_posto_mes != null) p.push(`${nf(1).format(s.horas_posto_mes)} h de posto/mês`);
  if (s.seguranca_noturna_mes) p.push(`segurança noturna fora do €/h: ${nf(2, 2).format(s.seguranca_noturna_mes)} €`);
  if (s.pacote) p.push(`preço do pacote ${s.pacote}`);
  return p.join(" · ");
}

/** Os indicadores de um serviço (a célula da tabela por serviço). Sem indicadores para o serviço: «—». */
export function IndicadoresServico({ s }: { s: ServicoControlo | undefined }) {
  if (!s || !s.indicadores?.length) return <span className="text-muted-foreground">—</span>;
  const ctx = contexto(s);
  return (
    <TooltipProvider delayDuration={150}>
      <ul className="space-y-1" aria-label={`Indicadores de controlo de ${s.codigo} ${s.nome}`}>
        {s.indicadores.map((i) => <Indicador key={i.chave} i={i} />)}
      </ul>
      {ctx ? <p className="mt-1 text-xs text-muted-foreground">{ctx}</p> : null}
    </TooltipProvider>
  );
}

/** O resumo no topo do orçamento: quantos indicadores estão fora do normal, com atalho para a tabela. */
export function ResumoControlo({ c }: { c: ControloOrcamento }) {
  const fora = foraDoNormal(c);
  const total = (c.servicos ?? []).reduce((n, s) => n + (s.indicadores?.length ?? 0), 0);
  if (!total) return null;
  return (
    <div data-testid="bmg-orc-controlo-resumo" className={cn("flex flex-wrap items-center gap-2 rounded-xl border px-4 py-2.5 text-sm",
      fora.length ? "border-amber-500/30 bg-amber-500/10" : "bg-muted/40")}>
      <Gauge className={cn("h-4 w-4 shrink-0", fora.length ? "text-amber-600" : "text-muted-foreground")} aria-hidden="true" />
      <span>
        {fora.length
          ? <><b>{fora.length} {fora.length === 1 ? "indicador fora do normal" : "indicadores fora do normal"}</b> <span className="text-muted-foreground">(só aviso: não muda o preço nem o avanço)</span></>
          : "Indicadores de controlo dentro do normal."}
      </span>
      <button type="button" className="font-semibold text-primary underline underline-offset-2" onClick={() => focarAlvo(ALVO_INDICADORES)}>
        Ver os indicadores
      </button>
    </div>
  );
}

/** A nota discreta quando os intervalos são os de referência (a versão do Método ainda não os tem). */
export function NotaIntervalosReferencia({ c, veMetodo }: { c: ControloOrcamento; veMetodo: boolean }) {
  if (!c.intervalos_por_omissao) return null;
  return (
    <p className="text-xs text-muted-foreground" data-testid="bmg-orc-controlo-referencia">
      Intervalos de referência — a Direção pode ajustá-los nos{" "}
      {veMetodo ? <Link to="/edificios/parametros" className="underline underline-offset-2">Parâmetros</Link> : "Parâmetros"}.
    </p>
  );
}

/**
 * O nível de serviço da lead (Standard/Premium/Luxury): a fonte única do orçamento, da proposta e do edifício no «Ganha».
 * Editável por quem pode editar o orçamento (lead aberta e proposta por apresentar); os outros veem só o valor.
 */
export function CampoNivelLead({ d }: { d: DetalheLead }) {
  const l = d.lead;
  const g = useGravacao();
  const pode = d.permissoes.pode_editar && !d.permissoes.orcamento_bloqueado && !l.resultado;
  return (
    <ChipsAuto rotulo="Nível de serviço" pode={pode} servidor={l.nivel ?? ""} opcoes={NIVEIS} gravar={(novo, ant) => g.executar({
        rotulo: "Nível de serviço", chamar: () => rpcLead(l.id, { nivel: novo }), desfazer: () => rpcLead(l.id, { nivel: ant }),
      })}
      ajuda="Um só nível para o orçamento, a proposta e o edifício. A pergunta «Nível do edifício» da ficha acompanha-o." />
  );
}
