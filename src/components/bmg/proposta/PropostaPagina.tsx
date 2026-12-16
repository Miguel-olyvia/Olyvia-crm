// BMG-Services (16/12): a proposta gerada da lead (/edificios/leads/:id/proposta). Monta os 13 diapositivos a partir da ficha
// (bmg_ler_lead) e abre em modo edição: miniaturas à esquerda, o diapositivo grande à direita, os textos ajustáveis no próprio
// diapositivo (gravação automática na base: ver ajustes.tsx). F2d: depois da R2 mostra o conteúdo CONGELADO (o que vai para o
// portal: bmg_portal_ler_proposta em pré-visualização, quando a proposta está publicada) e os textos ficam bloqueados. «Apresentar» = modo R2 em ecrã inteiro; «Exportar PDF» =
// imprimir (um diapositivo por página, paisagem). Nunca por email: a proposta apresenta-se na R2 (o botão fica desativado).
// ?d=4 abre no diapositivo 4; ?apresentar=1 abre logo em apresentação.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Cloud, FileDown, Mail, Presentation, RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLead } from "@/hooks/bmg/useLeads";
import type { DetalheLead } from "@/hooks/bmg/tiposF2";
import { Carregando, EmPreparacao, ErroLeitura, fDataHora } from "../pecas";
import { DIAPOSITIVOS } from "../leads/regrasLeads";
import { usePreVisualizacaoProposta, usePropostaPortal } from "@/hooks/bmg/usePropostaPortal";
import { gerarProposta } from "./gerarProposta";
import { propostaDoConteudo } from "./conteudoCongelado";
import { ProvedorProposta, useAjustesProposta } from "./ajustes";
import { Diapositivo, TOTAL } from "./Diapositivos";
import { Apresentacao, FolhaImpressao, Tela } from "./Palco";
import "./proposta.css";
import "../edificio/ficha.css";

const n2 = (i: number) => String(i).padStart(2, "0");
const limitar = (i: number) => Math.max(0, Math.min(TOTAL - 1, Number.isFinite(i) ? i : 0));

/** Um alvo onde as setas pertencem ao próprio campo (texto em edição, botões de formulário). */
function editavel(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!t.closest("[role=dialog],[role=menu],[role=listbox]");
}

export function PropostaPagina({ id: idProp }: { id?: string } = {}) {
  const params = useParams<{ id: string }>();
  const id = idProp ?? params.id ?? null;
  const { detalhe: d, carregando, emPreparacao, erro, recarregar } = useLead(id);
  const voltar = (
    <Link to={id ? `/edificios/leads/${id}` : "/edificios/leads"} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
      <ChevronLeft className="h-4 w-4" aria-hidden="true" />{d?.lead.nome || "Voltar à lead"}
    </Link>
  );
  if (emPreparacao) return <div className="space-y-4">{voltar}<EmPreparacao texto="As leads de edifícios ainda não estão ligadas à base de dados desta empresa." /></div>;
  if (carregando) return <div className="space-y-4">{voltar}<Carregando texto="A gerar a proposta…" /></div>;
  if (erro || !d) return <div className="space-y-4">{voltar}<ErroLeitura erro={erro ?? new Error("Lead não encontrada.")} aoTentar={() => recarregar()} /></div>;
  return <Editor key={d.lead.id} d={d} voltar={voltar} />;
}

