// BMG-Services (16/12): os campos da ficha da lead com edição direta. O valor aparece como texto; ao clicar ou focar fica editável
// e grava sozinho (autoGravar). Escolhas visíveis: chips até ~6 opções, combobox com pesquisa acima disso, sim/não em segmento
// (o «por responder» continua a existir), números em stepper. Quem só pode ver recebe texto simples, sem affordance de edição.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronsUpDown, Minus, Pencil, Plus, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { fData } from "../pecas";
import { useCampoAuto } from "./autoGravar";
import { num } from "./pecasLead";

export type Gravar<T> = (novo: T, anterior: T) => Promise<void>;

interface BaseCampo {
  rotulo: string;
  /** Pode editar este campo (permissão e estado da lead). Sem isto, texto simples. */
  pode: boolean;
  obrigatorio?: boolean;
  ajuda?: ReactNode;
  /** O destino dos atalhos «Para avançar falta» (data-alvo). */
  alvo?: string;
  className?: string;
}

export type Opcao = string | { v: string; l: string; icone?: LucideIcon };
const ov = (o: Opcao) => (typeof o === "string" ? o : o.v);
const ol = (o: Opcao) => (typeof o === "string" ? o : o.l);

/** O rótulo de cima (pequeno, discreto) e a ajuda de baixo. */
function Moldura({ id, rotulo, obrigatorio, ajuda, idAjuda, erro, children, className, comoLegenda }: {
  id?: string; rotulo: string; obrigatorio?: boolean; ajuda?: ReactNode; idAjuda?: string; erro?: string | null; children: ReactNode; className?: string;
  comoLegenda?: boolean;
}) {
  const r = <>{rotulo}{obrigatorio ? <span className="text-destructive" aria-hidden="true"> *</span> : null}</>;
  return (
    <div className={cn("bmg-fl-campo", className)}>
      {comoLegenda ? <span id={id} className="bmg-fl-rot">{r}</span> : <label htmlFor={id} className="bmg-fl-rot">{r}</label>}
      {children}
      {erro ? <p className="text-xs font-medium text-destructive" role="alert">{erro}</p> : null}
      {ajuda ? <p id={idAjuda} className="text-xs text-muted-foreground">{ajuda}</p> : null}
    </div>
  );
}

/** O valor só de leitura (quem só pode ver). */
export function Leitura({ rotulo, children, className, alvo }: { rotulo: string; children: ReactNode; className?: string; alvo?: string }) {
  const id = useId();
  return (
    <div className={cn("bmg-fl-campo", className)} data-alvo={alvo} tabIndex={alvo ? -1 : undefined}>
      <span id={id} className="bmg-fl-rot">{rotulo}</span>
      <p aria-labelledby={id} className="bmg-fl-ler">{children}</p>
    </div>
  );
}

const vazioLer = (v: string) => (v.trim() ? v : <span className="text-muted-foreground">—</span>);

/* ------------------------------------------------------------------ texto, email, telefone, área, data ------------------------------------------------------------------ */

export function TextoAuto({ rotulo, pode, obrigatorio, ajuda, alvo, className, servidor, gravar, tipo = "texto", vazio }: BaseCampo & {
  servidor: string;
  gravar: Gravar<string>;
  tipo?: "texto" | "email" | "tel" | "area" | "data";
  vazio?: string;
}) {
  const id = useId();
  const idAjuda = ajuda ? `${id}-ajuda` : undefined;
  const c = useCampoAuto<string>({ servidor, gravar, valido: obrigatorio ? (v) => !!v.trim() : undefined, atraso: tipo === "data" ? 0 : 600 });
  if (!pode) {
    return <Leitura rotulo={rotulo} className={className} alvo={alvo}>{tipo === "data" ? (servidor ? fData(servidor) : vazioLer("")) : vazioLer(servidor)}</Leitura>;
  }
  const comum = {
    id, value: c.valor, required: obrigatorio, "aria-describedby": idAjuda, "aria-invalid": c.invalido || undefined, "data-alvo": alvo,
    onBlur: c.sair, placeholder: vazio ?? (obrigatorio ? "Obrigatório: escreva aqui" : "Adicionar…"),
  };
  return (
    <Moldura id={id} rotulo={rotulo} obrigatorio={obrigatorio} ajuda={ajuda} idAjuda={idAjuda} className={className}
      erro={c.invalido ? "Este campo é obrigatório: o valor anterior fica guardado." : null}>
      <div className="bmg-fl-ed">
        {tipo === "area" ? (
          <textarea {...comum} rows={Math.min(8, Math.max(2, c.valor.split("\n").length))} className="bmg-fl-in bmg-fl-area"
            onChange={(e) => c.mudar(e.target.value)} />
        ) : (
          <input {...comum} className="bmg-fl-in"
            type={tipo === "data" ? "date" : tipo === "email" ? "email" : tipo === "tel" ? "tel" : "text"}
            inputMode={tipo === "tel" ? "tel" : tipo === "email" ? "email" : undefined}
            onChange={(e) => c.mudar(e.target.value, tipo === "data")} />
        )}
        <Pencil className="bmg-fl-lapis" aria-hidden="true" />
      </div>
    </Moldura>
  );
}

