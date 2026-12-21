// BMLar Beta: a cena do modo «Construir» (react-three-fiber). Carrega-se à parte, como a Cena3D. Mostra um piso de cada vez, numa
// grelha de 1 m, em coordenadas absolutas (as da construção e das posições dos ativos).
//  - os gestos leem-se diretamente do canvas (pointer events) e resolvem-se com contas puras (regrasConstrucao.ts e
//    regrasConstrutor.ts: o raio do dedo, o ponto no chão, o item escolhido, onde pousa o que está na mão e se cabe); não dependem
//    dos eventos do fiber nem de malhas invisíveis;
//  - «Sala» e «Parede»: arrastar desenha (um dedo ou o botão esquerdo);
//  - com alguma coisa NA MÃO (um objeto do catálogo, um equipamento novo, uma escada ou um elevador): o fantasma segue o rato; com o
//    dedo, aparece quando o dedo toca no chão, segue-o um pouco acima dele (para o dedo não o tapar) e pousa ao levantar. Fica verde
//    se cabe e vermelho se não. Roda-se com o botão do ecrã, a tecla R, o clique direito ou a roda do rato com Shift;
//  - «Mão»: um toque escolhe; arrastar um objeto, um equipamento ou uma escada muda-o logo de sítio (as salas, as paredes, as portas
//    e as janelas só depois de escolhidas); arrastar o resto roda a câmara;
//  - dois dedos, a roda e o botão direito são sempre da câmara: o segundo dedo cancela o que o primeiro estava a fazer.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import { AirVent, Archive, Armchair, Bath, Bed, DoorOpen, Dumbbell, Heart, LampDesk, Lightbulb, Maximize2, Paintbrush, Refrigerator, Smile, Sprout, Sun, ThermometerSun, Wrench, type LucideIcon } from "lucide-react";
import * as THREE from "three";
import { ESP_DESENHO, anguloDaAbertura, malhaDasLigacoes } from "./construir3d";
import { Malha } from "./geometrias";
import { funcaoDoModelo } from "./catalogoMenus";
import { Y_RELVADO } from "./Ambiente";
import { Ambiente, Caixa, ContornoChao, Etiqueta, Figura, FormaEquipamento, Marcador, Moldura, ObjetoGenerico, PisoConstruido, useRecursos, type Recursos } from "./pecas3d";
import { VELOCIDADE, aleatorio, passoDaVida, pessoasIniciais, type Pessoa, type Ponto2 } from "./regrasVida";
import { ficaNaSala, type Ocupacao, type Queixa } from "./regrasVivo";
import { ambientesDoPiso, type AmbienteSala, type Falta } from "./regrasAmbiente";
import { semMovimento } from "./desenhos";
import {
  ALTURAS_PAREDE, ESP_PAREDE, LARGURA_ABERTURA, MEDIDAS_LIGACAO, alvosDasLigacoes, alvosDosObjetos, ancoraDoItem, encaixar, encaixarAbertura, escolherItem, medidasDaSala,
  modeloDoAtivo, modeloPorId, pegadaDaLigacao, pegadaDoObjeto, pontasDaParede, pontoNoChao, projetar, paredeMaisProxima,
  limitesDaConstrucao,
  type CaixaAlvo, type IdAcab, type ItemRef, type LigacaoC, type Limites, type ModoParedes, type Ocupante, type PisoC, type Raio, type Ret, type Rot, type SalaC, type TelhadoC, type TipoLigacao,
} from "./regrasConstrucao";
import { alturasDoPiso, faceNoRaio, ladosDaSala, vistaArredondada, type FaceParede, type Vista } from "./regrasAcabamentos";
import { ondePousa, pegadaDoAtivo, type Ferramenta, type NaMao } from "./regrasConstrutor";
import { OLHAR_PISO, distanciaParaPiso, type ColocacaoAtivo } from "./regrasPlanta";

export type { Ferramenta, NaMao } from "./regrasConstrutor";

/** Um equipamento ou posto deste piso, com o centro em coordenadas absolutas. */
export interface AtivoNoPiso {
  id: string;
  nome: string;
  x: number;
  z: number;
  c: Pick<ColocacaoAtivo, "forma" | "larg" | "prof" | "alt" | "y" | "modelo">;
  /** A rotação (Construcao.rotacoes); 0 se não vier. */
  rot?: Rot;
  /** Há um pedido para o tirar, à espera da BMG: fica marcado. */
  aSair?: boolean;
}

/** Um equipamento que o cliente pediu para juntar e que ainda espera pela BMG: desenha-se translúcido e marcado. */
export interface EquipamentoAEspera {
  id: string;
  nome: string;
  /** O modelo do catálogo escolhido no pedido (sem ele, o da forma). */
  modelo: string | null;
  forma: string;
  x: number;
  z: number;
  rot: Rot;
}

/**
 * Um andar por baixo do que se está a construir (ou por cima, com o telhado à vista): desenha-se inteiro, `y` metros abaixo ou
 * acima (o edifício todo, como no jogo). `zonas`: o que leva telhado (regrasAcabamentos.zonasATelhar).
 */
export interface AndarAbaixo { piso: PisoC; y: number; ativos: readonly AtivoNoPiso[]; buracos: readonly Ret[]; zonas: readonly Ret[] }

export interface CenaConstruirProps {
  piso: PisoC;
  /** O piso de referência (o de baixo; numa cave, o de cima): desenha-se o contorno das salas, para alinhar. */
  pisoAbaixo: PisoC | null;
  /** O piso que existe logo abaixo deste: as escadas e os elevadores dele abrem o chão daqui e vê-se onde chegam. */
  deBaixo?: PisoC | null;
  ativos: readonly AtivoNoPiso[];
  aEspera?: readonly EquipamentoAEspera[];
  ferramenta: Ferramenta;
  /** O que está na mão, pronto a pousar (um objeto, um equipamento novo, uma escada ou um elevador), e a rotação. */
  mao: NaMao | null;
  rot: Rot;
  sel: ItemRef | null;
  /** O item que se está a arrastar e se cabe onde está agora (verde ou vermelho). */
  arrasto?: { item: ItemRef; cabe: boolean } | null;
  /** O id do objeto acabado de pousar (faz o «pop»). */
  nasceu?: string | null;
  /** O que ocupa lugar neste piso além da construção (ativos, pedidos à espera, buracos): para o verde e o vermelho do fantasma. */
  ocupantes: readonly Ocupante[];
  /** A altura a que as paredes se mostram. */
  paredes: ModoParedes;
  /** A área da grelha (o que está construído, com folga). */
  area: Limites;
  /** O que a câmara enquadra (um pouco menos do que a grelha). */
  enquadramento: Limites;
  vista: "3d" | "cima";
  /** Mudar este número volta a enquadrar a câmara. */
  enquadrar: number;
  /** Cada vez que este número sobe, a câmara dá um oitavo de volta ao edifício. */
  girar?: number;
  /** Se este item se pode arrastar com a Mão (o papel de quem usa decide). */
  podeArrastar: (item: ItemRef) => boolean;
  aoCriarSala: (ax: number, az: number, bx: number, bz: number) => void;
  aoCriarParede: (ax: number, az: number, bx: number, bz: number) => void;
  /** Um toque sem arrasto e sem nada na mão: o ponto no chão e o que lá está. */
  aoTocar: (ponto: { x: number; z: number }, item: ItemRef | null) => void;
  /** Pousar o que está na mão: o ponto no chão onde o dedo (ou o fantasma) estava. */
  aoPousar: (ponto: { x: number; z: number }) => void;
  /** Rodar o que está na mão ou escolhido (clique direito, roda do rato com Shift). */
  aoRodar: () => void;
  /** Arrastar um item: (x, z) é onde a âncora dele deve ficar. */
  aoArrastar: (fase: "inicio" | "meio" | "fim" | "cancelar", item: ItemRef, x: number, z: number) => void;
  /**
   * Puxar uma parede da sala escolhida pelas pegas (como nos jogos de construção): `lado` 0 trás, 1 direita, 2 frente, 3 esquerda;
   * `valor` é onde o lado fica (x nos lados 1 e 3, z nos 0 e 2). Sem isto, não há pegas.
   */
  aoPuxar?: (fase: "inicio" | "meio" | "fim" | "cancelar", salaId: string, lado: 0 | 1 | 2 | 3, valor: number) => void;
  aoPerderContexto: () => void;
  rotulo: string;
  /** Píxeis da cena tapados em baixo por uma gaveta (o catálogo no telemóvel): a imagem sobe metade, para o edifício se ver. */
  tapadoEmBaixo?: number;
  /** O que fica a vermelho porque se vai apagar (ferramenta Apagar: o rato por cima, ou o primeiro toque). */
  aApagar?: ItemRef | null;
  /** Com o rato (sem botão carregado) e a ferramenta Apagar: o que está debaixo do rato, ou null. */
  aoPairar?: (item: ItemRef | null) => void;
  /** Os andares por baixo deste, do mais baixo (o rés-do-chão) para cima: o relvado fica ao nível do primeiro. */
  andaresAbaixo?: readonly AndarAbaixo[];
  /** Os andares por cima deste: só se desenham com o telhado à vista. */
  andaresAcima?: readonly AndarAbaixo[];
  /** O que deste piso leva telhado. */
  zonasDoPiso?: readonly Ret[];
  /** O estilo do telhado e o acabamento da fachada (de todo o edifício). */
  telhado: TelhadoC;
  fachada?: IdAcab | null;
  /** Ver o edifício por fora: as paredes inteiras, os andares de cima e os telhados. */
  verTelhado?: boolean;
  /** De noite: céu escuro, as salas com a luz acesa, os candeeiros a brilhar e as janelas quentes. */
  noite?: boolean;
  /** «Ver a viver»: pessoas a andar pelas salas e a passar pelas portas (só a vista: não se gravam). */
  aViver?: boolean;
  /** O edifício vivo (fase C): as salas com um equipamento com problema (as pessoas queixam-se), tudo em dia (corações), quanta
   * gente há à hora a que se vê, e os técnicos com check-in neste piso. */
  vivo?: { queixas: ReadonlyMap<string, Queixa>; coracoes: boolean; ocupacao: Ocupacao; tecnicos: readonly TecnicoNaCena[] };
  /** O tema da época que se vê (coleção, fase D): luzes nas paredes e uma árvore na maior sala. */
  tema?: "natal" | null;
  /** O modo foto: a cena regista aqui a função que tira a imagem do que se vê agora (PNG em data URL, ou null). */
  captura?: MutableRefObject<(() => string | null) | null>;
  /** Sem a grelha de construção (o modo foto: a imagem fica limpa). */
  semGrelha?: boolean;
  /** Uma sala acabou de subir de estrelas: «+★» a subir por cima dela (n muda a cada festa). */
  festaSala?: { salaId: string; estrelas: number; n: number } | null;
  /** Ferramenta Pintar: um toque numa face de parede (ou, sem face, no chão: o ponto). */
  aoPintar?: (face: FaceParede | null, ponto: { x: number; z: number } | null) => void;
  /** Ferramenta Pintar, com o rato: a face debaixo dele (para a marcar antes de pintar). */
  aoPairarFace?: (face: FaceParede | null) => void;
  /** A face marcada (debaixo do rato, com a ferramenta Pintar). */
  faceMarcada?: FaceParede | null;
}

