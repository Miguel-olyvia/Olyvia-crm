// 27/11 (Rúben: «é preciso que cries uma nova área no menu para o cérebro, mostrar os agentes a trabalhar, e a base do conhecimento toda»).
// 10/12 (Rúben: «não gosto de bolinhas, quero ver tal como está no Controlo de Gestão mas melhor»): o grafo saiu. /cerebro é agora um
// painel no padrão do Controlo de Gestão, em dois separadores:
//  · «Agentes e decisões»: a faixa com o estado e os quatro números (decisões, às 18h, todas, feitas hoje), que filtram a lista; os seis
//    agentes (tocar num mostra só as obras dele); e as obras, das que mais precisam para as que menos, com «Decidir na obra»;
//  · «Base de conhecimento»: as notas de olyvia_conhecimento em lista (com a RLS de quem abre: os custos só a quem vê custos), procura e
//    tipo; a nota abre-se ao lado, com as ligações (os temas e os agentes continuam lá).
// Os agentes: ao vivo quando os Negócios já estão carregados nesta sessão (o mesmo cálculo da fita), senão da base, que o servidor escreve
// de 15 em 15 minutos. O separador, a vista, o agente e a nota estão no endereço (o «voltar» do browser funciona; ?no= abre uma nota).
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useCompanyOpcional } from "@/contexts/CompanyContext";
import { useEstadoVivo } from "@/emylia/estadoVivo";
import { AGENTES, type AgenteId } from "@/emylia/estudioObra/agentes";
import { CartoesAgentes, FaixaCerebro, ListaObras } from "@/emylia/cerebro/PainelAgentes";
import { BaseConhecimento, NotaConhecimento } from "@/emylia/cerebro/BaseConhecimento";
import { montarGrafo, obrasDaBase, obrasDoEstado, proximaVolta, resumoDosAgentes, ultimaEscrita, type LinhaConhecimento, type ObraCerebro } from "@/emylia/cerebro/grafoConhecimento";
import { VISTAS, indicadores, type FiltroCerebro, type VistaCerebro } from "@/emylia/cerebro/painelCerebro";

/** De quanto em quanto tempo se relê a base (o servidor escreve de 15 em 15 min, a página dos Negócios de 10 em 10). */
const RELER_MS = 60_000;
/** De quanto em quanto tempo se recalculam os agentes a partir dos Negócios carregados. */
const VIVO_MS = 30_000;
const hora = (d: Date | string) => new Date(d).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
type Aba = "agentes" | "base";
const FOCO = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2";

