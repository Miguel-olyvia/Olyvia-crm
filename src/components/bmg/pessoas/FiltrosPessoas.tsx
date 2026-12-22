// BMG-Services (CRM → Pessoas, redesenho 22/12): a barra de filtros — pesquisa (atalho «/» fora de campos), Papel, Influência,
// Edifício ou lead, Entidade e Temperatura (cada opção com quantas pessoas ficam), as fichas removíveis, «Limpar filtros» e as
// vistas guardadas (deste utilizador nesta empresa, no navegador).
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { Bookmark, ChevronDown, Search, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { AJUDA_PESQUISA, INFLUENCIAS, PAPEIS, normalizar } from "./pessoasBmg";
import { CHAVES_FILTRO, FILTROS_VAZIOS, TEMPERATURAS, nFiltros, type Filtros, type Opcao, type OpcoesFiltros, type VistaGuardada } from "./aContactar";
import { Desdobravel } from "./pecasPessoas";

type ChaveFiltro = (typeof CHAVES_FILTRO)[number];
const NOME_FILTRO: Record<ChaveFiltro, string> = {
  papel: "Papel", influencia: "Influência", ligacao: "Edifício ou lead", entidade: "Entidade", temperatura: "Temperatura",
};

/** O texto da ficha de um filtro ativo (ex.: «Papel: Decisores»). */
export function rotuloFiltro(k: ChaveFiltro, f: Filtros, opcoes: OpcoesFiltros): string {
  const v = f[k];
  if (!v) return "";
  const o = (opcoes[k] as Opcao[]).find((x) => (k === "entidade" ? normalizar(x.valor) === normalizar(v) : x.valor === v));
  const fixo = k === "papel" ? PAPEIS.find((p) => p.k === v)?.plural : k === "influencia" ? INFLUENCIAS.find((i) => i.k === v)?.rotulo
    : k === "temperatura" ? TEMPERATURAS.find((t) => t.k === v)?.rotulo : null;
  return `${NOME_FILTRO[k]}: ${fixo ?? o?.rotulo ?? v}`;
}

/** As fichas removíveis dos filtros ativos (também no estado vazio «sem resultados»). */
export function FichasFiltros({ filtros, opcoes, aoMudar }: { filtros: Filtros; opcoes: OpcoesFiltros; aoMudar: (f: Filtros) => void }) {
  const ativos = CHAVES_FILTRO.filter((k) => !!filtros[k]);
  if (!ativos.length && !filtros.texto.trim()) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Filtros ativos">
      {filtros.texto.trim() ? (
        <li><Ficha texto={`Pesquisa: «${filtros.texto.trim()}»`} aoTirar={() => aoMudar({ ...filtros, texto: "" })} /></li>
      ) : null}
      {ativos.map((k) => {
        const t = rotuloFiltro(k, filtros, opcoes);
        return <li key={k}><Ficha texto={t} aoTirar={() => aoMudar({ ...filtros, [k]: null })} /></li>;
      })}
    </ul>
  );
}

