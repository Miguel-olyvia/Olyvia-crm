// Um trabalho de uma só vez, segunda parte: o que se gasta (do inventário ou escrito à mão) e o equipamento que se leva, nosso ou alugado.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Droplets, PackagePlus, Plus, Search, Trash2, Truck } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useInventario } from "@/hooks/bms/useProdutosBms";
import { cn } from "@/lib/utils";
import { BotaoLigeiro, CARTAO, Pastilhas, TOM, ordem, type Tom } from "../../pecas";
import { UNIDADES_PRODUTO, categoria, procurarProdutos, quantos, type Produto } from "../../produtos/regrasProdutos";
import { dinheiro } from "../regrasPercurso";
import type { MaterialUnico, Orcamento, TipoMaterial, Unico } from "./contas";
import { Numero, Passador, type Mexer } from "./pecasOrcamento";
import { IDEIAS_TRABALHO, MAX_LEVA, custoDoMaterial, equipaDaIdeia, juntarMaterial, materialNovo, mudarMaterial, mudarUnico, resumirUnico } from "./unico";

const LEVAM_SE = new Set(["maquinas", "ferramentas"]);
const OPCOES_UNIDADE = UNIDADES_PRODUTO.map((x) => ({ value: x.id, label: x.nome }));

export function PassoMaterial({ o, mexer, item }: { o: Orcamento & { unico: Unico }; mexer: Mexer; item?: string | null }) {
  const u = o.unico, r = resumirUnico(o), inv = useInventario(), produtos = inv.data?.produtos ?? [], mudar = (f: (x: Unico) => Unico) => mexer((x) => mudarUnico(x, f));
  const [novo, setNovo] = useState<string | null>(null), cheio = u.leva.length >= MAX_LEVA;
  const juntar = (m: MaterialUnico) => { setNovo(m.nome ? null : m.id); mudar((x) => juntarMaterial(x, m)); };
  const doProduto = (p: Produto) => juntar(materialNovo(LEVAM_SE.has(p.categoria) ? "nosso" : "consumivel", p.nome, { produto: p.id, unidade: p.unidade, ...(LEVAM_SE.has(p.categoria) ? {} : { custo: p.custo == null ? null : Math.round(p.custo * 100) / 100 }) }));
  // o que costuma ir com estes trabalhos, sem repetir o que já cá está
  const ha = new Set(u.leva.map((m) => m.nome.trim().toLowerCase())), certas = IDEIAS_TRABALHO.filter((i) => u.equipas.some((e) => e.nome === equipaDaIdeia(i).nome));
  const daqui = certas.length ? certas : IDEIAS_TRABALHO.filter((i) => u.equipas.some((e) => e.servico === i.servico));
  const sugerir = (serve: (t: TipoMaterial) => boolean) => [...new Map(daqui.flatMap((i) => i.leva).filter(([n, t]) => serve(t) && !ha.has(n.toLowerCase())).map((x) => [x[0], x])).values()].slice(0, 5);
  const grupo = (titulo: string, texto: string, total: number, tom: Tom, Icone: typeof Droplets, serve: (t: TipoMaterial) => boolean, tipo: TipoMaterial, extra?: ReactNode) => {
    const l = u.leva.filter((m) => serve(m.tipo));
    return (
      <section aria-label={titulo} className={cn(CARTAO, "space-y-4 p-4 sm:p-6")}>
        <div className="flex items-center gap-3">
          <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-6 w-6" aria-hidden="true" /></span>
          <div className="min-w-0 flex-1"><h4 className="text-lg font-bold leading-tight">{titulo}</h4><p className="text-sm text-muted-foreground">{texto}</p></div>
          <p className="shrink-0 text-xl font-bold tabular-nums">{dinheiro(total)}</p>
        </div>
        {extra}
        {l.length ? <ul className="space-y-2">{l.map((m, i) => <Linha key={m.id} m={m} i={i} foco={novo === m.id} marcada={item === m.id} produto={produtos.find((p) => p.id === m.produto)} mudar={(d) => mudar(mudarMaterial(m.id, d))} tirar={() => mudar((x) => ({ ...x, leva: x.leva.filter((y) => y.id !== m.id) }))} />)}</ul> : null}
        <div className="flex flex-wrap gap-2">
          {sugerir(serve).map(([n, t]) => <button key={n} type="button" disabled={cheio} onClick={() => juntar(materialNovo(t, n))} className="bms-mola inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[hsl(var(--botao-suave))] px-4 text-sm font-bold disabled:opacity-40"><Plus className="h-4 w-4 text-primary" aria-hidden="true" />{n}</button>)}
          <BotaoLigeiro type="button" disabled={cheio} onClick={() => juntar(materialNovo(tipo))} className="text-primary"><PackagePlus className="h-4 w-4" aria-hidden="true" />Escrever outro</BotaoLigeiro>
        </div>
      </section>
    );
  };
  return (
    <div className="space-y-6">
      <div><h3 className="text-2xl font-bold leading-tight">O que é preciso levar?</h3><p className="text-sm text-muted-foreground">Toca para juntar. Vai tudo escrito na tarefa dos técnicos.</p></div>
      {grupo("O que se gasta", "Detergentes, panos, sacos…", r.consumiveis, "menta", Droplets, (t) => t === "consumivel", "consumivel", produtos.length && inv.data?.pode ? <Procura produtos={produtos} escolher={doProduto} ja={new Set(u.leva.map((m) => m.produto))} /> : null)}
      {grupo("O equipamento", "O nosso não custa nada. O alugado entra nas contas.", r.equipamento, "pessego", Truck, (t) => t !== "consumivel", "nosso")}
    </div>
  );
}

