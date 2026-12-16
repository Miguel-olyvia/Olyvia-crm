// BMG-Services (16/12): a página dos ecrãs de Edifícios que chegam antes das tabelas deles (F3–F5): Agenda operacional, Equipas,
// Portal do cliente, o grupo «Contratos e faturação» (Contratos (avenças), Faturação) e as Leads de edifícios (menu CRM, fase 2). Carregada à parte (lazyPagina em App.tsx).
// A guarda do módulo (bmg_edificios) e as permissões bmg.* ficam na rota; aqui só o ecrã, dentro de `bmg-mod` (o «tema v2»).
import { AgendaPagina } from "@/components/bmg/agenda/AgendaPagina";
import { ContratosPagina } from "@/components/bmg/contratos/ContratosPagina";
import { EquipasPagina } from "@/components/bmg/equipas/EquipasPagina";
import { FaturacaoPagina } from "@/components/bmg/faturacao/FaturacaoPagina";
import { LeadsPagina } from "@/components/bmg/leads/LeadsPagina";
import { PortalPagina } from "@/components/bmg/portal/PortalPagina";

export type EcraGestao = "agenda" | "equipas" | "portal" | "contratos" | "faturacao" | "leads";

const ECRAS: Record<EcraGestao, () => JSX.Element> = {
  agenda: AgendaPagina, equipas: EquipasPagina, portal: PortalPagina, contratos: ContratosPagina, faturacao: FaturacaoPagina, leads: LeadsPagina,
};

export default function EdificiosGestao({ ecra }: { ecra: EcraGestao }) {
  const Ecra = ECRAS[ecra];
  return (
    <div className="bmg-mod bmg-entra">
      <Ecra />
    </div>
  );
}
