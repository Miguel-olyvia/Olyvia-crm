// BMG-Services (fase 1): as peças visuais do «tema v2» do protótipo aprovado (vault/olyvia-edificios/index.html), para a Carteira,
// a Ficha do edifício e as Ocorrências: chips de empresa/nível/serviço, selos de prioridade e SLA, anéis, barras e pilha dos KPI,
// o KPI rico, a banda de herói, o estado vazio ilustrado, o segmento Grelha/Lista e o avatar de iniciais. O aspeto está nas classes
// `bmg-*` de styles/tema-bmg.css (dentro de `.bmg-mod`). Nunca só cor: cada selo tem texto, cada anel tem rótulo ou título.
import { useId, type CSSProperties, type ReactNode } from "react";
import { Clock, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  ROTULO_PRIORIDADE, ROTULO_SERVICO, type Nivel, type OcorrenciaResumo, type Prioridade, type Servico,
} from "@/hooks/bmg/tipos";
import { estadoSla } from "./ocorrencias/regras";

/* ------------------------------------------------------------------ empresas: quatro tons ------------------------------------------------------------------ */

export type TomEmpresa = "gest" | "m24" | "clean" | "conc" | "outra";

/** O tom de uma empresa pelo nome curto: BMGest preto, BM24 azul, BMClean azul-claro, BMConcierge azul-índigo (#5B6CF0). */
export function tomEmpresa(nome: string | null | undefined): TomEmpresa {
  const n = (nome ?? "").toLocaleLowerCase("pt").replace(/[\s·.-]/g, "");
  if (!n) return "outra";
  if (n.includes("clean")) return "clean";
  if (n.includes("24")) return "m24";
  if (n.includes("concierge") || n.includes("portaria")) return "conc";
  if (n.includes("gest") || n === "bmg" || n.includes("bmgservices")) return "gest";
  return "outra";
}

/** O tom do serviço contratado (a empresa que o faz): limpeza = BMClean, manutenção = BM24, concierge = BMConcierge. */
export const TOM_SERVICO: Record<Servico, TomEmpresa> = { limpeza: "clean", manutencao: "m24", concierge: "conc" };

/** O chip de uma empresa (BMGest, BM24, BMClean, BMConcierge), no tom da empresa. */
export const ChipEmpresa = ({ nome, className }: { nome: string | null | undefined; className?: string }) => (
  <span className={cn("bmg-chip", `e-${tomEmpresa(nome)}`, className)}>{nome || "—"}</span>
);

/** O chip de um serviço contratado, no tom da empresa que o faz (BMClean, BM24, BMConcierge); o texto é o do serviço. */
export const ChipServico = ({ s, className }: { s: Servico; className?: string }) => (
  <span className={cn("bmg-chip", `e-${TOM_SERVICO[s] ?? "outra"}`, className)}>{ROTULO_SERVICO[s] ?? s}</span>
);

/** O chip do nível do edifício: Standard com contorno, Premium azul, Luxury preto. Sem nível: Standard. */
export const ChipNivel = ({ nivel, className }: { nivel: Nivel | string | null | undefined; className?: string }) => {
  const n = nivel || "Standard";
  const cls = n === "Luxury" ? "n-luxury" : n === "Premium" ? "n-premium" : "n-standard";
  return <span className={cn("bmg-chip", cls, className)} title={`Nível ${n}`}>{n}</span>;
};

/* ------------------------------------------------------------------ prioridade e SLA ------------------------------------------------------------------ */

/** O selo de prioridade: alta a vermelho BMG, média a âmbar, baixa a azul. */
export const SeloPrioridade = ({ p, className }: { p: Prioridade; className?: string }) => (
  <span className={cn("bmg-chip", `p-${p}`, className)}>{ROTULO_PRIORIDADE[p] ?? p}</span>
);

