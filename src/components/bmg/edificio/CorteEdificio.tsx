// BMG-Services (fase 1): a vista em corte 2D do edifício (corteSVG/figCorte do protótipo): pisos com as frações, r/c com o hall,
// caves (garagem/arrecadação), escadas, poço do elevador com a cabine, cobertura com painéis e a casa das máquinas. Cada espaço é
// um botão (teclado: Enter/Espaço) que o escolhe; as ocorrências abertas são pinos com a cor da prioridade que abrem a ocorrência.
// Serve o separador «Corte» e a reserva da maquete quando não há 3D.
import { useId, type KeyboardEvent, type ReactNode } from "react";
import type { Espaco, Maquete, OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { corOk } from "@/components/bmg/maquete/geometria";
import { cn } from "@/lib/utils";
import { porResolver } from "./regrasFicha";
import "./ficha.css";

const limitar = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const inteiro = (v: unknown): number => { const n = parseInt(String(v ?? ""), 10); return Number.isFinite(n) ? n : 0; };
const corta = (s: string, n: number) => (s.length > n ? `${s.slice(0, Math.max(1, n - 1))}…` : s);
const ROT_PRIO = { alta: "alta", media: "média", baixa: "baixa" } as const;

export interface CorteEdificioProps {
  nome: string;
  maquete: Pick<Maquete, "pisos" | "caves" | "fracoes_por_piso" | "cor"> | null;
  espacos: readonly Espaco[];
  ocorrencias: readonly OcorrenciaResumo[];
  selecionado: string | null;
  aoEscolherEspaco: (id: string) => void;
  aoAbrirOcorrencia: (id: string) => void;
}

interface Caixa { x: number; y: number; w: number; h: number; vert?: boolean }

const teclaAtiva = (fn: () => void) => (e: KeyboardEvent) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); }
};