/* ------------------------------------------------------------------ escolhas: chips e combobox ------------------------------------------------------------------ */

/** Chips (até ~6 opções). `limpavel`: clicar na escolhida volta a «por escolher». */
export function ChipsAuto({ rotulo, pode, obrigatorio, ajuda, alvo, className, servidor, gravar, opcoes, limpavel = false, rotuloVazio = "Por escolher" }: BaseCampo & {
  servidor: string; gravar: Gravar<string>; opcoes: readonly Opcao[]; limpavel?: boolean; rotuloVazio?: string;
}) {
  const id = useId();
  const c = useCampoAuto<string>({ servidor, gravar });
  if (!pode) {
    const o = opcoes.find((x) => ov(x) === servidor);
    return <Leitura rotulo={rotulo} className={className} alvo={alvo}>{o ? ol(o) : servidor || <span className="text-muted-foreground">{rotuloVazio}</span>}</Leitura>;
  }
  return (
    <Moldura id={id} rotulo={rotulo} obrigatorio={obrigatorio} ajuda={ajuda} className={className} comoLegenda>
      <div role="group" aria-labelledby={id} className="bmg-fl-chips">
        {opcoes.map((o, k) => {
          const on = c.valor === ov(o);
          const I = typeof o === "string" ? null : o.icone;
          return (
            <button key={ov(o)} type="button" className="bmg-fl-chip" aria-pressed={on} data-alvo={k === 0 ? alvo : undefined}
              onClick={() => { if (on && !limpavel) return; c.mudar(on ? "" : ov(o), true); }}>
              {on ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : I ? <I className="h-3.5 w-3.5" aria-hidden="true" /> : null}
              {ol(o)}
            </button>
          );
        })}
      </div>
    </Moldura>
  );
}

