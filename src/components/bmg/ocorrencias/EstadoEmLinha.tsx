// BMG-Services (fase 1): o estado da ocorrência em linha (selEstado do protótipo). Um seletor com o estado atual e só as passagens
// permitidas pelas regras de regras.ts (passagensPermitidas → podeMudarPara): o técnico avança, o responsável também recua, a
// corretiva sem estimativa aprovada não passa a «Em curso» nem a «Resolvida». Chama a mesma escrita da ficha
// (useMudarEstadoOcorrencia → bmg_mudar_estado_ocorrencia); o servidor volta a verificar tudo. Sem passagens: só o selo.
import { cn } from "@/lib/utils";
import { useMudarEstadoOcorrencia } from "@/hooks/bmg/useOcorrencias";
import { ROTULO_ESTADO_OCORRENCIA, type EstadoOcorrencia, type OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { passagensPermitidas, podeIniciar } from "./regras";

/** O tom de cada estado (o est mau/info/bom do protótipo), com as cores dos selos de SLA do tema. */
export const TOM_ESTADO_OC: Record<EstadoOcorrencia, "mau" | "info" | "bom"> = { aberta: "mau", em_curso: "info", resolvida: "bom" };

/** O selo do estado no tema v2 (funciona também fora de `.bmg-mod`, ex.: na folha lateral). */
export const SeloEstadoOc = ({ e, className }: { e: EstadoOcorrencia; className?: string }) => (
  <span className={cn("bmg-chip", `sla-${TOM_ESTADO_OC[e] ?? "sem"}`, className)}>{ROTULO_ESTADO_OCORRENCIA[e] ?? e}</span>
);

const COR_SELETOR: Record<EstadoOcorrencia, string> = {
  aberta: "border-[#c4224a]/40 bg-[#c4224a]/10 text-[#a51c3e] dark:text-[hsl(346_78%_72%)]",
  em_curso: "border-[#4462ff]/40 bg-[#4462ff]/10 text-[#2f4be0] dark:text-[#b3beff]",
  resolvida: "border-[hsl(152_60%_36%)]/40 bg-[hsl(152_60%_36%)]/10 text-[hsl(152_60%_26%)] dark:text-[hsl(150_55%_62%)]",
};

type Oc = Pick<OcorrenciaResumo, "id" | "titulo" | "tipo" | "estado" | "pode_editar" | "pode_aprovar" | "estimativa" | "pode_executar">;

export function EstadoEmLinha({ o }: { o: Oc }) {
  const mudar = useMudarEstadoOcorrencia();
  const passagens = passagensPermitidas(o);
  if (!passagens.length) {
    // sem passagens: o selo; na corretiva parada à espera da estimativa, o porquê no título
    const porta = o.estado === "aberta" && o.tipo === "corretiva" ? podeIniciar(o) : null;
    return <span title={porta && !porta.ok ? porta.porque : undefined}><SeloEstadoOc e={o.estado} /></span>;
  }
  return (
    <select
      className={cn(
        "h-8 min-w-[118px] cursor-pointer rounded-full border px-3 text-[12.5px] font-semibold disabled:cursor-wait disabled:opacity-60",
        COR_SELETOR[o.estado],
      )}
      aria-label={`Estado da ocorrência ${o.titulo}`}
      value={o.estado}
      disabled={mudar.isPending}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onChange={(e) => {
        const para = e.target.value as EstadoOcorrencia;
        if (para !== o.estado && passagens.includes(para)) mudar.mutate({ id: o.id, estado: para });
      }}
    >
      <option value={o.estado}>{ROTULO_ESTADO_OCORRENCIA[o.estado]}</option>
      {passagens.map((e) => <option key={e} value={e}>{ROTULO_ESTADO_OCORRENCIA[e]}</option>)}
    </select>
  );
}
