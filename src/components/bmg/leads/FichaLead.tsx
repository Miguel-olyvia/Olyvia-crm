// BMG-Services (fase 2): a ficha da lead (/edificios/leads/:id; vLead do protótipo), ligada a bmg_ler_lead: «voltar», a banda de
// herói (nicho · direção · origem, nome, morada, classificação, etapa, serviços), «Avançar para …» e «Recuar para …» (UM passo; o
// servidor decide), o alerta «sem estado ao dia 30», o que falta para avançar (com atalho para o separador), a jornada em 11 passos
// e os 7 separadores. Os painéis voltam ao estado do servidor depois de cada gravação (key = updated_at).
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check, ChevronLeft, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { docTabId, docTabPanelId } from "@/components/inventory/DocumentSheet";
import { useLead } from "@/hooks/bmg/useLeads";
import { BandaHeroi, Carregando, ChipEmpresa, EmPreparacao, ErroLeitura } from "../pecas";
import { Separadores } from "../edificio/Separadores";
import { useMoverLead } from "./DialogosLead";
import { PainelDiagnostico, PainelQualificacao, PainelResumo, type PropsPainel } from "./PainelResumo";
import { PainelLevantamento } from "./PainelLevantamento";
import { PainelOrcamento } from "./PainelOrcamento";
import { PainelFecho, PainelProposta } from "./PainelProposta";
import {
  CHAVES_ETAPAS, EMPRESA_SERVICO, ETAPAS, IDX_FECHO, ROTULO_CLASSIFICACAO, ROTULO_RESULTADO, SEPARADORES_LEAD, eSeparador, rotuloEtapa,
  type SeparadorLead,
} from "./regrasLeads";

const ID_BASE = "bmg-lead";
const PAINEIS: Record<SeparadorLead, (p: PropsPainel) => JSX.Element> = {
  resumo: PainelResumo, qualificacao: PainelQualificacao, levantamento: PainelLevantamento, diagnostico: PainelDiagnostico,
  orcamento: PainelOrcamento, proposta: PainelProposta, fecho: PainelFecho,
};

