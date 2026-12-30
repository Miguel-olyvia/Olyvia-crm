// BMG Services, o Mundo: o edifício do cliente em 3D, num ecrã só. Na ficha e no portal é uma janela viva para o edifício; em ecrã
// inteiro anda-se por ele; e quem pode, constrói e arruma no mesmo sítio, sem mudar de cena. Aqui só se mostra e se mexe: ler e
// gravar na base é com quem o usa (Edificio3D.tsx).
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Activity, Camera, Check, Eye, Hammer, Hourglass, Maximize2, Redo2, RotateCw, Save, Thermometer, TriangleAlert, Undo2, Volume2, VolumeX, Wrench, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DadosJuntar } from "../jogo/regrasAlteracoes";
import type { SaudeEdificio } from "../jogo/regrasSaude";
import { tocar, useSom } from "../jogo/som";
import { diaLisboa } from "../tarefas/regrasTarefas";
import { modeloPorId } from "../tresd/catalogo";
import type { IdFuncao } from "../tresd/catalogoMenus";
import { acabDaFace, alturasDoPiso, faceNoRaio, ladosDaSala, salaNoPonto, type FaceParede } from "../tresd/regrasAcabamentos";
import { categoriaRegistavel } from "../tresd/modeloDoAtivo";
import { eAMedida } from "../tresd/regrasAMedida";
import { ambienteDoEdificio, ambientesDoPiso, equipamentosPorSala, salasQueSubiram, type Falta } from "../tresd/regrasAmbiente";
import { colecao, fechadas, temaVisivel } from "../tresd/regrasColecao";
import {
  TELHADO_POR_OMISSAO, adicionarPiso, alvosDasLigacoes, alvosDosObjetos, ancoraDoItem, copiarPiso, encaixar, escolherItem, medidasDaSala, medidasDoVao, modeloDoAtivo, partesDoModelo, moverItem, mudarNomeDoPiso, nivelNovo, nomeDoPiso, pegadaDaLigacao, pegadaDoObjeto, pisoDaConstrucao, pisoVazio, pontasDaParede, paredeMaisProxima, removerPiso, rodar, construcaoDaPlanta,
  type AberturaC, type CaixaAlvo, type Construcao, type IdAcab, type IdChao, type ItemRef, type PisoC, type Rot, type TelhadoC,
} from "../tresd/regrasConstrucao";
import { avisoDePisosSoltos, contadores, juntarRecente, nivelAceitaEquipamento, pegadaDoAtivo, podeMexer, sitioLivrePerto, soMudouOPermitido, type NaMao, type Papel } from "../tresd/regrasConstrutor";
import { desafiosNovos, estadoDosDesafios, primeirosPassos, type EquipamentosDoPiso } from "../tresd/regrasDesafios";
import { gerarPlanta, type AtivoPlanta } from "../tresd/regrasPlanta";
import { CORES_OBJETO, corDaVariante, eHex, temCores, type IdCorObjeto } from "../tresd/regrasVariantes";
import { horaDeLisboa, momentoDoEdificio, progressoDaTarefa, queixasDoPiso } from "../tresd/regrasVivo";
import * as A from "./jogo/acoes";
import { coisasPorPiso, comecar, desfazer, duplicarEscolhido, fazer, fixosAoAbrir, mapaDoEdificio, mudou, ocupantesDe, porAtivo, pousar, refazer, rodarEscolhido, sitioDeEntrada, sitioDoAtivo, tirarEscolhido, type Fixos, type Historia, type Mapa, type Obra } from "./jogo/obra";
import { Bt, Coracoes, Escolha, FACE, FOCO, Mini, OutraCor } from "./hud/base";
import { Catalogo, Equipamentos } from "./hud/Catalogo";
import { comDedo, lembrar, poucoMovimento, prenderTab, useEcra } from "./hud/ecra";
import { Elevador } from "./hud/Elevador";
import { Etiquetas, type Etiq } from "./hud/Etiquetas";
import { Barra, FERRAMENTAS, PainelPintar, PainelSalas, PainelVaos, ferramentasDe, type Ferr, type OndePinta } from "./hud/Ferramentas";
import { BarraEscolha, FichaAtivo, FichaObjeto, FichaPiso, FichaSala } from "./hud/Fichas";
import { Foto } from "./hud/Foto";
import { OEdificio, type FaltaNaSala } from "./hud/OEdificio";
import { ligarGestos, type AoGesto } from "./motor/gestos";
import { Motor, type Paredes, type Risco, type VistaMundo } from "./motor/motor";

export interface PedidosPendentes { juntar: readonly (DadosJuntar & { pedidoId: string })[]; sair: ReadonlySet<string> }
/** Um técnico com check-in (ou que acabou há pouco). */
export interface TecnicoEmServico { tarefaId: string; /** Sem ativo (uma tarefa do edifício todo), fica à entrada. */ ativoId: string | null; nome: string; checkin: string | null; duracaoMin: number; concluida: boolean }
/** Um equipamento do desenho que ainda não é um ativo. */
export interface ObjetoTocado { id: string; nome: string; modelo: string; categoria: string; sala: string | null; piso: string }
export interface MundoProps {
  /** A tarefa de quem está a ver (o ecrã do técnico): ao entrar no edifício, a câmara vai ter com ele. */ seguirTarefaId?: string | null;
  nome: string; ativos: readonly AtivoPlanta[]; gravada: Construcao | null;
  papel: Papel; /** Se esta pessoa pode construir (equipa) ou arrumar (cliente). */ podeMudar: boolean;
  saude: SaudeEdificio | null; saudeALer: boolean; pedidos: PedidosPendentes | null; tecnicos: readonly TecnicoEmServico[];
  selecionadoId?: string | null; aoSelecionar?: (id: string | null) => void; /** O botão do cartão do ativo, fora do modo de construir. */ acao?: { rotulo: string; aoClicar: (id: string) => void } | null;
  /** Mostrar um pedido ou um ativo (muda o `n` para repetir). */ foco?: { tipo: "ativo" | "pedido"; id: string; n: number } | null;
  aviso?: string | null; semGuardar?: boolean; aGravar?: boolean;
  /** Chama-se ao começar a construir (para fixar a versão de partida). */ aoComecar?: () => void; /** Ao sair do modo de construir. */ aoAcabar?: () => void;
  aoGuardar: (c: Construcao, movidos: Readonly<Record<string, { x: number; z: number }>>) => Promise<boolean>;
  aoPedirEquipamento?: (d: DadosJuntar) => Promise<boolean>; aoPedirTirar?: (id: string) => Promise<boolean>;
  aoCriarAtivo?: (d: DadosJuntar) => Promise<boolean | string>; aoRetirarAtivo?: (id: string) => Promise<boolean>;
  /** Tocar num equipamento do desenho, fora do modo de construir: registá-lo como ativo ou pedir um técnico. */ aoRegistarObjeto?: (o: ObjetoTocado) => Promise<boolean>; aoPedirAjuda?: (o: ObjetoTocado) => void;
  aoErro?: (motivo: "webgl") => void;
  /** Sem a ficha do ativo por cima do 3D pequeno: quem o mostra já diz o que é (a tarefa do técnico). */ semFicha?: boolean;
  /** Dentro de uma janela (a pré-visualização): mexe-se logo com o dedo e não abre em ecrã inteiro. */ naJanela?: boolean;
}

type XZ = { x: number; z: number };
type Arrasto = { t: "coisa"; ref: ItemRef; mao: NaMao; dx: number; dz: number; rot: Rot; fim: { x: number; z: number; rot: Rot; cabe: boolean } | null } | { t: "sala" | "parede"; a: XZ; b: XZ } | { t: "mover"; ref: ItemRef; a: XZ; p: XZ; base: Obra } | { t: "mao" } | { t: "pintar"; base: Obra };
type PainelAberto = "edificio" | "piso" | "vista" | null;
const SEM_FIXOS: Fixos = {};
const DICAS: Record<Ferr, string> = { mao: "Toque para escolher. Arraste para mudar de sítio.", salas: "Arraste no chão para desenhar.", vaos: "Toque numa parede.", objetos: "Escolha uma peça e toque no chão.", equipamento: "Escolha o equipamento e o sítio.", escadas: "Toque no chão. Sobe para o piso de cima.", pintar: "Toque numa parede. Se tocar no chão, pinta a sala toda.", apagar: "Toque no que quer tirar." };

