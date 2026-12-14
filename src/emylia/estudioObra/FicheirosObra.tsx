// 10/12/2026 (Rúben: «colocar na área das obras, numa tab que diz documentos, permitir upload de fotos etc.»).
// Estúdio da obra › Documentos › «Fotografias e ficheiros»: juntar vários de uma vez (ou largar em cima, no computador), tirar uma
// fotografia com o telemóvel, ver as fotografias em grelha e em grande (setas, Esc fecha), abrir e descarregar os ficheiros, apagar.
// Os vídeos entram na mesma grelha (miniatura do fotograma e um sinal de «tocar») e tocam na mesma janela.
// Os dados vivem em ficheirosObraDados.ts. O cliente não vê nada disto (visible_to_client = false).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, ChevronLeft, ChevronRight, Download, ExternalLink, FileSpreadsheet, FileText, ImageIcon, Loader2, Paperclip, Play, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Negocio } from "../motor";
import type { Ctx } from "../pecas";
import { NaFrente } from "../NaFrente";
import { podeNeg } from "../permissoes";
import { modoReal, orgDoModoReal } from "../acessosPortal";
import { souSupervisorDe } from "../supervisorObra";
import { ACEITA, apagarFicheiro, enderecos, formatoDe, juntarFicheiro, lerFicheiros, miniaturas, negocioIdDe, quemSouEu, tamanhoLegivel, type FicheiroObra } from "./ficheirosObraDados";

type Filtro = "tudo" | "foto" | "video" | "ficheiro" | "infraspeak";
const POR_PAGINA = 60;
const dataDe = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? "" : d.toLocaleDateString("pt-PT", { day: "numeric", month: "short", year: "numeric" }); };

