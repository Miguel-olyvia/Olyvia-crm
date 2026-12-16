// BMG-Services (fase 5): «Fotografar fachadas» (vFaces do protótipo): uma fotografia de frente por face (frente, traseira, laterais)
// e o corte em % (0 a 45) de cada lado, para enquadrar só o prédio. O servidor grava-a também em bmg_edificios.fachadas (a coluna que
// a maquete lê). Carregar, ajustar e remover só com `permissoes.editar` (bmg.edificios.editar na dona). Usado no separador
// «Fotografias 360°» e no diálogo «Fotografar fachadas» da ficha.
import { useState } from "react";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useApagarFoto, useFotos, useGuardarFoto, useUrlsAssinados } from "@/hooks/bmg/useFotos";
import { FACES, type CorteFachada, type FaceFachada, type LeituraFotos } from "@/hooks/bmg/tiposF5";
import { Carregando, EmPreparacao, ErroLeitura } from "../pecas";
import { useConfirmar } from "../edificio/Confirmar";
import { BotaoCarregar } from "./BotaoCarregar";
import "../documento.css";

const LADOS: readonly [keyof CorteFachada, string][] = [["t", "Cortar em cima"], ["b", "Cortar em baixo"], ["l", "Cortar à esquerda"], ["r", "Cortar à direita"]];
const limitar = (v: number) => Math.max(0, Math.min(45, Math.round(Number.isFinite(v) ? v : 0)));

function CorteFace({ fotoId, face, corte, editar }: { fotoId: string; face: FaceFachada; corte: CorteFachada; editar: boolean }) {
  const guardar = useGuardarFoto();
  const [v, setV] = useState<CorteFachada>({ t: corte.t ?? 0, b: corte.b ?? 0, l: corte.l ?? 0, r: corte.r ?? 0 });
  const gravar = (k: keyof CorteFachada, n: number) => {
    const novo = { ...v, [k]: limitar(n) };
    setV(novo);
    if (novo[k] !== (corte[k] ?? 0)) guardar.mutate({ id: fotoId, corte: novo });
  };
  return (
    <div className="bmg-crop">
      {LADOS.map(([k, l]) => (
        <label key={k} htmlFor={`crop-${face}-${k}`}>{l} (%)
          <input id={`crop-${face}-${k}`} type="number" min={0} max={45} step={1} disabled={!editar}
            className="h-10 rounded-lg border border-input bg-background px-2 text-sm disabled:opacity-60"
            value={v[k]} onChange={(e) => setV((x) => ({ ...x, [k]: Number(e.target.value) }))} onBlur={(e) => gravar(k, Number(e.target.value))} />
        </label>
      ))}
    </div>
  );
}

export function FacesFachada({ d }: { d: LeituraFotos }) {
  const editar = !!d.permissoes?.editar;
  const fz = d.fachadas ?? {};
  const urls = useUrlsAssinados(FACES.map((f) => fz[f.v]?.caminho));
  const apagar = useApagarFoto();
  const { confirmar, dialogo } = useConfirmar();
  return (
    <div data-testid="bmg-faces">
      <p className="mb-3 text-sm text-muted-foreground">
        Carregue uma fotografia de frente para cada fachada. A maquete usa-a como textura dessa face; ajuste o corte (em %) para enquadrar só o prédio. As faces sem fotografia mantêm a textura gerada.
      </p>
      <div className="bmg-faces">
        {FACES.map((f) => {
          const o = fz[f.v];
          const url = o?.caminho ? urls[o.caminho] : undefined;
          return (
            <div key={f.v} className="bmg-face">
              <h3 className="font-semibold">{f.l}</h3>
              <div className="bmg-face-img">
                {url ? <img src={url} alt={`Fotografia da fachada ${f.l.toLowerCase()}`} width={320} height={240} /> : o?.caminho ? "A abrir…" : "Sem fotografia"}
              </div>
              {editar ? <BotaoCarregar variante="outline" rotulo={o ? "Substituir" : "Carregar fotografia"} pedido={{ edificio: d.edificio_id, prefixo: d.prefixo, tipo: "fachada", face: f.v }} /> : null}
              {o ? (
                <>
                  <CorteFace key={`${o.foto_id}-${JSON.stringify(o.corte)}`} fotoId={o.foto_id} face={f.v} corte={o.corte ?? { t: 0, b: 0, l: 0, r: 0 }} editar={editar} />
                  {editar ? (
                    <Button type="button" size="sm" variant="outline" className="text-destructive"
                      onClick={() => confirmar({ titulo: `Remover a fotografia da fachada ${f.l.toLowerCase()}?`, texto: "A face volta à textura gerada.", acao: "Remover", aoConfirmar: () => apagar.mutate(o.foto_id) })}>
                      Remover fotografia
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
          );
        })}
      </div>
      {!editar ? <p className="mt-3 text-sm text-muted-foreground">Só quem pode editar este edifício consegue carregar fotografias.</p> : null}
      {dialogo}
    </div>
  );
}

/** O diálogo «Fotografar fachadas» (botão da barra da maquete no protótipo). */
export function DialogoFachadas({ edificioId, nome, aoFechar }: { edificioId: string; nome: string; aoFechar: () => void }) {
  const { dados, carregando, emPreparacao, erro, recarregar } = useFotos(edificioId);
  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Fotografias das fachadas · {nome}</DialogTitle>
          <DialogDescription className="sr-only">Uma fotografia por face, com o corte em percentagem.</DialogDescription>
        </DialogHeader>
        {emPreparacao ? <EmPreparacao texto="As fotografias ainda não estão ligadas à base de dados desta empresa." />
          : erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} />
          : carregando || !dados ? <Carregando /> : <FacesFachada d={dados} />}
        <DialogFooter><Button type="button" onClick={aoFechar}>Concluído</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BotaoFotografarFachadas({ aoClicar }: { aoClicar: () => void }) {
  return <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={aoClicar}><Camera className="h-4 w-4" aria-hidden="true" />Fotografar fachadas</Button>;
}
