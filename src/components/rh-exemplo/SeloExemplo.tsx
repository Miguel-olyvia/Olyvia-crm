/** O selo discreto que diz que os ecrãs de Recursos Humanos desta secção usam dados de exemplo. */
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";

/** `naFaixa`: o selo vai em cima do gradiente do herói (vidro branco em vez da borda tracejada). Só muda o aspeto. */
export function SeloExemplo({ naFaixa = false }: { naFaixa?: boolean }) {
  const { t } = useTranslation();
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-normal",
        naFaixa
          ? "border border-white/40 bg-white/15 px-3 py-1 font-semibold tracking-normal text-white backdrop-blur-sm"
          : "border border-dashed text-muted-foreground",
      )}
      title={t("rhExemplo.selo.ajuda")}
    >
      {t("rhExemplo.selo")}
    </span>
  );
}
