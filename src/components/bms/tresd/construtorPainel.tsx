// BMLar Beta (21/12/2026): o painel de construção em baixo, no computador e no tablet deitado, como nos jogos de construção:
//  - à esquerda, as ferramentas de sempre (Mão e Apagar);
//  - a seguir, um edifício em corte (desenho nosso): toca-se no telhado, nas paredes, numa porta, numa janela, no chão de uma sala,
//    nas escadas, no sofá ou na árvore lá fora, e o painel passa a mostrar isso;
//  - à direita, o conteúdo: o catálogo em grelha, os estilos das portas, as tintas, a sala escolhida...
// No telemóvel e no tablet ao alto fica a barra de ferramentas de sempre (não há espaço para isto).
import { useState, type ReactNode } from "react";
import { Hammer, Hand } from "lucide-react";
import { cn } from "@/lib/utils";
import { foco, rotulo } from "./construtorEstilos";
import type { Ferramenta, Papel } from "./regrasConstrutor";

/** As partes do edifício em corte que se podem tocar. */
export type ParteCorte = "telhado" | "paredes" | "salas" | "portas" | "janelas" | "escadas" | "pintar" | "objetos" | "exterior";

/** O que cada parte abre, o nome e onde fica no desenho (viewBox 200 × 150). Cada zona tem pelo menos 29 × 29
 *  (com o desenho a 304 px de largura, dá os 44 px de toque). */
const PARTES: readonly { id: ParteCorte; nome: string; ferramenta: Ferramenta; caixa: readonly [number, number, number, number] }[] = [
  { id: "telhado", nome: "Telhado", ferramenta: "mao", caixa: [18, 4, 140, 38] },
  { id: "janelas", nome: "Janelas", ferramenta: "janela", caixa: [30, 42, 47, 44] },
  { id: "pintar", nome: "Pintar paredes e chão", ferramenta: "pintar", caixa: [77, 42, 30, 44] },
  { id: "objetos", nome: "Mobília e objetos", ferramenta: "objeto", caixa: [107, 42, 43, 44] },
  { id: "paredes", nome: "Paredes", ferramenta: "parede", caixa: [24, 90, 31, 46] },
  { id: "portas", nome: "Portas", ferramenta: "porta", caixa: [55, 90, 29, 46] },
  { id: "salas", nome: "Salas", ferramenta: "sala", caixa: [84, 90, 30, 46] },
  { id: "escadas", nome: "Escadas e elevadores", ferramenta: "escadas", caixa: [114, 90, 36, 46] },
  { id: "exterior", nome: "Lá fora", ferramenta: "objeto", caixa: [152, 66, 48, 70] },
];

/** A parte que corresponde ao que está a acontecer (para ficar acesa no desenho). */
export function parteAtiva(ferramenta: Ferramenta, verTelhado: boolean, exterior: boolean): ParteCorte | null {
  if (ferramenta === "mao") return verTelhado ? "telhado" : null;
  if (ferramenta === "objeto") return exterior ? "exterior" : "objetos";
  return ({ sala: "salas", parede: "paredes", porta: "portas", janela: "janelas", escadas: "escadas", pintar: "pintar" } as Partial<Record<Ferramenta, ParteCorte>>)[ferramenta] ?? null;
}

const COR = { parede: "#EDE6D8", tijolo: "#C9775A", junta: "#E9DCC8", telha: "#B8654A", madeira: "#D9B98C", ladrilho: "#CFC6B4", porta: "#C38F59", vidro: "#A8D4F2", degrau: "#D7AE7A", sofa: "#5E7FB0", folha: "#7FA36B", tronco: "#8A6740", tinta: "#E7C9A0", relva: "#B9D79A" };