function Ficha({ texto, aoTirar }: { texto: string; aoTirar: () => void }) {
  return (
    <button type="button" onClick={aoTirar} aria-label={`Tirar o filtro ${texto}`}
      className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-primary/10 py-1 pl-3 pr-2 text-[13px] text-primary hover:bg-primary/15">
      {texto}<X className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
}

function FiltroOpcoes<T extends string>({ k, valor, opcoes, aoEscolher }: {
  k: ChaveFiltro; valor: string | null; opcoes: readonly Opcao<T>[]; aoEscolher: (v: T | null) => void;
}) {
  const [q, setQ] = useState("");
  const nome = NOME_FILTRO[k];
  const longa = opcoes.length > 8;
  const visiveis = longa && q.trim() ? opcoes.filter((o) => normalizar(o.rotulo).includes(normalizar(q))) : opcoes;
  const igual = (o: Opcao<T>) => (k === "entidade" ? !!valor && normalizar(o.valor) === normalizar(valor) : o.valor === valor);
  return (
    <Desdobravel rotuloPainel={`Filtrar por ${nome}`} painelClassName="w-[min(300px,85vw)]"
      gatilhoClassName={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-[13px]",
        valor ? "border-primary/40 bg-primary/10 text-primary" : "border-[var(--bmg-line2,hsl(var(--border)))] bg-background")}
      gatilho={<>{nome}<ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /></>}>
      {(fechar) => (
        <div className="flex flex-col gap-1">
          {longa ? (
            <label className="mb-1 flex items-center gap-2 rounded-lg border border-[var(--bmg-line2,hsl(var(--border)))] px-2.5">
              <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="sr-only">Procurar em {nome}</span>
              <input value={q} onChange={(e) => setQ(e.target.value)} className="min-h-9 w-full bg-transparent text-sm outline-none" placeholder="Procurar…" />
            </label>
          ) : null}
          <div className="flex max-h-[300px] flex-col gap-0.5 overflow-y-auto" role="group" aria-label={nome}>
            {visiveis.length ? visiveis.map((o) => (
              <button key={o.valor} type="button" aria-pressed={igual(o)} onClick={() => { aoEscolher(igual(o) ? null : o.valor); fechar(); }}
                className="flex min-h-10 w-full items-center justify-between gap-3 rounded-lg px-2.5 text-left text-sm hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary">
                <span className="min-w-0 truncate">{o.rotulo}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{o.n}</span>
              </button>
            )) : <p className="px-2.5 py-2 text-sm text-muted-foreground">Nenhuma opção.</p>}
          </div>
        </div>
      )}
    </Desdobravel>
  );
}

