// O edifício em 3D a partir de um vídeo do telemóvel, de fotografias ou de uma planta. Três passos na mesma janela: escolher,
// esperar, ver e guardar. O Claude desenha; quem está aqui confirma e depois afina no Construir.
import { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Camera, Check, FileText, Image as ImagemIcone, Sparkles, Video, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { mensagemErro, useAtivos } from "@/hooks/bms/useBms";
import { useGerarEdificio, useJuntarVistos, type Previa } from "@/hooks/bms/useGerarEdificioBms";
import { TEXTO_PLANTA_MUDOU, useGravarPlanta, usePlantaEdificio } from "@/hooks/bms/usePlantaBms";
import { cn } from "@/lib/utils";
import { JANELA } from "../contratos/JanelaForm";
import { carregarMundo, novoMundo, temWebGL } from "../mundo/carregarMundo";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, Campo, Carregando } from "../pecas";
import { BotaoCamara, CamaraLevantamento, ListaGravacoes, proximaDivisao, temCamara, type Gravacao } from "./CamaraLevantamento";
import { MAX_DESENHO, aPreparar as textoAPreparar, espacoParaFicheiros, espalhar, origemDoFicheiro, peso, prepararImagens, type ImagemPronta, type Origem } from "./imagens";
import type { Construcao } from "../tresd/regrasConstrucao";
import { ativosDoDesenho, comAspetosDe, comRotacoes, jaNaLista, porJuntar, semOsJuntos } from "./regrasGerado";

const ICONE: Record<Origem, typeof Video> = { video: Video, foto: ImagemIcone, planta: FileText };
/** Os erros da base passam pelo mensagemErro; os nossos já vêm escritos para quem lê. */
const diz = (e: unknown) => (e instanceof Error && !(e as { code?: string }).code ? e.message : mensagemErro(e));
const NADA = () => Promise.resolve(false);
/** Mesmo com a câmara cheia de momentos, os ficheiros que se escolheram têm sempre estes lugares. */
const PARA_FICHEIROS = 12;

interface Preparo { ficheiros: readonly File[]; lugares: number; espaco: number; parar: AbortController; andar: string; ouvir?: (t: string) => void; acabou: boolean; falhou: boolean; pronto: ReturnType<typeof prepararImagens> }
/** As imagens começam a preparar-se mal se escolhem os ficheiros, enquanto se escrevem as notas: ao carregar em «Desenhar» já estão prontas, ou falta pouco. `parado`: com a câmara aberta, o telemóvel é todo dela. */
function usePreparo(ficheiros: readonly File[], lugares: number, espaco: number, parado: boolean): () => Preparo {
  const atual = useRef<Preparo | null>(null);
  const preparar = useCallback((): Preparo => {
    const ja = atual.current;
    if (ja && !ja.falhou && ja.ficheiros === ficheiros && ja.lugares === lugares && ja.espaco === espaco) return ja;
    ja?.parar.abort();
    const parar = new AbortController(), p = { ficheiros, lugares, espaco, parar, andar: "A preparar as imagens…", acabou: false, falhou: false } as Preparo;
    p.pronto = prepararImagens(ficheiros, (a, b) => { p.andar = textoAPreparar(a, b); p.ouvir?.(p.andar); }, lugares, espaco, true, parar.signal);
    // o erro diz-se a quem carregar em «Desenhar»; a seguir pode-se tentar outra vez
    p.pronto.then(() => { p.acabou = true; }, () => { p.falhou = true; });
    return (atual.current = p);
  }, [ficheiros, lugares, espaco]);
  useEffect(() => {
    const largar = () => { if (atual.current && !atual.current.acabou) { atual.current.parar.abort(); atual.current = null; } };
    if (!ficheiros.length || parado) { largar(); return; }
    const t = window.setTimeout(preparar, 300);
    return () => window.clearTimeout(t);
  }, [preparar, ficheiros, parado]);
  useEffect(() => () => { atual.current?.parar.abort(); atual.current = null; }, []);
  return preparar;
}

