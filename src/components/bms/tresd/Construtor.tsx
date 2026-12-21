// BMLar Beta: o modo «Construir» do 3D do edifício, com «mão de jogo». A pessoa faz o edifício numa grelha: arrasta para desenhar
// salas e paredes, toca para pôr portas e janelas, escolhe objetos num catálogo e pousa-os (o fantasma segue o dedo ou o rato, roda-se
// antes de pousar, fica verde se cabe e vermelho se não), liga os pisos com escadas e elevadores, e guarda.
// Este ficheiro é leve (não importa three): a cena (CenaConstruir.tsx) carrega-se à parte. Não lê nem escreve na base: recebe os
// ativos e a planta de partida e devolve o que se construiu (ConstruirEdificio.tsx liga-o à base).
//  - dois papéis (especificação 20.2): a equipa da BMG constrói tudo; o cliente decora e arruma (objetos e equipamentos), não mexe
//    na estrutura, e juntar ou tirar um equipamento é um pedido que a BMG valida;
//  - a barra de baixo tem as ferramentas; por cima dela, a barra do que está na mão ou escolhido; o catálogo fica ao lado no
//    computador e no tablet deitado, e em gaveta no telemóvel (construtorCatalogo.tsx, construtorPaineis.tsx);
//  - tudo se anula e refaz (Ctrl+Z, Ctrl+Shift+Z): objetos, salas, escadas, tinta, rotações e sítios dos equipamentos;
//  - os equipamentos e postos do edifício (os ativos) aparecem no seu piso, arrastam-se e rodam-se;
//  - uma sala pode ser ligada a um ativo «espaço»: é assim que a avaria, a tarefa e o técnico sabem onde é.
import { Component, Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  AppWindow, Armchair, Camera, ArrowUpDown, Ban, BrickWall, ChevronDown, Clock, ChevronRight, ChevronUp, CircleHelp, Copy, DoorOpen, Eye, Hammer, Hand, Home, Hourglass, Layers, Moon, PackagePlus, PersonStanding, Paintbrush, Plus, Redo2, Rotate3d, RotateCw, Scan, Square, Sun,
  Trash2, TriangleAlert, Undo2, Volume2, VolumeX, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DadosJuntar } from "../jogo/regrasAlteracoes";
import { tocar, useSom } from "../jogo/som";
import type { AndarAbaixo, AtivoNoPiso, EquipamentoAEspera, TecnicoNaCena } from "./CenaConstruir";
import { Catalogo } from "./construtorCatalogo";
import { CartaoPainel, DesenhoJanela, DesenhoPorta, PainelConstrucao, parteAtiva, type ParteCorte } from "./construtorPainel";
import type { TipoMenu } from "./catalogoMenus";
import { ambienteDoEdificio, ambientesDoPiso, equipamentosPorSala, salasQueSubiram, type Falta } from "./regrasAmbiente";
import { Barra, BarraDaMao, BotaoRodar, FilaDeAmostras, IconeEscada, NomeNaBarra, NovoEquipamento, PainelSala, type EquipamentoNovo } from "./construtorPaineis";
import {
  CORES_OBJETO, ESTILOS_JANELA, ESTILOS_PORTA, ESTILO_JANELA_POR_OMISSAO, ESTILO_PORTA_POR_OMISSAO, corOriginal, estiloLido, nomeDoEstilo, temCores,
  type IdCorObjeto,
} from "./regrasVariantes";
import { botaoAcao, botaoIcone, chip, filaQueRola, foco, useLadoALado } from "./construtorEstilos";
import { focar, focoPerdido, guardarAtalhos, lerAtalhos, prenderTab } from "./construtorFoco";
import { Ajuda, IconeParedes } from "./construtorPecas";
import { BarraPintar, BarraTelhado, type ModoPintar } from "./construtorAcabamentos";
import { SALAS_PRONTAS, mobilarSala } from "./regrasSalasProntas";
import { desafiosNovos, estadoDosDesafios, primeirosPassos, type EquipamentosDoPiso, type IdPasso } from "./regrasDesafios";
import { BotaoDesafios, Confetes, ESTILO_DESAFIOS, PainelDesafios } from "./construtorDesafios";
import { BotaoEdificio, PainelEdificio } from "./construtorEdificio";
import { BotaoColecao, ModoFoto, PainelColecao } from "./construtorColecao";
import { colecao, fechadas, pecasNovas, temaVisivel, type PecaColecao } from "./regrasColecao";
import { diaPorExtenso } from "../jogo/regrasSemana";
import { diaLisboa } from "../tarefas/regrasTarefas";
import { momentoDoEdificio, percursoDoTecnico, progressoDaTarefa, queixasDoPiso, tudoEmDia, type Ocupacao } from "./regrasVivo";
import type { SaudeEdificio } from "../jogo/regrasSaude";
import { acabDaFace, chaveDasSalas, pintarFace, pintarFachada, pintarSalaToda, salaNoPonto, zonasDoEdificio, type FaceParede } from "./regrasAcabamentos";
import {
  ALTURA_ANDAR, GRELHA, GRELHA_FINA, adicionarPiso, apagarItem, buracosDoPiso, cabeNoPiso, copiarPiso, limitesDaConstrucao, medidasDaSala, modeloDoAtivo, modeloPorId, moverItem, mudarPiso, nivelNovo, nomeDoNivel, puxarSala,
  NOME_PISO_MAX, TELHADO_POR_OMISSAO, TINTA_POR_OMISSAO, CHAOS, nomeDoAcabamento, fecharSalas, mudarNomeDoPiso, nomeDoPiso, novaAbertura, novaLigacao, novaParede, novaSala, pisoDaConstrucao, removerPiso, rodar, rodarAtivo, rodarLigacao, rodarObjeto, temConteudo,
  LIMITES, paredeMaisProxima, type Construcao, type IdAcab, type IdChao, type IdTelha, type IdTema, type ItemRef, type Limites, type ModoParedes, type PisoC, type Ret, type Rot, type TelhadoC, type TipoLigacao,
} from "./regrasConstrucao";
import {
  FERRAMENTAS_DO_PAPEL, NOME_LIGACAO, NOME_PAREDES, SO_A_EQUIPA, avisoDePisosSoltos, botaoDaFerramenta, cabeOAtivo, temFerramenta, contadores, dicaDoMomento, itemCabe, juntarRecente, lerModoParedes,
  modelosDeEquipamento, moverObjeto, nivelAceitaEquipamento, objetoPousado, ocupantesDoPiso, pegadaDoAtivo, pousoComAjuda, textoDoBloqueio, podeMexer, seguinteModoParedes, sitioLivrePerto, soMudouOPermitido,
  type Ferramenta, type NaMao, type Papel,
} from "./regrasConstrutor";
import { gerarPlanta, type AtivoPlanta } from "./regrasPlanta";

const CenaConstruir = lazy(() => import("./CenaConstruir"));
/** No modo foto um toque na cena não escolhe nada (a câmara roda, mas a foto não fica com contornos de seleção). */
const semToque = () => {};

/** Os pedidos do cliente que ainda esperam pela BMG: os equipamentos a juntar (desenham-se marcados) e os ativos a tirar. */
export interface PedidosPendentes {
  juntar: readonly (DadosJuntar & { pedidoId: string })[];
  sair: ReadonlySet<string>;
}

export interface ConstrutorProps {
  nomeEdificio: string;
  /** O id do edifício: guarda neste aparelho as peças da coleção já festejadas (sem ele, não há festa das novas). */
  edificioId?: string;
  ativos: readonly AtivoPlanta[];
  /** A planta de partida (a gravada, ou a automática convertida). */
  inicial: Construcao;
  /** Uma frase por cima do editor (por exemplo, que ainda não se pode guardar nesta base). */
  aviso?: string | null;
  aGravar: boolean;
  /** Nesta base não se pode guardar (falta a tabela): o botão «Guardar» fica desligado e o aviso diz porquê. */
  semGuardar?: boolean;
  /** Guarda. Devolve true se ficou guardado. */
  aoGuardar: (c: Construcao, movidos: Readonly<Record<string, { x: number; z: number }>>) => Promise<boolean>;
  aoSair: () => void;
  /** Quem usa o editor: a equipa da BMG (por omissão) ou o cliente, que só decora e arruma. */
  papel?: Papel;
  /** Os pedidos de equipamentos à espera da BMG (marcam-se no 3D). */
  pedidosPendentes?: PedidosPendentes | null;
  /** Cliente: pedir um equipamento novo. Sem isto, o botão não aparece. Devolve true se o pedido ficou feito. */
  aoPedirEquipamento?: (d: DadosJuntar) => Promise<boolean>;
  /** Cliente: pedir para tirar um equipamento. Sem isto, o botão não aparece. */
  aoPedirTirar?: (ativoId: string) => Promise<boolean>;
  /** Equipa: criar logo o equipamento. Devolve o id do ativo criado (ou true), ou false se falhou. Sem isto, o botão não aparece. */
  aoCriarAtivo?: (d: DadosJuntar) => Promise<boolean | string>;
  /** Equipa: retirar logo um equipamento do edifício (sai da lista de ativos). Devolve true se saiu. Sem isto, o botão não aparece. */
  aoRetirarAtivo?: (ativoId: string) => Promise<boolean>;
  /** A saúde real do edifício (especificação 20.5), para o painel «O seu edifício»; null se não há ou ainda não se leu. */
  saude?: SaudeEdificio | null;
  /** A saúde ainda se está a ler. */
  saudeALer?: boolean;
  /** Os técnicos com check-in neste edifício (e os que acabaram há pouco), para o «Ver a viver» (fase C). */
  tecnicos?: readonly TecnicoEmServico[];
}

/** Um técnico em serviço: a tarefa, o equipamento, o nome, o check-in e a duração prevista; `concluida` quando acabou há pouco. */
export interface TecnicoEmServico { tarefaId: string; ativoId: string; nome: string; checkin: string | null; duracaoMin: number; concluida: boolean }

interface Estado { c: Construcao; mov: Record<string, { x: number; z: number }> }
const MAX_HISTORIA = 80;
// v2 (21/12): com as paredes recortadas por omissão, a escolha antiga não conta (todos começam no recorte)
const CHAVE_PAREDES = "bmg-construir-paredes-2";
const CHAVE_TELHADO = "bmg-construir-telhado";
const arred2 = (v: number) => Math.round(v * 100) / 100;
const SEM_PEDIDOS: PedidosPendentes = { juntar: [], sair: new Set() };

const FERRAMENTAS: Record<Ferramenta, { nome: string; icone: ComponentType<{ className?: string }> }> = {
  mao: { nome: "Mão", icone: Hand },
  sala: { nome: "Sala", icone: Square },
  parede: { nome: "Parede", icone: BrickWall },
  porta: { nome: "Porta", icone: DoorOpen },
  janela: { nome: "Janela", icone: AppWindow },
  objeto: { nome: "Objetos", icone: Armchair },
  escadas: { nome: "Escadas", icone: IconeEscada },
  pintar: { nome: "Pintar", icone: Paintbrush },
  apagar: { nome: "Apagar", icone: Hammer },
};
/** O nome na barra de baixo (a porta e a janela partilham o botão «Vãos») e o nome completo (para o rato e o leitor de ecrã). */
const NOME_NA_BARRA: Partial<Record<Ferramenta, { curto: string; longo: string }>> = { porta: { curto: "Vãos", longo: "Portas e janelas" } };

/** Se a cena falhar, o editor continua de pé: diz o que se passou e deixa tentar de novo ou sair. */
class FalhaCena extends Component<{ aoTentar: () => void; children: ReactNode }, { falhou: boolean }> {
  state = { falhou: false };
  static getDerivedStateFromError() { return { falhou: true }; }
  componentDidCatch(e: unknown) { console.warn("[Construir] a cena falhou:", e); }
  render() {
    if (!this.state.falhou) return this.props.children;
    return (
      <div role="status" className="grid h-full place-items-center p-6 text-center text-sm">
        <div className="space-y-3">
          <p>O 3D não abriu neste momento. O que já construiu continua aqui.</p>
          <Button variant="outline" className="min-h-11 rounded-none" onClick={this.props.aoTentar}>Tentar de novo</Button>
        </div>
      </div>
    );
  }
}

/**
 * Com mudanças por guardar, o «Guardar» fica com um anel parado e pulsa três vezes (quem pediu menos movimento só vê o anel). Com o
 * foco do teclado em cima, o pulso para: o anel do foco tem de se ver.
 */
const ESTILO = `
@keyframes construtor-pulso { 0%, 100% { box-shadow: 0 0 0 0 hsl(var(--primary) / 0); } 50% { box-shadow: 0 0 0 5px hsl(var(--primary) / 0.32); } }
.construtor-pulso { outline: 2px solid hsl(var(--primary) / 0.55); outline-offset: 2px; animation: construtor-pulso 1.8s ease-in-out 3; }
.construtor-pulso:focus-visible { animation: none; }
@keyframes construtor-entra { from { transform: translateY(10px); opacity: 0; } to { transform: none; opacity: 1; } }
.construtor-entra { animation: construtor-entra 160ms ease-out; }
@media (prefers-reduced-motion: reduce) { .construtor-pulso, .construtor-entra { animation: none; } }
`;

const botaoDaVista = cn("grid h-11 w-11 place-items-center border border-border bg-background/95 text-foreground hover:border-foreground", foco);
/** O aspeto de um botão desligado que continua a receber o foco (aria-disabled): esbatido e sem reagir ao rato. */
const DESLIGADO = "pointer-events-none opacity-50";
/**
 * As confirmações do que antes só dava um som (pousou, rodou, apagou, criou): vão sempre para a zona que o leitor de ecrã lê;
 * com `true` aparecem também à vista, por cima do 3D.
 */
const CONFIRMACOES_A_VISTA = false;
/** Um recado por cima do 3D. `discreto`: só para o leitor de ecrã. `n` conta os recados (o mesmo texto duas vezes volta a ler-se). */
interface Recado { texto: string; tom: "info" | "erro"; discreto: boolean; n: number }
/** As setas: para onde levam (x, z) e como se diz. Com a vista por omissão, é o que se vê no ecrã. */
const SETAS: Readonly<Record<string, readonly [number, number, string]>> = {
  ArrowLeft: [-1, 0, "para a esquerda"], ArrowRight: [1, 0, "para a direita"], ArrowUp: [0, -1, "para trás"], ArrowDown: [0, 1, "para a frente"],
};
/** O nome de uma peça do piso, para dizer o que se apagou. */
function nomeDoItem(p: PisoC, item: ItemRef): string {
  if (item.tipo === "sala") return p.salas.find((s) => s.id === item.id)?.nome || "Sala";
  if (item.tipo === "parede") return "Parede";
  if (item.tipo === "abertura") return p.aberturas.find((a) => a.id === item.id)?.tipo === "janela" ? "Janela" : "Porta";
  if (item.tipo === "ligacao") { const l = (p.ligacoes ?? []).find((i) => i.id === item.id); return l ? NOME_LIGACAO[l.tipo] : "Escada"; }
  if (item.tipo === "objeto") { const o = p.objetos.find((i) => i.id === item.id); return (o ? modeloPorId(o.modelo)?.nome : undefined) ?? "Objeto"; }
  return "Equipamento";
}

