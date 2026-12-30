// «Orçamentos»: todos numa lista, com o estado de cada um. Os que esperam pelo sim da gerência aparecem primeiro.
import { useMemo, useState } from "react";
import { ChevronDown, Search, SlidersHorizontal } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useOrcamentos } from "@/hooks/bms/usePortariaBms";
import { useTrouxe } from "@/hooks/bms/useTrouxeBms";
import { SERVICOS, type Negocio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { diaMes } from "../../cobrancas/regrasCobrancas";
import { hoje } from "../../contratos/regrasContratos";
import { BotaoLigeiro, BotaoSecundario, CARTAO, Carregando, Chip, ChipServico, ErroLeitura, TOM, Vazio, ordem } from "../../pecas";
import { dinheiro } from "../regrasPercurso";
import { ESTADOS_ORCAMENTO, NINGUEM, SEM_FILTRO, VALORES_ANO, filtrarOrcamentos, juntarOrcamentos, type EstadoOrcamento, type FiltroOrcamentos, type LinhaOrcamento } from "./regrasOrcamentos";

const POR_VEZ = 24, SELECT = "h-11 rounded-full border-0 bg-card shadow-sm", inteiro = (n: number) => `${Math.round(n).toLocaleString("pt-PT")} €`;

export function Orcamentos({ negocios, nomeCliente, abrir, valores }: { negocios: readonly Negocio[]; nomeCliente: ReadonlyMap<string, string>; abrir: (n: Negocio, estado: EstadoOrcamento) => void; /** Os valores da casa; só a gerência. */ valores?: () => void }) {
  const q = useOrcamentos(), trouxe = useTrouxe(), dia = hoje(), [f, setF] = useState<FiltroOrcamentos>(SEM_FILTRO), [mais, setMais] = useState(false), [quantos, setQuantos] = useState(POR_VEZ);
  const mudar = (x: Partial<FiltroOrcamentos>) => { setF((a) => ({ ...a, ...x })); setQuantos(POR_VEZ); }, cliente = (n: Negocio) => (n.cliente_id ? nomeCliente.get(n.cliente_id) : n.contacto_nome) ?? "";
  const todos = useMemo(() => (q.data ? juntarOrcamentos({ ...q.data, negocios, hoje: dia, trouxe: new Map((trouxe.data?.escritas ?? []).filter((e) => e.negocio_id).map((e) => [e.negocio_id!, e.quem])), pessoas: new Map((trouxe.data?.pessoas ?? []).map((p) => [p.id, p.nome])) }) : []), [q.data, trouxe.data, negocios, dia]);
  if (q.error || trouxe.error) return <ErroLeitura erro={q.error ?? trouxe.error} />;
  if (!q.data || trouxe.isLoading) return <Carregando texto="A juntar os orçamentos…" />;
  if (q.data.semSql) return <Vazio titulo="Falta ligar os orçamentos" texto="Falta correr o SQL «BMG 61C» na base." />;
  const vistos = filtrarOrcamentos(todos, f, cliente), nomes = (k: "trouxe" | "fecha") => [...new Set(todos.map((x) => x[k]).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "pt")), porAno = vistos.reduce((s, x) => s + (x.vez ? 0 : x.ano ?? 0), 0), escondidos = [f.servico, f.valor, f.trouxe, f.fecha].filter(Boolean).length;
  return (
    <div className="space-y-5">
      <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] sm:flex-wrap" role="group" aria-label="Estado">
        {[{ id: "" as const, nome: "Todos", n: todos.length }, ...ESTADOS_ORCAMENTO.map((e) => ({ id: e.id, nome: e.nome, n: todos.filter((x) => x.estado === e.id).length }))].map((e) => <button key={e.id} type="button" aria-pressed={f.estado === e.id} onClick={() => mudar({ estado: e.id })} className={cn("bms-mola flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-bold shadow-sm", f.estado === e.id ? "bg-primary text-primary-foreground" : "bg-card")}>{e.nome}<span className="tabular-nums opacity-70">{e.n}</span></button>)}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" aria-label="Procurar nos orçamentos" placeholder="Cliente ou número" value={f.texto} onChange={(e) => mudar({ texto: e.target.value })} className="h-11 rounded-full border-0 bg-card pl-10 shadow-sm" />
        </div>
        <BotaoSecundario type="button" aria-expanded={mais} onClick={() => setMais((v) => !v)} className="bg-card">Filtros{escondidos ? ` (${escondidos})` : ""}<ChevronDown className={cn("h-4 w-4 motion-safe:transition-transform", mais && "rotate-180")} aria-hidden="true" /></BotaoSecundario>
        {valores ? <BotaoLigeiro type="button" onClick={valores}><SlidersHorizontal className="h-4 w-4" aria-hidden="true" />Valores da casa</BotaoLigeiro> : null}
      </div>
      {mais ? <div className="bms-entra grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <NativeSelect aria-label="Serviço" value={f.servico} onValueChange={(v) => mudar({ servico: v as FiltroOrcamentos["servico"] })} options={[{ value: "", label: "Todos os serviços" }, ...SERVICOS.map((s) => ({ value: s.id, label: s.nome }))]} className={SELECT} />
        <NativeSelect aria-label="Valor por ano" value={f.valor} onValueChange={(v) => mudar({ valor: v as FiltroOrcamentos["valor"] })} options={[...VALORES_ANO]} className={SELECT} />
        <NativeSelect aria-label="Quem trouxe" value={f.trouxe} onValueChange={(v) => mudar({ trouxe: v })} options={[{ value: "", label: "Trazido por qualquer pessoa" }, ...nomes("trouxe").map((n) => ({ value: n, label: `Trazido por ${n}` })), { value: NINGUEM, label: "Sem ninguém escrito" }]} className={SELECT} />
        <NativeSelect aria-label="Quem fecha" value={f.fecha} onValueChange={(v) => mudar({ fecha: v })} options={[{ value: "", label: "Fechado por qualquer pessoa" }, ...nomes("fecha").map((n) => ({ value: n, label: `Fecha ${n}` })), { value: NINGUEM, label: "Sem ninguém escrito" }]} className={SELECT} />
      </div> : null}
      <p role="status" className="px-1 text-sm text-muted-foreground">{vistos.length === 1 ? "1 orçamento" : `${vistos.length} orçamentos`}{porAno ? `, ${inteiro(porAno)} por ano sem IVA` : ""}</p>
      {vistos.length ? <ul className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">{vistos.slice(0, quantos).map((x, i) => <li key={x.negocio.id}><Cartao x={x} i={i % POR_VEZ} cliente={cliente(x.negocio)} abrir={() => abrir(x.negocio, x.estado)} /></li>)}</ul>
        : todos.length ? <Vazio titulo="Nada com este filtro" texto="Experimenta outro estado ou outro serviço." /> : <Vazio titulo="Ainda não há orçamentos" texto="Abre uma lead e carrega em «Orçamentar já»." />}
      {vistos.length > quantos ? <div className="flex justify-center"><BotaoSecundario onClick={() => setQuantos((n) => n + POR_VEZ)}>Ver mais ({vistos.length - quantos})</BotaoSecundario></div> : null}
    </div>
  );
}