const ARRASTO_PX = 8;
/** As pegas para puxar as paredes de uma sala: a meio de cada lado, um nada para fora, rente ao chão. */
const Y_PEGA = 0.08;
const FORA_PEGA = 0.45;
const PROJ = new THREE.Vector3();
function pegasDaSala(s: Pick<SalaC, "x" | "z" | "larg" | "prof">): { x: number; z: number; ang: number }[] {
  const cx = s.x + s.larg / 2, cz = s.z + s.prof / 2;
  return [
    { x: cx, z: s.z - FORA_PEGA, ang: Math.PI / 2 },
    { x: s.x + s.larg + FORA_PEGA, z: cz, ang: 0 },
    { x: cx, z: s.z + s.prof + FORA_PEGA, ang: -Math.PI / 2 },
    { x: s.x - FORA_PEGA, z: cz, ang: Math.PI },
  ];
}

/**
 * As pessoas a viver no piso (regrasVida): andam de sítio em sítio, param viradas para o que foram ver e passam portas. Cada uma é
 * uma Figura com a sua roupa; anda-se em cada quadro (a cena desenha a pedido: pede-se um quadro novo enquanto há gente). Com
 * «menos movimento» pedido no sistema, ficam paradas onde estão.
 */
/** O que cada pessoa pensa (o balão): o que mais falta à sala onde está, ou um coração se a sala está boa. */
const ICONE_FALTA: Record<Falta["id"], LucideIcon> = { essencial: Armchair, porta: DoorOpen, janela: Sun, luz: Lightbulb, vida: Sprout, cor: Paintbrush, espaco: Maximize2, equipamento: AirVent };
const ICONE_ESSENCIAL: Partial<Record<NonNullable<Falta["funcao"]>, LucideIcon>> = {
  assentos: Armchair, mesas: LampDesk, camas: Bed, canalizacao: Bath, eletrodomesticos: Refrigerator, desporto: Dumbbell, arrumacao: Archive,
};
function balaoDe(a: AmbienteSala | undefined, queixa?: Queixa, coracoes = false): { Icone: LucideIcon; feliz: boolean } | null {
  // o estado real primeiro: um equipamento avariado na sala pesa mais do que a decoração
  if (queixa) return { Icone: queixa === "calor" ? ThermometerSun : Wrench, feliz: false };
  if (coracoes) return { Icone: Heart, feliz: true };
  if (!a) return null;
  if (a.humor === "feliz") return { Icone: Heart, feliz: true };
  const f = a.faltas[0];
  if (!f) return { Icone: Smile, feliz: true };
  // no essencial, o balão diz o que falta mesmo (uma mesa, uma cama, um frigorífico…)
  const Icone = f.id === "essencial" && f.funcao ? ICONE_ESSENCIAL[f.funcao] ?? Armchair : ICONE_FALTA[f.id];
  return { Icone, feliz: false };
}

/** O balão por cima de uma pessoa (não apanha toques). */
function Balao({ Icone, feliz }: { Icone: LucideIcon; feliz: boolean }) {
  return (
    <Html position={[0, 2.05, 0]} center zIndexRange={[19, 0]} pointerEvents="none" style={{ pointerEvents: "none" }}>
      <div className="construtor-balao relative grid h-8 w-8 place-items-center rounded-full border border-border bg-white shadow-sm" aria-hidden="true">
        <Icone className={feliz ? "h-4 w-4 fill-rose-500 text-rose-500" : "h-4 w-4 text-slate-700"} />
        <span className="absolute -bottom-1.5 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full border border-border bg-white" />
      </div>
    </Html>
  );
}

/** Um técnico com check-in, neste piso: o caminho (da porta até ao equipamento), para onde olha e quanto da tarefa já vai. */
export interface TecnicoNaCena { id: string; nome: string; caminho: readonly Ponto2[]; olhar: number; progresso: number; concluida: boolean }

/** O técnico em serviço: entra pela porta, vai ao equipamento e fica lá a trabalhar, com a barra da tarefa por cima. */
function TecnicoEmServico({ r, t }: { r: Recursos; t: TecnicoNaCena }) {
  const invalidate = useThree((s) => s.invalidate);
  const parado = useMemo(() => semMovimento(), []);
  const g = useRef<THREE.Group>(null);
  // a posição fica aqui e não volta ao início quando os dados se releem (o caminho só muda de verdade com outra chave: ver a lista)
  const estado = useRef<{ k: number; x: number; z: number } | null>(null);
  if (!estado.current) {
    const k = parado ? Math.max(0, t.caminho.length - 1) : 0, q = t.caminho[k] ?? { x: 0, z: 0 };
    estado.current = { k, x: q.x, z: q.z };
  }
  const [chegou, setChegou] = useState(parado || t.caminho.length < 2);
  useFrame((_, dt) => {
    const e = estado.current, grupo = g.current;
    if (!grupo || !e) return;
    const alvo = t.caminho[e.k + 1];
    if (!alvo) {
      grupo.position.set(e.x, 0, e.z);
      grupo.rotation.y = t.olhar;
      if (!chegou) setChegou(true);
      return;
    }
    const dx = alvo.x - e.x, dz = alvo.z - e.z, dist = Math.hypot(dx, dz), passo = VELOCIDADE * Math.min(dt, 0.1);
    if (dist <= passo) { e.x = alvo.x; e.z = alvo.z; e.k += 1; } else { e.x += (dx / dist) * passo; e.z += (dz / dist) * passo; }
    grupo.position.set(e.x, Math.abs(Math.sin(performance.now() / 111)) * 0.035, e.z);
    grupo.rotation.y = Math.atan2(dx, dz);
    invalidate();
  });
  const pct = Math.round(t.progresso * 100);
  return (
    <group ref={g} position={[estado.current.x, 0, estado.current.z]}>
      <Figura r={r} x={0} y={0} z={0} tecnico animada={chegou && !t.concluida} />
      {chegou ? (
        <Html position={[0, 2.2, 0]} center zIndexRange={[20, 0]} pointerEvents="none" style={{ pointerEvents: "none" }}>
          <div className="construtor-balao w-24 border border-border bg-white px-1.5 py-0.5 text-center shadow-sm" role="img" aria-label={`${t.nome}: ${t.concluida ? "tarefa concluída" : `tarefa a ${pct}%`}`}>
            <p className="truncate text-[10px] font-semibold leading-tight text-slate-800">{t.concluida ? "Concluído" : t.nome}</p>
            <div className="mt-1 h-1.5 w-full bg-slate-200"><div className={t.concluida ? "h-full bg-emerald-500" : "h-full bg-sky-500"} style={{ width: `${pct}%` }} /></div>
          </div>
        </Html>
      ) : null}
    </group>
  );
}

function GenteAViver({ r, piso, ambientes, vivo }: { r: Recursos; piso: PisoC; ambientes: ReadonlyMap<string, AmbienteSala>; vivo?: CenaConstruirProps["vivo"] }) {
  const invalidate = useThree((s) => s.invalidate);
  const chave = piso.salas.map((s) => s.id).join(",");
  const [gente, setGente] = useState<Pessoa[]>(() => pessoasIniciais(piso));
  const vivas = useRef<Pessoa[]>(gente);
  const corpos = useRef(new Map<string, THREE.Group>());
  const rnd = useMemo(() => aleatorio(Date.now() & 0xffff), []);
  const parado = useMemo(() => semMovimento(), []);
  const atual = useRef(piso);
  atual.current = piso;
  const queixasRef = useRef<ReadonlyMap<string, Queixa>>(new Map());
  queixasRef.current = vivo?.queixas ?? new Map();
  const ocupacao = vivo?.ocupacao ?? "cheio";
  /** Fica no edifício a esta hora (as pessoas de cada sala são 0, 1, 2…: ao almoço só fica a primeira; fora de horas, ninguém). */
  const fica = useCallback((pe: Pessoa) => ficaNaSala(Number(pe.id.split(":").pop()) || 0, ocupacao), [ocupacao]);
  // salas novas ou apagadas: as pessoas das salas que ficam continuam onde estão; as das novas aparecem
  useEffect(() => {
    const novas = pessoasIniciais(atual.current);
    const ficam = vivas.current.filter((pe) => atual.current.salas.some((s) => s.id === pe.salaId));
    const juntas = [...ficam, ...novas.filter((n) => !ficam.some((f) => f.id === n.id))];
    vivas.current = juntas;
    setGente(juntas);
  }, [chave]);
  useEffect(() => { invalidate(); }, [invalidate]);
  // rapidez: com as pessoas a andar desenha-se tudo a cada imagem; o edifício não mexe, por isso as sombras do sol não se refazem a cada
  // imagem (era metade do trabalho): refazem-se quando o piso muda e uma vez por segundo (as das pessoas, pequenas, seguem devagar)
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const sm = gl.shadowMap;
    sm.autoUpdate = false;
    sm.needsUpdate = true;
    const t = setInterval(() => { sm.needsUpdate = true; }, 1000);
    return () => { clearInterval(t); sm.autoUpdate = true; sm.needsUpdate = true; invalidate(); };
  }, [gl, invalidate]);
  useEffect(() => { gl.shadowMap.needsUpdate = true; }, [gl, piso]);
  // os balões: de 4 em 4 segundos, umas pessoas dizem o que pensam da sala onde estão
  const [baloes, setBaloes] = useState<ReadonlySet<string>>(new Set());
  const [salaDe, setSalaDe] = useState<Record<string, string>>({});
  useEffect(() => {
    const escolher = () => {
      const l = vivas.current.filter((pe) => fica(pe));
      const n = Math.min(l.length, Math.max(1, Math.round(l.length / 3)));
      const ids = new Set<string>();
      // quem está numa sala com um equipamento avariado queixa-se sempre (é o que se quer ver logo)
      for (const pe of l) if (queixasRef.current.has(pe.salaId)) ids.add(pe.id);
      for (let k = 0; k < n * 3 && ids.size < n && l.length; k++) ids.add(l[Math.floor(rnd() * l.length)]!.id);
      setSalaDe(Object.fromEntries(l.map((pe) => [pe.id, pe.salaId])));
      setBaloes(ids);
      invalidate();
    };
    escolher();
    const t = setInterval(escolher, 4000);
    return () => clearInterval(t);
  }, [rnd, invalidate, chave, fica]);
  useFrame((_, dt) => {
    if (parado) return;
    vivas.current = passoDaVida(atual.current, vivas.current, dt, rnd);
    const t = performance.now() / 1000;
    for (const pe of vivas.current) {
      const g = corpos.current.get(pe.id);
      if (!g) continue;
      g.position.set(pe.x, pe.anda ? Math.abs(Math.sin(t * 9 + pe.x)) * 0.035 : 0, pe.z);
      g.rotation.y = pe.ang;
      g.rotation.z = pe.anda ? Math.sin(t * 9 + pe.x) * 0.04 : 0;
    }
    invalidate();
  });
  return (
    <>
      {(vivo?.tecnicos ?? []).map((t) => { const f = t.caminho[t.caminho.length - 1]; return <TecnicoEmServico key={`${t.id}:${f?.x.toFixed(1)},${f?.z.toFixed(1)}`} r={r} t={t} />; })}
      {gente.filter(fica).map((pe) => (
        <group
          key={pe.id} position={[pe.x, 0, pe.z]} rotation={[0, pe.ang, 0]}
          ref={(g) => { if (g) corpos.current.set(pe.id, g); else corpos.current.delete(pe.id); }}
        >
          <Figura r={r} x={0} y={0} z={0} tecnico={pe.tecnico} cores={pe.visual} />
          {baloes.has(pe.id) ? (() => { const sid = salaDe[pe.id] ?? pe.salaId; const b = balaoDe(ambientes.get(sid), vivo?.queixas.get(sid), vivo?.coracoes); return b ? <Balao key={`${pe.id}-${salaDe[pe.id]}`} {...b} /> : null; })() : null}
        </group>
      ))}
    </>
  );
}