/** O selo do SLA com relógio: «Faltam 3 h», «SLA ultrapassado há 2 dias», «Dentro do SLA», «Sem SLA». */
export function SeloSla({ o, agora, className }: {
  o: Pick<OcorrenciaResumo, "estado" | "sla_horas" | "sla_limite" | "criada_em" | "resolvida_em">;
  agora?: number;
  className?: string;
}) {
  const s = estadoSla(o, agora);
  return (
    <span className={cn("bmg-chip", `sla-${s.tom}`, className)} title={o.sla_horas ? `SLA de ${o.sla_horas} h` : undefined}>
      <Clock className="h-3.5 w-3.5" aria-hidden="true" />{s.texto}
    </span>
  );
}

/* ------------------------------------------------------------------ anéis, barras, pilha ------------------------------------------------------------------ */

/** Anel de percentagem (0–100), com texto opcional ao centro. Decorativo: o número deve estar escrito ao lado. */
export function Anel({ pct, tamanho = 56, espessura = 6, texto, className, tom }: {
  pct: number; tamanho?: number; espessura?: number; texto?: ReactNode; className?: string;
  /** Cor do arco: por omissão o azul BMG; «alta/media/baixa» para as cores de prioridade. */
  tom?: "alta" | "media" | "baixa";
}) {
  const s = tamanho, w = espessura, r = (s - w) / 2, c = 2 * Math.PI * r, m = s / 2;
  const v = Math.max(0, Math.min(100, Number(pct) || 0));
  return (
    <svg className={cn("bmg-anel", className)} width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden="true" focusable="false">
      <circle className="anel-f" cx={m} cy={m} r={r} strokeWidth={w} />
      {v > 0 ? <circle className={cn("anel-v", tom && `p-${tom}`)} cx={m} cy={m} r={r} strokeWidth={w} strokeDasharray={`${(c * v) / 100} ${c}`} transform={`rotate(-90 ${m} ${m})`} /> : null}
      {texto != null ? <text x={m} y={m} dy=".36em" textAnchor="middle">{texto}</text> : null}
    </svg>
  );
}

export interface ContagemPrioridade {
  alta?: number;
  media?: number;
  baixa?: number;
  /** As que não se sabe a prioridade (ex.: a Carteira só traz o total e as altas): cinzento. */
  outras?: number;
}

/** O anel por prioridade (anelSeg do protótipo): um arco por prioridade; verde e «✓» quando não há nenhuma. */
export function AnelPrioridade({ n, tamanho = 50, espessura = 6, texto, className }: {
  n: ContagemPrioridade; tamanho?: number; espessura?: number;
  /** Texto ao centro; por omissão o total, ou «✓» sem nenhuma. */
  texto?: ReactNode | null;
  className?: string;
}) {
  const segs: [number, string][] = [[n.alta ?? 0, "p-alta"], [n.media ?? 0, "p-media"], [n.baixa ?? 0, "p-baixa"], [n.outras ?? 0, "p-outras"]];
  const s = tamanho, w = espessura, r = (s - w) / 2, c = 2 * Math.PI * r, m = s / 2;
  const tot = segs.reduce((a, [v]) => a + Math.max(0, v), 0);
  const com = segs.filter(([v]) => v > 0).length;
  let acc = 0;
  const arcos = tot ? segs.map(([v, cls]) => {
    if (v <= 0) return null;
    const len = (c * v) / tot, gap = com > 1 ? Math.min(3, len / 3) : 0;
    const el = <circle key={cls} className={cn("anel-v", cls)} cx={m} cy={m} r={r} strokeWidth={w} strokeDasharray={`${Math.max(0, len - gap)} ${c}`} strokeDashoffset={-acc} transform={`rotate(-90 ${m} ${m})`} />;
    acc += len;
    return el;
  }) : null;
  const centro = texto === undefined ? (tot ? tot : "✓") : texto;
  return (
    <svg className={cn("bmg-anel", className)} width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden="true" focusable="false">
      <circle className={cn("anel-f", !tot && "ok")} cx={m} cy={m} r={r} strokeWidth={w} />
      {arcos}
      {centro != null ? <text x={m} y={m} dy=".36em" textAnchor="middle">{centro}</text> : null}
    </svg>
  );
}

