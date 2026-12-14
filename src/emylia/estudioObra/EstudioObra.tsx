// 11/11/2026 (Rúben: «precisamos também de usar o Estúdio da obra todo completo e super dinâmico e com muito potencial de dinamismo…
// alertas dentro, atrasos, adiantamentos, imprevistos, etc.»). O Estúdio da obra: acompanhar a execução num ecrã só, por cima do negócio.
//  · em cima, o estado e UM botão principal (arrancar, validar o que está feito, encerrar, ou registar um imprevisto);
//  · os números: o progresso, o dia, quando fica pronta (face ao orçamento), as tarefas, os imprevistos e o valor;
//  · o plano vivo (Gantt): validadas, por validar, em curso (a encher), atrasadas (com os dias a mais), paradas, por começar; a linha do
//    e o «hoje» (25/11: sem as retas cinzentas do previsto no orçamento, a pedido do Rúben);
//  · «E se…?»: um atraso numa tarefa, «Replanear» ou «Adiantar com a folga» mostram-se primeiro no Gantt (as barras andam), com o impacto
//    na data de fim e nas outras obras dos mesmos técnicos; aplicar fica nos ajustes da obra e avisa os técnicos (e o cliente, se se quiser);
//  · os alertas, cada um com o próximo passo; os imprevistos (com fotografias, custo e dias, e o impacto no prazo e no orçamento antes de
//    registar; com custo, a adenda vai logo ao cliente); a atividade (os ajustes ao plano).
// A lógica está em planoVivo.ts e alertasObra.ts; as mudanças vão pelas ações do motor (A.replanearObra, A.registarImprevisto…).
import { useEstudioEmPagina } from "../estudioEmPaginaCtx";
import { ZonaLargarFotos } from "../ZonaLargarFotos";
import { HorasComBarra } from "./EscolherDuracao";
import { Fragment, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { preCarregarVisualizador3D } from "@/emylia/planta3d/carregarVisualizador3D";
import { EnderecoAtivo, escreverParamUrl, usePainelUrl, useParamUrl } from "../usarParamUrl";
import { COLUNA_MAX, COLUNA_MIN, useLarguraColuna } from "./larguraColuna";
import { BarraRolar } from "./BarraRolar";
import { exportarExcelPlano, exportarPdfPlano } from "./exportarPlano";
import { FitaAgentes, useRastoAgente } from "./FitaAgentes";
import { eValidacao } from "./agentesVivos";
import { SecaoTarefa } from "../estudioPlano/SecaoTarefa";
import { degrauDe, modoDa, propostasDosAgentes, type Proposta } from "./agentes";
import { AnimatePresence, motion } from "framer-motion";
import { Activity, AlertTriangle, MessageSquareText, Hourglass, ArrowLeft, Box, FileDown, FileText, ArrowUpRight, CalendarCheck, CalendarDays, CalendarRange, Camera, Check, CheckCircle2, ChevronDown, CornerDownRight, CircleHelp, ChevronLeft, ChevronRight, Clock, Euro, FastForward, Flag, Gauge, GripVertical, HardHat, Lightbulb, Link2, ListChecks, Lock, MessageSquare, Minus, Package, Pause, Plus, Redo2, ReceiptText, Rocket, Smartphone, RotateCcw, Route, Shuffle, Sparkles, TrendingUp, Users, X, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { comRelogioReal, eur, nfmt, type AreaTarefa, type AvisoTec, type Negocio, type Plano, type Tarefa } from "../motor";
import { souSupervisorDe } from "../supervisorObra";
import { SupervisorDaObra } from "./SupervisorDaObra";
import { GestorDaObra } from "./GestorDaObra";
import { DiasDeTrabalho } from "./DiasDeTrabalho";
import type { Ctx } from "../pecas";
import { NaFrente } from "../NaFrente";
import { COR_FASE, FASES_OBRA } from "../fasesObra";
import { dataCurta, diasDaObra, isoDia } from "../planoObra";
import { oficioDaTarefa, diasQuePode, blocosForaDaObra, faltaParaArrancar, inicioDoPlano, motivoOcupado, obraQueOcupa, obrasDosTecnicos, ocupacaoDosTecnicos, tecnicosDoOficio } from "../preparacaoObra";
import { materiaisPorFase, partesDoFeito, porValidar, progresso } from "../obraOps";
import { duracaoMinima, enviosDe, MOTIVOS_AJUSTE, podeAjustar } from "../trabalhoObra";
import { fimDe } from "../ajustesPlano";
import { faltaParaEncerrar } from "../encerrarObra";
import { atrasar, imprevistosDe, tarefasAfetaveis, GRAVIDADES, type Gravidade } from "../imprevistos";
import { diasAdenda, precoSugeridoLivre, totaisLinhas, valorContrato, type LinhaAdenda } from "../adendas";
import { podeNeg } from "../permissoes";
import { useInventario } from "../inventario/loja";
import { resumoEcNegocio } from "../inventario/ponteNegocios";
import { ImprevistosNaObra } from "../ImprevistosObra";
import { AvatarTec, Miniaturas, nomeTec } from "../AcompanhamentoObra";
import { divisaoDoServico } from "../juntarServicos";
import { SugestoesPlano } from "./SugestoesPlano";
import { EstadoFotos, useFotosAJuntar } from "../fotosDaObra";
import { AntesDepoisPlano } from "./AntesDepoisPlano";
import { AprendizagemOlyvia } from "./AprendizagemOlyvia";
import { Contagem, MOLA, useReduzir } from "../movimento";
import { EstudioPlano, PainelTarefa } from "../estudioPlano/EstudioPlano";
import { NovaTarefa } from "../PlanoInterativo";
import { nomeLinha, porqueNaoMexe, TECS } from "../motor";
import { servicoDaObra } from "../divisoesNegocio";
import { ausenteNoRh, funcaoNaObra } from "../equipa/tecnicos";
import { chefeDe, tecnicosDe, useEquipasObra } from "../equipa/equipasObra";
import { diasDasMicro, esperaNaTarefa, type MudancaMicro } from "../microtarefas";
import { medidasDasAreas, type MedidasDaArea } from "../casa/areasDaTarefa";
import { SubLinhasGantt } from "./SubLinhasGantt";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { definirIrMateriais, materiaisDasTarefasNovas } from "./materiaisTarefasNovas";
import { DispersaoDaEquipa, Aba, ClienteDaObra, EquipaDaObra, Execucao, ExecucaoTarefa, FechoDaObra, MateriaisDaObra } from "./PaineisObra";
import { AgendaEquipa, ComandoHoje, DiarioObra, FechoVivo, PontoDaSemana, PrevisaoViva, Pulso, precisaDeTi, obraViva, type Ir } from "./ComandoObra";
import { ROTULO_VIVO, fimFeito, replanearLigacao, comRestricao, naoCabem, conflitosNovos, ligacoesDoPlano, nomeCurtoTarefa, nomeNoPlano, porqueNaoLigar, rotuloVivo, dataDoDia, derrapagem, diasDeAtraso, estadoVivo, feitoDe, replanear, replanoDe, simularAtraso, type ConflitoFora, type EstadoVivo, type Replano } from "./planoVivo";
import { alertasDaObra, ritmoDaTarefa, type AcaoAlerta, type Alerta } from "./alertasObra";
import { custoDosNossos, pedePorque, type AjusteObra } from "./quemPaga";
import { contasDaObra, type ContasObra } from "./contasDaObra";
import { PorqueAjuste, type ImprevistoInicial } from "./PorqueAjuste";
import { tomarPainelObra } from "./painelPedido";
import { AdendasDaObra } from "./AdendasObra";
import { AvisarTecnicos } from "./AvisarTecnicos";
import { DiasDoTecnico } from "./DiasDoTecnico";
import { avisosPorDar, comTecnicos, marcasDe, segurarAvisos, type AvisoPorDar, type MarcaTarefa } from "./avisosTecnicos";
import { definirQuemAssina } from "./quemAssina";
import { useNomeParaMarcaDagua } from "@/hooks/useNomeParaMarcaDagua";
import { modoReal } from "../acessosPortal";
import { DocumentosDaObra, ProjetoEm3D } from "./DocumentosObra";
import { ContratoDaObra } from "./ContratoObra";
import { BotoesPassos } from "./BotoesPassos";
import { tarefasDaFase } from "../ordemPlano";
import { TemposInfraspeak } from "./TemposInfraspeak";
import { useMicrotarefasAutomaticas } from "./AtualizarMicrotarefas";
import { passoEntre, retratoDe, type Passo } from "./passosObra";
import { LigacoesDaTarefa } from "./LigacoesTarefa";
import { PortalCliente } from "../PortalCliente";
import { ObservacoesObra } from "./ObservacoesObra";
import { observacoesDaObra } from "./observacoesDados";
import { documentosEnviados, porResponder } from "./enviadosAoCliente";
import { nomeDaParcela, parcelaDoArranquePorPagar } from "../parcelas";
import { partesDe } from "../partesBarra";
import { fasesEmTexto, larguraDaPrimeira, mascaraDasFases, NomesDasFases } from "./FasesNaBarra";

const SEM = ["D", "S", "T", "Q", "Q", "S", "S"];
/** 7/12: a previsão, a margem ao vivo e o caminho crítico guardam-se com as contas da obra (refazem-se quando elas se refazem) */
const vivas = new WeakMap<ContasObra, ReturnType<typeof obraViva>>();
function vivaDe(c: ContasObra, d: Negocio, S: Ctx["S"]): ReturnType<typeof obraViva> {
  let v = vivas.get(c);
  if (!v) { v = obraViva(d, S); vivas.set(c, v); }
  return v;
}
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const COL_GANTT = 38; // px por dia útil
const COL_TEC = 84; // 23/11: na vista por técnico, para o nome do serviço caber
const LINHA = 46;
/** 25/11: a altura da sub-faixa das outras obras (e férias) de cada técnico, na vista por técnico */
const ALT_FORA = 34;
const primeiro = (n: string) => n.split(" ")[0];
const dd = (n: number) => `${n} ${Math.abs(n) === 1 ? "dia útil" : "dias úteis"}`;

type Previa = { titulo: string; k: "replanear"; adiantar: boolean } | { titulo: string; k: "atraso"; ti: number; dias: number }
  /** 23/11: pôr («ligar») ou tirar a ligação «para só começa quando de acaba» */
  | { titulo: string; k: "ligar"; para: number; de: number; ligar: boolean }
  /** 23/11 (revisão: «o Elvis só pode na quinta»): o técnico só pode nos dias da semana dados (null: tirar) */
  | { titulo: string; k: "restricao"; tec: string; dias: number[] | null };
type Painel = { k: "tarefa"; ti: number } | { k: "imprevisto"; ti?: number; inicial?: ImprevistoInicial } | { k: "nova"; inicial?: { dia?: number; tec?: string | null; fase?: number } }
  /** 12/11 (quem paga): o «Porquê?» de uma mudança com a obra em curso (volta: a tarefa aberta antes) */
  | { k: "porque"; aj: AjusteObra; volta?: number } | null;
type AbaObra = "plano" | "execucao" | "diario" | "observacoes" | "materiais" | "equipa" | "cliente" | "contrato" | "documentos" | "3d" | "fecho";
const ABAS_OBRA: readonly AbaObra[] = ["plano", "execucao", "diario", "observacoes", "materiais", "equipa", "cliente", "contrato", "documentos", "3d", "fecho"];
const ROTULO_ABA: Record<AbaObra, string> = { plano: "Plano", execucao: "Execução", diario: "Diário", observacoes: "Observações", materiais: "Materiais", equipa: "Equipa", cliente: "Cliente", contrato: "Contrato", documentos: "Documentos", "3d": "3D", fecho: "Fecho" };

/* 12/11 (o «voltar» do browser): o separador (?aba=equipa) e o painel aberto (?painel=tarefa-3) vivem no endereço. O painel em texto:
   tarefa-<i>, imprevisto[-<i>], nova, porque-<o ajuste em JSON>. O que não cabe (o dia e o técnico da tarefa nova, de onde veio o
   «Porquê?») fica em memória: ao recarregar, abre sem isso. */
function codificarPainel(x: Painel): string {
  if (!x) return "";
  if (x.k === "tarefa") return `tarefa-${x.ti}`;
  if (x.k === "imprevisto") return x.ti != null ? `imprevisto-${x.ti}` : "imprevisto";
  if (x.k === "nova") return "nova";
  return "porque-" + JSON.stringify(x.aj);
}
function descodificarPainel(s: string, p: Plano | null | undefined): Painel {
  if (!s || !p) return null;
  let m = /^tarefa-(\d+)$/.exec(s);
  if (m) return p.tasks[+m[1]] ? { k: "tarefa", ti: +m[1] } : null;
  if (s === "imprevisto") return { k: "imprevisto" };
  m = /^imprevisto-(\d+)$/.exec(s);
  if (m) return { k: "imprevisto", ...(p.tasks[+m[1]] ? { ti: +m[1] } : {}) };
  if (s === "nova") return { k: "nova" };
  if (s.startsWith("porque-")) {
    try {
      const aj = JSON.parse(s.slice(7)) as AjusteObra;
      if (aj.k === "nova" ? !!aj.n?.sid : !!p.tasks[aj.ti]) return { k: "porque", aj };
    } catch { /* um endereço estragado: sem painel */ }
  }
  return null;
}

const COR_VIVO: Record<EstadoVivo, string> = {
  validada: "hsl(var(--success))", feita: "#d97706", corrigir: "hsl(var(--destructive))", parada: "#64748b",
  pausada: "#64748b", atrasada: "", "em curso": "", hoje: "", "por começar": "",
};

/** `fechar(mexeu)`: mexeu = o separador ou o painel mudaram no endereço (quem abriu fecha sem recuar no histórico).
 *  `endereco` false: o Estúdio de outra obra, aberto por cima deste, não toca no endereço. */
/** 12/11: numa conta real, o nome de quem está ligado assina pela empresa as adendas que saem daqui (quemAssina.ts). */
function LerQuemAssina() {
  const nome = useNomeParaMarcaDagua();
  useEffect(() => { if (nome) definirQuemAssina(nome); }, [nome]);
  return null;
}

/** 27/11: leva `el` ao topo da área que rola do Estúdio (o <main>), sem mexer no resto: o scrollIntoView rolava também a caixa fixa do
 *  Estúdio (overflow-hidden) quando o fim da página não chegava, e o cabeçalho com os separadores saía do ecrã. */
function rolarNoEstudio(el: Element | null | undefined, reduzir: boolean) {
  if (!el) return;
  const m = el.closest("main");
  if (!m) { el.scrollIntoView?.({ behavior: reduzir ? "auto" : "smooth", block: "start" }); return; }
  const top = el.getBoundingClientRect().top - m.getBoundingClientRect().top + m.scrollTop - 16;
  if (typeof m.scrollTo === "function") m.scrollTo({ top: Math.max(0, top), behavior: reduzir ? "auto" : "smooth" }); else m.scrollTop = Math.max(0, top);
}

/** 27/11: enquanto a barra das ações do Estúdio está em baixo (no telemóvel), a ovelha e o chat sobem (index.css, data-barra-baixo).
 *  Conta quantas barras há (o Estúdio de outra obra abre por cima deste). */
let barrasEmBaixo = 0;
function MarcarBarraEmBaixo() {
  useEffect(() => {
    barrasEmBaixo++;
    document.documentElement.setAttribute("data-barra-baixo", "");
    return () => { barrasEmBaixo = Math.max(0, barrasEmBaixo - 1); if (!barrasEmBaixo) document.documentElement.removeAttribute("data-barra-baixo"); };
  }, []);
  return null;
}

/** 19/11: `voltar`: para onde volta o botão do cabeçalho (nas Operações, «Operações»; por omissão, o negócio). */
export function EstudioObra({ ctx: ctx0, d, fechar, endereco = true, voltar = "Voltar ao negócio" }: { ctx: Ctx; d: Negocio; fechar: (mexeu?: boolean) => void; endereco?: boolean; voltar?: string }) {
  // 23/11 (Rúben: «botões de undo e voltar para a frente para todas as alterações feitas»): cada mudança feita no Estúdio (pelo run) guarda
  // o retrato do plano de antes e de depois (passosObra.ts); anular e refazer repõem-no pelo motor (reporPlanoObra), que grava na base
  const passos = useRef<{ L: Passo[]; pos: number }>({ L: [], pos: 0 });
  const [, setVerPassos] = useState(0);
  const aRepor = useRef(false), diasRef = useRef<Date[]>([]);
  // quantas vezes se anulou ou refez: o painel aberto volta a ler a tarefa (uma nota anulada não fica na caixa de texto)
  const reposicoes = useRef(0);
  const [notaPasso, setNotaPasso] = useState<{ t: string; mau: boolean; n: number } | null>(null);
  // 25/11 (Rúben: «o 3D às vezes só caixas»): o código do 3D pede-se logo que a obra abre, não só ao abrir o separador 3D (com um deploy
  // pelo meio, o ficheiro já não estava no servidor e o 3D caía nas caixas); fica em memória para o resto da sessão
  useEffect(() => { preCarregarVisualizador3D(); }, []);
  const quandoP = (k: number) => (diasRef.current[k] ? dataCurta(diasRef.current[k]) : `dia ${k + 1}`);
  // 23/11 (revisão: «Avisar os técnicos afetados»): as tarefas mudadas aqui (dias ou técnico) e o plano do último aviso; os avisos que o
  // motor daria logo ficam à espera do toque do gestor (avisosTecnicos.ts)
  const baseAv = useRef<MarcaTarefa[] | null>(null), tocadas = useRef(new Set<number>());
  if (!baseAv.current && d.obra.plano) baseAv.current = marcasDe(d.obra.plano);
  const comSeguro = (fn: () => void) => () => {
    const pp = d.obra.plano, av0: AvisoTec[] = pp?.avisos ? JSON.parse(JSON.stringify(pp.avisos)) : [], m0 = pp ? marcasDe(pp) : [];
    fn();
    const p1 = d.obra.plano;
    if (!p1) return;
    if (m0.length !== p1.tasks.length) { baseAv.current = marcasDe(p1); tocadas.current.clear(); return; }
    p1.tasks.forEach((t, ti) => { if (t.dia !== m0[ti].dia || t.dur !== m0[ti].dur || (t.tec ?? null) !== m0[ti].tec) tocadas.current.add(ti); });
    if (comTecnicos(p1)) segurarAvisos(p1, av0, m0);
  };
  const runComPassos = (fn: () => void) => {
    const a = aRepor.current ? null : retratoDe(d);
    ctx0.run(comSeguro(fn));
    if (!a) return;
    const b = retratoDe(d), ps = b ? passoEntre(d, a, b, quandoP) : null;
    if (!ps) return;
    const st = passos.current;
    st.L = [...st.L.slice(0, st.pos), ps].slice(-60);
    st.pos = st.L.length;
    setVerPassos((v) => v + 1);
  };
  const ctx: Ctx = { ...ctx0, run: runComPassos };
  const { S, A, run } = ctx;
  const repor = (ps: Passo, modo: "anular" | "refazer"): boolean => {
    let ok = false;
    aRepor.current = true;
    try { ctx0.run(comSeguro(() => { ok = ctx0.A.reporPlanoObra(d.id, modo === "anular" ? ps.antes : ps.depois, ps.texto, modo); })); } finally { aRepor.current = false; }
    if (ok) reposicoes.current++;
    return ok;
  };
  const anular = (): boolean => {
    const st = passos.current, ps = st.L[st.pos - 1];
    if (!ps) return false;
    if (!ps.pode) { setNotaPasso({ t: `Não se anula «${ps.texto}». ${ps.porque ?? ""}`, mau: true, n: Date.now() }); return false; }
    if (!repor(ps, "anular")) return false;
    st.pos--; setVerPassos((v) => v + 1);
    setNotaPasso({ t: `Anulado: ${ps.texto}`, mau: false, n: Date.now() });
    return true;
  };
  const refazer = (): boolean => {
    const st = passos.current, ps = st.L[st.pos];
    if (!ps) return false;
    if (!repor(ps, "refazer")) return false;
    st.pos++; setVerPassos((v) => v + 1);
    setNotaPasso({ t: `Refeito: ${ps.texto}`, mau: false, n: Date.now() });
    return true;
  };
  /** Volta até ao passo k (o estado depois dele): anula um a um, e para num que não se anula. */
  const voltarAte = (k: number) => { while (passos.current.pos > k + 1) if (!anular()) break; while (passos.current.pos < k + 1) if (!refazer()) break; };
  useEffect(() => { if (!notaPasso) return; const t = setTimeout(() => setNotaPasso(null), notaPasso.mau ? 9000 : 5000); return () => clearTimeout(t); }, [notaPasso?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  // Ctrl+Z anula; Ctrl+Shift+Z e Ctrl+Y refazem (fora das caixas de texto)
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase(), alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.closest("input, textarea, select, [contenteditable=true]"))) return;
      if (k === "z" && !e.shiftKey) { e.preventDefault(); anular(); }
      else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); refazer(); }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  });
  const reduzir = useReduzir();
  const reduzirRef = useRef(reduzir);
  reduzirRef.current = reduzir;
  const p = d.obra.plano;
  const db = useInventario();
  // 24/11 (microtarefas) e 25/11 (as horas pelas microtarefas): ao abrir e quando o Catálogo chega (AtualizarMicrotarefas.tsx)
  useMicrotarefasAutomaticas(ctx0, d);
  const inv = d.obra.ec?.ref ? resumoEcNegocio(db, d.obra.ec.ref) : null;
  // 12/11: o separador e o painel no endereço (o «voltar» do browser fecha o painel ou volta ao separador anterior; recarregar volta aqui)
  const ativo = useContext(EnderecoAtivo);
  const noEndereco = endereco && !!ativo;
  const mexeu = useRef(false), entrouPainel = useRef(false);
  const [painelUrl, setPainelUrl] = useParamUrl<string>("painel", "", undefined, noEndereco ? undefined : false);
  const [painel, setPainelM] = useState<Painel>(() => descodificarPainel(painelUrl, d.obra.plano));
  // 29/11 (Rúben: «memorizar o scroll para quando abrir outra tarefa aparecer na mesma posição»): o painel da tarefa é o mesmo para
  // todas as tarefas (não se refaz ao trocar), e fechado e aberto outra vez volta à posição onde estava
  const scrollDaTarefa = useRef(0);
  const lembrarScroll = useCallback((el: HTMLElement | null) => { if (el) el.scrollTop = scrollDaTarefa.current; }, []);
  const painelRef = useRef(painel);
  painelRef.current = painel;
  // as setas do browser mudaram o painel no endereço: segue-o
  useEffect(() => { if (codificarPainel(painelRef.current) !== painelUrl) setPainelM(descodificarPainel(painelUrl, d.obra.plano)); }, [painelUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  const setPainel = (x: Painel | ((y: Painel) => Painel)) => {
    const antes = painelRef.current, n = typeof x === "function" ? x(antes) : x;
    painelRef.current = n; setPainelM(n);
    const k = codificarPainel(n);
    if (k === codificarPainel(antes)) return;
    // abrir (sem nenhum aberto) junta uma entrada; trocar de painel substitui-a; fechar recua (o «voltar» a seguir não o reabre)
    if (!k && noEndereco && entrouPainel.current) { entrouPainel.current = false; try { window.history.back(); return; } catch { /* sem window */ } }
    if (k && !antes) { entrouPainel.current = noEndereco; mexeu.current = true; }
    setPainelUrl(k, { substituir: !!antes || !k });
  };
  // 19/11 (auditoria): o painel pedido de fora (o Hoje: «O cliente pediu uma alteração» abre a tarefa, onde «Porquê?» › «O cliente pediu»
  // prepara a adenda): abre-se à chegada, como se se tivesse tocado nele
  const pedidoFora = useRef<string | null>(null);
  if (pedidoFora.current === null) pedidoFora.current = tomarPainelObra(d.id);
  useEffect(() => { const x = pedidoFora.current ? descodificarPainel(pedidoFora.current, d.obra.plano) : null; if (x) setPainel(x); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [outra, setOutra] = useState<Negocio | null>(null);
  // o imprevisto a ser registado (painel): o atraso dele mostra-se já no plano vivo, sem a caixa de aplicar
  const [fantasma, setFantasma] = useState<Plano | null>(null);
  const imprevistosRef = useRef<HTMLElement>(null);
  const comandoRef = useRef<HTMLElement>(null), previsaoRef = useRef<HTMLElement>(null);
  // 11/11 (Rúben: «gerir tudo por completo»): os separadores, a vista do plano e o «Desfazer» das mudanças ao plano
  const [aba, setAbaUrl] = useParamUrl<AbaObra>("aba", "plano", ABAS_OBRA, noEndereco ? undefined : false);
  /** Muda o separador sem rolar (quem chama rola para onde quer: a pré-visualização, os imprevistos, o comando). */
  const setAbaSo = (x: AbaObra) => { if (x === aba) return; mexeu.current = true; setAbaUrl(x); };
  // 27/11 (Rúben: «melhora a UX de gestão da obra»): os separadores estão no cabeçalho, sempre à vista; mudar de separador (ou tocar no
  // que já está aberto) leva logo ao conteúdo dele. Antes, «Responder» ao cliente ou «Ver materiais» trocavam o separador lá em baixo,
  // dois ecrãs abaixo, e o gestor ficava a olhar para o topo sem ver o que mudou.
  const abaRef = useRef<HTMLDivElement>(null);
  const setAba = (x: AbaObra) => {
    setAbaSo(x);
    window.setTimeout(() => rolarNoEstudio(abaRef.current, reduzirRef.current), 60);
  };
  // sair do Estúdio: o separador e o painel saem do endereço (não ficam na página do negócio)
  const sair = () => {
    if (noEndereco) {
      setPainelUrl("", { substituir: true }); setAbaUrl("plano", { substituir: true });
      // e o documento ou a adenda aberta (AdendasObra.tsx)
      for (const n of ["adenda", "editar", "doc"]) escreverParamUrl(n, "", true, ativo === "pesquisa" ? "pesquisa" : "hash");
    }
    fechar(mexeu.current);
  };
  // 27/11 (Rúben: «adicionar novas tarefas … ver em destaque o que falta»): o aviso de uma tarefa juntada («Ver nos Materiais») traz o
  // gestor ao separador Materiais, ao destaque «Falta para as tarefas novas», com a tarefa realçada. O motor chama-o pelo registo.
  const [realceMat, setRealceMat] = useState<string | null>(null);
  const irMateriaisRef = useRef<(tarefa?: string) => void>(() => {});
  irMateriaisRef.current = (tarefa) => {
    setPainel(null); setRealceMat(tarefa ?? null); setAbaSo("materiais");
    window.setTimeout(() => rolarNoEstudio(document.querySelector('[aria-label="Falta para as tarefas novas"]') ?? abaRef.current, reduzirRef.current), 120);
  };
  useEffect(() => { definirIrMateriais((x) => irMateriaisRef.current(x)); return () => definirIrMateriais(null); }, []);
  const [vista, setVista] = useState<"gantt" | "tecnicos">("gantt");
  const [verAlertas, setVerAlertas] = useState(false);
  const obras = useMemo(() => obrasDosTecnicos(S, d.id), [S, d.id, S.deals, painel, passos.current.pos, passos.current.L.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // Esc fecha o que está por cima: o painel, depois a pré-visualização, depois o Estúdio (com outra obra aberta, é ela que fecha)
  useEffect(() => {
    if (outra) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (painel) setPainel(null); else if (previa) setPrevia(null); else sair();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [painel, previa, outra, fechar]); // eslint-disable-line react-hooks/exhaustive-deps

  // 25/11 (agentes, etapa 2): com o Agente da Equipa no degrau 2, o aviso aos técnicos sai sozinho 2 minutos depois da última mudança (o
  // gestor ainda pode avisar já ou dizer «Não avisar»), ou ao sair do Estúdio; no degrau 3, uns segundos depois (para juntar mudanças seguidas)
  const pAv = d.obra.plano, planeiaAv = podeNeg(S.role, "obra.planear");
  const degrauEquipa = degrauDe(d.obra.agentes, "equipa");
  const porAvisarAv = pAv && comTecnicos(pAv) && baseAv.current ? avisosPorDar(pAv, baseAv.current, quandoP).filter((x) => tocadas.current.has(x.ti)) : [];
  const chaveAvisos = porAvisarAv.map((x) => `${x.tec}|${x.ti}|${x.t}`).join("¦");
  const [sozinhoEm, setSozinhoEm] = useState<Date | null>(null);
  const avisarAgora = (L: AvisoPorDar[], auto: boolean) => {
    if (!L.length) return;
    run(() => {
      const n = A.avisarTecnicos(d.id, L);
      if (n) A.agentesObra(d.id, { k: "registo", agente: "equipa", auto, texto: `Avisou ${[...new Set(L.map((x) => (TECS.find((y) => y.id === x.tec)?.n ?? x.tec).split(" ")[0]))].join(", ")} das mudanças no plano` });
    });
    const pa = d.obra.plano;
    if (pa && baseAv.current) for (const x of L) baseAv.current[x.ti] = { dia: pa.tasks[x.ti].dia, dur: pa.tasks[x.ti].dur, tec: pa.tasks[x.ti].tec ?? null };
    setSozinhoEm(null);
    setVerPassos((v) => v + 1);
  };
  const pendentes = useRef<{ L: AvisoPorDar[]; enviar: (L: AvisoPorDar[], auto: boolean) => void }>({ L: [], enviar: avisarAgora });
  pendentes.current = { L: planeiaAv && degrauEquipa >= 2 ? porAvisarAv : [], enviar: avisarAgora };
  useEffect(() => {
    if (!chaveAvisos || !planeiaAv || degrauEquipa < 2) { setSozinhoEm(null); return; }
    const ms = degrauEquipa === 3 ? 5000 : 120000;
    setSozinhoEm(new Date(Date.now() + ms));
    const t = window.setTimeout(() => pendentes.current.enviar(pendentes.current.L, true), ms);
    return () => window.clearTimeout(t);
  }, [chaveAvisos, degrauEquipa, planeiaAv]);
  // ao sair do Estúdio, o que estava para sair sozinho sai já
  useEffect(() => () => { try { const x = pendentes.current; if (x.L.length) x.enviar(x.L, true); } catch { /* o ecrã já fechou */ } }, []);
  // 2/12: as medidas das áreas da casa (as divisões das tarefas no Gantt). 7/12: antes do «return» (um hook depois dele rebentava o ecrã
  // quando a obra ganhava ou perdia o plano com o Estúdio aberto)
  const medidasCasa = useMemo(() => medidasDasAreas(d), [d.f, d.linha]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return null;
  // as outras obras (para os técnicos noutra obra): lê-se a cada desenho, porque o estado muda no sítio
  // 27/11 (Rúben: «sinto o estúdio lento»): a ocupação, os alertas e as propostas dos agentes fazem-se uma vez e guardam-se enquanto a
  // obra e os dados da página não mudam (contasDaObra.ts); antes refaziam-se a cada clique, painel ou separador
  // 7/12 (Rúben: «otimiza a gestão da obra»): a chave é o contexto da página (ctx0). O `ctx` daqui refaz-se a cada desenho (o run com os
  // passos), e com ele a guarda nunca acertava: tudo se refazia a cada clique, painel ou separador
  const contas = contasDaObra(ctx0, d, S, inv);
  const ocup = contas.ocup;
  const R: Replano | null = previa ? (previa.k === "atraso" ? simularAtraso(p, previa.ti, previa.dias, ocup) : previa.k === "ligar" ? replanearLigacao(p, previa.para, previa.de, previa.ligar, ocup)
    : previa.k === "restricao" ? replanear(comRestricao(p, previa.tec, previa.dias), ocup, { adiantar: false }) : replanear(p, ocup, { adiantar: previa.adiantar }))
    : fantasma && painel?.k === "imprevisto" ? replanoDe(p, fantasma) : null;
  const fora: ConflitoFora[] = R ? conflitosNovos(S, d, R.plano) : [];
  const alertas = contas.alertas;
  // 25/11 (plano «Obra Viva», etapa 1): o que os seis agentes veem nesta obra
  const propostas: Proposta[] = contas.propostas;
  const vivo = p.estado === "em curso", acabou = p.estado === "concluída";
  const planeia = podeNeg(S.role, "obra.planear");
  // 30/11 (Rúben): o supervisor da obra valida as tarefas, regista imprevistos e fala com o cliente; o resto continua só de quem planeia
  const sup = !planeia && souSupervisorDe(d);
  // a fita dos agentes aparece com a obra em curso ou aprovada (é ela que mostra os alertas, com o próximo passo); quem só lê (o técnico)
  // continua a ver a lista aberta
  const comFita = (vivo || p.estado === "aprovado") && planeia;
  const fim = Math.max(1, fimDe(p.tasks)), der = derrapagem(p);
  const fimR = R ? R.fimDepois : fim;
  const inicio = inicioDoPlano(p) ?? new Date();
  // 12/11: os números vivos (a previsão vai além do fim do plano: as datas têm de chegar lá)
  const viva = vivaDe(contas, d, S);
  const nDias = Math.max(fim, fimR, viva.prev ? viva.prev.ate : 0) + 3;
  const dias = diasDaObra(inicio, nDias, p.trabalho);
  const PV = porValidar(p);
  const falta = vivo ? faltaParaEncerrar(d, S, db) : [];
  const faltaArrancar = p.estado === "aprovado" ? faltaParaArrancar(d, db, S) : [];
  const ims = imprevistosDe(d), imsAbertos = ims.filter((i) => i.estado !== "fechado" && i.estado !== "aprovado");
  const val = (() => { try { return valorContrato(d, S); } catch { return null; } })();
  const custoPend = ims.filter((i) => i.estado === "aberto" || i.estado === "proposta").reduce((a, i) => a + (i.custo ?? 0), 0);
  const nossos = custoDosNossos(d);
  const nDocs = porResponder(documentosEnviados(d, S));
  // 9/12: no separador Observações, o número de problemas (as outras secções não pedem atenção)
  const nObs = observacoesDaObra(d).filter((o) => o.secs.includes("problemas")).length;
  const validadas = p.tasks.filter((t) => acabou || estadoVivo(t, p) === "validada").length;
  const fazer = (fn: () => void) => run(fn);
  // 23/11: cada mudança fica nos passos (anular / refazer, no topo); o «Desfazer» de 7 segundos saiu
  const mudar = (_ti: number, fn: () => void) => fazer(fn);
  diasRef.current = dias;
  // 7/12: é a mesma conta de cima (o mesmo plano, no mesmo desenho): não se refaz
  const porAvisar = porAvisarAv;
  const deFerias = (tec: string, iso: string) => ausenteNoRh(tec, iso) || !!TECS.find((y) => y.id === tec)?.feriasDatas?.includes(iso);
  const foraDaObra = (tec: string, k: number) => { const x = dias[k]; if (!x) return false; const iso = isoDia(x); return deFerias(tec, iso) || !!ocup.get(tec)?.has(iso); };
  const podeMexer = (ti: number) => planeia && !acabou && !porqueNaoMexe(p, ti);
  // 2/12: as medidas das áreas da casa (as divisões das tarefas no Gantt)
  const podeCriar = planeia && !acabou;
  // 12/11 (Rúben: «quem paga?»): com a obra em curso, juntar uma tarefa, prolongá-la (dias ou horas) ou dar-lhe um atraso pergunta porquê
  // antes de mudar o plano. As peças partilhadas (o painel da tarefa, a tarefa nova, o Gantt) mudam pelo `ctxObra`, que desvia essas mudanças.
  const pedir = (aj: AjusteObra): boolean => {
    if (!pedePorque(p, aj)) return false;
    setPrevia(null);
    setPainel((x) => ({ k: "porque", aj, ...(x?.k === "tarefa" ? { volta: x.ti } : x?.k === "porque" && x.volta != null ? { volta: x.volta } : {}) }));
    return true;
  };
  const ctxObra: Ctx = !vivo ? ctx : {
    ...ctx,
    A: new Proxy(A, {
      get(o, k, r) {
        if (k === "ajustarTarefa") return (id: number, ti: number, m: Parameters<typeof A.ajustarTarefa>[2]) => {
          if ((m.dur != null || m.h != null) && pedir({ k: "prolongar", ti, ...(m.dur != null ? { dur: m.dur } : {}), ...(m.h != null ? { h: m.h } : {}) })) {
            if (m.nota != null) o.ajustarTarefa(id, ti, { nota: m.nota });
            return;
          }
          return o.ajustarTarefa(id, ti, m);
        };
        if (k === "novaTarefaPlano") return (id: number, n: Parameters<typeof A.novaTarefaPlano>[1]) => (pedir({ k: "nova", n }) ? null : o.novaTarefaPlano(id, n));
        return Reflect.get(o, k, r);
      },
    }),
  };
  // 23/11: pôr ou tirar uma ligação entre tarefas abre a pré-visualização do impacto (o fim, as tarefas que mudam, os técnicos)
  const pedirLigacao = (para: number, de: number, ligar: boolean) => {
    // 3/12 (Rúben: «remover as ligações deve ser direto, não esperar validação; eu clico e nada faz»): tirar faz-se logo (a pré-visualização
    // abria-se longe do painel da tarefa e parecia que o botão não fazia nada); tirar uma ligação não atrasa nada nem avisa o cliente
    // 3/12 (Rúben: «as dependências não devem alterar o plano, eu tenho de ser flexível»): ligar também é direto e não mexe em datas
    fazer(() => { A.ligarTarefas(d.id, para, de, ligar, { motivo: ligar ? "Ligação entre tarefas" : "Ligação tirada", cliente: false }); });
  };
  // 23/11 (revisão: «o Elvis só pode na quinta»): o «E se…?» com os dias em que o técnico pode vir (a partir do controlo à vista no Plano)
  const pedirRestricao = (tec: string, ds: number[] | null) => {
    const nome = (nomeTec(tec) || tec).split(" ")[0];
    setPrevia({ titulo: ds && ds.length ? `${nome} só pode ${diasQuePode(ds)}` : `${nome} volta a poder todos os dias`, k: "restricao", tec, dias: ds && ds.length ? ds : null });
    window.setTimeout(() => rolarNoEstudio(document.querySelector('[aria-label="Antes de aplicar"]'), reduzir), 60);
  };
  const abrirImprevisto = (x: ImprevistoInicial) => { setPrevia(null); setPainel({ k: "imprevisto", ti: x.ti, inicial: x }); };
  const n = {
    execucao: p.tasks.filter((t) => ["feita", "atrasada", "corrigir"].includes(estadoVivo(t, p))).length,
    // 27/11: e os materiais das tarefas novas por encomendar ou sem fornecedor (o destaque do separador)
    materiais: alertas.filter((x) => x.id.startsWith("mat-")).length + materiaisDasTarefasNovas(d, inv).filter((x) => x.estado === "por encomendar" || x.estado === "sem fornecedor").length,
    equipa: alertas.filter((x) => x.id.startsWith("conflito-") || x.id.startsWith("sem-")).length,
    cliente: (d.obra.chat ?? []).filter((m) => m.de === "cliente" && !m.lida).length + (d.adendas ?? []).filter((a) => a.estado === "enviada" || a.estado === "recusada").length,
    fecho: vivo ? falta.length : 0,
  };

  const verImprevisto = (id: string) => {
    rolarNoEstudio(imprevistosRef.current, reduzir);
    window.setTimeout(() => (document.querySelector(`[aria-label="Imprevisto ${id}"]`) as HTMLElement | null)?.focus?.(), 300);
  };
  const agir = (a: AcaoAlerta) => {
    // 23/11 (permissões): sem negocios.obra.planear o Estúdio é só de leitura (os cartões nem mostram as ações)
    if (!planeia) return;
    switch (a.k) {
      case "prolongar": setPainel(null); if (!pedir({ k: "prolongar", ti: a.ti, dur: a.dur })) setPrevia({ titulo: `Pôr ${(p.tasks[a.ti]?.nome ?? "a tarefa").toLowerCase()} em dia`, k: "replanear", adiantar: false }); break;
      case "validar": fazer(() => A.validarTarefa(d.id, a.ti)); break;
      case "tarefa": setPainel({ k: "tarefa", ti: a.ti }); break;
      case "imprevisto": verImprevisto(a.id); break;
      case "passar": mudar(a.ti, () => A.trocarTec(d.id, a.ti, a.tec)); break;
      case "outra": setOutra(a.obra); break;
      case "replanear": setPainel(null); setPrevia({ titulo: "Replanear a obra", k: "replanear", adiantar: true }); break;
      case "adiantar": setPainel(null); setPrevia({ titulo: "Adiantar com a folga", k: "replanear", adiantar: true }); break;
      // 25/11: antecipar de uma vez o que vem depois de um buraco; se não der (técnicos noutra obra), abre a tarefa seguinte
      // 25/11 (agentes): o rascunho do Agente do Cliente só sai quando o gestor carrega
      case "avisarCliente": fazer(() => A.avisarClienteObra(d.id, a.texto)); break;
      case "fecharBuraco": { let r = 0; fazer(() => { r = A.fecharBuraco(d.id, a.ini, a.fim); }); if (!r && a.ti != null) setPainel({ k: "tarefa", ti: a.ti }); break; }
      // 27/11 (agentes): passar a tarefa que travava a um colega livre e antecipar o resto, de uma vez
      // 27/11 (agentes, tudo dentro do Estúdio): adiar até o técnico estar livre; puxar uma tarefa para dias em que a obra ficava parada
      case "adiar": mudar(a.ti, () => A.adiar(d.id, a.ti)); break;
      case "puxar": mudar(a.ti, () => A.ajustarTarefa(d.id, a.ti, { dia: a.dia })); break;
      case "passarEAntecipar": { let r = 0; fazer(() => { r = A.passarEAntecipar(d.id, a.ti, a.tec, a.ini, a.fim); }); if (!r) setPainel({ k: "tarefa", ti: a.ti }); break; }
      case "conversa": setAba("cliente"); break;
      case "aceitarFim": fazer(() => A.aceitarFimObra(d.id, a.dias)); break;
      case "materiais": setAba("materiais"); break;
    }
  };

  // 12/11: o que as peças vivas (pulso, comando, previsão, agenda, diário) usam para levar cada coisa ao sítio dela
  const rolar = (r: React.RefObject<HTMLElement>) => window.setTimeout(() => rolarNoEstudio(r.current, reduzir), 60);
  const ir: Ir = {
    tarefa: (ti) => setPainel({ k: "tarefa", ti }), aba: (x) => setAba(x), outra: setOutra,
    replanear: () => { if (!planeia) return; setPainel(null); setAbaSo("plano"); setPrevia({ titulo: "Pôr a obra em dia", k: "replanear", adiantar: true }); },
    imprevisto: (id) => { setAbaSo("plano"); if (id) window.setTimeout(() => verImprevisto(id), 80); else rolar(imprevistosRef); },
    previsao: () => { setAbaSo("plano"); rolar(previsaoRef); }, comando: () => rolar(comandoRef),
  };
  const pedidos = precisaDeTi(ctx, d, ir);
  // 25/11 (agentes, etapa 2): o que os agentes pedem entra no «Precisa de ti» numa linha só, que leva à fita
  {
    // 14/12: sem as validações, que já estão juntas no «Validar N tarefas»
    const pedem = planeia ? propostas.filter((x) => modoDa(x, d.obra.agentes) === "pede" && !eValidacao(x)) : [];
    if (pedem.length) pedidos.push({ k: "agentes", t: `Os agentes pedem ${pedem.length} ${pedem.length === 1 ? "decisão" : "decisões"}`, sub: pedem.slice(0, 2).map((x) => x.titulo).join(" · "),
      rot: "Ver", fn: () => { setAbaSo("plano"); window.setTimeout(() => rolarNoEstudio(document.querySelector('[aria-label="Os agentes da obra"]'), reduzir), 80); }, nivel: pedem.some((x) => x.nivel === "critico") ? "critico" : "atencao" });
  }
  // 14/12: o resumo da obra (pulso, gestor e supervisor, hoje, agentes) e a linha que o diz fechado, fora do separador Plano
  const resumoDaObra = (<>
    {viva.prev && <Pulso d={d} S={S} dias={dias} prev={viva.prev} margem={viva.margem} precisa={pedidos.length} ir={ir} />}
    {/* 30/11 (Rúben): o supervisor de obra, atribuído pelo gestor, por baixo dos KPIs, com o botão para lhe ligar */}
    {/* 14/12 (Rúben): o gestor da obra ao lado (no computador) ou por cima (no telemóvel) */}
    {/* 14/12 (Rúben: «melhora esta UI»): os dois num só cartão, mais baixo, com o botão de cada um à direita */}
    <div className="grid divide-y divide-border overflow-hidden rounded-3xl cartao empty:hidden lg:grid-cols-2 lg:divide-x lg:divide-y-0">
      <GestorDaObra ctx={ctx} d={d} embutido />
      <SupervisorDaObra ctx={ctx} d={d} embutido />
    </div>
    {(vivo || p.estado === "aprovado") && <ComandoHoje ctx={ctx} d={d} dias={dias} pedidos={pedidos} ir={ir} comandoRef={comandoRef} />}
    {(vivo || p.estado === "aprovado") && <FitaAgentes ctx={ctx} d={d} propostas={propostas} agir={agir} />}
  </>);
  const linhaDoResumo = (() => {
    const L: string[] = [];
    if (viva.prev) {
      const pt = partesDoFeito(p);
      const pv = viva.prev; // o mesmo dia que o anel mostra (passado o plano: «Dia 23 · plano de 21»)
      L.push(`${Math.round(pt.terminado * 100)}%`, pv.alem > 0 ? `Dia ${pv.fimPlano + pv.alem} · plano de ${pv.fimPlano}` : `Dia ${Math.min(p.dia + 1, pv.fimPlano)} de ${pv.fimPlano}`);
    }
    if (pedidos.length) L.push(`${pedidos.length} ${pedidos.length === 1 ? "precisa" : "precisam"} de ti`);
    const avisos = planeia ? propostas.filter((x) => !eValidacao(x) && modoDa(x, d.obra.agentes) !== "ver").length : 0;
    if (vivo || p.estado === "aprovado") L.push(avisos ? `Agentes: ${avisos} ${avisos === 1 ? "aviso" : "avisos"}` : "Agentes: tudo em ordem");
    return L.join(" · ");
  })();
  // o botão principal: um só, pelo momento da obra
  // 20/11 (Rúben): no 50-25-25, a parcela do arranque está no Financeiro desde o contrato assinado; a obra arranca com ela paga
  const parcelaArranque = p.estado === "aprovado" ? parcelaDoArranquePorPagar(S, d) : null;
  // 23/11 (permissões: «o técnico pode ver a operação mas não clicar em nada»): sem negocios.obra.planear não há botão principal
  const principal = sup ? (vivo && PV.length ? { t: PV.length === 1 ? "Validar a tarefa feita" : `Validar ${PV.length} tarefas feitas`, icone: CheckCircle2, desligado: false, porque: "", fn: () => fazer(() => A.validarVarias(d.id, PV)) }
      : vivo ? { t: "Registar imprevisto", icone: AlertTriangle, desligado: false, porque: "", fn: () => setPainel({ k: "imprevisto" }) } : null)
    : !planeia ? null : p.estado === "aprovado"
    ? { t: "Arrancar a obra", icone: Rocket, desligado: faltaArrancar.length > 0 || !planeia || !!parcelaArranque, porque: faltaArrancar.length ? `Falta ${faltaArrancar.join(", ")}.` : parcelaArranque ? `À espera de ${nomeDaParcela(parcelaArranque)} paga, no Financeiro.` : !planeia ? "Quem arranca a obra são as Operações." : "", fn: () => fazer(() => A.arrancar(d.id)) }
    : vivo && PV.length ? { t: PV.length === 1 ? "Validar a tarefa feita" : `Validar ${PV.length} tarefas feitas`, icone: CheckCircle2, desligado: !planeia, porque: "", fn: () => fazer(() => A.validarVarias(d.id, PV)) }
    : vivo && !falta.length ? { t: "Encerrar a obra", icone: CalendarCheck, desligado: !planeia, porque: "", fn: () => fazer(() => A.fimObra(d.id)) }
    : vivo ? { t: "Registar imprevisto", icone: AlertTriangle, desligado: false, porque: "", fn: () => setPainel({ k: "imprevisto" }) }
    : null;

  return (
    <NaFrente>
      <motion.div className="fixed inset-0 flex flex-col overflow-hidden bg-pagina" role="dialog" aria-modal="true" aria-labelledby="estudio-obra-titulo"
        initial={reduzir ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: "easeOut" }}>
        {modoReal() && <LerQuemAssina />}
        {/* ---------------------------------------------------------------- o cabeçalho */}
        <header className="border-b border-border bg-card/95 backdrop-blur">
          <div className="mx-auto flex max-w-[1900px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <Button type="button" variant="outline" className="min-h-11 shrink-0" onClick={sair} aria-label={voltar}><ArrowLeft className="h-4 w-4 sm:mr-1.5" aria-hidden="true" /><span className="hidden sm:inline">{voltar}</span></Button>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Estúdio da obra</p>
                <h1 id="estudio-obra-titulo" className="truncate text-xl font-semibold tracking-tight">{d.nome} · {servicoDaObra(d, nomeLinha(d))}</h1>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Saude p={p} der={der} alem={viva.prev?.alem ?? 0} />
              {vivo && planeia && !comRelogioReal() && (
                <span role="group" aria-label="Dia da obra (simulação)" className="inline-flex items-center rounded-full border border-input">
                  <button type="button" aria-label="Dia anterior" disabled={p.dia <= 0} onClick={() => fazer(() => A.irParaDia(d.id, p.dia - 1))} className="grid h-10 w-10 place-items-center rounded-full hover:bg-muted disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
                  <span className="px-1 text-sm tabular-nums">Dia {p.dia + 1}</span>
                  <button type="button" aria-label="Dia seguinte" onClick={() => fazer(() => A.irParaDia(d.id, p.dia + 1))} className="grid h-10 w-10 place-items-center rounded-full hover:bg-muted"><ChevronRight className="h-4 w-4" /></button>
                </span>
              )}
              {planeia && !acabou && <BotoesPassos L={passos.current.L} pos={passos.current.pos} anular={anular} refazer={refazer} voltarAte={voltarAte} />}
              {vivo && planeia && <Button type="button" variant="outline" className="min-h-11 px-3 sm:px-4" aria-label="Replanear" onClick={() => { setPainel(null); setPrevia({ titulo: "Replanear a obra", k: "replanear", adiantar: true }); }}><Shuffle className="h-4 w-4 sm:mr-1.5" aria-hidden="true" /><span className="hidden sm:inline">Replanear</span></Button>}
              {vivo && (planeia || sup) && principal?.t !== "Registar imprevisto" && <Button type="button" variant="outline" className="hidden min-h-11 px-3 sm:inline-flex sm:px-4" aria-label="Registar imprevisto" onClick={() => setPainel({ k: "imprevisto" })}><AlertTriangle className="h-4 w-4 sm:mr-1.5" aria-hidden="true" /><span className="hidden sm:inline">Imprevisto</span></Button>}
              {principal && <Button type="button" className="hidden min-h-11 sm:inline-flex" disabled={principal.desligado} title={principal.porque || undefined} onClick={principal.fn}><principal.icone className="mr-1.5 h-4 w-4" aria-hidden="true" />{principal.t}</Button>}
            </div>
          </div>
          {principal?.porque && <p className="mx-auto max-w-[1900px] px-4 pb-2 text-sm text-amber-800 dark:text-amber-300 sm:px-6">{principal.porque}</p>}
          {/* ------------------------------------------------------------ 11/11: os separadores (o plano, a execução, os materiais, a equipa, o cliente, o fecho)
              27/11: no cabeçalho, sempre à vista (antes ficavam por baixo do comando e da fita dos agentes, a dois ecrãs do topo) */}
          <div role="tablist" aria-label="O que gerir" className="mx-auto flex max-w-[1900px] gap-1 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:px-6">
            <Aba on={aba === "plano"} rot="Plano" n={alertas.length} aviso onClick={() => setAba("plano")} icone={<CalendarRange className="h-4 w-4" />} />
            <Aba on={aba === "execucao"} rot="Execução" n={n.execucao} aviso onClick={() => setAba("execucao")} icone={<ListChecks className="h-4 w-4" />} />
            <Aba on={aba === "diario"} rot="Diário" onClick={() => setAba("diario")} icone={<Camera className="h-4 w-4" />} />
            {/* 9/12 (Rúben): as observações da obra por secções (problemas, retificações, material…), também as do Infraspeak */}
            <Aba on={aba === "observacoes"} rot="Observações" n={nObs} onClick={() => setAba("observacoes")} icone={<MessageSquareText className="h-4 w-4" />} />
            <Aba on={aba === "materiais"} rot="Materiais" n={n.materiais} aviso onClick={() => setAba("materiais")} icone={<Package className="h-4 w-4" />} />
            <Aba on={aba === "equipa"} rot="Equipa" n={n.equipa} aviso onClick={() => setAba("equipa")} icone={<Users className="h-4 w-4" />} />
            <Aba on={aba === "cliente"} rot="Cliente" n={n.cliente} aviso onClick={() => setAba("cliente")} icone={<MessageSquare className="h-4 w-4" />} />
            {/* 23/11 (Rúben): as linhas do contrato, com o serviço e o produto juntos */}
            <Aba on={aba === "contrato"} rot="Contrato" onClick={() => setAba("contrato")} icone={<ReceiptText className="h-4 w-4" />} />
            {/* 12/11 (Rúben): os documentos enviados ao cliente e o projeto em 3D */}
            <Aba on={aba === "documentos"} rot="Documentos" n={nDocs} onClick={() => setAba("documentos")} icone={<FileText className="h-4 w-4" />} />
            <Aba on={aba === "3d"} rot="3D" onClick={() => setAba("3d")} icone={<Box className="h-4 w-4" />} />
            <Aba on={aba === "fecho"} rot="Fecho" n={n.fecho} onClick={() => setAba("fecho")} icone={<Flag className="h-4 w-4" />} />
          </div>
        </header>

        {/* 23/11 (Rúben: «mega next-level», o telemóvel do gestor em obra): as ações ao alcance do polegar, em baixo; no ecrã largo ficam no topo */}
        {(vivo || p.estado === "aprovado") && <MarcarBarraEmBaixo />}
        {(vivo || p.estado === "aprovado") && (
          <nav aria-label="Ações rápidas" className="fixed inset-x-0 bottom-0 z-40 flex gap-2 border-t border-border bg-card/95 px-3 pt-2 backdrop-blur sm:hidden" style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}>
            {/* 23/11 (revisão a 390 px: o botão principal saía do ecrã): com o principal, os outros dois ficam só com o ícone (e o número) */}
            <Button type="button" variant="outline" aria-label={`Precisa de ti${pedidos.length ? ` (${pedidos.length})` : ""}`} title="Precisa de ti"
              className={cn("relative min-h-12 rounded-2xl", principal ? "min-w-12 shrink-0 px-3" : "min-w-0 flex-1")} onClick={() => { setAbaSo("plano"); ir.comando(); }}>
              <Zap className={cn("h-4 w-4 text-amber-600", !principal && "mr-1.5")} aria-hidden="true" />{!principal && "Precisa de ti"}
              {pedidos.length > 0 && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-xs font-semibold text-amber-900">{pedidos.length}</span>}
            </Button>
            {vivo && (planeia || sup) && principal?.t !== "Registar imprevisto" && (
              <Button type="button" variant="outline" aria-label="Imprevisto" title="Imprevisto" className={cn("min-h-12 rounded-2xl", principal ? "min-w-12 shrink-0 px-3" : "min-w-0 flex-1")} onClick={() => setPainel({ k: "imprevisto" })}><AlertTriangle className={cn("h-4 w-4", !principal && "mr-1.5")} aria-hidden="true" />{!principal && "Imprevisto"}</Button>
            )}
            {principal && <Button type="button" className="min-h-12 min-w-0 flex-1 rounded-2xl" disabled={principal.desligado} onClick={principal.fn}><principal.icone className="mr-1.5 h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{principal.t}</span></Button>}
          </nav>
        )}
        <div className="relative flex min-h-0 flex-1">
          <main className="min-w-0 flex-1 overflow-y-auto pb-24 sm:pb-0">
            <div className="mx-auto max-w-[1900px] space-y-6 px-4 py-5 sm:px-6">
              {/* ------------------------------------------------------------ 12/11: o pulso (os números, que se tocam) e o comando de hoje */}
              {/* 12/11 (Rúben): as adendas por disparar e o percurso das que andam, em cima, sem sair do Estúdio */}
              {(vivo || acabou) && <AdendasDaObra ctx={ctx} d={d} />}
              {/* 14/12 (Rúben: «ao entrar numa tab que não seja a de plano, a parte dos agentes e overview devem estar numa dropdown fechada
                  porque não é o foco da tab»): no Plano, tudo aberto; nos outros separadores, recolhido numa secção com o essencial numa
                  linha, lembrada por separador neste browser. Fechada, não se desenha (nem os agentes). */}
              {aba === "plano" ? resumoDaObra : (
                <SecaoTarefa key={`resumo-${aba}`} id={`resumo-${aba}`} grande preguicosa titulo="Resumo da obra" icone={<Activity />} resumo={linhaDoResumo}
                  className="rounded-3xl cartao px-4 sm:px-5">
                  <div className="space-y-6">{resumoDaObra}</div>
                </SecaoTarefa>
              )}

              {/* ------------------------------------------------------------ «E se…?»: a pré-visualização, antes de aplicar */}
              <AnimatePresence>
                {planeia && previa && R && <PreviaPlano key="previa" ctx={ctx} d={d} previa={previa} setPrevia={setPrevia} R={R} fora={fora} dias={dias} abrirOutra={setOutra} ocup={ocup} abrirImprevisto={abrirImprevisto} />}
              </AnimatePresence>

              {/* ------------------------------------------------------------ 23/11: avisar os técnicos a quem a obra mudou (só com o toque do gestor) */}
              {planeia && !previa && porAvisar.length > 0 && (
                <AvisarTecnicos key={porAvisar.map((x) => x.tec + x.t).join("|")} L={porAvisar}
                  sozinhoEm={sozinhoEm} avisar={(L) => avisarAgora(L, false)}
                  agoraNao={() => { if (d.obra.plano) baseAv.current = marcasDe(d.obra.plano); tocadas.current.clear(); setVerPassos((v) => v + 1); }} />
              )}

              {/* troca logo (sem esperar pela saída do anterior), com uma entrada curta; 27/11: os separadores estão no cabeçalho */}
              <motion.div key={aba} ref={abaRef} role="tabpanel" aria-label={ROTULO_ABA[aba]} initial={reduzir ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }} className="scroll-mt-4 space-y-6">
                  {aba === "plano" && <>
              {/* ------------------------------------------------------------ o plano vivo
                  27/11 (Rúben: «melhora a UX de gestão da obra»): o Gantt vem primeiro no Plano (é onde se gere); a previsão (horas, custo por
                  fase, caminho crítico) passou para baixo dos imprevistos: é o detalhe do «Fim provável» e da «Margem», que levam lá */}
              <GanttVivo extraBarra={<DiasDeTrabalho ctx={ctx} d={d} mexe={planeia && !acabou} />} titulo={previa ? "O plano, se aplicar" : R ? "O plano, com o imprevisto" : "O plano vivo"} p={p} R={R} dias={dias} sel={painel?.k === "tarefa" ? painel.ti : null} abrir={(ti) => setPainel({ k: "tarefa", ti })} imprevistos={ims.map((i) => ({ id: i.id, dia: i.dia, texto: i.texto }))} reduzir={reduzir}
                vista={vista} setVista={setVista} podeMexer={podeMexer} mover={(ti, m) => mudar(ti, () => ctxObra.A.ajustarTarefa(d.id, ti, m))}
                nova={podeCriar ? (dia, tec) => setPainel({ k: "nova", inicial: { dia, tec } }) : undefined} obras={obras} deFerias={deFerias} abrirOutra={setOutra}
                espera={planeia && !acabou ? (ti, n) => mudar(ti, () => ctxObra.A.esperaDaTarefa(d.id, ti, n)) : undefined}
                detalhe={{ medidas: medidasCasa, pode: planeia && !acabou, areas: (ti, L) => mudar(ti, () => ctxObra.A.areasDaTarefa(d.id, ti, L)),
                  diaMicro: (ti, id, dia) => mudar(ti, () => ctxObra.A.microtarefas(d.id, ti, { k: "dia", id, dia })),
                  ordemAreas: (ti, L) => mudar(ti, () => ctxObra.A.areasDaTarefa(d.id, ti, L, { ordem: true })),
                  moverMicro: (ti, id, para) => mudar(ti, () => ctxObra.A.microtarefas(d.id, ti, { k: "mover", id, para })),
                  tirarMicro: (ti, id) => mudar(ti, () => ctxObra.A.microtarefas(d.id, ti, { k: "tirar", id })),
                  separarMicros: (ti, ids, area) => mudar(ti, () => { ctxObra.A.microsEmTarefasPlano(d.id, ti, ids, area); }),
                  juntarMicro: (ti, n, area) => mudar(ti, () => ctxObra.A.microtarefas(d.id, ti, { k: "juntar", n, ...(area ? { area } : {}) })),
                  quemMicro: (ti, id, tecs) => mudar(ti, () => ctxObra.A.microtarefas(d.id, ti, { k: "tecs", id, tecs })),
                  quemArea: (ti, area, tecs) => mudar(ti, () => ctxObra.A.microtarefas(d.id, ti, { k: "quemArea", area, tecs })),
                  mudarMicro: (ti, m) => mudar(ti, () => ctxObra.A.microtarefas(d.id, ti, m)) }}
                critico={viva.critico} passar={planeia && !acabou ? (ti, tec) => mudar(ti, () => A.trocarTec(d.id, ti, tec)) : undefined}
                ligar={planeia && !acabou ? (para, de) => pedirLigacao(para, de, true) : undefined}
                novaTarefa={podeCriar ? (fase) => setPainel({ k: "nova", ...(fase ? { inicial: { fase } } : {}) }) : undefined}
                juntar={planeia && !acabou ? () => run(() => { A.juntarServicosPlano(d.id); }) : undefined}
                preparar={planeia && !acabou ? (ti) => run(() => { A.prepararDemolicao(d.id, ti); }) : undefined}
                ordenar={planeia && !acabou ? (ti, para) => mudar(ti, () => A.ordemTarefaPlano(d.id, ti, para)) : undefined}
                exportar={{ pdf: () => exportarPdfPlano(d, S, inv), excel: () => exportarExcelPlano(d, S, inv) }} />
              {planeia && !acabou && <DiasDoTecnico p={p} pedir={pedirRestricao} />}
              {/* 25/11: as horas de cada tarefa pelas microtarefas do Infraspeak */}
              {planeia && !acabou && !previa && <TemposInfraspeak ctx={ctxObra} d={d} podeMexer={podeMexer} mudar={mudar} />}

              <div className="grid gap-6 lg:grid-cols-2">
                {/* ------------------------------------------------------------ os alertas
                    27/11: com a fita dos agentes no topo, os mesmos alertas em cartões aqui eram repetidos (9 cartões, ecrã e meio): ficam
                    recolhidos numa linha, e abrem-se para os ver em lista */}
                <section aria-label="Alertas" className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-[15px] font-semibold">Alertas {alertas.length > 0 && <span className="rounded-full bg-muted px-2 text-sm font-medium tabular-nums">{alertas.length}</span>}</h2>
                    {comFita && alertas.length > 0 && (
                      <Button type="button" size="sm" variant="ghost" className="min-h-9 rounded-full" aria-expanded={verAlertas} onClick={() => setVerAlertas((x) => !x)}>
                        {verAlertas ? "Recolher" : "Ver em lista"}<ChevronDown className={cn("ml-1 h-4 w-4 transition-transform", verAlertas && "rotate-180")} aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                  {comFita && alertas.length > 0 && !verAlertas && <p className="rounded-xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">São os mesmos que os agentes mostram no topo, cada um com o próximo passo.</p>}
                  <AnimatePresence initial={false}>
                    {comFita && alertas.length > 0 && !verAlertas ? null : !alertas.length ? (
                      <motion.p key="ok" initial={reduzir ? false : { opacity: 0 }} animate={{ opacity: 1 }} className="flex items-center gap-2 rounded-xl bg-success/10 px-4 py-3 text-[15px] text-success">
                        <Check className="h-5 w-5" aria-hidden="true" />{acabou ? "Obra concluída." : "Tudo em dia: nada atrasado, nada à espera."}
                      </motion.p>
                    ) : alertas.map((a) => <CartaoAlerta key={a.id} a={a} agir={agir} reduzir={reduzir} soLer={!planeia} />)}
                  </AnimatePresence>
                </section>

                {/* ------------------------------------------------------------ os imprevistos */}
                <section ref={imprevistosRef} aria-label="Imprevistos" className="scroll-mt-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-[15px] font-semibold">Imprevistos</h2>
                    {vivo && (planeia || sup) && <Button type="button" size="sm" variant="outline" className="min-h-9" onClick={() => setPainel({ k: "imprevisto" })}><Plus className="mr-1 h-4 w-4" aria-hidden="true" />Registar</Button>}
                  </div>
                  {imsAbertos.length ? <ImprevistosNaObra ctx={ctx} d={d} porDisparar /> : <p className="rounded-xl bg-muted/50 px-4 py-3 text-[15px] text-muted-foreground">{ims.length ? "Os imprevistos estão todos tratados." : "Sem imprevistos. Se aparecer um problema na obra, registe-o aqui: vê logo o impacto no prazo e no valor."}</p>}
                  {ims.filter((i) => i.estado === "fechado" || i.estado === "aprovado").length > 0 && (
                    <ul className="space-y-1 text-sm text-muted-foreground">
                      {ims.filter((i) => i.estado === "fechado" || i.estado === "aprovado").map((i) => <li key={i.id} className="flex items-center gap-2"><Check className="h-4 w-4 text-success" aria-hidden="true" />{i.texto} · {i.estado === "aprovado" ? `aprovado (${i.adenda})` : i.decisao ?? "fechado"}</li>)}
                    </ul>
                  )}
                </section>
              </div>

              {viva.prev && !previa && <PrevisaoViva d={d} S={S} dias={dias} prev={viva.prev} margem={viva.margem} critico={viva.critico} ir={ir} previsaoRef={previsaoRef} />}

              {/* ------------------------------------------------------------ a atividade: os ajustes ao plano */}
              {(d.obra.alteracoes ?? []).length > 0 && (
                <section aria-label="O que mudou no plano" className="space-y-2">
                  <h2 className="text-[15px] font-semibold">O que mudou no plano</h2>
                  {nossos.n > 0 && <p className="text-sm text-amber-800 dark:text-amber-300">Atrasos e erros nossos: {nossos.n} {nossos.n === 1 ? "mudança" : "mudanças"}, {nfmt(nossos.horas)} h, <b className="tabular-nums">{eur(nossos.custo)} €</b> pagos pela empresa.</p>}
                  <ol className="relative space-y-3 border-l-2 border-border pl-5">
                    {(d.obra.alteracoes ?? []).slice(0, 8).map((x, k) => (
                      <li key={k} className="relative">
                        <span aria-hidden="true" className={cn("absolute -left-[27px] top-1.5 h-3 w-3 rounded-full ring-4 ring-background", x.fimAntes === x.fimDepois ? "bg-muted-foreground/50" : "bg-amber-500")} />
                        <p className="text-[15px]">{x.t} <span className="text-muted-foreground">· {x.motivo}</span></p>
                        <p className="text-sm text-muted-foreground">{x.q} · {x.quem} · {x.fimAntes === x.fimDepois ? "o fim mantém-se" : `fim: ${x.fimAntes} → ${x.fimDepois}`}{x.cliente ? " · cliente avisado" : ""}
                          {x.paga === "empresa" && <span className="font-medium text-amber-800 dark:text-amber-300"> · paga a empresa{x.custo ? `: ${eur(x.custo)} €` : ""}</span>}
                          {x.paga === "cliente" && <span className="font-medium text-success"> · paga o cliente{x.adenda ? ` (${x.adenda})` : ""}</span>}</p>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
              {/* 25/11: o plano gerado e o validado (os registos de cada validação, para aprender) */}
              {/* 26/11 (etapa 5): o que a Olyvia aprendeu com as obras da empresa */}
              <AprendizagemOlyvia S={ctx.S} d={d} />
              <AntesDepoisPlano d={d} S={ctx.S} />
                  </>}
                  {aba === "execucao" && <Execucao ctx={ctx} d={d} dias={dias} abrir={(ti) => setPainel({ k: "tarefa", ti })} />}
                  {aba === "diario" && <DiarioObra d={d} ir={ir} dias={dias} />}
                  {aba === "observacoes" && <ObservacoesObra ctx={ctx} d={d} />}
                  {aba === "materiais" && <MateriaisDaObra ctx={ctx} d={d} dias={dias} abrir={(ti) => setPainel({ k: "tarefa", ti })} irAba={(x) => setAba(x)} realce={realceMat} />}
                  {aba === "equipa" && <DispersaoDaEquipa ctx={ctx} d={d} />}
                  {aba === "equipa" && <AgendaEquipa ctx={ctx} d={d} dias={dias} ir={ir} />}
                  {aba === "equipa" && <EquipaDaObra ctx={ctx} d={d} dias={dias} abrirOutra={setOutra} abrir={(ti) => setPainel({ k: "tarefa", ti })} novaPara={(tec) => setPainel({ k: "nova", inicial: { tec, dia: vivo ? p.dia : undefined } })} />}
                  {aba === "cliente" && (
                    <div className="grid gap-5 xl:grid-cols-[1fr_420px]">
                      <div className="min-w-0 space-y-5">{vivo && planeia && <PontoDaSemana ctx={ctx} d={d} dias={dias} />}<ClienteDaObra ctx={ctx} d={d} /></div>
                      {/* 23/11 (Rúben: «mega next-level»): o que o cliente vê no portal, sem sair do Estúdio */}
                      <section aria-label="O que o cliente vê no portal" className="space-y-2 xl:sticky xl:top-4 xl:self-start">
                        <p className="flex items-center gap-1.5 text-sm font-semibold"><Smartphone className="h-4 w-4 text-primary" aria-hidden="true" />O que o cliente vê no portal</p>
                        <p className="text-xs text-muted-foreground">O portal dele, como ele o vê, só de leitura. Os custos, as margens e as notas da equipa nunca saem do CRM.</p>
                        {/* 9/12 (Rúben: «aqui tem de ser exatamente o que o cliente vê»): o próprio portal (PortalCliente, como no «Ver como o
                            cliente»), e não só o progresso e o histórico; o transform prende a barra de baixo do portal dentro da moldura */}
                        <div className="relative h-[75vh] min-h-[28rem] overflow-hidden rounded-[2rem] border-8 border-foreground/80 bg-slate-100 shadow-xl [transform:translateZ(0)]">
                          <PortalCliente ctx={ctx} d={d} previa embutido fechar={() => {}} />
                        </div>
                      </section>
                    </div>
                  )}
                  {aba === "contrato" && <ContratoDaObra ctx={ctx} d={d} />}
                  {aba === "documentos" && <DocumentosDaObra ctx={ctx} d={d} />}
                  {aba === "3d" && <ProjetoEm3D ctx={ctx} d={d} dias={dias} abrirTarefa={(ti) => setPainel({ k: "tarefa", ti })} />}
                  {aba === "fecho" && <><FechoDaObra ctx={ctx} d={d} irPara={setAba} /><FechoVivo d={d} ir={ir} /></>}
              </motion.div>
            </div>
          </main>

          {/* ---------------------------------------------------------------- o painel da direita */}
          <AnimatePresence>
            {/* 23/11 (permissões): sem negocios.obra.planear só abre a tarefa (para ler); o imprevisto, a tarefa nova e o «Porquê?» não */}
            {painel && (painel.k === "tarefa" ? !!p.tasks[painel.ti] : planeia || (sup && painel.k === "imprevisto")) && (
              <motion.aside key={painel.k} ref={painel.k === "tarefa" ? lembrarScroll : undefined} onScroll={painel.k === "tarefa" ? (e) => { scrollDaTarefa.current = e.currentTarget.scrollTop; } : undefined}
                aria-label={painel.k === "tarefa" ? "A tarefa" : painel.k === "imprevisto" ? "Registar imprevisto" : painel.k === "porque" ? "Quem paga a mudança" : "Nova tarefa"}
                className="fixed inset-0 z-50 w-full overflow-y-auto overscroll-contain border-l border-border bg-card pb-[max(6rem,env(safe-area-inset-bottom))] shadow-2xl sm:absolute sm:inset-y-0 sm:left-auto sm:right-0 sm:z-30 sm:max-w-lg sm:pb-0 lg:relative lg:z-auto lg:shadow-none"
                initial={reduzir ? false : { x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }} transition={{ duration: 0.2 }}>
                {/* 4/12 (Rúben, em obra: «scroll down no detalhe da tarefa é difícil»): no telemóvel o painel ocupa o ecrã todo (antes ficava
                    entre o cabeçalho e a barra de baixo, que tapava o fim) e o caminho de volta fica sempre à vista */}
                <div className="sticky top-0 z-20 flex items-center border-b border-border bg-card/95 px-2 py-1.5 backdrop-blur sm:hidden">
                  <Button type="button" variant="ghost" className="min-h-11" onClick={() => setPainel(null)}><ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />Voltar à obra</Button>
                </div>
                {painel.k === "tarefa" && (() => {
                  const t = p.tasks[painel.ti], m = t.tec ? motivoOcupado(t.tec, t, p, ocup, p.tasks.filter((_, i) => i !== painel.ti)) : null;
                  const onde = m === "noutra obra" && t.tec ? obraQueOcupa(S, t.tec, t, p, d.id) : null;
                  return (
                    <PainelTarefa key={`${painel.ti}:${reposicoes.current}`} ctx={ctxObra} d={d} ti={painel.ti} editavel={podeMexer(painel.ti)} podeAgir={planeia && !acabou} dias={dias} motivo={m} onde={onde}
                      durViva={vivo && planeia && !podeMexer(painel.ti) && podeAjustar(p, painel.ti).dur ? { min: duracaoMinima(p, painel.ti) } : undefined}
                      abrirOutra={setOutra} fechar={() => setPainel(null)} ocup={ocup} mudar={mudar} foraDaObra={foraDaObra} minDia={vivo ? p.dia : 0} notaLivre={(planeia || sup) && !acabou}
                      extra={<ExecucaoTarefa ctx={ctx} d={d} ti={painel.ti} imprevisto={() => setPainel({ k: "imprevisto", ti: painel.ti })}
                        simular={(n) => setPrevia(n ? { titulo: `${t.nome}: mais ${n} ${n === 1 ? "dia" : "dias"}`, k: "atraso", ti: painel.ti, dias: n } : null)}
                        simulado={previa?.k === "atraso" && previa.ti === painel.ti ? previa.dias : 0} />}
                      ligacoes={<LigacoesDaTarefa p={p} ti={painel.ti} dias={dias} mexe={planeia && !acabou} abrir={(j) => setPainel({ k: "tarefa", ti: j })} pedir={pedirLigacao} />} />
                  );
                })()}
                {painel.k === "nova" && <div className="p-4"><NovaTarefa key={JSON.stringify(painel.inicial ?? {})} ctx={ctxObra} d={d} inicial={painel.inicial} fechar={() => setPainel((x) => (x?.k === "porque" ? x : null))}
                  porque={p.estado === "em curso" ? (n) => <PorqueAjuste ctx={ctx} d={d} aj={{ k: "nova", n }} embutido fechar={() => setPainel(null)} feito={() => setPainel(null)} imprevisto={abrirImprevisto} /> : undefined} /></div>}
                {painel.k === "imprevisto" && <NovoImprevisto key={JSON.stringify(painel.inicial ?? {})} ctx={ctx} d={d} ti={painel.ti} inicial={painel.inicial} ocup={ocup} fechar={() => setPainel(null)} mostrar={setFantasma} />}
                {painel.k === "porque" && (() => {
                  const voltar = () => setPainel(painel.volta != null && p.tasks[painel.volta] ? { k: "tarefa", ti: painel.volta } : null);
                  return <PorqueAjuste key={JSON.stringify(painel.aj)} ctx={ctx} d={d} aj={painel.aj} fechar={voltar} feito={voltar} imprevisto={abrirImprevisto} />;
                })()}
              </motion.aside>
            )}
          </AnimatePresence>

          {/* ---------------------------------------------------------------- 23/11: o que se anulou ou refez (ou porque não), em baixo */}
          <div aria-live="polite" className="pointer-events-none absolute inset-x-0 bottom-24 z-40 flex justify-center px-4 sm:bottom-4">
            <AnimatePresence>
              {notaPasso && (
                <motion.div key={notaPasso.n} role="status" initial={reduzir ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}
                  className={cn("pointer-events-auto flex max-w-xl items-center gap-3 rounded-2xl py-2 pl-4 pr-2 text-sm shadow-2xl", notaPasso.mau ? "bg-amber-100 text-amber-950 dark:bg-amber-900 dark:text-amber-50" : "bg-foreground text-background")}>
                  <span className="min-w-0 flex-1">{notaPasso.t}</span>
                  {!notaPasso.mau && passos.current.pos < passos.current.L.length && (
                    <button type="button" className="inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 font-semibold hover:bg-background/15" onClick={refazer}><Redo2 className="h-4 w-4" aria-hidden="true" />Refazer</button>
                  )}
                  <button type="button" aria-label="Fechar" className="grid h-9 w-9 place-items-center rounded-xl hover:bg-background/15" onClick={() => setNotaPasso(null)}><X className="h-4 w-4" /></button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </motion.div>
      {outra && (outra.obra.plano?.estado === "em curso" || outra.obra.plano?.estado === "concluída"
        ? <EstudioObra ctx={ctx} d={outra} fechar={() => setOutra(null)} endereco={false} />
        : <EstudioPlano ctx={ctx} d={outra} fechar={() => setOutra(null)} />)}
    </NaFrente>
  );
}

/* ================================================================== peças pequenas */
function Saude({ p, der, alem = 0 }: { p: Plano; der: number; alem?: number }) {
  const atras = p.tasks.filter((t) => estadoVivo(t, p) === "atrasada").length;
  // 10/12: pausadas (ou paradas por um imprevisto) e os dias que já passaram do fim do plano (previsaoObra.diasAlemDoFim)
  const paradas = p.tasks.filter((t) => { const v = estadoVivo(t, p); return v === "pausada" || v === "parada"; }).length;
  const [t, tom] = p.estado === "concluída" ? ["Concluída", "ok"] : p.estado === "aprovado" ? ["Plano aprovado · por arrancar", "neutro"] : p.estado === "por aprovar" ? ["Plano por aprovar", "aviso"]
    : alem > 0 ? [`${paradas ? "Pausada · " : ""}${dd(alem)} depois do fim previsto`, "mau"]
    : atras ? [`${atras} ${atras === 1 ? "tarefa atrasada" : "tarefas atrasadas"}`, "mau"]
    : paradas ? [`${paradas} ${paradas === 1 ? "tarefa pausada" : "tarefas pausadas"}`, "aviso"]
    : der > 0 ? [`+${dd(der)} face ao orçamento`, "aviso"] : der < 0 ? [`${dd(-der)} adiantada`, "ok"] : ["Em curso · no prazo", "ok"];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium",
      tom === "ok" ? "bg-success/10 text-success" : tom === "mau" ? "bg-destructive/10 text-destructive" : tom === "aviso" ? "bg-amber-100 text-amber-900 dark:bg-amber-900/30 dark:text-amber-200" : "bg-muted text-foreground")}>
      {tom === "ok" ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : tom === "neutro" ? <HardHat className="h-3.5 w-3.5" aria-hidden="true" /> : <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}{t}
    </span>
  );
}

function Numero({ rotulo, icone, children, sub, tom }: { rotulo: string; icone: React.ReactNode; children: React.ReactNode; sub?: string; tom?: "bom" | "mau" }) {
  return (
    <div className="rounded-xl cartao px-4 py-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><span aria-hidden="true" className="text-primary">{icone}</span>{rotulo}</p>
      <div className="mt-1 overflow-hidden whitespace-nowrap text-xl font-semibold tabular-nums">{children}</div>
      {sub && <p className={cn("truncate text-xs", tom === "mau" ? "font-medium text-destructive" : tom === "bom" ? "font-medium text-success" : "text-muted-foreground")}>{sub}</p>}
    </div>
  );
}

const NIVEL = {
  critico: { cx: "border-destructive/40 bg-destructive/[0.05]", ic: "text-destructive", I: AlertTriangle },
  atencao: { cx: "border-amber-300/60 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30", ic: "text-amber-700 dark:text-amber-300", I: Clock },
  oportunidade: { cx: "border-success/40 bg-success/[0.06]", ic: "text-success", I: Sparkles },
} as const;
/** 23/11 (permissões): `soLer` (sem negocios.obra.planear): o alerta sem os botões das ações. */
function CartaoAlerta({ a, agir, reduzir, soLer }: { a: Alerta; agir: (x: AcaoAlerta) => void; reduzir: boolean; soLer?: boolean }) {
  const N = NIVEL[a.nivel];
  return (
    <motion.div initial={reduzir ? false : { opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 8 }}
      role="group" aria-label={a.t} className={cn("rounded-xl cartao px-4 py-3", N.cx)}>
      <div className="flex gap-3">
        <N.I className={cn("mt-0.5 h-5 w-5 shrink-0", N.ic)} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-medium">{a.t}</p>
          {a.sub && <p className="text-sm text-muted-foreground">{a.sub}</p>}
          {!soLer && <div className="mt-2 flex flex-wrap gap-2">
            {a.acoes.map((x, k) => (
              <button key={k} type="button" onClick={() => agir(x.a)}
                className={cn("min-h-9 rounded-full px-3 text-sm font-medium", k === 0 ? "bg-foreground text-background hover:bg-foreground/90" : "border border-transparent bg-botao-suave hover:bg-botao-suave-hover")}>
                {x.a.k === "passar" && <Lightbulb className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />}{x.a.k === "outra" && <ArrowUpRight className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />}{x.rot}
              </button>
            ))}
          </div>}
        </div>
      </div>
    </motion.div>
  );
}

/* ================================================================== o plano vivo (Gantt e por técnico) */
// 11/11 (Rúben: «gerir tudo por completo, mais ainda do que na aprovação»): as tarefas que ainda não começaram arrastam-se (o dia) e a ponta
// muda os dias, como no Estúdio do plano; na vista por técnico, por baixo das tarefas, onde a pessoa está fora desta obra (outra obra, que
// abre o Estúdio dela, ou férias) e, num dia vazio, «+» cria uma tarefa para essa pessoa nesse dia.
/** 25/11: os botões de exportar o plano (PDF horizontal e Excel). A biblioteca só se carrega ao clicar. */
function Exportar({ exportar }: { exportar: { pdf: () => Promise<unknown>; excel: () => Promise<unknown> } }) {
  const [aFazer, setAFazer] = useState<"pdf" | "excel" | null>(null);
  const [erro, setErro] = useState("");
  const ir = async (k: "pdf" | "excel") => {
    setAFazer(k); setErro("");
    try { await exportar[k](); } catch (e) { console.warn("exportar o plano", e); setErro(k === "pdf" ? "O PDF não se gerou. Tente de novo." : "O Excel não se gerou. Tente de novo."); }
    finally { setAFazer(null); }
  };
  return (
    <div role="group" aria-label="Exportar o plano" className="inline-flex items-center gap-1">
      {([["pdf", "PDF"], ["excel", "Excel"]] as const).map(([k, l]) => (
        <button key={k} type="button" onClick={() => ir(k)} disabled={!!aFazer} aria-label={k === "pdf" ? "Exportar o plano para PDF (horizontal)" : "Exportar o plano para Excel (fase, tarefa, microtarefa e tempo)"}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-transparent px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-60 bg-botao-suave hover:bg-botao-suave-hover">
          <FileDown className="h-4 w-4" aria-hidden="true" />{aFazer === k ? "A gerar…" : l}
        </button>
      ))}
      {erro && <span role="alert" className="text-sm text-destructive">{erro}</span>}
    </div>
  );
}

type Arrasto = { ti: number; tipo: "mover" | "durar"; dx: number; dy: number };
function GanttVivo({ titulo, p, R, dias, sel, abrir, imprevistos, reduzir, vista, setVista, podeMexer, mover: moverTarefa, nova, obras, deFerias, abrirOutra, critico, passar, ligar, novaTarefa, ordenar, exportar, extraBarra, espera, detalhe, juntar, preparar }: {
  /** 2/12: junta os serviços do mesmo ofício com divisões numa tarefa (juntarServicos.ts) */ juntar?: () => void;
  /** 2/12: a preparação antes da demolição `ti` (preparacaoDemolicao.ts) */ preparar?: (ti: number) => void;
  /** 2/12 (Rúben: «abres o drop down e tens as divisões, cada uma com a sua duração e ajustável no Gantt»; «e as microtarefas»): abrir uma
   *  tarefa no Gantt mostra as linhas das divisões e das microtarefas (SubLinhasGantt.tsx) */
  detalhe?: { medidas: readonly MedidasDaArea[]; pode: boolean; areas: (ti: number, L: AreaTarefa[]) => void; diaMicro: (ti: number, id: number, dia: number | null) => void;
    /** 2/12 (Rúben: «drag and drop»): mudar a ordem das divisões e das microtarefas */ ordemAreas: (ti: number, L: AreaTarefa[]) => void; moverMicro: (ti: number, id: number, para: number) => void;
    /** 3/12: as outras microtarefas, cada uma numa tarefa própria (numa divisão) */ separarMicros: (ti: number, ids: number[], area: string | null) => void;
    /** 2/12: tirar, juntar e quem faz, direto na lista do Gantt */ tirarMicro: (ti: number, id: number) => void; juntarMicro: (ti: number, n: string, area?: string) => void;
    quemMicro: (ti: number, id: number, tecs: string[]) => void; quemArea: (ti: number, area: string, tecs: string[]) => void;
    mudarMicro: (ti: number, m: MudancaMicro) => void };
  /** 30/11: um controlo a mais na barra (os dias de trabalho da obra) */ extraBarra?: ReactNode;
  titulo: string; p: Plano; R: Replano | null; dias: Date[]; sel: number | null; abrir: (ti: number) => void; imprevistos: { id: string; dia: number; texto: string }[]; reduzir: boolean;
  vista: "gantt" | "tecnicos"; setVista: (v: "gantt" | "tecnicos") => void; podeMexer: (ti: number) => boolean;
  mover: (ti: number, m: { dia?: number; dur?: number }) => void; nova?: (dia: number, tec: string | null) => void;
  obras: Map<string, Map<string, Negocio>>; deFerias: (tec: string, iso: string) => boolean; abrirOutra: (o: Negocio) => void;
  /** 12/11: as tarefas sem folga (realçadas) e passar uma tarefa a outra pessoa (arrastar para a linha dela, na vista por técnico) */
  critico: Set<number>; passar?: (ti: number, tec: string) => void;
  /** 30/11 (Rúben: «quando há dias de espera, identificar no Gantt e permitir clicar para retirar ou aumentar»): muda a espera da tarefa */
  espera?: (ti: number, dias: number) => void;
  /** 23/11 (Rúben: «criar dependências com click and drag»): ligar arrastando da ponta de uma barra para outra («para» só começa quando «de» acaba) */
  ligar?: (para: number, de: number) => void;
  /** 25/11 (Rúben: «permitas criar novas tasks»; «falta o "+" nas tasks primeira coluna»): abre a «Nova tarefa» (serviço do Catálogo ou
   *  tarefa interna), na fase pedida pelo «+» dessa fase */ novaTarefa?: (fase?: number) => void;
  /** 25/11 (Rúben: «drag and drop da lista da primeira coluna»): põe a tarefa noutro lugar da lista da fase (as datas não mudam) */
  ordenar?: (ti: number, para: number) => void;
  /** 25/11 (Rúben: «exportar o plano todo e o estado para PDF horizontal»; «e exportar para Excel: fase, tarefa, micro e tempo») */
  exportar?: { pdf: () => Promise<unknown>; excel: () => Promise<unknown> };
}) {
  const vivo = p.estado === "em curso";
  // 2/12: as tarefas abertas no Gantt (as divisões por baixo) e as que mostram também as microtarefas
  const [abertas, setAbertas] = useState<ReadonlySet<number>>(new Set());
  const [comMicro, setComMicro] = useState<ReadonlySet<number>>(new Set());
  const trocarEm = (S: ReadonlySet<number>, ti: number) => { const n = new Set(S); if (n.has(ti)) n.delete(ti); else n.add(ti); return n; };

  // 25/11 (agentes): de onde as tarefas saíram na última mudança de um agente (o rasto fica uns segundos)
  const rastoAgente = useRastoAgente();
  // 25/11: arrastar uma linha da lista (pelo pegador, com o rato ou o dedo) ou mexê-la com as setas do teclado
  const [ord, setOrd] = useState<{ ti: number; fase: number; y0: number; dy: number } | null>(null);
  const ordRef = useRef<typeof ord>(null);
  const [anuncio, setAnuncio] = useState("");
  const focarPegador = useRef<number | null>(null);
  useEffect(() => {
    const ti = focarPegador.current;
    if (ti == null) return;
    focarPegador.current = null;
    cont.current?.querySelector<HTMLElement>(`[data-pegador="${ti}"]`)?.focus();
  });
  // 23/11 (Rúben: «não se percebe que serviço é»): na vista por técnico os dias são mais largos e as barras mais altas, com o nome curto
  // 23/11 (revisão: «zoom Dia/Semana»): na vista Gantt, os dias largos (Dia) ou estreitos (Semana, para ver a obra toda)
  const [zoom, setZoom] = useState<"dia" | "semana">("dia");
  // 27/11 (menos ruído): a legenda e as instruções de arrastar ficam atrás de «Como ler» (no telemóvel, a legenda também)
  const [ajuda, setAjuda] = useState(false);
  const COL = vista === "tecnicos" ? COL_TEC : zoom === "semana" ? 16 : COL_GANTT, ALTO = vista === "tecnicos" ? 36 : 28, FAIXA = ALTO + 10;
  // os saltos do calendário entre dois dias de trabalho: o fim de semana e os feriados (o plano já os salta)
  const saltos = dias.map((x, k) => {
    if (k === 0) return null;
    const a = dias[k - 1], n = Math.round((x.getTime() - a.getTime()) / 864e5);
    if (n <= 1) return null;
    const meio = Array.from({ length: n - 1 }, (_, j) => new Date(a.getFullYear(), a.getMonth(), a.getDate() + j + 1));
    const feriados = meio.filter((y) => y.getDay() !== 0 && y.getDay() !== 6);
    return { k, feriado: feriados.length > 0, texto: feriados.length ? `Feriado: ${feriados.map((y) => `${y.getDate()} ${MES[y.getMonth()]}`).join(", ")}` : "Fim de semana" };
  });
  const [arrasto, setArrasto] = useState<Arrasto | null>(null);
  const toque = useRef<{ x: number; y: number; ti: number; tipo: "mover" | "durar"; el?: HTMLElement } | null>(null);
  const [sob, setSob] = useState<{ k: number; tec: string | null } | null>(null);
  const largouEm = useRef(0); // o clique logo a seguir a um arrasto não abre a tarefa
  // 23/11: as ligações (setas) e ligar arrastando. As setas saem das posições das linhas (data-linha) e das datas das barras.
  const cont = useRef<HTMLDivElement>(null);
  const rolarRef = useRef<HTMLDivElement>(null);
  // 26/11 (Rúben: «a parte de cima deve acompanhar o scroll até a tabela caber toda no ecrã, para não termos de fazer scroll para ver
  // os dias»): o «sticky» não funciona dentro do rolar horizontal (é ele o contentor); a linha dos dias desce com o rolar da página até
  // ao fim do gráfico (translateY), sem mudar a estrutura (as ligações e os arrastos medem-se como antes)
  const cabDias = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const caixa = rolarRef.current, cab = cabDias.current;
    if (!caixa || !cab) return;
    let pai: HTMLElement | null = caixa.parentElement;
    while (pai && !/(auto|scroll)/.test(getComputedStyle(pai).overflowY)) pai = pai.parentElement;
    const alvo: HTMLElement | Window = pai ?? window;
    let raf = 0;
    const acertar = () => {
      raf = 0;
      const r = caixa.getBoundingClientRect(), topo = pai ? pai.getBoundingClientRect().top : 0;
      const max = Math.max(0, r.height - cab.offsetHeight - 48); // pára antes da última linha
      const y = Math.min(max, Math.max(0, topo - r.top));
      cab.style.transform = y ? `translateY(${y}px)` : "";
      cab.classList.toggle("shadow-sm", y > 0);
    };
    const pedir = () => { if (!raf) raf = requestAnimationFrame(acertar); };
    acertar();
    alvo.addEventListener("scroll", pedir, { passive: true });
    window.addEventListener("resize", pedir);
    return () => { alvo.removeEventListener("scroll", pedir); window.removeEventListener("resize", pedir); if (raf) cancelAnimationFrame(raf); };
  }, []);
  // 4/12 (Rúben, em obra, no telemóvel): o Gantt da obra em curso abre no dia de hoje (antes abria no início, semanas atrás), e «Hoje» volta lá
  const irHoje = (suave: boolean) => {
    const el = rolarRef.current;
    if (!el) return;
    const x = Math.max(0, (p.dia - 1) * COL);
    if (suave && typeof el.scrollTo === "function") el.scrollTo({ left: x, behavior: reduzir ? "auto" : "smooth" }); else el.scrollLeft = x;
  };
  useEffect(() => { if (vivo) irHoje(false); }, [vista, zoom]); // eslint-disable-line react-hooks/exhaustive-deps
  const [geo, setGeo] = useState<Record<number, { left: number; top: number }>>({});
  const [hov, setHov] = useState<number | null>(null);
  const [aLigar, setALigarEstado] = useState<{ de: number; x: number; y: number; alvo: number | null } | null>(null);
  // o arrasto lê-se de uma referência (um gesto rápido larga antes de o estado mudar)
  const ligarRef = useRef<{ de: number; x: number; y: number; alvo: number | null } | null>(null);
  const setALigar = (v: { de: number; x: number; y: number; alvo: number | null } | null) => { ligarRef.current = v; setALigarEstado(v); };
  const [erroLigar, setErroLigar] = useState("");
  const medir = () => {
    const c = cont.current;
    if (!c) return;
    const m: Record<number, { left: number; top: number }> = {};
    c.querySelectorAll<HTMLElement>("[data-linha]").forEach((el) => { m[Number(el.dataset.linha)] = { left: el.offsetLeft, top: el.offsetTop }; });
    setGeo((g) => (JSON.stringify(g) === JSON.stringify(m) ? g : m));
  };
  useLayoutEffect(medir);
  useEffect(() => { window.addEventListener("resize", medir); return () => window.removeEventListener("resize", medir); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 2/12 (Rúben: «com os dropdowns abertos as dependências ficam soltas»): abrir as microtarefas de uma divisão (estado das sublinhas) não
  // volta a desenhar o Gantt; a altura do conteúdo muda, e as setas medem-se outra vez
  useEffect(() => {
    const c = cont.current;
    if (!c || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => medir());
    ro.observe(c);
    return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!erroLigar) return; const id = window.setTimeout(() => setErroLigar(""), 5000); return () => window.clearTimeout(id); }, [erroLigar]);
  // 25/11: dentro de cada fase, pela ordem da lista (a que o gestor deu ao arrastar; sem ela, pela data): ordemPlano.ts
  const fases = FASES_OBRA.map((f) => ({ ...f, tis: tarefasDaFase(p, f.n) })).filter((f) => f.tis.length);
  const ALTO_LINHA = LINHA + 1; // a linha e a borda
  const podeOrdenar = !!ordenar && !R && vista === "gantt";
  const lugarAlvo = (o: { ti: number; fase: number; dy: number }) => {
    const L = fases.find((f) => f.n === o.fase)?.tis ?? [], de = L.indexOf(o.ti);
    return { de, para: Math.max(0, Math.min(L.length - 1, de + Math.round(o.dy / ALTO_LINHA))), n: L.length };
  };
  const pegarOrdem = (e: React.PointerEvent, ti: number) => {
    e.stopPropagation(); e.preventDefault();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* sem captura */ }
    const o = { ti, fase: p.tasks[ti].fase ?? 1, y0: e.clientY, dy: 0 };
    ordRef.current = o; setOrd(o);
  };
  const arrastarOrdem = (e: React.PointerEvent) => {
    const o = ordRef.current;
    if (!o) return;
    e.stopPropagation();
    const n = { ...o, dy: e.clientY - o.y0 };
    ordRef.current = n; setOrd(n);
  };
  const largarOrdem = (e: React.PointerEvent) => {
    const o = ordRef.current;
    ordRef.current = null; setOrd(null);
    if (!o) return;
    e.stopPropagation();
    const { de, para, n } = lugarAlvo({ ...o, dy: e.clientY - o.y0 });
    if (para !== de) { ordenar?.(o.ti, para); setAnuncio(`${nomeCurtoTarefa(p.tasks[o.ti].nome)}: lugar ${para + 1} de ${n} na fase ${o.fase}.`); }
  };
  const teclaOrdem = (e: React.KeyboardEvent, ti: number, de: number, n: number, fase: number) => {
    const para = e.key === "ArrowUp" ? de - 1 : e.key === "ArrowDown" ? de + 1 : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (para == null) return;
    e.preventDefault();
    if (para < 0 || para >= n || para === de) return;
    focarPegador.current = ti;
    ordenar?.(ti, para);
    setAnuncio(`${nomeCurtoTarefa(p.tasks[ti].nome)}: lugar ${para + 1} de ${n} na fase ${fase}.`);
  };
  // enquanto se arrasta, as outras linhas abrem espaço onde a tarefa vai ficar
  const desvioLinha = (fase: number, k: number, ti: number): number => {
    if (!ord || ord.fase !== fase) return 0;
    if (ord.ti === ti) return ord.dy;
    const { de, para } = lugarAlvo(ord);
    if (de < para && k > de && k <= para) return -ALTO_LINHA;
    if (de > para && k >= para && k < de) return ALTO_LINHA;
    return 0;
  };
  const mudou = (ti: number) => !!R && (R.plano.tasks[ti].dia !== p.tasks[ti].dia || R.plano.tasks[ti].dur !== p.tasks[ti].dur);
  const legenda: [string, string][] = [["Validada", "hsl(var(--success))"], ["Por validar", "#d97706"], ["Em curso", "#7c5ce0"], ["Atrasada", "hsl(var(--destructive))"], ["Parada", "#64748b"]];
  // 4/12 (Rúben, em obra: «navegar no Gantt é muito difícil» no telemóvel): com o dedo, arrastar rola o Gantt; mudar o dia faz-se na
  // tarefa (um toque abre-a). A pressão longa continua a ligar tarefas. Com o rato, arrastar a barra muda o dia, como antes.
  const pegar = (e: React.PointerEvent, ti: number, tipo: "mover" | "durar") => {
    if (R || !podeMexer(ti) || e.pointerType === "touch") return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    toque.current = { x: e.clientX, y: e.clientY, ti, tipo, el: e.currentTarget as HTMLElement };
    setArrasto({ ti, tipo, dx: 0, dy: 0 });
  };
  const arrastar = (e: React.PointerEvent) => { if (toque.current) setArrasto({ ti: toque.current.ti, tipo: toque.current.tipo, dx: e.clientX - toque.current.x, dy: vista === "tecnicos" ? e.clientY - toque.current.y : 0 }); };
  const largar = (e: React.PointerEvent) => {
    const t = toque.current;
    toque.current = null;
    if (!t) { setArrasto(null); return; }
    // pelo próprio evento (um arrasto rápido larga antes de o estado do arrasto mudar)
    const passos = Math.round((e.clientX - t.x) / COL);
    setArrasto(null);
    // 12/11: na vista por técnico, largar noutra linha passa a tarefa a essa pessoa
    // 29/11 (Rúben: «permite fazer drag and drop para outras pessoas»): debaixo do rato está a própria barra arrastada (ainda dentro da
    // linha de quem a tinha); a linha de destino é a primeira por baixo que não é essa barra
    const linhaDebaixo = () => {
      const els = typeof document.elementsFromPoint === "function" ? document.elementsFromPoint(e.clientX, e.clientY) : [document.elementFromPoint(e.clientX, e.clientY)].filter((x): x is Element => !!x);
      const barra = t.el?.closest?.("button") ?? t.el;
      for (const el of els) {
        if (barra && (barra === el || barra.contains(el))) continue;
        const row = (el as HTMLElement).closest?.("[data-tec]");
        if (row) return row.getAttribute("data-tec");
      }
      return null;
    };
    const linha = vista === "tecnicos" && passar && Math.abs(e.clientY - t.y) > 18 ? linhaDebaixo() : null;
    const x = p.tasks[t.ti];
    if (linha && linha !== x.tec) { largouEm.current = Date.now(); passar!(t.ti, linha); if (passos && t.tipo === "mover") moverTarefa(t.ti, { dia: Math.max(vivo ? p.dia : 0, x.dia + passos) }); return; }
    if (!passos) return; // sem andar, é um clique: abre a tarefa (onClick)
    largouEm.current = Date.now();
    if (t.tipo === "mover") moverTarefa(t.ti, { dia: Math.max(vivo ? p.dia : 0, x.dia + passos) });
    else moverTarefa(t.ti, { dur: Math.max(1, x.dur + passos) });
  };
  // 25/11 (Rúben: «é difícil de perceber onde corta para o técnico de baixo»): na vista por técnico, as riscas dos fins de semana e dos
  // feriados são linhas finas e a de hoje fica por baixo das barras, para não cortarem as barras nem os blocos de cada técnico
  const finas = vista === "tecnicos";
  const fundo = () => (
    <>
      {saltos.map((x) => x && <div key={"s" + x.k} aria-hidden="true" title={x.texto} className={cn("absolute inset-y-0 -translate-x-1/2",
        finas ? (x.feriado ? "w-0.5 bg-amber-500/50" : "w-px bg-foreground/15")
          : cn("w-1.5", x.feriado ? "bg-[repeating-linear-gradient(135deg,rgb(245_158_11/0.45)_0_3px,transparent_3px_6px)]" : "bg-[repeating-linear-gradient(135deg,hsl(var(--foreground)/0.14)_0_3px,transparent_3px_6px)]"))} style={{ left: x.k * COL }} />)}
      {vivo && <div aria-hidden="true" className="absolute inset-y-0 bg-primary/[0.07]" style={{ left: p.dia * COL, width: COL }} />}
      {/* 23/11: a linha de hoje atravessa o gráfico */}
      {vivo && <div aria-hidden="true" className={cn("absolute inset-y-0 w-0.5 -translate-x-1/2 bg-primary/70", !finas && "z-[1]")} style={{ left: p.dia * COL + COL / 2 }} />}
    </>
  );
  // a espera muda-se nas tarefas por acabar (numa começada, a tarefa não acaba antes de hoje)
  const podeMexerEspera = (ti: number) => { const v = estadoVivo(p.tasks[ti], p); return v !== "validada" && v !== "feita" && p.estado !== "concluída"; };
  const barra = (ti: number, top: number) => {
    const t = p.tasks[ti], v = estadoVivo(t, p);
    // 25/11 (revisão, 1048: a demolição validada no dia 1 ainda ocupava até 30 nov): a acabada fica até ao dia em que acabou de facto
    const n0 = R ? R.plano.tasks[ti] : t, acabou = !R && (v === "validada" || v === "feita");
    const n = acabou ? { ...n0, dur: Math.max(1, Math.min(n0.dur, fimFeito(t) - n0.dia)) } : n0;
    const atraso = diasDeAtraso(t, p), a = arrasto?.ti === ti ? arrasto : null;
    // 23/11 (revisão: «P…», «T…»): na vista Gantt, o nome vai à direita da barra quando não cabe nela
    const comIcone = critico.has(ti) || ["validada", "feita", "parada", "pausada", "atrasada", "corrigir"].includes(v);
    const cabe = vista !== "gantt" || nomeNoPlano(p, t).length * 6.9 + 18 + (comIcone ? 18 : 0) <= n.dur * COL - 4;
    // o nome à direita fica depois do atraso desenhado (+N), quando há
    // 7/12 (radar do ritmo): a cauda tracejada até onde a tarefa vai ao ritmo dos registos
    const rt = !R && !a && v === "em curso" ? ritmoDaTarefa(t, p) : null, aMaisR = rt && rt.aMais >= 1 ? rt.aMais : 0;
    const fimVisto = n.dia + n.dur + (!R && atraso > 0 ? atraso : 0) + aMaisR;
    return (
      <Fragment key={ti}>
        {((R && mudou(ti)) || a) && <div aria-hidden="true" className="absolute rounded-lg border-2 border-dashed border-foreground/35" style={{ left: t.dia * COL + 2, width: Math.max(COL - 4, t.dur * COL - 4), top, height: ALTO }} />}
        {!R && atraso > 0 && (
          <div aria-hidden="true" className="absolute flex items-center justify-end rounded-r-lg bg-[repeating-linear-gradient(135deg,hsl(var(--destructive)/0.35)_0_5px,hsl(var(--destructive)/0.15)_5px_10px)] pr-1 text-[11px] font-bold text-destructive"
            style={{ left: (t.dia + t.dur) * COL - 2, width: atraso * COL, top, height: ALTO }}>+{atraso}</div>
        )}
        {aMaisR > 0 && (
          <div role="img" aria-label={`${nomeNoPlano(p, t)}: ao ritmo dos registos acaba ${dd(aMaisR)} depois do previsto`} title={`Ao ritmo dos registos (${nfmt(Math.round(rt!.ritmo * 10) / 10)} h por dia) acaba ${dd(aMaisR)} depois do previsto`}
            className="absolute flex items-center justify-end rounded-r-lg border-2 border-l-0 border-dashed border-amber-500/80 bg-amber-400/10 pr-1 text-[11px] font-bold text-amber-700 dark:text-amber-300"
            style={{ left: (n.dia + n.dur) * COL - 4, width: aMaisR * COL, top, height: ALTO }}>~+{aMaisR}</div>
        )}
        {!R && rastoAgente?.has(ti) && rastoAgente.get(ti) !== n.dia && (
          <motion.div aria-hidden="true" initial={{ opacity: 0.9 }} animate={{ opacity: 0 }} transition={{ duration: 6 }}
            className="pointer-events-none absolute z-[1] rounded-lg border-2 border-dashed border-primary/60 bg-primary/5" style={{ left: rastoAgente.get(ti)! * COL + 2, width: Math.max(8, n.dur * COL - 4), top, height: ALTO }} />
        )}
        {!cabe && <span aria-hidden="true" className="pointer-events-none absolute z-[2] whitespace-nowrap text-xs font-medium text-foreground/80" style={{ left: fimVisto * COL + (ligar && !R ? 22 : 6), top: top + ALTO / 2 - 8 }}>{nomeNoPlano(p, t)}</span>}
        <Barra semTexto={!cabe} t={t} n={n} v={v} p={p} sel={sel === ti || aLigar?.alvo === ti} mudou={mudou(ti)} abrir={() => { if (Date.now() - largouEm.current > 350) abrir(ti); }} reduzir={reduzir} top={top} critica={critico.has(ti)} col={COL} alto={ALTO} largo={vista === "tecnicos"}
          arrasto={a} mexe={!R && podeMexer(ti)} pegar={(e, tipo) => pegar(e, ti, tipo)} premir={ligar && !R && vista === "gantt" ? (e) => premir(e, ti) : undefined} />
        {/* 30/11: os dias de espera (secagem, cura) marcados na barra; quem planeia toca para os tirar ou mudar e o plano anda todo */}
        {!R && !a && !acabou && (() => {
          const e = esperaNaTarefa(t);
          if (!e) return null;
          const st = { left: (n.dia + e.ini) * COL + 1, width: Math.max(14, e.len * COL - 4), top: top + 2, height: ALTO - 4 };
          const cls = "absolute z-[3] grid place-items-center rounded-md border border-white/70 bg-[repeating-linear-gradient(135deg,rgb(255_255_255/0.55)_0_4px,rgb(255_255_255/0.2)_4px_8px)] text-white";
          const txt = `${e.dias} ${e.dias === 1 ? "dia" : "dias"} de espera (secagem)`;
          if (!espera || !podeMexerEspera(ti)) return <span role="img" aria-label={`${nomeNoPlano(p, t)}: ${txt}`} title={txt} className={cn(cls, "pointer-events-none")} style={st}><Hourglass className="h-3.5 w-3.5 drop-shadow" aria-hidden="true" /></span>;
          return (
            <Popover>
              <PopoverTrigger asChild>
                <button type="button" aria-label={`${nomeNoPlano(p, t)}: ${txt}. Tirar ou mudar`} title={`${txt}. Toque para tirar ou mudar`} onPointerDown={(ev) => ev.stopPropagation()}
                  className={cn(cls, "cursor-pointer hover:bg-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1")} style={st}>
                  <Hourglass className="h-3.5 w-3.5 drop-shadow" aria-hidden="true" />
                </button>
              </PopoverTrigger>
              <PopoverContent align="center" className="w-64 space-y-3 p-3" onPointerDown={(ev) => ev.stopPropagation()}>
                <div>
                  <p className="flex items-center gap-1.5 text-sm font-semibold"><Hourglass className="h-4 w-4 text-primary" aria-hidden="true" />Dias de espera</p>
                  <p className="text-xs text-muted-foreground">{nomeCurtoTarefa(t.nome)}: secagem ou cura. Não são horas de trabalho. As tarefas seguintes andam com a mudança.</p>
                </div>
                <div className="flex items-center justify-center gap-3" role="group" aria-label="Dias de espera">
                  <Button type="button" variant="outline" className="h-10 w-10 rounded-full p-0" aria-label="Menos um dia de espera" onClick={() => espera(ti, e.dias - 1)}><Minus className="h-4 w-4" aria-hidden="true" /></Button>
                  <span className="min-w-16 text-center text-lg font-semibold tabular-nums" aria-live="polite">{e.dias} <span className="text-sm font-normal text-muted-foreground">{e.dias === 1 ? "dia" : "dias"}</span></span>
                  <Button type="button" variant="outline" className="h-10 w-10 rounded-full p-0" aria-label="Mais um dia de espera" onClick={() => espera(ti, e.dias + 1)}><Plus className="h-4 w-4" aria-hidden="true" /></Button>
                </div>
                <Button type="button" variant="ghost" className="min-h-10 w-full text-destructive" onClick={() => espera(ti, 0)}>Tirar a espera</Button>
              </PopoverContent>
            </Popover>
          );
        })()}
        {/* 23/11: o pegador para ligar (aparece ao passar o rato na linha, ou com a tarefa escolhida) */}
        {ligar && !R && vista === "gantt" && (
          <span role="button" tabIndex={-1} aria-label={`Ligar ${nomeNoPlano(p, t)} a outra tarefa (arraste até à tarefa que só começa depois)`} title="Arraste até à tarefa que só começa quando esta acabar"
            onPointerDown={(e) => comecarLigar(e, ti)} onPointerMove={moverLigar} onPointerUp={largarLigar} onPointerCancel={() => setALigar(null)}
            className={cn("absolute z-10 grid h-5 w-5 cursor-crosshair place-items-center rounded-full border-2 border-primary bg-card text-primary shadow-sm transition-opacity touch-none",
              sel === ti || aLigar?.de === ti ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100")}
            style={{ left: (n.dia + n.dur) * COL, top: top + ALTO / 2 - 10 }}>
            <Link2 className="h-3 w-3" aria-hidden="true" />
          </span>
        )}
      </Fragment>
    );
  };
  const noCont = (e: React.PointerEvent) => { const r = cont.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const linhaSob = (e: React.PointerEvent): number | null => {
    const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest?.("[data-linha]") as HTMLElement | null;
    return el ? Number(el.dataset.linha) : null;
  };
  const comecarLigar = (e: React.PointerEvent, ti: number) => {
    e.stopPropagation(); e.preventDefault();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* sem captura */ }
    setErroLigar("");
    setALigar({ de: ti, ...noCont(e), alvo: null });
  };
  // 23/11 (revisão: «ligar dependências com o dedo: pressão longa na barra e arrastar»): no telemóvel, carregar sem mexer meio segundo
  // numa barra começa a ligação (como o círculo da ponta); mexer antes disso é o arrastar de sempre. Enquanto se liga, a página não rola.
  const premido = useRef<{ x: number; y: number; t: number } | null>(null);
  const semRolar = useRef<((ev: TouchEvent) => void) | null>(null);
  const soltarRolar = () => { if (semRolar.current) { document.removeEventListener("touchmove", semRolar.current); semRolar.current = null; } };
  useEffect(() => soltarRolar, []);
  const premir = (e: React.PointerEvent, ti: number) => {
    if (e.pointerType === "mouse" || !ligar || R || vista !== "gantt") return;
    const x = e.clientX, y = e.clientY, id = e.pointerId, el = e.currentTarget as HTMLElement;
    const t = window.setTimeout(() => {
      if (premido.current?.t !== t) return;
      premido.current = null;
      toque.current = null; setArrasto(null);
      try { el.setPointerCapture(id); } catch { /* sem captura */ }
      try { navigator.vibrate?.(25); } catch { /* sem vibração */ }
      soltarRolar();
      const fn = (ev: TouchEvent) => { if (ev.cancelable) ev.preventDefault(); };
      document.addEventListener("touchmove", fn, { passive: false });
      semRolar.current = fn;
      setErroLigar("");
      setALigar({ de: ti, ...noCont({ clientX: x, clientY: y } as React.PointerEvent), alvo: null });
    }, 450);
    premido.current = { x, y, t };
  };
  const largarPremido = () => { if (premido.current) { window.clearTimeout(premido.current.t); premido.current = null; } };
  const moverLigar = (e: React.PointerEvent) => { const l = ligarRef.current; if (!l) return; const alvo = linhaSob(e); setALigar({ ...l, ...noCont(e), alvo: alvo === l.de ? null : alvo }); };
  const largarLigar = (e: React.PointerEvent) => {
    const l = ligarRef.current;
    if (!l) return;
    const alvo = linhaSob(e), de = l.de;
    setALigar(null);
    if (alvo == null || alvo === de) return;
    largouEm.current = Date.now();
    const pq = porqueNaoLigar(p, alvo, de);
    if (pq) { setErroLigar(pq); return; }
    ligar?.(alvo, de);
  };
  // as setas: da ponta de uma barra ao início da outra, com cotovelo; discretas, realçadas na tarefa sob o rato ou escolhida; as do caminho
  // crítico na cor do caminho crítico (o violeta da marca), nunca a vermelho
  const setas = () => {
    const T = R ? R.plano.tasks : p.tasks, L = ligacoesDoPlano(T);
    const pt = (ti: number) => geo[ti] ? { l: geo[ti].left, y: geo[ti].top + 7 + ALTO / 2 } : null;
    const meio = aLigar ? pt(aLigar.de) : null;
    return (
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
        <defs>
          <marker id="seta-plano" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" fill="context-stroke" /></marker>
        </defs>
        {L.map((x) => {
          const a = pt(x.de), b = pt(x.para);
          if (!a || !b) return null;
          const x1 = a.l + (T[x.de].dia + T[x.de].dur) * COL - 2, x2 = b.l + T[x.para].dia * COL + 2;
          const d = x2 - 8 >= x1 + 6 ? `M${x1},${a.y} H${x1 + 6} V${b.y} H${x2 - 2}` : `M${x1},${a.y} H${x1 + 6} V${(a.y + b.y) / 2} H${x2 - 10} V${b.y} H${x2 - 2}`;
          const real = hov === x.de || hov === x.para || sel === x.de || sel === x.para, crit = critico.has(x.de) && critico.has(x.para);
          return <path key={`${x.de}-${x.para}`} d={d} fill="none" markerEnd="url(#seta-plano)" strokeLinejoin="round"
            stroke={crit || real ? "hsl(var(--primary))" : "hsl(var(--muted-foreground))"} strokeWidth={real ? 2 : 1.25} strokeOpacity={real ? 0.95 : crit ? 0.55 : 0.35} strokeDasharray={x.mao ? undefined : "4 3"} />;
        })}
        {aLigar && meio && <path d={`M${meio.l + (p.tasks[aLigar.de].dia + p.tasks[aLigar.de].dur) * COL},${meio.y} L${aLigar.x},${aLigar.y}`} fill="none" stroke="hsl(var(--primary))" strokeWidth={2} strokeDasharray="5 4" markerEnd="url(#seta-plano)" />}
      </svg>
    );
  };
  const pessoas = [...new Set(p.tasks.map((t) => t.tec).filter((x): x is string => !!x))];
  const linhas: (string | null)[] = [...pessoas, ...(p.tasks.some((t) => !t.tec) ? [null] : [])];
  // 30/11 (Rúben: «no Gantt termos o Rafa e depois dentro dele outros técnicos que estão alocados a ele»): por baixo de cada responsável
  // que está na obra, os técnicos dele (a hierarquia da equipa), com as microtarefas em que estão; fecham-se com a seta do responsável
  useEquipasObra();
  const [fechados, setFechados] = useState<ReadonlySet<string>>(new Set());
  const linhasTec: { tec: string | null; chefe: string | null; meus: number }[] = [];
  for (const tec of linhas) {
    const c = tec ? chefeDe(tec) : null;
    if (c && pessoas.includes(c)) continue; // vai por baixo do responsável
    const meus = tec ? tecnicosDe(tec) : [];
    linhasTec.push({ tec, chefe: null, meus: meus.length });
    if (tec && !fechados.has(tec)) for (const x of meus) linhasTec.push({ tec: x, chefe: tec, meus: 0 });
  }
  /** As microtarefas em que `tec` está (nas tarefas de outra pessoa): um bloco por tarefa e por dias seguidos, com as horas dele. */
  const alocadoEm = (tec: string) => {
    const out: { ti: number; ini: number; fim: number; h: number; n: number }[] = [];
    p.tasks.forEach((t, ti) => {
      const L = t.micro;
      if (t.tec === tec || !L?.some((m) => m.tecs?.includes(tec))) return;
      const D = diasDasMicro(t, L), porDia = new Map<number, { h: number; n: number }>();
      for (const m of L) if (m.tecs?.includes(tec)) { const k = D.get(m.id) ?? 0, x = porDia.get(k) ?? { h: 0, n: 0 }; porDia.set(k, { h: x.h + (m.h ?? 0) / m.tecs.length, n: x.n + 1 }); }
      let cur: (typeof out)[number] | null = null;
      for (const k of [...porDia.keys()].sort((a, b) => a - b)) {
        const x = porDia.get(k)!;
        if (cur && t.dia + k === cur.fim) { cur.fim++; cur.h += x.h; cur.n += x.n; }
        else { cur = { ti, ini: t.dia + k, fim: t.dia + k + 1, h: x.h, n: x.n }; out.push(cur); }
      }
    });
    return out.sort((a, b) => a.ini - b.ini);
  };
  // 25/11: a 1.ª coluna alarga-se com o pegador do cabeçalho (fica guardada neste browser, por vista); duplo clique repõe
  const [largCol, setLargCol] = useLarguraColuna(vista);
  const rotulo = largCol == null ? "w-32 sm:w-56" : "";
  // 27/11 (revisão a 390 px, na 1048): a largura guardada no computador (548 px) tapava as barras no telemóvel; num ecrã estreito a
  // coluna fica no máximo a 45% da largura (o valor guardado não muda)
  const estreito = typeof window !== "undefined" && window.innerWidth < 640;
  const largura = largCol == null ? undefined : { width: estreito ? Math.min(largCol, Math.max(COLUNA_MIN, Math.round(window.innerWidth * 0.45))) : largCol };
  const cabCol = useRef<HTMLDivElement>(null);
  const puxar = useRef<{ x: number; w: number } | null>(null);
  const [aPuxar, setAPuxar] = useState(false);
  const largAgora = () => cabCol.current?.offsetWidth ?? COLUNA_MIN;
  const largarPuxar = (e: React.PointerEvent) => { e.stopPropagation(); puxar.current = null; setAPuxar(false); };
  const nomeCol = vista === "gantt" ? "Tarefa" : "Técnico";
  return (
    <section aria-label="O plano vivo" className="rounded-2xl cartao">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-[15px] font-semibold">{titulo}</h2>
          <div role="group" aria-label="Vista" className="relative inline-flex rounded-full border border-input p-0.5">
            {([["gantt", "Gantt", CalendarRange], ["tecnicos", "Por técnico", Users]] as const).map(([k, l, I]) => (
              <button key={k} type="button" aria-pressed={vista === k} onClick={() => setVista(k)}
                className={cn("relative inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors", vista === k ? "text-background" : "text-muted-foreground hover:text-foreground")}>
                {vista === k && <motion.span layoutId="vista-obra" aria-hidden="true" className="absolute inset-0 rounded-full bg-foreground" transition={reduzir ? { duration: 0 } : MOLA} />}
                <I className="relative h-4 w-4" aria-hidden="true" /><span className="relative">{l}</span>
              </button>
            ))}
          </div>
          {novaTarefa && !R && (
            <Button type="button" variant="outline" className="min-h-9 rounded-full" onClick={() => novaTarefa()}><Plus className="mr-1 h-4 w-4" aria-hidden="true" />Nova tarefa</Button>
          )}
          {vivo && (
            <Button type="button" variant="outline" className="min-h-9 rounded-full" onClick={() => irHoje(true)}><CalendarDays className="mr-1 h-4 w-4" aria-hidden="true" />Hoje</Button>
          )}
          {vista === "gantt" && (
            <div role="group" aria-label="Zoom" className="inline-flex rounded-full border border-input p-0.5 text-sm">
              {([["dia", "Dia"], ["semana", "Semana"]] as const).map(([k, l]) => (
                <button key={k} type="button" aria-pressed={zoom === k} onClick={() => setZoom(k)} className={cn("min-h-9 rounded-full px-3 font-medium transition-colors", zoom === k ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}>{l}</button>
              ))}
            </div>
          )}
          {extraBarra && !R && extraBarra}
          {exportar && !R && <Exportar exportar={exportar} />}
          <button type="button" aria-expanded={ajuda} onClick={() => setAjuda((x) => !x)}
            className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors", ajuda ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}>
            <CircleHelp className="h-4 w-4" aria-hidden="true" />Como ler
          </button>
        </div>
        <ul className={cn("flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground", ajuda ? "flex" : "hidden lg:flex")} aria-label="Legenda">
          {legenda.map(([t, c]) => <li key={t} className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-4 rounded-sm" style={{ background: c }} />{t}</li>)}
          <li className="flex items-center gap-1.5"><Route className="h-3.5 w-3.5 text-primary" aria-hidden="true" />Caminho crítico (sem folga)</li>
          <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-0.5 rounded-full bg-primary/70" />Hoje</li>
          {p.tasks.some((t) => esperaNaTarefa(t)) && <li className="flex items-center gap-1.5"><Hourglass className="h-3.5 w-3.5" aria-hidden="true" />Espera (secagem){espera ? ": toque para mudar" : ""}</li>}
          <li className="flex items-center gap-1.5"><span aria-hidden="true" className={cn("h-3", finas ? "w-0.5 bg-amber-500/60" : "w-1.5 bg-[repeating-linear-gradient(135deg,rgb(245_158_11/0.6)_0_2px,transparent_2px_4px)]")} />Feriado</li>
          {vista === "gantt" && <li className="flex items-center gap-1.5"><svg aria-hidden="true" width="18" height="8"><path d="M0,4 H14" stroke="currentColor" strokeWidth="1.5" /><path d="M12,1 L17,4 L12,7 z" fill="currentColor" /></svg>Ligação (tracejada: pelas datas)</li>}
        </ul>
      </div>
      {/* 2/12 (Rúben: «mais fácil e intuitiva, com o mínimo conhecimento da plataforma»): o que há para arrumar no plano, à vista */}
      {!R && vista === "gantt" && <SugestoesPlano p={p} juntar={juntar} preparar={preparar} />}
      {erroLigar && <p role="alert" className="border-b border-border bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">Não se liga: {erroLigar}</p>}
      {!R && ajuda && <p className="border-b border-border bg-muted/30 px-4 py-2 text-sm text-muted-foreground">{vivo ? "As tarefas que ainda não começaram arrastam-se (o dia) e a ponta muda os dias; as outras abrem-se para gerir a execução." : "Arraste uma barra para mudar o dia; a ponta muda os dias."}{nova && vista === "tecnicos" ? " Num dia vazio, «+» cria uma tarefa." : ""}{passar && vista === "tecnicos" ? " Arraste para a linha de outra pessoa para lhe passar a tarefa." : ""}{ligar && vista === "gantt" ? " Para ligar duas tarefas, arraste o círculo da ponta de uma barra até à tarefa que só começa depois." : ""}{podeOrdenar ? " Para mudar a ordem da lista, arraste o pegador ⋮⋮ à esquerda do nome (ou use as setas do teclado); as datas não mudam." : ""} Para ver os nomes inteiros, arraste a linha à direita de «{nomeCol}».</p>}
      <p aria-live="polite" className="sr-only">{anuncio}</p>
      <div ref={rolarRef} className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onPointerMove={(e) => { if (premido.current && Math.hypot(e.clientX - premido.current.x, e.clientY - premido.current.y) > 10) largarPremido(); if (ligarRef.current) moverLigar(e); else arrastar(e); }}
        onPointerUp={(e) => { largarPremido(); if (ligarRef.current) { soltarRolar(); largouEm.current = Date.now(); largarLigar(e); toque.current = null; setArrasto(null); } else largar(e); }}
        onPointerCancel={() => { largarPremido(); soltarRolar(); if (ligarRef.current) setALigar(null); toque.current = null; setArrasto(null); }} onPointerLeave={() => !toque.current && setSob(null)}>
        <div className="relative min-w-max" ref={cont}>
          {vista === "gantt" && !ord && setas()}
          {/* os dias */}
          <div ref={cabDias} className="relative z-30 flex border-b border-border bg-card will-change-transform">
            <div ref={cabCol} className={cn("sticky left-0 z-20 shrink-0 bg-card px-3 py-2 text-xs font-medium text-muted-foreground sm:px-4", rotulo)} style={largura}>
              {nomeCol}
              <div role="separator" aria-orientation="vertical" tabIndex={0} aria-label={`Largura da coluna ${nomeCol}`} aria-valuemin={COLUNA_MIN} aria-valuemax={COLUNA_MAX} aria-valuenow={largCol ?? undefined}
                title="Arraste para alargar ou estreitar a coluna. Duplo clique repõe."
                className="group/col absolute -right-2 top-0 z-30 flex h-full w-4 cursor-col-resize touch-none justify-center outline-none"
                onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* sem captura: segue o rato na mesma */ } puxar.current = { x: e.clientX, w: largAgora() }; setAPuxar(true); }}
                onPointerMove={(e) => { e.stopPropagation(); if (puxar.current) setLargCol(puxar.current.w + e.clientX - puxar.current.x); }}
                onPointerUp={largarPuxar} onPointerCancel={largarPuxar}
                onDoubleClick={() => setLargCol(null)}
                onKeyDown={(e) => {
                  const passo = e.shiftKey ? 64 : 24;
                  if (e.key === "ArrowRight") setLargCol(largAgora() + passo);
                  else if (e.key === "ArrowLeft") setLargCol(largAgora() - passo);
                  else if (e.key === "Home") setLargCol(COLUNA_MIN);
                  else if (e.key === "End") setLargCol(COLUNA_MAX);
                  else return;
                  e.preventDefault();
                }}>
                <span aria-hidden="true" className={cn("my-1.5 w-1 rounded-full transition-colors", aPuxar ? "bg-primary" : "bg-border group-hover/col:bg-primary/60 group-focus-visible/col:bg-primary")} />
              </div>
            </div>
            {dias.map((x, k) => {
              const im = imprevistos.filter((i) => i.dia === k);
              const hoje = vivo && k === p.dia;
              return (
                <div key={k} className={cn("relative shrink-0 py-1.5 text-center text-xs tabular-nums", x.getDay() === 1 && k > 0 && "border-l-2 border-l-foreground/15", hoje && "bg-primary/10")} style={{ width: COL }}
                  title={saltos[k]?.feriado ? `${saltos[k]!.texto} (antes deste dia)` : undefined}>
                  {zoom === "semana" && vista === "gantt" ? (
                    (x.getDay() === 1 || k === 0) ? <span className="absolute left-0.5 top-1.5 whitespace-nowrap text-[11px] font-medium text-muted-foreground">{x.getDate()} {MES[x.getMonth()]}</span> : null
                  ) : <>
                  <span className="block text-muted-foreground">{k === 0 || x.getDate() === 1 ? MES[x.getMonth()] : SEM[x.getDay()]}</span>
                  <span className={cn("block font-medium", hoje && "text-primary")}>{x.getDate()}</span>
                  </>}
                  {saltos[k]?.feriado && <span aria-hidden="true" className="absolute -left-1 top-0.5 h-1.5 w-1.5 rounded-full bg-amber-500" />}
                  {hoje && !(zoom === "semana" && vista === "gantt") && <span className="block text-[10px] font-semibold uppercase text-primary">hoje</span>}
                  {im.length > 0 && <span title={im.map((i) => `Imprevisto: ${i.texto}`).join("\n")} aria-label={`Imprevisto neste dia: ${im.map((i) => i.texto).join(", ")}`} className="absolute right-0.5 top-0.5 grid h-4 w-4 place-items-center rounded-full bg-destructive text-[10px] font-bold text-white">!</span>}
                </div>
              );
            })}
          </div>
          {vista === "gantt" && fases.map((f) => (
            <div key={f.n} role="rowgroup" aria-label={`Fase ${f.n} · ${f.curto}`}>
              <div className="flex border-b border-border bg-muted/40">
                <div className={cn("sticky left-0 z-10 flex shrink-0 items-center gap-2 bg-muted/40 px-3 py-1.5 text-xs font-semibold sm:px-4", rotulo)} style={largura}>
                  <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COR_FASE[f.n] }} /><span className="min-w-0 flex-1 truncate">{f.n} · {f.curto}</span>
                  {novaTarefa && !R && (
                    <button type="button" onClick={() => novaTarefa(f.n)} aria-label={`Nova tarefa na fase ${f.n} · ${f.curto}`} title={`Nova tarefa na fase ${f.n}`}
                      className="-my-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div style={{ width: dias.length * COL }} />
              </div>
              {f.tis.map((ti, k) => {
                const t = p.tasks[ti], v = estadoVivo(t, p), atraso = diasDeAtraso(t, p);
                const dy = desvioLinha(f.n, k, ti), aqui = ord?.ti === ti;
                // 30/11 (Ricardo: «agrupar: canalização é igual seja para casa de banho ou cozinha»): as tarefas seguidas do mesmo ofício
                // levam uma risca à esquerda, a marcar o grupo
                const of = oficioDaTarefa(t), igual = (j: number) => j >= 0 && j < f.tis.length && !!of && oficioDaTarefa(p.tasks[f.tis[j]]) === of;
                const noGrupo = igual(k - 1) || igual(k + 1);
                const ordenaAqui = podeOrdenar;
                // 2/12 (Rúben: «uma tag à frente do nome a dizer as áreas de intervenção»): as divisões da tarefa, ou a do nome do serviço (9/12: no telemóvel o nome tem a prioridade; as tags cortam-se primeiro)
                const divNome = t.areas?.length ? null : divisaoDoServico(t), tags = t.areas?.length ? t.areas.map((a) => a.nome) : divNome ? [divNome] : [];
                const nomeV = t.nomeObra ? t.nomeObra : divNome ? nomeCurtoTarefa(t.nome) : nomeNoPlano(p, t);
                return (
                  <Fragment key={ti}>
                  <div className={cn("group flex border-b border-border bg-card last:border-b-0", sel === ti && "bg-primary/[0.04]", aLigar?.alvo === ti && "bg-primary/[0.08]", aqui && "relative z-30 shadow-lg ring-2 ring-primary/40", ord && !aqui && "transition-transform duration-150")}
                    style={dy ? { transform: `translateY(${dy}px)` } : undefined} onPointerEnter={() => setHov(ti)} onPointerLeave={() => setHov((h) => (h === ti ? null : h))}>
                    <div className={cn("sticky left-0 z-10 flex shrink-0 items-stretch bg-card", rotulo)} style={largura} title={noGrupo ? `Grupo: ${t.sk}` : undefined}>
                      {noGrupo && <span aria-hidden="true" data-grupo={of} className={cn("absolute left-0 w-1 bg-primary/45", igual(k - 1) ? "top-0" : "top-1.5 rounded-t-full", igual(k + 1) ? "-bottom-px" : "bottom-1.5 rounded-b-full")} />}
                      {ordenaAqui && (
                        <button type="button" data-pegador={ti} aria-label={`Mudar a ordem de ${nomeNoPlano(p, t)}: lugar ${k + 1} de ${f.tis.length} na fase ${f.n}. Setas para cima e para baixo para mudar.`}
                          title="Arraste para mudar a ordem (ou use as setas do teclado)"
                          onPointerDown={(e) => pegarOrdem(e, ti)} onPointerMove={arrastarOrdem} onPointerUp={largarOrdem} onPointerCancel={() => { ordRef.current = null; setOrd(null); }}
                          onKeyDown={(e) => teclaOrdem(e, ti, k, f.tis.length, f.n)}
                          className={cn("grid w-6 shrink-0 touch-none place-items-center text-muted-foreground/60 hover:bg-muted/60 hover:text-foreground focus-visible:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:w-7", aqui ? "cursor-grabbing" : "cursor-grab")}>
                          <GripVertical className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                      <button type="button" onClick={() => abrir(ti)} className={cn("flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-3 text-left hover:bg-muted/60 sm:pr-4", ordenaAqui ? "pl-1" : "pl-3 sm:pl-4")}>
                        {(() => {
                          // 2/12 (Rúben: «quando se adiciona um técnico que não pertence ao dono da tarefa, devem aparecer mais bolinhas»)
                          const dono = new Set(t.tec ? tecnicosDe(t.tec) : []), outros = [...new Set((t.micro ?? []).flatMap((m) => m.tecs ?? []))].filter((x) => x !== t.tec && !dono.has(x));
                          return (
                            <span className="hidden shrink-0 items-center sm:flex" title={outros.length ? `${nomeTec(t.tec)} e ${outros.map((x) => nomeTec(x)).join(", ")}` : undefined}>
                              <AvatarTec id={t.tec} tam="h-7 w-7" />
                              {outros.slice(0, 2).map((x) => <span key={x} className="-ml-2"><AvatarTec id={x} tam="h-6 w-6" /></span>)}
                              {outros.length > 2 && <span className="-ml-2 grid h-6 w-6 place-items-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground ring-2 ring-card">+{outros.length - 2}</span>}
                            </span>
                          );
                        })()}
                        <span className="min-w-0" title={[t.nome, ...(t.juntadas ?? [])].join("\n")}><span className="flex min-w-0 items-center gap-1.5"><span className="max-w-full shrink-0 truncate text-sm font-medium">{nomeV}</span>
                          {tags.length > 0 && <span className="flex min-w-0 shrink items-center gap-1 overflow-hidden" aria-label={divNome ? `Área pelo serviço do contrato: ${divNome} (não escolhida à mão)` : `Áreas de intervenção: ${tags.join(", ")}`}>{tags.slice(0, 3).map((a) => divNome
                            // 3/12 (Rúben: «não escolhi divisão nenhuma mas aparece casa de banho comum»): a do nome do serviço do contrato vê-se
                            // diferente da escolhida à mão (só o contorno) e diz de onde vem
                            ? <span key={a} title={`Pelo serviço do contrato («${t.nome}»). Não foi escolhida à mão: abra a tarefa para escolher as divisões.`} className="shrink-0 whitespace-nowrap rounded-full border border-dashed border-primary/40 px-1.5 py-px text-[11px] font-medium text-primary/80">{a}</span>
                            : <span key={a} className="shrink-0 whitespace-nowrap rounded-full bg-primary/10 px-1.5 py-px text-[11px] font-medium text-primary">{a}</span>)}{tags.length > 3 && <span className="shrink-0 text-[11px] font-medium text-muted-foreground">+{tags.length - 3}</span>}</span>}</span>{(v !== "por começar" || atraso > 0) && <span className={cn("block truncate text-xs", v === "atrasada" || v === "corrigir" ? "font-medium text-destructive" : "text-muted-foreground")}>{rotuloVivo(t, p)}{atraso ? ` · +${atraso}` : ""}</span>}</span>
                      </button>
                      {detalhe && !R && (() => {
                        const nA = t.areas?.length ?? 0, nM = t.micro?.length ?? 0;
                        if (!nA && !nM && detalhe.medidas.length < 2) return null;
                        const on = abertas.has(ti);
                        return (
                          <button type="button" aria-expanded={on} onClick={() => setAbertas((S) => trocarEm(S, ti))}
                            aria-label={`${on ? "Fechar" : "Abrir"} as divisões${nM ? " e as microtarefas" : ""} de ${nomeNoPlano(p, t)}${nA ? ` (${nA} ${nA === 1 ? "divisão" : "divisões"})` : ""}`}
                            title={nA ? `${nA} ${nA === 1 ? "divisão" : "divisões"}` : "Divisões e microtarefas"}
                            className="flex w-9 shrink-0 flex-col items-center justify-center gap-0.5 text-muted-foreground hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                            <ChevronDown className={cn("h-4 w-4 transition-transform", !on && "-rotate-90")} aria-hidden="true" />
                            {nA > 0 && <span className="text-[10px] font-semibold tabular-nums leading-none">{nA}</span>}
                          </button>
                        );
                      })()}
                    </div>
                    <div className="relative" data-linha={ti} style={{ width: dias.length * COL, height: LINHA }}>{fundo()}{barra(ti, 7)}</div>
                  </div>
                  {detalhe && !R && !ord && abertas.has(ti) && (
                    <SubLinhasGantt p={p} ti={ti} col={COL} nDias={dias.length} rotulo={rotulo} largura={largura} fundo={fundo} medidas={detalhe.medidas}
                      podeDetalhar={detalhe.pode} podeEsticarMae={podeMexer(ti)} areas={detalhe.areas} esticarMae={(x, dur) => moverTarefa(x, { dur })}
                      diaMicro={detalhe.diaMicro} ordemAreas={detalhe.ordemAreas} moverMicro={detalhe.moverMicro} tirarMicro={detalhe.tirarMicro} separarMicros={detalhe.separarMicros} juntarMicro={detalhe.juntarMicro}
                      quemMicro={detalhe.quemMicro} quemArea={detalhe.quemArea} mudarMicro={detalhe.mudarMicro} abrir={abrir} comMicro={comMicro.has(ti)} trocarMicro={() => setComMicro((S) => trocarEm(S, ti))} />
                  )}
                  </Fragment>
                );
              })}
            </div>
          ))}
          {/* 25/11 (Rúben: «falta o "+" nas tasks primeira coluna»): no fim da lista, juntar uma tarefa */}
          {vista === "gantt" && novaTarefa && !R && (
            <div className="flex border-t border-border">
              <button type="button" onClick={() => novaTarefa()} className={cn("sticky left-0 z-10 flex min-h-11 shrink-0 items-center gap-2 bg-card px-3 text-left text-sm font-medium text-primary hover:bg-primary/[0.06] sm:px-4", rotulo)} style={largura}>
                <Plus className="h-4 w-4" aria-hidden="true" />Nova tarefa
              </button>
              <div style={{ width: dias.length * COL }} />
            </div>
          )}
          {/* 25/11 (Rúben: «é difícil de perceber onde corta para o técnico de baixo»): cada técnico é um bloco com fundo alternado;
              em cima as tarefas desta obra, em baixo, numa sub-faixa com rótulo, as outras obras e as férias dele */}
          {vista === "tecnicos" && linhasTec.map(({ tec, chefe, meus }, i) => {
            const ts = p.tasks.map((t, ti) => ({ t, ti })).filter(({ t }) => t.tec === tec).sort((a, b) => a.t.dia - b.t.dia);
            const faixas: number[] = [];
            const faixa = ts.map(({ t }) => { let f = 0; while (faixas[f] !== undefined && faixas[f] > t.dia) f++; faixas[f] = t.dia + t.dur; return f; });
            // 30/11: as microtarefas dele nas tarefas de outra pessoa (do responsável), nas faixas a seguir
            const aloc = tec ? alocadoEm(tec) : [];
            const faixaAloc = aloc.map((b) => { let f = 0; while (faixas[f] !== undefined && faixas[f] > b.ini) f++; faixas[f] = b.fim; return f; });
            const hAloc = Math.round(aloc.reduce((a, b) => a + b.h, 0) * 10) / 10, nAloc = aloc.reduce((a, b) => a + b.n, 0);
            const fora = tec ? blocosForaDaObra(tec, dias, obras, deFerias) : [];
            const altObra = Math.max(1, faixas.length) * FAIXA + 10, altFora = fora.length ? ALT_FORA : 0;
            const temObra = fora.some((b) => b.tipo === "obra"), temFerias = fora.some((b) => b.tipo !== "obra");
            const rotFora = temObra && temFerias ? "Outras obras e férias" : temObra ? "Outras obras" : "Férias";
            // opaco, para a coluna dos nomes (fixa) tapar o que passa por baixo ao rolar
            const bg = i % 2 ? "color-mix(in srgb, hsl(var(--muted)) 60%, hsl(var(--card)))" : "hsl(var(--card))";
            const k = sob && sob.tec === tec ? sob.k : null;
            const ocupado = (kk: number) => ts.some(({ t }) => kk >= t.dia && kk < t.dia + t.dur) || fora.some((b) => kk >= b.ini && kk < b.fim) || aloc.some((b) => kk >= b.ini && kk < b.fim);
            const livre = k != null && !ocupado(k) && (!vivo || k >= p.dia);
            return (
              <div key={tec ?? "sem"} role="group" aria-label={nomeTec(tec)} data-tec={tec ?? undefined} className="flex border-b border-border last:border-b-0" style={{ background: bg }}>
                <div className={cn("sticky left-0 z-10 flex shrink-0 flex-col border-r border-border", rotulo)} style={{ background: bg, ...largura }}>
                  <div className={cn("flex items-center gap-2 pr-3 sm:pr-4", chefe ? "pl-5 sm:pl-8" : "pl-3 sm:pl-4")} style={{ height: altObra }}>
                    {chefe && <CornerDownRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                    <span className="hidden sm:block"><AvatarTec id={tec} tam={chefe ? "h-7 w-7" : "h-8 w-8"} /></span>
                    <span className="min-w-0 flex-1"><span className={cn("block truncate text-sm", chefe ? "font-medium" : "font-semibold")}>{nomeTec(tec)}</span><span className="block truncate text-xs text-muted-foreground">{tec ? [
                      chefe ? `técnico de ${nomeTec(chefe).split(" ")[0]}` : funcaoNaObra(TECS.find((x) => x.id === tec)),
                      chefe ? (ts.length ? `${ts.length} ${ts.length === 1 ? "tarefa" : "tarefas"}` : nAloc ? "" : "sem microtarefas") : `${ts.length} ${ts.length === 1 ? "tarefa" : "tarefas"} nesta obra`,
                      nAloc ? `${nAloc} ${nAloc === 1 ? "microtarefa" : "microtarefas"}${hAloc > 0 ? ` · ${String(hAloc).replace(".", ",")} h` : ""}` : "",
                    ].filter(Boolean).join(" · ") : "falta escolher"}</span></span>
                    {tec && meus > 0 && (
                      <button type="button" aria-expanded={!fechados.has(tec)} aria-label={`${fechados.has(tec) ? "Mostrar" : "Esconder"} os ${meus} técnicos de ${nomeTec(tec)}`} title={`Os técnicos de ${nomeTec(tec).split(" ")[0]} (${meus})`}
                        onClick={() => setFechados((F) => { const n = new Set(F); if (n.has(tec)) n.delete(tec); else n.add(tec); return n; })}
                        className="flex h-8 shrink-0 items-center gap-0.5 rounded-full px-1.5 text-xs font-medium tabular-nums text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                        {meus}<ChevronDown className={cn("h-4 w-4 transition-transform", fechados.has(tec) && "-rotate-90")} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {altFora > 0 && <div className="flex items-center border-t border-dashed border-border px-3 text-xs text-muted-foreground sm:px-4" style={{ height: altFora }}>{rotFora}</div>}
                </div>
                <div className="relative" style={{ width: dias.length * COL, height: altObra + altFora }}
                  onPointerMove={(e) => { if (toque.current) return; const r = e.currentTarget.getBoundingClientRect(); const kk = Math.floor((e.clientX - r.left) / COL); if (kk !== sob?.k || tec !== sob?.tec) setSob(kk >= 0 && kk < dias.length ? { k: kk, tec } : null); }}>
                  {fundo()}
                  {altFora > 0 && <div aria-hidden="true" className="absolute inset-x-0 border-t border-dashed border-border" style={{ top: altObra }} />}
                  {nova && livre && !arrasto && !R && (
                    <button type="button" aria-label={`Nova tarefa para ${nomeTec(tec)} a ${dataCurta(dias[k!])}`} onClick={() => nova(k!, tec)}
                      className="absolute top-1.5 grid place-items-center rounded-lg border-2 border-dashed border-primary/40 text-primary hover:bg-primary/[0.06]" style={{ left: k! * COL + 2, width: COL - 4, height: ALTO }}>
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                  {ts.map(({ ti }, j) => barra(ti, 6 + faixa[j] * FAIXA))}
                  {/* 30/11: as microtarefas dele numa tarefa do responsável (abre a tarefa); as horas são a parte dele */}
                  {aloc.map((b, j) => {
                    const t = p.tasks[b.ti], larg = (b.fim - b.ini) * COL - 4, hh = String(Math.round(b.h * 10) / 10).replace(".", ",");
                    const quando = `${dataCurta(dias[b.ini])}${b.fim - b.ini > 1 ? ` a ${dataCurta(dias[b.fim - 1])}` : ""}`;
                    return (
                      <button key={`a${b.ti}-${b.ini}`} type="button" onClick={() => abrir(b.ti)}
                        title={`${nomeNoPlano(p, t)}: ${b.n} ${b.n === 1 ? "microtarefa" : "microtarefas"}${b.h > 0 ? `, ${hh} h` : ""} (${quando})`}
                        aria-label={`${nomeTec(tec)} em ${nomeNoPlano(p, t)}${t.tec ? `, de ${nomeTec(t.tec)}` : ""}: ${b.n} ${b.n === 1 ? "microtarefa" : "microtarefas"}, ${hh} h, ${quando}. Abrir a tarefa`}
                        className={cn("absolute flex items-center gap-1 overflow-hidden whitespace-nowrap rounded-lg border border-dashed px-2 text-left text-xs font-medium text-foreground/85 hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary", sel === b.ti && "ring-2 ring-primary")}
                        style={{ left: b.ini * COL + 2, width: larg, top: 6 + faixaAloc[j] * FAIXA, height: ALTO, borderColor: COR_FASE[t.fase ?? 1], background: `color-mix(in srgb, ${COR_FASE[t.fase ?? 1]} 16%, hsl(var(--card)))` }}>
                        <ListChecks className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{b.h > 0 ? `${hh} h` : `${b.n} micro`}{larg > 70 ? ` · ${nomeCurtoTarefa(t.nome)}` : ""}</span>
                      </button>
                    );
                  })}
                  {fora.map((b) => {
                    const largura = (b.fim - b.ini) * COL - 4, txt = b.tipo === "ferias" ? "Férias" : `${b.obra!.nome}${b.obra!.servico ? ` · ${b.obra!.servico}` : ""}`;
                    const quando = `${dataCurta(dias[b.ini])}${b.fim - b.ini > 1 ? ` a ${dataCurta(dias[b.fim - 1])}` : ""}`;
                    const st = { left: b.ini * COL + 2, width: largura, top: altObra + (ALT_FORA - 24) / 2 };
                    const cls = "absolute flex h-6 items-center gap-1 overflow-hidden whitespace-nowrap rounded-md px-2 text-[11px] font-medium";
                    return b.tipo === "obra" ? (
                      <button key={`o${b.ini}`} type="button" onClick={() => abrirOutra(b.obra!)} title={`Noutra obra: ${txt} (${quando}). Abrir o Estúdio dela`}
                        aria-label={`${nomeTec(tec)} está noutra obra, ${txt}, ${quando}. Abrir o Estúdio dela`} className={cn(cls, "border border-border bg-card text-foreground/80 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary")} style={st}>
                        <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="truncate">{largura > 50 ? txt : ""}</span>
                      </button>
                    ) : (
                      <span key={`f${b.ini}`} role="img" aria-label={`${nomeTec(tec)} de férias, ${quando}`} title={`Férias (${quando})`} className={cn(cls, "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100")} style={st}>
                        <span className="truncate">{largura > 40 ? "Férias" : ""}</span>
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <BarraRolar alvo={rolarRef} rotulo={vista === "gantt" ? "Rolar o plano pelos dias" : "Rolar a agenda dos técnicos pelos dias"} passo={COL * 5} />
    </section>
  );
}

function Barra({ t, n, v, p, sel, mudou, abrir, reduzir, top, arrasto, mexe, pegar, critica, col: COL = COL_GANTT, alto = 28, largo = false, semTexto = false, premir }: {
  t: Tarefa; n: Tarefa; v: EstadoVivo; p: Plano; sel: boolean; mudou: boolean; abrir: () => void; reduzir: boolean; top: number; critica?: boolean;
  /** 23/11: a largura de um dia e a altura da barra (a vista por técnico é mais larga e o nome pode ir em duas linhas) */ col?: number; alto?: number; largo?: boolean;
  /** 23/11: o nome não cabe e vai à direita da barra */ semTexto?: boolean;
  /** 23/11: no telemóvel, a pressão longa começa a ligação */ premir?: (e: React.PointerEvent) => void;
  arrasto: Arrasto | null; mexe: boolean; pegar: (e: React.PointerEvent, tipo: "mover" | "durar") => void;
}) {
  const cor = COR_FASE[t.fase ?? 1];
  const feito = feitoDe(t, p);
  const fundo = COR_VIVO[v] || cor;
  const I = v === "validada" ? Check : v === "feita" ? Clock : v === "parada" ? Lock : v === "pausada" ? Pause : v === "atrasada" || v === "corrigir" ? AlertTriangle : null;
  const dataIni = dataDoDia(p, n.dia);
  const dx = arrasto?.tipo === "mover" ? arrasto.dx : 0, dw = arrasto?.tipo === "durar" ? arrasto.dx : 0;
  const passos = arrasto ? Math.round(arrasto.dx / COL) : 0;
  // 3/12: as fases da tarefa (com dias sem trabalho entre elas) recortam a barra; ao esticar, a última fase leva a mudança
  const P = partesDe(n.dur + (arrasto?.tipo === "durar" ? passos : 0), t.partes);
  const fasesTxt = fasesEmTexto(P, (k) => { const x = dataDoDia(p, n.dia + k); return x ? dataCurta(x) : `dia ${n.dia + k + 1}`; });
  return (
    <motion.button type="button" onClick={abrir} onPointerDown={(e) => { premir?.(e); if (mexe) pegar(e, "mover"); }} initial={false}
      onContextMenu={premir ? (e) => e.preventDefault() : undefined}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); abrir(); } }}
      animate={{ left: n.dia * COL + 2 + dx, width: Math.max(COL - 4, n.dur * COL - 4 + dw), scale: arrasto ? 1.03 : 1, y: arrasto?.dy ?? 0 }}
      transition={reduzir || arrasto ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 30 }}
      aria-label={`${t.nome}: ${ROTULO_VIVO[v].toLowerCase()}, ${n.dur} ${n.dur === 1 ? "dia" : "dias"}${dataIni ? ` a partir de ${dataCurta(dataIni)}` : ""}${critica ? ", no caminho crítico" : ""}${fasesTxt ? `. Fases: ${fasesTxt}` : ""}${mudou ? " (muda)" : ""}`}
      title={`${t.nome}
${ROTULO_VIVO[v]} · ${n.dur} ${n.dur === 1 ? "dia" : "dias"}${dataIni ? ` a partir de ${dataCurta(dataIni)}` : ""}${critica ? " · caminho crítico (sem folga)" : ""}${fasesTxt ? `
${fasesTxt.split("; ").join(String.fromCharCode(10))}` : ""}`}
      className={cn("absolute flex items-center gap-1 overflow-hidden rounded-lg px-2 text-left text-xs font-medium text-white shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
        mexe ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        sel && "ring-2 ring-foreground ring-offset-2 ring-offset-card", v === "atrasada" && "ring-2 ring-destructive ring-offset-1 ring-offset-card", mudou && "ring-2 ring-primary ring-offset-1 ring-offset-card")}
      style={{ top, height: alto, touchAction: "manipulation", zIndex: arrasto ? 20 : undefined, WebkitTouchCallout: premir ? "none" : undefined, userSelect: premir ? "none" : undefined,
        background: v === "parada" || v === "pausada" ? "repeating-linear-gradient(135deg,#64748b 0 6px,#94a3b8 6px 12px)" : (v === "em curso" || v === "hoje" || v === "atrasada") ? `color-mix(in srgb, ${fundo} 45%, transparent)` : v === "por começar" ? `color-mix(in srgb, ${fundo} 80%, white)` : fundo,
        ...mascaraDasFases(P, COL) }}>
      {(v === "em curso" || v === "hoje" || v === "atrasada") && <motion.span aria-hidden="true" className="absolute inset-y-0 left-0" style={{ background: fundo }} initial={reduzir ? false : { width: 0 }} animate={{ width: `${Math.round(feito * 100)}%` }} transition={{ duration: 0.6, ease: "easeOut" }} />}
      {I && <I className="relative h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      {/* na vista por técnico, uma barra de um dia é só para o nome (o caminho crítico fica na dica e no rótulo) */}
      {critica && !I && !(largo && n.dur < 2) && <Route className="relative h-3.5 w-3.5 shrink-0 opacity-90" aria-hidden="true" />}
      {!semTexto && <span lang="pt-PT" style={{ maxWidth: larguraDaPrimeira(P, COL) }} className={cn("relative drop-shadow-sm", largo ? "line-clamp-2 whitespace-normal hyphens-auto text-[11px] leading-tight" : "truncate")}>{P?.[0].nome || nomeNoPlano(p, t)}</span>}
      {!semTexto && <NomesDasFases partes={P} col={COL} />}
      {arrasto && passos !== 0 && <span className="relative ml-auto shrink-0 rounded bg-black/25 px-1 text-[10px] tabular-nums">{passos > 0 ? "+" : ""}{passos}</span>}
      {mexe && <span onPointerDown={(e) => pegar(e, "durar")} aria-hidden="true" className="absolute inset-y-0 right-0 w-3 cursor-ew-resize bg-white/0 hover:bg-white/30" />}
    </motion.button>
  );
}

/* ================================================================== «E se…?»: a pré-visualização */
function PreviaPlano({ ctx, d, previa, setPrevia, R, fora, dias, abrirOutra, ocup, abrirImprevisto }: {
  ctx: Ctx; d: Negocio; previa: Previa; setPrevia: (x: Previa | null) => void; R: Replano; fora: ConflitoFora[]; dias: Date[]; abrirOutra: (o: Negocio) => void; ocup: Map<string, Set<string>>;
  abrirImprevisto: (x: ImprevistoInicial) => void;
}) {
  const { A, run } = ctx;
  const reduzir = useReduzir();
  // o motivo por omissão segue o que acontece: espera por um técnico, só adianta, ou um atraso (sem motivo escolhido, fica «Pôr o plano em dia»)
  const [motivo, setMotivo] = useState<string>(previa.k === "atraso" ? "Imprevisto na obra" : previa.k === "restricao" ? "Técnico indisponível" : R.mudancas.some((m) => m.espera) ? "Técnico indisponível"
    : R.mudancas.length && R.mudancas.every((m) => m.tipo === "adiantada") ? "Mais rápido do que previsto" : "");
  const p0 = d.obra.plano!;
  // quem do mesmo ofício está livre para a tarefa que espera (a partir de quando podia começar sem esperar)
  const livresPara = (m: Replano["mudancas"][number]) => {
    const t = p0.tasks[m.ti], ini = Math.max(m.de.dia, p0.estado === "em curso" ? p0.dia : 0);
    return tecnicosDoOficio(t).filter((x) => x.id !== t.tec && motivoOcupado(x.id, { dia: ini, dur: m.para.dur, h: t.h }, p0, ocup) == null).slice(0, 2);
  };
  const [cliente, setCliente] = useState(true);
  const df = R.fimDepois - R.fimAntes;
  // 23/11: as tarefas do técnico com dias marcados que, mesmo replaneadas, caem num dia em que ele não pode
  const i0 = inicioDoPlano(p0), datasR = i0 ? diasDaObra(i0, R.fimDepois + 5, p0.trabalho) : [];
  const nc = previa.k === "restricao" && previa.dias ? naoCabem(R.plano, previa.tec, previa.dias, (k) => datasR[k] ?? null) : [];
  // a obra onde está o técnico por quem a tarefa espera (nos dias em que ela começaria pela ordem do plano)
  const esperaObra = (m: Replano["mudancas"][number]) => (m.espera ? obraQueOcupa(ctx.S, m.espera.tec, { dia: Math.min(m.de.dia, m.para.dia), dur: Math.abs(m.para.dia - m.de.dia) + m.para.dur }, R.plano, d.id) : null);
  const quando = (k: number) => (dias[k] ? dataCurta(dias[k]) : `dia ${k + 1}`);
  const aplicar = () => {
    if (previa.k === "ligar") run(() => A.ligarTarefas(d.id, previa.para, previa.de, previa.ligar, { motivo, cliente: cliente && R.mudancas.length > 0 }));
    else if (previa.k === "restricao") run(() => A.restricaoTecnico(d.id, previa.tec, previa.dias, { motivo: motivo || "Técnico indisponível", cliente: cliente && R.mudancas.length > 0 }));
    else run(() => A.replanearObra(d.id, { adiantar: previa.k === "replanear" && previa.adiantar, motivo, cliente, ...(previa.k === "atraso" ? { atraso: { ti: previa.ti, dias: previa.dias } } : {}) }));
    setPrevia(null);
  };
  return (
    <motion.section aria-label="Antes de aplicar" initial={reduzir ? false : { opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
      className="space-y-4 rounded-2xl border-2 border-primary/40 bg-primary/[0.03] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">E se…?</p>
          <h2 className="text-lg font-semibold">{previa.titulo}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {previa.k === "replanear" && (
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-input bg-card px-3 text-sm">
              <input type="checkbox" checked={previa.adiantar} onChange={(e) => setPrevia({ ...previa, adiantar: e.target.checked })} className="h-4 w-4 accent-[hsl(var(--primary))]" />Usar a folga para adiantar
            </label>
          )}
          {previa.k === "atraso" && (
            <span role="group" aria-label="Dias de atraso" className="inline-flex items-center rounded-full border border-input bg-card">
              <button type="button" aria-label="Menos um dia" disabled={previa.dias <= 1} onClick={() => setPrevia({ ...previa, dias: previa.dias - 1, titulo: previa.titulo.replace(/mais \d+ dias?/, `mais ${previa.dias - 1} ${previa.dias - 1 === 1 ? "dia" : "dias"}`) })} className="grid h-10 w-10 place-items-center rounded-full hover:bg-muted disabled:opacity-40"><Minus className="h-4 w-4" /></button>
              <span className="min-w-[4.5rem] text-center text-sm tabular-nums">+{previa.dias} {previa.dias === 1 ? "dia" : "dias"}</span>
              <button type="button" aria-label="Mais um dia" disabled={previa.dias >= 15} onClick={() => setPrevia({ ...previa, dias: previa.dias + 1, titulo: previa.titulo.replace(/mais \d+ dias?/, `mais ${previa.dias + 1} dias`) })} className="grid h-10 w-10 place-items-center rounded-full hover:bg-muted disabled:opacity-40"><Plus className="h-4 w-4" /></button>
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-card p-3 ring-1 ring-border">
          <p className="text-xs text-muted-foreground">A obra acaba</p>
          <p className="text-lg font-semibold tabular-nums">{quando(R.fimDepois - 1)}</p>
          <p className={cn("text-sm font-medium", df > 0 ? "text-destructive" : df < 0 ? "text-success" : "text-muted-foreground")}>{df === 0 ? "a mesma data" : df > 0 ? `+${dd(df)} (era ${quando(R.fimAntes - 1)})` : `${dd(-df)} mais cedo (era ${quando(R.fimAntes - 1)})`}</p>
        </div>
        <div className="rounded-xl bg-card p-3 ring-1 ring-border sm:col-span-2">
          <p className="text-xs text-muted-foreground">{R.mudancas.length ? `${R.mudancas.length} ${R.mudancas.length === 1 ? "tarefa muda" : "tarefas mudam"}` : "Nada a mudar"}</p>
          <ul className="mt-1 space-y-0.5 text-sm">
            {R.mudancas.slice(0, 6).map((m) => (
              <li key={m.ti} className="flex flex-wrap items-center gap-x-2">
                {m.tipo === "adiantada" ? <FastForward className="h-3.5 w-3.5 text-success" aria-hidden="true" /> : <TrendingUp className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />}
                <span className="font-medium" title={m.nome}>{nomeCurtoTarefa(m.nome)}</span>
                <span className="text-muted-foreground">{m.tipo === "prolongada" ? `${m.de.dur} → ${m.para.dur} dias` : `${quando(m.de.dia)} → ${quando(m.para.dia)}`}</span>
                {m.espera && <span className="text-amber-800 dark:text-amber-300">· espera pelo {primeiro(nomeTec(m.espera.tec))} ({m.espera.motivo === "noutra obra" && esperaObra(m) ? <>está na obra <button type="button" onClick={() => abrirOutra(esperaObra(m)!)} className="font-medium underline underline-offset-2 hover:no-underline">{esperaObra(m)!.nome}</button></> : m.espera.motivo.startsWith("só ") ? m.espera.motivo : `está ${m.espera.motivo}`})</span>}
                {m.espera && livresPara(m).map((x) => (
                  <button key={x.id} type="button" onClick={() => run(() => A.trocarTec(d.id, m.ti, x.id))}
                    className="inline-flex min-h-8 items-center gap-1 rounded-full border border-primary/40 bg-card px-2.5 text-sm font-medium text-primary hover:bg-primary/[0.06]">
                    <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />Passar para {primeiro(x.n)}, que está livre
                  </button>
                ))}
              </li>
            ))}
            {R.mudancas.length > 6 && <li className="text-muted-foreground">e mais {R.mudancas.length - 6}</li>}
          </ul>
        </div>
      </div>

      {/* 23/11: as tarefas do técnico que não cabem nos dias dele (vários dias seguidos): passar a outro do ofício */}
      {nc.length > 0 && previa.k === "restricao" && (
        <div role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <p className="font-medium">Não {nc.length === 1 ? "cabe" : "cabem"} só {previa.dias ? diasQuePode(previa.dias) : ""}:</p>
          <ul className="mt-1 space-y-1.5">
            {nc.map((ti) => {
              const t = p0.tasks[ti];
              return (
                <li key={ti} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span><b className="font-medium" title={t.nome}>{nomeNoPlano(d.obra.plano!, t)}</b> ({t.dur} {t.dur === 1 ? "dia" : "dias"} seguidos)</span>
                  {tecnicosDoOficio(t).filter((x) => x.id !== previa.tec && motivoOcupado(x.id, { dia: R.plano.tasks[ti].dia, dur: t.dur, h: t.h }, R.plano, ocup) == null).slice(0, 2).map((x) => (
                    <button key={x.id} type="button" onClick={() => run(() => A.trocarTec(d.id, ti, x.id))}
                      className="inline-flex min-h-8 items-center gap-1 rounded-full border border-primary/40 bg-card px-2.5 text-sm font-medium text-primary hover:bg-primary/[0.06]">
                      <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />Passar para {primeiro(x.n)}, que está livre
                    </button>
                  ))}
                </li>
              );
            })}
          </ul>
          <p className="mt-1.5 text-amber-800/90 dark:text-amber-200/80">Se aplicar na mesma, {nc.length === 1 ? "fica nos dias que o plano lhe dá" : "ficam nos dias que o plano lhes dá"}, fora dos dias dele.</p>
        </div>
      )}

      {/* o impacto nas outras obras dos mesmos técnicos */}
      <div className={cn("rounded-xl p-3 text-sm", fora.length ? "bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" : "bg-success/10 text-success")}>
        {fora.length ? (
          <>
            <p className="flex items-center gap-1.5 font-medium"><Users className="h-4 w-4" aria-hidden="true" />Nas outras obras</p>
            <ul className="mt-1 space-y-1">
              {fora.map((c, k) => (
                <li key={k}>{nomeTec(c.tec)} passa a coincidir com a obra{" "}
                  <button type="button" onClick={() => abrirOutra(c.obra)} className="inline-flex items-center gap-0.5 font-medium underline underline-offset-2 hover:no-underline">{c.obra.nome}<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /></button>
                  {" "}a {c.dias.slice(0, 3).map((x) => x.split("-").reverse().slice(0, 2).join("/")).join(", ")}{c.dias.length > 3 ? "…" : ""}. Passe a tarefa a outro técnico, ou mude a outra obra.
                </li>
              ))}
            </ul>
          </>
        ) : <p className="flex items-center gap-1.5"><Check className="h-4 w-4" aria-hidden="true" />{R.mudancas.some((m) => m.espera) ? "As outras obras não mudam: as tarefas desta esperam pelos técnicos." : "Não mexe nas outras obras: os técnicos continuam livres nos dias novos."}</p>}
      </div>

      {/* 12/11 (quem paga): o atraso numa tarefa pergunta quem paga (o cliente, um imprevisto, ou nós) */}
      {previa.k === "atraso" && R.mudancas.length > 0 && d.obra.plano?.estado === "em curso" ? (
        <PorqueAjuste ctx={ctx} d={d} aj={{ k: "atraso", ti: previa.ti, dias: previa.dias }} embutido fechar={() => setPrevia(null)} feito={() => setPrevia(null)} imprevisto={abrirImprevisto} />
      ) : <>
      {R.mudancas.length > 0 && (
        <div className="space-y-3">
          <div>
            <p className="text-sm font-medium">Porquê?</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {MOTIVOS_AJUSTE.map((m) => <button key={m} type="button" aria-pressed={motivo === m} onClick={() => setMotivo(m)} className={cn("min-h-10 rounded-full border px-3 text-sm", motivo === m ? "border-primary bg-primary text-primary-foreground" : "border-transparent bg-botao-suave hover:bg-botao-suave-hover")}>{m}</button>)}
            </div>
          </div>
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-[15px]"><input type="checkbox" checked={cliente} onChange={(e) => setCliente(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--primary))]" />Avisar o cliente no portal</label>
        </div>
      )}
      {/* 23/11 (Rúben: «clico no erro de replanear e não permite fazer nada»): sem nada a mudar, diz porquê e o que se pode fazer */}
      {!R.mudancas.length && previa.k === "ligar" && (
        <p role="status" className="rounded-xl bg-muted/60 px-4 py-3 text-[15px]"><b className="font-medium">As datas não mudam.</b> {previa.ligar ? "A ligação fica no plano: se a primeira atrasar, a outra espera." : "A ligação sai do plano; as datas ficam como estão."}</p>
      )}
      {!R.mudancas.length && previa.k === "restricao" && (
        <p role="status" className="rounded-xl bg-muted/60 px-4 py-3 text-[15px]"><b className="font-medium">As datas não mudam.</b> {previa.dias ? "Os dias ficam no plano: os próximos replaneamentos contam com eles." : "A restrição sai do plano; as datas ficam como estão."}</p>
      )}
      {!R.mudancas.length && previa.k !== "ligar" && previa.k !== "restricao" && (
        <p role="status" className="rounded-xl bg-muted/60 px-4 py-3 text-[15px]">
          <b className="font-medium">O plano já está em dia.</b> As tarefas começam o mais cedo possível e os técnicos têm horas livres nesses dias.
          {" "}Para mudar uma tarefa, arraste a barra no plano, ou abra-a para a passar a outro técnico.
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {R.mudancas.length || previa.k === "ligar" || previa.k === "restricao" ? <>
          <Button type="button" variant="ghost" size="lg" onClick={() => setPrevia(null)}>Cancelar</Button>
          <Button type="button" size="lg" onClick={aplicar}><Check className="mr-1.5 h-4 w-4" aria-hidden="true" />{previa.k === "ligar" ? (previa.ligar ? "Ligar e aplicar" : "Tirar e aplicar") : "Aplicar ao plano"}</Button>
        </> : <Button type="button" size="lg" variant="outline" onClick={() => setPrevia(null)}>Fechar</Button>}
      </div>
      </>}
    </motion.section>
  );
}

/* ================================================================== o imprevisto: o que se encontrou, o impacto e a proposta */
const OFICIOS = ["Canalização", "Eletricidade", "Revestimentos", "Carpintaria", "Pintura", "Demolições"];
const chip = (on: boolean) => cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-[15px] transition-colors", on ? "border-primary bg-primary text-primary-foreground" : "border-transparent bg-botao-suave hover:bg-botao-suave-hover");
const ENTRADA = "h-12 w-full rounded-xl border border-input bg-background px-3 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring";

function NovoImprevisto({ ctx, d, ti, inicial, ocup: _ocup, fechar, mostrar }: { ctx: Ctx; d: Negocio; ti?: number; inicial?: ImprevistoInicial; ocup: Map<string, Set<string>>; fechar: () => void; mostrar: (c: Plano | null) => void }) {
  const { S, A, run } = ctx;
  const p = d.obra.plano!;
  const afetaveis = tarefasAfetaveis(p);
  const [texto, setTexto] = useState("");
  const [onde, setOnde] = useState("");
  // 20/11 (auditoria, Lote 3): guardadas na base ao escolher (fica a referência); até 4 por imprevisto, dito no ecrã
  const F = useFotosAJuntar(d.id, 4), fotos = F.fotos;
  const [grav, setGrav] = useState<Gravidade>("atrasa");
  const [tarefas, setTarefas] = useState<number[]>(ti != null && afetaveis.includes(ti) ? [ti] : []);
  // 12/11 (quem paga): vindo do «Porquê?», já com os dias, as horas e o ofício da mudança
  const [dias, setDias] = useState(inicial?.dias ?? 1);
  const [custo, setCusto] = useState(false);
  const [horas, setHoras] = useState(inicial?.horas ?? 4);
  const [preco, setPreco] = useState<number | null>(null);
  const [oficio, setOficio] = useState(inicial && OFICIOS.includes(inicial.perfil) ? inicial.perfil : "Canalização");
  const input = useRef<HTMLInputElement>(null);
  const precoV = preco ?? precoSugeridoLivre(S, horas, oficio);
  const linha: LinhaAdenda | null = custo && horas > 0 ? { sid: "livre", n: texto.trim() ? texto.trim().replace(/^./, (c) => c.toUpperCase()) : "Trabalho do imprevisto", un: "vg", q: 1, pu: precoV, h: horas, perfil: oficio, livre: true, mats: [] } : null;
  // o impacto, ao vivo: no prazo (o plano numa cópia) e no valor (a adenda)
  const imp = useMemo(() => {
    const c: Plano = JSON.parse(JSON.stringify(p));
    let fimDepois = fimDe(p.tasks);
    if (grav === "atrasa" && tarefas.length) fimDepois = atrasar(c, tarefas, dias).fimDepois;
    const extra = linha ? diasAdenda([linha]) : 0;
    return { c, fimAntes: fimDe(p.tasks), fimDepois: fimDepois + (grav === "impede" ? extra : 0), extra, fora: grav === "atrasa" && tarefas.length ? conflitosNovos(S, d, c) : [] };
  }, [grav, tarefas.join(","), dias, linha?.h, p.tasks.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // o atraso no plano vivo, enquanto se escolhe
  useEffect(() => { mostrar(grav === "atrasa" && tarefas.length ? imp.c : null); }, [imp]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => mostrar(null), []); // eslint-disable-line react-hooks/exhaustive-deps
  const T = linha ? totaisLinhas([linha]) : null;
  const val = (() => { try { return valorContrato(d, S).total; } catch { return null; } })();
  const quando = (k: number) => { const x = dataDoDia(p, k); return x ? dataCurta(x) : `dia ${k + 1}`; };
  const falta = [!texto.trim() && "o que encontrou", !tarefas.length && "as tarefas afetadas", F.aGuardar > 0 && "acabar de guardar as fotografias"].filter(Boolean) as string[];
  const registar = () => run(() => {
    const id = A.registarImprevisto(d.id, { texto, onde, grav, tarefas, dias, fotos, ...(linha ? { custo: linha.pu } : {}) });
    // 12/11 (Rúben): a adenda fica por disparar no alerta em cima do Estúdio (não vai já ao cliente)
    if (id && linha) A.proporImprevisto(d.id, id, [], [{ n: linha.n, h: linha.h, preco: linha.pu, perfil: linha.perfil, mats: [] }], { enviar: false });
    fechar();
  });
  return (
    <div className="space-y-5 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Na obra</p>
          <h2 className="flex items-center gap-2 text-lg font-semibold"><AlertTriangle className="h-5 w-5 text-amber-700" aria-hidden="true" />Registar imprevisto</h2>
        </div>
        <Button type="button" variant="ghost" className="min-h-10" aria-label="Fechar" onClick={fechar}><X className="h-4 w-4" /></Button>
      </div>

      <label className="block space-y-1.5">
        <span className="text-[15px] font-medium">O que encontrou?</span>
        <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} placeholder="Ex.: cano de esgoto podre por baixo da base de duche" className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      </label>
      <label className="block space-y-1.5">
        <span className="text-[15px] font-medium">Onde? <span className="font-normal text-muted-foreground">(opcional)</span></span>
        <input value={onde} onChange={(e) => setOnde(e.target.value)} placeholder="Ex.: parede do fundo" className={ENTRADA} />
      </label>
      <div className="space-y-1.5">
        <p className="text-[15px] font-medium">Fotografias <span className="font-normal text-muted-foreground">({fotos.length} de 4)</span></p>
        <input ref={input} type="file" accept="image/*" multiple className="sr-only" aria-label="Fotografias do imprevisto" onChange={(e) => { void F.juntar(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        {/* 3/12 (Rúben: «permitir drag and drop imagens») */}
        <ZonaLargarFotos juntar={(L) => { void F.juntar(L); }} desligada={F.cheio}>
          <div className="flex flex-wrap items-center gap-2">
            {fotos.length > 0 && <Miniaturas fotos={fotos} tam="h-14 w-20" />}
            {fotos.length > 0 && <button type="button" onClick={F.descartar} className="min-h-11 px-2 text-sm text-muted-foreground hover:text-foreground">Tirar</button>}
            {!F.cheio && <Button type="button" variant="outline" className="min-h-11" onClick={() => input.current?.click()}><Camera className="mr-1.5 h-4 w-4" aria-hidden="true" />{fotos.length ? "Mais" : "Juntar"}</Button>}
          </div>
        </ZonaLargarFotos>
        <EstadoFotos aGuardar={F.aGuardar} erro={F.erro} />
      </div>

      <fieldset>
        <legend className="text-[15px] font-medium">Que efeito tem?</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {GRAVIDADES.map((g) => (
            <button key={g.k} type="button" aria-pressed={grav === g.k} onClick={() => setGrav(g.k)}
              className={cn("min-h-11 rounded-xl border p-3 text-left transition-colors", grav === g.k ? "border-primary bg-primary/[0.06] ring-1 ring-primary" : "border-input hover:border-foreground/40")}>
              <span className="block text-[15px] font-medium">{g.t}</span><span className="block text-sm text-muted-foreground">{g.sub}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="text-[15px] font-medium">Que tarefas afeta?</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {afetaveis.map((i) => {
            const on = tarefas.includes(i);
            return <button key={i} type="button" aria-pressed={on} onClick={() => setTarefas((L) => (on ? L.filter((x) => x !== i) : [...L, i]))} className={chip(on)}>{on && <Check className="h-4 w-4" aria-hidden="true" />}{p.tasks[i].nome}</button>;
          })}
        </div>
      </fieldset>
      {grav === "atrasa" && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[15px] font-medium">Atrasa</span>
          <span role="group" aria-label="Dias de atraso do imprevisto" className="inline-flex items-center rounded-lg border border-input">
            <button type="button" aria-label="Menos um dia" disabled={dias <= 1} onClick={() => setDias(dias - 1)} className="grid h-11 w-11 place-items-center hover:bg-muted disabled:opacity-40"><Minus className="h-4 w-4" /></button>
            <span className="min-w-[4.5rem] text-center text-[15px] tabular-nums">{dias} {dias === 1 ? "dia" : "dias"}</span>
            <button type="button" aria-label="Mais um dia" disabled={dias >= 15} onClick={() => setDias(dias + 1)} className="grid h-11 w-11 place-items-center hover:bg-muted disabled:opacity-40"><Plus className="h-4 w-4" /></button>
          </span>
        </div>
      )}

      <fieldset>
        <legend className="text-[15px] font-medium">Tem custo para o cliente?</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" aria-pressed={!custo} onClick={() => setCusto(false)} className={chip(!custo)}>Não, fica connosco</button>
          <button type="button" aria-pressed={custo} onClick={() => setCusto(true)} className={chip(custo)}>Sim, vai numa adenda</button>
        </div>
      </fieldset>
      {custo && (
        <div className="grid gap-3 sm:grid-cols-2">
          {/* 3/12 (Rúben: «com selecionar os minutos e horas com barra») */}
          <div className="space-y-1 sm:col-span-2"><span className="text-sm text-muted-foreground">Horas de trabalho (estimativa)</span><HorasComBarra h={horas} mudar={setHoras} nome="o imprevisto" /></div>
          <label className="block space-y-1"><span className="text-sm text-muted-foreground">Preço sem IVA (€)</span><input type="number" inputMode="decimal" min={0} step={1} value={precoV || ""} onChange={(e) => setPreco(Math.max(0, Number(e.target.value.replace(",", ".")) || 0))} className={ENTRADA} /></label>
          <div className="sm:col-span-2">
            <p className="text-sm text-muted-foreground">Ofício</p>
            <div className="mt-1.5 flex flex-wrap gap-2">{OFICIOS.map((o) => <button key={o} type="button" aria-pressed={oficio === o} onClick={() => setOficio(o)} className={chip(oficio === o)}>{o}</button>)}</div>
          </div>
        </div>
      )}

      {/* o impacto, antes de registar */}
      <section aria-label="O impacto" className="space-y-2 rounded-2xl bg-muted/50 p-4">
        <p className="text-sm font-semibold">O impacto</p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-xs text-muted-foreground">No prazo</p>
            <p className="text-[15px] font-semibold tabular-nums">{!tarefas.length ? "—" : grav === "impede" ? "Param até o cliente decidir" : imp.fimDepois === imp.fimAntes ? "Mantém-se" : `Acaba a ${quando(imp.fimDepois - 1)}`}</p>
            <p className="text-sm text-muted-foreground">{grav === "atrasa" && tarefas.length && imp.fimDepois !== imp.fimAntes ? `+${dd(imp.fimDepois - imp.fimAntes)} (era ${quando(imp.fimAntes - 1)})` : grav === "impede" && imp.extra ? `+${dd(imp.extra)} com o trabalho extra` : ""}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">No valor</p>
            <p className="text-[15px] font-semibold tabular-nums">{T ? `+${eur(T.total)} €` : "Sem custo para o cliente"}</p>
            <p className="text-sm text-muted-foreground">{T && val != null ? `${eur(val)} € → ${eur(val + T.total)} € com IVA` : T ? "com IVA" : ""}</p>
          </div>
        </div>
        {imp.fora.length > 0 && <p className="text-sm text-amber-800 dark:text-amber-300">{imp.fora.map((c) => `${nomeTec(c.tec)} passa a coincidir com a obra ${c.obra.nome}`).join(" · ")}.</p>}
        {T && <p className="text-sm text-muted-foreground">Vai ao cliente como adenda ao contrato: aceita e assina no portal; depois entra no plano.</p>}
      </section>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
        {falta.length > 0 && <p className="text-sm text-muted-foreground sm:mr-auto">Falta {falta.join(" e ")}.</p>}
        <Button type="button" variant="ghost" size="lg" onClick={fechar}>Cancelar</Button>
        <Button type="button" size="lg" disabled={falta.length > 0} onClick={registar}>{T ? "Registar e preparar a adenda" : "Registar o imprevisto"}</Button>
      </div>
    </div>
  );
}

/* ================================================================== o cartão que abre o Estúdio (no passo «Plano da obra») */
export function AbrirEstudioObra({ ctx, d }: { ctx: Ctx; d: Negocio }) {
  // 12/11: o Estúdio aberto vai para o endereço (?estudio=obra): o «voltar» do browser fecha-o em vez de sair do negócio
  const [aberto, setAberto] = usePainelUrl("estudio", "obra");
  const naPagina = useEstudioEmPagina(d.id);
  const p = d.obra.plano;
  if (!p || p.estado === "por aprovar") return null;
  const ocup = ocupacaoDosTecnicos(ctx.S, d.id);
  const A = alertasDaObra(d, ctx.S, ocup);
  const crit = A.filter((a) => a.nivel === "critico").length;
  const pct = Math.round(progresso(p) * 100);
  return (
    <>
      <div className="flex flex-col gap-3 rounded-2xl border border-primary/30 bg-primary/[0.04] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold">Estúdio da obra</p>
          <p className="text-sm text-muted-foreground">
            {p.estado === "aprovado" ? "O plano vivo, os materiais e arrancar a obra." : p.estado === "concluída" ? "A obra como correu: o plano, os imprevistos e o que mudou." : `${pct}% feito · ${A.length ? `${A.length} ${A.length === 1 ? "alerta" : "alertas"}${crit ? ` (${crit} ${crit === 1 ? "urgente" : "urgentes"})` : ""}` : "sem alertas"} · atrasos, adiantamentos e imprevistos num só sítio.`}
          </p>
        </div>
        <Button type="button" className="min-h-11 shrink-0" onClick={() => setAberto(true)}><HardHat className="mr-1.5 h-4 w-4" aria-hidden="true" />Abrir o estúdio</Button>
      </div>
      {/* 4/12: na página do negócio o Estúdio abre no lugar dela (EstudioEmPagina.tsx), não por cima */}
      {aberto && !naPagina && <EstudioObra ctx={ctx} d={d} fechar={(mexeu) => setAberto(false, mexeu ? { substituir: true } : undefined)} />}
    </>
  );
}
