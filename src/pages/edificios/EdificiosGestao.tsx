// BMG-Services (16/12): a página dos ecrãs de Edifícios que chegam antes das tabelas deles (F3–F5): Agenda operacional, Equipas,
// Portal do cliente, o grupo «Contratos e faturação» (Contratos (avenças), Faturação) as Leads de edifícios (menu CRM, fase 2) e os Parâmetros do Método BMG (menu Catálogo e custos, fase 2). A ficha da lead (/edificios/leads/:id) e a proposta gerada (/edificios/leads/:id/proposta) também vivem aqui. Carregada à parte (lazyPagina em App.tsx).
// A guarda do módulo (bmg_edificios) e as permissões bmg.* ficam na rota; aqui só o ecrã, dentro de `bmg-mod` (o «tema v2»).
import { AgendaPagina } from "@/components/bmg/agenda/AgendaPagina";
import { ComandoPagina } from "@/components/bmg/comando/ComandoPagina";
import { ContratosPagina } from "@/components/bmg/contratos/ContratosPagina";
import { EquipasPagina } from "@/components/bmg/equipas/EquipasPagina";
import { FaturacaoPagina } from "@/components/bmg/faturacao/FaturacaoPagina";
import { FichaLead } from "@/components/bmg/leads/FichaLead";
import { LeadsPagina } from "@/components/bmg/leads/LeadsPagina";
import { ParametrosPagina } from "@/components/bmg/parametros/ParametrosPagina";
import { PortalPagina } from "@/components/bmg/portal/PortalPagina";
import { PorValidarPagina } from "@/components/bmg/validacao/PorValidarPagina";
import { PropostaPagina } from "@/components/bmg/proposta/PropostaPagina";

export type EcraGestao = "agenda" | "equipas" | "portal" | "contratos" | "faturacao" | "leads" | "lead" | "proposta" | "parametros" | "por-validar" | "comando";

const ECRAS: Record<EcraGestao, () => JSX.Element> = {
  agenda: AgendaPagina, equipas: EquipasPagina, portal: PortalPagina, contratos: ContratosPagina, faturacao: FaturacaoPagina, leads: LeadsPagina, lead: FichaLead, proposta: PropostaPagina,
  parametros: ParametrosPagina, "por-validar": PorValidarPagina, comando: ComandoPagina,
};

export default function EdificiosGestao({ ecra }: { ecra: EcraGestao }) {
  const Ecra = ECRAS[ecra];
  return (
    <div className="bmg-mod bmg-entra">
      <Ecra />
    </div>
  );
}
