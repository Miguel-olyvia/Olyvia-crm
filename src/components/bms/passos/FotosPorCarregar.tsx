// As fotos que os passos, o guia e os equipamentos deste edifício já citam mas ainda não foram carregadas (por exemplo, depois de importar um
// dossiê por SQL, que não leva ficheiros). Escolhe-se a pasta e cada ficheiro vai para o sítio dele, pelo nome.
import { useRef, useState } from "react";
import { FolderOpen, Images } from "lucide-react";
import { useCarregarFotosEmFalta, useFotosBms, usePassosDasRotinas } from "@/hooks/bms/usePassosBms";
import { useRotinasDoEdificio } from "@/hooks/bms/useServicoEdificioBms";
import type { Ativo } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { BotaoPrincipal, CARTAO, TOM } from "../pecas";
import type { Guia } from "../edificio/guia/regrasGuia";
import { caminhosDosPassos, casarFotos } from "./regrasPassos";

export function FotosPorCarregar({ edificioId, guia, ativos }: { edificioId: string; guia: Guia; ativos: readonly Ativo[] }) {
  const rotinas = useRotinasDoEdificio(edificioId), p = usePassosDasRotinas(rotinas.data ?? []), carregar = useCarregarFotosEmFalta(), [n, setN] = useState(0), [total, setTotal] = useState(0), [aviso, setAviso] = useState<string | null>(null), entrada = useRef<HTMLInputElement>(null);
  const citadas = [...new Set([...guia.plantas.map((f) => f.caminho), ...guia.situacoes.flatMap((s) => caminhosDosPassos(s.passos)), ...ativos.flatMap((a) => (a.fotos ?? []).map((f) => f.caminho)), ...(rotinas.data ?? []).flatMap((r) => caminhosDosPassos(p.de(r)))])];
  const vistas = useFotosBms(citadas), faltam = citadas.filter((c) => !vistas.data?.[c]);
  if (rotinas.isLoading || p.aLer || !vistas.data || vistas.isPlaceholderData || !faltam.length) return null;
  const escolher = (l: File[]) => {
    const pares = casarFotos(l, faltam);
    setAviso(pares.length ? null : "Nenhum destes ficheiros é uma das fotos que faltam. Escolha a pasta das fotos deste edifício."); setN(0); setTotal(pares.length);
    if (pares.length) carregar.mutate({ pares, aoAvancar: setN });
  };
  return (
    <section aria-label="Fotos por carregar" className={cn(CARTAO, "bms-entra flex flex-wrap items-center gap-4 p-4 sm:p-5")}>
      <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-2xl", TOM.lilas)}><Images className="h-6 w-6" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1 basis-48"><p className="font-bold">{faltam.length === 1 ? "Falta carregar 1 foto" : `Faltam carregar ${faltam.length} fotos`}</p><p className="text-[15px] text-muted-foreground" aria-live="polite">{carregar.isPending ? `${n} de ${total} carregadas` : "Escolha a pasta: cada foto vai para o seu passo."}</p>{aviso ? <p role="alert" className="text-sm font-semibold text-destructive">{aviso}</p> : null}</div>
      <input ref={(e) => { entrada.current = e; e?.setAttribute("webkitdirectory", ""); }} type="file" multiple className="sr-only" tabIndex={-1} aria-label="Escolher a pasta das fotos" onChange={(e) => { escolher(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      <BotaoPrincipal type="button" className="max-sm:w-full" disabled={carregar.isPending} onClick={() => entrada.current?.click()}><FolderOpen className="h-5 w-5" aria-hidden="true" />{carregar.isPending ? "A carregar…" : "Escolher a pasta"}</BotaoPrincipal>
    </section>
  );
}