/** Quantas luzes de noite, no máximo (cada uma pesa em todos os materiais): as salas maiores primeiro, depois os candeeiros. */
const MAX_LUZES_SALA = 8, MAX_LUZES_CANDEEIRO = 6;
/** De noite: uma luz quente no teto de cada sala e uma em cada candeeiro (até aos limites); as janelas ficam a brilhar. */
/** As cores das luzes de Natal (vão rodando, devagar: pisca sem cansar nem gastar bateria). */
const CORES_NATAL = ["#FF4D4D", "#FFD447", "#4DD86C", "#5AA9FF", "#FFFFFF"].map((c) => new THREE.Color(c));
const ESPACO_LUZES = 0.45;
const MAX_LUZES_NATAL = 900;

/** O tema de Natal: um fio de luzes no alto das paredes de cada sala (por fora) e uma árvore enfeitada na maior sala. */
function TemaNatal({ piso, alt }: { piso: PisoC; alt: number }) {
  const invalidate = useThree((s) => s.invalidate);
  const malha = useRef<THREE.InstancedMesh>(null);
  const pontos = useMemo(() => {
    const res: [number, number][] = [];
    for (const s of piso.salas) {
      const cantos: [number, number][] = [[s.x, s.z], [s.x + s.larg, s.z], [s.x + s.larg, s.z + s.prof], [s.x, s.z + s.prof]];
      for (let k = 0; k < 4; k++) {
        const [ax, az] = cantos[k]!, [bx, bz] = cantos[(k + 1) % 4]!;
        const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / ESPACO_LUZES));
        for (let i = 0; i < n && res.length < MAX_LUZES_NATAL; i++) res.push([ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n]);
      }
    }
    return res;
  }, [piso.salas]);
  const y = Math.max(0.35, alt) + 0.06;
  // as posições: uma vez; as cores: rodam de 0,8 em 0,8 s (sem movimento pedido pelo sistema, ficam paradas)
  useLayoutEffect(() => {
    const m = malha.current;
    if (!m) return;
    const o = new THREE.Object3D();
    pontos.forEach(([x, z], i) => { o.position.set(x, y + (i % 2 ? -0.05 : 0), z); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, CORES_NATAL[i % CORES_NATAL.length]!); });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    invalidate();
  }, [pontos, y, invalidate]);
  useEffect(() => {
    if (semMovimento()) return;
    let passo = 0;
    const t = setInterval(() => {
      const m = malha.current;
      if (!m) return;
      passo++;
      for (let i = 0; i < pontos.length; i++) m.setColorAt(i, CORES_NATAL[(i + passo) % CORES_NATAL.length]!);
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      invalidate();
    }, 800);
    return () => clearInterval(t);
  }, [pontos, invalidate]);
  const maior = useMemo(() => [...piso.salas].sort((a, b) => b.larg * b.prof - a.larg * a.prof)[0] ?? null, [piso.salas]);
  // a árvore num canto de trás da maior sala (não tapa a porta, que costuma ser à frente)
  const arvore = maior ? { x: maior.x + Math.min(0.75, maior.larg / 3), z: maior.z + Math.min(0.75, maior.prof / 3) } : null;
  return (
    <group>
      {pontos.length ? (
        <instancedMesh key={pontos.length} ref={malha} args={[undefined, undefined, pontos.length]} frustumCulled={false}>
          <sphereGeometry args={[0.055, 8, 6]} />
          <meshBasicMaterial toneMapped={false} />
        </instancedMesh>
      ) : null}
      {arvore ? (
        <group position={[arvore.x, 0, arvore.z]}>
          <mesh position={[0, 0.15, 0]} castShadow><cylinderGeometry args={[0.07, 0.09, 0.3, 8]} /><meshStandardMaterial color="#7A4B2A" roughness={0.9} /></mesh>
          {[[0.55, 0.62, 0.55], [0.45, 0.5, 0.95], [0.32, 0.4, 1.3]].map(([raio, altura, yy], i) => (
            <mesh key={i} position={[0, yy!, 0]} castShadow><coneGeometry args={[raio!, altura!, 10]} /><meshStandardMaterial color={i % 2 ? "#2F8F55" : "#26784A"} roughness={0.8} flatShading /></mesh>
          ))}
          <mesh position={[0, 1.58, 0]} rotation={[0, 0, Math.PI / 4]}><octahedronGeometry args={[0.11, 0]} /><meshBasicMaterial color="#FFD447" toneMapped={false} /></mesh>
          {[[0.32, 0.55, 0.1, "#FF4D4D"], [-0.25, 0.7, 0.2, "#FFD447"], [0.05, 0.95, -0.3, "#5AA9FF"], [0.22, 1.08, 0.15, "#FF4D4D"], [-0.15, 1.25, -0.1, "#FFFFFF"], [-0.38, 0.5, -0.2, "#4DD86C"]].map(([x, yy, z, c], i) => (
            <mesh key={`b${i}`} position={[x as number, yy as number, z as number]}><sphereGeometry args={[0.05, 10, 8]} /><meshStandardMaterial color={c as string} emissive={c as string} emissiveIntensity={0.35} roughness={0.3} /></mesh>
          ))}
        </group>
      ) : null}
    </group>
  );
}

function LuzesDaNoite({ r, piso, alt }: { r: Recursos; piso: PisoC; alt: number }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const j = r.mat.janela as THREE.MeshStandardMaterial;
    const linhas = [r.mat.linhaSuave, r.mat.linhaForte] as THREE.LineBasicMaterial[];
    const antes = linhas.map((l) => l.opacity);
    j.emissive.set("#FFB860");
    j.emissiveIntensity = 0.6;
    linhas.forEach((l) => { l.opacity *= 0.2; }); // de noite a grelha branca gritava: fica um sussurro
    invalidate();
    return () => { j.emissive.set("#000000"); j.emissiveIntensity = 0; linhas.forEach((l, i) => { l.opacity = antes[i]!; }); invalidate(); };
  }, [r, invalidate]);
  const salas = useMemo(() => [...piso.salas].sort((a, b) => b.larg * b.prof - a.larg * a.prof).slice(0, MAX_LUZES_SALA), [piso.salas]);
  const candeeiros = useMemo(() => piso.objetos.filter((o) => {
    const m = modeloPorId(o.modelo);
    return !!m && (m.pecas.some((pc) => pc.mat === "luz") || funcaoDoModelo(m) === "iluminacao");
  }).slice(0, MAX_LUZES_CANDEEIRO), [piso.objetos]);
  const teto = Math.max(1.2, Math.min(alt, 2.6) - 0.3);
  return (
    <>
      {salas.map((s) => (
        <pointLight
          key={s.id} position={[s.x + s.larg / 2, teto, s.z + s.prof / 2]} color="#FFD29A"
          intensity={4 + s.larg * s.prof * 0.35} distance={Math.max(s.larg, s.prof) * 1.3 + 2} decay={2}
        />
      ))}
      {candeeiros.map((o) => {
        const m = modeloPorId(o.modelo)!;
        return <pointLight key={o.id} position={[o.x, Math.max(0.6, (m.elev ?? 0) + m.alt * 0.85), o.z]} color="#FFC57A" intensity={3} distance={4} decay={2} />;
      })}
    </>
  );
}

/** As quatro pegas da sala escolhida: um disco azul com uma seta dupla (para fora e para dentro), sempre à vista por cima de tudo. */
function PegasSala({ sala }: { sala: SalaC }) {
  const rec = useMemo(() => {
    const disco = new THREE.CircleGeometry(0.27, 28).rotateX(-Math.PI / 2);
    const aro = new THREE.RingGeometry(0.27, 0.31, 28).rotateX(-Math.PI / 2);
    const ponta = new THREE.ConeGeometry(0.11, 0.15, 3).rotateZ(-Math.PI / 2).rotateX(-Math.PI / 2);
    const haste = new THREE.PlaneGeometry(0.24, 0.06).rotateX(-Math.PI / 2);
    // os dois transparentes (com opacidade 1): desenham-se na mesma passagem, pela ordem (o disco e depois a seta por cima)
    const azul = new THREE.MeshBasicMaterial({ color: "#4462FF", depthTest: false, transparent: true });
    const branco = new THREE.MeshBasicMaterial({ color: "#FFFFFF", depthTest: false, transparent: true });
    return { disco, aro, ponta, haste, azul, branco };
  }, []);
  useEffect(() => () => { for (const v of Object.values(rec)) (v as { dispose(): void }).dispose(); }, [rec]);
  return (
    <>
      {pegasDaSala(sala).map((h, i) => (
        <group key={i} position={[h.x, Y_PEGA, h.z]} rotation={[0, h.ang, 0]}>
          <mesh geometry={rec.disco} material={rec.azul} renderOrder={20} />
          <mesh geometry={rec.aro} material={rec.branco} renderOrder={21} />
          <mesh geometry={rec.haste} material={rec.branco} renderOrder={21} position={[0, 0.002, 0]} />
          <mesh geometry={rec.ponta} material={rec.branco} renderOrder={21} position={[0.15, 0.002, 0]} />
          <mesh geometry={rec.ponta} material={rec.branco} renderOrder={21} position={[-0.15, 0.002, 0]} rotation={[0, Math.PI, 0]} />
        </group>
      ))}
    </>
  );
}
/** Quanto o fantasma fica acima do dedo (píxeis de ecrã), depois de o dedo começar a arrastar. */
const LEVANTA_PX = 60;
/** A distância entre pisos com que se desenham as escadas (a mesma de PisoConstruido). */
const ALTURA_LIGACAO = 3;
type Ponto = { x: number; z: number };
type Previa = { tipo: "sala" | "parede"; a: Ponto; b: Ponto } | null;

