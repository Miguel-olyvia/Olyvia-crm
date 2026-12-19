// BMLar Beta: o catálogo do modo «Construir»: pesquisa, separadores por categoria (com «Recentes»), e uma grelha de botões com a
// miniatura e o nome de cada modelo. Fica ao lado no computador e no tablet deitado, e em gaveta em baixo no telemóvel e no tablet
// ao alto. Só se desenha o separador (ou a pesquisa) à vista, e 60 modelos de cada vez: o catálogo tem centenas.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { MiniaturaModelo } from "./Miniatura";
import { chip, filaQueRola, foco, rotulo } from "./construtorEstilos";
import { CATEGORIAS, modeloPorId, procurarModelos, type IdCategoria, type ModeloC } from "./regrasConstrucao";

type Separador = IdCategoria | "tudo" | "recentes";
const DE_CADA_VEZ = 60;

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
}

export function Catalogo({ naMao, recentes, aoEscolher, lateral, aoRecolher, topo, focarAoAbrir = true }: CatalogoProps) {
  const [texto, setTexto] = useState("");
  const [separador, setSeparador] = useState<Separador>("escritorio");
  const [limite, setLimite] = useState(DE_CADA_VEZ);
  const grelha = useRef<HTMLDivElement>(null);
  const caixa = useRef<HTMLElement>(null);
  // ao abrir, o foco vem para o catálogo (para a caixa, não para a pesquisa: no telemóvel abria o teclado)
  const focarNoInicio = useRef(focarAoAbrir);
  useEffect(() => { if (focarNoInicio.current) caixa.current?.focus({ preventScroll: true }); }, []);

  const lista = useMemo<ModeloC[]>(() => {
    if (separador === "recentes" && !texto.trim()) return recentes.map((id) => modeloPorId(id)).filter((m): m is ModeloC => !!m);
    return procurarModelos(texto, separador === "tudo" || separador === "recentes" ? null : separador);
  }, [texto, separador, recentes]);
  // mudar de separador ou de pesquisa volta ao princípio
  useEffect(() => { setLimite(DE_CADA_VEZ); grelha.current?.scrollTo({ top: 0 }); }, [texto, separador]);

  const escrever = (t: string) => {
    setTexto(t);
    // a pesquisa procura em tudo (quem quiser, aperta depois por categoria)
    if (t.trim() && (separador === "recentes" || !texto.trim())) setSeparador("tudo");
  };
  const separadores: { id: Separador; nome: string }[] = [
    ...(recentes.length ? [{ id: "recentes" as const, nome: "Recentes" }] : []),
    { id: "tudo", nome: "Tudo" },
    ...CATEGORIAS,
  ];
  const visiveis = lista.slice(0, limite);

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
        <div className={cn("flex items-center gap-1.5 p-0.5", filaQueRola)} role="group" aria-label="Categoria">
          {separadores.map((s) => (
            <button key={s.id} type="button" aria-pressed={separador === s.id} className={chip(separador === s.id)} onClick={() => setSeparador(s.id)}>{s.nome}</button>
          ))}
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