/** As imagens que o cliente já mandou pelo portal: seguem para o desenho sem ninguém as descarregar. */
export interface ImagensDoCliente { quantas: number; ler: (max: number) => Promise<ImagemPronta[]> }
export type EstadoDesenho = "a_desenhar" | "pronto" | "falhou" | null;

/** O mesmo desenho, comandado por quem o abre. Escondido continua a trabalhar: enquanto isso, faz-se a lista. */
export function DesenharEdificio({ edificioId, nome, negocioId, escondida, aoEsconder, aoEstado, fechar, doCliente }: { edificioId: string; nome: string; negocioId?: string; escondida: boolean; aoEsconder: () => void; aoEstado: (e: EstadoDesenho) => void; fechar: () => void; doCliente?: ImagensDoCliente }) {
  const planta = usePlantaEdificio(edificioId);
  // a planta volta a ler-se quando se guarda: a janela fica com a que havia ao abrir
  if (!planta.data) return planta.error ? <p role="alert" className="text-sm text-destructive">Não foi possível ler o 3D deste edifício ({mensagemErro(planta.error)}).</p> : null;
  return <Janela edificioId={edificioId} nome={nome} negocioId={negocioId} antiga={planta.data.construcao} versao={planta.data.versao} substitui={!!planta.data.construcao || planta.data.ilegivel} semTabela={planta.data.semTabela} reler={async () => { const r = await planta.refetch(); if (!r.data || r.error) throw r.error ?? new Error("Não se conseguiu ler o edifício. Tenta outra vez."); return r.data.versao; }}
    fechar={fechar} escondida={escondida} aoEsconder={aoEsconder} aoEstado={aoEstado} doCliente={doCliente} />;
}

/** `botao`: outro convite no lugar do da ficha do edifício (o levantamento do Pipeline). */
export function GerarEdificio({ edificioId, nome, negocioId, botao }: { edificioId: string; nome: string; negocioId?: string; botao?: (abrir: () => void, ha: boolean) => ReactNode }) {
  const planta = usePlantaEdificio(edificioId), [aberta, setAberta] = useState(false);
  if (!planta.data) return botao && planta.error ? <p role="alert" className="text-sm text-destructive">Não foi possível ler o 3D deste edifício ({mensagemErro(planta.error)}).</p> : null;
  const ha = !!planta.data.construcao;
  return (
    <>
      {botao ? botao(() => setAberta(true), ha) : ha ? <BotaoSecundario type="button" onClick={() => setAberta(true)}><Sparkles aria-hidden className="h-4 w-4" />Refazer com vídeo, fotos ou planta</BotaoSecundario>
        : <section className="flex flex-wrap items-center gap-4 rounded-[2rem] bg-[hsl(var(--bms-lilas))] p-5 text-[hsl(var(--bms-lilas-t))] shadow-cartao sm:p-6">
          <span aria-hidden className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-card shadow-cartao"><Camera className="h-6 w-6" /></span>
          <div className="min-w-0 flex-1 basis-56"><h3 className="text-lg font-bold">Põe o edifício em 3D</h3><p className="text-sm">Um vídeo a andar pelas salas, fotografias ou a planta. O Claude desenha e tu afinas.</p></div>
          <BotaoPrincipal type="button" onClick={() => setAberta(true)} className="max-sm:w-full">Criar o 3D</BotaoPrincipal>
        </section>}
      {aberta ? <Janela edificioId={edificioId} nome={nome} negocioId={negocioId} antiga={planta.data.construcao} versao={planta.data.versao} substitui={ha || planta.data.ilegivel} semTabela={planta.data.semTabela} reler={async () => { const r = await planta.refetch(); if (!r.data || r.error) throw r.error ?? new Error("Não se conseguiu ler o edifício. Tenta outra vez."); return r.data.versao; }} fechar={() => setAberta(false)} /> : null}
    </>
  );
}