/** Procura no que há em casa. Sem se escrever nada, mostra os primeiros. */
function Procura({ produtos, escolher, ja }: { produtos: readonly Produto[]; escolher: (p: Produto) => void; ja: ReadonlySet<string | null> }) {
  const id = useId(), [texto, setTexto] = useState(""), l = texto.trim() ? procurarProdutos(produtos, texto).slice(0, 6) : [];
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="relative block"><span className="sr-only">Procurar no nosso inventário</span><Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input id={id} value={texto} autoComplete="off" onChange={(e) => setTexto(e.target.value)} placeholder="Procurar no nosso inventário" className="h-12 rounded-full pl-12" /></label>
      {l.length ? (
        <ul className="space-y-1" aria-label="No inventário">
          {l.map((p, i) => (
            <li key={p.id} style={ordem(i)} className="bms-entra"><button type="button" onClick={() => { escolher(p); setTexto(""); }} className="bms-mola flex min-h-14 w-full items-center gap-3 rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4 py-2 text-left">
              <span className="min-w-0 flex-1"><span className="block break-words text-[15px] font-bold leading-snug">{p.nome}</span><span className="block text-sm text-muted-foreground">{p.quantidade == null ? categoria(p.categoria).nome : `Há ${quantos(p.quantidade, p.unidade)}`}{p.custo == null ? "" : `, ${dinheiro(p.custo)} cada`}</span></span>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"><Plus className="h-4 w-4" aria-hidden="true" /></span>{ja.has(p.id) ? <span className="sr-only">Já está na lista: junta mais um</span> : null}
            </button></li>
          ))}
        </ul>
      ) : texto.trim() ? <p className="px-1 text-sm text-muted-foreground">Não há nada com esse nome. Podes escrevê-lo em baixo.</p> : null}
    </div>
  );
}

function Linha({ m, i, foco, marcada, produto, mudar, tirar }: { m: MaterialUnico; i: number; foco: boolean; marcada: boolean; produto?: Produto; mudar: (d: Partial<MaterialUnico>) => void; tirar: () => void }) {
  const caixa = useRef<HTMLLIElement>(null), custo = custoDoMaterial(m), falta = produto?.quantidade == null || m.tipo === "alugado" ? 0 : Math.round((m.qtd - produto.quantidade) * 100) / 100, inteiro = Number.isInteger(m.qtd) && m.qtd >= 1 && m.qtd < 100;
  useEffect(() => { if (marcada) caixa.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [marcada]);
  return (
    <li ref={caixa} style={ordem(i)} className={cn("bms-entra space-y-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-3 sm:p-4 [&_input]:!bg-card", marcada && "ring-[3px] ring-primary")}>
      <div className="flex items-center gap-2">
        <Input aria-label="O que é" autoFocus={foco} value={m.nome} maxLength={200} placeholder="O que é?" onChange={(e) => mudar({ nome: e.target.value, ...(m.produto ? { produto: null } : {}) })} className="h-11 min-w-0 flex-1 font-bold" />
        <BotaoLigeiro type="button" aria-label={`Tirar: ${m.nome || "linha"}`} onClick={tirar} className="w-11 shrink-0 px-0"><Trash2 className="h-4 w-4" aria-hidden="true" /></BotaoLigeiro>
      </div>
      {m.tipo === "consumivel" ? null : <Pastilhas rotulo={`De quem é: ${m.nome}`} valor={m.tipo} opcoes={[{ id: "nosso", nome: "É nosso" }, { id: "alugado", nome: "Alugado" }]} aoMudar={(t: "nosso" | "alugado") => mudar({ tipo: t, custo: t === "nosso" ? 0 : m.custo || null })} className="w-full shadow-none" />}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {inteiro ? <Passador rotulo={`Quantos: ${m.nome}`} valor={m.qtd} aoMudar={(n) => mudar({ qtd: n })} /> : <Numero rotulo={`Quantos: ${m.nome}`} min={0} max={100_000} valor={m.qtd || null} aoMudar={(n) => mudar({ qtd: n ?? 0 })} className="w-24" />}
        {m.tipo === "consumivel" ? <NativeSelect aria-label={`Unidade: ${m.nome}`} value={m.unidade} onValueChange={(v) => mudar({ unidade: v })} options={OPCOES_UNIDADE} className="h-11 w-28 rounded-full border-0 bg-card px-4 text-sm font-bold" /> : null}
        {m.tipo === "nosso" ? <span className="ml-auto text-sm font-semibold text-muted-foreground">Sem custo</span> : (
          <span className="ml-auto flex items-center gap-2"><span className="text-sm text-muted-foreground">{m.tipo === "alugado" ? "aluguer" : "cada"}</span><Numero rotulo={`Custo de cada: ${m.nome}`} sufixo="€" valor={m.custo} aoMudar={(n) => mudar({ custo: n })} className="w-24" /><span className="min-w-16 text-right text-[15px] font-bold tabular-nums">{custo == null ? "—" : dinheiro(custo)}</span></span>
        )}
      </div>
      {produto && produto.quantidade != null && m.tipo !== "alugado" ? <p className={cn("inline-flex rounded-full px-3 py-1.5 text-sm font-semibold", falta > 0 ? TOM.aviso : TOM.menta)}>{falta > 0 ? `Há ${quantos(produto.quantidade, produto.unidade)} em casa. ${falta === 1 ? "Falta" : "Faltam"} ${quantos(falta, produto.unidade)}` : `Há ${quantos(produto.quantidade, produto.unidade)} em casa`}</p> : null}
    </li>
  );
}
