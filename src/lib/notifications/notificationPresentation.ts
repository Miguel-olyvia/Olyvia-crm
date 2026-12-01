import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/lib/toast";
import { MENSAGEM_SEM_PERMISSAO_DESTINO } from "@/lib/rotasForaDoMenu";

export type NotificationLike = {
  type: string;
  link: string | null;
  entity_type: string | null;
  entity_id: string | null;
  organization_id: string | null;
  priority: string | null;
  action_config: Record<string, any> | null;
};

export const notificationPriorityOrder: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

export const notificationPriorityDotColors: Record<string, string> = {
  urgent: "bg-destructive",
  high: "bg-destructive/80",
  medium: "bg-orange-500",
  low: "bg-amber-500",
};

export const notificationPriorityColors: Record<string, string> = {
  urgent: "bg-destructive text-destructive-foreground",
  high: "bg-destructive/80 text-destructive-foreground",
  medium: "bg-orange-500 text-white",
  low: "bg-amber-500 text-white",
};

export const sortNotificationsByPriority = <T extends { priority?: string | null }>(a: T, b: T) =>
  (notificationPriorityOrder[a.priority || "low"] ?? 3) - (notificationPriorityOrder[b.priority || "low"] ?? 3);

export const appendTimestamp = (route: string) => {
  const separator = route.includes("?") ? "&" : "?";
  return `${route}${separator}_t=${Date.now()}`;
};

// /operacao e /duc-app são aplicações à parte (o Vercel serve-as noutro
// index.html): o router do CRM não as conhece e mostrava a página 404. Esses
// links abrem com uma navegação normal do browser.
const OTHER_APP_PREFIXES = ["/operacao", "/duc-app"];

export const isOtherAppRoute = (route: string) =>
  OTHER_APP_PREFIXES.some((p) => route === p || route.startsWith(`${p}/`) || route.startsWith(`${p}?`));

// 05/11 (ronda 2): `podeAbrir` é a guarda da rota (usePodeAbrirDestino): uma notificação de um orçamento, proposta, contrato ou
// pedido só abre a página a quem a rota deixa entrar; aos outros diz porquê, em vez de levar a um «Sem acesso». Devolve se abriu.
export const openNotificationRoute = (
  navigate: (to: string, opts?: { replace?: boolean }) => void,
  route: string,
  podeAbrir?: (destino: string) => boolean,
): boolean => {
  if (podeAbrir && !podeAbrir(route)) {
    toast.error(MENSAGEM_SEM_PERMISSAO_DESTINO);
    return false;
  }
  if (isOtherAppRoute(route)) {
    window.location.assign(route);
    return true;
  }
  navigate(appendTimestamp(route), { replace: true });
  return true;
};

// P8 dos Ativos: os alertas do património chegam com o tipo `patrimonio_<marco>` e o entity_type `patrimonio_<licenca|viatura|ativo|pessoa>`. A base grava a ligação (`link`), que manda sempre;
// sem ela (uma notificação antiga) o sino leva ao sítio que o destinatário consegue abrir: o separador das licenças, o próprio ativo (`?ativo=<id>`, que o ecrã dos Ativos abre), a Frota
// (quem gere viaturas tem fleet.manage, não necessariamente ativos.view) ou a ficha da pessoa no RH (quem saiu). Nunca devolve nulo: o pior caso é a lista dos ativos.
export const isPatrimonioNotification = (notification: Pick<NotificationLike, "type">): boolean =>
  typeof notification.type === "string" && notification.type.startsWith("patrimonio_");

const getPatrimonioRoute = (notification: Pick<NotificationLike, "entity_type" | "entity_id">): string => {
  switch (notification.entity_type) {
    case "patrimonio_licenca": return "/ativos?aba=licencas";
    case "patrimonio_viatura": return "/frota/viaturas";
    case "patrimonio_pessoa": return notification.entity_id ? `/rh-exemplo/pessoas/${notification.entity_id}` : "/ativos?aba=saidas";
    case "patrimonio_ativo": return notification.entity_id ? `/ativos?ativo=${notification.entity_id}` : "/ativos";
    default: return "/ativos";
  }
};

export const getNotificationRoute = async (notification: NotificationLike): Promise<string | null> => {
  if (notification.link) return notification.link;
  if (isPatrimonioNotification(notification)) return getPatrimonioRoute(notification);

  const actionConfig = notification.action_config || {};
  const referenceId = actionConfig.proposal_id || actionConfig.contract_id || actionConfig.client_id || actionConfig.contact_id || actionConfig.entity_id || notification.entity_id;

  if (actionConfig.proposal_id) return `/proposals?open=${actionConfig.proposal_id}`;
  if (actionConfig.contract_id) return `/client-contracts?open=${actionConfig.contract_id}`;
  if (actionConfig.client_id) return `/pessoas?open=${actionConfig.client_id}`;
  if (actionConfig.contact_id && !actionConfig.entity_id) return `/pessoas?open=${actionConfig.contact_id}`;

  if ((notification.type === "action_due_today" || notification.type === "action_overdue") && referenceId) {
    let clientQuery = supabase.from("anew_clients").select("id").or(`id.eq.${referenceId},entity_id.eq.${referenceId}`).neq("status", "inactive").limit(1);
    let contactQuery = supabase.from("anew_contacts").select("id").or(`id.eq.${referenceId},entity_id.eq.${referenceId}`).is("converted_to_client_id", null).neq("status", "inactive").limit(1);

    if (notification.organization_id) {
      clientQuery = clientQuery.eq("organization_id", notification.organization_id);
      contactQuery = contactQuery.eq("organization_id", notification.organization_id);
    }

    const [clientResult, contactResult] = await Promise.all([clientQuery, contactQuery]);
    const clientRecord = clientResult.data?.[0] ?? null;
    const contactRecord = contactResult.data?.[0] ?? null;

    if (clientRecord) return `/pessoas?open=${clientRecord.id}`;
    if (contactRecord) return `/pessoas?open=${contactRecord.id}`;
  }

  if (notification.entity_type && referenceId) {
    switch (notification.entity_type) {
      case "proposal": return `/proposals?open=${referenceId}`;
      case "client": return `/pessoas?open=${referenceId}`;
      case "contact": return `/pessoas?open=${referenceId}`;
      case "contract": return `/client-contracts?open=${referenceId}`;
      case "lead": return `/pessoas?open=${referenceId}`;
      case "quote": return `/quotes?open=${referenceId}`;
      case "email_tracking": return "/proposals";
      default: break;
    }
  }

  if (notification.entity_type) {
    switch (notification.entity_type) {
      case "proposal": return "/proposals";
      case "client": return "/pessoas";
      case "contact": return "/pessoas";
      case "contract": return "/client-contracts";
      case "lead": return "/pessoas";
      case "quote": return "/quotes";
      default: break;
    }
  }

  return null;
};