function alvosDosAtivos(ativos: readonly AtivoNoPiso[]): CaixaAlvo[] {
  return ativos.map((a) => {
    const f = pegadaDoAtivo(a.c.forma, a.c.larg, a.c.prof, a.rot ?? 0, a.c.modelo);
    return { ref: { tipo: "ativo" as const, id: a.id }, x: a.x, z: a.z, larg: Math.max(0.9, f.larg + 0.3), prof: Math.max(0.9, f.prof + 0.3), alt: Math.max(1, a.c.alt + 0.2) };
  });
}

interface ControlosOrbita {
  target: THREE.Vector3;
  maxDistance: number;
  mouseButtons: Record<string, number>;
  touches: Record<string, number>;
  update: () => void;
}

/** A grelha de 1 m da área de construção (linhas mais fortes de 5 em 5 m). */
function Grelha({ area, material, forte }: { area: Limites; material: THREE.Material; forte: THREE.Material }) {
  const { finas, fortes } = useMemo(() => {
    const f: number[] = [], g: number[] = [];
    const x0 = Math.floor(area.minX), x1 = Math.ceil(area.maxX), z0 = Math.floor(area.minZ), z1 = Math.ceil(area.maxZ);
    for (let x = x0; x <= x1; x++) (x % 5 === 0 ? g : f).push(x, 0, z0, x, 0, z1);
    for (let z = z0; z <= z1; z++) (z % 5 === 0 ? g : f).push(x0, 0, z, x1, 0, z);
    return { finas: new Float32Array(f), fortes: new Float32Array(g) };
  }, [area.minX, area.maxX, area.minZ, area.maxZ]);
  const refFinas = useRef<THREE.BufferGeometry>(null), refFortes = useRef<THREE.BufferGeometry>(null);
  useEffect(() => { refFinas.current?.computeBoundingSphere(); refFortes.current?.computeBoundingSphere(); }, [finas, fortes]);
  return (
    // aspeto de jogo: a grelha fica à face do chão, por cima do relvado do Ambiente (que está em y = -0,03)
    <group position={[0, -0.012, 0]}>
      <lineSegments key={`f${finas.length}`} material={material}>
        <bufferGeometry ref={refFinas}><bufferAttribute attach="attributes-position" args={[finas, 3]} /></bufferGeometry>
      </lineSegments>
      <lineSegments key={`g${fortes.length}`} material={forte}>
        <bufferGeometry ref={refFortes}><bufferAttribute attach="attributes-position" args={[fortes, 3]} /></bufferGeometry>
      </lineSegments>
    </group>
  );
}

const EIXO_Y = new THREE.Vector3(0, 1, 0);
const SEM_ANDARES: readonly AndarAbaixo[] = [];

/** O que se vai apagar, a vermelho: um volume translúcido por cima e uma moldura no chão. */
function RealceApagar({ r, item, piso, ativos, alt }: { r: Recursos; item: ItemRef; piso: PisoC; ativos: readonly AtivoNoPiso[]; alt: number }) {
  const caixa = useMemo((): { x: number; z: number; y: number; l: number; a: number; p: number; rot: number; chao?: boolean } | null => {
    if (item.tipo === "objeto") {
      const o = piso.objetos.find((i) => i.id === item.id);
      if (!o) return null;
      const f = pegadaDoObjeto(o);
      return { x: o.x, z: o.z, y: 0, l: f.larg + 0.08, a: f.alt + 0.05, p: f.prof + 0.08, rot: 0 };
    }
    if (item.tipo === "ativo") {
      const a = ativos.find((i) => i.id === item.id);
      if (!a) return null;
      const f = pegadaDoAtivo(a.c.forma, a.c.larg, a.c.prof, a.rot ?? 0, a.c.modelo);
      return { x: a.x, z: a.z, y: a.c.y, l: f.larg + 0.1, a: a.c.alt + 0.08, p: f.prof + 0.1, rot: 0 };
    }
    if (item.tipo === "ligacao") {
      const l = (piso.ligacoes ?? []).find((i) => i.id === item.id);
      if (!l) return null;
      const f = pegadaDaLigacao(l);
      return { x: (f.x0 + f.x1) / 2, z: (f.z0 + f.z1) / 2, y: 0, l: f.x1 - f.x0 + 0.1, a: alt, p: f.z1 - f.z0 + 0.1, rot: 0 };
    }
    if (item.tipo === "parede") {
      const w = piso.paredes.find((i) => i.id === item.id);
      if (!w) return null;
      return { x: (w.x1 + w.x2) / 2, z: (w.z1 + w.z2) / 2, y: 0, l: Math.hypot(w.x2 - w.x1, w.z2 - w.z1) + 0.1, a: alt + 0.05, p: ESP_PAREDE * 2.5, rot: Math.atan2(w.z2 - w.z1, w.x2 - w.x1) };
    }
    if (item.tipo === "abertura") {
      const a = piso.aberturas.find((i) => i.id === item.id);
      if (!a) return null;
      return { x: a.x, z: a.z, y: 0, l: LARGURA_ABERTURA[a.tipo] + 0.1, a: alt + 0.05, p: ESP_PAREDE * 3, rot: anguloDaAbertura(piso, a) };
    }
    const s = piso.salas.find((i) => i.id === item.id);
    return s ? { x: s.x + s.larg / 2, z: s.z + s.prof / 2, y: 0, l: s.larg, a: 0.06, p: s.prof, rot: 0, chao: true } : null;
  }, [item, piso, ativos, alt]);
  if (!caixa) return null;
  return (
    <group>
      <mesh geometry={r.geo.caixa} material={r.mat.fantasmaMau} position={[caixa.x, caixa.y + (caixa.chao ? 0.01 : 0), caixa.z]} rotation={[0, -caixa.rot, 0]} scale={[caixa.l, caixa.a, caixa.p]} renderOrder={7} />
      <Moldura x={caixa.x} y={caixa.y + 0.05} z={caixa.z} larg={caixa.l + 0.2} prof={caixa.p + 0.2} rotY={-caixa.rot} material={r.mat.realceMau} />
    </group>
  );
}

/** A face de parede debaixo do rato (ferramenta Pintar): uma película verde encostada a ela, do lado que se vai pintar. */
/** A face que se vai pintar: uma moldura fina (a parede por baixo já mostra a tinta nova, como pré-visualização). */
function RealceFace({ r, face, piso, alt }: { r: Recursos; face: FaceParede; piso: PisoC; alt: number | ((seg: { x1: number; z1: number; x2: number; z2: number; salaId?: string | null }) => number) }) {
  const onde = useMemo(() => {
    let seg: { x1: number; z1: number; x2: number; z2: number } | undefined, lado = 1;
    if (face.tipo === "sala") {
      const s = piso.salas.find((i) => i.id === face.salaId);
      seg = s ? ladosDaSala(s)[face.lado] : undefined;
      lado = face.dentro ? 1 : -1;
    } else {
      seg = piso.paredes.find((w) => w.id === face.paredeId);
      lado = face.face === 0 ? 1 : -1;
    }
    if (!seg) return null;
    const dx = seg.x2 - seg.x1, dz = seg.z2 - seg.z1, comp = Math.hypot(dx, dz);
    if (comp < 0.05) return null;
    const d = lado * (ESP_DESENHO / 2 + 0.015);
    const a = typeof alt === "number" ? alt : alt({ ...seg, salaId: face.tipo === "sala" ? face.salaId : null });
    return { x: (seg.x1 + seg.x2) / 2 + (-dz / comp) * d, z: (seg.z1 + seg.z2) / 2 + (dx / comp) * d, comp, ang: Math.atan2(dz, dx), a };
  }, [face, piso, alt]);
  if (!onde) return null;
  const B = 0.06; // a grossura da moldura
  return (
    <group position={[onde.x, 0, onde.z]} rotation={[0, -onde.ang, 0]} renderOrder={7}>
      <mesh geometry={r.geo.caixa} material={r.mat.fantasma} position={[0, 0.01, 0]} scale={[onde.comp, B, 0.03]} />
      <mesh geometry={r.geo.caixa} material={r.mat.fantasma} position={[0, onde.a - B, 0]} scale={[onde.comp, B, 0.03]} />
      <mesh geometry={r.geo.caixa} material={r.mat.fantasma} position={[-onde.comp / 2 + B / 2, 0.01, 0]} scale={[B, onde.a, 0.03]} />
      <mesh geometry={r.geo.caixa} material={r.mat.fantasma} position={[onde.comp / 2 - B / 2, 0.01, 0]} scale={[B, onde.a, 0.03]} />
    </group>
  );
}

/**
 * A altura a que as paredes se veem: inteiras com o telhado e no recorte (aí as da frente baixam, parede a parede); a pintar, nunca
 * rasteiras (não se via o que se pinta).
 */
const alturaVista = (p: Pick<CenaConstruirProps, "paredes" | "verTelhado" | "ferramenta">) =>
  p.verTelhado || p.paredes === "recorte" ? ALTURAS_PAREDE.cima
    : p.ferramenta === "pintar" && p.paredes === "baixo" ? ALTURAS_PAREDE.meio : ALTURAS_PAREDE[p.paredes] ?? ALTURAS_PAREDE.meio;

/** A altura de cada parede para apontar uma face (pintar): no recorte, as da frente estão em baixo. */
const alturaParaApontar = (p: CenaConstruirProps, vista: Vista | null) =>
  p.paredes === "recorte" && !p.verTelhado
    ? alturasDoPiso(p.piso, vista, ALTURAS_PAREDE.cima, ALTURAS_PAREDE.baixo)
    : Math.max(alturaVista(p), 0.6);

/** Segue para onde a câmara olha (arredondado a 16 direções), para as paredes recortadas. */
function SeguirVista({ aoMudar }: { aoMudar: (v: Vista | null) => void }) {
  const ultima = useRef<string>("");
  const dir = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    camera.getWorldDirection(dir);
    const v = vistaArredondada(dir.x, dir.z);
    const chave = v ? `${v.dx},${v.dz}` : "";
    if (chave === ultima.current) return;
    ultima.current = chave;
    aoMudar(v);
  });
  return null;
}

