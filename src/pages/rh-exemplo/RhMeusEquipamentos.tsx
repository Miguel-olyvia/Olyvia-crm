/**
 * «A minha área > Equipamentos» (P9): o que a empresa entregou a quem está a usar a aplicação, e o aviso de uma avaria. A rota pede `hr.pessoas.view.own`; a leitura e o aviso
 * resolvem a pessoa pela conta, na base. Sem organização ativa mostra o estado próprio.
 */
import { MeusEquipamentos } from "@/components/ativos/MeusEquipamentos";
import { NoOrganizationState } from "@/components/NoOrganizationState";
import { useCompany } from "@/components/rh-exemplo/hooks/useCompany";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";

export default function RhMeusEquipamentos() {
  const { activeCompany, isLoading } = useCompany();
  if (isLoading) return <OlyviaLoader />;
  if (!activeCompany) return <NoOrganizationState />;
  return <MeusEquipamentos />;
}
