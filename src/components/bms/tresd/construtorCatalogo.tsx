// BMLar Beta: o catálogo do modo «Construir»: pesquisa, três menus como nos jogos de construção (por divisão, por função e por
// negócio: restaurante, loja, imobiliária…), cada um com os seus separadores com ícone (e «Recentes»), e uma grelha de botões com a
// miniatura e o nome de cada modelo. Fica ao lado no computador e no tablet deitado, e em gaveta em baixo no telemóvel e no tablet
// ao alto. Só se desenha o separador (ou a pesquisa) à vista, e 60 modelos de cada vez: o catálogo tem centenas.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Archive, Armchair, Bath, BedDouble, Briefcase, Building2, ChevronDown, Clock, Coffee, Dumbbell, Frame, Hotel, KeyRound, Lamp, LayoutGrid,
  Package, Refrigerator, Search, ShoppingBag, ShowerHead, SprayCan, Sprout, Stethoscope, Store, Table2, Trees, Tv, UtensilsCrossed, Wrench, X, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { MiniaturaModelo } from "./Miniatura";
import { chip, filaQueRola, foco, rotulo } from "./construtorEstilos";
import { modeloPorId, type ModeloC } from "./regrasConstrucao";
import { TIPOS_MENU, modelosDoMenu, separadoresDoMenu, type TipoMenu } from "./catalogoMenus";

type Separador = string; // o id de uma divisão, função ou negócio; ou «tudo» e «recentes»
const DE_CADA_VEZ = 60;
const CHAVE_MENU = "bmg-construir-menu";

/** O ícone de cada separador (divisões, funções e negócios). */
const ICONES: Record<string, LucideIcon> = {
  recentes: Clock, tudo: LayoutGrid,
  escritorio: Briefcase, convivio: Coffee, wc: Bath, quarto: BedDouble, restauracao: UtensilsCrossed, comercio: ShoppingBag, saude: Stethoscope,
  desporto: Dumbbell, servico: SprayCan, tecnico: Wrench, decoracao: Frame, exterior: Trees,
  assentos: Armchair, mesas: Table2, arrumacao: Archive, eletrodomesticos: Refrigerator, canalizacao: ShowerHead, camas: BedDouble, iluminacao: Lamp,
  eletronica: Tv, plantas: Sprout, outros: Package,
  restaurante: UtensilsCrossed, loja: Store, imobiliaria: KeyRound, hotel: Hotel, clinica: Stethoscope, ginasio: Dumbbell, condominio: Building2,
};
const PRIMEIRO: Record<TipoMenu, string> = { divisao: "escritorio", funcao: "assentos", negocio: "escritorio" };
const lerMenu = (): TipoMenu => { try { const v = window.localStorage.getItem(CHAVE_MENU); return v === "funcao" || v === "negocio" ? v : "divisao"; } catch { return "divisao"; } };

export interface CatalogoProps {
  /** O modelo que está na mão (fica marcado). */
  naMao: string | null;
  /** Os últimos modelos usados nesta sessão, o mais recente primeiro. */
  recentes: readonly string[];
  aoEscolher: (id: string) => void;
  /** Ao lado da cena (uma coluna), em vez de em gaveta por baixo. */
  lateral: boolean;
  /** Na gaveta: recolhe o catálogo (só aparece com alguma coisa na mão: sem nada na mão não há para onde voltar). */
  aoRecolher?: () => void;
  /** O que fica por cima da pesquisa (o botão «Novo equipamento»). */
  topo?: ReactNode;
  /** Ao abrir, o foco do teclado vem para o catálogo (por omissão, sim). */
  focarAoAbrir?: boolean;
  /** No painel de construção de baixo: categorias em ícones à esquerda e a grelha a rolar de lado (como nos jogos). */
  doca?: boolean;
  /** Abrir já num menu e numa categoria (o edifício em corte: a árvore abre «Exterior»). Muda quando `n` muda. */
  pedido?: { menu: TipoMenu; separador: string; n: number } | null;
}