/** O edifício em corte (desenho nosso). `acesa`: a parte escolhida; `paira`: a que está debaixo do rato (as duas ganham a cor de destaque). */
function DesenhoCorte({ acesa, paira }: { acesa: ParteCorte | null; paira: ParteCorte | null }) {
  const luz = (id: ParteCorte, cor: string) => (acesa === id || paira === id ? "hsl(var(--primary))" : cor);
  const tijolos: ReactNode[] = [];
  for (let l = 0; l < 11; l++) {
    const y = 91 + l * 4;
    for (let x = 30 - (l % 2 ? 4 : 0); x < 55; x += 8) {
      const x0 = Math.max(30, x);
      const x1 = Math.min(55, x + 7);
      if (x1 > x0) tijolos.push(<rect key={`${l}-${x}`} x={x0} y={y} width={x1 - x0} height="3" fill={luz("paredes", COR.tijolo)} />);
    }
  }
  return (
    <svg viewBox="0 0 200 150" className="h-full w-full" aria-hidden="true">
      {/* o chão lá fora */}
      <rect x="0" y="134" width="200" height="16" fill={COR.relva} />
      {/* a árvore e um arbusto (lá fora) */}
      <rect x="173" y="104" width="6" height="31" fill={luz("exterior", COR.tronco)} />
      <circle cx="176" cy="92" r="18" fill={luz("exterior", COR.folha)} />
      <circle cx="160" cy="129" r="7" fill={luz("exterior", COR.folha)} opacity="0.85" />
      {/* o corpo do edifício: dois pisos em corte */}
      <rect x="30" y="40" width="120" height="95" fill={COR.parede} />
      {/* parede de tijolo (rés-do-chão, à esquerda) */}
      <rect x="30" y="90" width="25" height="44" fill={COR.junta} />
      {tijolos}
      {/* a parede pintada de cima, com um quadro */}
      <rect x="78" y="42" width="28" height="44" fill={luz("pintar", COR.tinta)} />
      <rect x="85" y="52" width="14" height="11" fill="#F8F4EC" stroke="currentColor" strokeWidth="1" />
      <path d="M87 61 l4 -5 l3 3 l2 -2 l2 4" stroke="currentColor" strokeWidth="0.8" fill="none" />
      {/* a laje entre os pisos */}
      <rect x="30" y="86" width="120" height="4" fill="currentColor" opacity="0.55" />
      {/* o chão de uma sala (ladrilhos) */}
      {Array.from({ length: 6 }, (_, i) => (
        <rect key={i} x={84 + i * 5} y={126 + (i % 2) * 4} width="5" height="4" fill={luz("salas", i % 2 ? COR.madeira : COR.ladrilho)} />
      ))}
      {Array.from({ length: 6 }, (_, i) => (
        <rect key={`b${i}`} x={84 + i * 5} y={126 + ((i + 1) % 2) * 4} width="5" height="4" fill={luz("salas", (i + 1) % 2 ? COR.madeira : COR.ladrilho)} opacity="0.85" />
      ))}
      <rect x="88" y="98" width="22" height="16" fill="none" stroke={luz("salas", "currentColor")} strokeWidth="1" strokeDasharray="2 2" opacity="0.7" />
      <path d="M92 106 h14 M99 101 v10" stroke={luz("salas", "currentColor")} strokeWidth="0.8" opacity="0.7" />
      {/* o chão de baixo (madeira) */}
      <rect x="55" y="130" width="29" height="4" fill={COR.madeira} />
      <rect x="114" y="130" width="29" height="4" fill={COR.madeira} />
      {/* as paredes de fora */}
      <rect x="26" y="40" width="4" height="95" fill="currentColor" opacity="0.7" />
      <rect x="150" y="40" width="4" height="95" fill="currentColor" opacity="0.7" />
      {/* o telhado */}
      <polygon points="18,42 88,6 158,42" fill={luz("telhado", COR.telha)} stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M40 31 h96 M60 21 h56" stroke="#00000022" strokeWidth="1.5" />
      {/* a janela de cima */}
      <rect x="40" y="50" width="28" height="24" fill={luz("janelas", COR.vidro)} stroke="currentColor" strokeWidth="1.4" />
      <path d="M54 50 v24 M40 62 h28" stroke="currentColor" strokeWidth="1" />
      <rect x="38" y="74" width="32" height="2.5" fill="currentColor" opacity="0.6" />
      {/* o sofá de cima e um candeeiro */}
      <rect x="110" y="72" width="34" height="9" rx="2" fill={luz("objetos", COR.sofa)} />
      <rect x="110" y="64" width="34" height="9" rx="2" fill={luz("objetos", COR.sofa)} opacity="0.8" />
      <rect x="112" y="81" width="3" height="5" fill="currentColor" /><rect x="139" y="81" width="3" height="5" fill="currentColor" />
      <path d="M146 86 v-26 M141 60 h10 l-2 -6 h-6 z" stroke="currentColor" strokeWidth="1" fill={luz("objetos", "#F2D38A")} />
      {/* a porta de baixo */}
      <rect x="61" y="100" width="18" height="30" fill={luz("portas", COR.porta)} stroke="currentColor" strokeWidth="1.3" />
      <rect x="64" y="104" width="12" height="9" fill="none" stroke="currentColor" strokeWidth="0.6" opacity="0.6" />
      <circle cx="75" cy="117" r="1.3" fill="currentColor" />
      {/* as escadas */}
      <path d="M116 134 v-8 h7 v-7 h7 v-7 h7 v-7 h7 v-7 h6 v36 z" fill={luz("escadas", COR.degrau)} stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

export interface PainelConstrucaoProps {
  papel: Papel;
  ferramenta: Ferramenta;
  /** As ferramentas que este papel tem (as partes das outras não se acendem nem se tocam). */
  ferramentas: readonly Ferramenta[];
  acesa: ParteCorte | null;
  aoParte: (p: ParteCorte) => void;
  aoFerramenta: (f: Ferramenta) => void;
  /** O título do conteúdo (o que o painel está a mostrar). */
  titulo: string;
  children: ReactNode;
}

/** O painel de construção (em baixo, por toda a largura): ferramentas, edifício em corte e o conteúdo do momento. */
export function PainelConstrucao({ papel, ferramenta, ferramentas, acesa, aoParte, aoFerramenta, titulo, children }: PainelConstrucaoProps) {
  const [paira, setPaira] = useState<ParteCorte | null>(null);
  const partes = PARTES.filter((p) => ferramentas.includes(p.ferramenta === "janela" ? "porta" : p.ferramenta) && (p.id !== "telhado" || papel === "equipa"));
  const nomeAceso = PARTES.find((p) => p.id === (paira ?? acesa))?.nome;
  return (
    <section data-construtor-painel="" aria-label="Painel de construção" className="construtor-entra flex h-[17rem] shrink-0 border-t border-border bg-card">
      {/* as ferramentas de sempre */}
      <div className="flex shrink-0 flex-col gap-1.5 border-r border-border p-2" role="group" aria-label="Ferramentas">
        {([["mao", "Mão: escolher e arrastar", Hand], ["apagar", "Apagar", Hammer]] as const).filter(([f]) => ferramentas.includes(f)).map(([f, nome, Icone]) => (
          <button
            key={f} type="button" aria-pressed={ferramenta === f} aria-label={nome} title={nome} data-ferramenta={f} onClick={() => aoFerramenta(f)}
            className={cn("grid h-12 w-12 place-items-center border transition-colors motion-reduce:transition-none", foco, ferramenta === f ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:border-foreground")}
          >
            <Icone className="h-5 w-5" aria-hidden="true" />
          </button>
        ))}
      </div>
      {/* o edifício em corte */}
      <div className="relative flex w-[20rem] shrink-0 flex-col justify-center border-r border-border p-2">
        <div className="relative aspect-[4/3] w-full text-foreground/70" onPointerLeave={() => setPaira(null)}>
          <DesenhoCorte acesa={acesa} paira={paira} />
          <div className="absolute inset-0" role="group" aria-label="O que construir">
            {partes.map((p) => {
              const [x, y, w, h] = p.caixa;
              return (
                <button
                  key={p.id} type="button" aria-pressed={acesa === p.id} aria-label={p.nome} title={p.nome}
                  onPointerEnter={() => setPaira(p.id)} onFocus={() => setPaira(p.id)} onBlur={() => setPaira(null)} onClick={() => aoParte(p.id)}
                  className={cn("absolute cursor-pointer", foco)}
                  style={{ left: `${(x / 200) * 100}%`, top: `${(y / 150) * 100}%`, width: `${(w / 200) * 100}%`, height: `${(h / 150) * 100}%` }}
                />
              );
            })}
          </div>
        </div>
        <p className="mt-1 truncate text-center text-xs font-semibold" aria-hidden="true">{nomeAceso ?? (papel === "equipa" ? "Toque numa parte do edifício" : "Toque nos móveis ou lá fora")}</p>
      </div>
      {/* o conteúdo */}
      <div className="flex min-w-0 flex-1 flex-col">
        <p className={cn(rotulo, "border-b border-border px-3 py-1.5 text-[11px]")}>{titulo}</p>
        <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      </div>
    </section>
  );
}

/** Um cartão grande do painel (um estilo de porta, uma ferramenta, uma sala pronta): desenho em cima, nome em baixo. */
export function CartaoPainel({ nome, sub, ativo = false, onClick, children }: { nome: string; sub?: string; ativo?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button" aria-pressed={ativo} onClick={onClick}
      className={cn("flex w-[6.5rem] shrink-0 flex-col items-center gap-1 border bg-background p-2 text-center transition-transform active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100", foco, ativo ? "border-primary ring-2 ring-primary" : "border-border hover:border-foreground")}
    >
      <span className="grid h-14 w-14 place-items-center" aria-hidden="true">{children}</span>
      <span className="line-clamp-2 text-[11px] font-semibold leading-tight">{nome}</span>
      {sub ? <span className="text-[10px] leading-tight text-muted-foreground">{sub}</span> : null}
    </button>
  );
}

/** O desenho de uma porta (para os cartões dos estilos). */
export function DesenhoPorta({ cor, vidro = false }: { cor: string; vidro?: boolean }) {
  return (
    <svg viewBox="0 0 40 56" className="h-14 w-10">
      <rect x="2" y="2" width="36" height="52" fill="#F3EDE0" stroke="currentColor" strokeWidth="1.5" />
      <rect x="6" y="5" width="28" height="49" fill={cor} stroke={vidro ? "#4A4F59" : "none"} strokeWidth={vidro ? 3 : 0} opacity={vidro ? 0.85 : 1} />
      <circle cx="29" cy="31" r="1.8" fill="#4A4F59" />
    </svg>
  );
}

/** O desenho de uma janela (para os cartões dos estilos). */
export function DesenhoJanela({ cor, quadricula = false }: { cor: string; quadricula?: boolean }) {
  return (
    <svg viewBox="0 0 56 48" className="h-12 w-14">
      <rect x="3" y="3" width="50" height="42" fill="#A8D4F2" stroke={cor} strokeWidth="5" />
      <path d="M28 3 v42" stroke={cor} strokeWidth="3" />
      {quadricula ? <path d="M3 17 h50 M3 31 h50 M15 3 v42 M41 3 v42" stroke={cor} strokeWidth="2" /> : null}
      <rect x="3" y="3" width="50" height="42" fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}