function MenuVistas({ vistas, aoAplicar, aoApagar, aoGuardar, comFiltros, comUtilizador }: {
  vistas: readonly VistaGuardada[]; aoAplicar: (v: VistaGuardada) => void; aoApagar: (nome: string) => void; aoGuardar: (nome: string) => void;
  comFiltros: boolean;
  /** As vistas guardam-se por utilizador: sem saber quem é, não se guarda (ficaria numa chave partilhada). */
  comUtilizador: boolean;
}) {
  const podeGuardar = comFiltros && comUtilizador;
  const [nome, setNome] = useState("");
  return (
    <Desdobravel rotuloPainel="Vistas guardadas" alinhar="fim" painelClassName="w-[min(320px,85vw)]"
      gatilhoClassName="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--bmg-line2,hsl(var(--border)))] bg-background px-3 text-[13px]"
      gatilho={<><Bookmark className="h-3.5 w-3.5" aria-hidden="true" />Vistas<ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /></>}>
      {(fechar) => (
        <div className="flex flex-col gap-2 p-1">
          {vistas.length ? (
            <ul className="flex flex-col gap-0.5" aria-label="As suas vistas">
              {vistas.map((v) => (
                <li key={v.nome} className="flex items-center gap-1">
                  <button type="button" onClick={() => { aoAplicar(v); fechar(); }}
                    className="min-h-10 min-w-0 flex-1 truncate rounded-lg px-2.5 text-left text-sm hover:bg-muted">{v.nome}</button>
                  <button type="button" onClick={() => aoApagar(v.nome)} aria-label={`Apagar a vista ${v.nome}`}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-destructive">
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="px-1 text-[13px] text-muted-foreground">Ainda sem vistas guardadas. Guarde os filtros atuais para os voltar a usar.</p>}
          <form className="flex items-center gap-1.5 border-t border-[var(--bmg-line,hsl(var(--border)))] pt-2"
            onSubmit={(e) => { e.preventDefault(); if (nome.trim() && podeGuardar) { aoGuardar(nome.trim()); setNome(""); } }}>
            <label className="min-w-0 flex-1">
              <span className="sr-only">Nome da vista</span>
              <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={60} placeholder="Nome da vista"
                className="min-h-10 w-full rounded-lg border border-[var(--bmg-line2,hsl(var(--border)))] bg-background px-2.5 text-sm" />
            </label>
            <button type="submit" disabled={!nome.trim() || !podeGuardar} className="bmg-btn-pri inline-flex min-h-10 items-center rounded-lg px-3 text-[13px] font-semibold disabled:opacity-50">
              Guardar
            </button>
          </form>
          {!comUtilizador ? <p className="px-1 text-xs text-muted-foreground">A identificar o utilizador: as vistas guardam-se por utilizador.</p>
            : !comFiltros ? <p className="px-1 text-xs text-muted-foreground">Sem filtros ativos não há nada a guardar.</p> : null}
        </div>
      )}
    </Desdobravel>
  );
}

export function BarraFiltros({ filtros, opcoes, aoMudar, pesquisaRef, vistas, aoAplicarVista, aoApagarVista, aoGuardarVista, comUtilizador, extra }: {
  filtros: Filtros;
  opcoes: OpcoesFiltros;
  aoMudar: (f: Filtros) => void;
  pesquisaRef: RefObject<HTMLInputElement>;
  vistas: readonly VistaGuardada[];
  aoAplicarVista: (v: VistaGuardada) => void;
  aoApagarVista: (nome: string) => void;
  aoGuardarVista: (nome: string) => void;
  /** Já se sabe quem é o utilizador (guardar vistas só assim). */
  comUtilizador: boolean;
  /** Algo mais na barra (ex.: o segmento da vista). */
  extra?: ReactNode;
}) {
  // «/» leva à pesquisa — só fora de campos de escrita e sem teclas de modificação
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector("[role=dialog][data-state=open],[role=alertdialog]")) return;
      e.preventDefault();
      pesquisaRef.current?.focus();
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [pesquisaRef]);

  const n = nFiltros(filtros);
  return (
    <section aria-label="Filtros" className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <label className="bmg-pesq min-h-11">
          <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="sr-only">Procurar pessoa</span>
          <input ref={pesquisaRef} type="search" value={filtros.texto} onChange={(e) => aoMudar({ ...filtros, texto: e.target.value })}
            placeholder={AJUDA_PESQUISA} aria-keyshortcuts="/" className="min-h-11 w-full bg-transparent outline-none" />
          <kbd aria-hidden="true" className="hidden rounded border px-1.5 text-[11px] text-muted-foreground lg:inline">/</kbd>
        </label>
        <FiltroOpcoes k="papel" valor={filtros.papel} opcoes={opcoes.papel} aoEscolher={(v) => aoMudar({ ...filtros, papel: v })} />
        <FiltroOpcoes k="influencia" valor={filtros.influencia} opcoes={opcoes.influencia} aoEscolher={(v) => aoMudar({ ...filtros, influencia: v })} />
        <FiltroOpcoes k="ligacao" valor={filtros.ligacao} opcoes={opcoes.ligacao} aoEscolher={(v) => aoMudar({ ...filtros, ligacao: v })} />
        <FiltroOpcoes k="entidade" valor={filtros.entidade} opcoes={opcoes.entidade} aoEscolher={(v) => aoMudar({ ...filtros, entidade: v })} />
        <FiltroOpcoes k="temperatura" valor={filtros.temperatura} opcoes={opcoes.temperatura} aoEscolher={(v) => aoMudar({ ...filtros, temperatura: v })} />
        <MenuVistas vistas={vistas} aoAplicar={aoAplicarVista} aoApagar={aoApagarVista} aoGuardar={aoGuardarVista} comFiltros={n > 0} comUtilizador={comUtilizador} />
        {extra}
      </div>
      {n ? (
        <div className="flex flex-wrap items-center gap-2">
          <FichasFiltros filtros={filtros} opcoes={opcoes} aoMudar={aoMudar} />
          <button type="button" onClick={() => aoMudar(FILTROS_VAZIOS)} className="min-h-8 px-2 text-[13px] font-semibold text-primary">Limpar filtros</button>
        </div>
      ) : null}
    </section>
  );
}
