// BMG Services, o Mundo: o catálogo. Procura-se por palavras ou por divisão, função e negócio; cada peça é uma fotografia do mesmo
// desenho que pousa no chão.
import { useDeferredValue, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { modeloPorId, type ModeloC } from "../../tresd/catalogo";
import { TIPOS_MENU, modelosDoMenu, separadoresDoMenu, type IdFuncao, type TipoMenu } from "../../tresd/catalogoMenus";
import { NOME_EQUIPAMENTO_MAX, modelosDeEquipamento, nomeDeEquipamento } from "../../tresd/regrasConstrutor";
import { Bt, Escolha, FACE, FOCO, Mini, Painel } from "./base";

function Grelha({ modelos, escolhido, aoEscolher, fita }: { modelos: readonly ModeloC[]; escolhido: string | null; aoEscolher: (id: string) => void; /** Numa fita que corre para o lado (telemóvel e tablet), para deixar ver o edifício. */ fita?: boolean }) {
  return (
    <ul className={fita ? "grid h-[118px] snap-x grid-flow-col grid-rows-1 overflow-x-auto overscroll-x-contain [auto-columns:92px] [scrollbar-width:none] [@media(min-height:740px)]:h-[228px] [@media(min-height:740px)]:grid-rows-2" : "grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))]"}>
      {modelos.map((m) => (
        <li key={m.id} className="-mb-px -mr-px border-b border-r border-foreground/10">
          <button type="button" aria-pressed={m.id === escolhido} onClick={() => aoEscolher(m.id)} className={cn("flex h-full w-full flex-col items-center gap-1 px-1.5 pb-1.5 pt-1 text-center transition-colors", m.id === escolhido ? "bg-primary/10 shadow-[inset_0_0_0_2px_hsl(var(--primary))]" : "hover:bg-foreground/[0.05]", FOCO)}>
            <Mini modelo={m.id} className={fita ? "h-[62px] w-[62px]" : "aspect-square w-full max-w-[96px]"} /><span className="line-clamp-2 text-xs leading-tight">{m.nome}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Catalogo({ escolhido, recentes, inicio, folha, aoEscolher, aoFechar }: { escolhido: string | null; recentes: readonly string[]; inicio?: IdFuncao | null; folha: boolean; aoEscolher: (id: string) => void; aoFechar: () => void }) {
  const [texto, setTexto] = useState(""), [tipo, setTipo] = useState<TipoMenu>(inicio ? "funcao" : "divisao"), [sep, setSep] = useState<string | null>(inicio ?? null);
  const t = useDeferredValue(texto), seps = useMemo(() => separadoresDoMenu(tipo), [tipo]);
  const modelos = useMemo(() => (t.trim() ? modelosDoMenu(t, tipo, null) : modelosDoMenu("", tipo, sep ?? seps[0]?.id ?? null)), [t, tipo, sep, seps]), rec = useMemo(() => recentes.flatMap((id) => modeloPorId(id) ?? []), [recentes]);
  const procura = <label className="flex min-w-0 flex-1 items-center gap-2 px-4"><Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="sr-only">Procurar no catálogo</span><input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={folha ? "Procurar" : "Procurar: cadeira, planta, balcão…"} className="h-11 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm" /></label>;
  const separadores = <div role="group" aria-label="Separadores" className="flex gap-4 overflow-x-auto overscroll-x-contain border-b border-foreground/15 px-4 [scrollbar-width:none]">{seps.map((s) => { const on = s.id === (sep ?? seps[0]?.id); return <button key={s.id} type="button" aria-pressed={on} onClick={() => setSep(s.id)} className={cn("min-h-11 min-w-11 shrink-0 whitespace-nowrap border-b-2 text-sm", on ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground", FOCO)}>{s.nome}</button>; })}</div>;
  const nada = <p className="px-4 py-8 text-sm text-muted-foreground">Nada com «{texto.trim()}». Experimente outra palavra.</p>;
  if (folha) return (
    <section aria-label="Catálogo" className={cn("pointer-events-auto w-full border-x-0 motion-safe:animate-in motion-safe:slide-in-from-bottom-6 motion-safe:duration-200", FACE)}>
      <div className="flex items-center border-b border-foreground/15">{procura}
        <select aria-label="Ver o catálogo por" value={tipo} onChange={(e) => { setTipo(e.target.value as TipoMenu); setSep(null); }} className={cn("h-11 shrink-0 border-l border-foreground/15 bg-transparent px-3 text-sm font-semibold", FOCO)}>{TIPOS_MENU.map((o) => <option key={o.id} value={o.id}>Por {o.nome.toLowerCase()}</option>)}</select>
        <Bt nome="Fechar o catálogo" className="border-l border-foreground/15" onClick={aoFechar}><X className="h-5 w-5" aria-hidden="true" /></Bt></div>
      {texto.trim() ? null : separadores}
      {modelos.length ? <Grelha key={`${tipo}${sep}${t}`} fita modelos={modelos} escolhido={escolhido} aoEscolher={aoEscolher} /> : nada}
    </section>
  );
  return (
    <Painel titulo="Catálogo" folha={folha} aoFechar={aoFechar} className="h-full">
      <div className="sticky top-0 z-10 bg-background">
        <div className="border-b border-foreground/15">{procura}</div>
        {texto.trim() ? null : (
          <>
            <Escolha rotulo="Ver o catálogo por" valor={tipo} opcoes={TIPOS_MENU} aoMudar={(v) => { setTipo(v); setSep(null); }} className="border-x-0 border-t-0" />
            {separadores}
          </>
        )}
      </div>
      {!texto.trim() && rec.length ? <div className="flex gap-1 overflow-x-auto border-b border-foreground/15 px-3 py-1 [scrollbar-width:none]" role="group" aria-label="Usados há pouco">{rec.map((m) => <button key={m.id} type="button" aria-label={m.nome} title={m.nome} onClick={() => aoEscolher(m.id)} className={cn("h-12 w-12 shrink-0", m.id === escolhido ? "bg-primary/10" : "hover:bg-foreground/[0.05]", FOCO)}><Mini modelo={m.id} className="h-full w-full" /></button>)}</div> : null}
      {modelos.length ? <Grelha modelos={modelos} escolhido={escolhido} aoEscolher={aoEscolher} /> : nada}
    </Painel>
  );
}

/** Juntar um equipamento a sério (a equipa) ou pedi-lo à BMG (o cliente): escolhe-se o tipo, dá-se um nome e pousa-se no piso. */
export function Equipamentos({ pede, inicio, folha, aoLevar, aoFechar }: { pede: boolean; inicio?: string | null; folha: boolean; aoLevar: (e: { modelo: string; nome: string; forma: string }) => void; aoFechar: () => void }) {
  const modelos = useMemo(() => modelosDeEquipamento(), []), [id, setId] = useState<string | null>(() => (inicio ? modelos.find((m) => m.forma === inicio)?.id ?? null : null)), [nome, setNome] = useState("");
  const m = id ? modeloPorId(id) : undefined;
  return (
    <Painel titulo={pede ? "Pedir equipamento" : "Juntar equipamento"} folha={folha} aoFechar={aoFechar} className={folha ? "" : "h-full"} pe={m ? (
      <form className={folha ? "flex items-end gap-2 p-2" : "space-y-2 p-3"} onSubmit={(e) => { e.preventDefault(); aoLevar({ modelo: m.id, forma: m.forma ?? "caixa", nome: nomeDeEquipamento(nome) ?? m.nome }); }}>
        <label className="block min-w-0 flex-1 text-xs text-muted-foreground">Nome<input value={nome} maxLength={NOME_EQUIPAMENTO_MAX} onChange={(e) => setNome(e.target.value)} placeholder={m.nome} className="mt-1 h-11 w-full border border-foreground/25 bg-background px-3 text-base text-foreground outline-none focus:border-primary md:text-sm" /></label>
        <button type="submit" className={cn("h-11 bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90", folha ? "shrink-0" : "w-full", FOCO)}>Escolher o sítio</button>
      </form>
    ) : undefined}>
      <p className={cn("border-b border-foreground/15 px-4 text-sm text-muted-foreground", folha ? "py-2" : "py-3")}>{pede ? "Escolha o equipamento e o sítio. O pedido segue para a BMG, que o valida." : "O equipamento entra na lista de ativos do edifício assim que o pousar."}</p>
      <Grelha fita={folha} modelos={modelos} escolhido={id} aoEscolher={setId} />
    </Painel>
  );
}
