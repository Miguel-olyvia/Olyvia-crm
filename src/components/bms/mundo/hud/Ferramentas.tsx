// BMG Services, o Mundo: a barra das ferramentas e os painéis de cada uma (salas e paredes, portas e janelas, pintura, telhado).
import type { ComponentType } from "react";
import { AppWindow, Armchair, BrickWall, DoorOpen, Eraser, Fan, Hand, Paintbrush, Square } from "lucide-react";
import { cn } from "@/lib/utils";
import { CHAOS, FORMAS_TELHADO, PADROES, TELHAS, TINTAS, corDoAcabamento, corDoChao, ePadrao, partesDoAcab, type IdAcab, type IdChao, type IdChaoBase, type IdPadrao, type TelhadoC } from "../../tresd/regrasConstrucao";
import type { Papel } from "../../tresd/regrasConstrutor";
import { SALAS_PRONTAS } from "../../tresd/regrasSalasProntas";
import { ESTILOS_JANELA, ESTILOS_PORTA } from "../../tresd/regrasVariantes";
import { Amostra, Escolha, FACE, FOCO, Mini, OutraCor, Painel } from "./base";

export type Ferr = "mao" | "salas" | "vaos" | "objetos" | "equipamento" | "escadas" | "pintar" | "apagar";
const IconeEscada = ({ className }: { className?: string }) => <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M3 20h5v-5h5v-5h5V5h3" /></svg>;
export const FERRAMENTAS: Record<Ferr, { nome: string; icone: ComponentType<{ className?: string }>; de: readonly Papel[] }> = {
  mao: { nome: "Mão", icone: Hand, de: ["equipa", "cliente"] },
  salas: { nome: "Salas", icone: Square, de: ["equipa"] },
  vaos: { nome: "Portas", icone: DoorOpen, de: ["equipa"] },
  escadas: { nome: "Escadas", icone: IconeEscada, de: ["equipa"] },
  objetos: { nome: "Mobília", icone: Armchair, de: ["equipa", "cliente"] },
  pintar: { nome: "Pintar", icone: Paintbrush, de: ["equipa"] },
  equipamento: { nome: "Equipar", icone: Fan, de: ["equipa", "cliente"] },
  apagar: { nome: "Apagar", icone: Eraser, de: ["equipa", "cliente"] },
};
export const ferramentasDe = (p: Papel): Ferr[] => (Object.keys(FERRAMENTAS) as Ferr[]).filter((f) => FERRAMENTAS[f].de.includes(p));

export function Barra({ lista, ligada, aoEscolher }: { lista: readonly Ferr[]; ligada: Ferr; aoEscolher: (f: Ferr) => void }) {
  return (
    <div role="toolbar" aria-label="Ferramentas" className={cn("pointer-events-auto flex w-full max-w-[640px] gap-0.5 p-1 max-sm:gap-0 max-sm:px-0.5 max-sm:rounded-b-none sm:w-auto", FACE)}>
      {lista.map((f, i) => { const { nome, icone: I } = FERRAMENTAS[f], on = f === ligada; return (
        <button key={f} type="button" aria-pressed={on} title={`${nome} (${i + 1})`} data-ferramenta={f} onClick={() => aoEscolher(f)} className={cn("relative flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-[1.25rem] transition-colors active:scale-95 sm:w-[72px] sm:flex-none", on ? "bg-primary text-primary-foreground" : "hover:bg-foreground/[0.07]", FOCO)}>
          <I className="h-5 w-5" /><span className="max-w-full truncate text-xs leading-none max-sm:text-[11px] max-sm:tracking-tight">{nome}</span>
        </button>
      ); })}
    </div>
  );
}

const listras = (a: string, b: string, g = 90, p = 8) => `repeating-linear-gradient(${g}deg, ${a} 0 ${p - 1}px, ${b} ${p - 1}px ${p}px)`;
/** Como se vê cada acabamento numa amostra. */
export const fundoDoAcab = (id: IdAcab): string => {
  const c = corDoAcabamento(id);
  switch (partesDoAcab(id).base) {
    case "tijolo": return `${listras("transparent", "#e9d9c8", 0, 9)}, ${listras(c, "#e9d9c8", 90, 18)}`;
    case "madeira": return listras(c, "#6b4a2a55", 90, 10);
    case "riscas": return `repeating-linear-gradient(90deg, ${c} 0 7px, #ffffffcc 7px 14px)`;
    case "metro": return `${listras("transparent", "#00000022", 0, 9)}, ${listras(c, "#00000022", 90, 18)}`;
    case "azulejo": case "azulejo_pt": return `${listras("transparent", "#ffffffcc", 0, 11)}, ${listras(c, "#ffffffcc", 90, 11)}`;
    case "marmore": return `linear-gradient(115deg, ${c} 40%, #cfcac0 42%, ${c} 46%, ${c} 70%, #d8d3c9 72%, ${c} 75%)`;
    case "pedra": return `${listras("transparent", "#00000022", 0, 14)}, ${listras(c, "#00000022", 90, 22)}`;
    case "flores": return `radial-gradient(circle at 25% 35%, #fff 0 3px, transparent 4px) 0 0/16px 16px, ${c}`;
    default: return c;
  }
};
export const fundoDoChao = (id: IdChao): string => { const c = corDoChao(id), b = partesDoAcab(id).base; if (b === "xadrez") return `repeating-conic-gradient(${c} 0 25%, #EDE8DE 0 50%) 0 0/22px 22px`; if (b === "hidraulico") return `radial-gradient(circle, ${c} 0 3px, transparent 4px) 0 0/16px 16px, radial-gradient(circle at 0 0, ${c} 0 4px, transparent 5px) 0 0/16px 16px, #E6DFD0`; if (b === "tabuas") return listras(c, "#00000033", 0, 11); return b === "madeira" ? listras(c, "#00000026", 90, 9) : b === "mosaico" || b === "azulejo" || b === "granito" ? `${listras("transparent", "#ffffffaa", 0, 13)}, ${listras(c, "#ffffffaa", 90, 13)}` : c; };

