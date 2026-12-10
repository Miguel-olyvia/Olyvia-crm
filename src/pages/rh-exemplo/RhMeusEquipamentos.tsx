/**
 * «A minha área > Equipamentos» (P9): o que a empresa entregou a quem está a usar a aplicação, e o aviso de uma avaria. A rota pede `hr.pessoas.view.own`; a leitura e o aviso
 * resolvem a pessoa pela conta, na base. Sem organização ativa mostra o estado próprio.
 */
import { MeusEquipamentos } from "@/components/ativos/MeusEquipamentos";
import { NoOrganizationState } from "@/components/NoOrganizationState";
import { useCompany } from "@/components/rh-exemplo/hooks/useCompany";
import { ENTRADA } from "@/components/rh-exemplo/visual/estilos";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { cn } from "@/lib/utils";

/**
 * Aspeto (lote 4), igual às outras páginas da minha área, sem tocar em `ativos/MeusEquipamentos` (que fica como está): só
 * classes por herança. O cabeçalho (título e texto, os mesmos) passa a herói com o gradiente da marca; as secções ganham os
 * cartões de cantos de 20 px e os títulos a roxo profundo. Os estados, a lista e o diálogo de avaria não mudam.
 */
const ASPETO_MINHA_AREA = cn(
  "[&>div]:max-w-4xl",
  "[&>div>header]:relative [&>div>header]:overflow-hidden [&>div>header]:rounded-3xl [&>div>header]:bg-[image:var(--gradient-primary)]",
  "[&>div>header]:px-6 [&>div>header]:py-6 sm:[&>div>header]:px-9 sm:[&>div>header]:py-8 [&>div>header]:text-white",
  "[&>div>header]:space-y-3 [&>div>header]:shadow-[0_18px_40px_hsl(var(--primary)/0.28)]",
  "[&>div>header_h1]:text-4xl [&>div>header_h1]:font-extrabold [&>div>header_h1]:leading-none [&>div>header_h1]:tracking-[-0.04em] sm:[&>div>header_h1]:text-[48px]",
  "[&>div>header_p]:max-w-[560px] [&>div>header_p]:text-[15px] [&>div>header_p]:leading-relaxed [&>div>header_p]:text-white",
  "[&_section]:rounded-[20px] [&_section]:border-border [&_section]:shadow-[0_1px_2px_hsl(var(--primary)/0.06)]",
  "[&_section_h2]:text-lg [&_section_h2]:font-extrabold [&_section_h2]:tracking-[-0.02em] [&_section_h2]:text-violet-950 dark:[&_section_h2]:text-violet-100",
);

export default function RhMeusEquipamentos() {
  const { activeCompany, isLoading } = useCompany();
  if (isLoading) return <OlyviaLoader />;
  if (!activeCompany) return <NoOrganizationState />;
  return (
    <div className={cn(ENTRADA, ASPETO_MINHA_AREA)}>
      <MeusEquipamentos />
    </div>
  );
}