function Cartao({ x, i, cliente, abrir }: { x: LinhaOrcamento; i: number; cliente: string; abrir: () => void }) {
  const e = ESTADOS_ORCAMENTO.find((y) => y.id === x.estado)!;
  return (
    <button type="button" onClick={abrir} style={ordem(Math.min(i, 10))} className={cn(CARTAO, "bms-mola bms-levanta bms-entra flex w-full min-w-0 flex-col gap-3 p-4 text-left")}>
      <span className="flex w-full items-start justify-between gap-2"><span className="min-w-0"><span className="block break-words text-base font-bold leading-snug">{x.negocio.titulo}</span><span className="block text-sm text-muted-foreground">{[cliente !== x.negocio.titulo ? cliente : "", x.numero ? `N.º ${x.numero}` : "", diaMes(x.dia)].filter(Boolean).join(" · ")}</span></span><Chip tom={e.tom}>{e.nome}</Chip></span>
      {x.pedido ? <span className={cn("block w-full rounded-2xl px-3 py-2 text-sm font-semibold", TOM.aviso)}>{x.pedido.pedido_nome ?? "Alguém"} pede {dinheiro(Number(x.pedido.preco))} em vez de {dinheiro(Number(x.pedido.tabela))}</span> : null}
      <span className="flex w-full flex-wrap items-center justify-between gap-2"><span className="flex gap-1">{x.servicos.map((s) => <ChipServico key={s} servico={s} curto />)}</span><span className="text-right font-bold tabular-nums">{x.ano == null ? <span className="text-sm font-medium text-muted-foreground">Sem valor</span> : <>{inteiro(x.ano)}<span className="text-sm font-medium text-muted-foreground"> {x.vez ? "uma vez" : "por ano"}</span></>}</span></span>
      {x.trouxe || x.fecha ? <span className="block text-sm text-muted-foreground">{[x.trouxe ? `Trouxe ${x.trouxe}` : "", x.fecha ? `Fecha ${x.fecha}` : ""].filter(Boolean).join(" · ")}</span> : null}
    </button>
  );
}
