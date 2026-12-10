/**
 * «Ver como a pessoa vê»: o índice dos oito estados da página pública do convite de admissão. Cada cartão diz o nome do
 * estado, a pessoa de exemplo que o ilustra, o que ela vê numa frase e leva (no mesmo separador) à página pública do
 * token de demonstração. Só dados de exemplo: não lê nem escreve nada.
 */
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { SeloExemplo } from "@/components/rh-exemplo/SeloExemplo";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { ESTADOS_CONVITE, caminhoDoConvite } from "@/components/rh-exemplo/convite/estadosConvite";
import { HeroRh } from "@/components/rh-exemplo/visual/HeroRh";
import { CARTAO, GRADIENTE } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";

function CabecalhoPagina() {
  const { t } = useTranslation();
  return (
    <HeroRh
      titulo={<>{t("rhAdmIdx.titulo")}<SeloExemplo naFaixa /></>}
      subtitulo={t("rhAdmIdx.sub")}
    />
  );
}

/** «Abrir»: o botão secundário de contorno lilás do protótipo (uma ligação, como antes). */
const LIGACAO_ABRIR = cn(
  "inline-flex min-h-11 items-center justify-center gap-2 self-start whitespace-nowrap rounded-xl border border-primary/30 bg-card px-4 text-sm font-semibold text-violet-700",
  "transition-all duration-200 hover:-translate-y-px hover:border-primary/60 hover:text-violet-800 hover:shadow-[0_4px_16px_hsl(var(--primary)/0.15)]",
  "motion-reduce:transition-none motion-reduce:hover:translate-y-0 dark:text-violet-300 dark:hover:text-violet-200",
);

export default function RhAdmissaoIndice() {
  const { t } = useTranslation();
  return (
    <div className="space-y-5 p-4 sm:p-6">
      <CabecalhoPagina />
      <ol className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label={t("rhAdmIdx.lista")}>
        {ESTADOS_CONVITE.map((estado, i) => {
          const nome = t(`rhAdmIdx.e.${estado.chave}.nome`);
          return (
            <li
              key={estado.token}
              data-testid={`estado-${estado.token}`}
              className={cn(
                CARTAO,
                "flex flex-col gap-3 p-5 transition-all duration-200 hover:border-primary/40 hover:shadow-[0_6px_20px_hsl(var(--primary)/0.12)] motion-reduce:transition-none",
              )}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-mono text-xs tabular-nums text-muted-foreground">{t("rhAdmIdx.passo", { n: i + 1, total: ESTADOS_CONVITE.length })}</p>
                  <span
                    aria-hidden="true"
                    className={cn(GRADIENTE, "flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold tabular-nums text-white shadow-[0_4px_12px_hsl(var(--primary)/0.3)]")}
                  >
                    {i + 1}
                  </span>
                </div>
                <h2 className="text-lg font-extrabold leading-snug tracking-[-0.02em] text-violet-950 dark:text-violet-100">{nome}</h2>
                <p className="text-sm text-muted-foreground">{t("rhAdmIdx.pessoa", { nome: estado.pessoa })}</p>
              </div>
              <p className="flex-1 border-t border-border/70 pt-3 text-sm leading-relaxed text-foreground/85">{t(`rhAdmIdx.e.${estado.chave}.ve`)}</p>
              <Link
                to={caminhoDoConvite(estado.token)}
                aria-label={t("rhAdmIdx.abrirAria", { estado: nome })}
                className={cn(LIGACAO_ABRIR, FOCO)}
              >
                {t("rhAdmIdx.abrir")}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