/**
 * Com uma gaveta por cima da parte de baixo da cena (o catálogo no telemóvel), a imagem sobe metade do que fica tapado: o
 * edifício aparece na parte que se vê. A cena não muda de tamanho (nada salta) e os toques continuam certos, porque o
 * desvio entra na projeção da câmara (setViewOffset), que é a mesma que aponta os toques.
 */
function DesvioDaVista({ tapado }: { tapado: number }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const largura = useThree((s) => s.size.width);
  const altura = useThree((s) => s.size.height);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const desvio = Math.round(Math.min(Math.max(tapado, 0), altura * 0.8) / 2);
    if (desvio > 0 && largura > 0 && altura > 0) camera.setViewOffset(largura, altura, 0, desvio, largura, altura);
    else camera.clearViewOffset();
    invalidate();
  }, [tapado, largura, altura, camera, invalidate]);
  useEffect(() => () => camera.clearViewOffset(), [camera]);
  return null;
}

/** A câmara: enquadra a área construída, de cima em perspetiva ou mesmo de cima (planta); «girar» dá um oitavo de volta. */
function Camara({ enquadramento: area, vista, enquadrar, girar = 0 }: Pick<CenaConstruirProps, "enquadramento" | "vista" | "enquadrar" | "girar">) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const controls = useThree((s) => s.controls) as unknown as ControlosOrbita | null;
  const invalidate = useThree((s) => s.invalidate);
  const tamanho = useThree((s) => s.size);
  const tamanhoRef = useRef(tamanho);
  tamanhoRef.current = tamanho;
  const areaRef = useRef(area);
  areaRef.current = area;
  useLayoutEffect(() => {
    if (!controls) return;
    const a = areaRef.current;
    const larg = Math.max(6, a.maxX - a.minX), prof = Math.max(6, a.maxZ - a.minZ);
    const aspeto = tamanhoRef.current.height > 0 ? tamanhoRef.current.width / tamanhoRef.current.height : 1;
    const alvo = new THREE.Vector3((a.minX + a.maxX) / 2, 0, (a.minZ + a.maxZ) / 2);
    const longe = distanciaParaPiso(larg, prof, camera.fov, aspeto) * (vista === "cima" ? 1.25 : 1.05);
    const dir = vista === "cima" ? new THREE.Vector3(0, 1, 0.001) : new THREE.Vector3(0, OLHAR_PISO.cima, OLHAR_PISO.frente);
    camera.position.copy(alvo.clone().add(dir.normalize().multiplyScalar(longe)));
    camera.far = Math.max(600, longe * 6);
    camera.updateProjectionMatrix();
    controls.target.copy(alvo);
    controls.maxDistance = Math.max(80, longe * 3);
    controls.update();
    invalidate();
  }, [enquadrar, vista, controls, camera, invalidate]);
  const girou = useRef(girar);
  useLayoutEffect(() => {
    if (!controls || girar === girou.current) return;
    const voltas = girar - girou.current;
    girou.current = girar;
    camera.position.sub(controls.target).applyAxisAngle(EIXO_Y, (-Math.PI / 4) * voltas).add(controls.target);
    controls.update();
    invalidate();
  }, [girar, controls, camera, invalidate]);
  return null;
}

/** Uma geometria feita à medida, que se liberta quando muda ou quando a peça sai. */
function useGeometria(fazer: () => THREE.BufferGeometry | null, deps: readonly unknown[]): THREE.BufferGeometry | null {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const geo = useMemo(fazer, deps);
  useEffect(() => () => geo?.dispose(), [geo]);
  return geo;
}

/** O fantasma de uma escada ou de um elevador: a forma verdadeira, numa cor só (verde ou vermelha). */
function FantasmaLigacao({ r, qual, x, z, rot, cabe, alt }: { r: Recursos; qual: TipoLigacao; x: number; z: number; rot: Rot; cabe: boolean; alt: number }) {
  const geo = useGeometria(() => malhaDasLigacoes([{ id: "fantasma", tipo: qual, x: 0, z: 0, rot: 0 }], ALTURA_LIGACAO, alt, null), [qual, alt]);
  const f = pegadaDaLigacao({ tipo: qual, x, z, rot });
  return (
    <group>
      {geo ? <mesh geometry={geo} material={cabe ? r.mat.fantasma : r.mat.fantasmaMau} position={[x, 0, z]} rotation={[0, (-rot * Math.PI) / 180, 0]} renderOrder={6} /> : null}
      <Moldura x={x} y={0.04} z={z} larg={f.x1 - f.x0 + 0.3} prof={f.z1 - f.z0 + 0.3} material={cabe ? r.mat.realceBom : r.mat.realceMau} />
    </group>
  );
}

/**
 * O que está na mão, desenhado onde vai pousar. O ponto (do rato ou do dedo) vive aqui, para a cena inteira não se redesenhar a
 * cada movimento: quem lê os gestos muda-o por `registo`.
 */
function NaMao3D({ r, registo, piso, mao, rot, ocupantes, alt }: {
  r: Recursos; registo: MutableRefObject<(p: Ponto | null) => void>; piso: PisoC; mao: NaMao; rot: Rot; ocupantes: readonly Ocupante[]; alt: number;
}) {
  const [ponto, setPonto] = useState<Ponto | null>(null);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    registo.current = setPonto;
    return () => { registo.current = () => {}; };
  }, [registo]);
  const onde = useMemo(() => (ponto ? ondePousa(piso, mao, ponto.x, ponto.z, rot, ocupantes) : null), [ponto, piso, mao, rot, ocupantes]);
  useEffect(() => { invalidate(); });
  if (!onde) return null;
  if (mao.tipo === "ligacao") return <FantasmaLigacao r={r} qual={mao.qual} x={onde.x} z={onde.z} rot={onde.rot} cabe={onde.cabe} alt={alt} />;
  return <ObjetoGenerico r={r} modelo={mao.modelo} x={onde.x} y={0} z={onde.z} rot={onde.rot} fantasma={onde.cabe ? "bom" : "mau"} />;
}

/** Um equipamento pedido que ainda espera pela BMG: o modelo translúcido, com o marcador de espera e a etiqueta. */
function EquipamentoPedido({ r, mat, e }: { r: Recursos; mat: THREE.Material; e: EquipamentoAEspera }) {
  const m = (e.modelo ? modeloPorId(e.modelo) : undefined) ?? modeloDoAtivo(e.forma);
  const g = m ? r.modelo(m.id) : null;
  const alt = m?.alt ?? 0.9;
  const larg = m?.larg ?? 0.6, prof = m?.prof ?? 0.6;
  const deitado = e.rot === 90 || e.rot === 270;
  return (
    <group>
      {g ? (
        <group position={[e.x, 0, e.z]} rotation={[0, (-e.rot * Math.PI) / 180, 0]}>
          {[g.mate, g.metal, g.vidro, g.luz].map((geo, i) => (geo ? <mesh key={i} geometry={geo} material={mat} renderOrder={5} /> : null))}
        </group>
      ) : <Caixa r={r} mat={mat} arestas={false} x={e.x} y={0} z={e.z} l={larg} a={alt} p={prof} rotY={(-e.rot * Math.PI) / 180} />}
      <Moldura x={e.x} y={0.04} z={e.z} larg={(deitado ? prof : larg) + 0.3} prof={(deitado ? larg : prof) + 0.3} material={r.mat.estadoAmarelo} />
      <Marcador x={e.x} y={alt + 0.75} z={e.z} tipo="espera" />
      <Etiqueta x={e.x} y={alt + 0.35} z={e.z}><span className="font-semibold">{e.nome}</span> · à espera da BMG</Etiqueta>
    </group>
  );
}

const COR_DEGRAU = new THREE.Color("#D7AE7A"), COR_FUNDO = new THREE.Color("#3B3128"), COR_POCO = new THREE.Color("#2A2D33");

/**
 * Onde chegam as escadas e os elevadores do piso de baixo: no buraco do chão vê-se a escada a descer (os degraus, cada vez mais
 * escuros para baixo) e o cimo dos corrimãos a sair; um elevador aparece com a cabine também neste piso.
 */
function ChegadasDeBaixo({ r, ligacoes, proprias, alt }: { r: Recursos; ligacoes: readonly LigacaoC[]; proprias: readonly LigacaoC[]; alt: number }) {
  const escadas = useMemo(() => ligacoes.filter((l) => l.tipo === "escada"), [ligacoes]);
  // um elevador deste piso no mesmo poço já desenha a cabine: o de baixo não se repete
  const elevadores = useMemo(() => ligacoes.filter((l) => l.tipo === "elevador" && !proprias.some((p) => {
    const a = pegadaDaLigacao(l), b = pegadaDaLigacao(p);
    return a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;
  })), [ligacoes, proprias]);
  const degraus = useGeometria(() => {
    const m = new Malha();
    for (const l of escadas) {
      const med = MEDIDAS_LIGACAO.escada;
      const teta = (-l.rot * Math.PI) / 180, c = Math.cos(teta), s = Math.sin(teta);
      const mundo = (lx: number, lz: number): [number, number] => [l.x + lx * c + lz * s, l.z - lx * s + lz * c];
      const [bx, bz] = mundo(0, 0);
      m.caixa(bx, -0.03, bz, med.larg, 0.006, med.prof, -teta, COR_POCO);
      const n = 10, anda = med.prof / n;
      for (let i = 0; i < n; i++) {
        const [x, z] = mundo(0, -med.prof / 2 + (i + 0.5) * anda);
        const k = (i + 1) / n; // 1 = o degrau de cima, à face deste piso
        m.caixa(x, -0.03, z, med.larg - 0.2, 0.012, anda - 0.05, -teta, COR_FUNDO.clone().lerp(COR_DEGRAU, k * k));
      }
    }
    return m.geometria();
  }, [escadas]);
  const corrimaos = useGeometria(() => (escadas.length ? malhaDasLigacoes(escadas, ALTURA_LIGACAO, alt, null) : null), [escadas, alt]);
  const cabines = useGeometria(() => (elevadores.length ? malhaDasLigacoes(elevadores, ALTURA_LIGACAO, alt, null) : null), [elevadores, alt]);
  return (
    <group>
      {corrimaos ? <mesh geometry={corrimaos} material={r.mat.paredes} position={[0, -ALTURA_LIGACAO, 0]} castShadow /> : null}
      {degraus ? <mesh geometry={degraus} material={r.mat.paredes} receiveShadow /> : null}
      {cabines ? <mesh geometry={cabines} material={r.mat.paredes} castShadow receiveShadow /> : null}
    </group>
  );
}