export function FichaLead({ id: idProp }: { id?: string } = {}) {
  const params = useParams<{ id: string }>();
  const id = idProp ?? params.id ?? null;
  const { detalhe: d, carregando, emPreparacao, erro, recarregar } = useLead(id);
  const [sep, setSep] = useState<SeparadorLead>("resumo");
  const { mover, ocupado, dialogo } = useMoverLead();

  useEffect(() => {
    if (!d) return;
    const antes = document.title;
    document.title = `Olyvia · ${d.lead.nome}`;
    return () => { document.title = antes; };
  }, [d]);

  const voltar = (
    <Link to="/edificios/leads" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
      <ChevronLeft className="h-4 w-4" aria-hidden="true" />Leads de edifícios
    </Link>
  );
  if (emPreparacao) return <div className="space-y-4">{voltar}<EmPreparacao texto="As leads de edifícios ainda não estão ligadas à base de dados desta empresa." /></div>;
  if (carregando) return <div className="space-y-4">{voltar}<Carregando texto="A carregar a lead…" /></div>;
  if (erro || !d) return <div className="space-y-4">{voltar}<ErroLeitura erro={erro ?? new Error("Lead não encontrada.")} aoTentar={() => recarregar()} /></div>;

  const l = d.lead;
  const i = l.etapa_idx;
  const fim = !!l.resultado;
  const pode = d.permissoes.pode_editar;
  const apresentada = d.proposta?.estado === "apresentada";
  const prog = fim ? 100 : Math.round((i / 10) * 100);
  const Painel = PAINEIS[sep];
  const irPara = (s: SeparadorLead) => setSep(s);

  return (
    <div className="space-y-5" data-testid="bmg-lead-ficha" data-lead={l.id}>
      {voltar}
      <BandaHeroi
        etiqueta={[l.nicho, l.direcao === "outbound" ? "Outbound" : "Inbound", l.origem, l.numero].filter(Boolean).join(" · ")}
        titulo={l.nome}
        texto={l.localizacao ?? "Sem morada"}
        acoes={pode && !fim ? (
          <>
            {i > 0 ? (
              <Button type="button" size="lg" variant="outline" className="gap-1.5 bg-background/80" disabled={ocupado} onClick={() => mover(l, -1, apresentada)}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />Recuar para {rotuloEtapa(CHAVES_ETAPAS[i - 1])}
              </Button>
            ) : null}
            {i < IDX_FECHO ? (
              <Button type="button" size="lg" className="bmg-btn-pri gap-1.5" disabled={ocupado} onClick={() => mover(l, 1, apresentada)}>
                Avançar para {rotuloEtapa(CHAVES_ETAPAS[i + 1])}<ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            ) : null}
          </>
        ) : null}
      >
        <div className="mt-2 flex flex-wrap gap-1.5">
          <span className="bmg-chip e-m24">{l.classificacao ? ROTULO_CLASSIFICACAO[l.classificacao] : "Por classificar"}</span>
          <span className="bmg-chip e-outra">{fim ? `Resultado: ${ROTULO_RESULTADO[l.resultado!]}` : `Etapa: ${rotuloEtapa(l.etapa)}`}</span>
          <ChipEmpresa nome={`S1 ${EMPRESA_SERVICO.S1}`} />
          {l.servicos.map((s) => <ChipEmpresa key={s} nome={`${s} ${EMPRESA_SERVICO[s]}`} />)}
          {l.demo ? <span className="bmg-chip e-outra">Demonstração</span> : null}
        </div>
      </BandaHeroi>

      {d.proposta?.alerta_d30 ? (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
          <p>Nenhuma proposta chega ao dia 30 sem estado. Esta proposta está em D+{d.proposta.d_mais}: feche como ganha, perdida ou reativável.</p>
        </div>
      ) : null}

      <div className="bmg-cartao p-5">
        <div className="mb-3 flex items-center justify-between text-sm">
          <b>{fim ? `Jornada concluída · ${ROTULO_RESULTADO[l.resultado!]}` : `Passo ${i + 1} de 11 · ${rotuloEtapa(l.etapa)}`}</b>
          <span className="bmg-num text-muted-foreground">{prog} %</span>
        </div>
        <ol aria-label="Jornada comercial" className="flex gap-2 overflow-x-auto pb-1">
          {ETAPAS.map((e, k) => {
            const feito = fim || k < i;
            const atual = !fim && k === i;
            return (
              <li key={e} aria-current={atual ? "step" : undefined} className="flex min-w-[92px] flex-1 flex-col items-center gap-1.5 text-center">
                <span aria-hidden="true" className={cn("bmg-num grid h-7 w-7 place-items-center rounded-full border text-xs font-semibold",
                  feito ? "border-emerald-600 bg-emerald-600 text-white" : atual ? "border-[#4462ff] bg-[#4462ff] text-white" : "text-muted-foreground")}>
                  {feito ? <Check className="h-3.5 w-3.5" /> : k + 1}
                </span>
                <span className={cn("text-xs leading-tight", atual && "font-semibold")}>{e}{feito ? <span className="sr-only"> (feito)</span> : null}</span>
              </li>
            );
          })}
        </ol>
      </div>

      {!fim && d.proxima_etapa && d.bloqueios_avancar.length ? (
        <section aria-label="O que falta para avançar" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <p className="mb-2 font-semibold">Para avançar para «{rotuloEtapa(d.proxima_etapa)}» falta:</p>
          <ul className="space-y-1.5" data-testid="bmg-lead-bloqueios">
            {d.bloqueios_avancar.map((b) => (
              <li key={b.codigo} className="flex flex-wrap gap-x-2">
                <b>{b.titulo}.</b><span>{b.texto}</span>
                {eSeparador(b.separador) ? <button type="button" className="font-semibold text-primary underline underline-offset-2" onClick={() => setSep(b.separador as SeparadorLead)}>Resolver</button> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Separadores<SeparadorLead> rotulo="Secções da lead" idBase={ID_BASE} valor={sep} aoMudar={setSep}
        itens={SEPARADORES_LEAD.map((s) => ({
          id: s.id,
          rotulo: s.id === "levantamento" ? `${s.rotulo} · ${d.levantamento.completude.pct} %` : s.rotulo,
        }))} />
      <div role="tabpanel" id={docTabPanelId(ID_BASE, sep)} aria-labelledby={docTabId(ID_BASE, sep)} tabIndex={-1} className="bmg-entra focus:outline-none">
        <Painel key={`${sep}-${l.updated_at}`} d={d} irPara={irPara} />
      </div>
      {dialogo}
    </div>
  );
}

export default FichaLead;
