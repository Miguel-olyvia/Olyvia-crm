// 14/12 (Rúben: «no reflexo do espelho metermos no lugar do espectador um fantasma, algo distorcido com olhos, a dar a entender que a
// AI está a meter-se ali»). Só no modo de teste do super admin, dentro da janela do 3D realista: pede ao Blender um 360 com um vulto
// que só se vê no espelho. Fica à parte do 3D realista da divisão (a base guarda-o como partida): nunca chega ao cliente.
import { useCallback, useEffect, useRef, useState } from "react";
import { Ghost, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { impressaoDoPedido, type PedidoRender } from "./cenaRender";
import { Panorama360 } from "./Panorama360";
import { assinarRender, fotosDoPedido, lerEstadoPartida, pedirPartida, type EstadoRender, type FotosRender } from "./renderReal";

const ESPERA_MS = 4000;

export function Partida({ numero, divisao, cena }: { numero: number; divisao: string; cena: PedidoRender }) {
  const [e, setE] = useState<EstadoRender | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aPedir, setAPedir] = useState(false);
  const [fotos, setFotos] = useState<{ id: string; f: FotosRender } | null>(null);
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  const ler = useCallback(async () => {
    try {
      const x = await lerEstadoPartida(numero, divisao);
      if (vivo.current) { setE(x); setErro(null); }
    } catch (err) {
      if (vivo.current) setErro(err instanceof Error ? err.message : String(err));
    }
  }, [numero, divisao]);
  useEffect(() => { void ler(); }, [ler]);

  const p = e?.pedido ?? null;
  const aCaminho = !!p && p.estado !== "pronto" && p.estado !== "erro";
  useEffect(() => {
    if (!aCaminho) return;
    const t = window.setTimeout(() => { void ler(); }, ESPERA_MS);
    return () => window.clearTimeout(t);
  }, [aCaminho, e, ler]);
  useEffect(() => {
    if (!p || p.estado !== "pronto" || fotos?.id === p.id) return;
    fotosDoPedido(p).then((f) => vivo.current && setFotos({ id: p.id, f }), (err: Error) => vivo.current && setErro(err.message));
  }, [p, fotos?.id]);

  const pedir = async () => {
    setAPedir(true); setErro(null);
    try {
      const imp = await impressaoDoPedido(cena);
      const novo = await assinarRender(await pedirPartida(numero, divisao, imp, cena));
      if (vivo.current) setE((x) => ({ a_frente: null, trabalhador_visto_em: null, anterior: null, ...x, pedido: novo }));
      await ler();
    } catch (err) {
      if (vivo.current) setErro(err instanceof Error ? err.message : String(err));
    } finally {
      if (vivo.current) setAPedir(false);
    }
  };

  return (
    <section aria-label="Partida do modo de teste" className="space-y-2 rounded-xl border border-dashed border-primary/40 p-3">
      <h3 className="flex items-center gap-1.5 text-[15px] font-semibold"><Ghost className="h-4 w-4 text-primary" aria-hidden="true" />Modo de teste: um visitante no espelho</h3>
      <p className="text-sm text-muted-foreground">
        O Blender desenha esta divisão com um vulto que só se vê no reflexo do espelho. Fica só aqui: o 3D realista da divisão e o portal do cliente não o mostram. Sem espelho, sai normal.
      </p>
      {erro && <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-[15px] text-destructive">{erro}</p>}
      {aCaminho && (
        <p role="status" className="flex items-center gap-2 text-sm">
          <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
          {p?.estado === "a_fazer" ? "O Blender está a desenhar a partida…" : "A partida está na fila do Blender…"}
        </p>
      )}
      {p?.estado === "erro" && <p role="alert" className="text-sm text-destructive">A partida falhou: {p.erro ?? "sem mais detalhe"}.</p>}
      {p?.estado === "pronto" && fotos?.id === p.id && <Panorama360 fotos={fotos.f} />}
      {!aCaminho && (
        <Button type="button" variant="outline" className="min-h-11" disabled={aPedir} onClick={() => void pedir()}>
          {aPedir ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : <Ghost className="mr-1.5 h-4 w-4" aria-hidden="true" />}
          {p?.estado === "pronto" ? "Pedir outra partida" : "Pedir a partida"}
        </Button>
      )}
    </section>
  );
}
