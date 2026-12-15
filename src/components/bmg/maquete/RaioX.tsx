// BMG-Services (fase 1): o raio-X da maquete (iconesEquip/aplicarRaioX do protótipo). Com ele ligado, as fachadas ficam quase
// transparentes (PredioProcedural) e aparecem os equipamentos no espaço onde estão, com a cor do estado e a inicial do tipo
// (o nome e o estado ficam no title e no texto para leitores de ecrã).
import { useRef } from "react";
import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import { cn } from "@/lib/utils";
import { afastamento, espacoVisivel, type Ancora, type Dimensoes, type EquipMaquete } from "./geometria";

/** O tom do estado do equipamento: avariado/parado = mau, revisão/manutenção = atenção, resto = bom. */
export function tomEquipamento(estado: string | null | undefined): "mau" | "atencao" | "bom" {
  const e = estado ?? "";
  if (/avaria|parad|fora/i.test(e)) return "mau";
  if (/aten|manut|revis/i.test(e)) return "atencao";
  return "bom";
}
const COR = { mau: "bg-destructive text-destructive-foreground", atencao: "bg-amber-500 text-black", bom: "bg-primary text-primary-foreground" } as const;

function Icone({ q, a, i, total, d, corte, expRef }: { q: EquipMaquete; a: Ancora; i: number; total: number; d: Dimensoes; corte: number | null; expRef: React.MutableRefObject<number> }) {
  const g = useRef<THREE.Group>(null);
  const x = a.pos[0] + (i - (total - 1) / 2) * 1.3;
  const z = a.span ? a.pos[2] : a.pos[2] - 1.4;
  useFrame(() => {
    if (!g.current) return;
    g.current.position.set(x, a.pos[1] + 0.6 + (a.span ? 0 : afastamento(d, a.idx, expRef.current)), z);
    g.current.visible = espacoVisivel(d, a, corte);
  });
  const tom = tomEquipamento(q.estado);
  return (
    <group ref={g} position={[x, a.pos[1] + 0.6, z]}>
      <Html center zIndexRange={[20, 0]}>
        <span
          title={`${q.nome}${q.estado ? ` · ${q.estado}` : ""}`}
          className={cn("grid h-6 w-6 place-items-center rounded-md border border-white text-[11px] font-bold shadow", COR[tom])}
        >
          <span aria-hidden="true">{(q.tipo || q.nome || "?").charAt(0).toUpperCase()}</span>
          <span className="sr-only">{q.nome}{q.estado ? `, ${q.estado}` : ""}</span>
        </span>
      </Html>
    </group>
  );
}

export function IconesRaioX({ ligado, d, ancoras, equipamentos, corte, expRef }: {
  ligado: boolean; d: Dimensoes; ancoras: Record<string, Ancora>; equipamentos: readonly EquipMaquete[]; corte: number | null; expRef: React.MutableRefObject<number>;
}) {
  if (!ligado) return null;
  const porEspaco = new Map<string, EquipMaquete[]>();
  equipamentos.forEach((q) => { if (q.espacoId && ancoras[q.espacoId]) porEspaco.set(q.espacoId, [...(porEspaco.get(q.espacoId) ?? []), q]); });
  return (
    <>
      {[...porEspaco].flatMap(([id, l]) => l.map((q, i) => (
        <Icone key={q.id} q={q} a={ancoras[id]!} i={i} total={l.length} d={d} corte={corte} expRef={expRef} />
      )))}
    </>
  );
}