export function FicheirosDaObra({ ctx, d }: { ctx: Ctx; d: Negocio }) {
  const org = orgDoModoReal();
  const real = modoReal() && !!org;
  const planeia = podeNeg(ctx.S.role, "obra.planear");
  const podeJuntar = planeia || podeNeg(ctx.S.role, "obra.executar") || souSupervisorDe(d);
  const [negId, setNegId] = useState<string | null>(null);
  const [L, setL] = useState<FicheiroObra[] | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  // miniaturas da grelha; "" = já se pediu e não veio (fica o ícone até chegar o endereço inteiro)
  const [minis, setMinis] = useState<Record<string, string>>({});
  const [erroLer, setErroLer] = useState<string | null>(null);
  const [envio, setEnvio] = useState<{ feitos: number; total: number } | null>(null);
  const [resultado, setResultado] = useState<{ ok: number; falhas: string[] } | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("tudo");
  const [mostrar, setMostrar] = useState(POR_PAGINA);
  const [aberta, setAberta] = useState<number | null>(null);
  const [eu, setEu] = useState<string | null>(null);
  const [largar, setLargar] = useState(false);
  const escolher = useRef<HTMLInputElement>(null), camara = useRef<HTMLInputElement>(null);

  const ler = useCallback(async () => {
    if (!real || !org) return;
    try {
      const id = await negocioIdDe(org, d.id);
      setNegId(id);
      if (!id) { setL([]); return; }
      const fs = await lerFicheiros(org, id);
      setL(fs);
      setErroLer(null);
    } catch (e) {
      setErroLer(`Não foi possível ler as fotografias e os ficheiros: ${e instanceof Error ? e.message : String(e)}`);
      setL((x) => x ?? []);
    }
  }, [real, org, d.id]);
  useEffect(() => { void ler(); }, [ler]);
  useEffect(() => { if (real) void quemSouEu().then(setEu).catch((e) => { console.error("ficheirosObra: quem sou eu", e); setEu(null); }); }, [real]);

  const fotos = useMemo(() => (L ?? []).filter((x) => x.tipo === "foto"), [L]);
  const videos = useMemo(() => (L ?? []).filter((x) => x.tipo === "video"), [L]);
  const outros = useMemo(() => (L ?? []).filter((x) => x.tipo === "ficheiro"), [L]);
  const nInfra = useMemo(() => (L ?? []).filter((x) => x.deInfraspeak).length, [L]);
  const visiveis = useMemo(() => (L ?? []).filter((x) => filtro === "tudo" || (filtro === "infraspeak" ? x.deInfraspeak : x.tipo === filtro)), [L, filtro]);
  // a grelha: fotografias e vídeos
  const fotosVis = useMemo(() => visiveis.filter((x) => x.tipo !== "ficheiro").slice(0, mostrar), [visiveis, mostrar]);
  const outrosVis = useMemo(() => visiveis.filter((x) => x.tipo === "ficheiro"), [visiveis]);
  const nFotosVis = visiveis.filter((x) => x.tipo !== "ficheiro").length;

  // as miniaturas guardadas das fotografias e dos vídeos à vista (pedidas só as que faltam); uma fotografia sem miniatura
  // mostra-se inteira, um vídeo sem miniatura fica com o ícone
  useEffect(() => {
    const falta = fotosVis.map((x) => x.caminho).filter((c) => !(c in minis));
    if (!falta.length) return;
    let vivo = true;
    setMinis((a) => ({ ...a, ...Object.fromEntries(falta.map((c) => [c, ""])) }));
    const deFoto = new Set(fotosVis.filter((x) => x.tipo === "foto").map((x) => x.caminho));
    const inteiras = (cs: string[]) => { if (cs.length) enderecos(cs).then((u) => { if (vivo) setMinis((a) => ({ ...a, ...u })); }).catch((e) => console.warn("fotografias sem endereço", e)); };
    miniaturas(falta)
      .then((m) => { if (!vivo) return; setMinis((a) => ({ ...a, ...m })); inteiras(falta.filter((c) => !m[c] && deFoto.has(c))); })
      .catch((e) => { console.warn("miniaturas sem endereço", e); if (vivo) inteiras(falta.filter((c) => deFoto.has(c))); });
    return () => { vivo = false; };
  }, [fotosVis]); // eslint-disable-line react-hooks/exhaustive-deps

  // a fotografia aberta (e as vizinhas) em tamanho inteiro; as que não vierem ficam marcadas (a janela diz que falhou e deixa tentar outra vez)
  const [semUrl, setSemUrl] = useState<Record<string, true>>({});
  const [tentar, setTentar] = useState(0);
  useEffect(() => {
    if (aberta == null) return;
    const falta = [aberta - 1, aberta, aberta + 1].map((i) => fotosVis[i]?.caminho).filter((c): c is string => !!c && !urls[c]);
    if (!falta.length) return;
    let vivo = true;
    setSemUrl((a) => { const b = { ...a }; for (const c of falta) delete b[c]; return b; });
    enderecos(falta)
      .then((u) => { if (!vivo) return; setUrls((a) => ({ ...a, ...u })); const sem = falta.filter((c) => !u[c]); if (sem.length) setSemUrl((a) => ({ ...a, ...Object.fromEntries(sem.map((c) => [c, true as const])) })); })
      .catch((e) => { console.error("ficheirosObra: fotografia sem endereço", e); if (vivo) setSemUrl((a) => ({ ...a, ...Object.fromEntries(falta.map((c) => [c, true as const])) })); });
    return () => { vivo = false; };
  }, [aberta, fotosVis, tentar]); // eslint-disable-line react-hooks/exhaustive-deps

  const juntar = async (lista: FileList | File[] | null) => {
    const fs = Array.from(lista ?? []);
    if (!fs.length || !org || !negId || !podeJuntar) return;
    setResultado(null); setEnvio({ feitos: 0, total: fs.length });
    const novos: FicheiroObra[] = [], erros: string[] = [];
    for (let i = 0; i < fs.length; i++) {
      try { novos.push(await juntarFicheiro(org, negId, fs[i])); } catch (e) { erros.push(e instanceof Error ? e.message : String(e)); }
      setEnvio({ feitos: i + 1, total: fs.length });
    }
    setEnvio(null);
    if (novos.length) {
      setL((a) => [...[...novos].reverse(), ...(a ?? [])]);
      d.hist.push({ t: `${novos.length === 1 ? "Juntou" : `Juntou ${novos.length} ficheiros:`} ${novos.slice(0, 3).map((x) => x.nome).join(", ")}${novos.length > 3 ? "…" : ""} (Documentos da obra)`, q: new Date().toLocaleDateString("pt-PT"), k: "a" });
    }
    setResultado({ ok: novos.length, falhas: erros });
    if (escolher.current) escolher.current.value = "";
    if (camara.current) camara.current.value = "";
  };

  const apagar = async (x: FicheiroObra) => {
    await apagarFicheiro(x);
    setL((a) => (a ?? []).filter((y) => y.id !== x.id));
  };
  const podeApagar = (x: FicheiroObra) => planeia || (!!eu && x.autor === eu && !x.deInfraspeak);

  if (!real) {
    return (
      <section aria-label="Fotografias e ficheiros da obra" className="space-y-2">
        <h2 className="text-[15px] font-semibold">Fotografias e ficheiros</h2>
        <p className="rounded-xl bg-muted/50 px-4 py-3 text-[15px] text-muted-foreground">As fotografias e os ficheiros da obra guardam-se numa conta real.</p>
      </section>
    );
  }

  const chip = (f: Filtro, rot: string, n: number) => (
    <button key={f} type="button" aria-pressed={filtro === f} onClick={() => { setFiltro(f); setMostrar(POR_PAGINA); }}
      className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        filtro === f ? "border-foreground bg-foreground text-background" : "border-transparent bg-botao-suave hover:bg-botao-suave-hover")}>
      {rot}<span className="tabular-nums opacity-70">{n}</span>
    </button>
  );

  return (
    <section aria-label="Fotografias e ficheiros da obra" className={cn("space-y-3 rounded-2xl transition-colors", largar && "bg-primary/5 ring-2 ring-primary/40")}
      onDragOver={(e) => { if (podeJuntar && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setLargar(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setLargar(false); }}
      onDrop={(e) => { if (!podeJuntar) return; e.preventDefault(); setLargar(false); void juntar(e.dataTransfer.files); }}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold">Fotografias e ficheiros</h2>
          <p className="text-sm text-muted-foreground">Da obra, para a equipa. O cliente não os vê.{podeJuntar ? <span className="hidden sm:inline"> Pode largar ficheiros aqui.</span> : null}</p>
        </div>
        {podeJuntar && (
          <div className="flex flex-wrap gap-2">
            <input ref={escolher} type="file" multiple accept={ACEITA} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void juntar(e.target.files)} />
            <input ref={camara} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void juntar(e.target.files)} />
            <Button type="button" variant="outline" className="min-h-11 rounded-full sm:hidden" disabled={!!envio || !negId} onClick={() => camara.current?.click()}>
              <Camera className="mr-1.5 h-4 w-4" aria-hidden="true" />Tirar fotografia
            </Button>
            <Button type="button" className="min-h-11 rounded-full" disabled={!!envio || !negId} onClick={() => escolher.current?.click()}>
              {envio ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : <Paperclip className="mr-1.5 h-4 w-4" aria-hidden="true" />}
              {envio ? `A juntar ${envio.feitos + (envio.feitos < envio.total ? 1 : 0)} de ${envio.total}…` : "Juntar fotografias ou ficheiros"}
            </Button>
          </div>
        )}
      </div>

      {resultado && (
        <div role="status" className={cn("rounded-xl px-4 py-2 text-sm", resultado.falhas.length ? "bg-destructive/10 text-destructive" : "bg-success/10 text-success")}>
          <p className="font-medium">
            {resultado.ok > 0 && `${resultado.ok === 1 ? "Ficou guardado 1" : `Ficaram guardados ${resultado.ok}`} na obra.`}
            {resultado.ok > 0 && resultado.falhas.length > 0 && " "}
            {resultado.falhas.length > 0 && `${resultado.falhas.length === 1 ? "1 não entrou" : `${resultado.falhas.length} não entraram`}:`}
          </p>
          {resultado.falhas.map((a, i) => <p key={i}>{a}</p>)}
        </div>
      )}
      {erroLer && <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-2 text-sm text-destructive">{erroLer} <button type="button" className="underline" onClick={() => void ler()}>Tentar outra vez</button></p>}

      {L === null ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />A ler…</p>
      ) : !L.length ? (erroLer ? null :
        <p className="rounded-xl bg-muted/50 px-4 py-3 text-[15px] text-muted-foreground">{negId ? "Ainda não há fotografias nem ficheiros nesta obra." : "Este negócio ainda não está gravado na base."}</p>
      ) : (
        <>
          <div role="group" aria-label="Mostrar" className="flex flex-wrap gap-2">
            {chip("tudo", "Tudo", L.length)}
            {fotos.length > 0 && chip("foto", "Fotografias", fotos.length)}
            {videos.length > 0 && chip("video", "Vídeos", videos.length)}
            {outros.length > 0 && chip("ficheiro", "Ficheiros", outros.length)}
            {nInfra > 0 && chip("infraspeak", "Do Infraspeak", nInfra)}
          </div>

          {fotosVis.length > 0 && (
            <ul aria-label="Fotografias e vídeos" className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
              {fotosVis.map((x, i) => (
                <li key={x.id}>
                  <button type="button" onClick={() => setAberta(i)} aria-label={`Abrir ${x.tipo === "video" ? "o vídeo" : "a fotografia"} ${x.nome}, de ${dataDe(x.quando)}`}
                    className={cn("group relative block aspect-square w-full overflow-hidden rounded-xl ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary", x.tipo === "video" ? "bg-neutral-800" : "bg-muted")}>
                    {minis[x.caminho]
                      ? <img src={minis[x.caminho]} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform group-hover:scale-[1.03]" />
                      : x.tipo === "video" ? null
                      : <span className="grid h-full w-full place-items-center text-muted-foreground"><ImageIcon className="h-6 w-6" aria-hidden="true" /></span>}
                    {x.tipo === "video" && <span className="absolute left-1/2 top-1/2 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/60 text-white"><Play className="ml-0.5 h-5 w-5" aria-hidden="true" /></span>}
                    {x.deInfraspeak && <span className="absolute left-1 top-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white">Infraspeak</span>}
                    <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent px-1.5 pb-1 pt-4 text-left text-[11px] text-white">{dataDe(x.quando)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {nFotosVis > fotosVis.length && (
            <Button type="button" variant="outline" className="min-h-11 w-full rounded-full" onClick={() => setMostrar((m) => m + POR_PAGINA)}>
              Ver mais ({nFotosVis - fotosVis.length})
            </Button>
          )}

          {outrosVis.length > 0 && (
            <ul aria-label="Ficheiros" className="space-y-2">
              {outrosVis.map((x) => <LinhaFicheiro key={x.id} x={x} podeApagar={podeApagar(x)} apagar={apagar} />)}
            </ul>
          )}
        </>
      )}

      {aberta != null && fotosVis[aberta] && (
        <FotoGrande L={fotosVis} i={aberta} urls={urls} minis={minis} falhou={!!semUrl[fotosVis[aberta].caminho]} tentar={() => setTentar((t) => t + 1)} mudar={setAberta} fechar={() => setAberta(null)} podeApagar={podeApagar} apagar={async (x) => { await apagar(x); setAberta(null); }} />
      )}
    </section>
  );
}

async function abrirEm(x: FicheiroObra, descarregar: boolean) {
  // a janela abre já (no clique), senão o browser bloqueia-a; o endereço chega a seguir
  const w = descarregar ? null : window.open("", "_blank");
  if (w) w.opener = null;
  try {
    const u = (await enderecos([x.caminho], descarregar))[x.caminho];
    if (!u) throw new Error("sem endereço");
    if (w) w.location.href = u; else window.location.assign(u);
  } catch (e) {
    console.error("ficheirosObra: abrir", x.caminho, e);
    w?.close();
    window.alert(`Não foi possível abrir «${x.nome}». Tente outra vez.`);
  }
}

function Apagar({ x, apagar, escuro }: { x: FicheiroObra; apagar: (x: FicheiroObra) => Promise<void>; escuro?: boolean }) {
  const [pergunta, setPergunta] = useState(false), [a, setA] = useState(false), [erro, setErro] = useState<string | null>(null);
  if (!pergunta) return (
    <Button type="button" size="sm" variant="ghost" className={cn("min-h-11 min-w-11 rounded-full", escuro && "text-white hover:bg-white/10 hover:text-white")} aria-label={`Apagar ${x.nome}`} onClick={() => setPergunta(true)}>
      <Trash2 className="h-4 w-4" aria-hidden="true" />
    </Button>
  );
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-2 text-sm", escuro && "text-white")}>
      {erro ?? `Apagar ${x.tipo === "foto" ? "esta fotografia" : x.tipo === "video" ? "este vídeo" : "este ficheiro"}? Não se desfaz.`}
      <Button type="button" size="sm" variant="destructive" className="min-h-11 rounded-full" disabled={a}
        onClick={async () => { setA(true); try { await apagar(x); } catch (e) { setErro(e instanceof Error ? e.message : String(e)); setA(false); } }}>
        {a ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : "Apagar"}
      </Button>
      <Button type="button" size="sm" variant="ghost" className={cn("min-h-11 rounded-full", escuro && "text-white hover:bg-white/10 hover:text-white")} onClick={() => { setPergunta(false); setErro(null); }}>Não</Button>
    </span>
  );
}

function LinhaFicheiro({ x, podeApagar, apagar }: { x: FicheiroObra; podeApagar: boolean; apagar: (x: FicheiroObra) => Promise<void> }) {
  const fmt = formatoDe(x.nome, x.mime);
  const Icone = fmt === "Excel" ? FileSpreadsheet : FileText;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-card p-2 pr-3 ring-1 ring-border">
      <button type="button" onClick={() => void abrirEm(x, false)} aria-label={`Abrir ${x.nome}`}
        className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-lg px-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Icone className="h-5 w-5" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium">{x.nome}</span>
          <span className="block text-sm text-muted-foreground">{fmt} · {tamanhoLegivel(x.tamanho)} · {dataDe(x.quando)}{x.deInfraspeak ? " · Infraspeak" : ""}</span>
        </span>
      </button>
      <span className="flex items-center gap-1">
        <Button type="button" size="sm" variant="ghost" className="min-h-11 min-w-11 rounded-full" aria-label={`Abrir ${x.nome} noutro separador`} onClick={() => void abrirEm(x, false)}><ExternalLink className="h-4 w-4" aria-hidden="true" /></Button>
        <Button type="button" size="sm" variant="ghost" className="min-h-11 min-w-11 rounded-full" aria-label={`Descarregar ${x.nome}`} onClick={() => void abrirEm(x, true)}><Download className="h-4 w-4" aria-hidden="true" /></Button>
        {podeApagar && <Apagar x={x} apagar={apagar} />}
      </span>
    </li>
  );
}

