// BMG-Services (fase 2; redesenho 16/12): a ficha da lead (/edificios/leads/:id; vLead do protótipo), ligada a bmg_ler_lead.
// «Voltar», a banda de herói (nicho · direção · origem, nome, morada, classificação, etapa, serviços), «Avançar para …» e «Recuar
// para …» (UM passo; o servidor decide), o alerta «sem estado ao dia 30», a barra fixa (jornada compacta, 7 separadores com % e o
// indicador de gravação) e o painel «Para avançar falta» com a checklist das condições da etapa seguinte. Os campos gravam sozinhos
// (autoGravar); as perguntas vêm do questionário configurável (bmg_quest_ler_lead, contextoQuest). «Avançar» está sempre ativo para
// quem pode editar: com condições em falta pede confirmação («Avançar mesmo assim», 16/12). Atalhos: ←/→ entre separadores,
// Ctrl+Enter avança, Ctrl+Z desfaz.
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check, ChevronLeft, CircleDashed, Lock, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { docTabId, docTabPanelId } from "@/components/inventory/DocumentSheet";
import { useLead } from "@/hooks/bmg/useLeads";
import { useQuestLead } from "@/hooks/bmg/useQuestionario";
import type { QuestLead } from "@/hooks/bmg/tiposQuest";
import type { DetalheLead } from "@/hooks/bmg/tiposF2";
import { BandaHeroi, Carregando, ChipEmpresa, EmPreparacao, ErroLeitura } from "../pecas";
import { useMoverLead } from "./DialogosLead";
import { PainelQualificacao, PainelResumo, type PropsPainel } from "./PainelResumo";
import { PainelDiagnostico } from "./PainelDiagnostico";
import { PainelLevantamento } from "./PainelLevantamento";
import { PainelOrcamento } from "./PainelOrcamento";
import { PainelFecho, PainelProposta } from "./PainelProposta";
import { GravacaoProvider, useGravacao } from "./autoGravar";
import { FichaProvider } from "./contextoFicha";
import { QuestProvider } from "./contextoQuest";
import { focarAlvo } from "./camposAuto";
import { ALVO_CONDICAO, BarraFicha, PainelCondicoes, condicoesAvancar, type ItemCondicao } from "./jornadaLead";
import {
  CHAVES_ETAPAS, EMPRESA_SERVICO, IDX_FECHO, ROTULO_CLASSIFICACAO, ROTULO_RESULTADO, SEPARADORES_LEAD, rotuloEtapa, type SeparadorLead,
} from "./regrasLeads";
import "./fichaLead.css";

const ID_BASE = "bmg-lead";
const PAINEIS: Record<SeparadorLead, (p: PropsPainel) => JSX.Element> = {
  resumo: PainelResumo, qualificacao: PainelQualificacao, levantamento: PainelLevantamento, diagnostico: PainelDiagnostico,
  orcamento: PainelOrcamento, proposta: PainelProposta, fecho: PainelFecho,
};

