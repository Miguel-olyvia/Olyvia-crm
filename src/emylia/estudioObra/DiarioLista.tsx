// 14/12/2026 (Rúben: «melhora muito mais o diário»). A lista do separador Diário: as incidências por resolver fixas em cima, os filtros
// e a pesquisa, e as linhas por dia em cartões compactos (tipo com ícone e cor, título curto, origem e pedido à parte, texto longo a
// abrir com «Ver tudo»). As fotografias do Infraspeak vêm dos anexos da obra (a mesma leitura leve do separador Documentos, só com
// o nome e o caminho) e as miniaturas pedem-se só para os cartões à vista. Os dados vivem em diarioDados.ts.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, CalendarClock, Camera, CircleCheck, FileText, HardHat, MessageSquareText, Paperclip, Play, Search, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Negocio } from "../motor";
import { Ampliar, Miniaturas } from "../AcompanhamentoObra";
import { modoReal, orgDoModoReal } from "../acessosPortal";
import { enderecos, lerFicheiros, miniaturas, negocioIdDe, type FicheiroObra } from "./ficheirosObraDados";
import {
  FILTROS_DIARIO, contarFiltros, entradasDoDiario, euros, filtrarEntradas, incidenciasEmAberto, porDia, rotuloDoDia,
  type EntradaVista, type FiltroDiario, type IncidenciaAberta, type TipoEntrada,
} from "./diarioDados";

const POR_PAGINA = 30;
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const dataCurta = (x: Date | null) => (x ? `${x.getDate()} ${MESES[x.getMonth()]}` : "");

const TIPO: Record<TipoEntrada, { nome: string; icone: ReactNode; cor: string }> = {
  incidencia: { nome: "Incidência", icone: <AlertTriangle className="h-4 w-4" />, cor: "bg-destructive/10 text-destructive" },
  fecho: { nome: "Fecho", icone: <CircleCheck className="h-4 w-4" />, cor: "bg-success/10 text-success" },
  plano: { nome: "Plano", icone: <CalendarClock className="h-4 w-4" />, cor: "bg-amber-500/10 text-amber-700 dark:text-amber-400" },
  anexos: { nome: "Fotografias e documentos", icone: <Paperclip className="h-4 w-4" />, cor: "bg-sky-500/10 text-sky-700 dark:text-sky-400" },
  tecnico: { nome: "Técnico", icone: <HardHat className="h-4 w-4" />, cor: "bg-primary/10 text-primary" },
  olyvia: { nome: "Olyvia", icone: <Sparkles className="h-4 w-4" />, cor: "bg-violet-500/10 text-violet-700 dark:text-violet-400" },
  nota: { nome: "Nota", icone: <MessageSquareText className="h-4 w-4" />, cor: "bg-muted text-muted-foreground" },
};