/** A fotografia (ou o vídeo, a tocar) em grande, por cima de tudo: setas (e as teclas), Esc fecha. */
function FotoGrande({ L, i, urls, minis, falhou, tentar, mudar, fechar, podeApagar, apagar }: {
  L: FicheiroObra[]; i: number; urls: Record<string, string>; minis: Record<string, string>; falhou: boolean; tentar: () => void; mudar: (i: number) => void; fechar: () => void;
  podeApagar: (x: FicheiroObra) => boolean; apagar: (x: FicheiroObra) => Promise<void>;
}) {
  const x = L[i];
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fechar(); }
      else if (e.key === "ArrowLeft" && i > 0) mudar(i - 1);
      else if (e.key === "ArrowRight" && i < L.length - 1) mudar(i + 1);
    };
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, [i, L.length, mudar, fechar]);
  const seta = "grid h-12 w-12 place-items-center rounded-full bg-black/50 text-white hover:bg-black/70 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white";
  return (
    <NaFrente>
      <div role="dialog" aria-modal="true" aria-label={`${x.tipo === "video" ? "Vídeo" : "Fotografia"} ${i + 1} de ${L.length}: ${x.nome}`} className="fixed inset-0 z-[60] flex flex-col bg-black/90" onClick={fechar}>
        <div className="flex items-center gap-2 p-3 text-white" onClick={(e) => e.stopPropagation()}>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{x.nome}</p>
            <p className="text-xs text-white/70">{i + 1} de {L.length} · {dataDe(x.quando)}{x.deInfraspeak ? " · Infraspeak" : ""}</p>
          </div>
          <Button type="button" size="sm" variant="ghost" className="min-h-11 min-w-11 rounded-full text-white hover:bg-white/10 hover:text-white" aria-label={`Descarregar ${x.nome}`} onClick={() => void abrirEm(x, true)}><Download className="h-5 w-5" aria-hidden="true" /></Button>
          {podeApagar(x) && <Apagar x={x} apagar={apagar} escuro />}
          <Button type="button" size="sm" variant="ghost" className="min-h-11 min-w-11 rounded-full text-white hover:bg-white/10 hover:text-white" aria-label="Fechar" onClick={fechar}><X className="h-5 w-5" aria-hidden="true" /></Button>
        </div>
        <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-3">
          {x.tipo === "video" && urls[x.caminho]
            ? <video key={x.caminho} src={urls[x.caminho]} poster={minis[x.caminho] || undefined} controls playsInline preload="metadata" aria-label={x.nome} className="max-h-full max-w-full rounded-lg bg-black" onClick={(e) => e.stopPropagation()} />
            : x.tipo !== "video" && (urls[x.caminho] || minis[x.caminho])
            ? <img key={x.caminho} src={urls[x.caminho] || minis[x.caminho]} alt={x.nota ?? x.nome} className="max-h-full max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
            : falhou
              ? <div role="alert" className="space-y-3 text-center text-white" onClick={(e) => e.stopPropagation()}>
                  <p>Não foi possível abrir {x.tipo === "video" ? "este vídeo" : "esta fotografia"}.</p>
                  <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={tentar}>Tentar outra vez</Button>
                </div>
              : <Loader2 className="h-8 w-8 animate-spin text-white" aria-label="A abrir" />}
          <button type="button" className={cn(seta, "absolute left-2 top-1/2 -translate-y-1/2")} aria-label="Anterior" disabled={i === 0} onClick={(e) => { e.stopPropagation(); mudar(i - 1); }}><ChevronLeft className="h-6 w-6" aria-hidden="true" /></button>
          <button type="button" className={cn(seta, "absolute right-2 top-1/2 -translate-y-1/2")} aria-label="Seguinte" disabled={i === L.length - 1} onClick={(e) => { e.stopPropagation(); mudar(i + 1); }}><ChevronRight className="h-6 w-6" aria-hidden="true" /></button>
        </div>
        {x.nota && !x.deInfraspeak && <p className="px-4 pb-4 text-center text-sm text-white/80" onClick={(e) => e.stopPropagation()}>{x.nota}</p>}
      </div>
    </NaFrente>
  );
}