/** As barras que crescem (KPI). A última a gradiente azul. Decorativas. */
export function Barras({ valores, largura = 96, altura = 36, className }: { valores: readonly number[]; largura?: number; altura?: number; className?: string }) {
  const gid = `bmgg${useId().replace(/[^\w-]/g, "")}`;
  const n = Math.max(1, valores.length);
  const mx = Math.max(1, ...valores.map((v) => Number(v) || 0));
  const bw = Math.max(3, (largura - (n - 1) * 3) / n);
  return (
    <svg className={cn("bmg-barras", className)} width={largura} height={altura} viewBox={`0 0 ${largura} ${altura}`} aria-hidden="true" focusable="false"
      style={{ "--bmg-barra-ult": `url(#${gid})` } as CSSProperties}>
      <defs><linearGradient id={gid} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#4462ff" /><stop offset="1" stopColor="#8c9dff" /></linearGradient></defs>
      {valores.map((v, i) => {
        const h = Math.max(3, ((Number(v) || 0) / mx) * (altura - 2));
        return <rect key={i} className={i === valores.length - 1 ? "ult" : undefined} x={(i * (bw + 3)).toFixed(1)} y={(altura - h).toFixed(1)} width={bw.toFixed(1)} height={h.toFixed(1)} rx={1.5} style={{ "--k": i } as CSSProperties} />;
      })}
    </svg>
  );
}

const COR_PILHA: Record<TomEmpresa, string> = { gest: "hsl(var(--foreground))", m24: "#4462ff", clean: "#8c9dff", conc: "#5b6cf0", outra: "hsl(var(--muted-foreground))" };