export function Catalogo({ naMao, recentes, aoEscolher, lateral, aoRecolher, topo, focarAoAbrir = true, doca = false, pedido = null }: CatalogoProps) {
  const [texto, setTexto] = useState("");
  const [menu, setMenu] = useState<TipoMenu>(lerMenu);
  const [separador, setSeparador] = useState<Separador>(() => PRIMEIRO[lerMenu()]);
  const [limite, setLimite] = useState(DE_CADA_VEZ);
  const grelha = useRef<HTMLDivElement>(null);
  const caixa = useRef<HTMLElement>(null);
  // ao abrir, o foco vem para o catálogo (para a caixa, não para a pesquisa: no telemóvel abria o teclado)
  const focarNoInicio = useRef(focarAoAbrir);
  useEffect(() => { if (focarNoInicio.current) caixa.current?.focus({ preventScroll: true }); }, []);

  const lista = useMemo<ModeloC[]>(() => {
    if (separador === "recentes" && !texto.trim()) return recentes.map((id) => modeloPorId(id)).filter((m): m is ModeloC => !!m);
    return modelosDoMenu(texto, menu, separador === "tudo" || separador === "recentes" ? null : separador);
  }, [texto, menu, separador, recentes]);
  // mudar de menu, de separador ou de pesquisa volta ao princípio
  useEffect(() => { setLimite(DE_CADA_VEZ); grelha.current?.scrollTo({ top: 0, left: 0 }); }, [texto, menu, separador]);
  const mudarMenu = (t: TipoMenu) => {
    if (t === menu) return;
    setMenu(t);
    setSeparador(texto.trim() ? "tudo" : PRIMEIRO[t]);
    try { window.localStorage.setItem(CHAVE_MENU, t); } catch { /* sem memória: fica só nesta sessão */ }
  };
  const doMenu = useMemo(() => separadoresDoMenu(menu), [menu]);
  // um pedido de fora (o edifício em corte): vai para esse menu e essa categoria
  useEffect(() => {
    if (!pedido) return;
    setTexto("");
    setMenu(pedido.menu);
    setSeparador(pedido.separador);
  }, [pedido?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const escrever = (t: string) => {
    setTexto(t);
    // a pesquisa procura em tudo (quem quiser, aperta depois por categoria)
    if (t.trim() && (separador === "recentes" || !texto.trim())) setSeparador("tudo");
  };
  const separadores: { id: Separador; nome: string }[] = [
    ...(recentes.length ? [{ id: "recentes" as const, nome: "Recentes" }] : []),
    { id: "tudo", nome: "Tudo" },
    ...doMenu,
  ];
  const visiveis = lista.slice(0, limite);

  if (doca) {
    const nomeSep = separadores.find((s) => s.id === separador)?.nome ?? "";
    return (
      <section ref={caixa} tabIndex={-1} aria-label="Catálogo de objetos" className={cn("flex h-full min-h-0 focus-visible:ring-inset", foco)}>
        {/* à esquerda: como se vê o catálogo e as categorias, em ícones */}
        <div className="flex w-[9.5rem] shrink-0 flex-col border-r border-border">
          <div className="grid grid-cols-3 border-b border-border" role="group" aria-label="Ver o catálogo por">
            {TIPOS_MENU.map((t) => (
              <button
                key={t.id} type="button" aria-pressed={menu === t.id} title={`Por ${t.nome.toLowerCase()}`} onClick={() => mudarMenu(t.id)}
                className={cn("min-h-11 px-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] transition-colors", foco, menu === t.id ? "bg-foreground text-background" : "bg-background text-muted-foreground hover:text-foreground")}
              >
                {t.nome}
              </button>
            ))}
          </div>
          <div className="grid min-h-0 flex-1 auto-rows-[2.75rem] grid-cols-3 content-start gap-1 overflow-y-auto overscroll-contain p-1.5" role="group" aria-label={menu === "divisao" ? "Divisão" : menu === "funcao" ? "Função" : "Negócio"}>
            {separadores.map((s) => {
              const Icone = ICONES[s.id] ?? Package;
              return (
                <button
                  key={s.id} type="button" aria-pressed={separador === s.id} aria-label={s.nome} title={s.nome} onClick={() => setSeparador(s.id)}
                  className={cn("grid place-items-center border transition-colors motion-reduce:transition-none", foco, separador === s.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:border-foreground")}
                >
                  <Icone className="h-5 w-5" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
        {/* à direita: a pesquisa e a grelha, que rola de lado */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2 border-b border-border p-1.5">
            <p className="min-w-[6rem] truncate text-sm font-semibold">{texto.trim() ? "Pesquisa" : nomeSep}</p>
            <p role="status" className="hidden shrink-0 text-xs text-muted-foreground xl:block">{lista.length ? `${lista.length.toLocaleString("pt-PT")} ${lista.length === 1 ? "objeto" : "objetos"}` : ""}</p>
            <span className="flex-1" />
            {topo ? <div className="shrink-0 [&_button]:min-h-10 [&_button]:w-auto">{topo}</div> : null}
            <label className="relative w-56 min-w-[7.5rem] shrink">
              <span className="sr-only">Procurar no catálogo</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                type="search" inputMode="search" enterKeyHint="search" autoComplete="off" value={texto} maxLength={60} placeholder="Procurar"
                onChange={(ev) => escrever(ev.target.value)}
                className={cn("block h-10 w-full border border-border bg-background pl-9 pr-9 text-sm [&::-webkit-search-cancel-button]:hidden", foco)}
              />
              {texto ? (
                <button type="button" aria-label="Limpar a pesquisa" onClick={() => escrever("")} className={cn("absolute right-0 top-0 grid h-10 w-10 place-items-center text-muted-foreground hover:text-foreground", foco)}>
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </label>
          </div>
          <div ref={grelha} className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-contain p-1.5">
            {visiveis.length ? (
              <div className="grid h-full grid-flow-col grid-rows-2 gap-1.5 [grid-auto-columns:6.25rem]" role="group" aria-label="Objeto a pousar">
                {visiveis.map((m) => (
                  <button
                    key={m.id} type="button" aria-pressed={naMao === m.id} onClick={() => aoEscolher(m.id)}
                    title={`${m.nome} · ${m.larg.toLocaleString("pt-PT")} × ${m.prof.toLocaleString("pt-PT")} m`}
                    className={cn(
                      "flex min-h-0 flex-col items-center justify-center gap-0.5 border bg-background p-1 text-center transition-transform active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100", foco,
                      naMao === m.id ? "border-primary ring-2 ring-primary" : "border-border hover:border-foreground",
                    )}
                  >
                    <MiniaturaModelo id={m.id} tamanho={52} className="min-h-0 shrink" />
                    <span className="line-clamp-1 w-full shrink-0 text-[11px] font-semibold leading-tight">{m.nome}</span>
                  </button>
                ))}
                {lista.length > limite ? (
                  <button type="button" className={cn(chip(false), "row-span-2 h-full normal-case tracking-normal")} onClick={() => setLimite((n) => n + DE_CADA_VEZ)}>
                    Ver mais ({(lista.length - limite).toLocaleString("pt-PT")})
                  </button>
                ) : null}
              </div>
            ) : (
              <p className="p-4 text-center text-sm text-muted-foreground">
                {texto.trim() ? `Nada com «${texto.trim()}». Experimente outra palavra.` : separador === "recentes" ? "Ainda não usou nenhum objeto." : "Esta categoria ainda não tem objetos."}
              </p>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section ref={caixa} tabIndex={-1} aria-label="Catálogo de objetos" className={cn("flex min-h-0 flex-col bg-card focus-visible:ring-inset", foco, lateral ? "h-full" : "max-h-[min(54vh,27rem)]")}>
      <div className="space-y-2 border-b border-border p-2">
        {topo}
        <div className="flex items-center gap-2">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Procurar no catálogo</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              type="search" inputMode="search" enterKeyHint="search" autoComplete="off" value={texto} maxLength={60} placeholder="Procurar: cadeira, planta, extintor…"
              onChange={(ev) => escrever(ev.target.value)}
              className={cn("block h-11 w-full border border-border bg-background pl-9 pr-10 text-sm [&::-webkit-search-cancel-button]:hidden", foco)}
            />
            {texto ? (
              <button type="button" aria-label="Limpar a pesquisa" onClick={() => escrever("")} className={cn("absolute right-0 top-0 grid h-11 w-11 place-items-center text-muted-foreground hover:text-foreground", foco)}>
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </label>
          {aoRecolher ? (
            <button type="button" aria-label="Recolher o catálogo" onClick={aoRecolher} className={cn("grid h-11 w-11 shrink-0 place-items-center border border-border bg-background hover:border-foreground", foco)}>
              <ChevronDown className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {/* os três menus (como nos jogos): por divisão, por função e por negócio */}
        <div className="grid grid-cols-3 border border-border" role="group" aria-label="Ver o catálogo por">
          {TIPOS_MENU.map((t) => (
            <button
              key={t.id} type="button" aria-pressed={menu === t.id} onClick={() => mudarMenu(t.id)}
              className={cn("min-h-11 px-1 text-[11px] font-semibold uppercase tracking-[0.12em] transition-colors", foco, menu === t.id ? "bg-foreground text-background" : "bg-background text-muted-foreground hover:text-foreground")}
            >
              {t.nome}
            </button>
          ))}
        </div>
        <div className={cn("flex items-center gap-1.5 p-0.5", filaQueRola)} role="group" aria-label={menu === "divisao" ? "Divisão" : menu === "funcao" ? "Função" : "Negócio"}>
          {separadores.map((s) => {
            const Icone = ICONES[s.id];
            return (
              <button key={s.id} type="button" aria-pressed={separador === s.id} className={cn(chip(separador === s.id), "inline-flex items-center gap-1.5")} onClick={() => setSeparador(s.id)}>
                {Icone ? <Icone className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
                <span className="whitespace-nowrap">{s.nome}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div ref={grelha} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
        {visiveis.length ? (
          <div className={cn("grid gap-1.5", lateral ? "grid-cols-3" : "grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))]")} role="group" aria-label="Objeto a pousar">
            {visiveis.map((m) => (
              <button
                key={m.id} type="button" aria-pressed={naMao === m.id} onClick={() => aoEscolher(m.id)}
                title={`${m.nome} · ${m.larg.toLocaleString("pt-PT")} × ${m.prof.toLocaleString("pt-PT")} m`}
                className={cn(
                  "flex min-h-[5.5rem] flex-col items-center gap-1 border bg-background p-1.5 text-center transition-transform active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100", foco,
                  naMao === m.id ? "border-primary ring-2 ring-primary" : "border-border hover:border-foreground",
                )}
              >
                <MiniaturaModelo id={m.id} tamanho={64} className="shrink-0" />
                <span className="line-clamp-2 text-[11px] font-semibold leading-tight">{m.nome}</span>
              </button>
            ))}
          </div>
        ) : (
          <p role="status" className="p-4 text-center text-sm text-muted-foreground">
            {texto.trim() ? `Nada com «${texto.trim()}». Experimente outra palavra.` : separador === "recentes" ? "Ainda não usou nenhum objeto." : "Esta categoria ainda não tem objetos."}
          </p>
        )}
        {lista.length > limite ? (
          <button type="button" className={cn(chip(false), "mt-2 w-full")} onClick={() => setLimite((n) => n + DE_CADA_VEZ)}>
            Ver mais ({(lista.length - limite).toLocaleString("pt-PT")})
          </button>
        ) : null}
        {/* sempre montado, para o leitor de ecrã dizer a contagem quando a pesquisa ou a categoria mudam */}
        <p role="status" className={lista.length ? cn(rotulo, "mt-2 text-center normal-case tracking-normal") : "sr-only"}>
          {lista.length ? `${lista.length.toLocaleString("pt-PT")} ${lista.length === 1 ? "objeto" : "objetos"}` : ""}
        </p>
      </div>
    </section>
  );
}
