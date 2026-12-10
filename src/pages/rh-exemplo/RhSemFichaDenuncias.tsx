/** O que se vê em «Denunciar» e «As minhas denúncias» quando a sessão não tem ficha em RH (nos dados de exemplo, não acontece). */
import { HeroRh } from "@/components/rh-exemplo/visual/HeroRh";
import { HERO_COMPACTO } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";

export function SemFichaDenuncias() {
  const { t } = useTranslation();
  return (
    // Aspeto (lote 4): o herói do RH, com o mesmo título (h1) e o mesmo texto.
    <div className="p-4 sm:p-6">
      <HeroRh titulo={t("cdm.semFicha.titulo")} subtitulo={t("cdm.semFicha.texto")} className={HERO_COMPACTO} />
    </div>
  );
}

/** Enquanto a ficha ligada à sessão se lê: evita piscar «Sem ficha» a quem a tem. */
export function CarregandoDenuncias() {
  const { t } = useTranslation();
  return (
    <div className="m-4 rounded-[20px] border border-border bg-card px-5 py-4 text-sm text-muted-foreground sm:m-6" role="status" aria-live="polite">
      {t("cdm.carregandoFicha")}
    </div>
  );
}