/** Um alvo onde as setas e o Ctrl+Z pertencem ao próprio campo. */
function editavel(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  if (t.closest("[role=dialog],[role=alertdialog],[role=listbox],[cmdk-root]")) return true;
  const tag = t.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function FichaLead({ id: idProp }: { id?: string } = {}) {
  const params = useParams<{ id: string }>();
  const id = idProp ?? params.id ?? null;
  const { detalhe: d, carregando, emPreparacao, erro, recarregar } = useLead(id);
  const quest = useQuestLead(id);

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

  return (
    <GravacaoProvider>
      <FichaProvider d={d}>
        <QuestProvider id={d.lead.id} q={quest.dados} carregando={quest.carregando} erro={quest.erro}>
          <Ficha d={d} q={quest.dados} voltar={voltar} />
        </QuestProvider>
      </FichaProvider>
    </GravacaoProvider>
  );
}

function Ficha({ d, q, voltar }: { d: DetalheLead; q: QuestLead | null; voltar: JSX.Element }) {
  const [sep, setSep] = useState<SeparadorLead>("resumo");
  const { mover, ocupado, dialogo } = useMoverLead();
  const g = useGravacao();
  const l = d.lead;
  const i = l.etapa_idx;
  const fim = !!l.resultado;
  const pode = d.permissoes.pode_editar;
  const apresentada = d.proposta?.estado === "apresentada";
  const Painel = PAINEIS[sep];
  const itens = condicoesAvancar(d);
  const podeAvancar = !fim && i < IDX_FECHO && !!d.proxima_etapa;
  const falta = itens.filter((x) => !x.ok);
  const pronto = podeAvancar && d.bloqueios_avancar.length === 0 && falta.length === 0;
  // Condições duras (visita, orçamento, Método/CONTROLO, R2, apresentação): o botão fica desativado e diz qual é.
  const duras = falta.filter((x) => x.duro);
  const proxima = i < IDX_FECHO ? CHAVES_ETAPAS[i + 1] : null;

  // O que falta é um aviso: sem nada em falta avança logo; com falta, o diálogo mostra a lista e «Avançar mesmo assim».
  const avancar = async () => {
    if (!pode || !podeAvancar || duras.length || ocupado) return;
    await g.esvaziar();
    mover(l, 1, apresentada, falta.map((x) => ({ titulo: x.titulo, texto: x.texto })));
  };
  const irPara = (s: SeparadorLead, alvo?: string) => {
    setSep(s);
    if (alvo) requestAnimationFrame(() => focarAlvo(alvo));
  };
  const irCondicao = (c: ItemCondicao) => { if (c.separador) irPara(c.separador, ALVO_CONDICAO[c.codigo] ?? c.codigo); };

  // Os atalhos de teclado (lidos por ref para não religar o ouvinte a cada gravação).
  const atalhos = useRef({ avancar, sep, desfazer: g.desfazer });
  atalhos.current = { avancar, sep, desfazer: g.desfazer };
  useEffect(() => {
    const ouvir = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === "Enter") { e.preventDefault(); void atalhos.current.avancar(); return; }
      if (mod && !e.shiftKey && (e.key === "z" || e.key === "Z")) {
        if (editavel(e.target)) return;
        e.preventDefault();
        void atalhos.current.desfazer();
        return;
      }
      if (mod || e.altKey || e.shiftKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      if (editavel(e.target) || (e.target instanceof HTMLElement && e.target.closest("[role=tab],[role=group],[role=slider]"))) return;
      const ids = SEPARADORES_LEAD.map((s) => s.id);
      const k = ids.indexOf(atalhos.current.sep);
      const j = e.key === "ArrowRight" ? Math.min(ids.length - 1, k + 1) : Math.max(0, k - 1);
      if (j === k) return;
      e.preventDefault();
      setSep(ids[j]!);
    };
    window.addEventListener("keydown", ouvir);
    return () => window.removeEventListener("keydown", ouvir);
  }, []);

  return (
    <div className="bmg-lead-ficha space-y-5" data-testid="bmg-lead-ficha" data-lead={l.id}>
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
            {proxima ? (
              <Button type="button" size="lg" className="bmg-btn-pri gap-1.5" disabled={ocupado || !podeAvancar || duras.length > 0} aria-describedby="bmg-lead-avancar-dica"
                aria-keyshortcuts="Control+Enter" onClick={() => void avancar()}>
                Avançar para {rotuloEtapa(proxima)}<ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            ) : null}
            {proxima ? (
              <span id="bmg-lead-avancar-dica" className={cn("bmg-fl-dica", pronto ? "pronto" : duras.length ? "duro" : "falta")}>
                {pronto ? <><Check className="h-3.5 w-3.5" aria-hidden="true" />Pronta · <kbd className="bmg-fl-kbd">Ctrl</kbd>+<kbd className="bmg-fl-kbd">Enter</kbd></>
                  : duras.length ? <><Lock className="h-3.5 w-3.5" aria-hidden="true" />{`Bloqueia: ${duras.map((x) => x.titulo).join(" · ")}`}</>
                    : <><CircleDashed className="h-3.5 w-3.5" aria-hidden="true" />{`Falta ${falta.length} ${falta.length === 1 ? "condição" : "condições"}`}</>}
              </span>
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

      <BarraFicha d={d} q={q} sep={sep} aoMudar={setSep} idBase={ID_BASE} />

      <div className="bmg-fl-grelha">
        <div className="bmg-fl-lado">
          <PainelCondicoes d={d} itens={itens} aoIr={irCondicao} pronto={pronto} />
        </div>
        <div role="tabpanel" id={docTabPanelId(ID_BASE, sep)} aria-labelledby={docTabId(ID_BASE, sep)} tabIndex={-1} className="bmg-entra min-w-0 focus:outline-none">
          <Painel key={sep} d={d} irPara={irPara} />
        </div>
      </div>
      {dialogo}
    </div>
  );
}

export default FichaLead;