function Conteudo(props: CenaConstruirProps & { vivos: { current: CenaConstruirProps } }) {
  const { piso, pisoAbaixo, deBaixo = null, ativos, aEspera, ferramenta, mao, rot, sel, area, arrasto = null } = props;
  const r = useRecursos();
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const controls = useThree((s) => s.controls) as unknown as ControlosOrbita | null;
  /** O elemento onde o fiber e os controlos da câmara ouvem os toques (a moldura do canvas e das etiquetas). */
  const ligado = useThree((s) => s.events.connected) as unknown;
  const [previa, setPrevia] = useState<Previa>(null);
  const [paira, setPaira] = useState<Ponto | null>(null);
  // os gestos leem sempre o pedido mais recente de quem usa a cena (a árvore do 3D pode redesenhar um instante depois da página)
  const atuais = props.vivos;
  /** Muda o ponto do fantasma do que está na mão (NaMao3D regista-se aqui). */
  const fantasmaEm = useRef<(p: Ponto | null) => void>(() => {});
  const alt = alturaVista(props);
  // paredes recortadas: a direção da câmara decide quais baixam (a dos gestos lê-a pela ref)
  const [vistaCam, setVistaCam] = useState<Vista | null>(null);
  const vistaRef = useRef<Vista | null>(null);
  const mudarVista = useCallback((v: Vista | null) => { vistaRef.current = v; setVistaCam(v); }, []);
  const recorte = props.paredes === "recorte" && !props.verTelhado ? vistaCam : null;
  /** A altura a que se mostram as pré-visualizações e as etiquetas (com as paredes em baixo não ficam rasteiras). */
  const altVer = Math.max(alt, 0.6);
  // o ambiente de cada sala deste piso (as estrelas nas etiquetas e os balões das pessoas)
  const ambientes = useMemo(() => ambientesDoPiso(props.piso), [props.piso]);
  // os equipamentos à espera da BMG: translúcidos, com as cores do modelo
  const matEspera = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false, roughness: 0.8 }), []);
  useEffect(() => () => matEspera.dispose(), [matEspera]);

  useEffect(() => { setPrevia(null); setPaira(null); }, [ferramenta, piso.nivel]);
  // o modo foto: desenha já e lê a imagem no mesmo instante (sem preserveDrawingBuffer, o quadro ainda lá está)
  const cenaThree = useThree((s) => s.scene);
  const { captura } = props;
  useEffect(() => {
    if (!captura) return;
    const tirar = () => {
      // a foto sai com o dobro dos píxeis do ecrã (até 4096 de largura), para ficar nítida quando se partilha; depois volta tudo
      const antes = gl.getPixelRatio(), largura = Math.max(1, gl.domElement.clientWidth);
      const alvo = Math.min(Math.max(antes, 2), 4096 / largura);
      try {
        if (alvo > antes) gl.setPixelRatio(alvo);
        gl.render(cenaThree, camera);
        return gl.domElement.toDataURL("image/png");
      } catch {
        return null;
      } finally {
        if (gl.getPixelRatio() !== antes) { gl.setPixelRatio(antes); gl.render(cenaThree, camera); }
      }
    };
    captura.current = tirar;
    // só limpa se ainda for a sua (uma cena nova pode já ter posto a dela: recuperar o 3D, recarregar o código)
    return () => { if (captura.current === tirar) captura.current = null; };
  }, [captura, gl, cenaThree, camera]);
  useEffect(() => { invalidate(); });

  useEffect(() => {
    const el = gl.domElement;
    // As etiquetas (Html do drei) são irmãs do canvas e ficam por cima dele: um toque numa etiqueta não chega ao canvas. Por isso
    // os gestos ouvem-se na moldura que os contém aos dois (a mesma onde os controlos da câmara ouvem).
    const moldura: HTMLElement = ligado instanceof HTMLElement ? ligado : el.parentElement ?? el;
    const lancador = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const ler = (clientX: number, clientY: number): Raio => {
      const q = el.getBoundingClientRect();
      ndc.set(((clientX - q.left) / q.width) * 2 - 1, -((clientY - q.top) / q.height) * 2 + 1);
      lancador.setFromCamera(ndc, camera);
      const o = lancador.ray.origin, d = lancador.ray.direction;
      return { ox: o.x, oy: o.y, oz: o.z, dx: d.x, dy: d.y, dz: d.z };
    };
    type Gesto =
      | { tipo: "desenho"; id: number; qual: "sala" | "parede"; a: Ponto; b: Ponto; px: number; py: number; mexeu: boolean }
      | { tipo: "arrasto"; id: number; item: ItemRef; ancora: Ponto; inicio: Ponto; ultimo: Ponto; px: number; py: number; mexeu: boolean }
      | { tipo: "pousar"; id: number; ponto: Ponto | null; px: number; py: number; longe: number }
      | { tipo: "toque"; id: number; ponto: Ponto; item: ItemRef | null; px: number; py: number }
      | { tipo: "pintar"; id: number; face: FaceParede | null; ponto: Ponto | null; px: number; py: number }
      | { tipo: "puxar"; id: number; salaId: string; lado: 0 | 1 | 2 | 3; valor: number; px: number; py: number; mexeu: boolean };
    let gesto: Gesto | null = null;
    /** O botão direito carregado sem arrastar roda o que está na mão (arrastado, desliza a câmara). */
    let direito: { id: number; px: number; py: number } | null = null;
    let ultimaRoda = 0;
    const dedos = new Set<number>();
    // Quem manda no arrasto de um dedo (ou do botão esquerdo): a câmara, ou o gesto (desenhar, arrastar um item, pousar). Decide-se
    // aqui, em cada toque e antes de os controlos da câmara o verem (este ouvinte corre primeiro); dois dedos, a roda e o botão
    // direito são sempre da câmara. Os controlos continuam a seguir todos os dedos, por isso o segundo dedo afasta e desliza logo.
    const mandar = (quem: "camara" | "gesto") => {
      if (!controls) return;
      controls.mouseButtons = quem === "gesto" ? { LEFT: -1, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE } : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
      controls.touches = quem === "gesto" ? { ONE: -1, TWO: THREE.TOUCH.DOLLY_PAN } : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    };
    const soltarCamara = () => mandar("camara");
    /** A pega da sala escolhida debaixo do dedo (a menos de 32 px no ecrã), ou null. */
    const pegaEm = (clientX: number, clientY: number): { salaId: string; lado: 0 | 1 | 2 | 3 } | null => {
      const p = atuais.current;
      if (p.ferramenta !== "mao" || !p.aoPuxar || p.sel?.tipo !== "sala") return null;
      const s = p.piso.salas.find((i) => i.id === p.sel!.id);
      if (!s) return null;
      const q = moldura.getBoundingClientRect();
      let melhor: { salaId: string; lado: 0 | 1 | 2 | 3 } | null = null, d = 32;
      pegasDaSala(s).forEach((h, lado) => {
        PROJ.set(h.x, Y_PEGA, h.z).project(camera);
        const sx = q.left + ((PROJ.x + 1) / 2) * q.width, sy = q.top + ((1 - PROJ.y) / 2) * q.height;
        const dd = Math.hypot(sx - clientX, sy - clientY);
        if (dd < d) { d = dd; melhor = { salaId: s.id, lado: lado as 0 | 1 | 2 | 3 }; }
      });
      return melhor;
    };
    const cancelar = () => {
      if (gesto?.tipo === "puxar" && gesto.mexeu) atuais.current.aoPuxar?.("cancelar", gesto.salaId, gesto.lado, gesto.valor);
      if (gesto?.tipo === "arrasto" && gesto.mexeu) atuais.current.aoArrastar("cancelar", gesto.item, gesto.ancora.x, gesto.ancora.z);
      if (gesto?.tipo === "pousar") fantasmaEm.current(null);
      gesto = null;
      setPrevia(null);
    };
    const baixo = (ev: PointerEvent) => {
      dedos.add(ev.pointerId);
      if (dedos.size > 1) { if (gesto) cancelar(); direito = null; return; } // o segundo dedo é da câmara (afastar, aproximar, deslizar)
      const p = atuais.current;
      const desenha = p.ferramenta === "sala" || p.ferramenta === "parede";
      const dedo = ev.pointerType !== "mouse";
      // com o dedo e alguma coisa na mão, um dedo pousa (a câmara fica para os dois dedos); com o rato, arrastar roda a câmara
      const pousaComODedo = !!p.mao && dedo;
      mandar(desenha || pousaComODedo ? "gesto" : "camara");
      if (ev.pointerType === "mouse" && ev.button !== 0) {
        direito = ev.button === 2 ? { id: ev.pointerId, px: ev.clientX, py: ev.clientY } : null;
        return;
      }
      const raio = ler(ev.clientX, ev.clientY);
      const chao = pontoNoChao(raio);
      const base = { id: ev.pointerId, px: ev.clientX, py: ev.clientY };
      if (pousaComODedo) {
        gesto = { tipo: "pousar", ponto: chao, longe: 0, ...base };
        fantasmaEm.current(chao);
        return;
      }
      if (p.ferramenta === "pintar") {
        // pinta-se ao levantar o dedo sem o ter arrastado (arrastar roda a câmara)
        gesto = { tipo: "pintar", face: faceNoRaio(p.piso, raio, alturaParaApontar(p, vistaRef.current)), ponto: chao, ...base };
        return;
      }
      if (!chao) return;
      if (p.ferramenta === "sala" || p.ferramenta === "parede") {
        gesto = { tipo: "desenho", qual: p.ferramenta, a: chao, b: chao, mexeu: false, ...base };
        return;
      }
      const pega = pegaEm(ev.clientX, ev.clientY);
      if (pega) {
        gesto = { tipo: "puxar", ...pega, valor: 0, mexeu: false, ...base };
        mandar("gesto"); // a pega é do gesto: a câmara não roda
        return;
      }
      const item = escolherItem(p.piso, [...alvosDosObjetos(p.piso), ...alvosDosAtivos(p.ativos), ...alvosDasLigacoes(p.piso)], raio);
      if (p.ferramenta === "mao" && item && p.podeArrastar(item)) {
        // um objeto, um equipamento ou uma escada arrastam-se logo; a estrutura só depois de escolhida (senão não se rodava a câmara)
        const direto = item.tipo === "objeto" || item.tipo === "ativo" || item.tipo === "ligacao";
        const escolhido = !!p.sel && item.tipo === p.sel.tipo && item.id === p.sel.id;
        const ativo = item.tipo === "ativo" ? p.ativos.find((a) => a.id === item.id) : undefined;
        const ancora = !(direto || escolhido) ? null : ativo ? { x: ativo.x, z: ativo.z } : ancoraDoItem(p.piso, item);
        if (ancora) {
          gesto = { tipo: "arrasto", item, ancora, inicio: chao, ultimo: ancora, mexeu: false, ...base };
          mandar("gesto"); // este gesto é do item: a câmara não roda
          return;
        }
      }
      gesto = { tipo: "toque", ponto: chao, item, ...base };
    };
    const mexe = (ev: PointerEvent) => {
      const p = atuais.current;
      if (!gesto) {
        // o rato a passear (sem botão): a pré-visualização do que se vai pousar
        if (ev.pointerType === "mouse" && ev.buttons === 0 && ev.target instanceof Node && moldura.contains(ev.target)) {
          if (p.mao) fantasmaEm.current(pontoNoChao(ler(ev.clientX, ev.clientY)));
          else if (p.ferramenta === "porta" || p.ferramenta === "janela") setPaira(pontoNoChao(ler(ev.clientX, ev.clientY)));
          else if (p.ferramenta === "pintar" && p.aoPairarFace) p.aoPairarFace(faceNoRaio(p.piso, ler(ev.clientX, ev.clientY), alturaParaApontar(p, vistaRef.current)));
          else if (p.ferramenta === "apagar" && p.aoPairar) p.aoPairar(escolherItem(p.piso, [...alvosDosObjetos(p.piso), ...alvosDosAtivos(p.ativos), ...alvosDasLigacoes(p.piso)], ler(ev.clientX, ev.clientY)));
        }
        return;
      }
      if (ev.pointerId !== gesto.id) return;
      const distancia = Math.hypot(ev.clientX - gesto.px, ev.clientY - gesto.py);
      const longe = distancia > ARRASTO_PX;
      if (gesto.tipo === "toque" || gesto.tipo === "pintar") return;
      if (gesto.tipo === "pousar") {
        // o fantasma sobe para cima do dedo à medida que o dedo se afasta de onde tocou (e não volta a descer)
        gesto.longe = Math.max(gesto.longe, distancia);
        const k = Math.min(1, gesto.longe / 40);
        const chao = pontoNoChao(ler(ev.clientX, ev.clientY - LEVANTA_PX * k * k * (3 - 2 * k)));
        if (chao) { gesto.ponto = chao; fantasmaEm.current(chao); }
        return;
      }
      const chao = pontoNoChao(ler(ev.clientX, ev.clientY));
      if (!chao) return;
      if (gesto.tipo === "puxar") {
        if (!gesto.mexeu && !longe) return;
        gesto.valor = gesto.lado === 1 || gesto.lado === 3 ? chao.x : chao.z;
        if (!gesto.mexeu) { gesto.mexeu = true; p.aoPuxar?.("inicio", gesto.salaId, gesto.lado, gesto.valor); }
        p.aoPuxar?.("meio", gesto.salaId, gesto.lado, gesto.valor);
        return;
      }
      if (gesto.tipo === "desenho") {
        gesto.b = chao;
        gesto.mexeu = gesto.mexeu || longe;
        if (gesto.mexeu) setPrevia({ tipo: gesto.qual, a: gesto.a, b: chao });
        return;
      }
      if (!gesto.mexeu && !longe) return;
      const alvo = { x: gesto.ancora.x + chao.x - gesto.inicio.x, z: gesto.ancora.z + chao.z - gesto.inicio.z };
      if (!gesto.mexeu) { gesto.mexeu = true; p.aoArrastar("inicio", gesto.item, gesto.ancora.x, gesto.ancora.z); }
      gesto.ultimo = alvo;
      p.aoArrastar("meio", gesto.item, alvo.x, alvo.z);
    };
    const cima = (ev: PointerEvent) => {
      dedos.delete(ev.pointerId);
      const p = atuais.current;
      if (direito && ev.pointerId === direito.id) {
        const parado = Math.hypot(ev.clientX - direito.px, ev.clientY - direito.py) <= ARRASTO_PX;
        direito = null;
        if (parado && ev.type !== "pointercancel") p.aoRodar();
      }
      if (!gesto || ev.pointerId !== gesto.id) return;
      const g = gesto;
      gesto = null;
      setPrevia(null);
      if (g.tipo === "pousar") {
        fantasmaEm.current(null);
        if (ev.type !== "pointercancel" && g.ponto) p.aoPousar(g.ponto);
        return;
      }
      if (g.tipo === "pintar") {
        if (ev.type !== "pointercancel" && Math.hypot(ev.clientX - g.px, ev.clientY - g.py) <= ARRASTO_PX) p.aoPintar?.(g.face, g.ponto);
        return;
      }
      if (g.tipo === "puxar") {
        if (g.mexeu) p.aoPuxar?.(ev.type === "pointercancel" ? "cancelar" : "fim", g.salaId, g.lado, g.valor);
        return;
      }
      if (ev.type === "pointercancel") { if (g.tipo === "arrasto" && g.mexeu) p.aoArrastar("cancelar", g.item, g.ancora.x, g.ancora.z); return; }
      if (g.tipo === "desenho") {
        if (!g.mexeu) return;
        if (g.qual === "sala") p.aoCriarSala(g.a.x, g.a.z, g.b.x, g.b.z);
        else p.aoCriarParede(g.a.x, g.a.z, g.b.x, g.b.z);
      } else if (g.tipo === "arrasto") {
        if (g.mexeu) p.aoArrastar("fim", g.item, g.ultimo.x, g.ultimo.z);
        else p.aoTocar(g.inicio, g.item);
      } else if (Math.hypot(ev.clientX - g.px, ev.clientY - g.py) <= ARRASTO_PX) {
        if (p.mao) p.aoPousar(g.ponto);
        else p.aoTocar(g.ponto, g.item);
      }
    };
    const sai = (ev: PointerEvent) => {
      setPaira(null);
      if (ev.pointerType === "mouse" && !gesto) atuais.current.aoPairar?.(null);
      if (ev.pointerType === "mouse" && !gesto) atuais.current.aoPairarFace?.(null);
      if (ev.pointerType === "mouse" && !gesto) fantasmaEm.current(null);
    };
    // a roda do rato com Shift roda o que está na mão ou escolhido (sem Shift, aproxima e afasta a câmara)
    const roda = (ev: WheelEvent) => {
      const p = atuais.current;
      if (!ev.shiftKey || (!p.mao && !p.sel)) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      const agora = performance.now();
      if (agora - ultimaRoda < 160) return;
      ultimaRoda = agora;
      p.aoRodar();
    };
    // capture: decide-se antes de os controlos da câmara verem o toque
    moldura.addEventListener("pointerdown", baixo, { capture: true });
    moldura.addEventListener("pointerleave", sai);
    moldura.addEventListener("wheel", roda, { capture: true, passive: false });
    window.addEventListener("pointermove", mexe);
    window.addEventListener("pointerup", cima);
    window.addEventListener("pointercancel", cima);
    return () => {
      moldura.removeEventListener("pointerdown", baixo, { capture: true });
      moldura.removeEventListener("pointerleave", sai);
      moldura.removeEventListener("wheel", roda, { capture: true });
      window.removeEventListener("pointermove", mexe);
      window.removeEventListener("pointerup", cima);
      window.removeEventListener("pointercancel", cima);
      soltarCamara();
    };
  }, [gl, camera, controls, atuais, ligado]);

  // a porta ou a janela que se vai pôr, debaixo do rato
  const fantasma = useMemo(() => {
    if (!paira || (ferramenta !== "porta" && ferramenta !== "janela")) return null;
    const onde = encaixarAbertura(piso, ferramenta, paira.x, paira.z);
    const perto = onde ? paredeMaisProxima(piso, onde.x, onde.z, 0.3) : null;
    return { onde, angulo: perto ? Math.atan2(perto.seg.z2 - perto.seg.z1, perto.seg.x2 - perto.seg.x1) : 0, x: paira.x, z: paira.z, larg: LARGURA_ABERTURA[ferramenta] };
  }, [paira, ferramenta, piso]);

  const salaPrevia = previa?.tipo === "sala" ? {
    x0: encaixar(Math.min(previa.a.x, previa.b.x)), z0: encaixar(Math.min(previa.a.z, previa.b.z)),
    x1: encaixar(Math.max(previa.a.x, previa.b.x)), z1: encaixar(Math.max(previa.a.z, previa.b.z)),
  } : null;
  const paredePrevia = previa?.tipo === "parede" ? pontasDaParede(previa.a.x, previa.a.z, previa.b.x, previa.b.z) : null;
  const compParede = paredePrevia ? projetar(paredePrevia, paredePrevia.x2, paredePrevia.z2).comp : 0;
  const salaSel = sel?.tipo === "sala" ? piso.salas.find((s) => s.id === sel.id) : undefined;
  const andares = props.andaresAbaixo ?? SEM_ANDARES;
  const acima = props.verTelhado ? props.andaresAcima ?? SEM_ANDARES : SEM_ANDARES;
  // Num andar de cima, a grelha fica só por cima do edifício (sem folga): espalhada pela área toda, riscava o relvado e a fachada
  // lá em baixo.
  const areaGrelha = useMemo<Limites>(() => {
    const deBaixo = andares[andares.length - 1]?.piso;
    if (!deBaixo) return area;
    const l = limitesDaConstrucao({ v: 1, pisos: [deBaixo, piso] });
    return l ? { minX: Math.floor(l.minX), minZ: Math.floor(l.minZ), maxX: Math.ceil(l.maxX), maxZ: Math.ceil(l.maxZ) } : area;
  }, [andares, piso, area]);
  /** O relvado: ao nível do andar mais baixo à vista (o rés-do-chão), ou deste piso. */
  const yChao = andares[0]?.y ?? 0;
  // as escadas e os elevadores do piso de baixo: abrem o chão deste piso (os buracos) e vê-se onde chegam
  const chegadas = useMemo<readonly LigacaoC[]>(() => (deBaixo && deBaixo.nivel < piso.nivel ? deBaixo.ligacoes ?? [] : []), [deBaixo, piso.nivel]);
  const buracos = useMemo(() => chegadas.map(pegadaDaLigacao), [chegadas]);
  // o que se está a arrastar: um objeto desenha-se à parte, como fantasma; o resto leva uma moldura verde ou vermelha
  const objArrastado = arrasto?.item.tipo === "objeto" ? piso.objetos.find((o) => o.id === arrasto.item.id) : undefined;
  const molduraArrasto = useMemo(() => {
    if (!arrasto || arrasto.item.tipo === "objeto") return null;
    if (arrasto.item.tipo === "ligacao") {
      const l = (piso.ligacoes ?? []).find((i) => i.id === arrasto.item.id);
      const f = l ? pegadaDaLigacao(l) : null;
      return f ? { x: (f.x0 + f.x1) / 2, z: (f.z0 + f.z1) / 2, larg: f.x1 - f.x0, prof: f.z1 - f.z0 } : null;
    }
    if (arrasto.item.tipo === "ativo") {
      const a = ativos.find((i) => i.id === arrasto.item.id);
      return a ? { x: a.x, z: a.z, ...pegadaDoAtivo(a.c.forma, a.c.larg, a.c.prof, a.rot ?? 0, a.c.modelo) } : null;
    }
    return null;
  }, [arrasto, piso.ligacoes, ativos]);

  return (
    <>
      {/* aspeto de jogo: o céu, o sol com sombras e o relvado (Ambiente.tsx) em vez do fundo liso e das luzes */}
      <Ambiente area={area} altura={5 - yChao} yChao={yChao + Y_RELVADO} noite={!!props.noite} />
      {props.noite ? <LuzesDaNoite r={r} piso={piso} alt={alt} /> : null}
      {props.tema === "natal" ? <TemaNatal piso={piso} alt={props.verTelhado ? ALTURAS_PAREDE.cima : alt} /> : null}
      {props.aViver && !props.verTelhado ? <GenteAViver r={r} piso={piso} ambientes={ambientes} vivo={props.vivo} /> : null}
      {props.festaSala && !props.verTelhado ? (() => {
        const s = piso.salas.find((x) => x.id === props.festaSala!.salaId);
        return s ? (
          <Html key={props.festaSala.n} position={[s.x + s.larg / 2, altVer + 1.5, s.z + s.prof / 2]} center zIndexRange={[21, 0]} pointerEvents="none" style={{ pointerEvents: "none" }}>
            <div className="construtor-sobe flex items-center gap-1 whitespace-nowrap rounded-full border-2 border-white bg-rose-500 px-3 py-1 text-lg font-black text-white shadow-lg [text-shadow:0_1px_0_#9f1239]" aria-hidden="true">
              <span className="text-2xl leading-none">♥</span>{props.festaSala.estrelas}{props.festaSala.estrelas === 5 ? <span className="text-sm font-bold">perfeita!</span> : null}
            </div>
          </Html>
        ) : null;
      })() : null}
      {[...andares, ...acima].map((a) => (
        <group key={a.piso.nivel}>
          <PisoConstruido r={r} piso={a.piso} y={a.y} alt={ALTURAS_PAREDE.cima} buracos={a.buracos} fachada={props.fachada ?? null} zonasTelhado={a.zonas} estiloTelhado={props.telhado} />
          {a.ativos.map((q) => <FormaEquipamento key={q.id} r={r} c={q.c} x={q.x} b={a.y + q.c.y} z={q.z} sel={false} rot={q.rot ?? 0} />)}
        </group>
      ))}

      {/* a ver o edifício por fora, sem grelha (riscava as fachadas) */}
      {props.verTelhado || props.semGrelha ? null : <Grelha area={areaGrelha} material={r.mat.linhaSuave} forte={r.mat.linhaForte} />}
      {/* o contorno das salas do piso de referência: numa cave (o de cima não se vê); por cima do rés-do-chão o edifício já se vê inteiro */}
      {(andares.length ? [] : pisoAbaixo?.salas ?? []).map((s) => (
        <ContornoChao key={s.id} x0={s.x} z0={s.z} x1={s.x + s.larg} z1={s.z + s.prof} y={-0.008} material={r.mat.linhaPisoAbaixo} />
      ))}

      <PisoConstruido
        r={r} piso={piso} y={0} sel={arrasto ? null : sel} alt={alt} buracos={buracos} escondido={objArrastado?.id ?? null} nasceu={props.nasceu ?? null}
        fachada={props.fachada ?? null} zonasTelhado={props.verTelhado ? props.zonasDoPiso : null} estiloTelhado={props.telhado}
        vistaRecorte={recorte}
      />
      <SeguirVista aoMudar={mudarVista} />
      {salaSel && ferramenta === "mao" && props.aoPuxar && !arrasto ? <PegasSala sala={salaSel} /> : null}
      {props.faceMarcada && ferramenta === "pintar" ? <RealceFace r={r} face={props.faceMarcada} piso={piso} alt={recorte ? alturasDoPiso(piso, recorte, ALTURAS_PAREDE.cima, ALTURAS_PAREDE.baixo) : Math.max(alt, 0.6)} /> : null}
      {chegadas.length ? <ChegadasDeBaixo r={r} ligacoes={chegadas} proprias={piso.ligacoes ?? []} alt={alt} /> : null}
      {/* por fora, com o telhado, os nomes das salas ficavam a flutuar por cima das fachadas: só o da sala escolhida */}
      {piso.salas.filter((s) => !props.verTelhado || salaSel?.id === s.id).map((s) => (
        <Etiqueta key={s.id} x={s.x + s.larg / 2} y={altVer + 0.35} z={s.z + s.prof / 2} destaque={salaSel?.id === s.id}>
          <span className="block whitespace-nowrap font-semibold">{s.nome}</span>
          {(() => { const a = ambientes.get(s.id); return a ? (
            <span className="block whitespace-nowrap text-center text-[11px] leading-none tracking-[0.05em]" aria-label={`Ambiente: ${a.estrelas} de 5 corações`}>
              <span className="text-rose-500">{"♥".repeat(a.estrelas)}</span><span className="text-muted-foreground/40">{"♥".repeat(5 - a.estrelas)}</span>
            </span>
          ) : null; })()}
          {salaSel?.id === s.id ? <span className="block whitespace-nowrap text-muted-foreground">{medidasDaSala(s.larg, s.prof)}</span> : null}
        </Etiqueta>
      ))}

      {ativos.map((a) => {
        const escolhido = !arrasto && sel?.tipo === "ativo" && sel.id === a.id;
        return (
          <group key={a.id}>
            <FormaEquipamento r={r} c={a.c} x={a.x} b={a.c.y} z={a.z} sel={escolhido} rot={a.rot ?? 0} />
            {a.aSair ? <Marcador x={a.x} y={a.c.y + a.c.alt + 0.5} z={a.z} tipo="espera" /> : null}
            {escolhido ? (
              <Etiqueta destaque x={a.x} y={a.c.y + a.c.alt + (a.aSair ? 1.5 : 0.9)} z={a.z}>
                <span className="block max-w-[200px] truncate font-semibold">{a.nome}</span>{a.aSair ? <span className="block text-muted-foreground">À espera da BMG para sair</span> : null}
              </Etiqueta>
            ) : null}
          </group>
        );
      })}
      {(aEspera ?? []).map((e) => <EquipamentoPedido key={e.id} r={r} mat={matEspera} e={e} />)}

      {salaPrevia ? (
        <group>
          <mesh geometry={r.geo.caixa} material={r.mat.fantasma} position={[(salaPrevia.x0 + salaPrevia.x1) / 2, 0, (salaPrevia.z0 + salaPrevia.z1) / 2]} scale={[Math.max(0.05, salaPrevia.x1 - salaPrevia.x0), altVer, Math.max(0.05, salaPrevia.z1 - salaPrevia.z0)]} />
          <ContornoChao x0={salaPrevia.x0} z0={salaPrevia.z0} x1={salaPrevia.x1} z1={salaPrevia.z1} y={altVer + 0.01} material={r.mat.linhaSel} />
          <Etiqueta destaque x={(salaPrevia.x0 + salaPrevia.x1) / 2} y={altVer + 0.5} z={(salaPrevia.z0 + salaPrevia.z1) / 2}>
            {medidasDaSala(salaPrevia.x1 - salaPrevia.x0, salaPrevia.z1 - salaPrevia.z0)}
          </Etiqueta>
        </group>
      ) : null}
      {paredePrevia && compParede > 0.05 ? (
        <group>
          <Caixa
            r={r} mat={r.mat.fantasma} arestas={false}
            x={(paredePrevia.x1 + paredePrevia.x2) / 2} y={0} z={(paredePrevia.z1 + paredePrevia.z2) / 2}
            l={compParede} a={altVer} p={ESP_PAREDE * 1.5} rotY={-Math.atan2(paredePrevia.z2 - paredePrevia.z1, paredePrevia.x2 - paredePrevia.x1)}
          />
          <Etiqueta destaque x={(paredePrevia.x1 + paredePrevia.x2) / 2} y={altVer + 0.5} z={(paredePrevia.z1 + paredePrevia.z2) / 2}>
            {`${(Math.round(compParede * 100) / 100).toLocaleString("pt-PT")} m`}
          </Etiqueta>
        </group>
      ) : null}
      {fantasma ? (
        fantasma.onde
          ? <Caixa r={r} mat={r.mat.fantasma} arestas={false} x={fantasma.onde.x} y={0} z={fantasma.onde.z} l={fantasma.larg} a={altVer + 0.1} p={0.3} rotY={-fantasma.angulo} />
          : <mesh geometry={r.geo.cil} material={r.mat.fantasmaMau} position={[fantasma.x, 0, fantasma.z]} scale={[0.25, 0.05, 0.25]} />
      ) : null}

      {props.aApagar ? <RealceApagar r={r} item={props.aApagar} piso={piso} ativos={ativos} alt={altVer} /> : null}
      {mao ? <NaMao3D r={r} registo={fantasmaEm} piso={piso} mao={mao} rot={rot} ocupantes={props.ocupantes} alt={alt} /> : null}
      {objArrastado && arrasto ? (
        <ObjetoGenerico r={r} modelo={objArrastado.modelo} x={objArrastado.x} y={0} z={objArrastado.z} rot={objArrastado.rot} fantasma={arrasto.cabe ? "bom" : "mau"} />
      ) : null}
      {molduraArrasto && arrasto ? (
        <Moldura x={molduraArrasto.x} y={0.05} z={molduraArrasto.z} larg={molduraArrasto.larg + 0.3} prof={molduraArrasto.prof + 0.3} material={arrasto.cabe ? r.mat.realceBom : r.mat.realceMau} />
      ) : null}

      <OrbitControls makeDefault enableDamping={false} maxPolarAngle={Math.PI / 2 - 0.12} minDistance={3} screenSpacePanning={false} />
      <Camara enquadramento={props.enquadramento} vista={props.vista} enquadrar={props.enquadrar} girar={props.girar} />
      <DesvioDaVista tapado={props.tapadoEmBaixo ?? 0} />
    </>
  );
}

export default function CenaConstruir(props: CenaConstruirProps) {
  const perder = useRef(props.aoPerderContexto);
  perder.current = props.aoPerderContexto;
  const vivos = useRef(props);
  vivos.current = props;
  const cursor = props.mao ? "copy" : props.ferramenta === "mao" ? "grab" : props.ferramenta === "apagar" ? "pointer" : "crosshair";
  return (
    <Canvas
      shadows // aspeto de jogo: sombras suaves do sol (a luz está em Ambiente.tsx)
      dpr={[1, 2]}
      frameloop="demand"
      gl={{ antialias: true, powerPreference: "default" }}
      camera={{ fov: 40, near: 0.1, far: 800, position: [20, 25, 20] }}
      role="img"
      aria-label={props.rotulo}
      style={{ touchAction: "none", cursor }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener("webglcontextlost", (ev) => {
          ev.preventDefault();
          console.warn("[Construir] o contexto WebGL perdeu-se");
          perder.current();
        }, { once: true });
      }}
    >
      <Conteudo {...props} vivos={vivos} />
    </Canvas>
  );
}
