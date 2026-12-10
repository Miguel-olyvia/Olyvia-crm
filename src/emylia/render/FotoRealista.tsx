// 10/12/2026 (Rúben: «Ligo o render à Olyvia, com um botão no Estúdio e uma fila no Supabase?» «Sim, avança»).
// Mais tarde (Rúben: «um botão no 3D da obra, "gerar 3D realista", liga ao Blender do meu PC e gera tudo, depois mostra em 360»):
// «Gerar 3D realista» no 3D da gestão da obra abre uma janela que pede ao computador das fotos (o Blender do PC, com a placa gráfica)
// uma vista 360 do antes e outra do depois, mostra a fila e o desenho a andar, e no fim abre as duas no visualizador 360. Um projeto
// que não mudou não se volta a desenhar: a impressão digital da cena encontra o pedido que já existe.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ResLegado } from "../planta3d/ligacao";
import { impressaoDoPedido, pedidoRender, type PedidoRender } from "./cenaRender";
import { Panorama360 } from "./Panorama360";
import { assinarRender, fotosDoPedido, lerEstadoRender, pedirRender, trabalhadorLigado, type EstadoRender, type FotosRender, type PedidoVisto } from "./renderReal";

const ESPERA_MS = 4000;
const dataHora = (iso: string | null): string => (iso ? new Date(iso).toLocaleString("pt-PT", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "");

/** O botão e a janela. `antes` e `depois` são os do Visualizador3D (obraEm3DComModelos); sem os dois, o botão não aparece. */
export function FotoRealista({ numero, divisao, titulo, antes, depois }: { numero: number; divisao: string; titulo: string; antes: ResLegado; depois: ResLegado }) {
  const [aberto, setAberto] = useState(false);
  if (!antes.ok || !depois.ok) return null;
  return (
    <>
      <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={() => setAberto(true)}>
        <Sparkles className="mr-1.5 h-4 w-4" aria-hidden="true" />Gerar 3D realista
      </Button>
      {aberto && (
        <JanelaFoto numero={numero} divisao={divisao} titulo={titulo} fechar={() => setAberto(false)}
          pedido={() => pedidoRender(titulo, { espaco: antes.espaco, modelos: antes.modelos }, { espaco: depois.espaco, modelos: depois.modelos })} />
      )}
    </>
  );
}

type Fase =
  | { k: "a_preparar" }
  | { k: "pedido"; estado: EstadoRender }
  | { k: "falhou"; erro: string };

function JanelaFoto({ numero, divisao, titulo, pedido, fechar }: { numero: number; divisao: string; titulo: string; pedido: () => PedidoRender; fechar: () => void }) {
  const [fase, setFase] = useState<Fase>({ k: "a_preparar" });
  const faseRef = useRef(fase);
  faseRef.current = fase;
  const [fotos, setFotos] = useState<{ id: string; f: FotosRender } | null>(null);
  const [fotosAnteriores, setFotosAnteriores] = useState<{ id: string; f: FotosRender } | null>(null);
  const cena = useMemo(pedido, []); // eslint-disable-line react-hooks/exhaustive-deps -- a cena fica a do momento em que se abriu a janela
  const vivo = useRef(true);
  useEffect(() => () => { vivo.current = false; }, []);
  // uma falha de rede a meio do desenho não acaba o acompanhamento: só à 4.ª seguida (ou logo no 1.º pedido) se mostra o erro
  const falhasSeguidas = useRef(0);
  const [rede, setRede] = useState(false);
  const [tique, setTique] = useState(0);

  /** Lê o estado e dá o passo que falta: pedir, entregar os links de envio ou só esperar. */
  const avancar = useCallback(async (novoPedido: boolean) => {
    const pan = [...cena.panorama.posicao, ...cena.panorama.alvo];
    if (!pan.every(Number.isFinite)) throw new Error("Esta divisão não tem um ponto para a vista 360: confirme a planta.");
    const imp = await impressaoDoPedido(cena);
    let e = await lerEstadoRender(numero, divisao, imp);
    let p: PedidoVisto | null = e.pedido;
    if (!p || (novoPedido && p.estado === "erro")) { p = await pedirRender(numero, divisao, imp, cena); e = { ...e, pedido: p }; }
    if (p.precisa_assinar) { p = await assinarRender(p); e = { ...e, pedido: p }; }
    return e;
  }, [cena, numero, divisao]);

  const passo = useCallback(async (novoPedido = false) => {
    try {
      const e = await avancar(novoPedido);
      falhasSeguidas.current = 0;
      if (vivo.current) { setRede(false); setFase({ k: "pedido", estado: e }); }
    } catch (err) {
      if (!vivo.current) return;
      const msg = err instanceof Error ? err.message : String(err);
      falhasSeguidas.current += 1;
      if (faseRef.current.k === "pedido" && !novoPedido && falhasSeguidas.current < 4) {
        console.warn("3D realista: a leitura do estado falhou, tenta de novo", msg);
        setRede(true); setTique((t) => t + 1);
        return;
      }
      setFase({ k: "falhou", erro: msg });
    }
  }, [avancar]);

  // ao abrir, pede; depois, de 4 em 4 segundos, enquanto não está pronto nem falhou
  useEffect(() => { void passo(); }, [passo]);
  const estadoAtual = fase.k === "pedido" ? fase.estado.pedido?.estado : undefined;
  useEffect(() => {
    if (fase.k !== "pedido" || estadoAtual === "pronto" || estadoAtual === "erro") return;
    const t = window.setTimeout(() => { void passo(); }, ESPERA_MS);
    return () => window.clearTimeout(t);
  }, [fase, estadoAtual, passo, tique]);

  // as fotos: links de leitura quando o pedido (ou a foto anterior) está pronto
  const pronto = fase.k === "pedido" && fase.estado.pedido?.estado === "pronto" ? fase.estado.pedido : null;
  const anterior = fase.k === "pedido" && !pronto ? fase.estado.anterior : null;
  const [erroFotos, setErroFotos] = useState<{ id: string; msg: string } | null>(null);
  const [tentarFotos, setTentarFotos] = useState(0);
  useEffect(() => {
    if (!pronto || fotos?.id === pronto.id) return;
    setErroFotos(null);
    fotosDoPedido(pronto).then((f) => vivo.current && setFotos({ id: pronto.id, f }), (err: Error) => vivo.current && setErroFotos({ id: pronto.id, msg: err.message }));
  }, [pronto, fotos?.id, tentarFotos]);
  useEffect(() => {
    if (!anterior || fotosAnteriores?.id === anterior.id) return;
    fotosDoPedido(anterior).then((f) => vivo.current && setFotosAnteriores({ id: anterior.id, f }),
      (err: Error) => console.warn("3D realista: a vista anterior não abriu", err.message));
  }, [anterior, fotosAnteriores?.id]);

  return (
    <Dialog open onOpenChange={(v) => { if (!v) fechar(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>3D realista: antes e depois</DialogTitle>
          <DialogDescription>{titulo}. Uma vista 360 com luz e materiais a sério, desenhada no computador das fotos.</DialogDescription>
        </DialogHeader>
        {fase.k === "a_preparar" && <Aviso icone="roda">A preparar o pedido…</Aviso>}
        {fase.k === "falhou" && (
          <div className="space-y-3">
            <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-[15px] text-destructive">{fase.erro}</p>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => { setFase({ k: "a_preparar" }); void passo(); }}><RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />Tentar de novo</Button>
          </div>
        )}
        {fase.k === "pedido" && fase.estado.pedido && (
          <>
            {rede && <p role="status" className="text-sm text-muted-foreground">A ligação falhou há pouco; a tentar de novo…</p>}
            <EstadoDoPedido e={fase.estado} p={fase.estado.pedido} fotos={fotos?.id === fase.estado.pedido.id ? fotos.f : null}
              erroFotos={erroFotos?.id === fase.estado.pedido.id ? erroFotos.msg : null} abrirDeNovo={() => setTentarFotos((t) => t + 1)}
              deNovo={() => { setFase({ k: "a_preparar" }); void passo(true); }} />
          </>
        )}
        {anterior && fotosAnteriores?.id === anterior.id && (
          <section aria-label="A última vista" className="space-y-2 border-t border-border pt-4">
            <h3 className="text-[15px] font-semibold">A última vista, de {dataHora(anterior.acabou_em)}</h3>
            <p className="text-sm text-muted-foreground">O projeto mudou depois desta vista: a nova está a caminho.</p>
            <Panorama360 fotos={fotosAnteriores.f} />
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Aviso({ icone, children }: { icone?: "roda"; children: React.ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2 rounded-xl bg-muted/50 px-4 py-3 text-[15px]">
      {icone === "roda" && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden="true" />}<span>{children}</span>
    </p>
  );
}

function EstadoDoPedido({ e, p, fotos, erroFotos, deNovo, abrirDeNovo }: { e: EstadoRender; p: PedidoVisto; fotos: FotosRender | null; erroFotos: string | null; deNovo: () => void; abrirDeNovo: () => void }) {
  const ligado = trabalhadorLigado(e.trabalhador_visto_em);
  if (p.estado === "pronto") {
    if (erroFotos) {
      return (
        <div className="space-y-3">
          <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-[15px] text-destructive">{erroFotos}</p>
          <Button type="button" variant="outline" className="min-h-11" onClick={abrirDeNovo}><RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />Abrir de novo</Button>
        </div>
      );
    }
    if (!fotos) return <Aviso icone="roda">A abrir a vista 360…</Aviso>;
    return (
      <div className="space-y-2">
        <Panorama360 fotos={fotos} />
        <p className="text-sm text-muted-foreground">Feita a {dataHora(p.acabou_em)}{p.segundos ? `, em ${Math.round(p.segundos)} segundos` : ""}.</p>
      </div>
    );
  }
  if (p.estado === "erro") {
    return (
      <div className="space-y-3">
        <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-[15px] text-destructive">O 3D realista falhou: {p.erro ?? "sem mais detalhe"}.</p>
        <Button type="button" variant="outline" className="min-h-11" onClick={deNovo}><RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />Pedir de novo</Button>
      </div>
    );
  }
  if (p.estado === "a_fazer") return <Aviso icone="roda">O Blender está a montar a divisão e a desenhar o antes e o depois. Demora uns dois a três minutos.</Aviso>;
  return (
    <div className="space-y-2">
      <Aviso icone={ligado ? "roda" : undefined}>
        {e.a_frente ? `Na fila, com ${e.a_frente} ${e.a_frente === 1 ? "pedido" : "pedidos"} à frente.` : "Na fila: é o próximo."}
      </Aviso>
      {!ligado && <p className="text-sm text-muted-foreground">O computador que desenha o 3D realista está desligado. O pedido fica na fila e faz-se quando ele ligar; pode fechar esta janela. Se passarem mais de duas horas, volte a abrir o 3D realista para o pedido seguir.</p>}
    </div>
  );
}