function Editor({ d, voltar }: { d: DetalheLead; voltar: ReactNode }) {
  const [sp, setSp] = useSearchParams();
  const [i, setI] = useState(() => limitar(parseInt(sp.get("d") ?? "1", 10) - 1));
  const [apres, setApres] = useState(() => sp.get("apresentar") === "1");
  const [imprimir, setImprimir] = useState(false);
  const gerada = useMemo(() => gerarProposta(d), [d]);
  const aj = useAjustesProposta(d.lead.id, gerada.textos);
  const { guardadoEm, guardadoPor, aGravar, erro: erroGravar, definir, repor } = aj;
  // depois da R2: o conteúdo congelado na base (o que o cliente vê no portal), quando a proposta atual está publicada
  const portal = usePropostaPortal(gerada.apresentada ? d.lead.id : null);
  const pub = portal.dados?.publicacao?.proposta_atual ? portal.dados.publicacao.id : null;
  const prev = usePreVisualizacaoProposta(pub);
  const congelada = useMemo(() => (prev.data?.conteudo ? propostaDoConteudo(prev.data.conteudo) : null), [prev.data]);
  const p = congelada?.p ?? gerada;
  const ajustes = congelada?.ajustes ?? aj.ajustes;
  const podeEditar = d.permissoes.pode_editar && !gerada.apresentada && !d.lead.resultado && aj.podeEditar && !aj.bloqueado;

  useEffect(() => {
    const antes = document.title;
    document.title = [`Proposta ${p.numero}`, p.nome].filter(Boolean).join(" · ");
    return () => { document.title = antes; };
  }, [p.numero, p.nome]);

  // o diapositivo atual fica no endereço (?d=), sem o ?apresentar
  useEffect(() => {
    setSp((ant) => {
      const n = new URLSearchParams(ant);
      n.set("d", String(i + 1));
      n.delete("apresentar");
      return n;
    }, { replace: true });
  }, [i, setSp]);

  const ver = useCallback((n: ReactNode) => (
    <ProvedorProposta p={p} ajustes={ajustes} editavel={false} definir={definir}>{n}</ProvedorProposta>
  ), [p, ajustes, definir]);
  const sairApres = useCallback((k: number) => { setI(k); setApres(false); }, []);
  const fimImpressao = useCallback(() => setImprimir(false), []);

  useEffect(() => {
    if (apres) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || editavel(e.target)) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); setI((x) => limitar(x + 1)); }
      else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); setI((x) => limitar(x - 1)); }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [apres]);

  const prefixo = `s${n2(i + 1)}.`;
  const ajustadosAqui = Object.keys(ajustes).filter((k) => k.startsWith(prefixo)).length;
  const ajustados = Object.keys(ajustes).length;
  const faltam = Object.values(p.textos).filter((v) => v == null).length;

  return (
    <div className="bmg-prop-pagina">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {voltar}
        <span className="text-xs text-muted-foreground">{p.numero} · {d.lead.contacto_nome || "—"}</span>
      </div>

      <div className="bmg-prop-topo">
        <div className="min-w-0">
          <p className="bmg-prop-topo-k">Proposta em 13 diapositivos · pacote recomendado {p.recomendado}{p.versao > 1 ? ` · versão ${p.versao}` : ""}</p>
          <h1 className="bmg-prop-topo-t">{p.nome || "Lead sem nome"}</h1>
          <p className="bmg-prop-topo-s" aria-live="polite">
            <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
            {aj.carregando ? "A ler os textos guardados…"
              : erroGravar ? "Não foi possível guardar os ajustes. Tentamos de novo na próxima alteração."
              : aGravar ? "A guardar…"
              : congelada ? `Conteúdo congelado na R2${ajustados ? ` · ${ajustados} ${ajustados === 1 ? "texto ajustado" : "textos ajustados"}` : ""} · é o que o cliente vê no portal`
              : ajustados ? `${ajustados} ${ajustados === 1 ? "texto ajustado" : "textos ajustados"} · guardado${guardadoEm ? ` a ${fDataHora(guardadoEm)}` : ""}${guardadoPor ? ` por ${guardadoPor}` : ""}`
                : podeEditar ? "Textos gerados da ficha. Clique num texto do diapositivo para o ajustar (grava sozinho)." : "Textos gerados da ficha."}
            {faltam ? <span className="bmg-prop-topo-falta">{faltam} {faltam === 1 ? "campo" : "campos"} a preencher</span> : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled title="Nunca se envia uma proposta por email: apresenta-se na R2." className="inline-flex h-9 cursor-not-allowed items-center gap-1.5 rounded-md border px-3 text-sm opacity-55">
            <Mail className="h-4 w-4" aria-hidden="true" />Enviar por email
          </button>
          <Button type="button" variant="outline" className="gap-1.5" onClick={() => setImprimir(true)} disabled={imprimir}>
            <FileDown className="h-4 w-4" aria-hidden="true" />Exportar PDF
          </Button>
          <Button type="button" className="bmg-btn-pri gap-1.5" onClick={() => setApres(true)}>
            <Presentation className="h-4 w-4" aria-hidden="true" />Apresentar
          </Button>
        </div>
      </div>

      {p.valoresExemplo ? (
        <p className="bmg-prop-aviso"><TriangleAlert className="h-4 w-4" aria-hidden="true" />O Método BMG ainda não foi validado pela Direção: os valores do diapositivo 11 são de exemplo e a proposta não pode ser apresentada.</p>
      ) : null}
      {p.apresentada ? (
        <p className="bmg-prop-aviso info"><TriangleAlert className="h-4 w-4" aria-hidden="true" />Proposta apresentada na R2: os textos ficam como foram apresentados{congelada ? " (conteúdo congelado na base)" : ""}.</p>
      ) : null}

      <div className="bmg-prop-editor">
        <nav className="bmg-prop-miniaturas" aria-label="Diapositivos">
          <ol>
            {DIAPOSITIVOS.map((t, k) => (
              <li key={t} className={cn(k === i && "atual")}>
                <span className="num" aria-hidden="true">{n2(k + 1)}</span>
                <div className="vista" aria-hidden="true"><Tela largura={168}>{ver(<Diapositivo i={k} />)}</Tela></div>
                <button type="button" className="alvo" aria-current={k === i ? "true" : undefined} onClick={() => setI(k)}>
                  <span className="sr-only">Diapositivo {k + 1}: {t}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <section className="bmg-prop-principal" aria-label={`Diapositivo ${i + 1}: ${DIAPOSITIVOS[i]}`}>
          <div className="bmg-prop-palco" data-testid="bmg-prop-palco">
            <Tela>
              <ProvedorProposta p={p} ajustes={ajustes} editavel={podeEditar} definir={definir}>
                <Diapositivo i={i} />
              </ProvedorProposta>
            </Tela>
          </div>
          <div className="bmg-prop-nav">
            <Button type="button" variant="outline" size="sm" onClick={() => setI((x) => limitar(x - 1))} disabled={i === 0} aria-label="Diapositivo anterior">
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <span className="bmg-prop-nav-t"><b>{n2(i + 1)}</b> / {TOTAL} · {DIAPOSITIVOS[i]}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => setI((x) => limitar(x + 1))} disabled={i === TOTAL - 1} aria-label="Diapositivo seguinte">
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
            <span className="flex-1" />
            {podeEditar && ajustadosAqui ? (
              <Button type="button" variant="ghost" size="sm" className="gap-1.5" onClick={() => repor(prefixo)}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />Repor textos gerados deste diapositivo
              </Button>
            ) : null}
          </div>
        </section>
      </div>

      {apres ? <Apresentacao inicio={i} aoSair={sairApres} envolver={ver} /> : null}
      {imprimir ? <FolhaImpressao envolver={ver} aoTerminar={fimImpressao} /> : null}
    </div>
  );
}

export default PropostaPagina;
