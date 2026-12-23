// Um 3D já feito que ficou com paredes a dobrar ou coisas fora do sítio arruma-se num toque, sem o pedir outra vez ao Claude (e sem
// gastar nada). Só aparece quando há o que arrumar, e dá para desfazer enquanto ninguém mexer mais na planta.
import { useMemo, useState } from "react";
import { Check, Sparkles, Undo2 } from "lucide-react";
import { postosDosAtivos } from "../gerar/regrasAssentar";
import { arrumarFeito } from "../gerar/regrasRepetidos";
import { BotaoLigeiro, BotaoPrincipal } from "../pecas";
import type { Construcao } from "../tresd/regrasConstrucao";
import type { AtivoPlanta } from "../tresd/regrasPlanta";

const quantas = (n: number, uma: string, varias: string) => (n ? [n === 1 ? uma : `${n} ${varias}`] : []);
/** `aoGuardar` devolve a versão que ficou, ou null se não ficou guardada. */
export function ArrumarRepetidos({ gravada, ativos, versao, aGravar, aoGuardar }: { gravada: Construcao; ativos: readonly AtivoPlanta[]; versao: number | null; aGravar: boolean; aoGuardar: (c: Construcao) => Promise<number | null> }) {
  const r = useMemo(() => arrumarFeito(gravada, postosDosAtivos(gravada, ativos)), [gravada, ativos]), [feito, setFeito] = useState<{ antes: Construcao; versao: number } | null>(null), [deixar, setDeixar] = useState(false);
  const porArrumar = r.repetidos + r.mexidos, podeDesfazer = !!feito && feito.versao === versao;
  if (deixar || (!podeDesfazer && !porArrumar)) return null;
  const arrumar = async () => { const v = await aoGuardar(r.construcao); if (v != null) setFeito({ antes: gravada, versao: v }); };
  // quem desfaz quer como estava: não se volta a sugerir
  const desfazer = async () => { if (feito && (await aoGuardar(feito.antes)) != null) { setFeito(null); setDeixar(true); } };
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[2rem] bg-[hsl(var(--bms-menta))] p-4 pl-5 text-[hsl(var(--bms-menta-t))] shadow-cartao">
      <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-card">{podeDesfazer ? <Check className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}</span>
      <div className="min-w-0 flex-1 basis-52">
        <p className="font-bold">{podeDesfazer ? "Arrumado" : "Há coisas para arrumar neste 3D"}</p>
        <p className="text-sm">{podeDesfazer ? "Cada parede aparece uma vez e as coisas voltaram ao sítio." : `${[...quantas(r.repetidos, "1 repetida", "repetidas"), ...quantas(r.mexidos, "1 fora do sítio", "fora do sítio")].join(" e ")}. Não gasta nada e dá para desfazer.`}</p>
      </div>
      {podeDesfazer ? <BotaoLigeiro type="button" disabled={aGravar} onClick={() => void desfazer()} className="min-h-11"><Undo2 aria-hidden="true" className="h-4 w-4" />Desfazer</BotaoLigeiro>
        : <BotaoPrincipal type="button" disabled={aGravar} onClick={() => void arrumar()} className="max-sm:w-full">{aGravar ? "A arrumar…" : "Arrumar"}</BotaoPrincipal>}
    </div>
  );
}