export default function CerebroOlyvia() {
  const empresa = useCompanyOpcional();
  const org = empresa?.activeCompany?.id ?? null;
  const [linhas, setLinhas] = useState<LinhaConhecimento[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [lidoEm, setLidoEm] = useState<Date | null>(null);
  const [params, setParams] = useSearchParams();
  const selecionado = params.get("no");
  const aba: Aba = params.get("aba") === "base" ? "base" : "agentes";
  const vista: VistaCerebro = (VISTAS as readonly string[]).includes(params.get("ver") ?? "") ? params.get("ver") as VistaCerebro : "pede";
  const agenteUrl = params.get("agente");
  const agenteEscolhido = AGENTES.some((a) => a.id === agenteUrl) ? agenteUrl as AgenteId : null;
  const [texto, setTexto] = useState("");

  // a base, relida de minuto a minuto (e ao voltar ao separador)
  useEffect(() => {
    if (!org) return;
    let vivo = true;
    setLinhas(null); setErro(null);
    const ler = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      void supabase.from("olyvia_conhecimento" as never).select("chave, tipo, numero, titulo, texto, dados, atualizado_em").eq("organization_id", org).limit(4000)
        .then(({ data, error }) => {
          if (!vivo) return;
          if (error) { setErro(error.message); return; }
          setErro(null); setLinhas((data ?? []) as unknown as LinhaConhecimento[]); setLidoEm(new Date());
        });
    };
    ler();
    const t = window.setInterval(ler, RELER_MS);
    const aoVoltar = () => { if (!document.hidden) ler(); };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => { vivo = false; window.clearInterval(t); document.removeEventListener("visibilitychange", aoVoltar); };
  }, [org]);

  // os agentes ao vivo, quando os Negócios desta organização já estão carregados nesta sessão
  const estado = useEstadoVivo();
  const [tique, setTique] = useState(0);
  useEffect(() => { const t = window.setInterval(() => setTique((x) => x + 1), VIVO_MS); return () => window.clearInterval(t); }, []);
  const aoVivo = !!estado && estado.org === org;
  const obrasCalc = useMemo<ObraCerebro[]>(() => {
    if (aoVivo) { try { return obrasDoEstado(estado!.S); } catch { /* cai para a base */ } }
    return linhas ? obrasDaBase(linhas) : [];
  }, [aoVivo, estado, linhas, tique]); // eslint-disable-line react-hooks/exhaustive-deps -- o tique recalcula
  // só se redesenha quando o que os agentes fazem muda mesmo (senão a lista mexia de 30 em 30 s)
  const assinatura = JSON.stringify(obrasCalc.map((o) => [o.numero, o.propostas.map((p) => `${p.agente}${p.modo}${p.titulo}`), o.feitos.length, o.degraus]));
  const obras = useMemo(() => obrasCalc, [assinatura]); // eslint-disable-line react-hooks/exhaustive-deps

  const grafo = useMemo(() => (linhas ? montarGrafo(linhas, obras) : { nos: [], arestas: [] }), [linhas, obras]);
  const agentes = useMemo(() => resumoDosAgentes(obras), [obras]);
  const ind = useMemo(() => indicadores(obras), [obras]);
  const no = selecionado ? grafo.nos.find((n) => n.id === selecionado) ?? null : null;
  const escrita = useMemo(() => ultimaEscrita(linhas ?? []), [linhas]);
  const notas = grafo.nos.filter((n) => n.tipo !== "agente").length;

  // a próxima volta do servidor (corre aos 0, 15, 30 e 45 minutos)
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setAgora(new Date()), 30_000); return () => window.clearInterval(t); }, []);

  /** Muda parâmetros do endereço: os filtros substituem a entrada; o separador e a nota juntam uma (o «voltar» desfaz). */
  const mudar = useCallback((m: Record<string, string | null>, substituir: boolean) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(m)) { if (v) p.set(k, v); else p.delete(k); }
    setParams(p, { replace: substituir });
  }, [params, setParams]);
  const abrirNota = useCallback((id: string) => mudar({ no: id }, !!selecionado), [mudar, selecionado]);
  const fecharNota = useCallback(() => mudar({ no: null }, false), [mudar]);
  const filtro: FiltroCerebro = { vista, agente: agenteEscolhido, texto };
  const mudarFiltro = (f: Partial<FiltroCerebro>) => {
    if (f.texto !== undefined) setTexto(f.texto);
    const m: Record<string, string | null> = {};
    if (f.vista !== undefined) m.ver = f.vista === "pede" ? null : f.vista;
    if (f.agente !== undefined) m.agente = f.agente;
    if (Object.keys(m).length) mudar(m, true);
  };
  const verLista = () => window.setTimeout(() => document.getElementById("cerebro-lista")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }), 60);

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 pb-24 pt-6 sm:px-6 lg:px-8">
      <nav aria-label="Caminho" className="flex items-center gap-1 text-[13px] text-muted-foreground">
        <span>Gestão</span><ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /><span className="text-foreground">Cérebro</span>
      </nav>
      <header className="mt-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Cérebro</h1>
        <p className="mt-1 max-w-3xl text-[15px] text-muted-foreground">O que os seis agentes da Olyvia veem nas obras, o que precisam de ti e tudo o que a Olyvia sabe da empresa.</p>
        <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
          {lidoEm && <span>Lido às {hora(lidoEm)}</span>}
          <span>Próxima volta do servidor às {hora(proximaVolta(agora))}</span>
          <span>{aoVivo ? "Agentes calculados agora, pelos Negócios abertos" : escrita.quando ? `Agentes da última volta, às ${hora(escrita.quando)}` : "Agentes da base de conhecimento"}</span>
        </p>
      </header>

      <div role="tablist" aria-label="Separadores do Cérebro" className="mt-5 flex gap-1 border-b border-border">
        {([["agentes", "Agentes e decisões", "Agentes", ind.pede], ["base", "Base de conhecimento", "Conhecimento", notas]] as const).map(([id, rot, curto, conta]) => {
          const on = aba === id;
          return (
            <button key={id} id={`cerebro-tab-${id}`} type="button" role="tab" aria-selected={on} aria-controls={`cerebro-painel-${id}`} tabIndex={on ? 0 : -1}
              onClick={() => mudar({ aba: id === "base" ? "base" : null }, false)}
              onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); const o = id === "base" ? "agentes" : "base"; mudar({ aba: o === "base" ? "base" : null }, false); window.setTimeout(() => document.getElementById(`cerebro-tab-${o}`)?.focus(), 0); } }}
              className={cn("-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 px-3 text-sm font-medium transition sm:px-4", FOCO,
                on ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
              <span className="sm:hidden">{curto}</span><span className="hidden sm:inline">{rot}</span>
              {conta > 0 && <span className={cn("rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums", on ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>{conta.toLocaleString("pt-PT")}</span>}
            </button>
          );
        })}
      </div>

      {!org ? <p className="mt-6 text-muted-foreground">Escolhe primeiro a empresa.</p>
        : erro ? <p role="alert" className="mt-6 rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-destructive">Não foi possível ler a base de conhecimento: {erro}</p>
        : aba === "base" ? (
          <section id="cerebro-painel-base" role="tabpanel" aria-labelledby="cerebro-tab-base" className="mt-5">
            <BaseConhecimento grafo={grafo} carregado={!!linhas} onAbrir={abrirNota} />
          </section>
        ) : (
          <section id="cerebro-painel-agentes" role="tabpanel" aria-labelledby="cerebro-tab-agentes" className="mt-5 space-y-8">
            {!linhas && !aoVivo ? <p className="py-10 text-center text-muted-foreground">A ler o que os agentes estão a fazer…</p> : (
              <>
                <FaixaCerebro ind={ind} obras={obras} vista={vista} onVista={(v) => mudarFiltro({ vista: v })} onVerLista={verLista} />

                <section aria-labelledby="cerebro-agentes">
                  <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h2 id="cerebro-agentes" className="text-lg font-semibold">Os seis agentes</h2>
                      <p className="text-sm text-muted-foreground">Toca num agente para ver só as obras dele.</p>
                    </div>
                    {agentes.some((a) => a.degrauVaria) && <p className="text-xs text-muted-foreground">* A autonomia muda de obra para obra: mostra-se a mais comum.</p>}
                  </div>
                  <CartoesAgentes agentes={agentes} obras={obras} escolhido={agenteEscolhido} onEscolher={(a) => { mudarFiltro({ agente: a }); if (a) verLista(); }} />
                </section>

                <section id="cerebro-lista" aria-labelledby="cerebro-obras" className="scroll-mt-20">
                  <h2 id="cerebro-obras" className="mb-3 text-lg font-semibold">{vista === "feitas" ? "O que os agentes fizeram hoje" : "Decisões por obra"}</h2>
                  <ListaObras obras={obras} filtro={filtro} onFiltro={mudarFiltro} />
                </section>

                <p className="text-sm text-muted-foreground">
                  Procuras o que a Olyvia sabe de um cliente ou de um tema?{" "}
                  <Link to="/cerebro?aba=base" className={cn("inline-flex min-h-11 items-center font-semibold text-primary underline-offset-2 hover:underline", FOCO)}>Abrir a base de conhecimento</Link>
                </p>
              </>
            )}
          </section>
        )}

      <NotaConhecimento no={no} grafo={grafo} obras={obras} onFechar={fecharNota} onAbrir={abrirNota} />
    </div>
  );
}
