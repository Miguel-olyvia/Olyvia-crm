// BMG-Services (fase 5): a área do cliente do portal de edifícios (/portal-edificio). Carregada à parte (lazyPagina em App.tsx).
// Fica fora dos guardas do CRM, do portal da Mudelar e do portal do fornecedor: a própria página exige sessão e
// bmg_portal_eu().acesso (o servidor decide o que a conta vê).
import { PortalCliente } from "@/components/bmg/portal/PortalCliente";

export default function PortalEdificio() {
  return <PortalCliente />;
}
