// BMG-Services (fase 1): os pinos das ocorrências abertas na maquete (atualizarPins/posicionarPins do protótipo), com o <Html> do drei:
// um botão por ocorrência, no espaço dela, com a cor da prioridade e o texto da prioridade (nunca só cor). Vários no mesmo espaço
// afastam-se uns dos outros. Seguem o afastamento dos pisos e escondem-se com o corte. Clicar abre a ocorrência.
import { useRef } from "react";
import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import { TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { afastamento, pinoVisivel, pinsOrdenados, type Ancora, type Dimensoes, type PinMaquete, type Prioridade } from "./geometria";

export const ROTULO_PRIORIDADE: Record<Prioridade, string> = { alta: "Alta", media: "Média", baixa: "Baixa" };
const COR: Record<Prioridade, string> = {
  alta: "bg-destructive text-destructive-foreground",
  media: "bg-amber-500 text-black",
  baixa: "bg-sky-600 text-white",
};

interface Props {
  d: Dimensoes;
  ancoras: Record<string, Ancora>;
  pins: readonly PinMaquete[];
  nomeEspaco: (id: string) => string;
  corte: number | null;
  expRef: React.MutableRefObject<number>;
  aoAbrir: (id: string) => void;
}

function Pino({ p, a, d, corte, expRef, nome, aoAbrir }: { p: PinMaquete & { k: number }; a: Ancora; d: Dimensoes; corte: number | null; expRef: React.MutableRefObject<number>; nome: string; aoAbrir: (id: string) => void }) {
  const g = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!g.current) return;
    const exp = expRef.current;
    g.current.position.set(a.pos[0], a.pos[1] + (a.span ? 0 : afastamento(d, a.idx, exp)), a.pos[2]);
    g.current.visible = pinoVisivel(d, a, corte, exp);
  });
  const rotulo = `Ocorrência: ${p.titulo} (${nome}, prioridade ${ROTULO_PRIORIDADE[p.prioridade].toLowerCase()})`;
  return (
    <group ref={g} position={a.pos}>
      <Html center zIndexRange={[30, 0]} style={{ transform: `translateX(${p.k * 26}px)` }}>
        <button
          type="button"
          aria-label={rotulo}
          title={`${p.titulo} · ${nome}`}
          onClick={(e) => { e.stopPropagation(); aoAbrir(p.id); }}
          className={cn(
            "grid h-7 w-7 place-items-center rounded-full border-2 border-white shadow-md transition-transform hover:scale-110",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            COR[p.prioridade],
          )}
        >
          <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only">{ROTULO_PRIORIDADE[p.prioridade]}</span>
        </button>
      </Html>
    </group>
  );
}

export function PinsOcorrencias({ d, ancoras, pins, nomeEspaco, corte, expRef, aoAbrir }: Props) {
  return (
    <>
      {pinsOrdenados(pins, ancoras).map((p) => (
        <Pino key={p.id} p={p} a={ancoras[p.espacoId]!} d={d} corte={corte} expRef={expRef} nome={nomeEspaco(p.espacoId)} aoAbrir={aoAbrir} />
      ))}
    </>
  );
}