export function CorteEdificio({ nome, maquete, espacos, ocorrencias, selecionado, aoEscolherEspaco, aoAbrirOcorrencia }: CorteEdificioProps) {
  const pid = useId().replace(/[^\w-]/g, "");
  const pisos = limitar(inteiro(maquete?.pisos), 0, 40);
  const caves = limitar(inteiro(maquete?.caves), 0, 6);
  const fpp = limitar(inteiro(maquete?.fracoes_por_piso) || 1, 1, 8);
  const H = Math.round(limitar(800 / (pisos + caves + 3), 34, 58));
  const VW = 760, x0 = 64, BW = 560, DX = 30, DY = -18;
  const mqH = Math.round(H * 0.95), cobH = Math.round(H * 0.9);
  const roofY = 30 - DY + mqH;
  const yOf = (L: number) => roofY + (pisos - L) * H;
  const gy = yOf(-1);
  const fundo = yOf(-caves) + H;
  const VH = fundo + 34;
  const shW = 48, shX = x0 + BW - 130, stX = shX + shW, rx0 = x0 + 8, rx1 = shX - 4;
  const c = corOk(maquete?.cor);
  const tom = c;
  const lado = `color-mix(in srgb, ${c} 74%, #24304a)`;
  const topo = `color-mix(in srgb, ${c} 60%, #fff)`;
  const abertas = porResolver(ocorrencias);
  const nAbertas = (id: string) => abertas.filter((o) => o.espaco_id === id).length;
  const reg: Record<string, Caixa> = {};

  const grupo = (s: Espaco, cx: Caixa, interior: ReactNode) => {
    reg[s.id] = cx;
    const n = nAbertas(s.id);
    const ativo = selecionado === s.id;
    return (
      <g key={s.id} className={cn("sp", ativo && "ativo")} tabIndex={0} role="button" aria-pressed={ativo}
        aria-label={`${s.nome}${n ? `, ${n} ${n === 1 ? "ocorrência aberta" : "ocorrências abertas"}` : ""}`}
        onClick={() => aoEscolherEspaco(s.id)} onKeyDown={teclaAtiva(() => aoEscolherEspaco(s.id))}>
        {interior}
        <rect className="hl" x={cx.x} y={cx.y} width={cx.w} height={cx.h} rx={2} />
      </g>
    );
  };

  const sala = (x: number, y: number, w: number, h: number, kind: "piso" | "hall" | "garagem" | "arrec", k: string): ReactNode[] => {
    const o: ReactNode[] = [
      <rect key={`${k}s`} className="sala" x={x} y={y} width={w} height={h} />,
      <rect key={`${k}f`} className="fundo" x={x + 9} y={y + 5} width={Math.max(0, w - 18)} height={Math.max(0, h - 12)} />,
      <polygon key={`${k}c`} className="chao" points={`${x},${y + h} ${x + 9},${y + h - 7} ${x + w - 9},${y + h - 7} ${x + w},${y + h}`} />,
    ];
    if (kind === "piso") {
      const fw = w / fpp;
      for (let i = 0; i < fpp; i++) {
        const fx = x + i * fw;
        if (i) o.push(<rect key={`${k}p${i}`} className="parede" x={fx - 1.5} y={y + h * 0.42} width={3} height={h * 0.58} />);
        o.push(
          <rect key={`${k}v${i}`} className={(i + pisos) % 3 ? "vidro" : "vidro-off"} x={fx + fw * 0.62 - 9} y={y + 8} width={18} height={h * 0.42} rx={1} />,
          <circle key={`${k}b${i}`} className="brilho" cx={fx + fw * 0.3} cy={y + 9} r={Math.min(16, h * 0.4)} />,
          <circle key={`${k}l${i}`} className="lamp" cx={fx + fw * 0.3} cy={y + 8} r={2.6} />,
        );
      }
    } else if (kind === "garagem") {
      const sx = x + Math.min(150, w * 0.4);
      for (let cx = sx, i = 0; cx + 56 < x + w - 8; cx += 66, i++) {
        const by = y + h - 3;
        o.push(
          <rect key={`${k}g${i}`} className="carro" x={cx} y={by - 11} width={52} height={9} rx={3} />,
          <path key={`${k}t${i}`} className="carro" d={`M${cx + 10} ${by - 11}L${cx + 16} ${by - 18}H${cx + 36}L${cx + 42} ${by - 11}Z`} />,
          <circle key={`${k}r${i}`} className="roda" cx={cx + 12} cy={by - 2} r={4} />,
          <circle key={`${k}q${i}`} className="roda" cx={cx + 40} cy={by - 2} r={4} />,
        );
      }
    } else if (kind === "hall") {
      o.push(
        <rect key={`${k}bal`} className="balcao" x={x + w * 0.55} y={y + h - 16} width={Math.min(70, w * 0.2)} height={12} rx={2} />,
        <rect key={`${k}ent`} className="vidro" x={x + 2} y={y + h * 0.25} width={6} height={h * 0.75} />,
      );
    } else {
      for (let dx = x + 150, i = 0; dx + 20 < x + w; dx += 28, i++) o.push(<rect key={`${k}a${i}`} className="porta-ar" x={dx} y={y + h * 0.32} width={20} height={h * 0.62} />);
    }
    return o;
  };

  const niveis: ReactNode[] = [];
  for (let L = pisos; L >= -caves; L--) {
    const y = yOf(L);
    const tipo = L > 0 ? "piso" : L === 0 ? "rc" : "cave";
    const zs = espacos.filter((s) => s.tipo === tipo && inteiro(s.nivel) === L);
    const n = Math.max(1, zs.length);
    const w = (rx1 - rx0 - 5 * (n - 1)) / n;
    const sw = (x0 + BW - 8 - stX - 6) / 6, sh2 = (H - 6) / 6;
    let pts = "";
    for (let i = 0; i < 6; i++) {
      const xa = stX + 6 + i * sw, xb = xa + sw, yy = y + H - (i + 1) * sh2;
      const esp = 2 * stX + 12 + 6 * sw;
      pts += `${L % 2 ? esp - xa : xa},${yy} ${L % 2 ? esp - xb : xb},${yy} `;
    }
    niveis.push(
      <g key={`L${L}`}>
        <rect className="fundo" x={stX + 5} y={y + 5} width={x0 + BW - 6 - stX - 5} height={H - 5} />
        <polyline className="esc" points={pts} />
        {!zs.length ? sala(rx0, y + 5, rx1 - rx0, H - 5, tipo === "piso" ? "piso" : "arrec", `v${L}`) : null}
        {zs.map((s, i) => {
          const x = rx0 + i * (w + 5);
          const kind = tipo === "piso" ? "piso" : tipo === "rc" ? "hall" : /garagem|estacion/i.test(s.nome) ? "garagem" : "arrec";
          return grupo(s, { x, y: y + 5, w, h: H - 5 }, (
            <>
              {sala(x, y + 5, w, H - 5, kind, `z${s.id}`)}
              <text className="lbl" x={x + 12} y={y + 21}>{corta(s.nome, Math.max(2, Math.floor((w - 24) / 7.5)))}</text>
            </>
          ));
        })}
        <text className="nv" x={x0 - 12} y={y + H / 2 + 5} textAnchor="end">{L === 0 ? "R/C" : L}</text>
      </g>,
    );
  }

  const el = espacos.find((s) => s.tipo === "elevador");
  const cy = yOf(0) + 8;
  const poco = (
    <>
      <rect className="poco" x={shX} y={roofY} width={shW} height={fundo - 2 - roofY} />
      <line className="trilho" x1={shX + 7} y1={roofY} x2={shX + 7} y2={fundo - 2} />
      <line className="trilho" x1={shX + shW - 7} y1={roofY} x2={shX + shW - 7} y2={fundo - 2} />
      <line className="cabo" x1={shX + shW / 2} y1={roofY} x2={shX + shW / 2} y2={cy} />
      <rect className="cabine" x={shX + 8} y={cy} width={shW - 16} height={H - 12} rx={3} />
    </>
  );
  const elevador = el ? grupo(el, { x: shX, y: roofY, w: shW, h: fundo - 2 - roofY, vert: true }, poco) : <g key="poco">{poco}</g>;

  const cob = espacos.find((s) => s.tipo === "cobertura");
  const mq = espacos.find((s) => s.tipo === "maquinas");
  const mx = shX - 16, mw = shW + 32, my = roofY - mqH;
  const paineis: ReactNode[] = [];
  for (let px = x0 + 150, i = 0; px + 48 < mx - 10; px += 60, i++) {
    const t = Math.min(18, cobH - 14);
    paineis.push(<polygon key={`sol${i}`} className="solar" points={`${px},${roofY - 3} ${px + 40},${roofY - 3} ${px + 48},${roofY - t} ${px + 8},${roofY - t}`} />);
  }
  const cobertura = (
    <>
      <rect fill="transparent" x={x0} y={roofY - cobH} width={mx - 4 - x0} height={cobH} />
      <line className="guarda" x1={x0 + 2} y1={roofY - 12} x2={x0 + BW - 2} y2={roofY - 12} />
      {paineis}
      <text className="lbl" x={x0 + 12} y={roofY - cobH + 18}>{cob?.nome ? corta(cob.nome, 18) : "Cobertura"}</text>
    </>
  );
  const maquinas = (
    <>
      <rect style={{ fill: tom }} x={mx} y={my} width={mw} height={mqH} />
      <rect className="sala" x={mx + 5} y={my + 5} width={mw - 10} height={mqH - 5} />
      <circle className="motor" cx={mx + mw * 0.68} cy={roofY - 11} r={7} />
      <text className="lbl" x={mx + 10} y={my + 20}>Máquinas</text>
    </>
  );
  const coberturaG = cob ? grupo(cob, { x: x0, y: roofY - cobH, w: mx - 4 - x0, h: cobH }, cobertura) : <g key="cob">{cobertura}</g>;
  const maquinasG = mq ? grupo(mq, { x: mx, y: my, w: mw, h: mqH }, maquinas) : <g key="maq">{maquinas}</g>;

  // os pinos das ocorrências abertas (alta primeiro), no canto de cada espaço
  const porEsp = new Map<string, OcorrenciaResumo[]>();
  for (const o of abertas) if (o.espaco_id) porEsp.set(o.espaco_id, [...(porEsp.get(o.espaco_id) ?? []), o]);
  const pinos: ReactNode[] = [];
  porEsp.forEach((l, sid) => {
    const r = reg[sid];
    if (!r) return;
    l.slice(0, r.vert ? 4 : Math.max(1, Math.floor((r.w - 30) / 22))).forEach((oc, i) => {
      const px = r.vert ? r.x + r.w / 2 : r.x + r.w - 16 - i * 22;
      const py = r.vert ? r.y + 16 + i * 22 : r.y + 16;
      pinos.push(
        <g key={oc.id} className={`pin pin-${oc.prioridade}`} tabIndex={0} role="button"
          aria-label={`Ocorrência: ${oc.titulo} (prioridade ${ROT_PRIO[oc.prioridade] ?? oc.prioridade})`}
          onClick={(e) => { e.stopPropagation(); aoAbrirOcorrencia(oc.id); }}
          onKeyDown={teclaAtiva(() => aoAbrirOcorrencia(oc.id))}>
          <title>{oc.titulo}</title>
          <circle className="pulso" cx={px} cy={py} r={8} />
          <circle className="alvo" cx={px} cy={py} r={13} />
          <circle className="nucleo" cx={px} cy={py} r={7} />
        </g>,
      );
    });
  });

  return (
    <svg className="bmg-corte" viewBox={`0 0 ${VW} ${VH}`} role="group" aria-label={`Vista em corte de ${nome}`} data-testid="bmg-corte">
      <defs>
        <linearGradient id={`ceu-${pid}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="ceu-a" /><stop offset="1" className="ceu-b" /></linearGradient>
        <filter id={`desf-${pid}`} x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="7" /></filter>
      </defs>
      <rect x={0} y={0} width={VW} height={gy} fill={`url(#ceu-${pid})`} />
      <rect className="viz" x={x0 + BW + DX + 16} y={gy - H * 3.4} width={VW - x0 - BW - DX - 16} height={H * 3.4} />
      <rect className="solo" x={0} y={gy} width={VW} height={VH - gy} />
      {[1, 2, 3].map((k) => { const yy = gy + (k * (VH - gy)) / 4; return <path key={k} className="solo-l" d={`M0 ${yy} Q ${VW * 0.25} ${yy - 8} ${VW * 0.5} ${yy} T ${VW} ${yy}`} />; })}
      <rect className="calcada" x={0} y={gy} width={VW} height={7} />
      <ellipse className="sombra" cx={x0 + BW / 2 + DX} cy={gy + 4} rx={BW * 0.58} ry={10} filter={`url(#desf-${pid})`} />
      <polygon style={{ fill: lado }} points={`${x0 + BW},${roofY} ${x0 + BW + DX},${roofY + DY} ${x0 + BW + DX},${gy + DY} ${x0 + BW},${gy}`} />
      <polygon style={{ fill: topo }} points={`${x0},${roofY} ${x0 + DX},${roofY + DY} ${x0 + BW + DX},${roofY + DY} ${x0 + BW},${roofY}`} />
      <rect style={{ fill: tom }} x={x0} y={roofY} width={BW} height={gy - roofY} />
      <rect className="betao" x={x0} y={gy} width={BW} height={fundo - gy} />
      <rect className="betao" x={x0 - 10} y={fundo} width={BW + 20} height={8} />
      {niveis}
      {elevador}
      {coberturaG}
      {maquinasG}
      <rect className="aresta" x={x0} y={roofY} width={4} height={gy - roofY} />
      {pinos}
    </svg>
  );
}

/** A figura do corte com a legenda das prioridades e a nota (figCorte). */
export function FiguraCorte(props: CorteEdificioProps) {
  return (
    <figure className="bmg-corte-fig">
      <div className="bmg-legenda" aria-hidden="true">
        <span><i style={{ background: "#c4224a" }} />Prioridade alta</span>
        <span><i style={{ background: "#e3a008" }} />Média</span>
        <span><i style={{ background: "#4462ff" }} />Baixa</span>
      </div>
      <CorteEdificio {...props} />
      <figcaption>Toque num espaço para ver equipamentos, ocorrências e quem lá está hoje.</figcaption>
    </figure>
  );
}
