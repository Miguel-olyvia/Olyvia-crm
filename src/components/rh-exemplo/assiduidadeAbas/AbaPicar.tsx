// A aba «Picar»: o botão de picar, o local e o registo do dia (as picagens de hoje). Só para a própria pessoa.
import { Clock } from "lucide-react";
import { useMemo } from "react";
import { BotaoPicar } from "@/components/rh-exemplo/assiduidade/BotaoPicar";
import type { useAssiduidadeDaPessoa } from "@/components/rh-exemplo/hooks/useAssiduidadeDaPessoa";
import type { useLocaisTrabalho } from "@/components/rh-exemplo/hooks/useLocaisTrabalho";
import { LEITOR_PICAGENS, emVigor, hojeIso } from "@/components/rh-exemplo/lib/assiduidade";
import { leituraDoPlaneado } from "@/components/rh-exemplo/lib/planeadoDoDia";
import { GRADIENTE } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";

type PropsBotao = Parameters<typeof BotaoPicar>[0];

/** Os anéis ténues por cima do gradiente (decorativos), no canto do cartão. */
function Aneis() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 520 520"
      fill="none"
      className="pointer-events-none absolute -bottom-56 -left-40 h-[520px] w-[520px] opacity-60"
    >
      <circle cx="260" cy="260" r="250" stroke="#FFFFFF" strokeOpacity=".3" />
      <circle cx="260" cy="260" r="190" stroke="#FFFFFF" strokeOpacity=".22" />
      <circle cx="260" cy="260" r="130" stroke="#FFFFFF" strokeOpacity=".15" />
    </svg>
  );
}

/**
 * O cartão de picar no aspeto novo (lote 4): o gradiente da marca, a hora grande e o botão redondo branco. O título, o
 * botão e tudo o que ele faz são os mesmos de antes (`BotaoPicar`); aqui só muda a moldura.
 */
function CartaoPicar(props: Omit<PropsBotao, "idPrefixo">) {
  const { t } = useTranslation();
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-[28px] px-6 py-7 text-white shadow-[0_18px_48px_hsl(var(--primary)/0.3)] sm:px-9 sm:py-9",
        GRADIENTE,
      )}
    >
      <Aneis />
      <h3
        className="relative z-[1] mb-5 flex items-center gap-2.5 text-sm font-bold uppercase tracking-[0.08em]"
      >
        <span aria-hidden="true" className="flex size-7 items-center justify-center rounded-full bg-white/20 ring-4 ring-white/10">
          <Clock className="h-4 w-4" />
        </span>
        {t("hr.assiduidade.picar.titulo")}
      </h3>
      <div className="relative z-[1]">
        <BotaoPicar {...props} idPrefixo="hr-ficha-picar" />
      </div>
    </div>
  );
}

interface LigadaProps {
  assiduidade: ReturnType<typeof useAssiduidadeDaPessoa>;
  locais: ReturnType<typeof useLocaisTrabalho>["locais"];
  podePicar: boolean;
}

/** A aba «Picar» ligada aos dados da pessoa: as picagens e o planeado de hoje, e a gravação de uma picagem nova. */
export function AbaPicar({ assiduidade, locais, podePicar }: LigadaProps) {
  const hoje = hojeIso();
  const picagensDeHoje = useMemo(
    () => emVigor(assiduidade.picagens, LEITOR_PICAGENS).filter((p) => p.data_local === hoje),
    [assiduidade.picagens, hoje],
  );
  const planeadoDeHoje = useMemo(() => leituraDoPlaneado(assiduidade.planeado, hoje).intervalos, [assiduidade.planeado, hoje]);
  return (
    <CartaoPicar
      picagensDeHoje={picagensDeHoje} planeadoDeHoje={planeadoDeHoje} locais={locais} podePicar={podePicar} aGravar={assiduidade.saving}
      onPicar={(args) =>
        assiduidade.picar({
          sentido: args.sentido, localId: args.localId, latitude: args.latitude, longitude: args.longitude,
          precisaoMetros: args.precisaoMetros, origem: "web",
        })
      }
    />
  );
}