function Janela({ edificioId, nome, negocioId, antiga, versao, substitui, semTabela, reler, fechar, escondida = false, aoEsconder, aoEstado, doCliente }: { edificioId: string; nome: string; negocioId?: string; /** O 3D que lá estava. */ antiga: Construcao | null; versao: number | null; substitui: boolean; semTabela: boolean; reler: () => Promise<number | null>; fechar: () => void; escondida?: boolean; aoEsconder?: () => void; aoEstado?: (e: EstadoDesenho) => void; doCliente?: ImagensDoCliente }) {
  const [ficheiros, setFicheiros] = useState<File[]>([]), [notas, setNotas] = useState(""), [erro, setErro] = useState<string | null>(null);
  const [aPreparar, setAPreparar] = useState<string | null>(null), [deFora, setDeFora] = useState(0);
  const [escolhidos, setEscolhidos] = useState<ReadonlySet<string>>(new Set()), [guardada, setGuardada] = useState(false);
  // a versão de quando a janela abriu: se outra pessoa guardar entretanto, a base recusa em vez de apagar o trabalho dela
  const [avisado, setAvisado] = useState(false), [versaoLida, setVersaoLida] = useState(versao), [jaHavia, setJaHavia] = useState(substitui);
  const ativos = useAtivos(edificioId), gerar = useGerarEdificio(), gravar = useGravarPlanta(), juntar = useJuntarVistos();
  const vivo = useRef(true), parar = useRef<AbortController | null>(null), [passo, setPasso] = useState<string | null>(null);
  // quem desiste não paga o que ainda faltava ver
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; parar.current?.abort(); }; }, []);
  const feito = gerar.data, aTrabalhar = aPreparar != null || gerar.isPending, aGuardar = gravar.isPending || juntar.isPending;
  const [gravacoes, setGravacoes] = useState<Gravacao[]>([]), [comCliente, setComCliente] = useState(!!doCliente?.quantas), temImagens = ficheiros.length > 0 || gravacoes.length > 0 || comCliente;
  const [aFilmar, setAFilmar] = useState(false), [previa, setPrevia] = useState<Previa | null>(null), filmadas = useMemo(() => gravacoes.flatMap((g) => g.imagens), [gravacoes]);
  const preparar = usePreparo(ficheiros, Math.max(MAX_DESENHO - filmadas.length, PARA_FICHEIROS), espacoParaFicheiros(filmadas), aFilmar);
  // um id por equipamento, já sabido antes de guardar: é por ele que o 3D sabe para onde cada um está virado
  const ids = useRef(new Map<string, string>()), idDe = (chave: string) => { const k = ids.current.get(chave) ?? crypto.randomUUID(); ids.current.set(chave, k); return k; };
  // quem a escondeu vê por fora como vai; ao sair, já não há nada a desenhar
  const estado: EstadoDesenho = feito ? "pronto" : aTrabalhar ? "a_desenhar" : erro ? "falhou" : null, avisar = useRef(aoEstado);
  avisar.current = aoEstado;
  useEffect(() => { avisar.current?.(estado); }, [estado]);
  useEffect(() => () => avisar.current?.(null), []);

  function escolher(novos: FileList | null) {
    if (!novos?.length) return;
    const bons = [...novos].filter((f) => origemDoFicheiro(f)), maus = novos.length - bons.length;
    setFicheiros((a) => [...a, ...bons.filter((f) => !a.some((x) => x.name === f.name && x.size === f.size))]);
    setErro(maus ? `${maus === 1 ? "Um ficheiro não serve" : `${maus} ficheiros não servem`}: só vídeos, fotografias e PDF.` : null);
  }
  async function criar() {
    if (!temImagens) { setErro("Escolhe um vídeo, fotografias ou uma planta."); return; }
    setErro(null); setAvisado(false); setAPreparar("A preparar as imagens…"); setPrevia(null);
    // o mundo vai-se buscar já, para a planta se ver mal esteja medida
    if (temWebGL()) carregarMundo().catch((e: unknown) => console.warn("[edificio 3d] o mundo ainda não veio", e));
    try {
      let escolhidas: Awaited<ReturnType<typeof prepararImagens>> = { imagens: [], deFora: 0 };
      if (ficheiros.length) { const p = preparar(); p.ouvir = (t) => { if (vivo.current) setAPreparar(t); }; if (!p.acabou) setAPreparar(p.andar); try { escolhidas = await p.pronto; } finally { p.ouvir = undefined; } }
      const daCamara = espalhar(filmadas, MAX_DESENHO - escolhidas.imagens.length, peso(escolhidas.imagens)), novas = { imagens: [...escolhidas.imagens, ...daCamara], deFora: escolhidas.deFora + filmadas.length - daCamara.length };
      // as de agora têm lugar garantido; as do cliente ocupam o resto
      const cabem = MAX_DESENHO - novas.imagens.length, antigas = comCliente && doCliente && cabem > 0 ? await doCliente.ler(cabem) : [];
      const imagens = [...novas.imagens, ...espalhar(antigas, antigas.length, peso(novas.imagens))], n = novas.deFora + novas.imagens.length - imagens.length + (comCliente && doCliente ? doCliente.quantas : 0);
      if (!vivo.current) return;
      setDeFora(n); setAPreparar(null); ids.current.clear();
      setPasso(null); parar.current = new AbortController();
      const r = await gerar.mutateAsync({ edificioId, imagens, notas: notas.trim(), sinal: parar.current.signal, aoAndar: (t) => { if (vivo.current) setPasso(t); }, aoMostrar: (p) => { if (vivo.current) setPrevia(p); } });
      if (!vivo.current) return;
      if (r.cortadas) setDeFora(n + r.cortadas);
      const ja = (await ativos.refetch()).data ?? null;
      if (vivo.current) setEscolhidos(porJuntar(r.equipamentos, ja));
    } catch (e) { console.warn("[edificio 3d]", e); if (vivo.current) setErro(diz(e)); } finally { if (vivo.current) setAPreparar(null); }
  }
  async function guardar() {
    if (!feito) return;
    setErro(null);
    try {
      const vistos = feito.equipamentos.filter((e) => escolhidos.has(e.chave)).map((e) => ({ ...e, id: idDe(e.chave) }));
      if (!guardada) { await gravar.mutateAsync({ edificioId, construcao: comAspetosDe(comRotacoes(semOsJuntos(feito.construcao, vistos), vistos, (e) => idDe(e.chave)), antiga), versao: versaoLida, movidos: {} }); setGuardada(true); }
      if (vistos.length) await juntar.mutateAsync({ edificioId, vistos, negocioId });
      fechar();
    } catch (e) {
      console.warn("[edificio 3d] não ficou guardado", e);
      if (!vivo.current) return;
      const mudou = !guardada && ((e as Error).message === TEXTO_PLANTA_MUDOU || (e as { code?: string }).code === "23505");
      if (!mudou) { setErro(diz(e)); return; }
      // o desenho demorou e custou: não se perde. Quem está aqui vê o aviso e decide se fica com o seu.
      try {
        setVersaoLida(await reler()); setJaHavia(true);
        setErro("Outra pessoa guardou este edifício entretanto. Se continuares, o teu fica no lugar do dela.");
      } catch (e2) { setErro(diz(e2)); }
    }
  }
  // uma geração demora e custa: não se perde com um toque fora da janela
  const segura = (e: Event) => { if (aTrabalhar || aGuardar || (feito && !guardada) || gravacoes.length) e.preventDefault(); };
  // o que se filmou e o que se está a desenhar só existem nesta janela: à primeira avisa, à segunda sai
  const perde = guardada ? null : aTrabalhar ? "O desenho ainda está a ser feito. Se saíres agora, perde-se o que já se pagou." : feito ? "O edifício ainda não está guardado. Se saíres agora, perde-se." : gravacoes.length ? "O que filmaste ainda não está guardado. Se saíres agora, perde-se." : null;
  const sair = () => { if (perde && !avisado) { setAvisado(true); return; } fechar(); };

  // o mesmo 3D do princípio ao fim: enchem-se as salas sem se perder a vista onde se estava
  const mostra = feito ?? (aTrabalhar ? previa?.feito : undefined);
  if (escondida) return null;
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !aGuardar) { if ((aTrabalhar || (feito && !guardada)) && aoEsconder) aoEsconder(); else sair(); } }}>
      <DialogContent closeLabel="Fechar" onInteractOutside={segura} onEscapeKeyDown={segura} className={cn("flex flex-col gap-0 overflow-hidden p-0", JANELA, mostra ? "sm:max-w-4xl" : "sm:max-w-lg")}>
        <div className="p-5 pb-3 pr-16 sm:p-6 sm:pb-3 sm:pr-16">
          <DialogTitle className="break-words text-2xl leading-tight">{feito ? "Ficou assim" : aTrabalhar ? "A desenhar o edifício" : "Criar o 3D do edifício"}</DialogTitle>
          <DialogDescription className="mt-1 text-sm">{feito ? feito.resumo || nome : aTrabalhar ? nome : "Quanto mais se vir, melhor fica."}</DialogDescription>
        </div>
        <div className="min-h-0 min-w-0 flex-1 space-y-5 overflow-y-auto px-5 pb-5 pt-2 sm:px-6">
          {mostra ? <Maquete nome={nome} feito={mostra} /> : null}
          {feito ? <Resultado feito={feito} ativos={ativos.data ?? null} deFora={deFora} escolhidos={escolhidos} aoEscolher={setEscolhidos} fechado={aGuardar} />
            : aTrabalhar ? previa ? <AEncher salas={previa.salas} texto={passo ?? "A ver as salas de perto."} /> : <ADesenhar texto={aPreparar ?? passo ?? "O Claude está a medir as salas."} demora={aPreparar == null} />
              : <Escolher aFilmar={aFilmar} aoFilmar={setAFilmar} ficheiros={ficheiros} gravacoes={gravacoes} aoGravar={(g) => setGravacoes((a) => [...a, g])} aoTirarGravacao={(id) => setGravacoes((a) => a.filter((g) => g.id !== id))} aoEscolher={escolher} aoTirar={(f) => setFicheiros((a) => a.filter((x) => x !== f))} doCliente={comCliente ? doCliente!.quantas : 0} aoTirarCliente={() => setComCliente(false)} notas={notas} aoNotas={setNotas} />}
        </div>
        <div className="space-y-2 bg-card px-5 py-4 shadow-[0_-12px_28px_-18px_rgba(34,38,90,0.25)] sm:px-6">
          {erro ? <p role="alert" className="text-sm font-semibold text-destructive">{guardada ? `O edifício ficou guardado, mas os equipamentos não. ${erro}` : erro}</p> : null}
          {avisado && perde ? <p role="alert" className="text-sm font-semibold">{perde}</p> : null}
          {feito && jaHavia && !guardada ? <p className="text-sm">Ao guardar, este fica no lugar do edifício que lá está. Os ativos não se perdem.</p> : null}
          {semTabela ? <p className="text-sm">Nesta base ainda não se pode guardar o 3D: falta correr o SQL da planta.</p> : null}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {feito ? <>
              {guardada ? <BotaoLigeiro type="button" disabled={aGuardar} onClick={fechar}>Fechar</BotaoLigeiro> : <BotaoLigeiro type="button" disabled={aGuardar} onClick={() => gerar.reset()}>Tentar com outras imagens</BotaoLigeiro>}
              <BotaoPrincipal type="button" disabled={aGuardar || semTabela} onClick={() => void guardar()} className="max-sm:flex-1">{aGuardar ? "A guardar…" : guardada ? "Tentar outra vez" : jaHavia ? "Substituir por este" : "Ficar com este"}</BotaoPrincipal>
            </> : aTrabalhar ? <><BotaoLigeiro type="button" onClick={sair}>Desistir</BotaoLigeiro>{aoEsconder ? <BotaoPrincipal type="button" onClick={aoEsconder} className="max-sm:flex-1">Ir listando entretanto</BotaoPrincipal> : null}</> : <>
              <BotaoLigeiro type="button" onClick={sair}>Cancelar</BotaoLigeiro>
              <BotaoPrincipal type="button" disabled={!temImagens || semTabela} onClick={() => void criar()} className="max-sm:flex-1">Desenhar</BotaoPrincipal>
            </>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Escolher({ aFilmar, aoFilmar, gravacoes, aoGravar, aoTirarGravacao, ficheiros, aoEscolher, aoTirar, notas, aoNotas, doCliente, aoTirarCliente }: { aFilmar: boolean; aoFilmar: (sim: boolean) => void; gravacoes: readonly Gravacao[]; aoGravar: (g: Gravacao) => void; aoTirarGravacao: (id: string) => void; doCliente: number; aoTirarCliente: () => void; ficheiros: readonly File[]; aoEscolher: (l: FileList | null) => void; aoTirar: (f: File) => void; notas: string; aoNotas: (t: string) => void }) {
  const id = useId(), [porCima, setPorCima] = useState(false), ha = ficheiros.length + gravacoes.length + doCliente > 0;
  return (
    <>
      {temCamara() ? <BotaoCamara outra={gravacoes.length > 0} abrir={() => aoFilmar(true)} /> : null}
      {aFilmar ? <CamaraLevantamento max={MAX_DESENHO} primeira={proximaDivisao(gravacoes)} fechar={() => aoFilmar(false)} pronta={(g) => { aoGravar(g); aoFilmar(false); }} /> : null}
      <ListaGravacoes gravacoes={gravacoes} aoTirar={aoTirarGravacao} />
      <label htmlFor={`${id}-f`} onDragOver={(e) => { e.preventDefault(); setPorCima(true); }} onDragLeave={() => setPorCima(false)} onDrop={(e) => { e.preventDefault(); setPorCima(false); aoEscolher(e.dataTransfer.files); }}
        className={cn("grid cursor-pointer justify-items-center gap-3 rounded-[2rem] bg-card px-5 py-8 text-center shadow-cartao transition-transform focus-within:ring-2 focus-within:ring-ring", porCima && "scale-[1.02] bg-[hsl(var(--bms-lilas))]")}>
        <span aria-hidden className="flex gap-2">{([Video, ImagemIcone, FileText] as const).map((I, i) => <span key={i} className="grid h-12 w-12 place-items-center rounded-full bg-[hsl(var(--bms-lilas))] text-[hsl(var(--bms-lilas-t))]"><I className="h-5 w-5" /></span>)}</span>
        <span className="font-bold">{ha ? "Juntar vídeo, fotos ou planta" : "Escolher vídeo, fotos ou planta"}</span>
        <span className="text-sm text-muted-foreground">Do telemóvel ou do computador. Uma planta com medidas é o ideal.</span>
        <input id={`${id}-f`} type="file" multiple accept="video/*,image/*,application/pdf,.pdf" className="sr-only" onChange={(e) => { aoEscolher(e.target.files); e.target.value = ""; }} />
      </label>
      {doCliente ? <p className="flex max-w-full items-center gap-2 rounded-full bg-[hsl(var(--bms-menta))] pl-4 text-sm font-semibold text-[hsl(var(--bms-menta-t))]"><ImagemIcone aria-hidden className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1 truncate">{doCliente === 1 ? "1 imagem do cliente" : `${doCliente} imagens do cliente`}</span>
        <button type="button" aria-label="Não usar as imagens do cliente" onClick={aoTirarCliente} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-foreground/[0.06]"><X aria-hidden className="h-4 w-4" /></button></p> : null}
      {ficheiros.length ? <ul className="flex flex-wrap gap-2">{ficheiros.map((f) => { const I = ICONE[origemDoFicheiro(f) ?? "foto"]; return (
        <li key={`${f.name}-${f.size}`} className="flex max-w-full items-center gap-2 rounded-full bg-card pl-4 text-sm shadow-cartao"><I aria-hidden className="h-4 w-4 shrink-0" /><span className="truncate">{f.name}</span>
          <button type="button" aria-label={`Tirar ${f.name}`} onClick={() => aoTirar(f)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-foreground/[0.06]"><X aria-hidden className="h-4 w-4" /></button></li>); })}</ul> : null}
      <Campo id={`${id}-n`} rotulo="Medidas ou notas (opcional)" ajuda="Uma medida certa ajuda muito. As imagens seguem para o Claude, da Anthropic; evita apanhar pessoas e documentos.">
        <Textarea id={`${id}-n`} rows={2} maxLength={1500} value={notas} onChange={(e) => aoNotas(e.target.value)} placeholder="Ex.: a receção tem 6 metros de frente. São dois pisos iguais." />
      </Campo>
    </>
  );
}

function ADesenhar({ texto, demora }: { texto: string; demora: boolean }) {
  return (
    <div className="grid justify-items-center gap-5 py-10">
      <div aria-hidden className="grid grid-cols-3 gap-2">{Array.from({ length: 9 }, (_, i) => <span key={i} className="h-12 w-12 rounded-2xl bg-[hsl(var(--bms-lilas))] motion-safe:animate-pulse" style={{ animationDelay: `${((i * 5) % 9) * 140}ms` }} />)}</div>
      <p role="status" className="max-w-xs text-balance break-words text-center font-semibold">{texto}</p>
      {demora ? <p className="max-w-xs text-balance text-center text-sm text-muted-foreground">Primeiro aparece a planta, daqui a um ou dois minutos. Depois as salas vão-se enchendo à tua frente.</p> : null}
    </div>
  );
}

/** O desenho a encher-se: que divisões já se viram e quais faltam. */
function AEncher({ salas, texto }: { salas: Previa["salas"]; texto: string }) {
  return (
    <div className="space-y-3">
      <p role="status" className="text-balance break-words font-semibold">{texto}</p>
      <ul className="flex flex-wrap gap-2">{salas.map((s, i) => (
        <li key={i} className={cn("flex min-h-9 max-w-full items-center gap-2 rounded-full px-4 text-sm font-semibold", s.estado === "vista" ? "bg-[hsl(var(--bms-menta))] text-[hsl(var(--bms-menta-t))]" : s.estado === "falhou" ? "bg-[hsl(var(--bms-sol))] text-[hsl(var(--bms-sol-t))]" : "bg-[hsl(var(--bms-lilas))] text-[hsl(var(--bms-lilas-t))] motion-safe:animate-pulse")}>
          {s.estado === "vista" ? <Check aria-hidden className="h-4 w-4 shrink-0" /> : null}<span className="min-w-0 truncate">{s.nome}</span><span className="sr-only">{s.estado === "vista" ? ": pronta" : s.estado === "falhou" ? ": não se conseguiu ver" : ": por ver"}</span></li>))}</ul>
      <p className="text-sm text-muted-foreground">Podes ir vendo. As coisas aparecem à medida que cada divisão é vista de perto.</p>
    </div>
  );
}

type Feito = NonNullable<ReturnType<typeof useGerarEdificio>["data"]>;
function Maquete({ nome, feito }: { nome: string; feito: Previa["feito"] }) {
  const [Mundo] = useState(() => novoMundo()), [semGl, setSemGl] = useState(() => !temWebGL()), pisos = feito.construcao.pisos.length;
  const amostra = useMemo(() => ({ ativos: ativosDoDesenho(feito.equipamentos), construcao: comRotacoes(feito.construcao, feito.equipamentos, (e) => e.chave) }), [feito]);
  return (
    <>
      <p className="text-sm font-semibold">{feito.salas} {feito.salas === 1 ? "sala" : "salas"} · {pisos} {pisos === 1 ? "piso" : "pisos"} · {feito.area} m²{feito.medidas === "estimadas" ? " (medidas estimadas)" : ""}</p>
      {semGl ? <p className="rounded-3xl bg-card p-5 text-sm shadow-cartao">Este browser não mostra 3D. Podes guardar e ver noutro aparelho.</p>
        : <div className="h-[clamp(280px,48dvh,480px)] w-full overflow-hidden rounded-[2rem] bg-[#E8DFD0] shadow-cartao">
          <Suspense fallback={<div className="grid h-full place-items-center"><Carregando texto="A montar a maquete…" /></div>}>
            <Mundo nome={nome} ativos={amostra.ativos} gravada={amostra.construcao} papel="equipa" podeMudar={false} saude={null} saudeALer={false} pedidos={null} tecnicos={[]} naJanela aoGuardar={NADA} aoErro={() => setSemGl(true)} />
          </Suspense>
        </div>}
    </>
  );
}
function Resultado({ feito, ativos, deFora, escolhidos, aoEscolher, fechado }: { feito: Feito; ativos: readonly { nome: string }[] | null; deFora: number; escolhidos: ReadonlySet<string>; aoEscolher: (s: ReadonlySet<string>) => void; fechado: boolean }) {
  const trocar = (k: string) => { const n = new Set(escolhidos); if (!n.delete(k)) n.add(k); aoEscolher(n); };
  const ja = jaNaLista(feito.equipamentos, ativos ?? []);
  return (
    <>
      {feito.confirmar.length || deFora ? <section className="rounded-[1.75rem] bg-[hsl(var(--bms-sol))] p-5 text-[hsl(var(--bms-sol-t))]"><h3 className="font-bold">A confirmar no local</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{feito.confirmar.map((t) => <li key={t}>{t}</li>)}{deFora ? <li>{deFora === 1 ? "Uma imagem ou página ficou de fora" : `${deFora} imagens ou páginas ficaram de fora`}: veem-se {feito.cortadas ? 20 : MAX_DESENHO} de cada vez, se couberem no envio, e 6 páginas por PDF.</li> : null}</ul></section> : null}
      {feito.equipamentos.length ? <fieldset disabled={fechado} className="min-w-0 rounded-[1.75rem] bg-card p-5 shadow-cartao"><legend className="float-left mb-1 w-full font-bold">Equipamentos que se viram</legend><p className="clear-both text-sm text-muted-foreground">{ativos ? "Os escolhidos entram na lista de ativos. Os aparelhos que não escolheres ficam só no desenho." : "Não se conseguiu ler os ativos que o edifício já tem: escolhe só os que faltam."}</p>
        <ul className="mt-2 grid gap-1 sm:grid-cols-2">{feito.equipamentos.map((e) => <li key={e.chave}><label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl px-2 hover:bg-foreground/[0.04]">
          <input type="checkbox" checked={escolhidos.has(e.chave)} onChange={() => trocar(e.chave)} className="h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" />
          <span className="min-w-0 text-sm"><span className="font-semibold">{e.nome}</span>{e.marca ? ` ${e.marca}` : ""}<span className="block text-muted-foreground">{e.sala}, {e.piso}{ja.has(e.chave) ? " · já há um com este nome" : ""}{e.certeza === "baixa" ? " · não se via bem" : ""}</span></span></label></li>)}</ul></fieldset> : null}
    </>
  );
}