/** Combobox com pesquisa (mais de ~6 opções). Dentro de um Dialog, passe `modal` (senão o foco do diálogo fecha o Popover). */
export function ComboAuto({ rotulo, pode, obrigatorio, ajuda, alvo, className, servidor, gravar, opcoes, limpavel = true, rotuloVazio = "Por escolher", modal = false }: BaseCampo & {
  servidor: string; gravar: Gravar<string>; opcoes: readonly Opcao[]; limpavel?: boolean; rotuloVazio?: string; modal?: boolean;
}) {
  const id = useId();
  const [aberto, setAberto] = useState(false);
  const c = useCampoAuto<string>({ servidor, gravar });
  const atual = opcoes.find((x) => ov(x) === c.valor);
  if (!pode) return <Leitura rotulo={rotulo} className={className} alvo={alvo}>{atual ? ol(atual) : servidor || <span className="text-muted-foreground">{rotuloVazio}</span>}</Leitura>;
  return (
    <Moldura id={id} rotulo={rotulo} obrigatorio={obrigatorio} ajuda={ajuda} className={className}>
      <Popover open={aberto} onOpenChange={setAberto} modal={modal}>
        <PopoverTrigger asChild>
          <button id={id} type="button" role="combobox" aria-expanded={aberto} aria-haspopup="listbox" data-alvo={alvo} className="bmg-fl-in bmg-fl-combo">
            <span className={cn("truncate", !atual && "text-muted-foreground")}>{atual ? ol(atual) : rotuloVazio}</span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-[min(320px,90vw)] p-0" align="start">
          <Command>
            <CommandInput placeholder={`Procurar ${rotulo.toLocaleLowerCase("pt")}…`} />
            <CommandList>
              <CommandEmpty>Sem resultados.</CommandEmpty>
              <CommandGroup>
                {limpavel && c.valor ? (
                  <CommandItem value="__limpar__" onSelect={() => { c.mudar("", true); setAberto(false); }}>
                    <X className="mr-2 h-4 w-4" aria-hidden="true" />{rotuloVazio}
                  </CommandItem>
                ) : null}
                {opcoes.map((o) => (
                  <CommandItem key={ov(o)} value={ol(o)} onSelect={() => { c.mudar(ov(o), true); setAberto(false); }}>
                    <Check className={cn("mr-2 h-4 w-4", c.valor === ov(o) ? "opacity-100" : "opacity-0")} aria-hidden="true" />{ol(o)}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </Moldura>
  );
}

/* ------------------------------------------------------------------ sim / não (com «por responder») ------------------------------------------------------------------ */

/** Sim/Não em segmento: nenhum carregado = por responder; clicar no escolhido volta a «por responder». */
export function SimNaoAuto({ rotulo, pode, ajuda, alvo, className, servidor, gravar, sim = "Sim", nao = "Não", valores = ["sim", "nao"] as const }: BaseCampo & {
  servidor: string; gravar: Gravar<string>; sim?: string; nao?: string; valores?: readonly [string, string];
}) {
  const id = useId();
  const c = useCampoAuto<string>({ servidor, gravar });
  if (!pode) {
    return <Leitura rotulo={rotulo} className={className} alvo={alvo}>{servidor === valores[0] ? sim : servidor === valores[1] ? nao : <span className="text-muted-foreground">Por responder</span>}</Leitura>;
  }
  return (
    <Moldura id={id} rotulo={rotulo} ajuda={ajuda} className={className} comoLegenda>
      <SimNao rotuloId={id} valor={c.valor} valores={valores} sim={sim} nao={nao} alvo={alvo} aoMudar={(v) => c.mudar(v, true)} />
    </Moldura>
  );
}

/** O segmento sim/não puro (sem gravação), para os cartões ICP/SQL e as linhas da manutenção. */
export function SimNao({ valor, aoMudar, valores = ["sim", "nao"], sim = "Sim", nao = "Não", rotuloId, rotulo, alvo, desativado, grande }: {
  valor: string; aoMudar: (v: string) => void; valores?: readonly [string, string]; sim?: string; nao?: string; rotuloId?: string; rotulo?: string;
  alvo?: string; desativado?: boolean; grande?: boolean;
}) {
  return (
    <div role="group" aria-labelledby={rotuloId} aria-label={rotulo} className={cn("bmg-fl-sn", grande && "grande")}>
      {([[valores[0], sim, "s"], [valores[1], nao, "n"]] as const).map(([v, l, t], k) => (
        <button key={v} type="button" className={cn("bmg-fl-sn-b", t)} aria-pressed={valor === v} disabled={desativado} data-alvo={k === 0 ? alvo : undefined}
          onClick={() => aoMudar(valor === v ? "" : v)}>
          {valor === v ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}{l}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ números em stepper ------------------------------------------------------------------ */

const fNum = (n: number) => String(n).replace(".", ",");

/** O stepper puro: − [número] +. Aceita vírgula. */
export function Stepper({ valor, aoMudar, aoSair, min = 0, max, passo = 1, rotulo, id, alvo, sufixo, invalido }: {
  valor: string; aoMudar: (v: string) => void; aoSair?: () => void; min?: number; max?: number; passo?: number; rotulo: string; id?: string; alvo?: string;
  sufixo?: string; invalido?: boolean;
}) {
  const n = num(valor);
  const passar = (d: number) => {
    const base = n ?? (d > 0 ? min - passo : min);
    let v = Math.round((base + d * passo) * 100) / 100;
    if (v < min) v = min;
    if (max != null && v > max) v = max;
    aoMudar(fNum(v));
  };
  return (
    <div className={cn("bmg-fl-step", invalido && "invalido")}>
      <button type="button" aria-label={`Menos: ${rotulo}`} disabled={n != null && n <= min} onClick={() => passar(-1)}><Minus className="h-4 w-4" aria-hidden="true" /></button>
      <input id={id} type="text" inputMode="decimal" value={valor} aria-label={id ? undefined : rotulo} aria-invalid={invalido || undefined} data-alvo={alvo}
        placeholder="—" onChange={(e) => aoMudar(e.target.value)} onBlur={aoSair}
        onKeyDown={(e) => { if (e.key === "ArrowUp") { e.preventDefault(); passar(1); } else if (e.key === "ArrowDown") { e.preventDefault(); passar(-1); } }} />
      {sufixo ? <span className="bmg-fl-step-suf" aria-hidden="true">{sufixo}</span> : null}
      <button type="button" aria-label={`Mais: ${rotulo}`} disabled={n != null && max != null && n >= max} onClick={() => passar(1)}><Plus className="h-4 w-4" aria-hidden="true" /></button>
    </div>
  );
}

export function NumeroAuto({ rotulo, pode, ajuda, alvo, className, servidor, gravar, min = 0, max, passo = 1, sufixo }: BaseCampo & {
  servidor: string; gravar: Gravar<string>; min?: number; max?: number; passo?: number; sufixo?: string;
}) {
  const id = useId();
  const valido = (v: string) => { if (!v.trim()) return true; const n = num(v); return n != null && n >= min && (max == null || n <= max); };
  const c = useCampoAuto<string>({ servidor, gravar, valido });
  if (!pode) return <Leitura rotulo={rotulo} className={className} alvo={alvo}>{servidor ? <span className="bmg-num">{fNum(Number(servidor))}{sufixo ? ` ${sufixo}` : ""}</span> : vazioLer("")}</Leitura>;
  return (
    <Moldura id={id} rotulo={rotulo} ajuda={ajuda} className={className}
      erro={c.invalido ? `Entre ${min}${max != null ? ` e ${max}` : " ou mais"}.` : null}>
      <Stepper id={id} rotulo={rotulo} valor={c.valor} aoMudar={(v) => c.mudar(v)} aoSair={c.sair} min={min} max={max} passo={passo} alvo={alvo} sufixo={sufixo} invalido={c.invalido} />
    </Moldura>
  );
}

/* ------------------------------------------------------------------ foco num destino ------------------------------------------------------------------ */

/** Leva o foco ao elemento com data-alvo (depois de o separador abrir) e dá-lhe um brilho curto. */
export function focarAlvo(alvo: string, tentativas = 8) {
  const el = document.querySelector<HTMLElement>(`[data-alvo="${alvo}"]`);
  if (!el) {
    if (tentativas > 0) requestAnimationFrame(() => focarAlvo(alvo, tentativas - 1));
    return;
  }
  const reduzir = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView?.({ behavior: reduzir ? "auto" : "smooth", block: "center" });
  el.focus({ preventScroll: true });
  const alvoBrilho = el.closest<HTMLElement>(".bmg-fl-campo, .bmg-fl-cartao, section") ?? el;
  alvoBrilho.classList.add("bmg-fl-brilho");
  setTimeout(() => alvoBrilho.classList.remove("bmg-fl-brilho"), 1400);
}

/** Um número que anima até ao valor novo (respeita prefers-reduced-motion). Na primeira pintura mostra logo o valor. */
export function useNumeroAnimado(alvo: number, ms = 520): number {
  const [v, setV] = useState(alvo);
  const vRef = useRef(alvo);
  vRef.current = v;
  useEffect(() => {
    const reduzir = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const origem = vRef.current;
    if (origem === alvo) return;
    if (reduzir || typeof requestAnimationFrame !== "function") { setV(alvo); return; }
    const ini = performance.now();
    let id = 0;
    const passo = (t: number) => {
      const k = Math.min(1, (t - ini) / ms);
      setV(origem + (alvo - origem) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) id = requestAnimationFrame(passo);
    };
    id = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(id);
  }, [alvo, ms]);
  return v;
}