const GRELHA = "grid grid-cols-[repeat(auto-fill,minmax(66px,1fr))] gap-x-2 gap-y-3 px-4 pb-4";
const Sub = ({ children }: { children: string }) => <h3 className="px-4 pb-2 pt-4 text-sm font-semibold">{children}</h3>;
export function Chaos({ valor, aoMudar }: { valor: IdChao | null; aoMudar: (c: IdChao) => void }) {
  const v = partesDoAcab(valor ?? "mosaico");
  return <div className={GRELHA}><OutraCor cor={corDoChao(valor ?? "mosaico").toLowerCase()} ligado={!!v.cor} aoMudar={(h) => aoMudar(`${v.base as IdChaoBase}${h}`)} />{CHAOS.map((c) => <Amostra key={c.id} nome={c.nome} fundo={fundoDoChao(c.id)} ligado={valor != null && c.id === v.base} aoClicar={() => aoMudar(c.id)} />)}</div>;
}
export function Acabamentos({ valor, presos, aoMudar }: { valor: IdAcab | null; presos: ReadonlyMap<string, string>; aoMudar: (c: IdAcab) => void }) {
  // com um padrão escolhido, a outra cor é a dele; senão é uma tinta
  const v = partesDoAcab(valor ?? "branco");
  return <div className={GRELHA}><OutraCor cor={corDoAcabamento(valor).toLowerCase()} ligado={!!v.cor} aoMudar={(h) => aoMudar(ePadrao(valor) ? `${v.base as IdPadrao}${h}` : h)} />{[...TINTAS, ...PADROES].map((c) => <Amostra key={c.id} nome={c.nome} fundo={fundoDoAcab(c.id)} ligado={valor != null && c.id === v.base} preso={presos.get(c.id)} aoClicar={() => aoMudar(c.id)} />)}</div>;
}

const RETRATO: Record<string, string> = { copa: "frigorifico", estar: "sofa" };
/** As salas prontas: o retrato é a peça principal de cada uma. */
export function SalasProntas({ escolhida, comVazia, aoEscolher }: { escolhida: string | null | undefined; comVazia?: boolean; aoEscolher: (id: string | null) => void }) {
  const l = [...(comVazia ? [{ id: null as string | null, nome: "Vazia", peca: "" }] : []), ...SALAS_PRONTAS.map((s) => ({ id: s.id as string | null, nome: s.nome, peca: RETRATO[s.id] ?? s.itens[0]?.modelo ?? "" }))];
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] px-2">
      {l.map((s) => (
        <li key={s.id ?? "vazia"} className="p-0.5"><button type="button" aria-pressed={escolhida === undefined ? undefined : s.id === escolhida} onClick={() => aoEscolher(s.id)} className={cn("flex h-full w-full flex-col items-center gap-1 rounded-2xl px-1 pb-2 pt-1 text-center transition-colors", escolhida !== undefined && s.id === escolhida ? "bg-primary/10 shadow-[inset_0_0_0_2px_hsl(var(--primary))]" : "hover:bg-foreground/[0.05]", FOCO)}>
          {s.id ? <Mini modelo={s.peca} className="h-16 w-16" /> : <span aria-hidden="true" className="grid h-16 w-16 place-items-center"><span className="h-9 w-11 rounded-xl border-2 border-dashed border-foreground/40" /></span>}<span className="text-xs leading-tight">{s.nome}</span></button></li>
      ))}
    </ul>
  );
}