export function Construtor({
  nomeEdificio, edificioId, ativos, inicial, aviso, aGravar, semGuardar = false, aoGuardar, aoSair, papel = "equipa", pedidosPendentes, aoPedirEquipamento, aoPedirTirar, aoCriarAtivo, aoRetirarAtivo, saude, saudeALer, tecnicos,
}: ConstrutorProps) {
  const [estado, setEstado] = useState<Estado>(() => ({ c: inicial, mov: {} }));
  const passado = useRef<Estado[]>([]);
  const futuro = useRef<Estado[]>([]);
  const [, redesenhar] = useState(0);
  const guardado = useRef<Estado>(estado);
  const [nivelPedido, setNivel] = useState(() => (pisoDaConstrucao(inicial, 0) ? 0 : inicial.pisos[0]?.nivel ?? 0));
  const [ferramenta, setFerramenta] = useState<Ferramenta>("mao");
  /** O que está na mão, pronto a pousar. */
  const [mao, setMao] = useState<NaMao | null>(null);
  /** O equipamento novo que está na mão (o nome e a forma que o formulário recolheu). */
  const [equipamento, setEquipamento] = useState<EquipamentoNovo | null>(null);
  const [qualLigacao, setQualLigacao] = useState<TipoLigacao>("escada");
  const [rot, setRot] = useState<Rot>(0);
  const [sel, setSel] = useState<ItemRef | null>(null);
  const [arrasto, setArrasto] = useState<{ item: ItemRef; cabe: boolean } | null>(null);
  const [nasceu, setNasceu] = useState<string | null>(null);
  const [recentes, setRecentes] = useState<string[]>([]);
  const [gaveta, setGaveta] = useState(true);
  const [novoEq, setNovoEq] = useState(false);
  /** O «Novo equipamento» aberto a partir de uma falta da sala: já com o tipo e um nome. */
  const [novoEqInicial, setNovoEqInicial] = useState<{ forma: string; nome: string } | null>(null);
  const [aTratar, setATratar] = useState(false);
  const [aConfirmarTirar, setAConfirmarTirar] = useState<string | null>(null);
  /** Com a ferramenta Apagar: o que fica a vermelho antes de se apagar (o rato por cima, ou o primeiro toque do dedo). */
  const [marcado, setMarcado] = useState<ItemRef | null>(null);
  /** A última sala que se escolheu: «Pousar» deixa lá o que vem na mão (o catálogo abre-se muitas vezes a partir de uma sala). */
  const [idSalaDoPouso, setIdSalaDoPouso] = useState<string | null>(null);
  const [vista, setVista] = useState<"3d" | "cima">("3d");
  const [enquadrar, setEnquadrar] = useState(0);
  const [girar, setGirar] = useState(0);
  const [paredes, setParedes] = useState<ModoParedes>(() => { try { return lerModoParedes(window.localStorage.getItem(CHAVE_PAREDES)); } catch { return "meio"; } });
  /** Ver o edifício por fora: as paredes inteiras, os andares de cima e os telhados (preferência guardada neste aparelho). */
  const [verTelhado, setVerTelhado] = useState(() => { try { return window.localStorage.getItem(CHAVE_TELHADO) === "1"; } catch { return false; } });
  const [modoPintar, setModoPintar] = useState<ModoPintar>("paredes");
  const [acabPintar, setAcabPintar] = useState<IdAcab>("azul");
  const [chaoPintar, setChaoPintar] = useState<IdChao>("madeira");
  const [contaGotas, setContaGotas] = useState(false);
  // o painel de construção (computador): um pedido ao catálogo (a árvore do edifício em corte abre «Exterior») e se foi por lá
  const [pedidoCatalogo, setPedidoCatalogo] = useState<{ menu: TipoMenu; separador: string; n: number } | null>(null);
  const [exterior, setExterior] = useState(false);
  // dia ou noite (só a vista: não se grava)
  const [noite, setNoite] = useState(false);
  // «Ver a viver»: pessoas a andar pelo edifício (também só a vista)
  const [aViver, setAViver] = useState(false);
  // o dia real (fase C): com o «Ver a viver», a hora de Lisboa e o horário decidem quanta gente há e se é noite; «Ver um dia de
  // trabalho» mostra o edifício cheio a qualquer hora (para mostrar a alguém à noite)
  const [diaSimulado, setDiaSimulado] = useState(false);
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    if (!aViver) return;
    setAgora(new Date());
    const t = setInterval(() => setAgora(new Date()), 30_000);
    return () => clearInterval(t);
  }, [aViver]);
  const momento = useMemo(() => momentoDoEdificio(agora), [agora]);
  // o estilo das próximas portas e janelas (como se escolhe a variante antes de pousar, nos jogos)
  const [estiloPorta, setEstiloPorta] = useState<string>(ESTILO_PORTA_POR_OMISSAO);
  const [estiloJanela, setEstiloJanela] = useState<string>(ESTILO_JANELA_POR_OMISSAO);
  const [desafiosAbertos, setDesafiosAbertos] = useState(false);
  /** O painel «O seu edifício» (a saúde e o ambiente juntos). */
  const [edificioAberto, setEdificioAberto] = useState(false);
  /** Conta as festas (desafios cumpridos nesta sessão): muda a chave dos confetes e da medalha. */
  const [festa, setFesta] = useState(0);
  /** Com a ferramenta Pintar e o rato: a face de parede debaixo dele. */
  const [faceMarcada, setFaceMarcada] = useState<FaceParede | null>(null);
  const [recado, setRecadoAgora] = useState<Recado | null>(null);
  const nRecado = useRef(0);
  /** Os atalhos de uma só tecla (R, «?», 1 a 8) estão ligados (preferência guardada neste aparelho). */
  const [atalhos, setAtalhos] = useState(lerAtalhos);
  const [aSair, setASair] = useState(false);
  const [menuPiso, setMenuPiso] = useState(false);
  const [ajuda, setAjuda] = useState(false);
  const [cena, setCena] = useState(0);
  // o modo foto (a cena com o ecrã todo, sem botões) e a coleção (fase D)
  const [foto, setFoto] = useState(false);
  const [colecaoAberta, setColecaoAberta] = useState(false);
  const captura = useRef<(() => string | null) | null>(null);
  const [somLigado, mudarSom] = useSom();
  const lateral = useLadoALado();
  const pedidos = pedidosPendentes ?? SEM_PEDIDOS;
  const ferramentas = FERRAMENTAS_DO_PAPEL[papel];

  // o estado mais recente, para as mudanças não dependerem de quando o React volta a desenhar
  const atual = useRef(estado);
  atual.current = estado;
  const { c, mov } = estado;
  // o piso à vista existe sempre: se «Anular» tirou o piso onde se estava, passa-se para o RC (ou para o primeiro que houver)
  const nivel = pisoDaConstrucao(c, nivelPedido) ? nivelPedido : pisoDaConstrucao(c, 0) ? 0 : c.pisos[0]!.nivel;
  const piso = pisoDaConstrucao(c, nivel)!;
  // o ambiente das salas (estrelas): o deste piso e o do edifício todo
  const estrelasAntes = useRef<{ nivel: number; m: Map<string, number> } | null>(null);
  /** Uma sala acabou de subir de estrelas (o «+★» na cena). */
  const [festaSala, setFestaSala] = useState<{ salaId: string; estrelas: number; n: number } | null>(null);
  const antesDoArrasto = useRef<Estado | null>(null);
  const aGuardarAgora = useRef(false);
  const sujo = estado !== guardado.current;

  // um recado curto por cima do 3D (some sozinho: fica pelo menos 5 segundos, e mais se o texto for comprido)
  useEffect(() => {
    if (!recado) return;
    const t = setTimeout(() => setRecadoAgora(null), Math.max(5000, 70 * recado.texto.length));
    return () => clearTimeout(t);
  }, [recado]);
  const avisar = useCallback((texto: string, tom: Recado["tom"] = "info", discreto = false) => {
    nRecado.current += 1;
    setRecadoAgora({ texto, tom, discreto, n: nRecado.current });
  }, []);
  /** Diz em texto o que antes só dava um som (para quem não ouve ou usa leitor de ecrã). */
  const confirmar = useCallback((texto: string) => avisar(texto, "info", !CONFIRMACOES_A_VISTA), [avisar]);
  const erro = useCallback((texto: string) => { tocar("erro"); avisar(texto, "erro"); }, [avisar]);

  /** Uma mudança que fica na história (anular volta atrás). */
  const mudar = useCallback((fn: (e: Estado) => Estado) => {
    const antes = atual.current, depois = fn(antes);
    if (depois === antes) return;
    passado.current = [...passado.current.slice(-MAX_HISTORIA + 1), antes];
    futuro.current = [];
    atual.current = depois;
    setEstado(depois);
  }, []);
  const mudarOPiso = useCallback((fn: (p: PisoC) => PisoC) => mudar((e) => {
    const novo = mudarPiso(e.c, nivel, fn);
    return novo.pisos.every((p, i) => p === e.c.pisos[i]) ? e : { ...e, c: novo };
  }), [mudar, nivel]);
  const desfazer = useCallback(() => {
    if (antesDoArrasto.current) return; // a meio de um arrasto não se anula
    const antes = passado.current.pop();
    if (!antes) return;
    futuro.current.push(atual.current);
    atual.current = antes;
    setEstado(antes);
    setSel(null);
    redesenhar((n) => n + 1);
  }, []);
  const refazer = useCallback(() => {
    if (antesDoArrasto.current) return;
    const depois = futuro.current.pop();
    if (!depois) return;
    passado.current.push(atual.current);
    atual.current = depois;
    setEstado(depois);
    setSel(null);
    redesenhar((n) => n + 1);
  }, []);

  // Os equipamentos e postos sem posição gravada arrumam-se sozinhos à volta do que está construído; se nada os segurasse, saltavam
  // de sítio a cada sala nova. Por isso ficam onde estavam ao abrir (e gravam-se aí, para o 3D do edifício mostrar o mesmo).
  // Os que pertencem a um espaço ligado a uma sala não se seguram: andam com a sala.
  const aoAbrir = useRef<Record<string, { x: number; z: number }> | null>(null);
  if (!aoAbrir.current) {
    const p0 = gerarPlanta(ativos, { construcao: inicial });
    aoAbrir.current = {};
    for (const a of ativos) {
      const col = p0.porAtivo[a.id];
      if (a.tipo !== "espaco" && col?.automatica) aoAbrir.current[a.id] = { x: arred2(col.x + p0.origemX), z: arred2(col.z + p0.origemZ) };
    }
  }
  const espacosLigados = useMemo(() => new Set(c.pisos.flatMap((p) => p.salas.map((s) => s.ativoId)).filter(Boolean) as string[]), [c]);
  const seguros = useMemo(() => {
    const out: Record<string, { x: number; z: number }> = {};
    for (const a of ativos) {
      const p = aoAbrir.current?.[a.id];
      if (p && !(a.espaco_id && espacosLigados.has(a.espaco_id))) out[a.id] = p;
    }
    return out;
  }, [ativos, espacosLigados]);
  // a planta com o que está construído agora: diz onde fica cada equipamento e posto (e a rotação de cada um)
  const planta = useMemo(() => gerarPlanta(ativos, { construcao: c, provisorias: { ...seguros, ...mov } }), [ativos, c, mov, seguros]);
  const chave = `n:${nivel}`;
  const idsDoPiso = useMemo(() => planta.pisos.find((p) => p.chave === chave)?.ids ?? [], [planta, chave]);
  /** Os equipamentos e postos de um piso da planta (pela chave), em coordenadas absolutas. */
  const ativosDaChave = useCallback((k: string): AtivoNoPiso[] => (planta.pisos.find((p) => p.chave === k)?.ids ?? []).flatMap((id) => {
    const col = planta.porAtivo[id];
    const a = ativos.find((x) => x.id === id);
    if (!col || !a || col.tipo === "espaco") return [];
    return [{ id, nome: a.nome, x: arred2(col.x + planta.origemX), z: arred2(col.z + planta.origemZ), c: col, rot: col.rot ?? 0, aSair: pedidos.sair.has(id) }];
  }), [planta, ativos, pedidos.sair]);
  const ativosNoPiso = useMemo(() => ativosDaChave(chave), [ativosDaChave, chave]);
  // os equipamentos reais de cada sala (a climatização conta para o ambiente): pela posição na planta ou pela ligação ao espaço
  const equipamentosDoPiso = useCallback<EquipamentosDoPiso>((p) => equipamentosPorSala(p, ativosDaChave(`n:${p.nivel}`)
    .flatMap((a) => { const at = ativos.find((x) => x.id === a.id); return at?.tipo === "equipamento" ? [{ id: a.id, forma: a.c.forma, espacoId: at.espaco_id ?? null, x: a.x, z: a.z }] : []; })), [ativosDaChave, ativos]);
  const equipDoPiso = useMemo(() => equipamentosDoPiso(piso), [equipamentosDoPiso, piso]);
  const ambientes = useMemo(() => ambientesDoPiso(piso, equipDoPiso), [piso, equipDoPiso]);
  const ambEdificio = useMemo(() => ambienteDoEdificio(c, equipamentosDoPiso), [c, equipamentosDoPiso]);
  const desafios = useMemo(() => estadoDosDesafios(c, equipamentosDoPiso), [c, equipamentosDoPiso]);
  // o edifício vivo (fase C): as queixas das salas pelo estado real dos equipamentos, os corações com tudo em dia e os técnicos
  const vivo = useMemo(() => {
    const equip = ativosNoPiso.flatMap((a) => {
      const at = ativos.find((x) => x.id === a.id);
      if (at?.tipo !== "equipamento") return [];
      const problema = (at.estado != null && at.estado !== "ok") || !!saude?.barras[a.id]?.problema;
      return [{ id: a.id, forma: a.c.forma, espacoId: at.espaco_id ?? null, x: a.x, z: a.z, problema }];
    });
    const tecs: TecnicoNaCena[] = (tecnicos ?? []).flatMap((t) => {
      const a = ativosNoPiso.find((x) => x.id === t.ativoId);
      if (!a) return [];
      const { caminho, olhar } = percursoDoTecnico(piso, { x: a.x, z: a.z });
      return [{ id: t.tarefaId, nome: t.nome, caminho, olhar, progresso: progressoDaTarefa(t.checkin, t.duracaoMin, agora, t.concluida), concluida: t.concluida }];
    });
    return { queixas: queixasDoPiso(piso, equip), coracoes: tudoEmDia(saude?.contagens), ocupacao: (diaSimulado ? "cheio" : momento.ocupacao) as Ocupacao, tecnicos: tecs };
  }, [ativosNoPiso, ativos, saude, tecnicos, piso, agora, diaSimulado, momento.ocupacao]);
  // os desafios calculam-se da construção (nada se grava à parte)
  const feitosAntes = useRef(desafios.feitos);

  // um desafio cumprido nesta sessão: festa (confetes, som e recado); anular não tira pontos a ninguém, só deixa de contar
  useEffect(() => {
    const novos = desafiosNovos(feitosAntes.current, desafios.feitos);
    feitosAntes.current = desafios.feitos;
    if (!novos.length || papel !== "equipa") return;
    const ganhos = novos.reduce((t, d) => t + d.pontos, 0);
    setFesta((n) => n + 1);
    tocar("conquista");
    avisar(`Desafio cumprido: ${novos.map((d) => d.nome).join(", ")} (+${ganhos} pontos). ${desafios.nivel}, ${desafios.pontos} pontos.`);
  }, [desafios, papel, avisar]);

  // uma sala subiu de estrelas: «+★» por cima dela, som e recado; às 5 estrelas, confetes. A meio de um arrasto não conta (só ao largar).
  useEffect(() => {
    if (antesDoArrasto.current) return;
    const agora = new Map([...ambientes].map(([id, a]) => [id, a.estrelas] as [string, number]));
    const antes = estrelasAntes.current;
    estrelasAntes.current = { nivel, m: agora };
    if (!antes || antes.nivel !== nivel) return;
    const subiu = salasQueSubiram(antes.m, agora)[0];
    if (!subiu) return;
    const [id, , e] = subiu;
    const nome = piso.salas.find((s) => s.id === id)?.nome ?? "A sala";
    setFestaSala((f) => ({ salaId: id, estrelas: e, n: (f?.n ?? 0) + 1 }));
    tocar("conquista");
    if (e === 5) setFesta((n) => n + 1);
    const proxima = ambientes.get(id)?.faltas[0];
    avisar(e === 5 ? `${nome}: 5 corações, ambiente perfeito!` : `${nome} subiu para ${e} ${e === 1 ? "coração" : "corações"}.${proxima ? ` A seguir: ${proxima.texto.toLowerCase()} (+${proxima.pontos}).` : ""}`);
  }, [ambientes, nivel, piso, avisar]);

  const espacosDoPiso = useMemo(() => idsDoPiso.map((id) => ativos.find((a) => a.id === id)).filter((a): a is AtivoPlanta => !!a && a.tipo === "espaco"), [idsDoPiso, ativos]);
  const espacosPorLigar = espacosDoPiso.filter((a) => !espacosLigados.has(a.id));
  /** Os equipamentos pedidos para este piso, à espera da BMG. */
  const aEspera = useMemo<EquipamentoAEspera[]>(
    () => pedidos.juntar.filter((j) => j.nivel === nivel).map((j) => ({ id: j.pedidoId, nome: j.nome, modelo: j.modelo, forma: j.forma, x: j.x, z: j.z, rot: j.rot })),
    [pedidos.juntar, nivel],
  );

  const pisoDeBaixo = useMemo(() => [...c.pisos].filter((p) => p.nivel < nivel).sort((a, b) => b.nivel - a.nivel)[0] ?? null, [c, nivel]);
  const pisoDeCima = useMemo(() => [...c.pisos].filter((p) => p.nivel > nivel).sort((a, b) => a.nivel - b.nivel)[0] ?? null, [c, nivel]);
  // O edifício inteiro: os andares por baixo deste (do rés-do-chão para cima) desenham-se inteiros, cada um 3 m mais abaixo, e o
  // relvado fica ao nível do rés-do-chão. Os de cima escondem-se (como no jogo). Numa cave vê-se só a cave.
  // O que leva telhado em cada piso: só se refaz quando muda a forma das salas (não a cada objeto arrastado).
  const zonasGuardadas = useRef<{ chave: string; mapa: Map<number, Ret[]> } | null>(null);
  const chaveZonas = chaveDasSalas(c.pisos);
  if (zonasGuardadas.current?.chave !== chaveZonas) zonasGuardadas.current = { chave: chaveZonas, mapa: zonasDoEdificio(c.pisos) };
  const zonasPorNivel = zonasGuardadas.current.mapa;
  const andaresAbaixo = useMemo<AndarAbaixo[]>(() => {
    if (nivel <= 0) return [];
    const ordem = [...c.pisos].sort((a, b) => a.nivel - b.nivel);
    const aqui = ordem.findIndex((p) => p.nivel === nivel);
    return ordem.flatMap((p, i) => (p.nivel >= 0 && i < aqui ? [{ piso: p, y: (i - aqui) * ALTURA_ANDAR, ativos: ativosDaChave(`n:${p.nivel}`), buracos: buracosDoPiso(c, p.nivel), zonas: zonasPorNivel.get(p.nivel) ?? [] }] : []));
  }, [c, nivel, ativosDaChave, zonasPorNivel]);
  // com o telhado à vista, os andares de cima também se desenham (o edifício inteiro por fora)
  const andaresAcima = useMemo<AndarAbaixo[]>(() => {
    if (!verTelhado || nivel < 0) return [];
    const ordem = [...c.pisos].sort((a, b) => a.nivel - b.nivel);
    const aqui = ordem.findIndex((p) => p.nivel === nivel);
    return ordem.flatMap((p, i) => (i > aqui ? [{ piso: p, y: (i - aqui) * ALTURA_ANDAR, ativos: ativosDaChave(`n:${p.nivel}`), buracos: buracosDoPiso(c, p.nivel), zonas: zonasPorNivel.get(p.nivel) ?? [] }] : []));
  }, [c, nivel, verTelhado, ativosDaChave, zonasPorNivel]);
  const telhado: TelhadoC = c.telhado ?? TELHADO_POR_OMISSAO;
  // a coleção (fase D): o que o edifício já ganhou com a saúde (conquistas e estrelas) e o tema da época que se vê
  const hoje = diaLisboa(new Date());
  const col = useMemo(() => colecao({ conquistas: saude?.conquistas ?? [], estrelas: saude?.estrelas ?? 0, hoje }), [saude, hoje]);
  const fechadasParede = useMemo(() => fechadas(col.pecas, "padrao"), [col]);
  const fechadasTelha = useMemo(() => fechadas(col.pecas, "telha"), [col]);
  const tema = temaVisivel(c.tema, hoje);
  const avisarFechada = useCallback((nome: string, como: string) => avisar(`${nome} é da coleção. ${como}.`), [avisar]);
  // as peças acabadas de ganhar: festa uma vez por peça (fica guardado neste aparelho); na primeira vez só se guarda o que já havia
  const [novasColecao, setNovasColecao] = useState(0);
  useEffect(() => {
    if (!edificioId || !saude || saudeALer) return;
    const chave = `bmg-colecao:${edificioId}`;
    let guardadas: string[] | null = null;
    try {
      const v: unknown = JSON.parse(window.localStorage.getItem(chave) ?? "null");
      guardadas = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null;
    } catch { guardadas = null; }
    const { novas, guardar } = pecasNovas(guardadas, col.pecas);
    try { window.localStorage.setItem(chave, JSON.stringify(guardar)); } catch { /* sem memória: festeja-se outra vez noutra sessão */ }
    if (!novas.length) return;
    setNovasColecao(novas.length);
    setFesta((n) => n + 1);
    tocar("conquista");
    avisar(`Nova na coleção: ${novas.map((x) => x.nome).join(", ")}. Veja em «Coleção».`);
  }, [edificioId, saude, saudeALer, col, avisar]);
  // a pintar: a parede debaixo do rato já aparece com a tinta escolhida (só se vê; grava-se ao tocar)
  const pisoVisto = useMemo(
    () => (ferramenta === "pintar" && modoPintar === "paredes" && !contaGotas && faceMarcada ? pintarFace(piso, faceMarcada, acabPintar, c.fachada) : piso),
    [ferramenta, modoPintar, contaGotas, faceMarcada, piso, acabPintar, c.fachada],
  );
  /** O que ocupa lugar neste piso além da construção: os ativos, os pedidos à espera e os buracos das ligações do piso de baixo. */
  const ocupantes = useMemo(() => ocupantesDoPiso([
    ...ativosNoPiso.map((a) => ({ id: a.id, x: a.x, z: a.z, forma: a.c.forma, larg: a.c.larg, prof: a.c.prof, rot: a.rot, modelo: a.c.modelo })),
    ...aEspera.map((e) => {
      const m = (e.modelo ? modeloPorId(e.modelo) : undefined) ?? modeloDoAtivo(e.forma);
      return { id: `espera:${e.id}`, x: e.x, z: e.z, forma: e.forma, larg: m?.larg ?? 0.6, prof: m?.prof ?? 0.6, rot: e.rot };
    }),
  ], buracosDoPiso(c, nivel)), [ativosNoPiso, aEspera, c, nivel]);

  // o que há (construído e ativos); a grelha é isso com muita folga, e a câmara enquadra isso com pouca
  const { area, areaCamara, areaFoto } = useMemo<{ area: Limites; areaCamara: Limites; areaFoto: Limites }>(() => {
    let l = limitesDaConstrucao(c);
    for (const p of planta.pisos) for (const id of p.ids) {
      const col = planta.porAtivo[id];
      if (!col || col.tipo === "espaco") continue;
      const x = col.x + planta.origemX, z = col.z + planta.origemZ;
      l = l ? { minX: Math.min(l.minX, x), minZ: Math.min(l.minZ, z), maxX: Math.max(l.maxX, x), maxZ: Math.max(l.maxZ, z) } : { minX: x, minZ: z, maxX: x, maxZ: z };
    }
    const b = l ?? { minX: 0, minZ: 0, maxX: 12, maxZ: 8 };
    const com = (fx: number, fz: number): Limites => ({ minX: Math.floor(b.minX - fx), minZ: Math.floor(b.minZ - fz), maxX: Math.ceil(b.maxX + fx), maxZ: Math.ceil(b.maxZ + fz) });
    const falta = (min: number, lado: number) => Math.max(0, (min - lado) / 2);
    return {
      area: com(14 + falta(12, b.maxX - b.minX), 14 + falta(8, b.maxZ - b.minZ)),
      areaCamara: com(2 + falta(12, b.maxX - b.minX), 2 + falta(8, b.maxZ - b.minZ)),
      // 21/12 (visto no ar): a foto enquadra o edifício justo, senão um edifício de uma sala ficava perdido na relva
      areaFoto: com(1.5, 1.5),
    };
  }, [c, planta]);

  // ------------------------------------------------------------------------------------------------ ferramentas e mão
  const escolherFerramenta = (f: Ferramenta) => {
    if (!temFerramenta(papel, f)) return;
    setFaceMarcada(null);
    setFerramenta(f);
    if (f !== "mao") setSel(null);
    setMenuPiso(false);
    setNovoEq(false);
    setEquipamento(null);
    setAConfirmarTirar(null);
    setMarcado(null);
    setMao(f === "escadas" ? { tipo: "ligacao", qual: qualLigacao } : null);
    if (f === "objeto") setGaveta(true);
    tocar("escolher");
  };
  /** Larga o que está na mão e volta à Mão. */
  const largar = () => { setMao(null); setEquipamento(null); setNovoEq(false); setFerramenta("mao"); };
  const escolherModelo = (id: string) => {
    if (!modeloPorId(id)) return;
    setMao({ tipo: "objeto", modelo: id });
    setEquipamento(null);
    setRecentes((l) => juntarRecente(l, id));
    setGaveta(false);
    tocar("escolher");
  };
  const trocarLigacao = (q: TipoLigacao) => { setQualLigacao(q); setMao({ tipo: "ligacao", qual: q }); tocar("escolher"); };
  const podeEquipamento = (papel === "cliente" ? !!aoPedirEquipamento : !!aoCriarAtivo) && modelosDeEquipamento().length > 0;
  const abrirNovoEquipamento = (inicial: { forma: string; nome: string } | null = null) => {
    if (!nivelAceitaEquipamento(nivel)) { erro(`No piso «${nomePiso(nivel)}» não se juntam equipamentos aqui: junte-o na ficha do edifício.`); return; }
    setNovoEqInicial(inicial);
    // o formulário vive na gaveta do catálogo (no telemóvel só se vê com os objetos à vista): vindo de uma falta, abre-se lá
    if (temFerramenta(papel, "objeto")) setFerramenta("objeto");
    setMao(null);
    setEquipamento(null);
    setNovoEq(true);
    setGaveta(true);
  };
  const equipamentoPronto = (e: EquipamentoNovo) => {
    setEquipamento(e);
    setMao({ tipo: "equipamento", modelo: e.modelo });
    setNovoEq(false);
    setGaveta(false);
    tocar("escolher");
  };

  // ------------------------------------------------------------------------------------------------ o que a cena pede
  const aoCriarSala = (ax: number, az: number, bx: number, bz: number) => {
    if (!podeMexer(papel, "sala", "criar")) return;
    const s = novaSala(piso, ax, az, bx, bz);
    if (!s) { erro("A sala tem de ter pelo menos 1 m de lado."); return; }
    mudarOPiso((p) => ({ ...p, salas: [...p.salas, s] }));
    setSel({ tipo: "sala", id: s.id });
    tocar("desenhar");
    confirmar(`Sala criada: ${medidasDaSala(s.larg, s.prof)}.`);
  };
  const aoCriarParede = (ax: number, az: number, bx: number, bz: number) => {
    if (!podeMexer(papel, "parede", "criar")) return;
    const w = novaParede(piso, ax, az, bx, bz);
    if (!w) { erro("A parede tem de ter pelo menos meio metro."); return; }
    const fecho = fecharSalas({ ...piso, paredes: [...piso.paredes, w] }, w);
    // as salas novas têm de ser as mesmas que se escolhem e se anunciam (os ids nascem aqui)
    mudarOPiso((p) => (p === piso ? fecho.piso : fecharSalas({ ...p, paredes: [...p.paredes, w] }, w).piso));
    tocar("desenhar");
    avisarFecho(fecho, "Parede criada.");
  };
  /** Depois de uma parede nova ou mudada: as áreas que ela fechou passaram a sala (a primeira fica escolhida). */
  const avisarFecho = (fecho: ReturnType<typeof fecharSalas>, semNada: string | null) => {
    const s = fecho.novas[0];
    if (s) {
      setSel({ tipo: "sala", id: s.id });
      tocar("conquista");
      avisar(fecho.novas.length === 1 ? `A área fechou e passou a sala: ${s.nome}, ${medidasDaSala(s.larg, s.prof)}.` : `As áreas fecharam e passaram a ${fecho.novas.length} salas.`);
    } else if (fecho.irregulares) avisar("A área fechada não é retangular: para ser sala, feche-a em retângulos (uma sala em cada parte).");
    else if (semNada) confirmar(semNada);
  };
  const pousarEquipamento = async (onde: { x: number; z: number; rot: Rot }) => {
    const eq = equipamento;
    if (!eq || aTratar) return;
    const d: DadosJuntar = { nome: eq.nome, forma: eq.forma, modelo: eq.modelo, nivel, x: onde.x, z: onde.z, rot: onde.rot };
    setATratar(true);
    try {
      let ok = false;
      if (papel === "cliente") ok = (await aoPedirEquipamento?.(d)) ?? false;
      else {
        const r = (await aoCriarAtivo?.(d)) ?? false;
        ok = !!r;
        // o ativo novo nasce virado para a frente: a rotação com que foi pousado fica na planta (grava-se com ela)
        if (typeof r === "string" && onde.rot) mudar((e) => ({ ...e, c: { ...e.c, rotacoes: { ...(e.c.rotacoes ?? {}), [r]: onde.rot } } }));
      }
      // o aviso de sucesso ou de erro já sai de quem grava: aqui só o som e a mão
      if (ok) { tocar("pousar"); largar(); } else tocar("erro");
    } catch (e) {
      console.warn("[Construir] o equipamento não ficou pedido nem criado:", e);
      tocar("erro");
    } finally {
      setATratar(false);
    }
  };
  /** Pousa o que está na mão neste ponto. Devolve o que nasceu (um objeto ou uma ligação), «equipamento» se seguiu o pedido ou a criação, ou null se não deu. */
  const pousarEm = (ponto: { x: number; z: number }): ItemRef | "equipamento" | null => {
    if (!mao || aTratar) return null;
    // se não cabe no sítio do dedo mas cabe mesmo ao lado (na mesma sala), fica ao lado; senão diz-se no que bate
    const ajuda = pousoComAjuda(piso, mao, ponto.x, ponto.z, rot, ocupantes);
    const onde = ajuda.pouso;
    if (!onde.cabe) {
      if (mao.tipo === "objeto" && piso.objetos.length >= LIMITES.objetos) erro("Este piso já não leva mais objetos.");
      else erro(textoDoBloqueio(ajuda.bloqueio, (id) => ativos.find((a) => a.id === id)?.nome));
      // o objeto que estorva dá um salto, para se ver qual é
      if (ajuda.bloqueio?.tipo === "objeto") setNasceu(ajuda.bloqueio.id);
      return null;
    }
    const aoLado = ajuda.desviou ? " Ali não cabia: ficou mesmo ao lado." : "";
    // quando ficou ao lado, diz-se à vista (senão parecia que o objeto fugiu)
    const dizer = ajuda.desviou ? (t: string) => avisar(t) : confirmar;
    if (mao.tipo === "equipamento") { void pousarEquipamento(onde); return "equipamento"; }
    if (mao.tipo === "ligacao") {
      if (!podeMexer(papel, "ligacao", "criar")) return null;
      const l = novaLigacao(piso, mao.qual, onde.x, onde.z, onde.rot);
      if (!l) { erro("Não cabe aqui."); return null; }
      mudarOPiso((p) => ({ ...p, ligacoes: [...(p.ligacoes ?? []), l] }));
      tocar("pousar");
      if (pisoDeCima) avisar(`${NOME_LIGACAO[mao.qual]} pousada: sobe para ${nomePiso(pisoDeCima.nivel)}.`.replace("Elevador pousada", "Elevador pousado"));
      else dizer(`Pousou: ${NOME_LIGACAO[mao.qual]}.${aoLado}`);
      return { tipo: "ligacao", id: l.id };
    }
    const o = objetoPousado(piso, mao.modelo, onde, mao.tipo === "objeto" ? mao.cor : null);
    if (!o) { erro("Este piso já não leva mais objetos."); return null; }
    mudarOPiso((p) => ({ ...p, objetos: [...p.objetos, o] }));
    setNasceu(o.id);
    tocar("pousar");
    dizer(`Pousou: ${modeloPorId(mao.modelo)?.nome ?? "Objeto"}.${aoLado}`);
    return { tipo: "objeto", id: o.id };
  };
  const aoPousar = (ponto: { x: number; z: number }) => { pousarEm(ponto); };
  /**
   * «Pousar ao centro»: pousa o que está na mão a meio do piso (do que lá está construído; num piso vazio, a meio do que a câmara
   * enquadra), pelas mesmas regras de um toque no chão. O objeto ou a ligação ficam escolhidos, para as setas os levarem ao sítio.
   */
  const pousarAoCentro = () => {
    if (!mao || aTratar) return;
    // com uma sala escolhida antes, pousa nela (a meio, ou no sítio livre mais perto do meio, sem sair dela)
    const alvo = salaDoPouso;
    if (alvo) {
      const meio = { x: alvo.x + alvo.larg / 2, z: alvo.z + alvo.prof / 2 };
      const raio = Math.max(alvo.larg, alvo.prof) / 2;
      const ajuda = pousoComAjuda(piso, mao, meio.x, meio.z, rot, ocupantes, raio);
      if (!ajuda.pouso.cabe) { erro(`Não há lugar para isto em ${alvo.nome || "esta sala"}: liberte espaço ou escolha outra sala.`); return; }
      const feito = pousarEm(ajuda.pouso);
      if (feito && feito !== "equipamento") { largar(); setSel(feito); }
      return;
    }
    const l = limitesDaConstrucao({ ...c, pisos: [piso] }) ?? areaCamara;
    // o centro costuma estar ocupado (uma parede, um móvel): pousa no sítio livre mais perto dele
    const centro = { x: (l.minX + l.maxX) / 2, z: (l.minZ + l.maxZ) / 2 };
    const feito = pousarEm(sitioLivrePerto(piso, mao, centro.x, centro.z, rot, ocupantes) ?? centro);
    if (feito && feito !== "equipamento") { largar(); setSel(feito); }
  };
  const aoTocar = (ponto: { x: number; z: number }, item: ItemRef | null) => {
    setAConfirmarTirar(null);
    if (ferramenta === "porta" || ferramenta === "janela") {
      if (!podeMexer(papel, "abertura", "criar")) return;
      const estilo = ferramenta === "porta" ? estiloPorta : estiloJanela;
      let a = novaAbertura(piso, ferramenta, ponto.x, ponto.z, estilo);
      // um toque dentro da sala, longe da parede, ou num sítio da parede já ocupado: vai para a parede mais perto (até 3 m), no ponto
      // livre dela mais perto do dedo (de 25 em 25 cm, para um lado e para o outro)
      if (!a) {
        const perto = paredeMaisProxima(piso, ponto.x, ponto.z, 3);
        if (perto) {
          const { seg, comp } = perto;
          for (let k = 0; !a && k * 0.25 <= comp; k += 1) {
            for (const lado of k ? [1, -1] : [1]) {
              const s = perto.s + lado * k * 0.25;
              if (s < 0 || s > comp) continue;
              a = novaAbertura(piso, ferramenta, seg.x1 + ((seg.x2 - seg.x1) * s) / comp, seg.z1 + ((seg.z2 - seg.z1) * s) / comp, estilo);
              if (a) break;
            }
          }
        }
      }
      if (!a) { erro(`Toque em cima de uma parede com espaço para a ${ferramenta}.`); return; }
      mudarOPiso((p) => ({ ...p, aberturas: [...p.aberturas, a] }));
      tocar("pousar");
      confirmar(ferramenta === "porta" ? "Porta posta." : "Janela posta.");
      return;
    }
    if (ferramenta === "apagar") {
      if (!item) { setMarcado(null); return; }
      if (item.tipo === "ativo") {
        if (papel === "cliente" && aoPedirTirar) { setFerramenta("mao"); setSel(item); avisar("Um equipamento só sai depois de a BMG validar: peça para o tirar."); }
        else if (papel === "equipa" && aoRetirarAtivo) {
          // tirar um equipamento é na base (não se anula): pede-se sempre a confirmação no botão da barra
          setSel(item);
          setMarcado(item);
          setAConfirmarTirar(item.id);
          avisar(`Carregue em «Confirmar» para tirar ${nomeDoItem(piso, item)} do edifício. Isto não se anula.`);
        } else avisar("Os equipamentos tiram-se na ficha, não aqui.");
        return;
      }
      if (!podeMexer(papel, item, "apagar")) { erro(SO_A_EQUIPA); return; }
      const nome = nomeDoItem(piso, item);
      // primeiro fica a vermelho (com o rato já ficou, ao passar por cima); o segundo toque apaga
      if (!marcado || marcado.tipo !== item.tipo || marcado.id !== item.id) {
        setMarcado(item);
        tocar("escolher");
        avisar(`Toque outra vez para apagar: ${nome}.`);
        return;
      }
      mudarOPiso((p) => apagarItem(p, item));
      setMarcado(null);
      tocar("apagar");
      confirmar(`Apagou: ${nome}.`);
      return;
    }
    if (ferramenta === "objeto" || ferramenta === "escadas") return; // sem nada na mão: escolhe-se primeiro no catálogo
    if (!item) { setSel(null); return; }
    if (!podeMexer(papel, item, "escolher")) {
      setSel(null);
      // tocar no chão de uma sala é o gesto de largar o que estava escolhido: só as peças avisam
      if (item.tipo !== "sala") avisar(SO_A_EQUIPA);
      return;
    }
    setSel(item);
  };
  /** Puxar uma parede da sala escolhida pela pega: a sala cresce ou encolhe desse lado (um passo só na história). */
  const aoPuxar = (fase: "inicio" | "meio" | "fim" | "cancelar", salaId: string, lado: 0 | 1 | 2 | 3, valor: number) => {
    if (!podeMexer(papel, "sala", "mudar")) return;
    if (fase === "inicio") { antesDoArrasto.current = atual.current; setAConfirmarTirar(null); return; }
    const antes = antesDoArrasto.current;
    if (!antes) return;
    if (fase === "cancelar") { atual.current = antes; setEstado(antes); antesDoArrasto.current = null; return; }
    // parte sempre do estado de antes (os passos do meio não se acumulam)
    const novo = mudarPiso(antes.c, nivel, (p) => puxarSala(p, salaId, lado, valor));
    const depois = novo === antes.c ? antes : { ...atual.current, c: novo };
    if (depois.c !== atual.current.c) {
      const s0 = pisoDaConstrucao(atual.current.c, nivel)?.salas.find((s) => s.id === salaId);
      const s1 = pisoDaConstrucao(depois.c, nivel)?.salas.find((s) => s.id === salaId);
      atual.current = depois; setEstado(depois);
      if (fase === "meio" && s0 && s1 && (s0.larg !== s1.larg || s0.prof !== s1.prof)) tocar("escolher");
    }
    if (fase !== "fim") return;
    antesDoArrasto.current = null;
    if (atual.current.c === antes.c) return;
    passado.current = [...passado.current.slice(-MAX_HISTORIA + 1), antes];
    futuro.current = [];
    redesenhar((n) => n + 1);
    tocar("pousar");
    const s = pisoDaConstrucao(atual.current.c, nivel)?.salas.find((i) => i.id === salaId);
    if (s) confirmar(`${s.nome}: ${medidasDaSala(s.larg, s.prof)}.`);
  };
  const aoArrastar = (fase: "inicio" | "meio" | "fim" | "cancelar", item: ItemRef, x: number, z: number) => {
    if (fase === "inicio") {
      // a história guarda o estado de antes do arrasto uma vez só (os passos do meio não contam)
      antesDoArrasto.current = atual.current;
      setSel(item);
      setArrasto({ item, cabe: true });
      setAConfirmarTirar(null);
      return;
    }
    const antes = antesDoArrasto.current;
    if (!antes) return;
    const repor = () => { atual.current = antes; setEstado(antes); };
    if (fase === "cancelar") {
      repor();
      antesDoArrasto.current = null;
      setArrasto(null);
      return;
    }
    const e = atual.current;
    let depois = e;
    let ondeAtivo: { x: number; z: number } | null = null;
    if (item.tipo === "ativo") {
      const nx = arred2(Math.round(x / 0.25) * 0.25), nz = arred2(Math.round(z / 0.25) * 0.25);
      ondeAtivo = { x: nx, z: nz };
      const m = e.mov[item.id];
      if (!m || m.x !== nx || m.z !== nz) depois = { ...e, mov: { ...e.mov, [item.id]: { x: nx, z: nz } } };
    } else {
      const novo = mudarPiso(e.c, nivel, (p) => (item.tipo === "objeto" ? moverObjeto(p, item.id, x, z) : moverItem(p, item, x, z)));
      if (!novo.pisos.every((p, i) => p === e.c.pisos[i])) depois = { ...e, c: novo };
    }
    if (depois !== e) { atual.current = depois; setEstado(depois); }
    // cabe onde está agora? (os outros ocupantes são os do último desenho; o próprio ativo vai com o sítio novo)
    const pisoAgora = pisoDaConstrucao(atual.current.c, nivel) ?? piso;
    const cabe = itemCabe(pisoAgora, item, ondeAtivo ? ocupantes.map((o) => (o.id === item.id ? { ...o, ...ondeAtivo } : o)) : ocupantes);
    if (fase === "meio") {
      setArrasto((a) => (a && a.cabe === cabe && a.item.id === item.id ? a : { item, cabe }));
      return;
    }
    // fim: num sítio onde não cabe, volta ao sítio de origem
    if (!cabe) { repor(); erro("Não cabe aí. Voltou ao sítio."); }
    else if (atual.current !== antes) {
      // uma parede mudada de sítio também pode fechar uma área
      if (item.tipo === "parede") {
        const agora = pisoDaConstrucao(atual.current.c, nivel);
        const w = agora?.paredes.find((i) => i.id === item.id);
        if (agora && w) {
          const fecho = fecharSalas(agora, w);
          if (fecho.piso !== agora) { const c2 = mudarPiso(atual.current.c, nivel, () => fecho.piso); atual.current = { ...atual.current, c: c2 }; setEstado(atual.current); }
          avisarFecho(fecho, null);
        }
      }
      passado.current = [...passado.current.slice(-MAX_HISTORIA + 1), antes];
      futuro.current = [];
      redesenhar((n) => n + 1);
      tocar("pousar");
    }
    antesDoArrasto.current = null;
    setArrasto(null);
  };

  // ------------------------------------------------------------------------------------------------ o que está escolhido
  const salaSel = sel?.tipo === "sala" ? piso.salas.find((s) => s.id === sel.id) : undefined;
  if (salaSel && idSalaDoPouso !== salaSel.id) setIdSalaDoPouso(salaSel.id);
  const salaDoPouso = idSalaDoPouso ? piso.salas.find((s) => s.id === idSalaDoPouso) ?? null : null;
  const objSel = sel?.tipo === "objeto" ? piso.objetos.find((o) => o.id === sel.id) : undefined;
  const ativoSel = sel?.tipo === "ativo" ? ativosNoPiso.find((a) => a.id === sel.id) : undefined;
  const ligSel = sel?.tipo === "ligacao" ? (piso.ligacoes ?? []).find((l) => l.id === sel.id) : undefined;
  const outroSel = sel && (sel.tipo === "parede" || sel.tipo === "abertura") ? sel : null;
  const apagarSel = () => {
    if (!sel) return;
    if (!podeMexer(papel, sel, "apagar")) { if (sel.tipo !== "ativo") erro(SO_A_EQUIPA); return; }
    if (sel.tipo === "ativo") { if (aoRetirarAtivo) void retirarAtivo(sel.id); return; }
    const nome = nomeDoItem(piso, sel);
    mudarOPiso((p) => apagarItem(p, sel));
    setSel(null);
    tocar("apagar");
    confirmar(`Apagou: ${nome}.`);
  };
  /** Rodar: o que está na mão; senão, o que está escolhido (se rodado deixar de caber onde está, não roda). */
  const rodarAgora = () => {
    if (mao) { setRot((r) => rodar(r)); tocar("rodar"); confirmar(`Rodou para ${rodar(rot)} graus.`); return; }
    if (!sel || !podeMexer(papel, sel, "rodar")) return;
    const naoCabe = () => erro("Rodado não cabe aqui. Mude-o primeiro de sítio.");
    if (objSel) {
      const opcoes = { ignorar: objSel.id, ocupantes };
      const cabia = cabeNoPiso(piso, objSel.modelo, objSel.x, objSel.z, objSel.rot, opcoes), cabe = cabeNoPiso(piso, objSel.modelo, objSel.x, objSel.z, rodar(objSel.rot), opcoes);
      if (!cabe && cabia) { naoCabe(); return; }
      mudarOPiso((p) => rodarObjeto(p, objSel.id));
    } else if (ligSel) {
      const rodado = rodarLigacao(piso, ligSel.id);
      if (rodado === piso || (!itemCabe(rodado, sel, ocupantes) && itemCabe(piso, sel, ocupantes))) { naoCabe(); return; }
      mudarOPiso((p) => rodarLigacao(p, ligSel.id));
    } else if (ativoSel) {
      const de = (r: Rot) => ({ id: ativoSel.id, x: ativoSel.x, z: ativoSel.z, ...pegadaDoAtivo(ativoSel.c.forma, ativoSel.c.larg, ativoSel.c.prof, r, ativoSel.c.modelo) });
      const agora = ativoSel.rot ?? 0;
      if (!cabeOAtivo(piso, de(rodar(agora)), ocupantes) && cabeOAtivo(piso, de(agora), ocupantes)) { naoCabe(); return; }
      mudar((e) => ({ ...e, c: rodarAtivo(e.c, ativoSel.id) }));
    } else return;
    tocar("rodar");
    // o ângulo com que ficou (um objeto encostado a uma parede pode não ter rodado os 90 graus)
    const pisoAgora = pisoDaConstrucao(atual.current.c, nivel);
    const ficou = objSel ? pisoAgora?.objetos.find((o) => o.id === objSel.id)?.rot
      : ligSel ? (pisoAgora?.ligacoes ?? []).find((l) => l.id === ligSel.id)?.rot
        : ativoSel ? atual.current.c.rotacoes?.[ativoSel.id] ?? 0 : undefined;
    if (ficou != null) confirmar(`Rodou para ${ficou} graus.`);
  };
  /**
   * As setas mudam de sítio o que está escolhido (um objeto, um equipamento, uma escada ou um elevador): o mesmo que arrastar,
   * pelas mesmas regras e na mesma história. Devolve true se a tecla foi tratada. Uma tecla que fica carregada conta como um só
   * passo para o «Anular».
   */
  const ultimoPasso = useRef<{ id: string; estado: Estado } | null>(null);
  const moverComSetas = (tecla: string, grande: boolean, repetida: boolean): boolean => {
    const seta = SETAS[tecla];
    if (!seta || !sel || mao || antesDoArrasto.current) return false;
    if (sel.tipo !== "objeto" && sel.tipo !== "ativo" && sel.tipo !== "ligacao") return false;
    const onde = objSel ?? ligSel ?? ativoSel;
    if (!onde) return false;
    if (!podeMexer(papel, sel, "mover")) { erro(SO_A_EQUIPA); return true; }
    // objetos e equipamentos andam de 25 em 25 cm; escadas e elevadores, de meio em meio metro (a grelha deles); com Shift, 1 m
    const passo = grande ? 1 : sel.tipo === "ligacao" ? GRELHA : GRELHA_FINA;
    const x = onde.x + seta[0] * passo, z = onde.z + seta[1] * passo;
    const e = atual.current;
    let depois = e;
    let ondeAtivo: { x: number; z: number } | null = null;
    if (sel.tipo === "ativo") {
      ondeAtivo = { x: arred2(Math.round(x / 0.25) * 0.25), z: arred2(Math.round(z / 0.25) * 0.25) };
      depois = { ...e, mov: { ...e.mov, [sel.id]: ondeAtivo } };
    } else {
      const novo = mudarPiso(e.c, nivel, (p) => (sel.tipo === "objeto" ? moverObjeto(p, sel.id, x, z) : moverItem(p, sel, x, z)));
      if (!novo.pisos.every((p, i) => p === e.c.pisos[i])) depois = { ...e, c: novo };
    }
    if (depois === e) {
      erro(objSel && modeloPorId(objSel.modelo)?.encosto ? "Ficou encostado à parede. Com Shift e a seta anda 1 m." : "Não cabe aqui.");
      return true;
    }
    // cabe no sítio novo? (as mesmas contas do fim de um arrasto)
    const pisoDepois = pisoDaConstrucao(depois.c, nivel) ?? piso;
    const sitio = ondeAtivo;
    if (!itemCabe(pisoDepois, sel, sitio ? ocupantes.map((o) => (o.id === sel.id ? { ...o, ...sitio } : o)) : ocupantes)) { erro("Não cabe aqui."); return true; }
    if (repetida && ultimoPasso.current?.id === sel.id && ultimoPasso.current.estado === e) {
      futuro.current = [];
      atual.current = depois;
      setEstado(depois);
    } else {
      mudar(() => depois);
      tocar("pousar");
    }
    ultimoPasso.current = { id: sel.id, estado: depois };
    const nome = objSel ? modeloPorId(objSel.modelo)?.nome ?? "Objeto" : ligSel ? NOME_LIGACAO[ligSel.tipo] : ativoSel?.nome ?? "Equipamento";
    confirmar(`${nome}: ${passo === 1 ? "1 m" : passo === GRELHA ? "50 cm" : "25 cm"} ${seta[2]}.`);
    return true;
  };
  /** A cor de um objeto (as variantes, como nos jogos); «original» volta à do modelo. */
  const mudarCorDoObjeto = (id: string) => {
    if (!objSel || !podeMexer(papel, "objeto", "mover")) return;
    const cor = id === "original" ? undefined : (id as IdCorObjeto);
    if ((objSel.cor ?? undefined) === cor) return;
    mudarOPiso((p) => ({ ...p, objetos: p.objetos.map((o) => { if (o.id !== objSel.id) return o; const { cor: _c, ...resto } = o; return cor ? { ...resto, cor } : resto; }) }));
    tocar("escolher");
    confirmar(`Cor: ${CORES_OBJETO.find((c) => c.id === cor)?.nome ?? "original"}.`);
  };
  /** O estilo de uma porta ou janela escolhida (e passa a ser o das próximas). */
  const mudarEstiloDaAbertura = (id: string, estilo: string) => {
    const a = piso.aberturas.find((i) => i.id === id);
    if (!a || !podeMexer(papel, "abertura", "mudar")) return;
    if (a.tipo === "porta") setEstiloPorta(estilo); else setEstiloJanela(estilo);
    const e = estiloLido(a.tipo, estilo);
    if ((a.estilo ?? null) === e) return;
    mudarOPiso((p) => ({ ...p, aberturas: p.aberturas.map((i) => { if (i.id !== id) return i; const { estilo: _e, ...resto } = i; return e ? { ...resto, estilo: e } : resto; }) }));
    tocar("escolher");
    confirmar(`${a.tipo === "porta" ? "Porta" : "Janela"}: ${nomeDoEstilo(a.tipo, e)}.`);
  };
  /** Duplicar: a cópia fica na mão, com a mesma rotação, para se pousar onde se quiser. */
  const duplicarSel = () => {
    if (!objSel || !podeMexer(papel, "objeto", "duplicar")) return;
    setFerramenta("objeto");
    setMao({ tipo: "objeto", modelo: objSel.modelo, ...(objSel.cor ? { cor: objSel.cor } : {}) });
    setRot(objSel.rot);
    setRecentes((l) => juntarRecente(l, objSel.modelo));
    setSel(null);
    setGaveta(false);
    avisar("A cópia está na mão: toque onde a quer pousar.");
    tocar("escolher");
  };
  /** O rato por cima de alguma coisa, com a ferramenta Apagar: fica a vermelho (e o clique apaga-a logo). */
  const pairarParaApagar = useCallback((item: ItemRef | null) => {
    // só fica a vermelho o que esta pessoa pode mesmo apagar
    const pode = !!item && (item.tipo === "ativo" ? papel === "equipa" && !!aoRetirarAtivo : podeMexer(papel, item, "apagar"));
    const alvo = pode ? item : null;
    setMarcado((m) => (m?.tipo === alvo?.tipo && m?.id === alvo?.id ? m : alvo));
  }, [papel, aoRetirarAtivo]);
  /** Equipa: tirar um equipamento do edifício. O primeiro toque pede confirmação; o segundo tira-o (na base, logo). */
  const retirarAtivo = async (id: string) => {
    if (!aoRetirarAtivo || aTratar) return;
    if (aConfirmarTirar !== id) { setAConfirmarTirar(id); setMarcado({ tipo: "ativo", id }); return; }
    setAConfirmarTirar(null);
    setATratar(true);
    try {
      const ok = await aoRetirarAtivo(id);
      if (ok) { setSel(null); setMarcado(null); tocar("apagar"); } else tocar("erro");
    } catch (e) {
      console.warn("[Construir] o equipamento não foi retirado:", e);
      tocar("erro");
    } finally {
      setATratar(false);
    }
  };
  const pedirTirar = async (id: string) => {
    if (!aoPedirTirar || aTratar) return;
    if (aConfirmarTirar !== id) { setAConfirmarTirar(id); return; }
    setAConfirmarTirar(null);
    setATratar(true);
    try {
      const ok = await aoPedirTirar(id);
      tocar(ok ? "guardar" : "erro");
    } catch (e) {
      console.warn("[Construir] o pedido para tirar o equipamento não ficou feito:", e);
      tocar("erro");
    } finally {
      setATratar(false);
    }
  };

  // ------------------------------------------------------------------------------------------------ pisos
  const irParaPiso = (n: number) => { if (n !== nivel) tocar("piso"); setNivel(n); setSel(null); setMenuPiso(false); setAConfirmarTirar(null); setMarcado(null); };
  const juntarPiso = (para: "cima" | "baixo") => {
    if (!podeMexer(papel, "piso", "criar")) return;
    const r = adicionarPiso(c, para);
    if (!r) { erro(para === "cima" ? "Não dá para juntar mais andares." : "Não dá para juntar mais caves."); return; }
    mudar((e) => ({ ...e, c: r.c }));
    setNivel(r.nivel);
    setSel(null);
    setEnquadrar((n) => n + 1);
    tocar("piso");
    confirmar(`Juntou o piso ${nomeDoNivel(r.nivel)}.`);
  };
  const copiarDe = (origem: PisoC) => { if (!podeMexer(papel, "piso", "mudar")) return; mudar((e) => ({ ...e, c: copiarPiso(e.c, origem.nivel, nivel) })); setMenuPiso(false); setSel(null); };
  const tirarPiso = () => {
    const resto = c.pisos.filter((p) => p.nivel !== nivel);
    if (!resto.length || !podeMexer(papel, "piso", "apagar")) return;
    mudar((e) => ({ ...e, c: removerPiso(e.c, nivel) }));
    setNivel((pisoDeBaixo ?? pisoDeCima ?? resto[0]!).nivel);
    setMenuPiso(false);
    setSel(null);
    tocar("apagar");
    confirmar(`Tirou o piso ${nomePiso(nivel)}.`);
  };
  /** O nome de um piso que se mostra (o que a equipa lhe deu, ou o do nível). */
  const nomePiso = (n: number) => { const p = pisoDaConstrucao(c, n); return p ? nomeDoPiso(p) : nomeDoNivel(n); };
  const mudarNome = (texto: string) => {
    if (!podeMexer(papel, "piso", "mudar")) return;
    const antes = nomePiso(nivel);
    mudar((e) => { const c2 = mudarNomeDoPiso(e.c, nivel, texto); return c2 === e.c ? e : { ...e, c: c2 }; });
    const depois = nomeDoPiso({ nivel, nome: texto.trim() || undefined });
    if (depois !== antes) confirmar(`O piso chama-se agora ${depois}.`);
  };
  /** Sobe ou desce um piso (os botões ↑ ↓ ao lado da cena e as teclas Page Up e Page Down). */
  const mudarDeAndar = (para: "cima" | "baixo") => {
    const alvo = para === "cima" ? pisoDeCima : pisoDeBaixo;
    if (!alvo) { avisar(para === "cima" ? "Este é o piso mais alto." : "Este é o piso mais baixo.", "info"); return; }
    irParaPiso(alvo.nivel);
    confirmar(`${nomeDoPiso(alvo)}.`);
  };
  const nCima = nivelNovo(c, "cima"), nBaixo = nivelNovo(c, "baixo");
  const soltos = useMemo(() => (papel === "equipa" ? avisoDePisosSoltos(c) : null), [c, papel]);
  const irLigarPisos = () => {
    if (!soltos) return;
    setNivel(soltos.irPara);
    setFerramenta("escadas");
    setSel(null);
    setMao({ tipo: "ligacao", qual: qualLigacao });
    avisar(soltos.irPara === soltos.nivel ? "Ponha aqui a escada ou o elevador: sobe para o piso de cima." : `Ponha aqui a escada ou o elevador que sobe para ${nomePiso(soltos.nivel)}.`);
    tocar("piso");
  };
  // uma ligação no último piso sobe para um piso que ainda não existe: oferece-se criá-lo
  const faltaOPisoDeCima = papel === "equipa" && !pisoDeCima && nCima != null && (piso.ligacoes ?? []).length > 0 && (ferramenta === "escadas" || !!ligSel);
  const mudarVerTelhado = () => {
    const v = !verTelhado;
    setVerTelhado(v);
    try { window.localStorage.setItem(CHAVE_TELHADO, v ? "1" : "0"); } catch { /* sem memória: fica só nesta sessão */ }
    avisar(v ? "O edifício por fora: paredes inteiras e telhado." : "Telhado escondido.");
  };
  const mudarTelhado = (t: TelhadoC) => {
    if (!podeMexer(papel, "piso", "mudar")) return;
    mudar((e) => ((e.c.telhado ?? TELHADO_POR_OMISSAO).forma === t.forma && (e.c.telhado ?? TELHADO_POR_OMISSAO).cor === t.cor ? e : { ...e, c: { ...e.c, telhado: t } }));
    tocar("escolher");
  };
  /** Usar uma peça da coleção (equipa): a fachada toda, a cor do telhado, ou ligar e desligar o tema da época. */
  const usarPeca = (pc: PecaColecao) => {
    if (!pc.ganha || papel !== "equipa") return;
    if (pc.tipo === "padrao") {
      mudar((e) => { const c2 = pintarFachada(e.c, pc.id as IdAcab); return c2 === e.c ? e : { ...e, c: c2 }; });
      setVerTelhado(true);
      avisar(`A fachada ficou em ${pc.nome}. Guarde para ficar assim.`);
    } else if (pc.tipo === "telha") {
      mudarTelhado({ ...telhado, cor: pc.id as IdTelha });
      setVerTelhado(true);
      avisar(`O telhado ficou em ${pc.nome.toLowerCase()}. Guarde para ficar assim.`);
    } else if (pc.tipo === "tema") {
      const ligar = c.tema !== pc.id;
      mudar((e) => { const { tema: _t, ...resto } = e.c; return { ...e, c: ligar ? { ...resto, tema: pc.id as IdTema } : resto }; });
      avisar(ligar ? `${pc.nome}: ligado. Guarde para ficar assim.` : `${pc.nome}: desligado.`);
    }
    tocar("escolher");
  };
  const entrarNaFoto = () => {
    largar();
    setSel(null);
    setEdificioAberto(false); setDesafiosAbertos(false); setMenuPiso(false); setColecaoAberta(false);
    setFoto(true);
    setEnquadrar((n) => n + 1);
    tocar("escolher");
  };
  const sairDaFoto = () => { setFoto(false); setEnquadrar((n) => n + 1); };
  // ------------------------------------------------------------------------------------------------ pintar
  const aoPintar = (face: FaceParede | null, ponto: { x: number; z: number } | null) => {
    if (!podeMexer(papel, "sala", "mudar")) return;
    const sala = ponto ? salaNoPonto(piso, ponto.x, ponto.z) : null;
    if (contaGotas) {
      // copia o que lá está e volta a pintar com isso
      if (modoPintar === "chao") {
        if (!sala) { avisar("Toque no chão de uma sala para copiar o chão."); return; }
        setChaoPintar(sala.chao);
        confirmar(`Copiou o chão: ${CHAOS.find((x) => x.id === sala.chao)?.nome ?? sala.chao}.`);
      } else {
        const copiado = face ? acabDaFace(piso, face, c.fachada) ?? TINTA_POR_OMISSAO : sala ? sala.tinta ?? TINTA_POR_OMISSAO : null;
        if (!copiado) { avisar("Toque numa parede para copiar a tinta."); return; }
        setAcabPintar(copiado);
        confirmar(`Copiou: ${nomeDoAcabamento(copiado)}. Agora é só pintar.`);
      }
      setContaGotas(false);
      tocar("escolher");
      return;
    }
    if (modoPintar === "chao") {
      if (!sala) { avisar("Toque no chão de uma sala."); return; }
      const nome = CHAOS.find((x) => x.id === chaoPintar)?.nome ?? "";
      if (sala.chao === chaoPintar) { confirmar(`${sala.nome} já tem este chão.`); return; }
      mudarOPiso((p) => ({ ...p, salas: p.salas.map((s) => (s.id === sala.id ? { ...s, chao: chaoPintar } : s)) }));
      tocar("pousar");
      confirmar(`Chão de ${sala.nome}: ${nome}.`);
      return;
    }
    const nome = nomeDoAcabamento(acabPintar);
    if (face) {
      if (pintarFace(piso, face, acabPintar, c.fachada) === piso) { confirmar(`Esta parede já está assim: ${nome}.`); return; }
      mudarOPiso((p) => pintarFace(p, face, acabPintar, atual.current.c.fachada));
      tocar("pousar");
      confirmar(face.tipo === "sala" ? `Pintou ${face.dentro ? "por dentro" : "por fora"}: ${nome}.` : `Pintou a parede: ${nome}.`);
      return;
    }
    if (!sala) { avisar("Toque numa parede, ou no chão de uma sala para a pintar toda."); return; }
    if (pintarSalaToda(piso, sala.id, acabPintar) === piso) { confirmar(`${sala.nome} já está assim: ${nome}.`); return; }
    mudarOPiso((p) => pintarSalaToda(p, sala.id, acabPintar));
    tocar("conquista");
    confirmar(`Pintou ${sala.nome} toda por dentro: ${nome}.`);
  };
  /** Uma sala pronta: muda o chão e as paredes e pousa a mobília do tipo escolhido (anula-se de uma vez). */
  const mobilar = (idPronta: string) => {
    if (!salaSel || !podeMexer(papel, "sala", "mudar")) return;
    const r = mobilarSala(piso, salaSel.id, idPronta, ocupantes);
    if (!r) return;
    mudarOPiso(() => r.p);
    tocar("conquista");
    const nome = SALAS_PRONTAS.find((s) => s.id === idPronta)?.nome ?? "Sala pronta";
    avisar(`${nome}: ${r.postos} ${r.postos === 1 ? "peça pousada" : "peças pousadas"}${r.faltaram ? ` (${r.faltaram} não couberam)` : ""}. Dá para anular.`);
  };
  const pintarAFachada = () => {
    if (!podeMexer(papel, "piso", "mudar")) return;
    const nome = nomeDoAcabamento(acabPintar);
    if (pintarFachada(c, acabPintar) === c) { confirmar(`A fachada já está assim: ${nome}.`); return; }
    mudar((e) => { const c2 = pintarFachada(e.c, acabPintar); return c2 === e.c ? e : { ...e, c: c2 }; });
    tocar("conquista");
    avisar(`A fachada toda ficou ${nome}. Dá para anular.`);
  };
  const mudarParedes = () => {
    const s = seguinteModoParedes(paredes);
    setParedes(s);
    try { window.localStorage.setItem(CHAVE_PAREDES, s); } catch { /* sem memória: fica só nesta sessão */ }
    avisar(`Paredes ${NOME_PAREDES[s]}.`);
  };

  // ------------------------------------------------------------------------------------------------ guardar e sair
  const guardar = async (): Promise<boolean> => {
    if (semGuardar || aGuardarAgora.current) return false; // um toque a dobrar não grava duas vezes
    aGuardarAgora.current = true;
    try {
      return await guardarAgora();
    } finally {
      aGuardarAgora.current = false;
    }
  };
  const guardarAgora = async (): Promise<boolean> => {
    const agora = atual.current;
    // o cliente só grava o que pode mudar: a estrutura tem de estar igual à de partida
    if (papel === "cliente" && !soMudouOPermitido(inicial, agora.c)) {
      console.warn("[Construir] a planta do cliente mudou a estrutura: não se guarda");
      erro("A estrutura do edifício mudou e não pode: nada foi guardado.");
      return false;
    }
    // com o que foi arrastado vão os equipamentos seguros dos pisos construídos: ficam gravados onde se veem
    const fixar: Record<string, { x: number; z: number }> = {};
    for (const [id, p] of Object.entries(seguros)) {
      const chavePiso = planta.porAtivo[id]?.piso;
      if (chavePiso && planta.pisos.some((x) => x.chave === chavePiso && x.construido)) fixar[id] = p;
    }
    const ok = await aoGuardar(agora.c, { ...fixar, ...agora.mov });
    // As posições dos ativos já estão na base. «Anular» não as traria de volta, por isso a história recomeça aqui.
    if (ok) { guardado.current = agora; passado.current = []; futuro.current = []; redesenhar((n) => n + 1); tocar("guardar"); }
    return ok;
  };
  const pedirSair = () => { if (sujo) setASair(true); else aoSair(); };

  // teclado: anular, refazer, apagar, rodar, duplicar, as ferramentas e Esc (lê sempre o estado de agora)
  const aoTeclar = useRef<(ev: KeyboardEvent) => void>(() => {});
  aoTeclar.current = (ev: KeyboardEvent) => {
    // o Tab não sai do editor (nem da ajuda ou da confirmação de saída, enquanto estão abertas)
    if (ev.key === "Tab") {
      const r = raiz.current, agora = document.activeElement;
      if (r && (!agora || agora === document.body || r.contains(agora))) {
        const presos = r.querySelectorAll<HTMLElement>("[data-prende-foco]");
        prenderTab(ev, presos[presos.length - 1] ?? r);
      }
      return;
    }
    const alvo = ev.target as HTMLElement | null;
    const emCampo = !!alvo && (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA" || alvo.tagName === "SELECT" || alvo.isContentEditable);
    // num campo de texto as teclas são do campo; só o Esc passa (e só nos campos do editor, não nos de uma janela por cima)
    if (emCampo && !(ev.key === "Escape" && raiz.current?.contains(alvo))) return;
    const ctrl = ev.ctrlKey || ev.metaKey;
    const tecla = ev.key.toLowerCase();
    if (ev.key === "Escape") {
      if (foto) sairDaFoto();
      else if (colecaoAberta) setColecaoAberta(false);
      else if (ajuda) setAjuda(false);
      else if (aSair) setASair(false);
      else if (mao || novoEq || ferramenta !== "mao") largar();
      else if (sel) setSel(null);
      return;
    }
    if (aSair) return;
    if (ctrl && tecla === "z") { ev.preventDefault(); if (ev.shiftKey) refazer(); else desfazer(); }
    else if (ctrl && tecla === "y") { ev.preventDefault(); refazer(); }
    else if (ctrl && tecla === "d") { ev.preventDefault(); duplicarSel(); }
    else if (ctrl || ev.altKey) return;
    else if (ev.key === "Delete" || ev.key === "Backspace") { if (sel) { ev.preventDefault(); apagarSel(); } }
    else if (ev.key in SETAS) { if (!ajuda && moverComSetas(ev.key, ev.shiftKey, ev.repeat)) ev.preventDefault(); }
    else if (ev.key === "PageUp" || ev.key === "PageDown") { ev.preventDefault(); if (!ev.repeat) mudarDeAndar(ev.key === "PageUp" ? "cima" : "baixo"); }
    // os atalhos de uma só tecla: desligam-se na ajuda, e uma tecla que fica carregada não os repete
    else if (!atalhos || ev.repeat) return;
    else if (tecla === "r") rodarAgora();
    else if (ev.key === "?") setAjuda((a) => !a);
    else if (/^[1-8]$/.test(ev.key)) { const f = ferramentas[Number(ev.key) - 1]; if (f) escolherFerramenta(f); }
  };
  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => aoTeclar.current(ev);
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  // O foco do teclado. Ao abrir, vem para o editor; ao sair, volta para onde estava (o botão que o abriu).
  const raiz = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const antes = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focar(raiz.current);
    return () => { if (antes?.isConnected) focar(antes); };
  }, []);
  // a ajuda: ao fechar, o foco volta ao botão «?» que se vê (no cabeçalho, ou no fim da barra dos pisos no telemóvel)
  const ajudaNoCabecalho = useRef<HTMLButtonElement>(null);
  const ajudaNosPisos = useRef<HTMLButtonElement>(null);
  const haviaAjuda = useRef(false);
  useEffect(() => {
    if (!ajuda && haviaAjuda.current) focar([ajudaNoCabecalho.current, ajudaNosPisos.current].find((b) => b && b.getClientRects().length > 0) ?? ajudaNoCabecalho.current);
    haviaAjuda.current = ajuda;
  }, [ajuda]);
  // «Sair sem guardar»: ao abrir, o foco vai para o botão principal; ao fechar sem sair, volta ao «X»
  const idSair = useId();
  const botaoSair = useRef<HTMLButtonElement>(null);
  const botaoGuardarESair = useRef<HTMLButtonElement>(null);
  const botaoContinuar = useRef<HTMLButtonElement>(null);
  const estavaASair = useRef(false);
  useEffect(() => {
    if (aSair) focar(botaoGuardarESair.current ?? botaoContinuar.current);
    else if (estavaASair.current) focar(botaoSair.current);
    estavaASair.current = aSair;
  }, [aSair]);
  // Quando o que tinha o foco sai do ecrã (o catálogo recolhe depois de se escolher um modelo, uma barra fecha, um botão desliga-se),
  // o foco não fica perdido: vai para o «Rodar» da barra que estiver à vista; sem barra, para a ferramenta (para «Objetos», se
  // estava no catálogo). Fica por último: os efeitos de cima já puseram o foco onde deve estar.
  const ultimoFoco = useRef<{ el: HTMLElement; noPainel: boolean } | null>(null);
  useEffect(() => {
    const r = raiz.current, u = ultimoFoco.current;
    if (!r || !u || (u.el.isConnected && !u.el.matches(":disabled")) || !focoPerdido()) return;
    ultimoFoco.current = null;
    focar(r.querySelector<HTMLElement>("[data-construtor-rodar]") ?? r.querySelector<HTMLElement>(`[data-ferramenta="${u.noPainel ? "objeto" : ferramenta}"]`) ?? r);
  });

  // a página por baixo não rola enquanto se constrói
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = antes; };
  }, []);
  // fechar o separador com alterações por guardar: o navegador pergunta
  useEffect(() => {
    if (!sujo) return;
    const avisar = (ev: BeforeUnloadEvent) => { ev.preventDefault(); };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [sujo]);

  const titulo = papel === "cliente" ? "Decorar e arrumar" : "Construir";
  const dica = novoEq ? "Escolha o tipo e dê um nome ao equipamento. Depois pousa-se no piso." : dicaDoMomento({ ferramenta, papel, naMao: mao?.tipo ?? null, sel: sel?.tipo ?? null });
  const rotulo = `${titulo} ${nomeEdificio}, ${nomePiso(nivel)}: ${contadores(piso, ativosNoPiso.length)}. Ferramenta: ${FERRAMENTAS[ferramenta].nome}.`;
  const modeloNaMao = mao && mao.tipo !== "ligacao" ? modeloPorId(mao.modelo) : undefined;
  const catalogoAVista = ferramenta === "objeto" && (lateral || gaveta || !mao);
  // a gaveta do catálogo (telemóvel e tablet ao alto) tapa a parte de baixo da cena: mede-se, para a vista subir
  const gavetaAberta = !lateral && catalogoAVista;
  const refGaveta = useRef<HTMLDivElement>(null);
  const [tapado, setTapado] = useState(0);
  useEffect(() => {
    const el = refGaveta.current;
    if (!gavetaAberta || !el) { setTapado(0); return; }
    setTapado(el.offsetHeight);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setTapado(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [gavetaAberta, novoEq]);
  const botaoNovoEquipamento = podeEquipamento ? (
    <button type="button" className={cn(botaoAcao(), "w-full")} onClick={() => abrirNovoEquipamento()}><PackagePlus className="h-4 w-4" aria-hidden="true" />Novo equipamento</button>
  ) : null;
  const painelDoCatalogo = novoEq
    ? <NovoEquipamento key={novoEqInicial?.nome ?? "novo"} papel={papel} lateral={lateral} inicial={novoEqInicial} aoCancelar={() => setNovoEq(false)} aoPronto={equipamentoPronto} />
    // com alguma coisa já na mão e o catálogo ao lado (duplicar, equipamento pronto a pousar), o foco fica na barra da mão
    : <Catalogo naMao={mao?.tipo === "objeto" ? mao.modelo : null} recentes={recentes} aoEscolher={escolherModelo} lateral={lateral} aoRecolher={!lateral && mao ? () => setGaveta(false) : undefined} topo={botaoNovoEquipamento} focarAoAbrir={!(lateral && mao)} pedido={pedidoCatalogo} />;
  const podeGuardar = sujo && !aGravar && !semGuardar;
  // um pedido ao catálogo só vale para esta ida aos objetos (ao voltar, o catálogo fica como a pessoa o deixou)
  useEffect(() => { if (ferramenta !== "objeto") setPedidoCatalogo(null); }, [ferramenta]);
  /** Tocar numa coisa que falta à sala: leva à ferramenta ou à função do catálogo que a resolve. */
  const resolverFalta = (f: Falta, salaId?: string) => {
    if (f.ferramenta) { if (temFerramenta(papel, f.ferramenta)) escolherFerramenta(f.ferramenta); return; }
    // um equipamento real: a equipa junta-o, o cliente pede-o (fica à espera da BMG); já com o tipo e o nome da sala
    if (f.forma) {
      if (!podeEquipamento) { avisar(papel === "cliente" ? "Para pedir equipamentos, fale com a BMG." : "Aqui não se juntam equipamentos."); return; }
      const id = salaId ?? (sel?.tipo === "sala" ? sel.id : null);
      const s = id ? piso.salas.find((x) => x.id === id) : null;
      setExterior(false);
      abrirNovoEquipamento({ forma: f.forma, nome: `${f.forma === "avac" ? "Climatização" : "Equipamento"}${s?.nome ? ` (${s.nome})` : ""}`.slice(0, 60) });
      if (s) setIdSalaDoPouso(s.id);
      return;
    }
    if (!f.funcao) return;
    const funcao = f.funcao;
    setExterior(false);
    escolherFerramenta("objeto");
    setPedidoCatalogo((q) => ({ menu: "funcao", separador: funcao, n: (q?.n ?? 0) + 1 }));
  };
  /** Os primeiros passos de um edifício a começar (só a equipa constrói). */
  const passos = useMemo(() => (papel === "equipa" ? primeirosPassos(c, piso, equipamentosDoPiso) : null), [papel, c, piso, equipamentosDoPiso]);
  // o último passo feito: festa e o caminho seguinte (os desafios)
  const passoAntes = useRef<IdPasso | null | undefined>(undefined);
  useEffect(() => {
    const agora = passos?.seguinte ?? null;
    if (passoAntes.current && !agora && passos) {
      tocar("conquista");
      setFesta((n) => n + 1);
      avisar("Primeiros passos feitos! A seguir, os desafios: toque no troféu.");
    }
    passoAntes.current = passos ? agora : undefined;
  }, [passos, avisar]);
  const fazerPasso = (id: IdPasso) => {
    if (id === "sala") { escolherFerramenta("sala"); return; }
    if (id === "porta" || id === "janela") { escolherFerramenta(id); return; }
    const s = passos?.salaId ? piso.salas.find((x) => x.id === passos.salaId) : null;
    const a = s ? ambientes.get(s.id) : null;
    if (!s || !a) return;
    escolherFerramenta("mao");
    setSel({ tipo: "sala", id: s.id });
    const f = a.faltas.find((x) => x.funcao) ?? a.faltas[0];
    if (f) resolverFalta(f);
  };
  /** «O seu edifício» → uma sala deste piso: seleciona-a e diz (ou abre) o que lhe falta. */
  const irParaSala = (id: string, f: Falta | null) => {
    const s = piso.salas.find((x) => x.id === id);
    const a = ambientes.get(id);
    if (!s || !a) return;
    setEdificioAberto(false);
    setExterior(false);
    if (papel === "equipa") { escolherFerramenta("mao"); setSel({ tipo: "sala", id }); }
    if (!f) { avisar(`${s.nome || "Sala"}: 5 corações. Quem cá está, adora.`); return; }
    if (papel === "cliente" && (f.funcao || f.forma)) { setSel({ tipo: "sala", id }); resolverFalta(f, id); }
    avisar(`${s.nome || "Sala"}: ${a.estrelas} ${a.estrelas === 1 ? "coração" : "corações"}. Para subir: ${f.texto.toLowerCase()} (+${f.pontos}).`);
  };
  /** «O seu edifício» → um equipamento da saúde: vai ao piso dele e seleciona-o no 3D (se está na planta). */
  const irParaAtivo = (ativoId: string) => {
    const pk = planta.pisos.find((p) => p.ids.includes(ativoId))?.chave;
    const n = pk?.startsWith("n:") ? Number(pk.slice(2)) : NaN;
    const nome = ativos.find((a) => a.id === ativoId)?.nome ?? "O equipamento";
    if (!Number.isFinite(n) || !pisoDaConstrucao(c, n)) { avisar(`${nome} ainda não está na planta: veja-o na ficha do edifício.`); return; }
    setEdificioAberto(false);
    setExterior(false);
    irParaPiso(n);
    escolherFerramenta("mao");
    setSel({ tipo: "ativo", id: ativoId });
    confirmar(`${nome}, no piso ${nomePiso(n)}.`);
  };
  /** O edifício em corte do painel de construção: cada parte abre a sua ferramenta (o telhado mostra o edifício por fora). */
  const escolherParte = (pt: ParteCorte) => {
    if (pt === "telhado") {
      if (!verTelhado) mudarVerTelhado();
      setExterior(false);
      escolherFerramenta("mao");
      setSel(null);
      return;
    }
    const f: Ferramenta = ({ paredes: "parede", salas: "sala", portas: "porta", janelas: "janela", escadas: "escadas", pintar: "pintar", objetos: "objeto", exterior: "objeto" } as const)[pt];
    if (pt === "exterior") setPedidoCatalogo((q) => ({ menu: "divisao", separador: "exterior", n: (q?.n ?? 0) + 1 }));
    else if (pt === "objetos" && exterior) setPedidoCatalogo((q) => ({ menu: "divisao", separador: "escritorio", n: (q?.n ?? 0) + 1 }));
    setExterior(pt === "exterior");
    escolherFerramenta(f);
  };
  /** Escolher um objeto no catálogo do painel: passa à ferramenta Objetos com ele na mão. */
  const escolherNoPainel = (id: string) => { if (ferramenta !== "objeto") escolherFerramenta("objeto"); escolherModelo(id); };
  const doca: { titulo: string; corpo: ReactNode } = (() => {
    if (!lateral) return { titulo: "", corpo: null };
    const ajuda = (texto: string, extra: ReactNode = null) => (
      <div className="flex h-full items-start gap-3 overflow-x-auto p-2.5 [&>div]:items-start">{extra}<p className="max-w-md self-center text-sm text-muted-foreground">{texto}</p></div>
    );
    if (novoEq) return { titulo: "Novo equipamento", corpo: <div className="h-full overflow-y-auto">{painelDoCatalogo}</div> };
    if (ferramenta === "pintar" && papel === "equipa") {
      return {
        titulo: "Pintar",
        corpo: (
          <BarraPintar
            naDoca modo={modoPintar} aoModo={(m) => { setModoPintar(m); setFaceMarcada(null); }}
            acab={acabPintar} aoAcab={(a) => { setAcabPintar(a); tocar("escolher"); }}
            chao={chaoPintar} aoChao={(x) => { setChaoPintar(x); tocar("escolher"); }}
            aoFachada={pintarAFachada}
            contaGotas={contaGotas} aoContaGotas={() => setContaGotas((v) => !v)}
            fechadas={fechadasParede} aoFechada={avisarFechada}
          />
        ),
      };
    }
    if ((ferramenta === "porta" || ferramenta === "janela") && papel === "equipa") {
      const porta = ferramenta === "porta";
      return {
        titulo: porta ? "Portas: escolha o estilo e toque numa parede" : "Janelas: escolha o estilo e toque numa parede",
        corpo: (
          <div className="flex h-full gap-2 overflow-x-auto p-2.5">
            <div className="flex w-32 shrink-0 flex-col gap-1.5" role="group" aria-label="Porta ou janela">
              {(["porta", "janela"] as const).map((f) => (
                <button key={f} type="button" aria-pressed={ferramenta === f} className={cn(chip(ferramenta === f), "min-h-11")} onClick={() => escolherFerramenta(f)}>
                  <span className="inline-flex items-center gap-1.5">{f === "porta" ? <DoorOpen className="h-4 w-4" aria-hidden="true" /> : <AppWindow className="h-4 w-4" aria-hidden="true" />}{f === "porta" ? "Portas" : "Janelas"}</span>
                </button>
              ))}
            </div>
            <div className="flex items-start gap-2 border-l border-border pl-3" role="group" aria-label={porta ? "Estilo da porta" : "Estilo da janela"}>
              {porta
                ? ESTILOS_PORTA.map((e) => (
                    <CartaoPainel key={e.id} nome={e.nome} ativo={estiloPorta === e.id} onClick={() => { setEstiloPorta(e.id); tocar("escolher"); }}>
                      <DesenhoPorta cor={e.cor} vidro={e.id === "vidro"} />
                    </CartaoPainel>
                  ))
                : ESTILOS_JANELA.map((e) => (
                    <CartaoPainel key={e.id} nome={e.nome} ativo={estiloJanela === e.id} onClick={() => { setEstiloJanela(e.id); tocar("escolher"); }}>
                      <DesenhoJanela cor={e.cor} quadricula={e.id === "quadricula"} />
                    </CartaoPainel>
                  ))}
            </div>
          </div>
        ),
      };
    }
    if (ferramenta === "escadas") {
      return {
        titulo: "Escadas e elevadores: escolha e pouse no piso",
        corpo: ajuda("Uma escada ou um elevador liga este piso ao de cima. No piso de cima abre-se o chão onde chega.", (
          <div className="flex gap-2" role="group" aria-label="Escada ou elevador">
            {(Object.keys(NOME_LIGACAO) as TipoLigacao[]).map((q) => (
              <CartaoPainel key={q} nome={NOME_LIGACAO[q]} ativo={mao?.tipo === "ligacao" && mao.qual === q} onClick={() => trocarLigacao(q)}>
                {q === "escada" ? <IconeEscada className="h-10 w-10" /> : <ArrowUpDown className="h-10 w-10" aria-hidden="true" />}
              </CartaoPainel>
            ))}
          </div>
        )),
      };
    }
    if (ferramenta === "sala" || ferramenta === "parede") {
      return {
        titulo: ferramenta === "sala" ? "Salas: arraste no chão para desenhar" : "Paredes: arraste para desenhar uma parede",
        corpo: ajuda(
          ferramenta === "sala"
            ? "Arraste no chão de um canto ao outro. Para mudar o tamanho, escolha a sala com a Mão e puxe as pegas azuis."
            : "Uma parede que feche uma área passa logo a sala. Paredes inclinadas também se desenham.",
          (
            <div className="flex gap-2" role="group" aria-label="Sala ou parede">
              <CartaoPainel nome="Sala" ativo={ferramenta === "sala"} onClick={() => escolherFerramenta("sala")}><Square className="h-10 w-10" aria-hidden="true" /></CartaoPainel>
              <CartaoPainel nome="Parede solta" ativo={ferramenta === "parede"} onClick={() => escolherFerramenta("parede")}><BrickWall className="h-10 w-10" aria-hidden="true" /></CartaoPainel>
            </div>
          ),
        ),
      };
    }
    if (ferramenta === "apagar") return { titulo: "Apagar", corpo: ajuda("Passe por cima do que quer apagar: fica a vermelho. Um toque apaga. Anula-se com o botão de anular.") };
    if (salaSel && podeMexer(papel, "sala", "mudar") && ferramenta === "mao") {
      return { titulo: `Sala: ${salaSel.nome}`, corpo: <PainelSala naDoca ambiente={ambientes.get(salaSel.id)} aoResolver={resolverFalta} acaoEquipamento={podeEquipamento ? (papel === "cliente" ? "Pedir" : "Juntar") : undefined} sala={salaSel} espacos={espacosDoPiso} ligados={espacosLigados} aoMudar={mudarOPiso} aoApagar={apagarSel} aoMobilar={papel === "equipa" ? mobilar : undefined} /> };
    }
    if (verTelhado && papel === "equipa" && !sel && ferramenta === "mao") return { titulo: "Telhado", corpo: <BarraTelhado naDoca telhado={telhado} aoMudar={mudarTelhado} fechadas={fechadasTelha} aoFechada={avisarFechada} /> };
    return {
      titulo: exterior ? "Lá fora" : "Mobília e objetos",
      corpo: (
        <Catalogo
          doca lateral naMao={mao?.tipo === "objeto" ? mao.modelo : null} recentes={recentes} aoEscolher={escolherNoPainel}
          topo={botaoNovoEquipamento} focarAoAbrir={false} pedido={pedidoCatalogo}
        />
      ),
    };
  })();
  /** A fila dos pisos (no computador vai para o cabeçalho, como um seletor; no telemóvel, numa fila própria que rola). */
  const filaDosPisos = (
    <div className={cn("flex items-center", lateral ? "max-w-[40vw] shrink-0 overflow-x-auto [scrollbar-width:none] [&>button]:shrink-0 [&>button+button]:-ml-px" : cn("min-w-0 flex-1 gap-2 px-2 py-2 sm:px-4", filaQueRola))} role="group" aria-label="Piso à vista">
          {lateral ? null : <Layers className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
          {c.pisos.map((p) => (
            <button key={p.nivel} type="button" aria-pressed={p.nivel === nivel} aria-label={nomeDoPiso(p) === "RC" ? "RC, rés-do-chão" : undefined} className={chip(p.nivel === nivel)} onClick={() => irParaPiso(p.nivel)}>
              {nomeDoPiso(p)}
            </button>
          ))}
          {papel === "equipa" && lateral ? (
            <button type="button" aria-expanded={menuPiso} className={cn(chip(menuPiso), "ml-2 inline-flex items-center gap-1")} onClick={() => setMenuPiso((m) => !m)}>
              Pisos<ChevronDown className={cn("h-4 w-4 transition-transform motion-reduce:transition-none", menuPiso && "rotate-180")} aria-hidden="true" />
            </button>
          ) : papel === "equipa" ? (
            <>
              <button type="button" className={chip(false)} disabled={nCima == null} aria-label={nCima != null ? `Juntar ${nomeDoNivel(nCima)}` : "Não cabem mais andares"} onClick={() => juntarPiso("cima")}>
                <span className="inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" aria-hidden="true" />{nCima != null ? nomeDoNivel(nCima) : "Andar"}</span>
              </button>
              <button type="button" className={chip(false)} disabled={nBaixo == null} aria-label={nBaixo != null ? `Juntar ${nomeDoNivel(nBaixo)}` : "Não cabem mais caves"} onClick={() => juntarPiso("baixo")}>
                <span className="inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" aria-hidden="true" />{nBaixo != null ? nomeDoNivel(nBaixo) : "Cave"}</span>
              </button>
              <span className="mx-1 h-6 w-px shrink-0 bg-border" aria-hidden="true" />
              <button type="button" aria-expanded={menuPiso} className={chip(menuPiso)} onClick={() => setMenuPiso((m) => !m)}>Este piso</button>
            </>
          ) : null}
    </div>
  );
  /** O ambiente e os desafios (os pontos do jogo). */
  const botoesDosPontos = (
    <>
        {ambEdificio.salas || saude ? (
          <div className="ml-1 shrink-0">
            <BotaoEdificio saude={saude ?? null} ambiente={ambEdificio} aberto={edificioAberto} aoAbrir={() => { setEdificioAberto((v) => !v); setDesafiosAbertos(false); setMenuPiso(false); }} />
          </div>
        ) : null}
        <div className="ml-1 shrink-0">
          <BotaoColecao
            ganhas={col.ganhas} total={col.total} novas={novasColecao} aberto={colecaoAberta}
            aoAbrir={() => { setColecaoAberta((v) => !v); setNovasColecao(0); setEdificioAberto(false); setDesafiosAbertos(false); setMenuPiso(false); }}
          />
        </div>
        {papel === "equipa" ? (
          <div className="shrink-0 px-1 sm:px-2">
            <BotaoDesafios estado={desafios} aberto={desafiosAbertos} n={festa} aoAbrir={() => { setDesafiosAbertos((v) => !v); setEdificioAberto(false); setMenuPiso(false); }} />
          </div>
        ) : null}
    </>
  );
  const botaoDaAjuda = (ref: typeof ajudaNoCabecalho, classe: string) => (
    <Button ref={ref} variant="ghost" className={cn(botaoIcone, classe)} aria-label="Ajuda e atalhos" aria-expanded={ajuda} onClick={() => setAjuda((a) => !a)}><CircleHelp className="h-5 w-5" aria-hidden="true" /></Button>
  );

  // z-[620]: por cima do menu, da barra de cima e dos botões flutuantes da aplicação (até 605) e dos painéis (610);
  // por baixo das confirmações (650) e dos avisos, que têm de se ver com o Construir aberto.
  return createPortal(
    <div
      ref={raiz} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`${titulo} ${nomeEdificio}`}
      className="fixed inset-0 z-[620] flex select-none flex-col overflow-hidden bg-background text-foreground focus:outline-none [&_input]:select-text"
      onFocusCapture={(ev) => { const el = ev.target as HTMLElement; ultimoFoco.current = { el, noPainel: !!el.closest("[data-construtor-painel]") }; }}
    >
      <style>{ESTILO + ESTILO_DESAFIOS}</style>
      {/* cabeçalho */}
      <div className="flex items-center gap-1 border-b border-border px-1 py-2 sm:gap-2 sm:px-4">
        <Button ref={botaoSair} variant="ghost" className={botaoIcone} aria-label={`Sair de ${titulo}`} onClick={pedirSair}><X className="h-5 w-5" aria-hidden="true" /></Button>
        <div className={cn("min-w-0", lateral ? "min-w-[7.5rem] max-w-72 shrink pr-2" : "flex-1")}>
          <h2 className="truncate text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">{titulo}</h2>
          <p className="truncate text-sm font-semibold sm:text-base">{nomeEdificio}</p>
          {lateral ? <p className="truncate text-[11px] tabular-nums text-muted-foreground">{nomePiso(nivel)} · {contadores(piso, ativosNoPiso.length)}</p> : null}
        </div>
        {lateral ? <>{filaDosPisos}<span className="min-w-2 flex-1" />{botoesDosPontos}</> : null}
        <Button variant="ghost" className={botaoIcone} aria-label="Som" aria-pressed={somLigado} title={somLigado ? "Som ligado" : "Som desligado"} onClick={() => { mudarSom(!somLigado); if (!somLigado) setTimeout(() => tocar("escolher"), 0); }}>
          {somLigado ? <Volume2 className="h-5 w-5" aria-hidden="true" /> : <VolumeX className="h-5 w-5 text-muted-foreground" aria-hidden="true" />}
        </Button>
        {botaoDaAjuda(ajudaNoCabecalho, "hidden sm:inline-flex")}
        {/* desligados continuam a receber o foco (aria-disabled): quem anula com o teclado não perde o sítio quando a história acaba */}
        <Button variant="outline" className={cn(botaoIcone, !passado.current.length && DESLIGADO)} aria-label="Anular" title="Anular (Ctrl+Z)" aria-keyshortcuts="Control+Z" aria-disabled={!passado.current.length || undefined} onClick={desfazer}><Undo2 className="h-4 w-4" aria-hidden="true" /></Button>
        <Button variant="outline" className={cn(botaoIcone, !futuro.current.length && DESLIGADO)} aria-label="Refazer" title="Refazer (Ctrl+Shift+Z)" aria-keyshortcuts="Control+Shift+Z" aria-disabled={!futuro.current.length || undefined} onClick={refazer}><Redo2 className="h-4 w-4" aria-hidden="true" /></Button>
        <Button
          className={cn("h-11 rounded-none px-3 text-sm font-semibold sm:px-5", podeGuardar ? "construtor-pulso" : DESLIGADO)}
          aria-disabled={!podeGuardar || undefined} onClick={() => { if (podeGuardar) void guardar(); }}
        >
          {aGravar ? "A guardar…" : sujo ? "Guardar" : "Guardado"}
        </Button>
      </div>

      {/* pisos (a fila rola de lado); no telemóvel, a ajuda fica no fim, sempre à vista. No computador vão para o cabeçalho. */}
      {lateral ? null : <div className="flex items-center border-b border-border">
        {filaDosPisos}
        {botoesDosPontos}
        {botaoDaAjuda(ajudaNosPisos, "mr-1 sm:hidden")}
      </div>}

      <div className="relative flex min-h-0 flex-1">
        {/* o catálogo ao lado (computador e tablet deitado) */}

        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {edificioAberto ? (
            <PainelEdificio
              saude={saude ?? null} aLer={!!saudeALer} ambiente={ambEdificio} nomePiso={nomePiso(nivel)} papel={papel}
              salas={[...ambientes.values()].sort((a, b) => a.pontos - b.pontos).map((a) => ({ id: a.salaId, nome: piso.salas.find((s) => s.id === a.salaId)?.nome ?? "Sala", a }))}
              acaoEquipamento={podeEquipamento ? (papel === "cliente" ? "Pedir" : "Juntar") : undefined}
              aoIrSala={irParaSala} aoIrAtivo={irParaAtivo} aoFechar={() => setEdificioAberto(false)}
            />
          ) : null}
          {colecaoAberta ? (
            <PainelColecao
              pecas={col.pecas} ganhas={col.ganhas} total={col.total} papel={papel}
              temaLigado={c.tema ?? null} fachada={c.fachada ?? null} telha={telhado.cor}
              aoUsar={usarPeca} aoFoto={entrarNaFoto} aoFechar={() => setColecaoAberta(false)}
            />
          ) : null}
          {desafiosAbertos && papel === "equipa" ? <PainelDesafios c={c} eq={equipamentosDoPiso} estado={desafios} aoFechar={() => setDesafiosAbertos(false)} /> : null}
          <Confetes n={festa} />
          {menuPiso && papel === "equipa" ? (
            <div className={cn("absolute left-0 top-0 z-40 flex flex-wrap items-center gap-2 border-b border-border bg-card px-2 py-2 text-sm sm:px-4", lateral ? "right-16 border-r" : "right-0")}>
              {lateral ? (
                <>
                  <Button variant="outline" className="min-h-11 gap-1.5 rounded-none" disabled={nCima == null} onClick={() => juntarPiso("cima")}><Plus className="h-4 w-4" aria-hidden="true" />{nCima != null ? `Juntar ${nomeDoNivel(nCima)}` : "Não cabem mais andares"}</Button>
                  <Button variant="outline" className="min-h-11 gap-1.5 rounded-none" disabled={nBaixo == null} onClick={() => juntarPiso("baixo")}><Plus className="h-4 w-4" aria-hidden="true" />{nBaixo != null ? `Juntar ${nomeDoNivel(nBaixo)}` : "Não cabem mais caves"}</Button>
                  <span className="mx-1 h-6 w-px bg-border" aria-hidden="true" />
                </>
              ) : null}
              <label className="flex items-center gap-2">
                <span className="font-semibold">Nome</span>
                <input
                  key={`${nivel}:${piso.nome ?? ""}`} type="text" maxLength={NOME_PISO_MAX} defaultValue={piso.nome ?? ""} placeholder={nomeDoNivel(nivel)}
                  aria-label={`Nome do piso (sem nome fica ${nomeDoNivel(nivel)})`}
                  className={cn("h-11 w-44 border border-border bg-background px-2 text-base sm:text-sm", foco)}
                  onBlur={(ev) => mudarNome(ev.currentTarget.value)}
                  onKeyDown={(ev) => { if (ev.key === "Enter") { ev.preventDefault(); ev.currentTarget.blur(); } }}
                />
              </label>
              {pisoDeBaixo && temConteudo(pisoDeBaixo) ? <Button variant="outline" className="min-h-11 rounded-none" onClick={() => copiarDe(pisoDeBaixo)}>Copiar de {nomeDoPiso(pisoDeBaixo)}</Button> : null}
              {pisoDeCima && temConteudo(pisoDeCima) ? <Button variant="outline" className="min-h-11 rounded-none" onClick={() => copiarDe(pisoDeCima)}>Copiar de {nomeDoPiso(pisoDeCima)}</Button> : null}
              {c.pisos.length > 1 ? <Button variant="outline" className="min-h-11 rounded-none text-destructive" onClick={tirarPiso}>Tirar este piso</Button> : null}
              <span className="text-xs text-muted-foreground">Copiar substitui o que está neste piso. Dá para anular.</span>
            </div>
          ) : null}

          {/* a cena (no modo foto, com o ecrã todo e sem os botões) */}
          <div className={foto ? "fixed inset-0 z-[70] bg-background" : "relative min-h-0 flex-1"}>
            <FalhaCena key={cena} aoTentar={() => setCena((n) => n + 1)}>
              <Suspense fallback={<p role="status" className="grid h-full place-items-center text-sm text-muted-foreground">A abrir o 3D…</p>}>
                <CenaConstruir
                  festaSala={festaSala}
                  piso={pisoVisto}
                  pisoAbaixo={nivel < 0 ? pisoDeCima : pisoDeBaixo}
                  deBaixo={pisoDeBaixo}
                  ativos={ativosNoPiso}
                  aEspera={aEspera}
                  ferramenta={ferramenta}
                  mao={mao}
                  rot={rot}
                  sel={sel}
                  arrasto={arrasto}
                  nasceu={nasceu}
                  ocupantes={ocupantes}
                  paredes={paredes}
                  area={area}
                  enquadramento={foto ? areaFoto : areaCamara}
                  vista={vista}
                  enquadrar={enquadrar}
                  girar={girar}
                  podeArrastar={(item) => !foto && podeMexer(papel, item, "mover")}
                  aoCriarSala={aoCriarSala}
                  aoCriarParede={aoCriarParede}
                  aoTocar={foto ? semToque : aoTocar}
                  aoPousar={aoPousar}
                  aoRodar={rodarAgora}
                  aoArrastar={aoArrastar}
                  aoPuxar={papel === "equipa" ? aoPuxar : undefined}
                  aoPerderContexto={() => setCena((n) => n + 1)}
                  rotulo={rotulo}
                  tapadoEmBaixo={tapado}
                  aApagar={ferramenta === "apagar" ? marcado : papel === "equipa" && aConfirmarTirar ? { tipo: "ativo", id: aConfirmarTirar } : null}
                  aoPairar={ferramenta === "apagar" ? pairarParaApagar : undefined}
                  andaresAbaixo={andaresAbaixo}
                  andaresAcima={andaresAcima}
                  zonasDoPiso={zonasPorNivel.get(nivel)}
                  telhado={telhado}
                  fachada={c.fachada ?? null}
                  verTelhado={verTelhado}
                  noite={noite}
                  aViver={aViver}
                  vivo={vivo}
                  tema={tema}
                  captura={captura}
                  semGrelha={foto}
                  aoPintar={aoPintar}
                  aoPairarFace={ferramenta === "pintar" ? setFaceMarcada : undefined}
                  faceMarcada={ferramenta === "pintar" ? faceMarcada : null}
                />
              </Suspense>
            </FalhaCena>

            {/* a dica do momento, os contadores e os avisos */}
            <div className={cn("pointer-events-none absolute left-0 top-0 z-30 flex flex-col items-start gap-1 p-2", "max-w-[calc(100%-4rem)]", foto && "hidden")}>
              {passos?.seguinte && !mao && !arrasto ? (
                <div className="pointer-events-auto w-72 max-w-full border border-primary bg-background px-3 py-2 shadow-sm" role="group" aria-label="Primeiros passos">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">Primeiros passos</span>
                    <span className="ml-auto flex gap-1" aria-label={`${passos.passos.filter((p) => p.feito).length} de ${passos.passos.length} feitos`}>
                      {passos.passos.map((p) => <span key={p.id} className={cn("h-1.5 w-5", p.feito ? "bg-primary" : p.id === passos.seguinte ? "bg-primary/40" : "bg-muted")} aria-hidden="true" />)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm font-medium">{passos.passos.find((p) => p.id === passos.seguinte)?.texto}</p>
                  {ferramenta !== (passos.seguinte === "mobilar" ? "objeto" : passos.seguinte) ? (
                    <button type="button" onClick={() => fazerPasso(passos.seguinte!)} className={cn("mt-2 inline-flex min-h-11 items-center gap-1.5 bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90", foco)}>
                      Vamos lá<ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              ) : null}
              <div className={cn("max-w-full border border-border bg-background/95 px-2 py-1", passos?.seguinte && !mao && !arrasto && ferramenta === "mao" && "sr-only")}>
                <p role="status" className="text-xs font-medium">{dica}</p>
                {lateral ? null : <p className="text-[11px] tabular-nums text-muted-foreground">{nomePiso(nivel)} · {contadores(piso, ativosNoPiso.length)}</p>}
              </div>
              {aviso ? <p role="status" className="max-w-full border border-warning/60 bg-background/95 px-2 py-1 text-xs">{aviso}</p> : null}
              {aViver && !verTelhado ? (
                <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 border border-border bg-background/95 py-1 pl-2 pr-1 text-xs" role="group" aria-label="A hora no edifício">
                  <Clock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="font-semibold tabular-nums">{diaSimulado ? "Dia de trabalho" : momento.hora}</span>
                  <span className="text-muted-foreground">
                    {diaSimulado ? "(simulado)" : momento.texto}
                    {!diaSimulado && momento.ocupacao === "vazio" ? (vivo.tecnicos.length ? ": só o técnico" : ": o edifício está vazio") : ""}
                    {vivo.queixas.size ? ` · ${vivo.queixas.size} ${vivo.queixas.size === 1 ? "sala com um problema" : "salas com problemas"}` : ""}
                  </span>
                  {momento.ocupacao !== "cheio" || diaSimulado ? (
                    <button
                      type="button" className={cn("min-h-11 px-2 font-semibold underline-offset-2 hover:underline", foco)}
                      onClick={() => { const novo = !diaSimulado; setDiaSimulado(novo); setNoite(novo ? false : momentoDoEdificio(new Date()).noite); tocar("escolher"); }}
                    >
                      {diaSimulado ? "Voltar à hora real" : "Ver um dia de trabalho"}
                    </button>
                  ) : null}
                </div>
              ) : null}
              {papel === "equipa" && espacosPorLigar.length && ferramenta === "mao" && !sel ? (
                <p className="max-w-full border border-border bg-background/95 px-2 py-1 text-xs">
                  {espacosPorLigar.length === 1 ? "1 espaço deste piso ainda não tem sala" : `${espacosPorLigar.length} espaços deste piso ainda não têm sala`}: escolha uma sala e ligue-a.
                </p>
              ) : null}
              {soltos && !faltaOPisoDeCima ? (
                <button type="button" onClick={irLigarPisos} className={cn("pointer-events-auto inline-flex min-h-11 max-w-full items-center gap-2 border border-warning/70 bg-background/95 px-2 py-1 text-left text-xs font-medium hover:border-foreground", foco)}>
                  <IconeEscada className="h-4 w-4 shrink-0 text-warning-text" />
                  <span>{soltos.texto}. <span className="underline">Ligar</span></span>
                </button>
              ) : null}
              {faltaOPisoDeCima && nCima != null ? (
                <button type="button" onClick={() => juntarPiso("cima")} className={cn("pointer-events-auto inline-flex min-h-11 max-w-full items-center gap-2 border border-primary bg-background px-2 py-1 text-left text-xs font-medium hover:bg-muted", foco)}>
                  <Plus className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>Sobe para um piso que ainda não existe. <span className="font-semibold underline">Criar {nomeDoNivel(nCima)}</span></span>
                </button>
              ) : null}
              {arrasto && !arrasto.cabe ? (
                <p className="flex max-w-full items-center gap-1.5 border-2 border-destructive bg-background px-2 py-1 text-xs font-semibold">
                  <Ban className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />Não cabe aí
                </p>
              ) : null}
              {/* os recados: uma zona sempre montada (o leitor de ecrã só lê o que muda numa zona que já lá estava); vazia ou discreta, não se vê */}
              <p
                role="status" aria-live="polite" aria-atomic="true"
                className={recado && !recado.discreto
                  ? cn("construtor-entra flex max-w-full items-start gap-1.5 bg-background px-2 py-1 text-xs font-semibold", recado.tom === "erro" ? "border-2 border-destructive" : "border border-primary")
                  : "sr-only"}
              >
                {recado?.tom === "erro" ? <TriangleAlert className="mt-px h-4 w-4 shrink-0 text-destructive" aria-hidden="true" /> : null}
                {recado ? <span>{recado.tom === "erro" ? <span className="sr-only">Atenção: </span> : null}{recado.texto}{recado.n % 2 ? "\u00A0" : ""}</span> : null}
              </p>
            </div>

            {/* a vista: paredes em cima, a meio ou em baixo; de cima ou em 3D; centrar; dar a volta */}
            {/* no computador, uma fila no topo (com o painel de construção em baixo, a coluna não cabia) */}
            <div className={cn("absolute right-2 top-2 z-30 flex flex-col", foto && "hidden", lateral ? "border border-border bg-background/95 [&>button]:border-0 [&>button:not([aria-pressed=true])]:bg-transparent [&>button:not([aria-pressed=true]):hover]:bg-muted [&>hr]:mx-2 [&>hr]:border-border" : "gap-1.5")} role="group" aria-label="Vista">
              <button type="button" className={botaoDaVista} aria-label={`Paredes ${NOME_PAREDES[paredes]}. Mudar a altura das paredes.`} title={`Paredes ${NOME_PAREDES[paredes]}`} onClick={mudarParedes}><IconeParedes modo={paredes} /></button>
              <button type="button" className={cn(botaoDaVista, verTelhado && "border-foreground bg-foreground text-background")} aria-label="Ver o edifício por fora, com o telhado" aria-pressed={verTelhado} title="Telhado" onClick={mudarVerTelhado}><Home className="h-5 w-5" aria-hidden="true" /></button>
              <button type="button" className={cn(botaoDaVista, vista === "cima" && "border-foreground bg-foreground text-background")} aria-label="Ver de cima" aria-pressed={vista === "cima"} title="Ver de cima" onClick={() => setVista((v) => (v === "cima" ? "3d" : "cima"))}><Eye className="h-5 w-5" aria-hidden="true" /></button>
              {lateral ? <hr aria-hidden="true" /> : null}
              <button
                type="button" className={cn(botaoDaVista, noite && "border-foreground bg-foreground text-background")} aria-pressed={noite}
                aria-label={noite ? "Passar para o dia" : "Ver de noite, com as luzes acesas"} title={noite ? "Dia" : "Noite"}
                onClick={() => { setNoite((v) => !v); tocar("escolher"); }}
              >
                {noite ? <Sun className="h-5 w-5" aria-hidden="true" /> : <Moon className="h-5 w-5" aria-hidden="true" />}
              </button>
              <button
                type="button" className={cn(botaoDaVista, aViver && "border-foreground bg-foreground text-background")} aria-pressed={aViver}
                aria-label={aViver ? "Parar de ver as pessoas" : "Ver a viver: pessoas a andar pelo edifício"} title="Ver a viver"
                onClick={() => {
                  // ao ligar, o dia acompanha a hora real: de noite acende-se a noite (o botão da noite continua a mandar)
                  if (!aViver) { const m = momentoDoEdificio(new Date()); setAgora(new Date()); setDiaSimulado(false); setNoite(m.noite); }
                  setAViver((v) => !v);
                  tocar("escolher");
                }}
              >
                <PersonStanding className="h-5 w-5" aria-hidden="true" />
              </button>
              {lateral ? <hr aria-hidden="true" /> : null}
              <button type="button" className={botaoDaVista} aria-label="Centrar a vista" title="Centrar" onClick={() => setEnquadrar((n) => n + 1)}><Scan className="h-5 w-5" aria-hidden="true" /></button>
              <button type="button" className={botaoDaVista} aria-label="Dar a volta ao edifício" title="Dar a volta" onClick={() => setGirar((n) => n + 1)}><Rotate3d className="h-5 w-5" aria-hidden="true" /></button>
              <button type="button" className={botaoDaVista} aria-label="Modo foto: tirar uma imagem bonita do edifício" title="Modo foto" onClick={entrarNaFoto}><Camera className="h-5 w-5" aria-hidden="true" /></button>
              {c.pisos.length > 1 && !lateral ? (
                <>
                  <button type="button" className={cn(botaoDaVista, "mt-2", !pisoDeCima && DESLIGADO)} aria-disabled={!pisoDeCima || undefined} aria-keyshortcuts="PageUp" aria-label={pisoDeCima ? `Subir para ${nomeDoPiso(pisoDeCima)}` : "Já está no piso mais alto"} title={pisoDeCima ? `Subir: ${nomeDoPiso(pisoDeCima)} (Page Up)` : "Piso mais alto"} onClick={() => mudarDeAndar("cima")}><ChevronUp className="h-5 w-5" aria-hidden="true" /></button>
                  <span className="max-w-11 truncate bg-background/95 px-0.5 text-center text-[10px] font-semibold leading-tight" aria-hidden="true">{nomePiso(nivel)}</span>
                  <button type="button" className={cn(botaoDaVista, !pisoDeBaixo && DESLIGADO)} aria-disabled={!pisoDeBaixo || undefined} aria-keyshortcuts="PageDown" aria-label={pisoDeBaixo ? `Descer para ${nomeDoPiso(pisoDeBaixo)}` : "Já está no piso mais baixo"} title={pisoDeBaixo ? `Descer: ${nomeDoPiso(pisoDeBaixo)} (Page Down)` : "Piso mais baixo"} onClick={() => mudarDeAndar("baixo")}><ChevronDown className="h-5 w-5" aria-hidden="true" /></button>
                </>
              ) : null}
            </div>
            {foto ? (
              <ModoFoto
                nome={nomeEdificio} estrelas={saude?.estrelas ?? 0} dia={`${diaPorExtenso(hoje)} de ${hoje.slice(0, 4)}`} hoje={hoje}
                molduras={col.pecas.filter((x) => x.tipo === "moldura")}
                noite={noite} aoNoite={() => { setNoite((v) => !v); tocar("escolher"); }}
                pessoas={aViver}
                aoPessoas={() => {
                  // com o telhado à vista as pessoas ficavam escondidas lá dentro: tira-se o telhado
                  if (!aViver) { setAgora(new Date()); setDiaSimulado(true); setVerTelhado(false); }
                  setAViver((v) => !v);
                  tocar("escolher");
                }}
                capturar={() => captura.current?.() ?? null}
                aoSair={sairDaFoto}
                aoFoto={() => tocar("pousar")}
              />
            ) : null}
          </div>

          {/* por cima da cena (a cena não muda de tamanho, por isso nada salta): o catálogo em gaveta, a barra da mão, ou o que está
              escolhido (a sala num painel: em baixo no telemóvel, num cartão ao lado no computador) */}
          {ferramenta === "pintar" && papel === "equipa" && !lateral ? (
            <BarraPintar
              modo={modoPintar} aoModo={(m) => { setModoPintar(m); setFaceMarcada(null); }}
              acab={acabPintar} aoAcab={(a) => { setAcabPintar(a); tocar("escolher"); }}
              chao={chaoPintar} aoChao={(x) => { setChaoPintar(x); tocar("escolher"); }}
              aoFachada={pintarAFachada}
              contaGotas={contaGotas} aoContaGotas={() => setContaGotas((v) => !v)}
              fechadas={fechadasParede} aoFechada={avisarFechada}
            />
          ) : (ferramenta === "porta" || ferramenta === "janela") && papel === "equipa" && !lateral ? (
            <Barra
              rotuloDaBarra="Portas e janelas"
              topo={ferramenta === "porta"
                ? <FilaDeAmostras nome="Estilo da porta" opcoes={ESTILOS_PORTA} valor={estiloPorta} aoEscolher={(e) => { setEstiloPorta(e); tocar("escolher"); }} />
                : <FilaDeAmostras nome="Estilo da janela" opcoes={ESTILOS_JANELA} valor={estiloJanela} aoEscolher={(e) => { setEstiloJanela(e); tocar("escolher"); }} />}
            >
              {(["porta", "janela"] as const).map((f) => (
                <button key={f} type="button" aria-pressed={ferramenta === f} className={cn(chip(ferramenta === f), "min-h-12 flex-1 sm:flex-none")} onClick={() => escolherFerramenta(f)}>
                  <span className="inline-flex items-center gap-1.5">{f === "porta" ? <DoorOpen className="h-4 w-4" aria-hidden="true" /> : <AppWindow className="h-4 w-4" aria-hidden="true" />}{f === "porta" ? "Porta" : "Janela"}</span>
                </button>
              ))}
            </Barra>
          ) : !lateral && catalogoAVista ? (
            <div ref={refGaveta} data-construtor-painel="" className="construtor-entra absolute inset-x-0 bottom-0 z-30 border-t border-border">{painelDoCatalogo}</div>
          ) : mao ? (
            <BarraDaMao
              modelo={mao.tipo === "ligacao" ? null : mao.modelo}
              ligacao={mao.tipo === "ligacao" ? mao.qual : null}
              titulo={mao.tipo === "equipamento" ? equipamento?.nome ?? "Equipamento" : modeloNaMao?.nome ?? "Objeto"}
              sub={mao.tipo === "equipamento" ? (aTratar ? "A enviar…" : papel === "cliente" ? "Pedido à BMG" : "Equipamento novo") : modeloNaMao?.encosto ? "Encosta-se à parede" : modeloNaMao?.tapete ? "Fica por baixo de tudo" : "Na mão"}
              rot={rot}
              encosta={!!modeloNaMao?.encosto}
              ocupado={aTratar}
              aoRodar={rodarAgora}
              aoFeito={largar}
              aoCatalogo={!lateral && mao.tipo === "objeto" ? () => setGaveta(true) : undefined}
              aoTrocarLigacao={mao.tipo === "ligacao" ? trocarLigacao : undefined}
              aoPousarAoCentro={pousarAoCentro}
              salaDoPouso={salaDoPouso ? salaDoPouso.nome || "Sala" : null}
              atalhos={atalhos}
            />
          ) : verTelhado && papel === "equipa" && !sel && ferramenta === "mao" && !lateral ? (
            <BarraTelhado telhado={telhado} aoMudar={mudarTelhado} fechadas={fechadasTelha} aoFechada={avisarFechada} />
          ) : salaSel && podeMexer(papel, "sala", "mudar") && !lateral ? (
            <div className="absolute inset-x-0 bottom-0 z-30 max-h-[40%] overflow-y-auto overscroll-contain border-t border-border bg-card sm:inset-x-auto sm:bottom-auto sm:right-16 sm:top-2 sm:max-h-[calc(100%-1rem)] sm:w-80 sm:border">
              <PainelSala ambiente={ambientes.get(salaSel.id)} aoResolver={resolverFalta} acaoEquipamento={podeEquipamento ? (papel === "cliente" ? "Pedir" : "Juntar") : undefined} sala={salaSel} espacos={espacosDoPiso} ligados={espacosLigados} aoMudar={mudarOPiso} aoApagar={apagarSel} aoMobilar={papel === "equipa" ? mobilar : undefined} />
            </div>
          ) : objSel ? (
            <Barra
              rotuloDaBarra="Objeto escolhido"
              topo={temCores(objSel.modelo) ? (
                <FilaDeAmostras
                  nome="Cor" valor={objSel.cor ?? "original"} aoEscolher={mudarCorDoObjeto}
                  opcoes={[{ id: "original", nome: "Original", cor: corOriginal(modeloPorId(objSel.modelo)!) }, ...CORES_OBJETO]}
                />
              ) : null}
            >
              <NomeNaBarra titulo={modeloPorId(objSel.modelo)?.nome ?? "Objeto"} sub="Arraste-o para o mudar de sítio" />
              <button type="button" className={cn(botaoAcao("perigo"), "w-12 px-0 sm:w-auto sm:px-3")} aria-label="Apagar" onClick={apagarSel}><Trash2 className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">Apagar</span></button>
              <button type="button" className={cn(botaoAcao(), "w-12 px-0 sm:w-auto sm:px-3")} aria-label="Duplicar" onClick={duplicarSel}><Copy className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">Duplicar</span></button>
              <BotaoRodar rot={objSel.rot} aoRodar={rodarAgora} atalhos={atalhos} />
            </Barra>
          ) : ativoSel ? (
            <Barra rotuloDaBarra="Equipamento escolhido">
              <NomeNaBarra titulo={ativoSel.nome} sub={ativoSel.aSair ? "À espera da BMG para sair" : papel === "equipa" && aConfirmarTirar === ativoSel.id ? "Sai do edifício. Não se anula." : mov[ativoSel.id] ? "Sítio novo por guardar" : "Arraste-o para o mudar de sítio"} />
              {papel === "cliente" && aoPedirTirar ? (
                ativoSel.aSair
                  ? <span className="inline-flex min-h-12 shrink-0 items-center gap-1.5 px-1 text-xs font-semibold text-warning-text"><Hourglass className="h-4 w-4" aria-hidden="true" />Pedido feito</span>
                  : <button type="button" className={botaoAcao(aConfirmarTirar === ativoSel.id ? "forte" : "perigo")} disabled={aTratar} onClick={() => void pedirTirar(ativoSel.id)}>{aConfirmarTirar === ativoSel.id ? "Confirmar pedido" : "Pedir para tirar"}</button>
              ) : null}
              {papel === "equipa" && aoRetirarAtivo ? (
                <button type="button" className={cn(botaoAcao(aConfirmarTirar === ativoSel.id ? "forte" : "perigo"), aConfirmarTirar !== ativoSel.id && "w-12 px-0 sm:w-auto sm:px-3")} aria-label={aConfirmarTirar === ativoSel.id ? "Confirmar: tirar do edifício" : "Tirar do edifício"} disabled={aTratar} onClick={() => void retirarAtivo(ativoSel.id)}>
                  {aTratar ? "A tirar…" : aConfirmarTirar === ativoSel.id ? "Confirmar" : <><Trash2 className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">Tirar</span></>}
                </button>
              ) : null}
              <BotaoRodar rot={ativoSel.rot ?? 0} aoRodar={rodarAgora} atalhos={atalhos} />
            </Barra>
          ) : ligSel ? (
            <Barra rotuloDaBarra={`${NOME_LIGACAO[ligSel.tipo]} escolhida`}>
              <NomeNaBarra titulo={NOME_LIGACAO[ligSel.tipo]} sub={pisoDeCima ? `Sobe para ${nomeDoPiso(pisoDeCima)}` : "Sobe para um piso que ainda não existe"} />
              <button type="button" className={cn(botaoAcao("perigo"), "w-12 px-0 sm:w-auto sm:px-3")} aria-label="Apagar" onClick={apagarSel}><Trash2 className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">Apagar</span></button>
              <BotaoRodar rot={ligSel.rot} aoRodar={rodarAgora} atalhos={atalhos} />
            </Barra>
          ) : outroSel ? (
            <Barra
              rotuloDaBarra="Peça escolhida"
              topo={(() => {
                const a = outroSel.tipo === "abertura" ? piso.aberturas.find((i) => i.id === outroSel.id) : undefined;
                if (!a || !podeMexer(papel, "abertura", "mudar")) return null;
                return a.tipo === "porta"
                  ? <FilaDeAmostras nome="Estilo da porta" opcoes={ESTILOS_PORTA} valor={a.estilo ?? ESTILO_PORTA_POR_OMISSAO} aoEscolher={(e) => mudarEstiloDaAbertura(a.id, e)} />
                  : <FilaDeAmostras nome="Estilo da janela" opcoes={ESTILOS_JANELA} valor={a.estilo ?? ESTILO_JANELA_POR_OMISSAO} aoEscolher={(e) => mudarEstiloDaAbertura(a.id, e)} />;
              })()}
            >
              <NomeNaBarra titulo={outroSel.tipo === "parede" ? "Parede" : piso.aberturas.find((a) => a.id === outroSel.id)?.tipo === "janela" ? "Janela" : "Porta"} sub="Arraste para mudar de sítio" />
              <button type="button" className={botaoAcao("perigo")} onClick={apagarSel}><Trash2 className="h-4 w-4" aria-hidden="true" />Apagar</button>
            </Barra>
          ) : null}
        </div>
      </div>

      {/* no computador e no tablet deitado: o painel de construção (como nos jogos); no telemóvel: a barra das ferramentas */}
      {lateral ? (
        <PainelConstrucao
          papel={papel} ferramenta={ferramenta} ferramentas={ferramentas}
          acesa={parteAtiva(ferramenta, verTelhado && !sel, exterior)}
          aoParte={escolherParte} aoFerramenta={(f) => { setExterior(false); escolherFerramenta(f); }}
          titulo={doca.titulo}
        >
          {doca.corpo}
        </PainelConstrucao>
      ) : null}
      {lateral ? null : <nav aria-label="Ferramentas" className="grid border-t border-border bg-background" style={{ gridTemplateColumns: `repeat(${ferramentas.length}, minmax(0, 1fr))` }}>
        {ferramentas.map((id, i) => {
          const f = FERRAMENTAS[id];
          const Icone = f.icone;
          const ativa = botaoDaFerramenta(ferramenta) === id;
          const nomes = NOME_NA_BARRA[id];
          return (
            <button
              key={id}
              type="button"
              aria-pressed={ativa}
              aria-keyshortcuts={atalhos ? String(i + 1) : undefined}
              data-ferramenta={id}
              title={`${nomes?.longo ?? f.nome} (${i + 1})`}
              aria-label={nomes?.longo}
              onClick={() => escolherFerramenta(id)}
              className={cn(
                "relative flex min-h-14 flex-col items-center justify-center gap-1 border-r border-border px-0.5 text-[10px] font-semibold normal-case tracking-normal transition-colors last:border-r-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none min-[420px]:text-[11px] sm:text-xs sm:uppercase sm:tracking-[0.12em]",
                ativa ? "bg-primary text-primary-foreground shadow-[inset_0_4px_0_0_hsl(var(--foreground))]" : "bg-background text-foreground hover:bg-muted",
              )}
            >
              <Icone className={cn("h-5 w-5 transition-transform motion-reduce:transition-none", ativa && "scale-110")} aria-hidden="true" />
              {nomes?.curto ?? f.nome}
            </button>
          );
        })}
      </nav>}

      {ajuda ? <Ajuda aoFechar={() => setAjuda(false)} atalhos={atalhos} aoMudarAtalhos={(ligados) => { setAtalhos(ligados); guardarAtalhos(ligados); }} /> : null}

      {aSair ? (
        <div role="alertdialog" aria-modal="true" aria-labelledby={idSair} data-prende-foco="" className="absolute inset-0 z-[60] grid place-items-center bg-foreground/40 p-4">
          <div className="w-full max-w-sm space-y-4 border border-border bg-background p-5">
            <p id={idSair} className="text-base font-semibold">{semGuardar ? "O que fez não fica guardado." : "Tem alterações por guardar."}</p>
            <div className="flex flex-col gap-2">
              {semGuardar ? null : (
                <Button ref={botaoGuardarESair} className={cn("min-h-11 rounded-none", aGravar && DESLIGADO)} aria-disabled={aGravar || undefined} onClick={() => { if (!aGravar) void guardar().then((ok) => { if (ok) aoSair(); else setASair(false); }); }}>{aGravar ? "A guardar…" : "Guardar e sair"}</Button>
              )}
              <Button variant="outline" className="min-h-11 rounded-none text-destructive" onClick={aoSair}>Sair sem guardar</Button>
              <Button ref={botaoContinuar} variant="ghost" className="min-h-11 rounded-none" onClick={() => setASair(false)}>Continuar</Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
