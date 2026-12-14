// 10/12/2026 (Rúben: «Ligo o render à Olyvia, com um botão no Estúdio e uma fila no Supabase?» «Sim, avança»).
// Mais tarde (Rúben: «um botão no 3D da obra, "gerar 3D realista", liga ao Blender do meu PC e gera tudo, depois mostra em 360»):
// «Gerar 3D realista» no 3D da gestão da obra abre uma janela que pede ao computador das fotos (o Blender do PC, com a placa gráfica)
// uma vista 360 do antes e outra do depois, mostra a fila e o desenho a andar, e no fim abre as duas no visualizador 360. Um projeto
// que não mudou não se volta a desenhar: a impressão digital da cena encontra o pedido que já existe.
// 14/12 (Rúben: «ter opção para apagar o 3d realista para gerar de novo»): com o 360 pronto, quem planeia a obra (negocios.obra.planear)
// tem «Apagar e gerar de novo» e «Apagar», com confirmação. As fotos saem do Storage e os pedidos da fila (apagarRender).
//
// NOTA INTERNA (14/12, a partida do Rúben; não aparece em lado nenhum do ecrã):
//   Ctrl+clique (Cmd no Mac) em «Gerar 3D realista», «Apagar e gerar de novo» (no botão ou na confirmação), no «Gerar 3D realista»
//   depois de apagar, em «Pedir de novo» ou «Tentar de novo» pede o render com partida: o Blender põe um vulto com olhos no sítio de
//   quem vê, que só aparece no reflexo do espelho. A janela, os textos e os ficheiros ficam iguais: parece que saiu assim sozinho.
//   Só vale para o super admin (a base, render_pedir com p_partida, migração 20270138930000); para os outros sai normal, sem aviso.
//   Se a divisão já tem um 360 para o projeto atual, o Ctrl+clique em «Gerar 3D realista» só o abre: usar o Ctrl+clique em
//   «Apagar e gerar de novo». Para voltar ao render limpo: «Apagar e gerar de novo» com clique normal. Sem espelho, sai normal.
//   O portal do cliente não tem o 3D realista. O vulto está no Blender: D:\Olyvia\olyvia-render\partida.py.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePermissions } from "@/hooks/usePermissions";
import { cn } from "@/lib/utils";
import type { ResLegado } from "../planta3d/ligacao";
import { impressaoDoPedido, pedidoRender, type PedidoRender } from "./cenaRender";
import { Panorama360 } from "./Panorama360";
import { apagarRender, assinarRender, fotosDoPedido, lerEstadoRender, pedirRender, trabalhadorLigado, type EstadoRender, type FotosRender, type PedidoVisto } from "./renderReal";