export function PainelSalas({ traco, pronta, folha, aoTraco, aoPronta, aoFechar }: { traco: "sala" | "parede"; pronta: string | null; folha: boolean; aoTraco: (t: "sala" | "parede") => void; aoPronta: (p: string | null) => void; aoFechar: () => void }) {
  return (
    <Painel titulo="Desenhar" folha={folha} aoFechar={aoFechar}>
      <Escolha rotulo="O que desenhar" valor={traco} opcoes={[{ id: "sala", nome: "Sala" }, { id: "parede", nome: "Parede" }]} aoMudar={aoTraco} className="mx-3 mb-2" />
      {traco === "sala" ? <><p className="px-4 py-3 text-sm text-muted-foreground">Escolha o tipo e arraste no chão: a sala nasce já mobilada.</p><SalasProntas comVazia escolhida={pronta} aoEscolher={aoPronta} /></> : <p className="flex gap-3 px-4 py-4 text-sm text-muted-foreground"><BrickWall className="h-5 w-5 shrink-0" aria-hidden="true" />Arraste para traçar uma parede. Quando as paredes fecham um retângulo, nasce uma sala.</p>}
    </Painel>
  );
}

export function PainelVaos({ tipo, estilo, folha, aoMudar, aoFechar }: { tipo: "porta" | "janela"; estilo: string; folha: boolean; aoMudar: (t: "porta" | "janela", e: string) => void; aoFechar: () => void }) {
  const bloco = (t: "porta" | "janela", l: readonly { id: string; nome: string; cor: string }[]) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(70px,1fr))] gap-2 px-4 pb-4">{l.map((e) => { const on = t === tipo && e.id === estilo; return (
      <button key={e.id} type="button" aria-pressed={on} onClick={() => aoMudar(t, e.id)} className={cn("flex flex-col items-center gap-1.5 rounded-2xl pb-2 pt-2 text-xs", on ? "bg-primary/10 font-semibold shadow-[inset_0_0_0_2px_hsl(var(--primary))]" : "text-muted-foreground hover:bg-foreground/[0.05]", FOCO)}>
        {t === "porta" ? <span aria-hidden="true" className="relative h-14 w-8 rounded-t-lg border border-foreground/30" style={{ background: e.id === "vidro" ? "#cfe3ea" : e.id === "aberta" ? "transparent" : e.cor }}>{e.id === "aberta" ? null : <span className="absolute right-1 top-1/2 h-1 w-1 rounded-full bg-foreground/60" />}</span>
          : <span aria-hidden="true" className="my-2 grid h-10 w-12 grid-cols-2 gap-[3px] rounded-md border-[3px] p-0" style={{ borderColor: e.cor === "#FFFFFF" ? "#d8d2c6" : e.cor, background: e.cor }}>{(e.id === "quadricula" ? [1, 2, 3, 4] : [1, 2]).map((i) => <span key={i} className="bg-[#cfe3ea]" />)}</span>}{e.nome}
      </button>
    ); })}</div>
  );
  return <Painel titulo="Portas e janelas" folha={folha} aoFechar={aoFechar}><p className="flex items-center gap-2 px-4 pt-3 text-sm text-muted-foreground"><AppWindow className="h-4 w-4 shrink-0" aria-hidden="true" />Escolha uma e toque numa parede.</p><Sub>Portas</Sub>{bloco("porta", ESTILOS_PORTA)}<Sub>Janelas</Sub>{bloco("janela", ESTILOS_JANELA)}</Painel>;
}

export type OndePinta = "paredes" | "chao" | "fora" | "telhado";
export function PainelPintar({ onde, acab, chao, fachada, telhado, presos, telhasPresas, folha, aoOnde, aoAcab, aoChao, aoFachada, aoTelhado, aoFechar }: {
  onde: OndePinta; acab: IdAcab; chao: IdChao; fachada: IdAcab | null; telhado: TelhadoC; presos: ReadonlyMap<string, string>; telhasPresas: ReadonlyMap<string, string>; folha: boolean;
  aoOnde: (o: OndePinta) => void; aoAcab: (a: IdAcab) => void; aoChao: (c: IdChao) => void; aoFachada: (a: IdAcab) => void; aoTelhado: (t: TelhadoC) => void; aoFechar: () => void;
}) {
  return (
    <Painel titulo="Pintar" folha={folha} aoFechar={aoFechar}>
      <Escolha rotulo="O que pintar" valor={onde} opcoes={[{ id: "paredes", nome: "Paredes" }, { id: "chao", nome: "Chão" }, { id: "fora", nome: "Fachada" }, { id: "telhado", nome: "Telhado" }]} aoMudar={aoOnde} className="mb-4 mx-3 my-2" />
      {onde === "paredes" ? <Acabamentos valor={acab} presos={presos} aoMudar={aoAcab} /> : onde === "chao" ? <Chaos valor={chao} aoMudar={aoChao} /> : onde === "fora" ? <Acabamentos valor={fachada} presos={presos} aoMudar={aoFachada} /> : (
        <><Escolha rotulo="Forma do telhado" valor={telhado.forma} opcoes={FORMAS_TELHADO} aoMudar={(forma) => aoTelhado({ ...telhado, forma })} className="mx-4 mb-4" /><div className={GRELHA}>{TELHAS.map((t) => <Amostra key={t.id} nome={t.nome} fundo={listras(t.cor, "#0000002b", 90, 7)} ligado={t.id === telhado.cor} preso={telhasPresas.get(t.id)} aoClicar={() => aoTelhado({ ...telhado, cor: t.id })} />)}</div></>
      )}
    </Painel>
  );
}