/** Uma etiqueta pequena (origem, pedido, valores). */
function Etiqueta({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground", className)}>{children}</span>;
}

/* ------------------------------------------------------------------ os anexos do Infraspeak */
/** Os anexos do Infraspeak da obra (nome e caminho, sem os ficheiros), lidos uma vez e só quando há linhas com anexos. */
function useAnexosInfraspeak(d: Negocio, precisa: boolean): FicheiroObra[] | null {
  const org = orgDoModoReal();
  const real = modoReal() && !!org;
  const [L, setL] = useState<FicheiroObra[] | null>(null);
  useEffect(() => {
    if (!real || !org || !precisa) return;
    let vivo = true;
    (async () => {
      const id = await negocioIdDe(org, d.id);
      const fs = id ? await lerFicheiros(org, id) : [];
      if (vivo) setL(fs.filter((x) => x.deInfraspeak));
    })().catch((e) => { console.warn("diário: anexos do Infraspeak por ler", e); if (vivo) setL([]); });
    return () => { vivo = false; };
  }, [real, org, d.id, precisa]);
  return L;
}

/** Os anexos de uma linha «N documentos e fotografias carregados»: do mesmo pedido, à mesma hora (±5 min) ou no mesmo dia sem hora. */
function anexosDaLinha(e: EntradaVista, L: readonly FicheiroObra[]): FicheiroObra[] {
  if (!e.anexos || !e.pedido || !e.data) return [];
  const alvo = e.data.getTime(), comHora = !!e.hora;
  const doPedido = L.filter((f) => new RegExp(`pedido ${e.pedido}\\b`).test(f.nota ?? ""));
  const perto = doPedido.map((f) => ({ f, dt: Math.abs(new Date(f.quando).getTime() - alvo) }))
    .filter(({ f, dt }) => {
      if (comHora) return dt <= 5 * 60_000;
      const q = new Date(f.quando);
      return q.getFullYear() === e.data!.getFullYear() && q.getMonth() === e.data!.getMonth() && q.getDate() === e.data!.getDate();
    })
    .sort((a, b) => a.dt - b.dt).map((x) => x.f);
  return perto.slice(0, Math.max(e.anexos.n, 1));
}

function AnexosDaLinha({ fs }: { fs: FicheiroObra[] }) {
  const imagens = fs.filter((x) => x.tipo !== "ficheiro"), outros = fs.filter((x) => x.tipo === "ficheiro");
  const [minis, setMinis] = useState<Record<string, string>>({});
  const [grandes, setGrandes] = useState<string[] | null>(null);
  const [aberta, setAberta] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const vis = imagens.slice(0, 6);
  useEffect(() => {
    if (!vis.length) return;
    let vivo = true;
    const cs = vis.map((x) => x.caminho);
    miniaturas(cs).then(async (m) => {
      const falta = vis.filter((x) => !m[x.caminho] && x.tipo === "foto").map((x) => x.caminho);
      const u = falta.length ? await enderecos(falta) : {};
      if (vivo) setMinis({ ...m, ...u });
    }).catch((e) => console.warn("diário: miniaturas por ler", e));
    return () => { vivo = false; };
  }, [fs]); // eslint-disable-line react-hooks/exhaustive-deps
  const abrir = async (k: number) => {
    setErro(null);
    try {
      const fotos = imagens.filter((x) => x.tipo === "foto");
      const i = fotos.indexOf(imagens[k]);
      if (i < 0) { await abrirFicheiro(imagens[k]); return; }
      const u = grandes ? null : await enderecos(fotos.map((x) => x.caminho));
      const g = grandes ?? fotos.map((x) => u![x.caminho]).filter(Boolean);
      if (!g.length) throw new Error("sem endereço");
      setGrandes(g); setAberta(Math.min(i, g.length - 1));
    } catch (e) { console.warn("diário: fotografia por abrir", e); setErro("A fotografia não abriu. Tente outra vez."); }
  };
  const abrirFicheiro = async (f: FicheiroObra) => {
    setErro(null);
    const w = window.open("", "_blank");
    try {
      const u = await enderecos([f.caminho]);
      if (!u[f.caminho]) throw new Error("sem endereço");
      if (w) w.location.href = u[f.caminho]; else window.location.assign(u[f.caminho]);
    } catch (e) { w?.close(); console.warn("diário: ficheiro por abrir", e); setErro(`«${f.nome}» não abriu. Tente outra vez.`); }
  };
  if (!fs.length) return null;
  return (
    <div className="mt-2 space-y-2">
      {vis.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {vis.map((f, k) => (
            <button key={f.id} type="button" onClick={() => void abrir(k)} aria-label={`${f.tipo === "video" ? "Abrir o vídeo" : "Ampliar a fotografia"} ${f.nome}`}
              className="relative h-16 w-16 overflow-hidden rounded-lg bg-muted transition-transform hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-primary sm:h-20 sm:w-20">
              {minis[f.caminho] ? <img src={minis[f.caminho]} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="grid h-full w-full place-items-center text-muted-foreground">{f.tipo === "video" ? <Play className="h-5 w-5" /> : <Camera className="h-5 w-5" />}</span>}
              {f.tipo === "video" && minis[f.caminho] && <span className="absolute inset-0 grid place-items-center bg-black/25 text-white"><Play className="h-5 w-5" /></span>}
              {k === vis.length - 1 && imagens.length > vis.length && <span className="absolute inset-0 grid place-items-center bg-black/55 text-sm font-semibold text-white">+{imagens.length - vis.length}</span>}
            </button>
          ))}
        </div>
      )}
      {outros.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {outros.map((f) => (
            <button key={f.id} type="button" onClick={() => void abrirFicheiro(f)} className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full bg-botao-suave px-3 text-xs font-medium hover:bg-botao-suave-hover">
              <FileText className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{f.nome}</span>
            </button>
          ))}
        </div>
      )}
      {erro && <p role="alert" className="text-xs text-destructive">{erro}</p>}
      {aberta != null && grandes && <Ampliar fotos={grandes} i={aberta} fechar={() => setAberta(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ as peças */
function IncidenciasPorResolver({ L, ver }: { L: IncidenciaAberta[]; ver: (pedido: string) => void }) {
  if (!L.length) return null;
  return (
    <section aria-label="Incidências por resolver" className="space-y-2 rounded-2xl bg-destructive/[0.06] p-3 sm:p-4">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-destructive"><AlertTriangle className="h-4 w-4" aria-hidden="true" />
        {L.length === 1 ? "1 incidência por resolver" : `${L.length} incidências por resolver`}</p>
      <ul className="space-y-2">
        {L.map((x) => (
          <li key={x.pedido} className="cartao rounded-xl p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold">{x.tipo}</span>
              <Etiqueta className="bg-destructive/10 font-medium text-destructive">Por resolver</Etiqueta>
              {x.valorPendente != null && <Etiqueta className="bg-amber-500/10 font-medium text-amber-800 dark:text-amber-300">{euros(x.valorPendente)} pendentes</Etiqueta>}
              {x.retem && <Etiqueta className="bg-amber-500/10 font-medium text-amber-800 dark:text-amber-300">O cliente retém o pagamento</Etiqueta>}
            </div>
            <p className="mt-1.5 text-sm">{x.problema}</p>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">{x.criada ? `Aberta a ${dataCurta(x.criada)}` : "Sem data"} · Pedido {x.pedido}</span>
              <button type="button" onClick={() => ver(x.pedido)} className="min-h-11 rounded-full bg-botao-suave px-4 text-sm font-medium hover:bg-botao-suave-hover">
                Ver os {x.registos} {x.registos === 1 ? "registo" : "registos"}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CartaoEntrada({ e, anexos }: { e: EntradaVista; anexos: FicheiroObra[] }) {
  const [aberto, setAberto] = useState(false);
  const T = TIPO[e.tipo];
  const longo = e.texto.length > 200 || e.texto.split("\n").length > 3;
  const ess = e.essencial;
  return (
    <li className="cartao flex gap-3 rounded-2xl p-3 sm:p-4">
      <span aria-hidden="true" className={cn("mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full", T.cor)}>{T.icone}</span>
      <div className="min-w-0 flex-1">
        {e.contexto && e.titulo !== e.contexto && <p className="text-xs font-medium text-muted-foreground">{e.contexto}</p>}
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 break-words text-[15px] font-medium leading-snug"><span className="sr-only">{T.nome}: </span>{e.titulo}</p>
          {e.hora && <span className="shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">{e.hora}</span>}
        </div>
        {ess && (ess.porResolver || ess.valorPendente != null || ess.retem) && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {ess.porResolver && <Etiqueta className="bg-destructive/10 font-medium text-destructive">Por resolver</Etiqueta>}
            {ess.valorPendente != null && <Etiqueta className="bg-amber-500/10 font-medium text-amber-800 dark:text-amber-300">{euros(ess.valorPendente)} pendentes</Etiqueta>}
            {ess.retem && <Etiqueta className="bg-amber-500/10 font-medium text-amber-800 dark:text-amber-300">O cliente retém o pagamento</Etiqueta>}
          </div>
        )}
        {e.texto && (
          <>
            <p className={cn("mt-1 whitespace-pre-line break-words text-sm text-foreground/85", longo && !aberto && "line-clamp-3")}>{e.texto}</p>
            {longo && (
              <button type="button" aria-expanded={aberto} onClick={() => setAberto(!aberto)} className="-ml-1 min-h-11 px-1 text-sm font-medium text-primary hover:underline">
                {aberto ? "Ver menos" : "Ver tudo"}
              </button>
            )}
          </>
        )}
        {e.anexos && !anexos.length && e.anexos.nomes.length > 0 && <p className="mt-1 truncate text-xs text-muted-foreground">{e.anexos.nomes.join(", ")}</p>}
        {anexos.length > 0 && <AnexosDaLinha fs={anexos} />}
        {e.fotos.length > 0 && <Miniaturas fotos={e.fotos} tam="h-16 w-16 sm:h-20 sm:w-20" />}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Etiqueta className={e.origem === "Infraspeak" ? "bg-sky-500/10 text-sky-800 dark:text-sky-300" : undefined}>{e.origem}</Etiqueta>
          {e.quem && e.quem !== e.origem && <span className="text-xs text-muted-foreground">{e.quem}</span>}
          {e.pedido && <Etiqueta className="bg-transparent px-0 tabular-nums">Pedido {e.pedido}</Etiqueta>}
        </div>
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ a lista */
export function DiarioLista({ d }: { d: Negocio }) {
  const L = useMemo(() => entradasDoDiario(d), [d]);
  const abertas = useMemo(() => incidenciasEmAberto(d, L), [d, L]);
  const n = useMemo(() => contarFiltros(L), [L]);
  const [filtro, setFiltro] = useState<FiltroDiario>("tudo");
  const [q, setQ] = useState("");
  const [mostrar, setMostrar] = useState(POR_PAGINA);
  const vis = useMemo(() => filtrarEntradas(L, filtro, q), [L, filtro, q]);
  const pagina = vis.slice(0, mostrar);
  const dias = useMemo(() => porDia(pagina), [pagina]);
  const precisaAnexos = useMemo(() => L.some((e) => e.anexos && e.origem === "Infraspeak"), [L]);
  const anexos = useAnexosInfraspeak(d, precisaAnexos);
  const anexosDe = useMemo(() => {
    const m = new Map<string, FicheiroObra[]>();
    if (anexos) for (const e of pagina) if (e.anexos) m.set(e.id, anexosDaLinha(e, anexos));
    return m;
  }, [anexos, pagina]);
  const hoje = new Date();
  const ver = (pedido: string) => { setFiltro("tudo"); setQ(pedido); setMostrar(POR_PAGINA); };

  if (!L.length) return <p className="text-sm text-muted-foreground">Ainda nada no diário. As horas, as notas e as fotografias dos técnicos aparecem aqui.</p>;
  return (
    <div className="space-y-4">
      <IncidenciasPorResolver L={abertas} ver={ver} />
      <div className="space-y-2">
        <div role="group" aria-label="Filtrar o diário" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible">
          {FILTROS_DIARIO.filter((f) => f.id === "tudo" || n[f.id] > 0).map((f) => (
            <button key={f.id} type="button" aria-pressed={filtro === f.id} onClick={() => { setFiltro(f.id); setMostrar(POR_PAGINA); }}
              className={cn("inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors",
                filtro === f.id ? "bg-primary text-primary-foreground" : "bg-botao-suave hover:bg-botao-suave-hover")}>
              {f.nome}<span className={cn("tabular-nums text-xs", filtro === f.id ? "text-primary-foreground/80" : "text-muted-foreground")}>{n[f.id]}</span>
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setMostrar(POR_PAGINA); }} placeholder="Pesquisar no diário (texto, pessoa, pedido)"
            aria-label="Pesquisar no diário" className="h-11 w-full rounded-full border border-input bg-card pl-9 pr-11 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary" />
          {q && <button type="button" onClick={() => setQ("")} aria-label="Limpar a pesquisa" className="absolute right-0 top-0 grid h-11 w-11 place-items-center rounded-full text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>}
        </div>
      </div>
      {!vis.length ? (
        <p className="text-sm text-muted-foreground">Nada no diário com {q ? "esta pesquisa" : "este filtro"}.{" "}
          <button type="button" onClick={() => { setFiltro("tudo"); setQ(""); }} className="min-h-11 font-medium text-primary hover:underline">Ver tudo</button></p>
      ) : (
        <div className="space-y-5">
          {dias.map((g) => (
            <section key={g.dia || "sem"} aria-label={rotuloDoDia(g.dia, hoje)} className="space-y-2">
              <h3 className="flex items-baseline justify-between gap-2 px-1 text-sm font-semibold">
                <span>{rotuloDoDia(g.dia, hoje)}</span>
                <span className="text-xs font-normal text-muted-foreground">{g.L.length === 1 ? "1 registo" : `${g.L.length} registos`}</span>
              </h3>
              <ol className="space-y-2">
                {g.L.map((e) => <CartaoEntrada key={e.id} e={e} anexos={anexosDe.get(e.id) ?? []} />)}
              </ol>
            </section>
          ))}
          {vis.length > mostrar && (
            <button type="button" onClick={() => setMostrar(mostrar + POR_PAGINA)} className="min-h-11 w-full rounded-full bg-botao-suave text-sm font-medium hover:bg-botao-suave-hover">
              Ver mais ({vis.length - mostrar})
            </button>
          )}
        </div>
      )}
    </div>
  );
}