export default function Mundo(props: MundoProps) {
  const { nome, ativos, gravada, papel, podeMudar, saude, saudeALer, pedidos, tecnicos, selecionadoId, aoSelecionar, acao, foco, aviso, semGuardar, naJanela, semFicha } = props;
  const ecra = useEcra(), folha = ecra !== "largo", equipa = papel === "equipa", idT = useId();
  const [motor, setMotor] = useState<Motor | null>(null), [inteiro, setInteiro] = useState(false), [hist, setHist] = useState<Historia | null>(null), [previa, setPrevia] = useState<Obra | null>(null);
  const constroi = hist != null, [fixos, setFixos] = useState<Fixos>(SEM_FIXOS);
  const [nivel, setNivel] = useState(0), [vista, setVista] = useState<VistaMundo>(() => (poucoMovimento() ? "piso" : "fora")), [paredes, setParedes] = useState<Paredes>("corte"), [nomes, setNomes] = useState(() => lembrar.ler("nomes") !== "0");
  const [sel, setSel] = useState<ItemRef | null>(null), [ferr, setFerr] = useState<Ferr>("mao"), [mao, setMao] = useState<NaMao | null>(null), [rot, setRot] = useState<Rot>(0), [equipNovo, setEquipNovo] = useState<{ modelo: string; nome: string; forma: string } | null>(null);
  const [traco, setTraco] = useState<"sala" | "parede">("sala"), [pronta, setPronta] = useState<string | null>("escritorio"), [vao, setVao] = useState<{ tipo: "porta" | "janela"; estilo: string }>({ tipo: "porta", estilo: "madeira" }), [onde, setOnde] = useState<OndePinta>("paredes"), [acab, setAcab] = useState<IdAcab>("azul"), [chao, setChao] = useState<IdChao>("madeira");
  const [funcao, setFuncao] = useState<{ funcao?: IdFuncao; forma?: string; n: number }>({ n: 0 }), [painel, setPainel] = useState<PainelAberto>(null), [catAberto, setCatAberto] = useState(true), [recentes, setRecentes] = useState<readonly string[]>([]);
  const [medida, setMedida] = useState<{ x: number; z: number; t: string } | null>(null), [recado, setRecado] = useState<{ t: string; mau: boolean; n: number } | null>(null), [aSair, setASair] = useState(false), [tirar, setTirar] = useState<string | null>(null), [aTratar, setATratar] = useState(false), [foto, setFoto] = useState(false), [horaMao, setHoraMao] = useState<number | null>(null), [agora, setAgora] = useState(() => new Date()), [som, setSom] = useSom();

  // ------------------------------------------------------------------------------------------------ o edifício
  // o que se acabou de guardar mostra-se logo, até a base o devolver
  const [recente, setRecente] = useState<{ o: Obra; de: Construcao | null } | null>(null);
  const base = useMemo<Obra>(() => (recente && recente.de === gravada ? recente.o : { c: gravada ?? construcaoDaPlanta(gerarPlanta(ativos), ativos), mov: {} }), [recente, gravada, ativos]);
  const obra = previa ?? hist?.agora ?? base, mapa = useMemo(() => mapaDoEdificio(obra, ativos, fixos), [obra, ativos, fixos]), c = mapa.construcao;
  const piso = pisoDaConstrucao(c, nivel) ?? c.pisos[0] ?? pisoVazio(0), problemas = useMemo(() => new Set([...mapa.equip.values()].filter((e) => saude?.barras[e.id]?.problema || e.ativo.estado === "avaria" || e.ativo.estado === "reparacao").map((e) => e.id)), [mapa, saude]);
  const eq = useCallback<EquipamentosDoPiso>((p) => equipamentosPorSala(p, [...mapa.equip.values()].filter((e) => e.nivel === p.nivel).map((e) => ({ id: e.id, forma: e.forma as never, espacoId: e.ativo.espaco_id, x: e.x, z: e.z }))), [mapa]);
  const ambs = useMemo(() => ambientesDoPiso(piso, eq(piso)), [piso, eq]);
  const coisas = useMemo(() => { const m = coisasPorPiso(mapa, pedidos?.sair); pedidos?.juntar.forEach((d) => m.get(d.nivel)?.push({ id: `pedido:${d.pedidoId}`, modelo: (d.modelo && modeloPorId(d.modelo)?.id) || modeloDoAtivo(d.forma)?.id || "caixa", x: d.x, z: d.z, rot: d.rot, espera: true })); return m; }, [mapa, pedidos]);
  const ocupantes = useMemo(() => new Map(c.pisos.map((p) => [p.nivel, ocupantesDe(mapa, p.nivel)])), [c, mapa]);
  const momento = useMemo(() => momentoDoEdificio(agora), [agora]), hora = horaMao ?? (constroi ? Math.min(16, Math.max(9.5, horaDeLisboa(agora).h)) : horaDeLisboa(agora).h), hoje = useMemo(() => diaLisboa(agora), [agora]);
  const col = useMemo(() => colecao({ conquistas: saude?.conquistas ?? [], estrelas: saude?.estrelas ?? 0, hoje }), [saude, hoje]), presos = useMemo(() => fechadas(col.pecas, "padrao"), [col]), telhasPresas = useMemo(() => fechadas(col.pecas, "telha"), [col]), tema = temaVisivel(c.tema, hoje);
  useEffect(() => { const i = window.setInterval(() => setAgora(new Date()), 30_000); return () => window.clearInterval(i); }, []);

  // ------------------------------------------------------------------------------------------------ a janela: na página ou em ecrã inteiro
  // a casa do Mundo é sempre o mesmo elemento: muda de sítio (da página para o ecrã inteiro) sem deitar fora a cena
  const [casa] = useState(() => { const d = document.createElement("div"); d.className = "h-full w-full"; return d; }), lugar = useRef<HTMLDivElement>(null), raiz = useRef<HTMLDivElement>(null), palco = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const pai = inteiro ? document.body : lugar.current; if (!pai) return;
    const foco0 = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    casa.className = inteiro ? "fixed inset-0 z-[620]" : "isolate h-full w-full"; pai.appendChild(casa);
    if (!inteiro) return () => { casa.remove(); };
    const antes = document.body.style.overflow; document.body.style.overflow = "hidden"; raiz.current?.focus({ preventScroll: true });
    return () => { document.body.style.overflow = antes; casa.remove(); window.setTimeout(() => { if (foco0?.isConnected) foco0.focus({ preventScroll: true }); }, 0); };
  }, [inteiro, casa]);
  const erroRef = useRef(props.aoErro); erroRef.current = props.aoErro;
  useEffect(() => {
    if (!palco.current) return; let m: Motor;
    try { m = new Motor(palco.current, { calmo: poucoMovimento(), aoErro: () => erroRef.current?.("webgl") }); } catch (e) { console.warn("BMG 3D: o motor não arrancou.", e); erroRef.current?.("webgl"); return; }
    setMotor(m); return () => { setMotor(null); m.largar(); };
  }, []);

  useEffect(() => { motor?.definir({ construcao: c, nivel: piso.nivel, vista, paredes, coisas, ocupantes, hora, ocupacao: constroi || horaMao != null ? 1 : momento.ocupacao === "cheio" ? 1 : momento.ocupacao === "almoco" ? 0.4 : 0, semente: nome, tema }); }, [motor, c, piso.nivel, vista, paredes, coisas, ocupantes, hora, constroi, horaMao, momento.ocupacao, nome, tema]);
  // os técnicos em serviço, ao pé do equipamento
  const servicos = useMemo(() => { let semSitio = 0; return tecnicos.flatMap((t) => { const e = (t.ativoId ? sitioDoAtivo(mapa, t.ativoId) : undefined) ?? sitioDeEntrada(mapa.construcao, semSitio++); return e ? [{ ...t, nivel: e.nivel, x: e.x, z: e.z, progresso: progressoDaTarefa(t.checkin, t.duracaoMin, agora, t.concluida) }] : []; }); }, [tecnicos, mapa, agora]);
  const chaveT = servicos.map((t) => `${t.tarefaId}:${t.nivel}:${t.x}:${t.z}`).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { motor?.definirTecnicos(servicos.map((t) => ({ id: t.tarefaId, nivel: t.nivel, x: t.x, z: t.z }))); }, [motor, chaveT]);
  // com a folha aberta sobra pouco ecrã: o que se escolheu vem para o meio
  useEffect(() => {
    if (!motor || !folha || !inteiro || vista !== "piso") return; const r = sel?.tipo === "sala" ? piso.salas.find((x) => x.id === sel.id) : null, e = sel?.tipo === "ativo" ? sitioDoAtivo(mapa, sel.id) : !constroi && sel?.tipo === "objeto" ? piso.objetos.find((o) => o.id === sel.id) : null;
    if (r) motor.camara.ir({ x: r.x + r.larg / 2, z: r.z + r.prof / 2 }); else if (e) motor.camara.ir({ x: e.x, z: e.z }); else return; motor.pedir();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [motor, folha, inteiro, sel?.id]);
  const acabados = useRef<Set<string> | null>(null);
  useEffect(() => { const f = new Set(tecnicos.filter((t) => t.concluida).map((t) => t.tarefaId)), a = acabados.current; acabados.current = f; if (a) servicos.forEach((t) => { if (f.has(t.tarefaId) && !a.has(t.tarefaId)) { motor?.festejar(t.x, t.z); tocar("tarefa"); } }); }, [tecnicos, servicos, motor]);

  // a primeira vista: o edifício por fora, e o telhado levanta-se para o piso que interessa
  const abriu = useRef(false), noInicio = useRef({ sel: selecionadoId, serv: servicos, mapa }); if (!abriu.current) noInicio.current = { sel: selecionadoId, serv: servicos, mapa };
  useEffect(() => {
    if (!motor || abriu.current) return; motor.enquadrar({ az: 0.72, ja: true });
    const t = window.setTimeout(() => { if (abriu.current) return; /* já foi a um sítio pedido de fora */ abriu.current = true; const n = noInicio.current, e = n.sel ? sitioDoAtivo(n.mapa, n.sel) : null, ns = [...new Set(n.serv.map((s) => s.nivel))]; setNivel(e?.nivel ?? (ns.length === 1 ? ns[0]! : pisoDaConstrucao(c, 0) ? 0 : c.pisos[0]?.nivel ?? 0)); setVista("piso"); }, poucoMovimento() ? 0 : 1100);
    return () => window.clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [motor]);
  const vistaAntes = useRef(vista);
  useEffect(() => { if (!motor || !abriu.current) return; if (vista === "piso" && vistaAntes.current === "piso") motor.acompanharAndar(); else motor.enquadrar(); vistaAntes.current = vista; }, [motor, nivel, vista]);

  // o que os painéis tapam: a vista desvia-se para o que sobra
  const temLado = !folha && inteiro && (painel === "edificio" || painel === "piso" || (sel?.tipo === "ativo") || (!constroi && sel?.tipo === "objeto") || (constroi && (ferr === "salas" || ferr === "vaos" || ferr === "pintar" || ferr === "equipamento" || ferr === "objetos" || sel?.tipo === "sala")));
  const temFolha = folha && inteiro && (painel === "edificio" || painel === "piso" || sel?.tipo === "ativo" || (!constroi && sel?.tipo === "objeto") || sel?.tipo === "sala" || (constroi && catAberto && ferr !== "mao" && ferr !== "apagar" && ferr !== "escadas"));
  useEffect(() => { if (!motor) return; motor.camara.margem = inteiro ? { esq: 56, dir: temLado ? 348 : 0, cima: 56, baixo: temFolha ? window.innerHeight * 0.44 : constroi ? 70 : 0 } : { esq: 40, dir: 0, cima: 40, baixo: 0 }; motor.pedir(); }, [motor, inteiro, temLado, temFolha, constroi]);
  useEffect(() => { if (!motor || !abriu.current) return; const t = window.setTimeout(() => motor.enquadrar(), 60); return () => window.clearTimeout(t); }, [motor, inteiro]);

  // ------------------------------------------------------------------------------------------------ dizer e fazer
  const dizer = useCallback((t: string, mau = false) => { setRecado((r) => ({ t, mau, n: (r?.n ?? 0) + 1 })); if (mau) tocar("erro"); }, []);
  useEffect(() => { if (!recado) return; const t = window.setTimeout(() => setRecado(null), recado.mau ? 4200 : 3000); return () => window.clearTimeout(t); }, [recado]);
  const hr = useRef(hist); hr.current = hist;
  const por = (h: Historia) => { hr.current = h; setHist(h); };
  /** A obra passa a ser esta (e pode anular-se). */
  const mudar = (o: Obra) => { const h = hr.current; if (h) por(fazer(h, o)); };
  const mapaDe = (o: Obra): Mapa => (o === obra ? mapa : mapaDoEdificio(o, ativos, fixos));
  const largar = () => { setMao(null); setEquipNovo(null); setMedida(null); motor?.fantasma(null); };
  const escolher = (r: ItemRef | null) => { setSel(r); setTirar(null); if (r?.tipo === "ativo" || sel?.tipo === "ativo" || !r) aoSelecionar?.(r?.tipo === "ativo" ? r.id : null); };
  const usar = (f: Ferr) => { tocar("escolher"); largar(); setPainel(null); setFerr(f); setCatAberto(true); if (f !== "mao" && sel?.tipo !== "sala") escolher(null); else if (f !== "mao") setSel(null); if (vista !== "piso") setVista("piso"); if (f === "escadas") setMao({ tipo: "ligacao", qual: "escada" }); };
  const irPara = (n: number) => { if (n === nivel && vista === "piso") return; tocar("piso"); if (sel && sel.tipo !== "ativo") setSel(null); setNivel(n); setVista("piso"); if (painel === "piso") setPainel(null); };
  const comecarObra = () => {
    props.aoComecar?.(); const m = mapaDoEdificio(base, ativos); setFixos(fixosAoAbrir(m)); por(comecar({ c: m.construcao, mov: {} })); partida.current = m.construcao;
    setInteiro(true); setFerr("mao"); setPainel(null); setVista("piso"); if (!pisoDaConstrucao(m.construcao, nivel)) setNivel(m.construcao.pisos[0]?.nivel ?? 0); tocar("escolher");
  };
  const partida = useRef<Construcao | null>(null);
  const fecharObra = () => { props.aoAcabar?.(); setHist(null); hr.current = null; setPrevia(null); setFixos(SEM_FIXOS); setASair(false); largar(); setFerr("mao"); setSel(null); setPainel(null); setInteiro(false); setHoraMao(null); setFoto(false); };
  const sair = () => { if (hist && mudou(hist)) setASair(true); else if (hist) fecharObra(); else { setInteiro(false); setPainel(null); setFoto(false); } };
  const aGuardar = useRef(false);
  const guardar = async (): Promise<boolean> => {
    const h = hr.current; if (!h || semGuardar || aGuardar.current) return false;
    if (!equipa && partida.current && !soMudouOPermitido(partida.current, h.agora.c)) { dizer("A estrutura do edifício mudou e não pode: nada foi guardado.", true); return false; }
    aGuardar.current = true;
    try { const ok = await props.aoGuardar(h.agora.c, { ...fixos, ...h.agora.mov }); if (ok) { setRecente({ o: h.agora, de: gravada }); por(hr.current && hr.current !== h ? { ...hr.current, guardada: h.agora } : comecar(h.agora)); tocar("guardar"); dizer("Guardado."); } return ok; } finally { aGuardar.current = false; }
  };

  // as festas: um desafio cumprido, uma sala que ganhou corações
  const estado = useMemo(() => estadoDosDesafios(hist?.agora.c ?? base.c, eq), [hist?.agora.c, base.c, eq]), antesD = useRef<readonly string[] | null>(null), antesA = useRef<{ nivel: number; m: Map<string, number> } | null>(null);
  useEffect(() => {
    if (!constroi || previa) { if (!constroi) { antesD.current = null; antesA.current = null; } return; }
    const n = antesD.current ? desafiosNovos(antesD.current, estado.feitos) : [], agoraA = new Map([...ambs].map(([k, v]) => [k, v.estrelas])), sub = antesA.current?.nivel === piso.nivel ? salasQueSubiram(antesA.current.m, agoraA) : [];
    antesD.current = [...new Set([...(antesD.current ?? []), ...estado.feitos])]; antesA.current = { nivel: piso.nivel, m: agoraA };
    const s = sub.find((x) => x[2] >= 3), sala = piso.salas.find((q) => q.id === (s?.[0] ?? sel?.id)), meio = sala ? { x: sala.x + sala.larg / 2, z: sala.z + sala.prof / 2 } : null;
    if (n[0]) { tocar("conquista"); dizer(`Desafio cumprido: ${n[0].nome}. Mais ${n[0].pontos} pontos.`); if (meio) motor?.festejar(meio.x, meio.z); } else if (s?.[2] === 5 && meio) { tocar("conquista"); motor?.festejar(meio.x, meio.z); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado, ambs, constroi, previa]);

  // ------------------------------------------------------------------------------------------------ a mão
  const riscoDe = (r: ItemRef | null, m: Mapa): Risco[] => {
    if (!r) return []; const p = pisoDaConstrucao(m.construcao, nivel); if (!p) return [];
    const emCima = (modelo?: string) => { const y = modelo ? modeloPorId(modelo)?.elev ?? 0 : 0; return y > 0.3 ? y : 0; };
    const cx = (x: number, z: number, l: number, q: number, y = 0): Risco[] => [{ id: "sel", x0: x - l / 2, x1: x + l / 2, z0: z - q / 2, z1: z + q / 2, cor: "azul", cheio: 0.14, y }];
    if (r.tipo === "objeto") { const o = p.objetos.find((x) => x.id === r.id); if (!o) return []; const f = pegadaDoObjeto(o); return cx(o.x, o.z, f.larg + 0.12, f.prof + 0.12, emCima(o.modelo)); }
    if (r.tipo === "ativo") { const q = m.espacos.get(r.id); if (q) return q.nivel === nivel ? cx(q.x, q.z, q.larg, q.prof) : []; const e = m.equip.get(r.id); if (!e || e.nivel !== nivel) return []; const f = pegadaDoAtivo(e.forma, e.larg, e.prof, e.rot, e.modelo); return cx(e.x, e.z, f.larg + 0.16, f.prof + 0.16, emCima(e.modelo)); }
    if (r.tipo === "sala") { const s = p.salas.find((x) => x.id === r.id); return s ? [{ id: "sel", x0: s.x, z0: s.z, x1: s.x + s.larg, z1: s.z + s.prof, cor: "azul", cheio: 0.07, cotas: constroi }] : []; }
    if (r.tipo === "ligacao") { const l = p.ligacoes.find((x) => x.id === r.id); return l ? [{ id: "sel", ...pegadaDaLigacao(l), cor: "azul", cheio: 0.12 }] : []; }
    if (r.tipo === "parede") { const w = p.paredes.find((x) => x.id === r.id); return w ? [{ id: "sel", x0: w.x1, z0: w.z1, x1: w.x2, z1: w.z2, cor: "azul", muro: 0.7 }] : []; }
    const a = p.aberturas.find((x) => x.id === r.id); return a ? riscoDoVao(p, a) : [];
  };
  const riscoDoVao = (p: PisoC, a: Pick<AberturaC, "tipo" | "x" | "z" | "larg" | "base" | "topo">, cor: Risco["cor"] = "azul"): Risco[] => { const w = paredeMaisProxima(p, a.x, a.z, 0.3), l = medidasDoVao(a).larg / 2, dx = w ? (w.seg.x2 - w.seg.x1) / w.comp : 1, dz = w ? (w.seg.z2 - w.seg.z1) / w.comp : 0; return [{ id: "vao", x0: a.x - dx * l, z0: a.z - dz * l, x1: a.x + dx * l, z1: a.z + dz * l, cor, muro: a.tipo === "porta" ? 2.1 : 1.6 }]; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (motor && !arr.current && !mao) motor.riscar(vista === "piso" ? riscoDe(sel, mapa) : []); }, [motor, sel, mapa, nivel, vista, mao, constroi, ferr]);
  useEffect(() => { motor?.verGrelha(constroi && vista === "piso" && (ferr === "salas" || ferr === "escadas" || ferr === "objetos" && !!mao)); }, [motor, constroi, vista, ferr, mao]);

  const arr = useRef<Arrasto | null>(null), maoEm = useRef<XZ | null>(null);
  /** Mostra o que está na mão neste ponto. Devolve onde fica e se cabe. */
  const mostrar = (m: NaMao, x: number, z: number, r: Rot, eu?: ItemRef) => {
    const { pouso } = pousar(mapa, nivel, m, x, z, r, eu), f = pouso.cabe ? pouso : { ...pouso, x, z };
    if (m.tipo === "ligacao") { motor?.riscar([{ id: "m", ...pegadaDaLigacao({ tipo: m.qual, x: f.x, z: f.z, rot: f.rot }), cor: pouso.cabe ? "verde" : "vermelho", cheio: 0.3, muro: 1 }]); return pouso; }
    const g = pegadaDoObjeto({ modelo: m.modelo, rot: f.rot });
    motor?.fantasma({ tipo: "coisa", modelo: m.modelo, cor: m.tipo === "objeto" ? m.cor ?? null : null, x: f.x, z: f.z, rot: f.rot, cabe: pouso.cabe, larg: g.larg, prof: g.prof, alt: g.alt });
    motor?.riscar([{ id: "m", x0: f.x - g.larg / 2, x1: f.x + g.larg / 2, z0: f.z - g.prof / 2, z1: f.z + g.prof / 2, cor: pouso.cabe ? "verde" : "vermelho", cheio: 0.22 }]); return pouso;
  };
  /** Pega numa peça nova: aparece já num sítio livre (na sala escolhida, ou a meio do que se vê). */
  const pegar = (m: NaMao, r: Rot = rot) => {
    setMao(m); const s = sel?.tipo === "sala" ? piso.salas.find((q) => q.id === sel.id) : null, alvo = s ? { x: s.x + s.larg / 2, z: s.z + s.prof / 2 } : motor ? { x: motor.camara.q.alvo.x, z: motor.camara.q.alvo.z } : { x: 0, z: 0 };
    const l = sitioLivrePerto(piso, m, alvo.x, alvo.z, r, ocupantesDe(mapa, nivel)) ?? alvo; maoEm.current = l; mostrar(m, l.x, l.z, r);
  };
  const deixarCair = async (x: number, z: number) => {
    const m = mao; if (!m || aTratar || !hr.current) return;
    const o = hr.current.agora, r = A.pousarNaObra(o, mapaDe(o), nivel, m, x, z, rot); if ("erro" in r) { dizer(r.erro, true); return; }
    if (m.tipo === "equipamento") {
      if (!equipNovo) return; const d: DadosJuntar = { nome: equipNovo.nome, forma: equipNovo.forma, modelo: equipNovo.modelo, nivel, ...r.onde }; setATratar(true);
      try { const ok = equipa ? await props.aoCriarAtivo?.(d) : await props.aoPedirEquipamento?.(d); if (ok) { if (typeof ok === "string" && r.onde.rot && hr.current) { const a = hr.current.agora; mudar({ ...a, c: { ...a.c, rotacoes: { ...a.c.rotacoes, [ok]: r.onde.rot } } }); } tocar("pousar"); motor?.poeira(r.onde.x, r.onde.z, 1, 1); largar(); setFerr("mao"); dizer(equipa ? `${d.nome} já está na lista de ativos.` : `Pedido feito. ${d.nome} fica à espera da BMG.`); } else tocar("erro"); } finally { setATratar(false); }
      return;
    }
    mudar(r.obra); tocar("pousar"); const g = m.tipo === "objeto" ? pegadaDoObjeto({ modelo: m.modelo, rot: r.onde.rot }) : { larg: 1.5, prof: 2 }; motor?.poeira(r.onde.x, r.onde.z, g.larg, g.prof); if (r.diz) dizer(r.diz);
    if (m.tipo === "ligacao" || comDedo()) { largar(); setFerr("mao"); if (r.novo) setSel(r.novo); } else motor?.fantasma(null);
  };
  /** O objeto escolhido fora do modo de construir. O cliente não regista as peças à medida: a base dele não guarda o aspeto delas, e no 3D mudavam de forma. */
  const objetoRegistavel = (id: string): (ObjetoTocado & { x: number; z: number; rot: Rot }) | null => {
    if (constroi || (!props.aoRegistarObjeto && !props.aoPedirAjuda)) return null; const o = piso.objetos.find((k) => k.id === id), m = o ? modeloPorId(o.modelo) : undefined, categoria = o ? categoriaRegistavel(o.modelo) : null;
    return o && m && categoria ? { id, nome: m.nome, modelo: o.modelo, categoria, sala: salaNoPonto(piso, o.x, o.z)?.nome || null, piso: nomeDoPiso(piso), x: o.x, z: o.z, rot: o.rot } : null;
  };
  const oQueEsta = (x: number, y: number): ItemRef | null => {
    if (!motor) return null; const al: CaixaAlvo[] = [...alvosDosObjetos(piso), ...alvosDasLigacoes(piso)];
    mapa.equip.forEach((e) => { if (e.nivel !== nivel) return; const f = pegadaDoAtivo(e.forma, e.larg, e.prof, e.rot, e.modelo), md = modeloPorId(e.modelo), y0 = md?.elev ?? 0; al.push({ ref: { tipo: "ativo", id: e.id }, x: e.x, z: e.z, larg: Math.max(0.5, f.larg), prof: Math.max(0.5, f.prof), alt: Math.max(0.5, (md?.alt ?? e.alt) - y0), y: y0, partes: partesDoModelo(e.modelo, e.x, e.z, e.rot ?? 0) }); });
    return escolherItem(piso, al, motor.raio(x, y));
  };
  const faceEm = (x: number, y: number): FaceParede | null => { if (!motor) return null; const d = motor.camara.direcao; return faceNoRaio(piso, motor.raio(x, y), alturasDoPiso(piso, paredes === "altas" ? null : { dx: d.x, dz: d.z }, 2.8, paredes === "baixas" ? 0.18 : 0.62)); };
  const riscoDaFace = (f: FaceParede): Risco[] => { const l = f.tipo === "sala" ? ladosDaSala(piso.salas.find((s) => s.id === f.salaId)!)[f.lado]! : piso.paredes.find((w) => w.id === f.paredeId)!; return [{ id: "face", x0: l.x1, z0: l.z1, x1: l.x2, z1: l.z2, cor: "azul", muro: 0.5 }]; };
  const pintarEm = (x: number, y: number, b: Obra): Obra => {
    if (!motor) return b; const q = motor.noChao(x, y), s = q ? salaNoPonto(piso, q.x, q.z) : null;
    if (onde === "chao") return s ? A.chaoDe(b, nivel, s.id, chao) : b;
    const f = faceEm(x, y); if (f) return acabDaFace(piso, f, c.fachada) === acab ? b : A.pintar(b, nivel, f, acab); return s ? A.pintarSala(b, nivel, s.id, acab) : b;
  };
  const apagar = (r: ItemRef) => {
    const o = hr.current?.agora; if (!o) return;
    if (r.tipo === "ativo") { escolher(r); setFerr("mao"); setTirar(r.id); return; }
    if (!podeMexer(papel, r, "apagar")) { dizer("Só a equipa da BMG muda a estrutura.", true); return; }
    mudar(tirarEscolhido(o, nivel, r)); tocar("apagar"); if (sel?.id === r.id) setSel(null);
  };
  const rodarAgora = () => {
    if (mao) { const r = rodar(rot); setRot(r); tocar("rodar"); if (maoEm.current) mostrar(mao, maoEm.current.x, maoEm.current.z, r); return; }
    const o = hr.current?.agora; if (!o || !sel || !podeMexer(papel, sel, "rodar")) return; const r = rodarEscolhido(o, mapaDe(o), nivel, sel); if ("erro" in r) dizer(r.erro, true); else { mudar(r.obra); tocar("rodar"); }
  };
  const duplicar = () => { const o = hr.current?.agora; if (!o || sel?.tipo !== "objeto") return; const r = duplicarEscolhido(o, mapaDe(o), nivel, sel.id); if ("erro" in r) dizer(r.erro, true); else { mudar(r.obra); setSel({ tipo: "objeto", id: r.id }); tocar("pousar"); } };

  // ------------------------------------------------------------------------------------------------ os gestos
  const gestos: AoGesto = {
    roda: () => inteiro || dentro.current,
    toque: (x, y, tipo) => {
      if (!motor) return; dentro.current = true;
      if (painel === "vista") setPainel(null);
      if (vista !== "piso") { const n = motor.andarNoRaio(x, y); if (n != null) irPara(n); return; }
      const q = motor.noChao(x, y);
      if (!constroi) { const r = oQueEsta(x, y), serve = r?.tipo === "ativo" || (r?.tipo === "objeto" && !!objetoRegistavel(r.id)); if (serve) { escolher(r); tocar("escolher"); return; }
        // o chão de uma sala que é um ativo: escolhe-se a sala (para mandar limpar, ou pedir ajuda)
        const s = q ? salaNoPonto(piso, q.x, q.z) : null, e = s?.ativoId && acao ? mapa.espacos.get(s.ativoId) : undefined; if (e && sel?.id !== e.id) { escolher({ tipo: "ativo", id: e.id }); tocar("escolher"); } else escolher(null); return; }
      if (mao) { if (q) { maoEm.current = q; if (tipo === "mouse") void deixarCair(q.x, q.z); else mostrar(mao, q.x, q.z, rot); } return; }
      if (ferr === "vaos" && q) { const o = hist.agora, r = A.abrirVao(o, nivel, vao.tipo, q.x, q.z, vao.estilo); if ("erro" in r) dizer(r.erro, true); else { mudar(r.obra); tocar("pousar"); const a = pisoDaConstrucao(r.obra.c, nivel)!.aberturas.slice(-1)[0]!; motor.poeira(a.x, a.z, 0.9, 0.3); } return; }
      if (ferr === "pintar") { const n = pintarEm(x, y, hist.agora); if (n !== hist.agora) { mudar(n); tocar("desenhar"); if (q) motor.poeira(q.x, q.z, 0.8, 0.8); } return; }
      const r = oQueEsta(x, y);
      if (ferr === "apagar") { if (r) apagar(r); return; }
      if (r && sel?.id === r.id && (r.tipo === "objeto" || r.tipo === "ativo" || r.tipo === "ligacao")) { rodarAgora(); return; }
      if (r) tocar("escolher"); if (ferr !== "mao" && ferr !== "salas") setFerr("mao"); if (r && ferr === "salas") setFerr("mao"); setPainel(null); escolher(r);
    },
    outro: () => { if (constroi) rodarAgora(); },
    pairar: (x, y) => {
      if (!motor || !constroi || vista !== "piso" || arr.current) return; const q = motor.noChao(x, y); if (!q) return;
      if (mao) { maoEm.current = q; if (!aTratar) mostrar(mao, q.x, q.z, rot); return; }
      if (ferr === "salas") { const e = encaixar(q.x), f = encaixar(q.z); motor.riscar([{ id: "c", x0: e - 0.12, x1: e + 0.12, z0: f - 0.12, z1: f + 0.12, cor: "azul", cheio: 0.9 }]); }
      else if (ferr === "vaos") { const a = A.vaoAqui(piso, vao.tipo, q.x, q.z, vao.estilo); motor.riscar(a ? riscoDoVao(piso, a) : []); }
      else if (ferr === "pintar") { const f = onde === "paredes" ? faceEm(x, y) : null, s = f ? null : salaNoPonto(piso, q.x, q.z); motor.riscar(f ? riscoDaFace(f) : s ? [{ id: "s", x0: s.x, z0: s.z, x1: s.x + s.larg, z1: s.z + s.prof, cor: "azul", cheio: 0.12 }] : []); }
      else if (ferr === "apagar") { const r = oQueEsta(x, y); motor.riscar(riscoDe(r, mapa).map((k) => ({ ...k, cor: "vermelho" as const, cheio: 0.25 }))); }
      else motor.elemento.style.cursor = oQueEsta(x, y)?.tipo === "objeto" ? "grab" : "";
    },
    sair: () => { if (!inteiro) dentro.current = false; if (constroi && !mao && !arr.current) motor?.riscar(riscoDe(sel, mapa)); },
    pegar: (x, y, tipo) => {
      if (!motor || !constroi || vista !== "piso") return false; const q = motor.noChao(x, y); if (!q) return false;
      if (mao) { if (tipo === "mouse") return false; arr.current = { t: "mao" }; return true; }
      if (ferr === "salas") { arr.current = { t: traco, a: q, b: q }; return true; }
      if (ferr === "pintar" && onde !== "fora" && onde !== "telhado") { arr.current = { t: "pintar", base: hist.agora }; return true; }
      if (ferr !== "mao") return false;
      const r = oQueEsta(x, y); if (!r || !podeMexer(papel, r, "mover")) return false;
      // com o dedo, só se arrasta o que já está escolhido (senão, rodar a vista empurrava os móveis); salas e paredes também
      if ((tipo !== "mouse" || r.tipo === "sala" || r.tipo === "parede") && sel?.id !== r.id) return false;
      if (r.tipo === "objeto" || r.tipo === "ativo" || r.tipo === "ligacao") {
        const o = r.tipo === "objeto" ? piso.objetos.find((k) => k.id === r.id) : r.tipo === "ligacao" ? piso.ligacoes.find((k) => k.id === r.id) : mapa.equip.get(r.id); if (!o) return false;
        const m: NaMao = r.tipo === "objeto" ? { tipo: "objeto", modelo: (o as { modelo: string }).modelo, ...((o as { cor?: IdCorObjeto }).cor ? { cor: (o as { cor: IdCorObjeto }).cor } : {}) } : r.tipo === "ligacao" ? { tipo: "ligacao", qual: (o as { tipo: "escada" | "elevador" }).tipo } : { tipo: "equipamento", modelo: (o as { modelo: string }).modelo };
        if (sel?.id !== r.id) escolher(r); arr.current = { t: "coisa", ref: r, mao: m, dx: o.x - q.x, dz: o.z - q.z, rot: o.rot, fim: null }; motor.esconder([r.id]); motor.elemento.style.cursor = "grabbing"; return true;
      }
      const an = ancoraDoItem(piso, r); if (!an) return false; arr.current = { t: "mover", ref: r, a: an, p: q, base: hist.agora }; return true;
    },
    arrastar: (x, y) => {
      const a = arr.current; if (!a || !motor) return; const q = motor.noChao(x, y); if (!q) return;
      if (a.t === "mao" && mao) { maoEm.current = q; mostrar(mao, q.x, q.z, rot); }
      else if (a.t === "coisa") { const p = mostrar(a.mao, q.x + a.dx, q.z + a.dz, a.rot, a.ref); a.fim = p; }
      else if (a.t === "sala" || a.t === "parede") {
        a.b = q; const w = a.t === "parede" ? pontasDaParede(a.a.x, a.a.z, q.x, q.z) : A.aparar(piso, encaixar(a.a.x), encaixar(a.a.z), encaixar(q.x), encaixar(q.z)) ?? { x1: encaixar(a.a.x), z1: encaixar(a.a.z), x2: encaixar(q.x), z2: encaixar(q.z) }, l = Math.abs(w.x2 - w.x1), f = Math.abs(w.z2 - w.z1), bom = a.t === "parede" ? Math.hypot(l, f) >= 0.5 : !!A.aparar(piso, w.x1, w.z1, w.x2, w.z2);
        motor.riscar([{ id: "d", x0: w.x1, z0: w.z1, x1: w.x2, z1: w.z2, cor: bom ? "azul" : "vermelho", cheio: a.t === "sala" ? 0.16 : 0, muro: 1.1, cotas: true }]);
        const t = a.t === "sala" ? medidasDaSala(l, f) : `${Math.hypot(l, f).toFixed(1).replace(".", ",")} m`; if (medida?.t !== t) { setMedida({ x: (w.x1 + w.x2) / 2, z: (w.z1 + w.z2) / 2, t }); tocar("desenhar"); }
      }
      else if (a.t === "mover") { const p = moverItem(pisoDaConstrucao(a.base.c, nivel)!, a.ref, a.a.x + q.x - a.p.x, a.a.z + q.z - a.p.z), n = p === pisoDaConstrucao(a.base.c, nivel) ? a.base : { ...a.base, c: { ...a.base.c, pisos: a.base.c.pisos.map((k) => (k.nivel === nivel ? p : k)) } }; const an = ancoraDoItem(p, a.ref), at = ancoraDoItem(piso, a.ref); if (an && at && (an.x !== at.x || an.z !== at.z)) { setPrevia(n); motor.riscar(riscoDe(a.ref, mapaDoEdificio(n, ativos, fixos))); } }
      else if (a.t === "pintar") { const n = pintarEm(x, y, previa ?? a.base); if (n !== (previa ?? a.base)) { setPrevia(n); tocar("desenhar"); } }
    },
    largar: (_x, _y, cancelado) => {
      const a = arr.current; arr.current = null; if (!a || !motor || !hr.current) return; const o = hr.current.agora; motor.elemento.style.cursor = "";
      if (a.t === "coisa") {
        motor.esconder([]); motor.fantasma(null); const f = a.fim;
        if (f && !cancelado) { if (!f.cabe) dizer("Não cabe aqui: voltou ao sítio.", true); else { mudar(a.ref.tipo === "objeto" ? A.mudarObjeto(o, nivel, a.ref.id, f) : a.ref.tipo === "ligacao" ? A.mudarLigacao(o, nivel, a.ref.id, f) : porAtivo(o, a.ref.id, f.x, f.z, f.rot)); tocar("pousar"); motor.poeira(f.x, f.z); } }
        motor.riscar(riscoDe(sel, mapa)); return;
      }
      if (a.t === "sala" || a.t === "parede") { setMedida(null); if (cancelado) { motor.riscar([]); return; } const r = a.t === "sala" ? A.desenharSala(o, mapaDe(o), nivel, a.a, a.b, pronta) : A.desenharParede(o, nivel, a.a, a.b); if ("erro" in r) { motor.riscar([]); dizer(r.erro, true); } else { mudar(r.obra); tocar("pousar"); motor.poeira((a.a.x + a.b.x) / 2, (a.a.z + a.b.z) / 2, Math.abs(a.b.x - a.a.x), Math.abs(a.b.z - a.a.z)); if (r.diz) dizer(r.diz); motor.riscar([]); } return; }
      if (a.t === "mover" || a.t === "pintar") { if (previa && !cancelado) { mudar(previa); tocar("pousar"); } setPrevia(null); }
    },
  };
  const dentro = useRef(false), gRef = useRef(gestos); gRef.current = gestos;
  useEffect(() => (motor ? ligarGestos(motor, () => gRef.current) : undefined), [motor]);

  // ------------------------------------------------------------------------------------------------ o teclado
  const teclas = useRef<(e: KeyboardEvent) => void>(() => {});
  teclas.current = (e) => {
    if (!inteiro || !raiz.current) return; if (e.key === "Tab") { prenderTab(e, raiz.current); return; }
    const al = e.target as HTMLElement | null, campo = !!al && (al.tagName === "INPUT" || al.tagName === "TEXTAREA"), k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
    if (al && al !== document.body && !raiz.current.contains(al)) return;
    if (e.key === "Escape") { e.preventDefault(); if (campo) al!.blur(); else if (aSair) setASair(false); else if (foto) setFoto(false); else if (mao) largar(); else if (painel) setPainel(null); else if (ferr !== "mao") usar("mao"); else if (sel) escolher(null); else sair(); return; }
    if (campo || aSair || foto) return;
    if (e.key === "PageUp" || e.key === "PageDown") { const l = [...c.pisos].map((p) => p.nivel).sort((a, b) => a - b), i = l.indexOf(nivel) + (e.key === "PageUp" ? 1 : -1); if (l[i] != null) { e.preventDefault(); irPara(l[i]!); } return; }
    const passo = e.key === "ArrowLeft" ? [-1, 0] : e.key === "ArrowRight" ? [1, 0] : e.key === "ArrowUp" ? [0, -1] : e.key === "ArrowDown" ? [0, 1] : null;
    if (passo && motor && al?.getAttribute("role") !== "slider") {
      e.preventDefault(); const o = hr.current?.agora, ref = sel;
      if (o && ref && !mao && podeMexer(papel, ref, "mover")) {
        // as setas mexem no que está escolhido, no sentido em que se vê
        const d = motor.camara.direcao, eixoX = Math.abs(d.z) >= Math.abs(d.x), s = eixoX ? -Math.sign(d.z) || 1 : 1, t = eixoX ? 1 : -Math.sign(d.x) || 1, g = ref.tipo === "objeto" || ref.tipo === "ativo" ? 0.25 : 0.5, vx = (eixoX ? passo[0]! * s : passo[1]! * t) * g, vz = (eixoX ? passo[1]! * s : -passo[0]! * t) * g;
        if (ref.tipo === "ativo" || ref.tipo === "objeto") { const m = mapaDe(o), q = ref.tipo === "ativo" ? m.equip.get(ref.id) : pisoDaConstrucao(o.c, nivel)?.objetos.find((x) => x.id === ref.id); if (!q) return; const r = pousar(m, nivel, { tipo: ref.tipo === "ativo" ? "equipamento" : "objeto", modelo: q.modelo }, q.x + vx, q.z + vz, q.rot, ref, 0).pouso; if (!r.cabe) dizer("Para aí não cabe.", true); else mudar(ref.tipo === "ativo" ? porAtivo(o, ref.id, r.x, r.z, r.rot) : A.mudarObjeto(o, nivel, ref.id, r)); return; }
        const p = pisoDaConstrucao(o.c, nivel), an = p && ancoraDoItem(p, ref); if (p && an) { const n = moverItem(p, ref, an.x + vx, an.z + vz); if (n !== p) mudar({ ...o, c: { ...o.c, pisos: o.c.pisos.map((x) => (x.nivel === nivel ? n : x)) } }); } return;
      }
      if (mao && maoEm.current) { const q = { x: maoEm.current.x + passo[0]! * 0.25, z: maoEm.current.z + passo[1]! * 0.25 }; maoEm.current = q; mostrar(mao, q.x, q.z, rot); return; }
      motor.camara.deslizar(-passo[0]! * 60, -passo[1]! * 60); motor.pedir(); return;
    }
    if (k === "q" || k === "e") { motor?.camara.ir({ az: motor.camara.q.az + (k === "q" ? -0.5 : 0.5) }); motor?.pedir(); return; }
    if (k === "+" || k === "-") { motor?.camara.aproximar(k === "+" ? 0.85 : 1.18); motor?.pedir(); return; }
    if (!constroi) return;
    if (ctrl && k === "z") { e.preventDefault(); if (e.shiftKey) avancar(); else recuar(); } else if (ctrl && k === "y") { e.preventDefault(); avancar(); } else if (ctrl && k === "s") { e.preventDefault(); void guardar(); } else if (ctrl && k === "d") { e.preventDefault(); duplicar(); } else if (ctrl || e.altKey) return;
    else if (e.key === "Delete" || e.key === "Backspace") { if (sel) { e.preventDefault(); apagar(sel); } } else if (e.key === "Enter" && mao && maoEm.current && (al === raiz.current || al === document.body)) { e.preventDefault(); void deixarCair(maoEm.current.x, maoEm.current.z); } else if (e.repeat) return;
    else if (k === "r") rodarAgora(); else if (/^[1-8]$/.test(k)) { const f = ferramentasDe(papel)[+k - 1]; if (f && podeUsar(f)) usar(f); }
  };
  useEffect(() => { const f = (e: KeyboardEvent) => teclas.current(e); window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, []);
  const sujo = !!hist && mudou(hist);
  useEffect(() => { if (!sujo) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener("beforeunload", f); return () => window.removeEventListener("beforeunload", f); }, [sujo]);
  const recuar = () => { if (hr.current?.antes.length) { por(desfazer(hr.current)); setSel(null); tocar("rodar"); } }, avancar = () => { if (hr.current?.depois.length) { por(refazer(hr.current)); setSel(null); tocar("rodar"); } };
  // o piso à vista pode ter desaparecido (anular, ou outra planta)
  useEffect(() => { if (!pisoDaConstrucao(c, nivel) && c.pisos.length && abriu.current) setNivel([...c.pisos].sort((a, b) => Math.abs(a.nivel - nivel) - Math.abs(b.nivel - nivel))[0]!.nivel); }, [c, nivel]);

  // escolhido de fora (a lista da ficha) ou mandado mostrar (um pedido)
  const verSitio = (n: number, x: number, z: number, l = 6, p = 6) => { setNivel(n); setVista("piso"); abriu.current = true; window.setTimeout(() => motor?.enquadrar({ zona: { x0: x - l / 2, x1: x + l / 2, z0: z - p / 2, z1: z + p / 2 } }), 80); };
  const fora = useRef<string | null>(null);
  useEffect(() => {
    if (!motor || selecionadoId === undefined || selecionadoId === fora.current) return;
    if (!selecionadoId) { fora.current = null; setSel((s) => (s?.tipo === "ativo" ? null : s)); return; }
    if (sel?.id === selecionadoId) { fora.current = selecionadoId; return; }
    const e = sitioDoAtivo(mapa, selecionadoId); if (!e) return; // ainda não chegou (ou não está no 3D): volta a ver quando o mapa mudar
    fora.current = selecionadoId; setSel({ tipo: "ativo", id: e.id }); verSitio(e.nivel, e.x, e.z, Math.max(6, e.larg + 2), Math.max(6, e.prof + 2));
    const l = lugar.current?.getBoundingClientRect(); if (l && (l.top < 0 || l.bottom > window.innerHeight)) lugar.current!.scrollIntoView({ block: "center", behavior: poucoMovimento() ? "auto" : "smooth" });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [motor, selecionadoId, mapa]);
  useEffect(() => {
    if (!motor || !foco) return; if (foco.tipo === "ativo") { const e = sitioDoAtivo(mapa, foco.id); if (e) { setSel({ tipo: "ativo", id: e.id }); verSitio(e.nivel, e.x, e.z); } } else { const d = pedidos?.juntar.find((x) => x.pedidoId === foco.id); if (d) verSitio(d.nivel, d.x, d.z); }
    lugar.current?.scrollIntoView({ block: "center", behavior: poucoMovimento() ? "auto" : "smooth" });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [motor, foco?.n]);

  // ------------------------------------------------------------------------------------------------ o que ajuda a jogar
  const podeEquipar = equipa ? !!props.aoCriarAtivo : !!props.aoPedirEquipamento, podeUsar = (f: Ferr) => f !== "equipamento" || podeEquipar, barra = ferramentasDe(papel).filter(podeUsar);
  const aFalta = (f: Falta) => {
    if (f.ferramenta === "porta" || f.ferramenta === "janela") { usar("vaos"); setVao({ tipo: f.ferramenta, estilo: f.ferramenta === "porta" ? "madeira" : "branca" }); } else if (f.ferramenta === "pintar") { usar("pintar"); setOnde("paredes"); } else if (f.forma) { if (!podeEquipar) { dizer("Peça à BMG para juntar este equipamento."); return; } usar("equipamento"); setFuncao((k) => ({ forma: f.forma, n: k.n + 1 })); } else { usar("objetos"); setFuncao((k) => ({ funcao: f.funcao, n: k.n + 1 })); }
  };
  // o técnico fez check-in: vê-se a entrar e a chegar ao sítio
  const meu = props.seguirTarefaId ? servicos.find((t) => t.tarefaId === props.seguirTarefaId && !t.concluida) : undefined, seguido = useRef<string | null>(null);
  useEffect(() => { if (!motor || !meu || seguido.current === meu.tarefaId) return; seguido.current = meu.tarefaId; setNivel(meu.nivel); setVista("piso"); abriu.current = true;
    // cabe na imagem a porta por onde entra e o sítio para onde vai
    window.setTimeout(() => { const p = motor.pessoa(meu.tarefaId) ?? meu; motor.enquadrar({ zona: { x0: Math.min(p.x, meu.x) - 3, x1: Math.max(p.x, meu.x) + 3, z0: Math.min(p.z, meu.z) - 3, z1: Math.max(p.z, meu.z) + 3 } }); }, 120); });
  const verSala = (n: number, id: string) => { const s = pisoDaConstrucao(c, n)?.salas.find((q) => q.id === id); setNivel(n); setVista("piso"); if (s) window.setTimeout(() => motor?.enquadrar({ zona: { x0: s.x, z0: s.z, x1: s.x + s.larg, z1: s.z + s.prof } }), 80); };
  const faltas = useMemo<FaltaNaSala[]>(() => (painel !== "edificio" ? [] : c.pisos.flatMap((p) => { const a = ambientesDoPiso(p, eq(p)); return p.salas.flatMap((s) => (a.get(s.id)?.faltas ?? []).slice(0, 2).map((f) => ({ nivel: p.nivel, salaId: s.id, sala: c.pisos.length > 1 ? `${s.nome}, ${nomeDoPiso(p).toLowerCase()}` : s.nome, f }))); }).sort((a, b) => b.f.pontos - a.f.pontos).slice(0, 5)), [painel, c, eq]);
  const ambEd = useMemo(() => ambienteDoEdificio(c, eq), [c, eq]), solto = constroi && equipa ? avisoDePisosSoltos(c) : null, passos = constroi && equipa ? primeirosPassos(c, piso, eq) : null, passo = passos?.passos.find((p) => !p.feito);
  const queixas = useMemo(() => queixasDoPiso(piso, [...mapa.equip.values()].filter((e) => e.nivel === piso.nivel).map((e) => ({ id: e.id, forma: e.forma as never, espacoId: e.ativo.espaco_id, x: e.x, z: e.z, problema: problemas.has(e.id) }))), [piso, mapa, problemas]);

  // ------------------------------------------------------------------------------------------------ as etiquetas
  const etiquetas: Etiq[] = [], visto = (n: number) => vista !== "piso" || n === nivel, selO = sel?.tipo === "objeto" ? piso.objetos.find((o) => o.id === sel.id) : null, selE = sel?.tipo === "ativo" ? mapa.equip.get(sel.id) : undefined, selF = selE ?? (!constroi && sel?.tipo === "ativo" ? mapa.espacos.get(sel.id) : undefined), selS = sel?.tipo === "sala" ? piso.salas.find((s) => s.id === sel.id) : undefined, tocado = sel?.tipo === "objeto" ? objetoRegistavel(sel.id) : null;
  if (vista === "piso" && !foto) {
    if (nomes) for (const s of piso.salas) if (s.larg * s.prof >= 4) etiquetas.push({ id: `n${s.id}`, nivel, x: s.x + s.larg / 2, y: 0.05, z: s.z + s.prof - 0.55, centro: true, ate: 62, el: <span className="flex flex-col items-center gap-0.5 whitespace-nowrap text-xs font-semibold text-[#16161D] [text-shadow:0_0_3px_#F5F0E8,0_0_3px_#F5F0E8,0_0_6px_#F5F0E8]">{s.nome}{constroi ? <Coracoes n={ambs.get(s.id)?.estrelas ?? 0} className="drop-shadow-[0_0_2px_#F5F0E8]" /> : null}</span> });
    queixas.forEach((q, id) => { const s = piso.salas.find((x) => x.id === id); if (s && !constroi) etiquetas.push({ id: `q${id}`, nivel, x: s.x + s.larg / 2, y: 2.1, z: s.z + s.prof / 2, el: <span className="flex items-center gap-1.5 rounded-full bg-[#F5F0E8] px-3 py-1.5 text-xs font-semibold text-[#16161D] shadow-md motion-safe:animate-bounce [animation-duration:2.4s]">{q === "calor" ? <><Thermometer className="h-4 w-4 text-destructive" aria-hidden="true" />Está calor aqui</> : <><Wrench className="h-4 w-4 text-destructive" aria-hidden="true" />Há uma avaria aqui</>}</span> }); });
  }
  if (!foto) {
    mapa.equip.forEach((e) => { if (!visto(e.nivel)) return; const alt = (modeloPorId(e.modelo)?.alt ?? 1) + 0.15, mau = problemas.has(e.id), sai = pedidos?.sair.has(e.id); if ((!mau && !sai) || servicos.some((t) => t.ativoId === e.id)) return;
      etiquetas.push({ id: `a${e.id}`, nivel: e.nivel, x: e.x, y: alt, z: e.z, el: <button type="button" tabIndex={vista === "piso" ? 0 : -1} aria-label={mau ? `${e.nome}: com problema` : `${e.nome}: à espera da BMG`} onClick={() => { if (vista !== "piso") { setNivel(e.nivel); setVista("piso"); } if (ferr !== "mao") usar("mao"); escolher({ tipo: "ativo", id: e.id }); tocar("escolher"); }} className="pointer-events-auto grid h-11 w-11 place-items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><span className={cn("grid h-8 w-8 rotate-45 place-items-center rounded-full rounded-br-none border-2 border-[#F5F0E8] text-white shadow-md", mau ? "bg-destructive" : "bg-[#16161D]")}><span className="-rotate-45">{mau ? <TriangleAlert className="h-4 w-4" aria-hidden="true" /> : <Hourglass className="h-4 w-4" aria-hidden="true" />}</span></span></button> }); });
    pedidos?.juntar.forEach((d) => { if (visto(d.nivel) && vista !== "fora") etiquetas.push({ id: `p${d.pedidoId}`, nivel: d.nivel, x: d.x, y: (d.modelo ? modeloPorId(d.modelo)?.alt ?? 1 : 1) + 0.2, z: d.z, el: <span className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#16161D] px-3 py-1.5 text-xs text-[#F5F0E8]"><Hourglass className="h-3.5 w-3.5" aria-hidden="true" /><span className={inteiro && ecra !== "telemovel" ? "" : "sr-only"}>{d.nome}, à espera da BMG</span></span> }); });
    servicos.forEach((t) => { if (visto(t.nivel) && !(t.concluida && props.seguirTarefaId && t.tarefaId !== props.seguirTarefaId) && !(t.concluida && servicos.some((o) => !o.concluida && o.nivel === t.nivel && Math.hypot(o.x - t.x, o.z - t.z) < 3))) etiquetas.push({ id: `t${t.tarefaId}`, nivel: t.nivel, x: t.x, y: 2.05, z: t.z, segue: t.tarefaId, el: <span className="block min-w-[104px] whitespace-nowrap rounded-2xl bg-primary px-2 pb-1.5 pt-1 text-xs font-semibold text-primary-foreground"><span className="flex items-center gap-1.5">{t.concluida ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Wrench className="h-3.5 w-3.5" aria-hidden="true" />}{t.concluida ? "Concluído" : t.nome}</span><span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-white/30"><span className="block h-full rounded-full bg-white" style={{ width: `${Math.round(t.progresso * 100)}%` }} /></span></span> }); });
    if (medida) etiquetas.push({ id: "medida", nivel, x: medida.x, y: 1.3, z: medida.z, frente: true, el: <span className="bms-titulo mb-1 block whitespace-nowrap rounded-full bg-primary px-3.5 py-1 text-base font-semibold tabular-nums text-primary-foreground">{medida.t}</span> });
    if (constroi && ferr === "mao" && vista === "piso" && !arr.current && !previa && sel && sel.tipo !== "sala" && !(sel.tipo === "ativo" && folha)) {
      const an = selE ? { x: selE.x, z: selE.z } : ancoraDoItem(piso, sel), ab = sel.tipo === "abertura" ? piso.aberturas.find((a) => a.id === sel.id) : null, li = sel.tipo === "ligacao" ? piso.ligacoes.find((a) => a.id === sel.id) : null, pw = sel.tipo === "parede" ? piso.paredes.find((a) => a.id === sel.id) : null, pode = podeMexer(papel, sel, "mover");
      const mdS = selO ? modeloPorId(selO.modelo) : undefined, mv = ab ? medidasDoVao(ab) : null, feito = (q: A.Feito) => { if ("erro" in q) dizer(q.erro, true); else { mudar(q.obra); tocar("pousar"); } };
      const alt = selO ? pegadaDoObjeto(selO).alt : selE ? modeloPorId(selE.modelo)?.alt ?? 1 : ab ? 2.1 : 2;
      if (an) etiquetas.push({ id: `b${sel.id}`, nivel, x: pw ? (pw.x1 + pw.x2) / 2 : an.x, y: alt + 0.05, z: pw ? (pw.z1 + pw.z2) / 2 : an.z, frente: true, el: <BarraEscolha nome={selO ? modeloPorId(selO.modelo)?.nome ?? "Objeto" : selE ? selE.nome : ab ? (ab.tipo === "porta" ? "Porta" : "Janela") : li ? (li.tipo === "escada" ? "Escada" : "Elevador") : "Parede"} cores={!!selO && temCores(selO.modelo)} cor={selO?.cor ?? null} vao={ab && pode ? ab.tipo : undefined} estilo={ab?.estilo} medidas={mdS && selO && equipa ? { campos: [{ nome: "Largura", valor: mdS.larg }, { nome: "Fundo", valor: mdS.prof }, { nome: "Altura", valor: mdS.alt - (mdS.elev ?? 0) }], aoMudar: ([larg, prof, alt]) => feito(A.tamanhoDoObjeto(hist.agora, mapaDe(hist.agora), nivel, selO.id, { larg: larg!, prof: prof!, alt: alt! })) } : ab && mv && pode ? { campos: ab.tipo === "porta" ? [{ nome: "Largura", valor: mv.larg }, { nome: "Altura", valor: mv.topo }] : [{ nome: "Largura", valor: mv.larg }, { nome: "Começa a", valor: mv.base }, { nome: "Acaba a", valor: mv.topo }], aoMudar: (v) => feito(A.tamanhoDoVao(hist.agora, nivel, ab.id, ab.tipo === "porta" ? { larg: v[0]!, topo: v[1]! } : { larg: v[0]!, base: v[1]!, topo: v[2]! })) } : undefined}
        aoRodar={podeMexer(papel, sel, "rodar") && !ab && !pw ? rodarAgora : undefined} aoDuplicar={selO ? duplicar : undefined} aoCor={selO ? (cor) => { mudar(A.corDoObjeto(hist.agora, nivel, selO.id, cor)); tocar("desenhar"); } : undefined} aoEstilo={ab && pode ? (e) => { mudar(A.estiloDoVao(hist.agora, nivel, ab.id, e)); tocar("escolher"); } : undefined} aoTirar={sel.tipo !== "ativo" && podeMexer(papel, sel, "apagar") ? () => apagar(sel) : undefined} aoLargar={() => escolher(null)} /> });
    }
    if (constroi && equipa && ferr === "mao" && selS && vista === "piso") ([[0, selS.x + selS.larg / 2, selS.z], [1, selS.x + selS.larg, selS.z + selS.prof / 2], [2, selS.x + selS.larg / 2, selS.z + selS.prof], [3, selS.x, selS.z + selS.prof / 2]] as const).forEach(([lado, x, z]) => etiquetas.push({ id: `h${lado}`, nivel, x, y: 0.1, z, centro: true, el: <Puxador nome={["de trás", "da direita", "da frente", "da esquerda"][lado]!} aoPuxar={(cx, cy) => { const q = motor?.noChao(cx, cy); if (!q) return; const n = A.puxarLado(hr.current!.agora, nivel, selS.id, lado, lado % 2 ? q.x : q.z); if (n !== hr.current!.agora) setPrevia(n); }} aoLargar={() => { setPrevia((p) => { if (p) window.setTimeout(() => { mudar(p); tocar("pousar"); }, 0); return null; }); }} /> }));
  }

  // ------------------------------------------------------------------------------------------------ os painéis
  const fecharF = () => (folha ? setCatAberto(false) : usar("mao")), pisosDe = c.pisos.filter((p) => p.nivel !== nivel && p.salas.length + p.objetos.length > 0);
  const fichaDoObjeto = (emFolha: boolean) => (tocado ? <FichaObjeto nome={tocado.nome} sitio={[tocado.sala, tocado.piso].filter(Boolean).join(", ")} cliente={!equipa} folha={emFolha} aTratar={aTratar} aoFechar={() => escolher(null)}
    aoAjuda={props.aoPedirAjuda ? () => { if (inteiro) setInteiro(false); props.aoPedirAjuda!(tocado); } : undefined}
    aoRegistar={props.aoRegistarObjeto && (equipa || !eAMedida(tocado.modelo)) ? async () => { setATratar(true); try { if (await props.aoRegistarObjeto!(tocado)) { motor?.festejar(tocado.x, tocado.z); tocar("conquista"); setSel(null); } } finally { setATratar(false); } } : undefined} /> : null);
  let lado: ReactNode = null;
  if (foto || !inteiro) lado = null;
  else if (painel === "edificio") lado = <OEdificio nome={nome} saude={saude} aLer={saudeALer} ambiente={ambEd} faltas={faltas} desafios={estado} c={c} eq={eq} pecas={col.pecas} tema={!!tema} cliente={!equipa} folha={folha} aoFechar={() => setPainel(null)} aoSugestao={(s) => { const e = s.ativoId ? mapa.equip.get(s.ativoId) : null; if (!e) { dizer("Este ativo não tem lugar no 3D: veja-o na lista."); return; } setPainel(null); setFerr("mao"); escolher({ tipo: "ativo", id: e.id }); verSitio(e.nivel, e.x, e.z); }} aoFalta={constroi ? (x) => { setPainel(null); verSala(x.nivel, x.salaId); aFalta(x.f); } : undefined} aoTema={constroi && equipa ? (on) => { const o = hist.agora, { tema: _t, ...r } = o.c; mudar({ ...o, c: on ? { ...r, tema: "natal" } : r }); setVista("fora"); if (on) setHoraMao(19); } : undefined} />;
  else if (painel === "piso" && constroi && equipa) lado = <FichaPiso p={piso} resumo={contadores(piso, [...mapa.equip.values()].filter((e) => e.nivel === nivel).length)} copiarDe={pisosDe} cheio={A.cheioDe(obra, nivel)} folha={folha} aoFechar={() => setPainel(null)} aoNome={(t) => { const o = hist.agora, k = mudarNomeDoPiso(o.c, nivel, t); if (k !== o.c) mudar({ ...o, c: k }); }} aoCopiar={(de) => { mudar({ ...hist.agora, c: copiarPiso(hist.agora.c, de, nivel) }); tocar("pousar"); setPainel(null); }} aoTirar={c.pisos.length > 1 && ![...mapa.equip.values()].some((e) => e.nivel === nivel) ? () => { mudar({ ...hist.agora, c: removerPiso(hist.agora.c, nivel) }); tocar("apagar"); setPainel(null); } : undefined} />;
  else if (constroi && ferr !== "mao" && !(folha && (!catAberto || mao))) {
    if (ferr === "salas") lado = <PainelSalas traco={traco} pronta={pronta} folha={folha} aoTraco={setTraco} aoPronta={(p) => { setPronta(p); if (folha) setCatAberto(false); tocar("escolher"); }} aoFechar={fecharF} />;
    else if (ferr === "vaos") lado = <PainelVaos tipo={vao.tipo} estilo={vao.estilo} folha={folha} aoMudar={(tipo, estilo) => { setVao({ tipo, estilo }); if (folha) setCatAberto(false); tocar("escolher"); }} aoFechar={fecharF} />;
    else if (ferr === "pintar") lado = <PainelPintar onde={onde} acab={acab} chao={chao} fachada={c.fachada ?? null} telhado={c.telhado ?? TELHADO_POR_OMISSAO} presos={presos} telhasPresas={telhasPresas} folha={folha} aoOnde={(o) => { setOnde(o); setVista(o === "fora" || o === "telhado" ? "fora" : "piso"); }} aoAcab={(a) => { setAcab(a); tocar("escolher"); if (folha) setCatAberto(false); }} aoChao={(k) => { setChao(k); tocar("escolher"); if (folha) setCatAberto(false); }} aoFachada={(a) => { mudar(A.fachada(hist.agora, a)); tocar("desenhar"); }} aoTelhado={(t: TelhadoC) => { mudar(A.telhado(hist.agora, t)); tocar("desenhar"); }} aoFechar={fecharF} />;
    else if (ferr === "objetos") lado = <Catalogo key={`c${funcao.n}`} escolhido={mao?.tipo === "objeto" ? mao.modelo : null} recentes={recentes} inicio={funcao.funcao} folha={folha} aoFechar={fecharF} aoEscolher={(id) => { tocar("escolher"); setRecentes((r) => juntarRecente(r, id)); pegar({ tipo: "objeto", modelo: id }); }} />;
    else if (ferr === "equipamento") lado = nivelAceitaEquipamento(nivel) ? <Equipamentos key={`e${funcao.n}`} pede={!equipa} inicio={funcao.forma} folha={folha} aoFechar={fecharF} aoLevar={(e) => { setEquipNovo(e); pegar({ tipo: "equipamento", modelo: e.modelo }); }} /> : null;
  } else if (selF && (ferr === "mao")) lado = <FichaAtivo nome={selF.nome} codigo={selF.ativo.codigo} tipo={selF.ativo.tipo} estado={selF.ativo.estado as never} barra={saude?.barras[selF.id] ?? null} aLer={saudeALer} aSair={!!pedidos?.sair.has(selF.id)} porIncluir={selF.ativo.incluido_contrato === false} servico={servicos.find((t) => t.ativoId === selF.id) ?? null} folha={folha} aoFechar={() => escolher(null)} acoes={acoesDoAtivo()} />;
  else if (tocado) lado = fichaDoObjeto(folha);
  else if (constroi && selS && !previa) lado = <FichaSala key={selS.id} s={selS} amb={ambs.get(selS.id)} podeEstrutura={equipa} presos={presos} folha={folha} aoNome={(n) => mudar(A.nomeDaSala(hist.agora, nivel, selS.id, n))} aoArLivre={(v) => { mudar(A.arLivre(hist.agora, nivel, selS.id, v)); tocar("desenhar"); }} aoChao={(k) => { mudar(A.chaoDe(hist.agora, nivel, selS.id, k)); tocar("desenhar"); }} aoPintar={(a) => { mudar(A.pintarSala(hist.agora, nivel, selS.id, a)); tocar("desenhar"); }} aoMobilar={(id) => { const r = A.mobilar(hist.agora, mapaDe(hist.agora), nivel, selS.id, id); if ("erro" in r) dizer(r.erro, true); else { mudar(r.obra); tocar("pousar"); if (r.diz) dizer(r.diz); } }} aoFalta={(f) => { const s = selS; aFalta(f); if (f.funcao) setSel({ tipo: "sala", id: s.id }); }} aoTirar={() => apagar({ tipo: "sala", id: selS.id })} aoFechar={() => escolher(null)} />;

  function acoesDoAtivo(): ReactNode {
    if (!selF) return undefined; const grande = cn("h-12 w-full rounded-full text-sm font-semibold", FOCO);
    if (!constroi) return acao ? <div className="p-3"><button type="button" onClick={() => { const id = selF.id; if (inteiro) setInteiro(false); acao.aoClicar(id); }} className={cn(grande, "bg-primary text-primary-foreground hover:bg-primary/90")}>{acao.rotulo}</button></div> : undefined;
    if (!selE) return undefined;
    if (pedidos?.sair.has(selE.id)) return <div className="p-3"><button type="button" onClick={rodarAgora} className={cn(grande, "rounded-full bg-foreground/[0.06]")}>Rodar</button></div>;
    const f = equipa ? props.aoRetirarAtivo : props.aoPedirTirar;
    if (tirar === selE.id && f) return <div className="space-y-2 p-3"><p className="text-sm">{equipa ? `Retirar «${selE.nome}» da lista de ativos do edifício?` : `Pedir à BMG para tirar «${selE.nome}»?`}</p><div className="flex gap-2"><button type="button" disabled={aTratar} onClick={async () => { const id = selE.id; setATratar(true); try { if (await f(id)) { tocar(equipa ? "apagar" : "guardar"); setTirar(null); if (equipa) escolher(null); } } finally { setATratar(false); } }} className={cn("h-11 flex-1 text-sm font-semibold disabled:opacity-50", equipa ? "bg-destructive text-destructive-foreground" : "bg-primary text-primary-foreground", FOCO)}>{equipa ? "Retirar" : "Pedir para tirar"}</button><button type="button" onClick={() => setTirar(null)} className={cn("h-11 flex-1 rounded-full bg-foreground/[0.06] text-sm", FOCO)}>Deixar ficar</button></div></div>;
    return <div className="flex gap-2 p-3"><button type="button" onClick={rodarAgora} className={cn("flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-foreground/[0.06] text-sm font-semibold hover:bg-foreground/[0.06]", FOCO)}><RotateCw className="h-4 w-4" aria-hidden="true" />Rodar</button>{f ? <button type="button" onClick={() => setTirar(selE.id)} className={cn("h-11 flex-1 rounded-full bg-destructive/10 text-sm font-semibold text-destructive hover:bg-destructive/10", FOCO)}>{equipa ? "Retirar" : "Pedir para tirar"}</button> : null}</div>;
  }

  // a linha de baixo: um recado, o próximo passo ou o que a ferramenta faz
  const dica = vista !== "piso" && ferr !== "pintar" ? "Toque num piso para entrar." : passo && ferr === "mao" && !sel ? passo.texto : mao ? (comDedo() ? "Arraste para o sítio e toque em Pousar." : "Toque para pousar. R roda, Esc larga.") : ferr === "mao" && sel ? (sel.tipo === "sala" ? (equipa ? "Arraste a sala, ou puxe um dos lados." : "O ambiente desta sala.") : "Arraste para mudar de sítio. Toque outra vez para rodar.") : ferr === "pintar" && onde !== "paredes" ? (onde === "chao" ? "Toque no chão de uma sala." : "Escolha a cor: vê-se logo no edifício.") : DICAS[ferr];
  const tocavel = inteiro || naJanela || !comDedo(), mN = mao && mao.tipo !== "ligacao" ? modeloPorId(mao.modelo) : null;

  const conteudo = (
    <div ref={raiz} tabIndex={-1} {...(inteiro ? { role: "dialog", "aria-modal": true, "aria-labelledby": idT } : { role: "group", "aria-label": `O edifício ${nome} em 3D` })} className="relative h-full w-full select-none overflow-hidden bg-[#E8DFD0] text-foreground outline-none [&_input]:select-text">
      <div ref={palco} className={cn("absolute inset-0", tocavel ? "" : "pointer-events-none")} role="img" aria-label={`${nome}, ${vista === "fora" ? "visto por fora" : vista === "camadas" ? "todos os pisos" : `${nomeDoPiso(piso)}: ${contadores(piso, [...mapa.equip.values()].filter((e) => e.nivel === nivel).length)}`}`} />
      {motor ? <Etiquetas motor={motor} lista={etiquetas} /> : null}
      {foto && motor ? <Foto motor={motor} nome={nome} estrelas={saude?.estrelas ?? 0} hoje={hoje} pecas={col.pecas} aoFechar={() => setFoto(false)} aoDizer={dizer} /> : (
        <>
          <header className={cn("pointer-events-none absolute inset-x-0 top-0 z-[950] flex items-start gap-2", inteiro ? "p-1.5 sm:p-2" : "p-2")}>
            {inteiro ? <div className={cn("pointer-events-auto flex min-w-0 items-center", FACE)}><Bt nome={constroi ? "Sair da obra" : "Fechar"} onClick={sair}><X className="h-5 w-5" aria-hidden="true" /></Bt><div className="hidden min-w-0 pr-4 sm:block"><p id={idT} className="bms-titulo truncate text-base font-semibold leading-tight">{nome}</p><p className="truncate text-xs text-muted-foreground">{vista === "fora" ? "Por fora" : vista === "camadas" ? "Todos os pisos" : nomeDoPiso(piso)}{constroi ? (props.aGravar ? ", a guardar…" : sujo ? ", por guardar" : ", guardado") : ""}</p></div></div>
              : <p className={cn("pointer-events-auto px-3 py-2 text-xs", FACE)}><b className="font-semibold tabular-nums">{momento.hora}</b> {momento.texto}</p>}
            {inteiro ? <span id={ecra === "telemovel" ? idT : undefined} className="sr-only">{nome}</span> : null}
            <span className="flex-1" />
            {constroi ? <div className={cn("pointer-events-auto flex", FACE)}><Bt nome="Anular (Ctrl+Z)" disabled={!hist.antes.length} onClick={recuar}><Undo2 className="h-5 w-5" aria-hidden="true" /></Bt><Bt nome="Refazer (Ctrl+Y)" disabled={!hist.depois.length} onClick={avancar}><Redo2 className="h-5 w-5" aria-hidden="true" /></Bt></div> : null}
            <div className="pointer-events-auto relative">
              <div className={cn("flex", FACE)}>
                {inteiro ? <Bt nome="O edifício: saúde, ambiente e desafios" ligado={painel === "edificio"} texto={ecra === "largo" ? (saude ? `Saúde ${Math.round(saude.valor)}` : "O edifício") : undefined} onClick={() => { largar(); setPainel(painel === "edificio" ? null : "edificio"); }}><Activity className="h-5 w-5" aria-hidden="true" /></Bt> : null}
                <Bt nome="Vista: hora, paredes, nomes e som" ligado={painel === "vista"} onClick={() => setPainel(painel === "vista" ? null : "vista")}><Eye className="h-5 w-5" aria-hidden="true" /></Bt>
                {inteiro || naJanela ? null : <Bt nome="Abrir em ecrã inteiro" onClick={() => { setInteiro(true); tocar("escolher"); }}><Maximize2 className="h-5 w-5" aria-hidden="true" /></Bt>}
              </div>
              {painel === "vista" ? <Vista hora={hora} manual={horaMao != null} aoHora={setHoraMao} paredes={paredes} aoParedes={setParedes} nomes={nomes} aoNomes={(v) => { setNomes(v); lembrar.guardar("nomes", v ? "1" : "0"); }} som={som} aoSom={setSom} aoFoto={inteiro ? () => { setPainel(null); largar(); setSel(null); setFoto(true); } : undefined} /> : null}
            </div>
            {constroi ? <Bt nome="Guardar (Ctrl+S)" tom="azul" className="pointer-events-auto shadow-lg" texto={ecra === "telemovel" ? undefined : props.aGravar ? "A guardar…" : "Guardar"} disabled={!sujo || !!semGuardar || props.aGravar} onClick={() => void guardar()}><Save className="h-5 w-5" aria-hidden="true" /></Bt>
              : podeMudar ? <Bt nome={equipa ? "Construir" : "Decorar e arrumar"} tom="azul" className="pointer-events-auto shadow-lg" texto={equipa ? "Construir" : ecra === "telemovel" ? "Arrumar" : "Decorar e arrumar"} onClick={comecarObra}><Hammer className="h-5 w-5" aria-hidden="true" /></Bt> : null}
          </header>

          <div className={cn("pointer-events-none absolute left-1.5 z-[940] flex flex-col justify-center sm:left-2", inteiro ? cn("top-14", temFolha ? "bottom-[calc(44vh+72px)]" : constroi ? "bottom-[76px]" : "bottom-2") : "bottom-2 top-14")}>
            <Elevador pisos={c.pisos} nivel={nivel} vista={vista} avisos={new Set([...problemas].map((id) => mapa.equip.get(id)!.nivel))} aoIr={irPara} aoFora={() => { tocar("piso"); largar(); setSel((s) => (s?.tipo === "ativo" ? s : null)); if (ferr !== "pintar") setFerr("mao"); setVista("fora"); }} aoCamadas={() => { tocar("piso"); largar(); setFerr("mao"); setSel((s) => (s?.tipo === "ativo" ? s : null)); setVista("camadas"); }}
              aoJuntar={constroi && equipa && !temFolha ? (para) => { const r = adicionarPiso(hist.agora.c, para); if (r) { mudar({ ...hist.agora, c: r.c }); irPara(r.nivel); setPainel("piso"); } } : undefined} aoPiso={constroi && equipa ? () => { largar(); setFerr("mao"); setSel(null); setPainel("piso"); } : undefined} podeSubir={nivelNovo(c, "cima") != null} podeDescer={nivelNovo(c, "baixo") != null} />
          </div>

          {!tocavel ? <button type="button" onClick={() => { setInteiro(true); tocar("escolher"); }} className="absolute inset-0 z-[930] flex items-end justify-center pb-4 focus-visible:outline-none"><span className="rounded-full bg-primary px-6 py-3.5 text-[15px] font-bold text-primary-foreground shadow-lg">Entrar no edifício</span></button> : null}
          {!inteiro && tocado ? <div className="pointer-events-auto absolute bottom-2 right-2 z-[945] max-h-[calc(100%-72px)] w-[min(320px,calc(100%-72px))] overflow-y-auto">{fichaDoObjeto(false)}</div> : null}
          {!inteiro && selF && !semFicha ? <div className="pointer-events-auto absolute bottom-2 right-2 z-[945] max-h-[calc(100%-72px)] w-[min(320px,calc(100%-72px))] overflow-y-auto"><FichaAtivo nome={selF.nome} codigo={selF.ativo.codigo} tipo={selF.ativo.tipo} estado={selF.ativo.estado as never} barra={saude?.barras[selF.id] ?? null} aLer={saudeALer} aSair={!!pedidos?.sair.has(selF.id)} porIncluir={selF.ativo.incluido_contrato === false} servico={servicos.find((t) => t.ativoId === selF.id) ?? null} folha={false} curta={folha} aoFechar={() => escolher(null)} acoes={acoesDoAtivo()} /></div> : null}
          {inteiro && lado && !folha ? <aside className="pointer-events-none absolute bottom-2 right-2 top-[60px] z-[945] flex flex-col">{lado}</aside> : null}

          {inteiro ? (
            <footer className={cn("pointer-events-none absolute bottom-0 left-0 z-[945] flex flex-col items-center", temLado ? "right-[348px]" : "right-0")}>
              {aviso && constroi ? <p role="status" className={cn("mb-1.5 max-w-[min(560px,calc(100%-120px))] px-3 py-2 text-center text-xs", FACE)}>{aviso}</p> : null}
              {solto && ferr === "mao" && !sel && !painel && !recado && !passo ? <button type="button" onClick={() => { irPara(solto.irPara); usar("escadas"); }} className={cn("pointer-events-auto mb-1.5 min-h-11 max-w-[calc(100%-120px)] px-4 text-sm", FACE, FOCO)}>{solto.texto}. <b className="font-semibold text-primary">Pôr escada</b></button> : null}
              {constroi && mao ? (
                <div className={cn("pointer-events-auto mb-1.5 flex max-w-full items-center", FACE)}>
                  {mN ? <Mini modelo={mN.id} cor={mao.tipo === "objeto" ? mao.cor ?? null : null} className="h-11 w-11 shrink-0" /> : null}
                  {mao.tipo === "ligacao" ? <Escolha rotulo="Tipo" valor={mao.qual} opcoes={[{ id: "escada", nome: "Escada" }, { id: "elevador", nome: "Elevador" }]} aoMudar={(q) => setMao({ tipo: "ligacao", qual: q })} className="w-52 border-0" /> : <span className="hidden max-w-[150px] truncate px-2 text-sm font-semibold sm:block">{equipNovo?.nome ?? mN?.nome}</span>}
                  <Bt nome="Rodar (R)" onClick={rodarAgora}><RotateCw className="h-5 w-5" aria-hidden="true" /></Bt>
                  {mao.tipo === "objeto" && temCores(mao.modelo) ? <span className="flex min-w-0 max-w-[182px] overflow-x-auto border-l border-foreground/[0.08] [scrollbar-width:none]" role="group" aria-label="Cor">{CORES_OBJETO.map((k) => <button key={k.id} type="button" aria-label={k.nome} title={k.nome} aria-pressed={mao.cor === k.id} onClick={() => { const { cor: _c, ...r } = mao, n: NaMao = mao.cor === k.id ? r : { ...r, cor: k.id }; setMao(n); if (maoEm.current) mostrar(n, maoEm.current.x, maoEm.current.z, rot); }} className={cn("grid h-11 w-11 shrink-0 place-items-center", FOCO)}><span className={cn("h-6 w-6 rounded-full rounded-2xl", mao.cor === k.id && "ring-2 ring-primary ring-offset-1 ring-offset-background")} style={{ background: k.cor }} /></button>)}<OutraCor pequena cor={(corDaVariante(mao.cor) ?? "#C69560").toLowerCase()} ligado={eHex(mao.cor)} aoMudar={(cor) => { const n: NaMao = { ...mao, cor }; setMao(n); if (maoEm.current) mostrar(n, maoEm.current.x, maoEm.current.z, rot); }} /></span> : null}
                  {comDedo() || mao.tipo === "equipamento" ? <Bt nome="Pousar" tom="azul" texto={aTratar ? "Um momento…" : "Pousar"} disabled={aTratar} onClick={() => { if (maoEm.current) void deixarCair(maoEm.current.x, maoEm.current.z); else { const l = sitioLivrePerto(piso, mao, motor!.camara.q.alvo.x, motor!.camara.q.alvo.z, rot, ocupantesDe(mapa, nivel)); if (l) void deixarCair(l.x, l.z); } }}><Check className="h-5 w-5" aria-hidden="true" /></Bt> : null}
                  <Bt nome="Largar (Esc)" onClick={() => { largar(); if (ferr === "escadas" || folha) usar("mao"); }}><X className="h-5 w-5" aria-hidden="true" /></Bt>
                </div>
              ) : null}
              {constroi && (recado || !(folha && lado)) ? <p className={cn("mb-1.5 max-w-[calc(100%-120px)] rounded-full px-4 py-2 text-center text-sm", recado?.mau ? "bg-destructive text-destructive-foreground" : recado ? "bg-foreground text-background" : "bg-background/85")}>{recado?.t ?? dica}</p> : recado ? <p className={cn("mb-3 max-w-[calc(100%-120px)] rounded-full px-4 py-2 text-sm", recado.mau ? "bg-destructive text-destructive-foreground" : "bg-foreground text-background")}>{recado.t}</p> : null}
              {lado && folha ? lado : null}
              {constroi ? <div className="flex w-full justify-center sm:pb-2"><Barra lista={barra} ligada={ferr} aoEscolher={(f) => { if (f === ferr && f !== "mao" && folha && !catAberto) { largar(); setCatAberto(true); } else usar(f); }} /></div> : null}
            </footer>
          ) : null}
          <p aria-live="polite" className="sr-only">{recado?.t}</p>
        </>
      )}
      {aSair ? (
        <div role="alertdialog" aria-modal="true" aria-label="Sair sem guardar?" className="absolute inset-0 z-[990] grid place-items-center bg-foreground/50 p-4">
          <div className="w-full max-w-sm rounded-[2rem] bg-card p-6 shadow-lg"><h2 className="text-xl font-semibold">Há mudanças por guardar</h2><p className="mt-1 text-sm text-muted-foreground">Se sair agora sem guardar, perde o que fez desde a última vez.</p>
            <div className="mt-5 grid gap-2">{semGuardar ? null : <button type="button" autoFocus onClick={async () => { if (await guardar()) fecharObra(); else setASair(false); }} className={cn("h-12 rounded-full bg-primary text-sm font-semibold text-primary-foreground", FOCO)}>Guardar e sair</button>}<button type="button" onClick={fecharObra} className={cn("h-11 rounded-full bg-foreground/[0.06] text-sm font-semibold", FOCO)}>Sair sem guardar</button><button type="button" onClick={() => setASair(false)} className={cn("h-11 text-sm", FOCO)}>Continuar aqui</button></div></div>
        </div>
      ) : null}
    </div>
  );
  return <div ref={lugar} className="h-full w-full bg-[#E8DFD0]">{createPortal(conteudo, casa)}</div>;
}

/** O puxador de um lado da sala. */
function Puxador({ nome, aoPuxar, aoLargar }: { nome: string; aoPuxar: (x: number, y: number) => void; aoLargar: () => void }) {
  const em = useRef(false);
  return <div role="presentation" title={`Puxar a parede ${nome}`} className="pointer-events-auto grid h-11 w-11 cursor-move touch-none place-items-center" onPointerDown={(e) => { em.current = true; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (em.current) aoPuxar(e.clientX, e.clientY); }} onPointerUp={() => { em.current = false; aoLargar(); }} onPointerCancel={() => { em.current = false; aoLargar(); }}><span className="h-5 w-5 rotate-45 border-2 border-primary bg-background" /></div>;
}

const horaTexto = (h: number) => `${Math.floor(h)}:${String(Math.floor((h % 1) * 60)).padStart(2, "0")}`;
function Vista({ hora, manual, aoHora, paredes, aoParedes, nomes, aoNomes, som, aoSom, aoFoto }: { hora: number; manual: boolean; aoHora: (h: number | null) => void; paredes: Paredes; aoParedes: (p: Paredes) => void; nomes: boolean; aoNomes: (v: boolean) => void; som: boolean; aoSom: (v: boolean) => void; aoFoto?: () => void }) {
  return (
    <div className={cn("absolute right-0 top-[50px] w-[264px] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2", FACE)}>
      <div className="px-4 pb-1 pt-3"><label className="flex items-baseline justify-between text-sm font-semibold" htmlFor="bmg-hora">Hora do dia<span className="tabular-nums">{horaTexto(hora)}</span></label>
        <input id="bmg-hora" type="range" min={0} max={23.75} step={0.25} value={hora} onChange={(e) => aoHora(+e.target.value)} className="h-11 w-full accent-[hsl(var(--primary))]" />{manual ? <button type="button" onClick={() => aoHora(null)} className={cn("mb-1 min-h-11 text-sm font-semibold text-primary hover:underline", FOCO)}>Voltar à hora de agora</button> : null}</div>
      <Escolha rotulo="Paredes" valor={paredes} opcoes={[{ id: "corte", nome: "Em corte" }, { id: "altas", nome: "Altas" }, { id: "baixas", nome: "Baixas" }]} aoMudar={aoParedes} className="mx-3 mb-2" />
      <button type="button" aria-pressed={nomes} onClick={() => aoNomes(!nomes)} className={cn("flex min-h-11 w-full items-center justify-between px-4 text-sm hover:bg-foreground/[0.06]", FOCO)}>Nomes das salas<span className="text-muted-foreground">{nomes ? "À vista" : "Escondidos"}</span></button>
      <button type="button" aria-pressed={som} onClick={() => aoSom(!som)} className={cn("flex min-h-11 w-full items-center justify-between border-t border-foreground/[0.08] px-4 text-sm hover:bg-foreground/[0.06]", FOCO)}>Som{som ? <Volume2 className="h-5 w-5" aria-label="ligado" /> : <VolumeX className="h-5 w-5" aria-label="desligado" />}</button>
      {aoFoto ? <button type="button" onClick={aoFoto} className={cn("flex min-h-11 w-full items-center justify-between border-t border-foreground/[0.08] px-4 text-sm hover:bg-foreground/[0.06]", FOCO)}>Tirar uma fotografia<Camera className="h-5 w-5" aria-hidden="true" /></button> : null}
    </div>
  );
}