/** A pilha horizontal por empresa/serviço (KPI). Cada parte tem título; o resumo em texto deve estar na sub-linha do KPI. */
export function Pilha({ partes, className }: { partes: readonly { rotulo: string; valor: number; tom: TomEmpresa }[]; className?: string }) {
  const t = partes.reduce((a, p) => a + Math.max(0, p.valor), 0) || 1;
  return (
    <span className={cn("bmg-pilha", className)} aria-hidden="true">
      {partes.filter((p) => p.valor > 0).map((p) => (
        <i key={p.rotulo} title={`${p.rotulo}: ${p.valor}`} style={{ width: `${((p.valor / t) * 100).toFixed(1)}%`, background: COR_PILHA[p.tom] }} />
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------ KPI rico ------------------------------------------------------------------ */

export interface KpiRicoProps {
  rotulo: string;
  valor: ReactNode;
  icone?: LucideIcon;
  /** A linha de baixo (ex.: «3 zonas», «2 de prioridade alta»). */
  sub?: ReactNode;
  /** A sub-linha a vermelho (há algo urgente). */
  subQuente?: boolean;
  /** O visual à direita: <Barras>, <AnelPrioridade>, <Pilha>. */
  visual?: ReactNode;
  /** «alerta»: número e ícone a âmbar; «ok»: ícone verde. */
  tom?: "alerta" | "ok";
  /** Com clique: vira botão (filtro), com `ativo` = aria-pressed. */
  aoClicar?: () => void;
  ativo?: boolean;
  /** Texto do botão para leitores de ecrã (ex.: «Mostrar só os edifícios com ocorrências abertas»). */
  rotuloAcao?: string;
  className?: string;
  style?: CSSProperties;
}

export function KpiRico({ rotulo, valor, icone: Icone, sub, subQuente, visual, tom, aoClicar, ativo, rotuloAcao, className, style }: KpiRicoProps) {
  const corpo = (
    <>
      <span className="bmg-kpi-top">
        {Icone ? <i className="bmg-kpi-ic" aria-hidden="true"><Icone className="h-4 w-4" /></i> : null}
        <span className="bmg-kpi-l">{rotulo}</span>
      </span>
      <strong className="bmg-kpi-n bmg-num">{valor}</strong>
      {sub ? <small className={cn("bmg-kpi-sub", subQuente && "quente")}>{sub}</small> : null}
      {visual ? <span className="bmg-kpi-vis">{visual}</span> : null}
    </>
  );
  const cls = cn("bmg-kpi bmg-cascata", tom, ativo && "on", className);
  if (aoClicar) {
    return (
      <button type="button" className={cls} style={style} onClick={aoClicar} aria-pressed={!!ativo} title={rotuloAcao}>
        {corpo}
        {rotuloAcao ? <span className="sr-only">{rotuloAcao}</span> : null}
      </button>
    );
  }
  return <div className={cls} style={style}>{corpo}</div>;
}

/* ------------------------------------------------------------------ banda de herói ------------------------------------------------------------------ */

/** A linha «hoje» em vidro com o ponto a pulsar (verde; âmbar com `quente`). */
export const LinhaHoje = ({ children, quente, className }: { children: ReactNode; quente?: boolean; className?: string }) => (
  <p className={cn("bmg-hoje", className)}><span className={cn("bmg-ponto", quente && "quente")} aria-hidden="true" /><span>{children}</span></p>
);

/** «Terça-feira, 16 de dezembro» (o dia de hoje, com maiúscula). */
export function hojeExtenso(d: Date = new Date()): string {
  const t = d.toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export interface BandaHeroiProps {
  /** A etiqueta em pílula de vidro por cima do título (ex.: «BMGest · carteira de edifícios»). */
  etiqueta?: ReactNode;
  titulo: ReactNode;
  texto?: ReactNode;
  /** A linha «hoje» (o conteúdo de <LinhaHoje>) e se está quente. */
  hoje?: { texto: ReactNode; quente?: boolean };
  /** Os botões por baixo (ex.: «Novo edifício»). */
  acoes?: ReactNode;
  /** O lado direito (ex.: <FachadasHeroi>). */
  lado?: ReactNode;
  /** Mostra o painel de azulejos ao canto (Carteira). */
  azulejos?: boolean;
  /** Conteúdo extra por baixo do texto (ex.: números em vidro da ficha). */
  children?: ReactNode;
  className?: string;
}

/** A banda de herói (Carteira, Ficha): malha de gradiente, padrão de pontos, grão, azulejos opcionais; o <h1> do ecrã. */
export function BandaHeroi({ etiqueta, titulo, texto, hoje, acoes, lado, azulejos, children, className }: BandaHeroiProps) {
  return (
    <section className={cn("bmg-heroi bmg-entra", className)}>
      <div className="bmg-heroi-malha" aria-hidden="true" />
      {azulejos ? <div className="bmg-azulejos" aria-hidden="true" /> : null}
      <div className="bmg-heroi-txt">
        {etiqueta ? <p className="bmg-etiqueta">{etiqueta}</p> : null}
        <h1 tabIndex={-1} className="focus:outline-none">{titulo}</h1>
        {texto ? <p className="bmg-heroi-texto">{texto}</p> : null}
        {hoje ? <LinhaHoje quente={hoje.quente}>{hoje.texto}</LinhaHoje> : null}
        {children}
        {acoes ? <div className="bmg-heroi-acoes">{acoes}</div> : null}
      </div>
      {lado ? <div className="bmg-heroi-lado">{lado}</div> : null}
    </section>
  );
}

/* ------------------------------------------------------------------ estado vazio ilustrado ------------------------------------------------------------------ */

/** A ilustração dos estados vazios (prédio azul e lupa), do protótipo. Decorativa. */
export function IlustracaoVazio({ className }: { className?: string }) {
  return (
    <svg className={cn("bmg-vazio-ilu", className)} viewBox="0 0 200 140" aria-hidden="true" focusable="false">
      <ellipse cx="100" cy="122" rx="70" ry="9" className="vz-sombra" />
      <circle cx="100" cy="64" r="54" className="vz-blob" />
      <rect x="66" y="34" width="50" height="84" rx="4" className="vz-corpo" />
      <rect x="116" y="58" width="22" height="60" rx="3" className="vz-lado" />
      {[0, 1, 2, 3, 4].flatMap((r) => [0, 1, 2].map((k) => (
        <rect key={`${r}-${k}`} x={73 + k * 14} y={44 + r * 14} width="8" height="8" rx="1.5" className={cn("vz-jan", (r + k) % 3 === 0 && "on")} />
      )))}
      <rect x="86" y="104" width="10" height="14" rx="1.5" className="vz-porta" />
      <circle cx="146" cy="40" r="15" className="vz-lupa" />
      <path d="M157 51l12 12" className="vz-cabo" />
      <path d="M40 36l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" className="vz-brilho" />
      <path d="M160 92l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" className="vz-brilho" />
    </svg>
  );
}

/** O estado vazio com a ilustração, o título, o texto e ações (ex.: «Limpar filtros»). */
export function VazioIlustrado({ titulo, texto, children, className }: { titulo: string; texto?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("bmg-vazio", className)}>
      <IlustracaoVazio />
      <p className="font-semibold text-foreground">{titulo}</p>
      {texto ? <p className="max-w-md text-sm">{texto}</p> : null}
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ segmento e avatar ------------------------------------------------------------------ */

/** O segmento (Grelha/Lista e afins): botões com aria-pressed num grupo. Em ecrã estreito só o ícone (o texto fica para leitores). */
export function Segmento<T extends string>({ valor, opcoes, aoMudar, rotulo, className }: {
  valor: T;
  opcoes: readonly { valor: T; rotulo: string; icone?: LucideIcon }[];
  aoMudar: (v: T) => void;
  /** O nome do grupo (ex.: «Mostrar edifícios em»). */
  rotulo: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={rotulo} className={cn("bmg-seg", className)}>
      {opcoes.map(({ valor: v, rotulo: r, icone: I }) => (
        <button key={v} type="button" className="bmg-seg-b" aria-pressed={valor === v} onClick={() => aoMudar(v)}>
          {I ? <I className="h-4 w-4" aria-hidden="true" /> : null}<span>{r}</span>
        </button>
      ))}
    </div>
  );
}

/** «Ana Marta Silva» → «AS». Ignora o texto entre [ ] e as palavras que não começam por letra ou algarismo: «Helena Matos [DEMO]» → «HM»,
 *  «3M Portugal» → «3P». Se não sobrar nenhuma, usa as palavras originais. */
export function iniciais(nome: string | null | undefined): string {
  const originais = (nome ?? "").trim().split(/\s+/).filter(Boolean);
  const limpas = (nome ?? "").replace(/\[[^\]]*\]/g, " ").trim().split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w));
  const p = limpas.length ? limpas : originais;
  if (!p.length) return "?";
  return ((p[0]![0] ?? "") + (p.length > 1 ? p[p.length - 1]![0] ?? "" : "")).toLocaleUpperCase("pt");
}

/** O avatar de iniciais, no tom da empresa da pessoa. O nome vai no título (e para leitores, se não houver texto ao lado). */
export function Avatar({ nome, empresa, tamanho = 32, comNome = false, className }: {
  nome: string | null | undefined;
  empresa?: string | null;
  tamanho?: number;
  /** Lê o nome para leitores de ecrã (quando não está escrito ao lado). */
  comNome?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("bmg-av", `e-${tomEmpresa(empresa)}`, className)} title={nome ?? undefined}
      style={{ width: tamanho, height: tamanho, fontSize: Math.round(tamanho * 0.38) }}
      {...(comNome && nome ? { role: "img", "aria-label": nome } : { "aria-hidden": true })}>
      {iniciais(nome)}
    </span>
  );
}