const ESPERA_MS = 4000;
/** Ctrl (ou Cmd no Mac) carregado no clique: a partida (ver a nota no topo). */
const comCtrl = (e: { ctrlKey: boolean; metaKey: boolean }): boolean => e.ctrlKey || e.metaKey;
const dataHora = (iso: string | null): string => (iso ? new Date(iso).toLocaleString("pt-PT", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "");

/** O botão e a janela. `antes` e `depois` são os do Visualizador3D (obraEm3DComModelos); sem os dois, o botão não aparece. */
export function FotoRealista({ numero, divisao, titulo, antes, depois }: { numero: number; divisao: string; titulo: string; antes: ResLegado; depois: ResLegado }) {
  const [aberto, setAberto] = useState(false);
  const [partida, setPartida] = useState(false);
  if (!antes.ok || !depois.ok) return null;
  return (
    <>
      <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={(e) => { setPartida(comCtrl(e)); setAberto(true); }}>
        <Sparkles className="mr-1.5 h-4 w-4" aria-hidden="true" />Gerar 3D realista
      </Button>
      {aberto && (
        <JanelaFoto numero={numero} divisao={divisao} titulo={titulo} partida={partida} fechar={() => setAberto(false)}
          pedido={() => pedidoRender(titulo, { espaco: antes.espaco, modelos: antes.modelos }, { espaco: depois.espaco, modelos: depois.modelos })} />
      )}
    </>
  );
}

type Fase =
  | { k: "a_preparar" }
  | { k: "pedido"; estado: EstadoRender }
  | { k: "falhou"; erro: string }
  | { k: "apagado"; aviso: string | null };

function JanelaFoto({ numero, divisao, titulo, partida, pedido, fechar }: { numero: number; divisao: string; titulo: string; partida: boolean; pedido: () => PedidoRender; fechar: () => void }) {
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
  // apagar (14/12): só quem planeia a obra vê os botões; a base recusa na mesma os outros
  const { hasPermission } = usePermissions();
  const podeApagar = hasPermission("negocios.obra.planear");
  const [aApagar, setAApagar] = useState<null | "so" | "deNovo">(null);
  const [apagando, setApagando] = useState(false);
  const [erroApagar, setErroApagar] = useState<string | null>(null);
  // a partida do Ctrl+clique em «Apagar e gerar de novo» (o botão abre a confirmação; o valor segue para o pedido)
  const partidaApagar = useRef(false);

  /** Lê o estado e dá o passo que falta: pedir, entregar os links de envio ou só esperar. */
  const avancar = useCallback(async (novoPedido: boolean, comPartida: boolean) => {
    const pan = [...cena.panorama.posicao, ...cena.panorama.alvo];
    if (!pan.every(Number.isFinite)) throw new Error("Esta divisão não tem um ponto para a vista 360: confirme a planta.");
    const imp = await impressaoDoPedido(cena);
    let e = await lerEstadoRender(numero, divisao, imp);
    let p: PedidoVisto | null = e.pedido;
    if (!p || (novoPedido && p.estado === "erro")) { p = await pedirRender(numero, divisao, imp, cena, comPartida); e = { ...e, pedido: p }; }
    if (p.precisa_assinar) { p = await assinarRender(p); e = { ...e, pedido: p }; }
    return e;
  }, [cena, numero, divisao]);

  const passo = useCallback(async (novoPedido = false, prefixoErro = "", comPartida = false) => {
    try {
      const e = await avancar(novoPedido, comPartida);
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
      setFase({ k: "falhou", erro: prefixoErro + msg });
    }
  }, [avancar]);

  // ao abrir, pede; depois, de 4 em 4 segundos, enquanto não está pronto nem falhou
  useEffect(() => { void passo(false, "", partida); }, [passo]); // eslint-disable-line react-hooks/exhaustive-deps -- a partida é a do clique que abriu
  const estadoAtual = fase.k === "pedido" ? fase.estado.pedido?.estado : undefined;
  useEffect(() => {
    if (fase.k !== "pedido" || estadoAtual === "pronto" || estadoAtual === "erro") return;
    const t = window.setTimeout(() => { void passo(); }, ESPERA_MS);
    return () => window.clearTimeout(t);
  }, [fase, estadoAtual, passo, tique]);

  const apagar = useCallback(async (deNovo: boolean, comPartida = false) => {
    setApagando(true); setErroApagar(null);
    try {
      const r = await apagarRender(numero, divisao);
      if (!vivo.current) return;
      setFotos(null); setFotosAnteriores(null);
      if (deNovo) { setFase({ k: "a_preparar" }); await passo(true, "O 3D antigo foi apagado, mas o pedido novo falhou: ", comPartida); }
      else setFase({ k: "apagado", aviso: r.a_desenhar ? "Há uma vista desta divisão ainda na fila ou a ser desenhada: essa acaba e fica." : null });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!vivo.current) { console.warn("3D realista: apagar falhou depois de fechar a janela", msg); return; }
      setErroApagar(msg);
      setFotos(null); // links novos: as fotos que já saíram passam a dar erro em vez de imagem partida
      void passo(); // o apagar pode ter ficado a meio: volta a ler o que ficou (e os links das fotos)
    } finally {
      if (vivo.current) setApagando(false);
    }
  }, [numero, divisao, passo]);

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
    <Dialog open onOpenChange={(v) => { if (!v && !apagando) fechar(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>3D realista: antes e depois</DialogTitle>
          <DialogDescription>{titulo}. Uma vista 360 com luz e materiais a sério, desenhada no computador das fotos.</DialogDescription>
        </DialogHeader>
        {fase.k === "a_preparar" && <Aviso icone="roda">A preparar o pedido…</Aviso>}
        {fase.k === "falhou" && (
          <div className="space-y-3">
            <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-[15px] text-destructive">{fase.erro}</p>
            <Button type="button" variant="outline" className="min-h-11" onClick={(ev) => { setFase({ k: "a_preparar" }); void passo(false, "", comCtrl(ev)); }}><RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />Tentar de novo</Button>
          </div>
        )}
        {fase.k === "pedido" && fase.estado.pedido && (
          <>
            {rede && <p role="status" className="text-sm text-muted-foreground">A ligação falhou há pouco; a tentar de novo…</p>}
            <EstadoDoPedido e={fase.estado} p={fase.estado.pedido} fotos={fotos?.id === fase.estado.pedido.id ? fotos.f : null}
              erroFotos={erroFotos?.id === fase.estado.pedido.id ? erroFotos.msg : null} abrirDeNovo={() => setTentarFotos((t) => t + 1)}
              deNovo={(ev) => { setFase({ k: "a_preparar" }); void passo(true, "", comCtrl(ev)); }} />
            {podeApagar && pronto && (
              <div className="space-y-2">
                {erroApagar && <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-[15px] text-destructive">{erroApagar}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" className="min-h-11" disabled={apagando} onClick={(ev) => { partidaApagar.current = comCtrl(ev); setAApagar("deNovo"); }}>
                    {apagando ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />}Apagar e gerar de novo
                  </Button>
                  <Button type="button" variant="ghost" className="min-h-11 text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={apagando} onClick={() => { partidaApagar.current = false; setAApagar("so"); }}>
                    <Trash2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Apagar
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
        {fase.k === "apagado" && (
          <div className="space-y-3">
            <Aviso>O 3D realista desta divisão foi apagado.</Aviso>
            {fase.aviso && <p className="text-sm text-muted-foreground">{fase.aviso}</p>}
            <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={(ev) => { setFase({ k: "a_preparar" }); void passo(true, "", comCtrl(ev)); }}>
              <Sparkles className="mr-1.5 h-4 w-4" aria-hidden="true" />Gerar 3D realista
            </Button>
          </div>
        )}
        <AlertDialog open={aApagar != null} onOpenChange={(o) => { if (!o) setAApagar(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{aApagar === "deNovo" ? "Apagar o 3D realista e gerar de novo?" : "Apagar o 3D realista desta divisão?"}</AlertDialogTitle>
              <AlertDialogDescription>
                As vistas 360 do antes e do depois ({titulo}) saem da Olyvia e não se recuperam.
                {aApagar === "deNovo" ? " Logo a seguir entra um pedido novo na fila do Blender." : ""}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="min-h-11">Cancelar</AlertDialogCancel>
              <AlertDialogAction className={cn(buttonVariants({ variant: "destructive" }), "min-h-11")}
                onClick={(ev) => {
                  const deNovo = aApagar === "deNovo", comPartida = deNovo && (partidaApagar.current || comCtrl(ev));
                  partidaApagar.current = false; setAApagar(null); void apagar(deNovo, comPartida);
                }}>
                {aApagar === "deNovo" ? "Apagar e gerar de novo" : "Apagar"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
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

function EstadoDoPedido({ e, p, fotos, erroFotos, deNovo, abrirDeNovo }: { e: EstadoRender; p: PedidoVisto; fotos: FotosRender | null; erroFotos: string | null; deNovo: (ev: React.MouseEvent) => void; abrirDeNovo: () => void }) {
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
