// BMG-Services (fase 1): o prédio da maquete (construirPredio) dentro da cena react-three-fiber. Constrói uma vez por "assinatura"
// (dimensões, estilo, espaços); o corte por níveis, o afastamento dos pisos (explodir), o raio-X e as janelas acesas à noite
// mudam-se no mesmo grupo, sem reconstruir. Um clique num piso/espaço devolve o id do espaço (aoEscolherEspaco).
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import type * as THREE from "three";
import { construirPredio } from "./construirPredio";
import { afastamento, nivelVisivel, type EdificioMaquete, type EspacoMaquete, type Zona } from "./geometria";

export interface PredioProps {
  edificio: EdificioMaquete;
  espacos: readonly EspacoMaquete[];
  corte: number | null;
  explodir: boolean;
  raioX: boolean;
  /** 0 = dia, 1 = noite (as janelas acendem-se). */
  noite: number;
  /** O afastamento atual dos pisos (0–1), para os pinos o seguirem. */
  expRef: React.MutableRefObject<number>;
  aoEscolherEspaco?: (id: string) => void;
  aoPassar?: (id: string | null) => void;
  /** Na qualidade Baixa o vidro deixa de usar transmissão (poupa uma passagem de render; vidroQ do protótipo). */
  qualidade?: "alta" | "media" | "baixa";
}

const visivelReal = (o: THREE.Object3D | null): boolean => {
  let x: THREE.Object3D | null = o;
  while (x) {
    if (!x.visible) return false;
    x = x.parent;
  }
  return true;
};

export function assinaturaMaquete(b: EdificioMaquete, espacos: readonly EspacoMaquete[]): string {
  return JSON.stringify([b.id, b.pisos, b.caves, b.fracoesPorPiso, b.estilo, b.cobertura, b.cor, b.largura, b.profundidade, b.alturaPiso, !!b.concierge,
    espacos.map((s) => [s.id, s.nome, s.tipo, s.nivel])]);
}

export function PredioProcedural({ edificio, espacos, corte, explodir, raioX, noite, expRef, aoEscolherEspaco, aoPassar, qualidade = "alta" }: PredioProps) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const assinatura = assinaturaMaquete(edificio, espacos);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const predio = useMemo(() => construirPredio(edificio, espacos, Math.min(8, gl.capabilities.getMaxAnisotropy())), [assinatura, gl]);
  useEffect(() => () => predio.libertar(), [predio]);
  const fantasmaAntes = useRef<string>("");
  const porTipo = useMemo(() => {
    const m: Record<string, string> = {};
    espacos.forEach((s) => { if (s.tipo === "elevador" || s.tipo === "cobertura" || s.tipo === "maquinas") m[s.tipo] ??= s.id; });
    return m;
  }, [espacos]);

  // as janelas acendem-se à noite
  useEffect(() => {
    predio.matsJanela.forEach(({ m, forte }) => { m.emissiveIntensity = noite * forte; });
    invalidate();
  }, [predio, noite, invalidate]);

  useEffect(() => { invalidate(); }, [corte, explodir, raioX, invalidate]);

  useEffect(() => {
    const m = predio.matVidro, b = qualidade === "baixa";
    m.transmission = b ? 0 : 0.92; m.transparent = b; m.opacity = b ? 0.38 : 1; m.depthWrite = !b; m.needsUpdate = true;
    invalidate();
  }, [predio, qualidade, invalidate]);

  useFrame((_, dt) => {
    const alvo = explodir ? 1 : 0;
    const atual = expRef.current;
    let exp = atual;
    if (Math.abs(alvo - atual) > 0.001) {
      exp = atual + (alvo - atual) * Math.min(1, dt * 5);
      if (Math.abs(alvo - exp) < 0.002) exp = alvo;
      expRef.current = exp;
      invalidate();
    }
    const d = predio.d;
    const fantasma = exp > 0.02 || raioX;
    for (const n of predio.niveis) {
      n.grupo.position.y = afastamento(d, n.idx, exp);
      n.grupo.visible = nivelVisivel(n.L, corte);
      // o nível do corte fica sem fachada, para se ver a planta
      n.casca.visible = !(corte !== null && n.L === corte);
      if (n.detalhes) n.detalhes.visible = n.casca.visible && !fantasma;
    }
    predio.cobertura.grupo.position.y = afastamento(d, predio.cobertura.idx, exp);
    predio.cobertura.grupo.visible = corte === null;
    const chave = `${fantasma}|${raioX}`;
    if (fantasmaAntes.current !== chave) {
      fantasmaAntes.current = chave;
      const op = raioX ? 0.1 : 0.16;
      predio.matsFachada.forEach((m) => { m.transparent = fantasma; m.opacity = fantasma ? op : 1; m.depthWrite = !fantasma; m.needsUpdate = true; });
      predio.matPoco.opacity = raioX ? 0.75 : 0.42;
      predio.matPoco.emissive.set(raioX ? 0x3f74d8 : 0x000000);
      predio.matPoco.emissiveIntensity = raioX ? 0.6 : 0;
    }
  });

  /** O espaço do primeiro toque válido (visível, e não uma fachada transparente). */
  const resolver = (e: ThreeEvent<PointerEvent | MouseEvent>): string | null => {
    const fantasma = expRef.current > 0.02 || raioX;
    for (const h of e.intersections) {
      const o = h.object;
      if (!visivelReal(o)) continue;
      const ud = o.userData as { zonas?: Zona[]; fachada?: boolean; tipoEspaco?: string };
      if (ud.fachada && fantasma) continue;
      if (ud.tipoEspaco && porTipo[ud.tipoEspaco]) return porTipo[ud.tipoEspaco]!;
      if (ud.zonas) {
        // os níveis só se afastam em altura e o prédio está na origem: o x do mundo é o x da planta
        const x = h.point.x;
        const z = ud.zonas.find((zz) => x >= zz.x0 - 0.01 && x <= zz.x1 + 0.01) ?? ud.zonas[0];
        if (z?.id) return z.id;
      }
    }
    return null;
  };

  return (
    <primitive
      object={predio.grupo}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        if (e.delta > 6) return;
        const id = resolver(e);
        if (id) { e.stopPropagation(); aoEscolherEspaco?.(id); }
      }}
      onPointerMove={(e: ThreeEvent<PointerEvent>) => { aoPassar?.(resolver(e)); }}
      onPointerOut={() => aoPassar?.(null)}
    />
  );
}
