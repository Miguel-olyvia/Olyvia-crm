import { useState, useEffect, useCallback, useRef, useMemo, Fragment } from "react";
import { useQuery, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { withAuditContext } from "@/utils/auditContext";
import { sanitizeFieldValue } from "@/utils/sanitize";
import {
  resolveLeadDialogFieldDefinitions,
  createSupabaseLeadDialogFieldDefinitionResolverClient,
  type LeadDialogFieldDefinition,
} from "@/lib/leads/fieldDefinitions";
import { humanizeFormFieldKey } from "@/lib/leads/fieldLabels";
import { isBaseFieldCoveredByCampaignFields, stripCampaignCoveredBaseValues } from "@/lib/leads/campaignFieldCoverage";
import { syncEntityPrimaryAddressFromLead } from "@/utils/addressSanitization";
import { extractLeadContactInfo } from "@/utils/leadContactInfo";
import { isLeadCompanyField, isLeadPersonNameField, resolveLeadNames } from "@/lib/leadNameFromFields";
import { EntityKindSelector } from "@/components/shared/EntityKindSelector";
import { planNameSave, runKindStep, type EntityKind } from "@/lib/entityKind";
import { refreshEntityIdentity } from "@/lib/refreshEntityIdentity";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { validateLeadFieldValues } from "@/utils/leadFieldValidation";
import { useNavigate, useSearchParams } from "react-router-dom";
import Layout from "@/components/Layout";
import { useModuleAlerts } from "@/hooks/useModuleAlerts";
import { ModuleAlertsBanner } from "@/components/ModuleAlertsBanner";
import { useTranslation } from "@/hooks/useTranslation";
import { useCompany } from "@/contexts/CompanyContext";
import { NoOrganizationState } from "@/components/NoOrganizationState";
import { supabase } from "@/integrations/supabase/client";
import { searchEntityIds } from "@/lib/clientSearch";
import { splitSearchWords, applySearchTextFilter } from "@/lib/searchTextFilter";
import { INTERNAL_ASSIGNMENT_EXCLUDED_ROLES } from "@/constants/userTypeRoles";
import { useToast } from "@/hooks/use-toast";
import { useSentinelInView } from "@/hooks/useSentinelInView";
import { useDebounce } from "@/hooks/useDebounce";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { 
  Search, Plus, RefreshCw, Eye, Trash2, Pencil, GripVertical,
  Workflow, Phone, ArrowUpDown, ArrowUp, ArrowDown, CalendarIcon, X, MessageCircle,
  LayoutDashboard, List, Filter, BarChart3, User, Building2, Link, Link2, Unlink,
  Clock, Settings2, AlertCircle, BellRing, CheckCircle2, Sparkles, FileText, Mail, MapPin, Hash,
  Target, MoreHorizontal, Star, Copy, ExternalLink, Globe, StickyNote, Heart, Download, Upload, Columns3
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { format, startOfDay, endOfDay, isWithinInterval, formatDistanceToNow, isToday, parseISO } from "date-fns";
import { pt } from "date-fns/locale";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { LeadWorkflowConfig, WorkflowStage } from "@/components/leads/LeadWorkflowConfig";
import { useLeadPipelineRules } from "@/hooks/useLeadPipelineRules";
import {
  isLeadStageTransitionAllowed,
  LEAD_STAGE_TRANSITION_BLOCKED_TITLE,
  leadStageTransitionBlockedMessage,
} from "@/lib/leads/stageTransitionGuard";
import { LeadAISchedulingRulesConfig } from "@/components/leads/LeadAISchedulingRulesConfig";
import { AnewLeadContactDialog } from "@/components/leads/AnewLeadContactDialog";
import { ScheduleLeadVisitDialog } from "@/components/leads/ScheduleLeadVisitDialog";
import { RegisterCallDialog } from "@/components/contacts/RegisterCallDialog";
import { resolveBusinessUserId } from "@/lib/identity/resolveBusinessUserId";
import { LeadsDashboard, LEADS_DASHBOARD_QUERY_KEY_PREFIXES } from "@/components/leads/LeadsDashboard";
import { LeadsKanbanView } from "@/components/leads/LeadsKanbanView";
import { LeadsTableColumns, ColumnConfig, DEFAULT_SYSTEM_COLUMNS } from "@/components/leads/LeadsTableColumns";
import { LeadsAIOrganization } from "@/components/leads/LeadsAIOrganization";
import { LeadsAIConfig } from "@/components/leads/LeadsAIConfig";
import { DynamicFormField } from "@/components/leads/DynamicFormField";
import { LeadsBulkActions } from "@/components/leads/LeadsBulkActions";
import { AnewLeadEditDialog } from "@/components/leads/AnewLeadEditDialog";
import { LeadLostReasonDialog } from "@/components/leads/LeadLostReasonDialog";
import { VisitReassignDialog } from "@/components/leads/VisitReassignDialog";
import { HelpButton } from "@/components/HelpButton";
import { PermissionGate } from "@/components/PermissionGate";
import { Calendar } from "@/components/ui/calendar";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";
import { Checkbox } from "@/components/ui/checkbox";
import { useEntityIdentity, resolveEntityByIdentity, validateEntityCoherence, type EntityIdentity } from "@/hooks/useEntityIdentity";
import { NativeSelect } from "@/components/ui/native-select";
import { usePipelineAutomation } from "@/hooks/usePipelineAutomation";
import { DuplicateEntityDialog } from "@/components/shared/DuplicateEntityDialog";
import { fetchGroupDuplicateMatches, fetchSameOrgMatchFields } from "@/lib/groupDuplicateMatches";
import {
  computeStrictShouldBlock,
  fetchSameOrgFieldsByEntity,
  revalidateStrongDuplicatesBeforeWrite,
} from "@/lib/duplicateBlockingRule";
import { ensureEntityOrgLink, linkEntityToOrg, findEntityMatches } from "@/utils/orgEntity";
import { assertNoSupabaseError } from "@/lib/assertNoSupabaseError";
import { getFriendlyErrorMessage } from "@/utils/friendlyError";
import { setEntityOwner, bulkSetEntityOwner, describeSkipped, notifyOwnerChangeVisits } from "@/lib/leads/entityOwnerSync";
import { PlanLimitWarning } from "@/components/billing/PlanLimitWarning";
import { usePermissionScope } from "@/hooks/usePermissionScope";
import { usePermissions } from "@/hooks/usePermissions";
import { SendEntityEmailDialog } from "@/components/email/SendEntityEmailDialog";
import { WhatsAppSendDialog } from "@/components/whatsapp/WhatsAppSendDialog";
import { LeadTableRow, LeadPipelineEntry } from "@/components/leads/LeadTableRow";
import { type WhatsAppContext } from "@/hooks/useWhatsApp";
import { calculateLeadHealthScore, type LeadHealthScore } from "@/hooks/useLeadHealthScore";
import { LeadDetailHeader } from "@/components/leads/detail/LeadDetailHeader";
import { LeadSummaryBar } from "@/components/leads/detail/LeadSummaryBar";
import { LeadSmartSuggestion } from "@/components/leads/detail/LeadSmartSuggestion";
import { LeadPipelineBar } from "@/components/leads/detail/LeadPipelineBar";
import { LeadInfoTab } from "@/components/leads/detail/LeadInfoTab";
import { CampanhaCartao } from "@/components/leads/CampanhaSinais";
import { useCampanhaSinais } from "@/hooks/useCampanhaSinais";
import { LeadTimelineTab } from "@/components/leads/detail/LeadTimelineTab";
import { LeadJourneyTab } from "@/components/leads/detail/LeadJourneyTab";
import { ClientNotesTab } from "@/components/clients/detail/ClientNotesTab";
import { ClientContractsTab } from "@/components/clients/detail/ClientContractsTab";
import { resolveRootOrgIdLogic } from "@/lib/orgHierarchy";
import { checkNameDuplicatesBeforeInsert } from "@/lib/leadDuplicateCheck";
import { requestControlledExport } from "@/lib/exports/requestControlledExport";
import { getEntityDisplayName } from "@/lib/entityDisplayName";
import { SensitiveExportDialog } from "@/components/exports/SensitiveExportDialog";
import {
  applyLeadVisibilityFilter,
  filterUsersByLeadScope,
  mapWithConcurrency,
  normalizeLeadScope,
  reconcileRefreshedLead,
} from "./anewLeadsHelpers";
import {
  getRejectionStatusNames,
  shouldApplyRejectionUnion,
  sumRejectionStatusCounts,
} from "./leads/rejectionStatuses";


// Lead e FieldDefinition vivem em @/types/leads. Leia o cabecalho desse
// ficheiro antes de lhes tocar: ambos terminam em `[key: string]: any`.
import type { Lead, FieldDefinition } from "@/types/leads";
import { clientTypeForEntity, isOrganizationEntity } from "@/lib/entityType";

interface ContactResultConfig {
  id: string;
  name: string;
  icon: string;
  color: string;
}

// Contact fields available for mapping - labels will be translated via t()
const CONTACT_FIELD_KEYS = [
  { value: "", labelKey: "leads.fields.noMapping" },
  { value: "first_name", labelKey: "leads.fields.firstName" },
  { value: "last_name", labelKey: "leads.fields.lastName" },
  { value: "email", labelKey: "leads.fields.email" },
  { value: "phone", labelKey: "leads.fields.phone" },
  { value: "mobile", labelKey: "leads.fields.mobile" },
  { value: "position", labelKey: "leads.fields.position" },
  { value: "department", labelKey: "leads.fields.department" },
  { value: "address", labelKey: "leads.fields.address" },
  { value: "city", labelKey: "leads.fields.city" },
  { value: "postal_code", labelKey: "leads.fields.postalCode" },
  { value: "country", labelKey: "leads.fields.country" },
  { value: "notes", labelKey: "leads.fields.notes" },
  { value: "website", labelKey: "leads.fields.website" },
  { value: "linkedin", labelKey: "leads.fields.linkedin" },
];

// Client fields available for mapping - labels will be translated via t()
const CLIENT_FIELD_KEYS = [
  { value: "", labelKey: "leads.fields.noMapping" },
  { value: "first_name", labelKey: "leads.fields.firstName" },
  { value: "last_name", labelKey: "leads.fields.lastName" },
  { value: "email", labelKey: "leads.fields.email" },
  { value: "phone", labelKey: "leads.fields.phone" },
  { value: "company_name", labelKey: "leads.fields.companyName" },
  { value: "vat", labelKey: "leads.fields.vat" },
  { value: "position", labelKey: "leads.fields.position" },
  { value: "industry", labelKey: "leads.fields.industry" },
  { value: "website", labelKey: "leads.fields.website" },
  { value: "notes", labelKey: "leads.fields.notes" },
];

const LEAD_CONTACT_DIALOG_STATE_KEY = "olyvia:leads:open-contact-dialog";

interface Campaign {
  id: string;
  name: string;
  form_id?: string | null;
}

// Canonical column list for a leads list/kanban fetch — shared so both call sites
// always request (and therefore can filter/display) the exact same shape.
//
// `search_text` NAO consta aqui de proposito. E uma coluna denormalizada de
// pesquisa (nome + email + telefone concatenados), usada apenas no `.ilike()`
// do lado do servidor — nada no cliente a le. Vinha na resposta e custava,
// medido nesta organizacao, 6081 bytes por pagina de 25 leads, ~24% do peso
// das colunas de texto da pagina. O mesmo raciocinio ja estava escrito em
// refreshSingleLead; faltava aplica-lo a lista.
const LEADS_LIST_COLUMNS = `
  id, entity_id, campaign_id,
  status, workflow_stage_id, assigned_to, created_by,
  organization_id, root_organization_id,
  created_at, updated_at, converted_at,
  converted_to_contact_id, converted_to_client_id, scheduled_visit_id,
  field_values, notes, lost_reason, source, source_id,
  last_contact_at, last_contact_result, contact_attempts,
  last_activity_at,
  callback_scheduled_at, callback_notes,
  tags,
  qualification_type, qualified_at,
  campaigns(id, name)
`;

// Coluna pela qual a lista de Leads ordena. NAO e `created_at`: e a coluna
// GERADA `list_sort_at` (= GREATEST(created_at, last_activity_at), criada em
// supabase/migrations/20261119010000_leads_ordenacao_por_actividade.sql).
// Quem ja era lead e volta a preencher o formulario publico nao gera ficha
// nova -- carimba-se `last_activity_at` na ficha que ja ca estava --, e sem
// esta chave a ficha continuava enterrada na data em que nasceu, que e o
// oposto do que se quer: a lead ocupa a posicao do dia em que a pessoa
// voltou a contactar. Quem nunca voltou ordena exactamente como antes
// (GREATEST com last_activity_at NULL devolve created_at).
//
// DEPENDENCIA DE SCHEMA: sem essa migracao aplicada ao ambiente, o PostgREST
// responde 42703 (`column anew_leads.list_sort_at does not exist`) e a lista
// fica vazia com erro. Codigo e migracao andam juntos.
const LEADS_LIST_SORT_COLUMN = "list_sort_at";

// O mesmo GREATEST, do lado do cliente. A tabela re-ordena em memoria as
// paginas ja carregadas (ver `filteredLeads`), por isso a ordenacao por
// defeito do cliente tem de usar a MESMA chave que o servidor -- caso
// contrario a ordem que o servidor entregou era desfeita aqui e a lead que
// voltou a contactar caia outra vez para a data em que nasceu.
// `list_sort_at` nao vem no SELECT (nada mais no ecra a le); calcula-se a
// partir das duas colunas que vem.
function leadListSortValue(
  lead: { created_at?: string | null; last_activity_at?: string | null },
): number {
  const toMs = (value?: string | null) => {
    if (!value) return 0;
    const ms = new Date(value).getTime();
    return Number.isNaN(ms) ? 0 : ms;
  };
  return Math.max(toMs(lead.created_at), toMs(lead.last_activity_at));
}

/** As duas datas de uma lead sobre as quais faz sentido filtrar. */
export type LeadsDateField = "created_at" | "last_contact_at" | "ambos";

interface LeadsQueryFilters {
  statusFilter: string;
  campaignFilter: string;
  assignedToFilter: string;
  contactResultFilter: string;
  dateFrom?: Date;
  dateTo?: Date;
  /**
   * SOBRE QUE DATA as datas acima filtram. Uma lead tem varias datas que
   * interessam (criacao, ultimo contacto), e o filtro estava preso a de criacao
   * -- por isso era impossivel pedir "o que foi contactado neste periodo": uma
   * lead criada em Agosto e contactada em Setembro nunca aparecia.
   * Por omissao mantem-se a criacao, para nao mudar o que ja existia.
   */
  dateField?: LeadsDateField;
  effectiveSearch: string;
  sourceFilter: string;
  // Orthogonal to statusFilter: qualification_type is sticky and survives
  // status changes, so it's filtered independently (AND'ed with the other
  // clauses) rather than folded into the status filter above.
  qualificationFilter?: string;
  /**
   * Nomes de status que contam como rejeicao nesta organizacao. Sem isto o
   * filtro so conseguia unir `lost`+`rejected` quando o filtro activo era
   * literalmente a string "lost" -- numa organizacao cuja etapa se chama
   * `rejected` a uniao nunca acontecia e o cartao contava mais leads do que a
   * lista mostrava. Ver ./leads/rejectionStatuses.
   */
  rejectionStatusNames?: readonly string[];
}

// Single source of truth for the filter clauses applied to anew_leads —
// used by the list query, the kanban query, and nothing else builds its own
// version of these .eq/.in/.ilike clauses. Keeps list and kanban guaranteed
// in sync: a new filter added here applies to both automatically.
function applyLeadsServerFilters(q: any, filters: LeadsQueryFilters) {
  const {
    statusFilter, campaignFilter, assignedToFilter, contactResultFilter,
    dateFrom, dateTo, dateField, effectiveSearch, sourceFilter, qualificationFilter,
    rejectionStatusNames,
  } = filters;
  const dateColumn: "created_at" | "last_contact_at" = dateField === "last_contact_at" ? "last_contact_at" : "created_at";
  const rejectionNames = rejectionStatusNames ?? ["lost", "rejected", "Rejected"];

  if (statusFilter !== "all") {
    // Qualquer estado de rejeicao (o `lost` por omissao, o `rejected` de quem
    // chamou assim a etapa, ou um nome proprio marcado is_rejection) une-os
    // todos. Antes isto estava preso a string "lost" e a uniao nunca acontecia
    // nas organizacoes que chamam `rejected` a etapa.
    //
    // Sem `.is("scheduled_visit_id", null)`, ao contrario do ramo generico: uma
    // lead que foi visitada e DEPOIS se perdeu continua perdida -- a visita e
    // historia, nao a posicao dela. Era assim que a Ma Cristina Mendes sumia do
    // cartao. O ramo `lost` original tambem nao excluia, por isso isto nao muda
    // o comportamento que ja existia, so o estende aos outros nomes.
    if (shouldApplyRejectionUnion(statusFilter, rejectionNames)) {
      q = q.in("status", rejectionNames);
    } else if (statusFilter === "visit_scheduled") {
      q = q.or("status.eq.visit_scheduled,scheduled_visit_id.not.is.null");
    } else if (statusFilter === "new") {
      q = q.eq("status", "new").is("scheduled_visit_id", null);
    } else if (statusFilter === "qualified" || statusFilter === "negotiation") {
      // Decisivos no CASE de effective_status (get_scoped_leads_base) —
      // avaliados antes de qualquer verificação de scheduled_visit_id, logo
      // uma lead com este status literal nunca é promovida a visit_scheduled.
      q = q.eq("status", statusFilter);
    } else {
      // Qualquer outro status literal (incluindo etapas customizadas da
      // organização) não é decisivo na prioridade de effective_status —
      // get_scoped_leads_base promove estas leads para 'visit_scheduled'
      // sempre que scheduled_visit_id está preenchido (mesma regra já
      // aplicada acima para 'new'). Sem esta exclusão, o pill deste status
      // sub-conta e a mesma lead aparece também em "Visita Agendada".
      q = q.eq("status", statusFilter).is("scheduled_visit_id", null);
    }
  }
  if (campaignFilter !== "all") q = q.eq("campaign_id", campaignFilter);
  if (assignedToFilter !== "all") {
    if (assignedToFilter === "unassigned") {
      q = q.is("assigned_to", null);
    } else {
      q = q.eq("assigned_to", assignedToFilter);
    }
  }
  if (contactResultFilter !== "all") {
    if (contactResultFilter === "none") {
      q = q.is("last_contact_result", null);
    } else {
      q = q.eq("last_contact_result", contactResultFilter);
    }
  }
  // A coluna e escolhida por quem filtra (criacao ou ultimo contacto). Quem
  // nunca foi contactado tem last_contact_at nulo e fica de fora ao filtrar por
  // contacto, que e o esperado.
  if (dateField === "ambos") {
    // Interseccao: a lead tem de ter entrado E sido contactada dentro do
    // intervalo. Sao dois intervalos completos, somados com AND.
    if (dateFrom) {
      const de = startOfDay(dateFrom).toISOString();
      q = q.gte("created_at", de).gte("last_contact_at", de);
    }
    if (dateTo) {
      const ate = endOfDay(dateTo).toISOString();
      q = q.lte("created_at", ate).lte("last_contact_at", ate);
    }
  } else {
    if (dateFrom) q = q.gte(dateColumn, startOfDay(dateFrom).toISOString());
    if (dateTo) q = q.lte(dateColumn, endOfDay(dateTo).toISOString());
  }
  // Palavra a palavra, nao a frase seguida: um `.ilike("search_text", "%joao silva%")`
  // exigia que as palavras fossem contiguas, por isso "joao silva" nunca
  // encontrava "Joao Pedro Silva". `applySearchTextFilter` encadeia um
  // `.ilike()` por palavra (o PostgREST junta-os com AND na mesma coluna), e
  // cada um continua a usar o indice GIN trgm de `search_text`. Vive aqui,
  // dentro das clausulas partilhadas, para que lista e kanban recebam
  // exactamente o mesmo filtro. A regra e byte a byte a mesma que
  // get_scoped_leads_base aplica no SQL, para os contadores de estado nao
  // divergirem da lista.
  if (effectiveSearch) q = applySearchTextFilter(q, splitSearchWords(effectiveSearch));
  if (sourceFilter === "none") {
    q = q.is("source", null);
  } else if (sourceFilter !== "all") {
    q = q.eq("source", sourceFilter);
  }
  if (qualificationFilter && qualificationFilter !== "all") {
    if (qualificationFilter === "unclassified") {
      q = q.is("qualification_type", null);
    } else {
      q = q.eq("qualification_type", qualificationFilter);
    }
  }
  return q;
}

// Base anew_leads query (visibility scope + filters), shared by list + kanban.
// Callers add their own .order()/.range()/.limit() on top.
function buildLeadsBaseQuery(params: {
  organizationId: string;
  requestedScope: string;
  scopeAnewUserId?: string | null;
  scopeAuthUserId?: string | null;
  teamMemberIds?: string[];
  filters: LeadsQueryFilters;
  columns?: string;
}) {
  let query = supabase
    .from("anew_leads")
    .select(params.columns ?? LEADS_LIST_COLUMNS)
    .is("deleted_at", null)
    .neq("status", "converted")
    .is("converted_to_contact_id", null)
    .is("converted_at", null);

  query = query.eq("organization_id", params.organizationId);

  query = applyLeadVisibilityFilter(
    query,
    params.requestedScope as "ORG" | "TEAM" | "OWNED",
    params.scopeAnewUserId,
    params.scopeAuthUserId,
    params.teamMemberIds,
  );

  return applyLeadsServerFilters(query, params.filters);
}

// Shared resolver client for lead field definitions (used by the "Formulários"
// tab of the lead detail dialog to resolve field_key -> field_label per
// submission's campaign), following the same module-level pattern used in
// AnewLeadContactDialog.tsx.
const leadFormsFieldDefinitionResolverClient = createSupabaseLeadDialogFieldDefinitionResolverClient(supabase);

// Fallback labels for the "Formulários" tab when an org has no explicit
// lead_field_definitions row for a key (e.g. manual-source leads with no
// campaign) - mirrors LeadTimelineTab.tsx's FIELD_LABELS convention. Beyond
// this small common set, an unresolved key is humanized (snake_case -> Title
// Case) rather than ever shown raw. Extracted to src/lib/leads/fieldLabels.ts
// so other surfaces (pending form_submissions review page) share it.

// --- "Formulários" tab: um cartão por submissão, vindo de DUAS fontes ---
// Desde a deteccao de duplicados, quem já existe na organização deixa de gerar
// lead nova: a submissão acumula em public.form_submissions. Ler só anew_leads
// faria essas submissões DESAPARECER deste separador. Os dois tipos de cartão
// partilham os campos submetidos e distinguem-se pelo estado que mostram: uma
// lead tem fase do funil, uma submissão tem estado de revisão.
type LeadFormCardKind = "lead" | "submission";
/** Estado de revisão de uma linha de form_submissions (ver PendingFormSubmissions.tsx). */
type LeadFormReviewState = "pending" | "merged" | "new_lead" | "resolved";
interface LeadFormConflictEntity {
  id: string;
  name: string;
}
interface LeadFormCard {
  /** Único entre as duas fontes: os ids vivem em tabelas diferentes. */
  key: string;
  kind: LeadFormCardKind;
  id: string;
  createdAt: string | null;
  campaignName: string | null;
  source: string | null;
  fieldValues: Record<string, unknown>;
  fieldLabels: Record<string, string>;
  districtFieldKeys: Set<string>;
  districtNameById: Record<string, string>;
  /** Só nas leads: fase do funil. */
  stageLabel: string | null;
  /** Só nas submissões. */
  reviewState: LeadFormReviewState | null;
  /** CONFLITO (06): as duas entidades candidatas, com nome. */
  conflictEntities: readonly LeadFormConflictEntity[] | null;
  /** Dado novo que NUNCA foi gravado na ficha da pessoa. */
  unsavedEmail: string | null;
  unsavedPhone: string | null;
  /**
   * Porque e que esta submissao nao criou lead: o que coincidiu e com que
   * registo. Sem isto o cartao mostra o que a pessoa preencheu e deixa quem
   * la chega sem perceber porque e que nao ha lead nova.
   */
  matchReason: string | null;
}

/**
 * Frase que diz porque e que uma submissao nao virou lead nova.
 *
 * Le o que a deteccao de duplicados deixou em `field_values._meta.dedup`:
 * `por` diz o que coincidiu (email, telefone, ou os dois) e `registo` diz com
 * que tipo de ficha coincidiu. Devolve null quando nao ha nada guardado --
 * submissoes anteriores a isto, que ficam sem explicacao em vez de inventarem
 * uma.
 */
function describeFormSubmissionMatch(dedupMeta: any): string | null {
  const por = dedupMeta?.por;
  if (!por) return null;

  const registo = dedupMeta?.registo === "client" ? "um cliente" : "uma lead";

  if (por === "conflito") {
    return "Não entrou como lead nova: o email e o telefone apontam para pessoas diferentes.";
  }

  // Dizer "o email e igual" sem dizer QUAL obriga quem le a ir procurar.
  const email = dedupMeta?.email_igual ? ` (${dedupMeta.email_igual})` : "";
  const telefone = dedupMeta?.telefone_igual ? ` (${dedupMeta.telefone_igual})` : "";

  const coincidencia = por === "ambos"
    ? `o email${email} e o telefone${telefone} são os mesmos`
    : por === "email"
      ? `o email${email} é o mesmo`
      : `o telefone${telefone} é o mesmo`;

  return `Não entrou como lead nova: já existe ${registo} em que ${coincidencia}.`;
}

// Fase do funil por status da lead. Ao nivel do modulo porque a query do
// separador "Formularios" (acima do corpo do componente) tambem a usa.
const statusToStageMap: Record<string, string> = {
  new: "novo",
  contacted: "contactado",
  qualified: "qualificado",
  proposal_sent: "proposta",
  converted: "ganho",
  won: "ganho",
  lost: "perdido",
  rejected: "perdido",
  callback_scheduled: "contactado",
  visit_scheduled: "contactado",
  negotiation: "proposta",
  no_answer: "contactado",
  incomplete: "novo",
};

const LEAD_FORM_SUBMISSION_COLUMNS =
  "id, campaign_id, field_values, status, resolution, resolved_at, created_at, entity_id, campaigns(id, name)";

/**
 * Submissões de formulário da entidade. `conflicting_entity_id` só existe a
 * partir da migration 20261116050000; enquanto ela não estiver aplicada o
 * PostgREST recusa a coluna, e o separador tem de continuar a funcionar sem a
 * marca de conflito em vez de ficar vazio.
 */
async function fetchEntityFormSubmissions(entityId: string, organizationId: string | null): Promise<any[]> {
  // Sem organização não há como isolar o inquilino: devolve-se vazio em vez de
  // arriscar mostrar a submissão de outra organização.
  if (!organizationId) return [];

  // Cast deliberado: `conflicting_entity_id` ainda nao existe nos tipos
  // gerados (a migration esta por aplicar), e a query tem de compilar na mesma.
  const withConflict = await (supabase as any)
    .from("form_submissions")
    .select(`${LEAD_FORM_SUBMISSION_COLUMNS}, conflicting_entity_id`)
    .eq("entity_id", entityId)
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(20);

  if (!withConflict.error) return withConflict.data || [];

  const missingColumn =
    withConflict.error.code === "42703" ||
    withConflict.error.code === "PGRST204" ||
    /conflicting_entity_id/.test(withConflict.error.message || "");
  if (!missingColumn) throw withConflict.error;

  const { data, error } = await supabase
    .from("form_submissions")
    .select(LEAD_FORM_SUBMISSION_COLUMNS)
    .eq("entity_id", entityId)
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  return data || [];
}

function resolveLeadFormReviewState(row: { resolution?: string | null; resolved_at?: string | null }): LeadFormReviewState {
  if (!row.resolved_at) return "pending";
  if (row.resolution === "merged" || row.resolution === "new_lead") return row.resolution;
  return "resolved";
}

const LEAD_FORM_REVIEW_LABELS: Record<LeadFormReviewState, string> = {
  pending: "Por rever",
  merged: "Associada ao registo",
  new_lead: "Virou lead nova",
  resolved: "Revista",
};

export default function AnewLeads() {
  const { t } = useTranslation();
  const { activeCompany, isLoading: companyLoading } = useCompany();
  const navigate = useNavigate();
  // `identityMap` entra aqui de proposito: `getIdentity` e estavel (le de uma ref
  // e nao tem dependencias), por isso um useMemo que so dependa dele NAO volta a
  // correr quando as fichas das pessoas chegam. A ordenacao por Nome precisa de
  // reagir a essa chegada, e o mapa e o unico valor que muda nesse momento.
  const { identityMap, resolveEntities, getIdentity, invalidateEntities } = useEntityIdentity();
  const queryClient = useQueryClient();
  
  // Create translated field arrays (memoized to prevent re-creation every render)
  const CONTACT_FIELDS = useMemo(() => CONTACT_FIELD_KEYS.map(f => ({ value: f.value, label: t(f.labelKey) })), [t]);
  const CLIENT_FIELDS = useMemo(() => CLIENT_FIELD_KEYS.map(f => ({ value: f.value, label: t(f.labelKey) })), [t]);
  const activeCompanyId = activeCompany?.id;
  const { alerts: leadAlerts, dismissAlert: dismissLeadAlert } = useModuleAlerts('lead', activeCompanyId);
  const { toast } = useToast();
  const { createDealFromLead } = usePipelineAutomation();
  const {
    getPermissionScope,
    anewUserId: scopeAnewUserId,
    authUserId: scopeAuthUserId,
    teamMemberIds,
    loading: scopeLoading,
  } = usePermissionScope();
  const { hasPermission, loading: permissionsLoading } = usePermissions();
  

  const [kanbanLeads, setKanbanLeads] = useState<Lead[]>([]);
  const [kanbanLoading, setKanbanLoading] = useState(false);
  const [kanbanTruncated, setKanbanTruncated] = useState(false);
  const [fieldDefs, setFieldDefs] = useState<FieldDefinition[]>([]);
  const [contactResults, setContactResults] = useState<ContactResultConfig[]>([]);
  const [referenceData, setReferenceData] = useState<Record<string, Record<string, string>>>({});

  
  // Infinite scroll / pagination state
  const PAGE_SIZE = 25;
  /** Chave da cache da lista de leads. Ver `leadsQuery`. */
  const LEADS_LIST_QUERY_KEY = "anew-leads-list";
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});

  const descendantCacheRef = useRef<{ key: string; ids: string[]; hierarchy: any[] } | null>(null);
  const leadsTableScrollRef = useRef<HTMLDivElement | null>(null);
  const leadsTableScrollbarRef = useRef<HTMLDivElement | null>(null);
  const [leadsTableScrollWidth, setLeadsTableScrollWidth] = useState(0);
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebounce(searchTerm, 400);
  const effectiveSearch = useMemo(() => {
    const trimmed = debouncedSearch.trim();
    return trimmed.length >= 3 ? trimmed : "";
  }, [debouncedSearch]);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [campaignFilter, setCampaignFilter] = useState<string>("all");
  const [contactResultFilter, setContactResultFilter] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  // Orthogonal to statusFilter: qualification_type (SQL/MQL) is sticky and
  // survives status changes, so it's a separate, AND'ed filter dimension.
  const [qualificationFilter, setQualificationFilter] = useState<string>("all");
  const [onlyMine, setOnlyMine] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();

  // Read ?filter= param from notification links
  useEffect(() => {
    const filterParam = searchParams.get("filter");
    if (filterParam) {
      const filterMap: Record<string, string> = {
        no_contact: "no_contact",
        no_contact_urgent: "no_contact_urgent",
      };
      const mappedFilter = filterMap[filterParam] || "all";
      setStatusFilter(mappedFilter);
      const newParams = new URLSearchParams(searchParams);
      newParams.delete("filter");
      newParams.delete("_t");
      setSearchParams(newParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Deep-link: ?open=<leadId> opens the details dialog (Olyvia chat links).
  // ?open_lead=<uuid> is the equivalent used by notification alert links and
  // requires a valid UUID before it is honoured.

  // Derive totals from statusCounts (single source of truth from RPC)
  const globalTotal = useMemo(() => 
    Object.entries(statusCounts).filter(([key]) => key !== 'converted').reduce((a, [, b]) => a + b, 0), 
    [statusCounts]
  );
  // `paginationTotal` vive mais abaixo, logo a seguir a `workflowStages`:
  // depende de `rejectionStatusNames`, que se deriva das etapas, e estas so
  // sao declaradas por volta da linha 1820. Le-lo aqui dava ReferenceError
  // (TDZ) e partia a pagina inteira -- a mesma armadilha que ja obrigou a
  // mover `assignableCompanyUsers` (ver nota mais abaixo).
  const [assignedToFilter, setAssignedToFilter] = useState<string>("all");
  const [assignOrgFilter, setAssignOrgFilter] = useState<string>("all");
  // SECURITY: assignment/filter pickers must respect the viewer's own leads.view scope.
  // ORG sees the full roster; TEAM sees only their own teammates; OWNED/NONE see only themselves.
  // teamMemberIds is session-global and must never be used outside the TEAM branch.
  // NOTE: assignableCompanyUsers/assignableComercialUsers are declared further below
  // (after companyUsers/comercialUsers are defined via useQuery) to avoid a
  // temporal-dead-zone ReferenceError — see their definitions near comercialUsers/assignOrgTree.
  const [dateFrom, setDateFrom] = useState<Date | undefined>(undefined);
  const [dateTo, setDateTo] = useState<Date | undefined>(undefined);
  // Sobre que data o intervalo acima filtra. Comeca na criacao, que era o
  // comportamento unico ate aqui.
  const [dateField, setDateField] = useState<LeadsDateField>("created_at");
  // Por defeito, a mesma chave que o servidor usa (ver LEADS_LIST_SORT_COLUMN).
  // Se ficasse em "created_at", `filteredLeads` re-ordenava as paginas ja
  // carregadas por data de criacao e anulava a ordenacao do servidor. A coluna
  // "Criado" continua a existir e a ordenar por `created_at` exacto quando se
  // clica nela.
  const [sortColumn, setSortColumn] = useState<string>(LEADS_LIST_SORT_COLUMN);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [showContactDialog, setShowContactDialog] = useState(false);
  const [showFieldsConfig, setShowFieldsConfig] = useState(false);
  const [showWorkflowConfig, setShowWorkflowConfig] = useState(false);
  const [configCampaignId, setConfigCampaignId] = useState<string>("");
  const [showCreateLead, setShowCreateLead] = useState(false);
  const [createLeadCampaignId, setCreateLeadCampaignId] = useState<string>("");
  const [createLeadFormId, setCreateLeadFormId] = useState<string>("");
  const [createLeadFieldDefs, setCreateLeadFieldDefs] = useState<FieldDefinition[]>([]);
  const [extraCampaignFieldDefs, setExtraCampaignFieldDefs] = useState<FieldDefinition[]>([]);
  const [newLeadValues, setNewLeadValues] = useState<Record<string, any>>({});
  // Pessoa | Empresa ao criar a lead: Empresa = um so campo «Nome da empresa», que e o nome da ficha.
  const [createKind, setCreateKind] = useState<EntityKind>("person");
  useEffect(() => { if (!showCreateLead) setCreateKind("person"); }, [showCreateLead]);
  const [creatingLead, setCreatingLead] = useState(false);
  const [createLeadSourceId, setCreateLeadSourceId] = useState<string>("");

  // Duplicate detection state
  const [duplicateDialogOpen, setDuplicateDialogOpen] = useState(false);
  const [duplicateMatches, setDuplicateMatches] = useState<import("@/components/shared/DuplicateEntityDialog").DuplicateMatch[]>([]);
  const [pendingLeadData, setPendingLeadData] = useState<{ entityId: string; fieldValues: Record<string, any>; assignedTo: string | null; resolvedRootOrgId: string | null; createdBy: string; displayName: string; emailValue: string; phoneValue: string; allFieldDefs: any[]; kind?: EntityKind } | null>(null);
  const [activeTab, setActiveTab] = useState<"dashboard" | "list">("list");
  // Kanban is now a view toggle inside the "list" tab's toolbar, not its own
  // top-level tab — see the segmented Lista/Kanban toggle above the leads table.
  const [leadsSubView, setLeadsSubView] = useState<"list" | "kanban">("list");
  const [detailTab, setDetailTab] = useState("info");
  const [showFilters, setShowFilters] = useState(true);
  
  // New field form state
  const [newField, setNewField] = useState({
    field_key: "",
    field_label: "",
    field_type: "text",
    is_required: false,
    is_unique: false,
    contact_field_mapping: "",
    client_field_mapping: ""
  });
  const [editingField, setEditingField] = useState<FieldDefinition | null>(null);
  
  // Contact/Client association state
  
  // Column customization state — initialized from the default set (rather
  // than []) so the table doesn't render with only the fixed checkbox/Ações
  // columns for the brief moment before LeadsTableColumns' mount effect
  // calls onColumnsChange with the persisted (or default) configuration.
  const [visibleColumns, setVisibleColumns] = useState<ColumnConfig[]>(
    DEFAULT_SYSTEM_COLUMNS.filter(c => c.visible)
  );
  // Pipeline (Deals/Propostas/Orçamentos) aggregate per lead entity_id,
  // mirroring the Pipeline column already shown in the retired Contactos
  // listing. Sourced from get_lead_page_pipeline() — see
  // 20261110430000_lead_page_pipeline_rpc.sql.
  const [leadPipelineData, setLeadPipelineData] = useState<Record<string, LeadPipelineEntry>>({});
  // Memoized so LeadsTableColumns' `[campaignId, fieldDefinitions]` mount
  // effect doesn't re-fire (and silently reset any unsaved toggle/reorder in
  // its dialog) on every AnewLeads re-render — an inline .map() below would
  // produce a brand-new array reference every render, confirmed live to
  // make the "Personalizar Colunas" checkboxes visually toggle for an
  // instant and then snap back, since the effect immediately reloaded the
  // persisted config over the in-progress edit.
  const columnFieldDefinitions = useMemo(
    () => fieldDefs.map(f => ({ field_key: f.field_key, field_label: f.field_label })),
    [fieldDefs]
  );

  // Callbacks state
  const [callbacksChecked, setCallbacksChecked] = useState(false);
  const [showCallbackAlert, setShowCallbackAlert] = useState(true);
  const [showAISchedulingConfig, setShowAISchedulingConfig] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [sensitiveExportOpen, setSensitiveExportOpen] = useState(false);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [showAIConfig, setShowAIConfig] = useState(false);
  const [leadInteractionCounts, setLeadInteractionCounts] = useState<Record<string, number>>({});
  const [leadDealEntityIds, setLeadDealEntityIds] = useState<Set<string>>(new Set());
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isBulkUpdating, setIsBulkUpdating] = useState(false);

  // Conversion dialog state
  const [showConversionDialog, setShowConversionDialog] = useState(false);
  const [conversionLead, setConversionLead] = useState<Lead | null>(null);
  const [conversionType, setConversionType] = useState<'client'>('client');
  const [conversionCampaignId, setConversionCampaignId] = useState<string>("");
  // A ficha da pessoa que o dialogo de conversao mostra. Guardada em estado
  // proprio -- e nao lida do formulario -- porque e a ficha que sobrevive a
  // conversao: a rpc_convert_lead_to_client nao escreve nome, email nem
  // telefone em lado nenhum.
  const [conversionIdentity, setConversionIdentity] = useState<EntityIdentity | null>(null);
  const [conversionIdentityLoading, setConversionIdentityLoading] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const conversionLockRef = useRef(false);

  // Edit dialog state
  const [showEditDialog, setShowEditDialog] = useState(false);

  // "Perdida" (is_rejection) reason dialog — shared by the Kanban
  // drag-and-drop and the bulk status-change flows. Only one of the two
  // pending states is ever set at a time.
  const [pendingLostDrop, setPendingLostDrop] = useState<{ leadId: string; newStage: WorkflowStage; leadTitle?: string } | null>(null);
  // `leadIds` guarda o subconjunto já filtrado pela restrição de transições —
  // sem isto, confirmar o motivo de perda voltaria a aplicar a tudo o que está
  // selecionado, incluindo as leads que a validação excluiu.
  const [pendingLostBulk, setPendingLostBulk] = useState<{ newStatus: string; matchingStage: WorkflowStage; leadIds: string[] } | null>(null);

  // Visit reassign dialog state
  const [showVisitReassignDialog, setShowVisitReassignDialog] = useState(false);
  const [showEmailDialog, setShowEmailDialog] = useState(false);
  const [emailTarget, setEmailTarget] = useState<{ id: string; name: string; email: string; leadId?: string; entityId?: string }>({ id: "", name: "", email: "" });
  const [showWhatsAppDialog, setShowWhatsAppDialog] = useState(false);
  const [whatsAppContext, setWhatsAppContext] = useState<WhatsAppContext | null>(null);

  // Compact "Registar atividade" dialog opened from the Timeline tab. Kept
  // separate from showContactDialog/AnewLeadContactDialog: it must open ON
  // TOP of the lead detail dialog (not replace it) and stays a lightweight
  // activity log rather than the full contact/workflow flow.
  const [showRegisterActivityDialog, setShowRegisterActivityDialog] = useState(false);

  // Dedicated lightweight "Agendar Visita" dialog (ScheduleLeadVisitDialog) —
  // kept separate from AnewLeadContactDialog, which is the full contact/
  // workflow-logging flow and shouldn't open just to book a visit.
  const [showScheduleVisitDialog, setShowScheduleVisitDialog] = useState(false);

  const openContactDialogForLead = useCallback((lead: Lead) => {
    setSelectedLead(lead);
    setShowContactDialog(true);
    try {
      localStorage.setItem(LEAD_CONTACT_DIALOG_STATE_KEY, JSON.stringify({
        leadId: lead.id,
        companyId: activeCompanyId || null,
        openedAt: new Date().toISOString(),
      }));
    } catch {
      // Ignore storage failures; the dialog still opens normally.
    }
  }, [activeCompanyId]);

  const handleContactDialogOpenChange = useCallback((nextOpen: boolean) => {
    setShowContactDialog(nextOpen);
    if (!nextOpen) {
      try {
        localStorage.removeItem(LEAD_CONTACT_DIALOG_STATE_KEY);
      } catch {
        // Ignore storage failures.
      }
    }
  }, []);


  // Cleanup effect to reset any lingering pointer-events blocks from Radix components on unmount
  useEffect(() => {
    return () => {
      document.body.style.pointerEvents = '';
    };
  }, []);

  // Deals / proposals / quotes for the lead detail drawer (Negócios, Propostas,
  // Orçamentos tabs) — scoped by entity_id, following the same
  // deal-first-then-merge-direct pattern used for clients in
  // ClientDetailsDialog.loadClientDetails.
  const leadDetailEntityId = selectedLead?.entity_id || null;
  const leadDetailOrganizationId = selectedLead?.organization_id || null;
  const { data: leadDetailFinanceData, isLoading: leadDetailFinanceLoading } = useQuery({
    queryKey: ["lead-detail-deals-proposals-quotes", leadDetailEntityId, leadDetailOrganizationId],
    queryFn: async () => {
      const entityId = leadDetailEntityId as string;
      const organizationId = leadDetailOrganizationId as string;

      const { data: dealsData } = await supabase
        .from("deals")
        .select("id, title, value, stage_id, probability, created_at, assigned_to, stages:deal_stages(name, color)")
        .eq("entity_id", entityId)
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false });
      const deals = dealsData || [];
      const dealIds = deals.map((d) => d.id);

      const dedupeByIdSortedByDate = (a: any[], b: any[]) =>
        Array.from(new Map([...(a || []), ...(b || [])].map((row: any) => [row.id, row])).values())
          .sort((x: any, y: any) => new Date(y.created_at || 0).getTime() - new Date(x.created_at || 0).getTime());

      const [dealProposalsRes, directProposalsRes, dealQuotesRes, directQuotesRes] = await Promise.all([
        dealIds.length > 0
          ? supabase
              .from("proposals")
              .select("id, title, value, status, valid_until, created_at, deal_id")
              .in("deal_id", dealIds)
              .eq("organization_id", organizationId)
          : Promise.resolve({ data: [] as any[] }),
        supabase
          .from("proposals")
          .select("id, title, value, status, valid_until, created_at, deal_id")
          .eq("entity_id", entityId)
          .eq("organization_id", organizationId),
        dealIds.length > 0
          ? supabase
              .from("quotes")
              .select("id, title, quote_number, total, estado, created_at, deal_id")
              .in("deal_id", dealIds)
              .eq("organization_id", organizationId)
          : Promise.resolve({ data: [] as any[] }),
        supabase
          .from("quotes")
          .select("id, title, quote_number, total, estado, created_at, deal_id")
          .eq("entity_id", entityId)
          .eq("organization_id", organizationId),
      ]);

      return {
        deals,
        proposals: dedupeByIdSortedByDate(dealProposalsRes.data || [], directProposalsRes.data || []),
        quotes: dedupeByIdSortedByDate(dealQuotesRes.data || [], directQuotesRes.data || []),
      };
    },
    enabled: showDetails && !!leadDetailEntityId && !!leadDetailOrganizationId,
  });
  const leadDetailDeals = leadDetailFinanceData?.deals || [];
  const leadDetailProposals = leadDetailFinanceData?.proposals || [];
  const leadDetailQuotes = leadDetailFinanceData?.quotes || [];

  // "Formulários" tab — um cartão por submissão, lido de DUAS fontes:
  //  1. anew_leads da entidade que carregam field_values submetidos (como antes);
  //  2. form_submissions da entidade — onde passam a acumular as submissões de
  //     quem já existia na organização e por isso NÃO gerou lead nova.
  // Sem a segunda fonte, essas submissões desapareciam deste ecrã.
  // Read-only, scoped by entity_id + RLS, same convention as the
  // deals/proposals/quotes query above.
  const { data: leadDetailFormSubmissions = [], isLoading: leadDetailFormsLoading } = useQuery<LeadFormCard[]>({
    queryKey: ["lead-detail-form-submissions", leadDetailEntityId, leadDetailOrganizationId],
    queryFn: async () => {
      const entityId = leadDetailEntityId as string;

      const [leadsRes, submissionRows] = await Promise.all([
        supabase
          .from("anew_leads")
          .select("id, campaign_id, field_values, source, status, created_at, campaigns(id, name)")
          .eq("entity_id", entityId)
          .is("deleted_at", null)
          .not("field_values", "is", null)
          .order("created_at", { ascending: false })
          .limit(20),
        fetchEntityFormSubmissions(entityId, leadDetailOrganizationId),
      ]);

      const hasSubmittedValues = (row: any) =>
        Object.keys(row.field_values || {}).filter((key) => key !== "_meta").length > 0;
      const leadRows = (leadsRes.data || []).filter(hasSubmittedValues);
      const submissions = (submissionRows || []).filter(hasSubmittedValues);
      const allRows = [...leadRows, ...submissions];

      const campaignIds = Array.from(
        new Set(allRows.map((row: any) => row.campaign_id).filter(Boolean)),
      ) as string[];
      // Manual-source submissions carry no campaign_id - resolve those against
      // the org's own field definitions instead of leaving them unlabeled.
      const hasNoCampaignSubmission = allRows.some((row: any) => !row.campaign_id);

      const definitionsByCampaign: Record<string, LeadDialogFieldDefinition[]> = {};
      await Promise.all([
        ...campaignIds.map(async (campaignId) => {
          definitionsByCampaign[campaignId] = await resolveLeadDialogFieldDefinitions(
            { campaignId, organizationId: leadDetailOrganizationId },
            leadFormsFieldDefinitionResolverClient,
          );
        }),
        hasNoCampaignSubmission
          ? (async () => {
              definitionsByCampaign["__org__"] = await resolveLeadDialogFieldDefinitions(
                { organizationId: leadDetailOrganizationId },
                leadFormsFieldDefinitionResolverClient,
              );
            })()
          : Promise.resolve(),
      ]);

      // ref_district fields store a district UUID - resolve those to real
      // names once, same lookup AnewLeadContactDialog.tsx already uses.
      const allDefinitions = Object.values(definitionsByCampaign).flat();
      const districtFieldKeys = new Set(
        allDefinitions.filter((d) => d.field_type === "ref_district").map((d) => d.field_key),
      );
      let districtNameById: Record<string, string> = {};
      if (districtFieldKeys.size > 0) {
        const { data: districts } = await supabase
          .from("administrative_divisions")
          .select("id, name")
          .eq("admin_level", 1);
        districtNameById = Object.fromEntries((districts || []).map((d: any) => [d.id, d.name]));
      }

      // CONFLITO (06): mostram-se AS DUAS entidades candidatas, com nome, para
      // quem lê perceber a dúvida. Uma delas é a própria entidade da submissão.
      const conflictEntityIds = Array.from(
        new Set(
          submissions
            .flatMap((row: any) => [row.conflicting_entity_id, row.conflicting_entity_id ? row.entity_id : null])
            .filter(Boolean),
        ),
      ) as string[];
      let entityNameById: Record<string, string> = {};
      if (conflictEntityIds.length > 0) {
        const { data: entities } = await supabase
          .from("anew_entities")
          .select("id, display_name")
          .in("id", conflictEntityIds);
        entityNameById = Object.fromEntries(
          (entities || []).map((e: any) => [e.id, e.display_name || "Sem nome"]),
        );
      }

      const labelsFor = (campaignId: string | null): Record<string, string> => {
        const definitions = campaignId
          ? definitionsByCampaign[campaignId] || []
          : definitionsByCampaign["__org__"] || [];
        return Object.fromEntries(definitions.map((d) => [d.field_key, d.field_label]));
      };

      const leadCards: LeadFormCard[] = leadRows.map((row: any) => ({
        key: `lead:${row.id}`,
        kind: "lead",
        id: row.id,
        createdAt: row.created_at ?? null,
        campaignName: row.campaigns?.name ?? null,
        source: row.source ?? null,
        fieldValues: row.field_values || {},
        fieldLabels: labelsFor(row.campaign_id),
        districtFieldKeys,
        districtNameById,
        stageLabel: statusToStageMap[row.status] || row.status || null,
        reviewState: null,
        conflictEntities: null,
        unsavedEmail: null,
        unsavedPhone: null,
        matchReason: null,
      }));

      const submissionCards: LeadFormCard[] = submissions.map((row: any) => {
        // Dado novo assinalado pela detecção de duplicados. NUNCA foi gravado
        // na ficha da pessoa: vive apenas aqui, em _meta.dedup.
        const dedupMeta = (row.field_values as any)?._meta?.dedup || null;
        const conflictingEntityId = row.conflicting_entity_id || null;
        return {
          key: `submission:${row.id}`,
          kind: "submission",
          id: row.id,
          createdAt: row.created_at ?? null,
          campaignName: row.campaigns?.name ?? null,
          source: null,
          fieldValues: row.field_values || {},
          fieldLabels: labelsFor(row.campaign_id),
          districtFieldKeys,
          districtNameById,
          stageLabel: null,
          reviewState: resolveLeadFormReviewState(row),
          conflictEntities: conflictingEntityId
            ? [
                { id: row.entity_id, name: entityNameById[row.entity_id] || "Entidade sem nome" },
                { id: conflictingEntityId, name: entityNameById[conflictingEntityId] || "Entidade sem nome" },
              ]
            : null,
          unsavedEmail: dedupMeta?.novo_email ?? null,
          unsavedPhone: dedupMeta?.novo_telefone ?? null,
          matchReason: describeFormSubmissionMatch(dedupMeta),
        };
      });

      // As duas fontes são tabelas distintas, mas a chave composta protege
      // contra qualquer id repetido dentro da mesma fonte.
      return Array.from(
        new Map([...leadCards, ...submissionCards].map((card) => [card.key, card])).values(),
      ).sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    },
    enabled: showDetails && !!leadDetailEntityId,
  });

  // Dedicated query for today's callbacks (independent of pagination/filters).
  // Ensures the banner reflects ALL callbacks scheduled for today, not only the page rows.
  const callbacksScope = normalizeLeadScope(getPermissionScope("leads.view"), onlyMine);
  const teamMemberIdsKey = (teamMemberIds || []).join(",");
  const { data: todayCallbacks = [], isFetched: todayCallbacksIsFetched } = useQuery({
    queryKey: ["lead-todays-callbacks", activeCompanyId, callbacksScope, scopeAnewUserId, scopeAuthUserId, teamMemberIdsKey],
    queryFn: async () => {
      const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
      const todayEnd = new Date(); todayEnd.setHours(23, 59, 59, 999);
      let callbacksQuery = supabase
        .from("anew_leads")
        .select("*, campaigns(id, name)")
        .is("deleted_at", null)
        .neq("status", "converted")
        .gte("callback_scheduled_at", todayStart.toISOString())
        .lte("callback_scheduled_at", todayEnd.toISOString());
      callbacksQuery = callbacksQuery.eq("organization_id", activeCompanyId as string);

      callbacksQuery = applyLeadVisibilityFilter(
        callbacksQuery,
        callbacksScope,
        scopeAnewUserId,
        scopeAuthUserId,
        teamMemberIds,
      );

      const { data } = await callbacksQuery;
      return (data || []) as unknown as Lead[];
    },
    enabled: !!activeCompanyId,
  });

  // One-shot toast when today's callbacks resolve to an empty list. Kept as a
  // separate effect (not inside the queryFn above) so React Query can safely
  // dedupe/retry/cache the fetch without ever double-firing the toast.
  useEffect(() => {
    if (!activeCompanyId || callbacksChecked) return;
    if (todayCallbacks.length === 0 && todayCallbacksIsFetched) {
      setCallbacksChecked(true);
      toast({
        title: `📅 ${t('leads.noCallbacksToday')}`,
        description: t('leads.noCallbacksTodayDesc'),
      });
    } else if (todayCallbacksIsFetched) {
      setCallbacksChecked(true);
    }
  }, [activeCompanyId, callbacksChecked, todayCallbacks, todayCallbacksIsFetched, toast, t]);

  // Single consolidated effect for initial load + filter/search changes
  const initialLoadDoneRef = useRef(false);

  // Force the consolidated load effect below to treat an org switch as a
  // fresh "first mount" (previously done inside the now-removed isRootOrg
  // resolution effect).
  useEffect(() => {
    initialLoadDoneRef.current = false;
  }, [activeCompanyId]);

  useEffect(() => {
    if (!activeCompanyId || scopeLoading) return;
    
    if (!initialLoadDoneRef.current) {
      // First mount: load everything, defer secondary data.
      // campaigns, lead sources, workflow stages, forms, company users, and
      // comercial users are fetched via useQuery (see below) and no longer
      // orchestrated from here.
      //
      // A LISTA de leads ja nao e pedida aqui: os filtros fazem parte da chave
      // da cache, por isso mudar um filtro re-le sozinho. Este efeito trata so
      // dos contadores, que vem de um RPC separado.
      initialLoadDoneRef.current = true;
      loadStatusCounts();

      // Defer secondary loads so critical path renders first
      const timer = setTimeout(() => {
        loadContactResults();
      }, 200);
      return () => clearTimeout(timer);
    } else {
      loadStatusCounts();
    }
    // loadContactResults is intentionally excluded from the dep array. This
    // effect is a one-shot initialiser guarded by initialLoadDoneRef — adding
    // it would cause it to re-run on every render that touches its closure
    // values. It is a plain async function that recreates on every render; it
    // is safe here because initialLoadDoneRef.current prevents re-entry, and
    // the org-change path resets that ref via the effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompanyId, scopeLoading, effectiveSearch, statusFilter, campaignFilter, assignedToFilter, contactResultFilter, sourceFilter, qualificationFilter, dateFrom, dateTo, dateField, onlyMine]);



  // Load status counts directly from database (independent of pagination)
  // Uses server-side GROUP BY for maximum performance
  // Now accepts the same filters as the UI to keep counters synchronized
  const loadStatusCounts = useCallback(async () => {
    if (!activeCompanyId) return;

    // Single funnel-in point for "the lead data changed, re-read the
    // aggregates": every mutation path on this page (create, edit, status
    // change, assign, bulk actions, delete, kanban drop, convert to client)
    // already calls loadStatusCounts afterwards, so invalidating the
    // Dashboard tab's react-query caches here keeps its cards in sync without
    // repeating the call at a dozen sites. Those queries use staleTime 60s
    // with no polling/refocus refetch, and react-query keeps their data while
    // the Dashboard tab is unmounted, so nothing else would refresh them.
    // While the List tab is open these queries are inactive, so this only
    // marks them stale — no refetch cascade.
    LEADS_DASHBOARD_QUERY_KEY_PREFIXES.forEach((prefix) => {
      queryClient.invalidateQueries({ queryKey: [prefix] });
    });

    const viewScope = getPermissionScope("leads.view");
    if (viewScope === "NONE") { setStatusCounts({}); return; }
    
    try {
      const rpcParams: Record<string, any> = {
        p_org_id: activeCompanyId,
        p_scope: normalizeLeadScope(viewScope, onlyMine),
        p_anew_user_id: scopeAnewUserId || null,
        p_auth_user_id: scopeAuthUserId || null,
      };

      // Pass active UI filters so counters stay synchronized with the list
      if (campaignFilter !== "all") rpcParams.p_campaign_id = campaignFilter;
      if (assignedToFilter === "unassigned") {
        rpcParams.p_assigned_unassigned = true;
      } else if (assignedToFilter !== "all") {
        rpcParams.p_assigned_to = assignedToFilter;
      }
      if (contactResultFilter === "none") {
        rpcParams.p_contact_result_none = true;
      } else if (contactResultFilter !== "all") {
        rpcParams.p_contact_result = contactResultFilter;
      }
      if (dateFrom) rpcParams.p_date_from = startOfDay(dateFrom).toISOString();
      if (dateTo) rpcParams.p_date_to = endOfDay(dateTo).toISOString();
      // Os contadores tem de contar pela MESMA data que a lista, senao os
      // numeros dos separadores discordam do que esta em baixo.
      if (dateField !== "created_at") rpcParams.p_date_field = dateField;
      if (effectiveSearch) rpcParams.p_search = effectiveSearch;
      if (sourceFilter === "none") rpcParams.p_source_is_null = true;
      else if (sourceFilter !== "all") rpcParams.p_source = sourceFilter;

      const { data, error } = await (supabase.rpc as any)('get_lead_status_counts', rpcParams);

      if (error) {
        console.error("Error loading status counts:", error);
        captureFlowError(error, "lead-lifecycle");
        return;
      }

      const counts: Record<string, number> = {};
      (data || []).forEach((row: any) => {
        const status = row.status || 'unknown';
        counts[status] = (counts[status] || 0) + Number(row.count);
      });
      
      setStatusCounts(counts);
    } catch (error) {
      console.error("Error loading status counts:", error);
      captureFlowError(error, "lead-lifecycle");
    }
  }, [activeCompanyId, getPermissionScope, queryClient, scopeAnewUserId, scopeAuthUserId, campaignFilter, assignedToFilter, contactResultFilter, sourceFilter, dateFrom, dateTo, dateField, effectiveSearch, onlyMine]);

  const dashboardQuery = useMemo(() => {
    if (!activeCompanyId || scopeLoading) return null;

    return {
      orgId: activeCompanyId,
      isRoot: false,
      requestedScope: normalizeLeadScope(getPermissionScope("leads.view"), onlyMine),
      anewUserId: scopeAnewUserId,
      authUserId: scopeAuthUserId,
      filters: {
        search: effectiveSearch || null,
        status: statusFilter,
        campaignId: campaignFilter,
        assignedTo: assignedToFilter,
        contactResult: contactResultFilter,
        source: sourceFilter,
        dateFrom: dateFrom || null,
        dateTo: dateTo || null,
        dateField,
      },
    };
  }, [
    activeCompanyId,
    scopeLoading,
    getPermissionScope,
    onlyMine,
    scopeAnewUserId,
    scopeAuthUserId,
    effectiveSearch,
    statusFilter,
    campaignFilter,
    assignedToFilter,
    contactResultFilter,
    sourceFilter,
    dateFrom?.getTime(),
    dateTo?.getTime(),
    dateField,
  ]);

  const getDescendantOrgIds = useCallback(async (rootId: string): Promise<string[]> => {
    // Return cached result if same root
    if (descendantCacheRef.current?.key === rootId) {
      return descendantCacheRef.current.ids;
    }

    const { data: allHierarchy } = await supabase
      .from("anew_hierarchy")
      .select("parent_org_id, child_org_id");

    if (!allHierarchy) {
      descendantCacheRef.current = { key: rootId, ids: [rootId], hierarchy: [] };
      return [rootId];
    }

    const childrenMap = new Map<string, string[]>();
    allHierarchy.forEach(h => {
      const children = childrenMap.get(h.parent_org_id) || [];
      children.push(h.child_org_id);
      childrenMap.set(h.parent_org_id, children);
    });

    const allIds: string[] = [rootId];
    const queue = [rootId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      const children = childrenMap.get(current) || [];
      for (const childId of children) {
        if (!allIds.includes(childId)) {
          allIds.push(childId);
          queue.push(childId);
        }
      }
    }
    
    descendantCacheRef.current = { key: rootId, ids: allIds, hierarchy: allHierarchy };
    return allIds;
  }, []);

  // Resolve the root organization ID by traversing hierarchy upward (cached, cycle-safe)
  const rootOrgCacheRef = useRef<Record<string, string>>({});
  const resolveRootOrgId = async (orgId: string): Promise<string> => {
    if (rootOrgCacheRef.current[orgId]) return rootOrgCacheRef.current[orgId];
    const root = await resolveRootOrgIdLogic(orgId, async (childOrgId) => {
      const { data } = await supabase
        .from("anew_hierarchy")
        .select("parent_org_id")
        .eq("child_org_id", childOrgId)
        .maybeSingle();
      return data?.parent_org_id ?? null;
    });
    rootOrgCacheRef.current[orgId] = root;
    return root;
  };

  const { data: companyUsers = [] } = useQuery({
    queryKey: ["company-users", activeCompanyId],
    queryFn: async (): Promise<{ id: string; name: string }[]> => {
      // Get all descendant org IDs (company + children)
      const orgIds = await getDescendantOrgIds(activeCompanyId as string);

      // Get active members of this organization and all descendants
      const { data: memberships } = await supabase
        .from("anew_memberships")
        .select("user_id, role_id")
        .in("organization_id", orgIds)
        .eq("status", "active");

      if (!memberships || memberships.length === 0) {
        return [];
      }

      // Filter out client/portal/contact/lead roles so they don't appear in
      // internal assignment dropdowns (e.g. "Atribuído a" in Leads).
      const roleIds = [...new Set(memberships.map((m: any) => m.role_id).filter(Boolean))];
      const roleCodeMap: Record<string, string> = {};
      if (roleIds.length > 0) {
        const { data: rolesData } = await supabase
          .from("anew_roles")
          .select("id, code")
          .in("id", roleIds);
        (rolesData || []).forEach((r: any) => {
          roleCodeMap[r.id] = (r.code || "").toLowerCase();
        });
      }
      const filteredMemberships = memberships.filter((m: any) => {
        const code = roleCodeMap[m.role_id];
        return !code || !INTERNAL_ASSIGNMENT_EXCLUDED_ROLES.has(code);
      });

      const userIds = [...new Set(filteredMemberships.map((m: any) => m.user_id))];

      const { data: usersData } = await supabase
        .from("anew_users")
        .select("id, name")
        .in("id", userIds);

      return (usersData || []).map(u => ({
        id: u.id,
        name: u.name || "Utilizador",
      }));
    },
    enabled: !!activeCompanyId,
    staleTime: 5 * 60 * 1000,
  });

  // Load members from the "Comercial" department with their address districts
  // Now searches the entire descendant tree for Comercial departments
  interface ComercialUser { id: string; name: string; districts: string[]; org_ids: string[] }
  interface AssignOrgTreeNode { id: string; name: string; type: string; depth: number }
  const { data: comercialUsersData } = useQuery({
    queryKey: ["comercial-users", activeCompanyId],
    queryFn: async (): Promise<{ users: ComercialUser[]; tree: AssignOrgTreeNode[] }> => {
      const orgId = activeCompanyId as string;

      // Get all descendant org IDs from activeCompany (uses cache)
      const allOrgIds = await getDescendantOrgIds(orgId);

      // Fetch orgs and reuse cached hierarchy in parallel
      const [orgsResult] = await Promise.all([
        supabase
          .from("anew_organizations")
          .select("id, name, type")
          .in("id", allOrgIds),
      ]);
      const allOrgs = orgsResult.data;

      // Reuse hierarchy from cache instead of fetching again
      const allHierarchy = descendantCacheRef.current?.hierarchy || [];

      const comercialDeptIds = (allOrgs || [])
        .filter((o: any) => o.name?.toLowerCase() === 'comercial' && o.type === 'departamento')
        .map((o: any) => o.id);

      // Build BFS tree for the assignment org filter
      const orgMap = new Map((allOrgs || []).map(o => [o.id, { name: o.name, type: o.type || '' }]));
      const childrenMap = new Map<string, string[]>();
      (allHierarchy || []).forEach(h => {
        const children = childrenMap.get(h.parent_org_id) || [];
        children.push(h.child_org_id);
        childrenMap.set(h.parent_org_id, children);
      });

      const tree: AssignOrgTreeNode[] = [];
      const bfsQueue: { id: string; depth: number }[] = [{ id: orgId, depth: 0 }];
      const visited = new Set<string>();
      while (bfsQueue.length > 0) {
        const current = bfsQueue.shift()!;
        if (visited.has(current.id)) continue;
        visited.add(current.id);
        const orgInfo = orgMap.get(current.id);
        if (orgInfo) {
          tree.push({ id: current.id, name: orgInfo.name, type: orgInfo.type, depth: current.depth });
        }
        const children = childrenMap.get(current.id) || [];
        for (const childId of children) {
          if (!visited.has(childId)) {
            bfsQueue.push({ id: childId, depth: current.depth + 1 });
          }
        }
      }

      // Fallback: if no "Comercial" department found, load all active members from org tree
      const membershipOrgIds = comercialDeptIds.length > 0 ? comercialDeptIds : allOrgIds;

      // Get active members
      const { data: rawMemberships } = await supabase
        .from("anew_memberships")
        .select("user_id, organization_id, role_id")
        .in("organization_id", membershipOrgIds)
        .eq("status", "active");

      const roleIds = [...new Set((rawMemberships || []).map((m: any) => m.role_id).filter(Boolean))];
      const roleCodeMap: Record<string, string> = {};
      if (roleIds.length > 0) {
        const { data: rolesData } = await supabase
          .from("anew_roles")
          .select("id, code")
          .in("id", roleIds);
        (rolesData || []).forEach((r: any) => { roleCodeMap[r.id] = (r.code || "").toLowerCase(); });
      }
      const memberships = (rawMemberships || []).filter((m: any) => {
        const code = roleCodeMap[m.role_id];
        return !code || !INTERNAL_ASSIGNMENT_EXCLUDED_ROLES.has(code);
      });

      if (memberships.length === 0) {
        return { users: [], tree };
      }

      const userIds = [...new Set(memberships.map(m => m.user_id))];

      // Get user info
      const { data: usersData } = await supabase
        .from("anew_users")
        .select("id, name, entity_id, status")
        .in("id", userIds)
        .eq("status", "active");

      if (!usersData) {
        return { users: [], tree };
      }

      // Build user -> department mapping
      const userDeptMap: Record<string, string[]> = {};
      memberships.forEach(m => {
        if (!userDeptMap[m.user_id]) userDeptMap[m.user_id] = [];
        if (!userDeptMap[m.user_id].includes(m.organization_id)) {
          userDeptMap[m.user_id].push(m.organization_id);
        }
      });

      // Map dept -> parent org (to know which company/loja the comercial dept belongs to)
      const deptParentMap = new Map<string, string>();
      (allHierarchy || []).forEach(h => {
        if (comercialDeptIds.includes(h.child_org_id)) {
          deptParentMap.set(h.child_org_id, h.parent_org_id);
        }
      });

      // Build user -> org_ids (parent orgs of their comercial depts)
      const userOrgMap: Record<string, string[]> = {};
      memberships.forEach(m => {
        const parentOrg = deptParentMap.get(m.organization_id) || m.organization_id;
        if (!userOrgMap[m.user_id]) userOrgMap[m.user_id] = [];
        if (!userOrgMap[m.user_id].includes(parentOrg)) {
          userOrgMap[m.user_id].push(parentOrg);
        }
        // Also include the dept itself
        if (!userOrgMap[m.user_id].includes(m.organization_id)) {
          userOrgMap[m.user_id].push(m.organization_id);
        }
      });

      // 1. Get personal addresses (work addresses) for users
      const entityIds = usersData.map(u => u.entity_id).filter(Boolean) as string[];
      const userPersonalDistricts: Record<string, string[]> = {};

      if (entityIds.length > 0) {
        const { data: userAddresses } = await (supabase as any)
          .from("anew_entity_addresses")
          .select("entity_id, address:anew_addresses!anew_entity_addresses_address_id_fkey(district, city)")
          .in("entity_id", entityIds)
          .is("valid_to", null);

        (userAddresses || []).forEach((ea: any) => {
          const district = ea.address?.district || ea.address?.city;
          if (district && ea.entity_id) {
            if (!userPersonalDistricts[ea.entity_id]) userPersonalDistricts[ea.entity_id] = [];
            if (!userPersonalDistricts[ea.entity_id].includes(district)) {
              userPersonalDistricts[ea.entity_id].push(district);
            }
          }
        });
      }

      // 2. Get department addresses as fallback
      const { data: deptOrgs } = await (supabase as any)
        .from("anew_organizations")
        .select("id, entity_id")
        .in("id", comercialDeptIds);

      const deptEntityMap: Record<string, string> = {};
      (deptOrgs || []).forEach((o: any) => {
        if (o.entity_id) deptEntityMap[o.id] = o.entity_id;
      });

      const deptEntityIds = Object.values(deptEntityMap).filter(Boolean);
      const deptDistricts: Record<string, string[]> = {};

      if (deptEntityIds.length > 0) {
        const { data: deptAddresses } = await (supabase as any)
          .from("anew_entity_addresses")
          .select("entity_id, address:anew_addresses!anew_entity_addresses_address_id_fkey(district, city)")
          .in("entity_id", deptEntityIds)
          .is("valid_to", null);

        (deptAddresses || []).forEach((ea: any) => {
          const district = ea.address?.district || ea.address?.city;
          if (district && ea.entity_id) {
            if (!deptDistricts[ea.entity_id]) deptDistricts[ea.entity_id] = [];
            if (!deptDistricts[ea.entity_id].includes(district)) {
              deptDistricts[ea.entity_id].push(district);
            }
          }
        });
      }

      // Assign districts: prefer user's personal address, fallback to department's
      const users = usersData.map(u => {
        // First check user's own addresses
        let districts: string[] = [];
        if (u.entity_id && userPersonalDistricts[u.entity_id]?.length > 0) {
          districts = [...userPersonalDistricts[u.entity_id]];
        } else {
          // Fallback: inherit department addresses
          const userDepts = userDeptMap[u.id] || [];
          userDepts.forEach(deptId => {
            const deptEid = deptEntityMap[deptId];
            if (deptEid && deptDistricts[deptEid]) {
              deptDistricts[deptEid].forEach(d => {
                if (!districts.includes(d)) districts.push(d);
              });
            }
          });
        }
        return {
          id: u.id,
          name: u.name || "Utilizador",
          districts,
          org_ids: userOrgMap[u.id] || [],
        };
      });

      return { users, tree };
    },
    enabled: !!activeCompanyId,
    staleTime: 5 * 60 * 1000,
  });
  const comercialUsers = comercialUsersData?.users ?? [];
  const assignOrgTree = comercialUsersData?.tree ?? [];

  // SECURITY: assignment/filter pickers must respect the viewer's own leads.view scope.
  // ORG sees the full roster; TEAM sees only their own teammates; OWNED/NONE see only themselves.
  // filterUsersByLeadScope's TEAM branch is the only place allowed to read
  // teamMemberIds -- it is session-global and must never leak into the
  // OWNED/NONE fallback (same rule enforced in applyLeadVisibilityFilter).
  const assignableCompanyUsers = useMemo(() => {
    return filterUsersByLeadScope(companyUsers, getPermissionScope("leads.view"), scopeAnewUserId, teamMemberIds);
  }, [companyUsers, getPermissionScope, scopeAnewUserId, teamMemberIds]);
  const assignableComercialUsers = useMemo(() => {
    return filterUsersByLeadScope(comercialUsers, getPermissionScope("leads.view"), scopeAnewUserId, teamMemberIds);
  }, [comercialUsers, getPermissionScope, scopeAnewUserId, teamMemberIds]);


  const { data: availableForms = [] } = useQuery({
    queryKey: ["lead-forms", activeCompanyId],
    queryFn: async (): Promise<{ id: string; name: string; is_primary: boolean; form_id?: string }[]> => {
      // Load forms and campaign forms in parallel
      const [formsResult, campaignFormsResult] = await Promise.all([
        supabase
          .from("forms")
          .select("id, name, is_primary")
          .eq("organization_id", activeCompanyId as string)
          .eq("is_active", true)
          .eq("form_type", "lead")
          .order("is_primary", { ascending: false }),
        supabase
          .from("campaigns")
          .select("form_id, forms!campaigns_form_id_fkey(id, name, is_primary)")
          .eq("organization_id", activeCompanyId as string)
          .not("form_id", "is", null),
      ]);

      // Merge forms, avoiding duplicates
      const allForms = [...(formsResult.data || [])];
      (campaignFormsResult.data || []).forEach(cf => {
        const form = cf.forms as unknown as { id: string; name: string; is_primary: boolean } | null;
        if (form && !allForms.find(f => f.id === form.id)) {
          allForms.push(form);
        }
      });

      return allForms;
    },
    enabled: !!activeCompanyId,
    staleTime: 5 * 60 * 1000,
  });

  const loadContactResults = async () => {
    if (!activeCompanyId) return;
    const { data } = await supabase
      .from("lead_contact_results")
      .select("id, name, icon, color")
      .or(`organization_id.is.null,organization_id.eq.${activeCompanyId}`)
      .eq("is_active", true);
    
    if (data) {
      setContactResults(data);
    }
  };

  const getContactResultInfo = useCallback((resultName: string | undefined) => {
    if (!resultName) return null;
    return contactResults.find(r => r.id === resultName || r.name === resultName);
  }, [contactResults]);

  const performExport = async (includeSensitive: boolean) => {
    const organizationId = activeCompanyId;
    if (!organizationId) {
      toast({ title: t('leads.toast.noActiveOrg'), variant: "destructive" });
      return;
    }
    setExporting(true);
    try {
      const result = await requestControlledExport({
        module: "leads",
        organizationId,
        includeSensitive,
        filters: {
          status: statusFilter !== "all" ? statusFilter : undefined,
          dateFrom: dateFrom ? format(dateFrom, "yyyy-MM-dd") : undefined,
          dateTo: dateTo ? format(dateTo, "yyyy-MM-dd") : undefined,
        },
      });
      toast({
        title: "Exportação concluída",
        description: result.includesSensitive
          ? `${result.rowCount} leads exportados em XLSX com campos sensíveis autorizados.`
          : hasPermission("leads.export_sensitive")
            // Chose not to include them: nothing was withheld from this user.
            ? `${result.rowCount} leads exportados em XLSX sem campos sensíveis.`
            // Withheld by permission — say so, or the user distributes an
            // incomplete file believing it is complete.
            : `${result.rowCount} leads exportados em XLSX. ${t('leads.toast.exportNoSensitive')}`,
      });
    } catch (error: unknown) {
      const description = await getFriendlyErrorMessage(error);
      toast({ title: t('leads.toast.exportError'), description, variant: "destructive" });
    } finally {
      setExporting(false);
    }
  };

  const handleExport = () => {
    if (!activeCompanyId) {
      toast({ title: t('leads.toast.noActiveOrg'), variant: "destructive" });
      return;
    }
    // Until permissions resolve, hasPermission answers false for everything.
    // Falling through here would silently produce a file stripped of email,
    // phone and NIF — no dialog, and nothing telling the user their export was
    // reduced. That is exactly what happened while the permission bootstrap
    // took a couple of seconds. Wait instead of downgrading.
    if (permissionsLoading) {
      toast({ title: t('leads.toast.permissionsLoading'), description: t('leads.toast.permissionsLoadingDesc') });
      return;
    }
    if (hasPermission("leads.export_sensitive")) {
      setSensitiveExportOpen(true);
      return;
    }
    void performExport(false);
  };

  const handleImport = async () => {
    if (!importFile) {
      toast({ title: t('leads.toast.selectCsvFile'), variant: "destructive" });
      return;
    }
    if (!activeCompanyId) {
      toast({ title: t('leads.toast.noActiveOrg'), variant: "destructive" });
      return;
    }
    setImporting(true);
    try {
      const text = await importFile.text();
      const lines = text.split(/\r?\n/).filter(Boolean);
      if (lines.length < 2) throw new Error("Ficheiro sem dados");
      const headers = lines[0].split(",").map((h) => h.trim().toLowerCase().replace(/"/g, ""));
      const nameIdx = headers.indexOf("nome");
      const emailIdx = headers.indexOf("email");
      const phoneIdx = headers.indexOf("telefone");
      const statusIdx = headers.indexOf("status");
      if (nameIdx === -1) throw new Error("Coluna 'nome' obrigatória não encontrada");

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Sessão inválida");

      const rootOrgId = activeCompanyId ? await resolveRootOrgId(activeCompanyId) : activeCompanyId;

      const { data: userData } = await supabase
        .from("anew_users")
        .select("id")
        .eq("auth_user_id", user.id)
        .single();
      const createdBy = userData?.id || null;

      const auditUserId = createdBy || user.id;
      let imported = 0;
      let skipped = 0;
      for (const line of lines.slice(1)) {
        const cols = line.split(",").map((c) => c.trim().replace(/"/g, ""));
        const name = cols[nameIdx] || "";
        if (!name) { skipped++; continue; }
        const status = statusIdx !== -1 && cols[statusIdx] ? cols[statusIdx] : "new";

        try {
          await withAuditContext(supabase, auditUserId, async () => {
            const { data: entityId, error: entityError } = await supabase.rpc(
              "create_lead_entity_for_org",
              { p_organization_id: activeCompanyId, p_display_name: name },
            );
            if (entityError || !entityId) { captureFlowError(entityError, "record-export-import"); skipped++; return; }

            const { data: newLead, error: leadError } = await (supabase.from("anew_leads") as any)
              .insert({
                organization_id: activeCompanyId,
                root_organization_id: rootOrgId || activeCompanyId,
                entity_id: entityId,
                status,
                source: "csv_import",
                field_values: {},
                created_by: createdBy,
              })
              .select("id")
              .single();
            if (leadError || !newLead) { captureFlowError(leadError, "record-export-import"); skipped++; return; }

            await (supabase.from("anew_entity_roles") as any).upsert({
              organization_id: activeCompanyId,
              entity_id: entityId,
              role: "lead",
              status: "active",
              source_type: "lead",
              source_id: newLead.id,
              created_by: createdBy,
            }).throwOnError();

            imported++;
          });
        } catch (rowError) {
          captureFlowError(rowError, "record-export-import");
          skipped++;
        }
      }
      toast({
        title: "Importação concluída",
        description: `${imported} leads importados, ${skipped} ignorados.`,
      });
      setImportDialogOpen(false);
      setImportFile(null);
      loadLeads(false);
    } catch (error: unknown) {
      const description = await getFriendlyErrorMessage(error);
      toast({ title: t('leads.toast.importError'), description, variant: "destructive" });
    } finally {
      setImporting(false);
    }
  };

  const { data: workflowStages = [], refetch: refetchWorkflowStages } = useQuery({
    queryKey: ["lead-workflow-stages", activeCompanyId],
    queryFn: async (): Promise<WorkflowStage[]> => {
      const { data: allStages, error } = await supabase
        .from("lead_workflow_stages")
        .select("id, name, label, color, stage_order, is_active, is_conversion, is_rejection, is_final, organization_id, default_status")
        .or(`organization_id.eq.${activeCompanyId},organization_id.is.null`)
        .eq("is_active", true)
        .order("stage_order");

      const mapStage = (s: any): WorkflowStage => ({
        ...s,
        organization_id: s.organization_id ?? null,
        default_status: s.default_status ?? null,
      });

      if (!error && allStages) {
        const orgStages = allStages.filter(s => s.organization_id === activeCompanyId);
        const globalStages = allStages.filter(s => !s.organization_id);
        return (orgStages.length > 0 ? orgStages : globalStages).map(mapStage);
      }
      if (error) captureFlowError(error, "lead-lifecycle");
      return [];
    },
    enabled: !!activeCompanyId,
    staleTime: 5 * 60 * 1000,
  });

  /**
   * Estados que contam como rejeição nesta organização. Declarado AQUI, e não
   * junto dos outros useMemo lá em cima, porque depende de `workflowStages`,
   * que só existe a partir da query acima. Lê-lo antes disso dava
   * ReferenceError (TDZ) e partia o /leads.
   *
   * É a fonte única do cartão e do filtro: é isso que garante que o número
   * mostrado é o número de linhas que a lista devolve ao clicar nele.
   */
  const rejectionStatusNames = useMemo(
    () => getRejectionStatusNames(workflowStages),
    [workflowStages]
  );

  // Movido de cima (ver nota junto a `globalTotal`): depende de
  // `rejectionStatusNames`. Só é lido a partir de `effectiveHasMore` e do JSX,
  // muito abaixo daqui, por isso a mudança de sítio é segura.
  const paginationTotal = useMemo(() => {
    if (statusFilter === 'all') return globalTotal;
    if (shouldApplyRejectionUnion(statusFilter, rejectionStatusNames)) {
      return sumRejectionStatusCounts(statusCounts, rejectionStatusNames);
    }
    return statusCounts[statusFilter] || 0;
  }, [statusFilter, statusCounts, globalTotal, rejectionStatusNames]);

  // Restrição de transições desenhada no diagrama (separador Fluxo). Só é
  // aplicada a mudanças de estágio iniciadas pelo utilizador; o motor
  // automático (trigger trg_sync_lead_workflow_stage_id, auto_advance e a edge
  // function execute-workflow) nunca passa por aqui e mantém-se isento.
  const { enforceStageTransitions, transitions: stageTransitions } = useLeadPipelineRules(activeCompanyId);

  /** Rótulo de um estágio, para a mensagem de erro. */
  const stageLabelById = useCallback(
    (stageId: string | null | undefined) => (stageId ? workflowStages.find(s => s.id === stageId)?.label : undefined),
    [workflowStages]
  );

  const isStageTransitionAllowed = useCallback(
    (fromStageId: string | null | undefined, toStageId: string | null | undefined) =>
      isLeadStageTransitionAllowed({
        enforce: enforceStageTransitions,
        transitions: stageTransitions,
        fromStageId,
        toStageId,
      }),
    [enforceStageTransitions, stageTransitions]
  );

  // Drives the Funil's "current stage" highlight via the same rule engine
  // (reached_when/matching_statuses) the Percurso tab already uses, instead
  // of a plain literal comparison against the lead's raw status text — so a
  // stage reached only through a configured rule (e.g. "has an active
  // proposal") lights up on the Funil too, not just the Percurso.
  const { data: selectedLeadResolvedStage } = useQuery({
    queryKey: ["lead-resolved-stage", selectedLead?.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_lead_resolved_stage", {
        p_lead_id: selectedLead!.id,
      });
      if (error) {
        captureFlowError(error, "lead-lifecycle");
        return null;
      }
      return data as { resolved_stage_id: string | null; furthest_progress_stage_id: string | null } | null;
    },
    enabled: !!selectedLead?.id,
    staleTime: 60 * 1000,
  });

  // Helper to get status color from workflow stage or fallback
  const getStatusColor = useCallback((status: string) => {
    const stage = workflowStages.find(s => s.name === status);
    if (stage) {
      return { backgroundColor: stage.color + '20', color: stage.color };
    }
    // Fallback colors
    const fallback: Record<string, string> = {
      new: "#3b82f6",
      contacted: "#eab308", 
      qualified: "#22c55e",
      converted: "#8b5cf6",
      rejected: "#ef4444",
      lost: "#ef4444",
      visit_scheduled: "#f97316",
      scheduled: "#f97316",
    };
    const color = fallback[status] || "#6b7280";
    return { backgroundColor: color + '20', color };
  }, [workflowStages]);

  // Map DB status values to translation keys
  const statusTranslationKeys: Record<string, string> = {
    new: 'contactResults.statuses.new',
    contacted: 'contactResults.statuses.contacted',
    callback_scheduled: 'contactResults.statuses.callbackScheduled',
    visit_scheduled: 'contactResults.statuses.visitScheduled',
    scheduled: 'contactResults.statuses.visitScheduled',
    qualified: 'contactResults.statuses.qualified',
    proposal_sent: 'contactResults.statuses.proposalSent',
    negotiation: 'contactResults.statuses.negotiation',
    won: 'contactResults.statuses.converted',
    lost: 'contactResults.statuses.lost',
    no_answer: 'contactResults.statuses.noAnswer',
    converted: 'contactResults.statuses.converted',
    rejected: 'contactResults.statuses.rejected',
    incomplete: 'contactResults.statuses.new',
  };

  // Get status label from workflow (translated) 
  const getStatusLabel = useCallback((status: string) => {
    const stage = workflowStages.find(s => s.name === status);
    if (stage?.label) return stage.label;
    const key = statusTranslationKeys[status];
    return key ? t(key) : status;
  }, [workflowStages, t]);

  const normalizeStatusToken = (value: string | null | undefined) => {
    return (value || '')
      .toString()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_');
  };

  const isVisitScheduledValue = (value: string | null | undefined) => {
    const normalized = normalizeStatusToken(value);
    return normalized === 'visit_scheduled' || normalized === 'visita_agendada';
  };

  const isVisitScheduledSignal = (
    leadOrResult: { scheduled_visit_id?: string | null; last_contact_result?: string | null } | string | null | undefined,
    knownVisitResultIds?: Set<string>
  ) => {
    const resultValue = typeof leadOrResult === 'string'
      ? leadOrResult
      : leadOrResult?.last_contact_result;

    const hasLinkedVisit = typeof leadOrResult === 'string' ? false : Boolean(leadOrResult?.scheduled_visit_id);
    if (hasLinkedVisit) return true;

    if (knownVisitResultIds?.has(resultValue || '')) return true;
    if (isVisitScheduledValue(resultValue)) return true;

    const resultInfo = getContactResultInfo(resultValue || undefined);
    if (resultInfo && (isVisitScheduledValue(resultInfo.name) || isVisitScheduledValue(resultInfo.id))) {
      return true;
    }

    return false;
  };

  // Compute effective status: if a lead has a scheduled visit signal, show visit_scheduled regardless of raw status.
  // EXCEPT when the user has explicitly moved the lead to a later/decisive state via the contact dialog
  // (callback_scheduled, rejected, lost, converted, qualified, proposal_sent). In those cases the real
  // status wins so the UI stays in sync with last_contact_result.
  const STATUS_OVERRIDES_VISIT = new Set([
    'callback_scheduled',
    'rejected',
    'lost',
    'converted',
    'qualified',
    'negotiation',
    'proposal_sent',
  ]);
  const getEffectiveStatus = useCallback((lead: any): string => {
    const rawStatus = lead.status || 'new';
    if (STATUS_OVERRIDES_VISIT.has(rawStatus)) return rawStatus;
    if (rawStatus === 'visit_scheduled' || rawStatus === 'scheduled') return 'visit_scheduled';
    if (isVisitScheduledSignal(lead)) return 'visit_scheduled';
    return rawStatus;
  }, [isVisitScheduledSignal]);

  const loadFieldDefinitions = useCallback(async (campaignId: string) => {
    if (!campaignId) return;

    // Try to get form_id from campaign — form_fields has correct contact_field_mapping
    const { data: campaignRow } = await supabase
      .from("campaigns")
      .select("form_id")
      .eq("id", campaignId)
      .maybeSingle();

    if (campaignRow?.form_id) {
      // NOTE: `default_value` lives on `lead_field_definitions` (HubSpot Property Model),
      // NOT on `form_fields` — including it here causes a 400 (column does not exist).
      const { data: formFields, error: ffError } = await supabase
        .from("form_fields")
        .select("id, form_id, field_key, field_label, field_type, is_required, is_active, sort_order, options, placeholder, contact_field_mapping, client_field_mapping")
        .eq("form_id", campaignRow.form_id)
        .eq("is_active", true)
        .order("sort_order");

      if (!ffError && formFields && formFields.length > 0) {
        // Map form_fields to same FieldDefinition shape
        const mapped = formFields.map((f: any) => ({
          id: f.id,
          campaign_id: campaignId,
          field_key: f.field_key,
          field_label: f.field_label,
          field_type: f.field_type,
          is_required: f.is_required,
          is_unique: false,
          is_active: f.is_active,
          sort_order: f.sort_order,
          options: f.options,
          placeholder: f.placeholder,
          default_value: null,
          organization_id: null,
          contact_field_mapping: f.contact_field_mapping,
          client_field_mapping: f.client_field_mapping,
        }));
        setFieldDefs(mapped as any);
        loadReferenceData(mapped as any);
        return;
      }
    }

    // Fallback: legacy lead_field_definitions
    const { data, error } = await supabase
      .from("lead_field_definitions")
      .select("id, campaign_id, field_key, field_label, field_type, is_required, is_unique, is_active, sort_order, options, placeholder, default_value, organization_id, contact_field_mapping, client_field_mapping")
      .eq("campaign_id", campaignId)
      .eq("is_active", true)
      .order("sort_order");

    if (error) {
      console.error("Error loading field definitions:", error);
      captureFlowError(error, "campaign-lead-intake");
    } else {
      setFieldDefs(data || []);
      loadReferenceData(data || []);
    }
  // loadReferenceData is a plain async function defined below; it captures activeCompanyId
  // via its own closure. It is intentionally excluded here because wrapping it in
  // useCallback would create a circular dependency chain — loadFieldDefinitions would
  // depend on loadReferenceData which would depend on activeCompanyId, requiring both
  // to be re-created together on every org change. The useEffect that calls this
  // function depends on [configCampaignId, loadFieldDefinitions], ensuring it re-runs
  // whenever the campaign or org changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (configCampaignId) {
      loadFieldDefinitions(configCampaignId);
    }
  }, [configCampaignId, loadFieldDefinitions]);

  const { data: campaigns = [] } = useQuery({
    queryKey: ["lead-campaigns", activeCompanyId],
    queryFn: async (): Promise<Campaign[]> => {
      const { data, error } = await supabase
        .from("campaigns")
        .select("id, name, status, form_id")
        .eq("organization_id", activeCompanyId as string)
        .eq("status", "active")
        .order("name");

      if (error) {
        console.error("Error loading campaigns:", error);
        captureFlowError(error, "campaign-lead-intake");
        return [];
      }
      return (data || []).map(c => ({ id: c.id, name: c.name, form_id: c.form_id }));
    },
    enabled: !!activeCompanyId,
    staleTime: 5 * 60 * 1000,
  });

  // Set the first campaign as the default for the workflow config selector.
  // Mirrors the previous in-loader side effect, moved here since useQuery
  // fetchers must stay free of UI/state side effects.
  useEffect(() => {
    if (campaigns.length > 0 && !configCampaignId) {
      setConfigCampaignId(campaigns[0].id);
    }
  }, [campaigns, configCampaignId]);

  const { data: leadSources = [] } = useQuery({
    queryKey: ["lead-sources", activeCompanyId],
    queryFn: async (): Promise<{ id: string; name: string; icon: string | null; color: string | null }[]> => {
      let query = supabase
        .from("lead_sources")
        .select("id, name, icon, color")
        .eq("is_active", true);
      query = query.or(`organization_id.eq.${activeCompanyId},organization_id.is.null`);
      const { data } = await query.order("name");
      return data || [];
    },
    enabled: !!activeCompanyId,
    staleTime: 5 * 60 * 1000,
  });


  /**
   * Le UMA pagina de leads. Nao toca em estado nenhum: devolve o que leu, e
   * quem manda na lista e a cache (ver `leadsQuery` a seguir).
   *
   * Era daqui que vinha a divergencia: a lista era sincronizada a mao em
   * catorze sitios, e bastava um caminho novo esquecer-se de a recarregar para
   * o ecra passar a mostrar algo que ja nao esta na base. Agora os filtros
   * fazem parte da chave da cache -- mudar um filtro RE-LE, sem ninguem se ter
   * de lembrar disso.
   */
  const fetchLeadsPage = useCallback(async (page: number) => {
    const append = page > 0;
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    const viewScope = getPermissionScope("leads.view");
    const requestedScope = normalizeLeadScope(viewScope, onlyMine);
    const query = buildLeadsBaseQuery({
      organizationId: activeCompanyId,
      requestedScope,
      scopeAnewUserId,
      scopeAuthUserId,
      teamMemberIds,
      filters: {
        statusFilter, campaignFilter, assignedToFilter, contactResultFilter,
        dateFrom, dateTo, dateField, effectiveSearch, sourceFilter, qualificationFilter,
        rejectionStatusNames,
      },
    });

    // Ordena por actividade e nao por data de criacao (ver
    // LEADS_LIST_SORT_COLUMN): quem volta a contactar sobe para o dia em que
    // voltou. O desempate por `id` mantem-se, para duas leads com o mesmo
    // instante nao trocarem de lugar entre paginas.
    //
    // PAGINACAO -- risco conhecido, decidido e aceite, nao esquecido: isto
    // pagina por deslocamento (`.range`, PAGE_SIZE de 25, scroll infinito) e
    // a chave de ordenacao passou a poder MUDAR sozinha enquanto se percorre
    // a lista: basta chegar uma re-submissao do formulario publico e essa
    // lead salta para o topo. Se isso acontecer entre dois carregamentos do
    // scroll, uma linha pode aparecer repetida ou ser saltada nessa sessao.
    // Com `created_at` isso nunca acontecia, porque a chave era imutavel.
    // Decidiu-se NAO reconstruir a paginacao nesta tarefa: a chave so muda
    // numa re-submissao (raro) e o dano dura ate ao proximo recarregamento.
    // Quem vier a seguir e quiser eliminar isto de vez: paginar por keyset,
    // pedindo (list_sort_at, id) < ultimo par lido em vez de um offset.
    const { data, error } = await query
      .order(LEADS_LIST_SORT_COLUMN, { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);

    // O erro sobe: quem o apanha e a cache, e o efeito que a observa mostra o
    // aviso. Antes era engolido aqui, e a lista ficava simplesmente vazia.
    if (error) throw error;

    {
      // Agregados da primeira pagina (saude e pipeline). Sao devolvidos em vez
      // de escritos no estado, para a cache poder guardar a pagina inteira.
      let saude: { counts: Record<string, number>; dealSet: Set<string> } | null = null;
      let pipeline: Record<string, LeadPipelineEntry> | null = null;
      const allUserIds = new Set<string>();
      for (const d of (data || [])) {
        if (d.created_by && d.source !== 'web' && d.source !== 'api' && d.source !== 'import') {
          allUserIds.add(d.created_by);
        }
        if (d.assigned_to) {
          allUserIds.add(d.assigned_to as string);
        }
      }
      
      const userMap = new Map<string, { id: string; name: string }>();
      if (allUserIds.size > 0) {
        const { data: usersData } = await supabase
          .from("anew_users")
          .select("id, name")
          .in("id", Array.from(allUserIds));
        for (const u of (usersData || [])) {
          userMap.set(u.id, u);
        }
      }

      const mappedLeads = (data || []).map((d) => {
        let profiles = null;
        let assigned_user = null;
        
        if (d.created_by && d.source !== 'web' && d.source !== 'api' && d.source !== 'import') {
          const u = userMap.get(d.created_by);
          profiles = u ? { name: u.name } : null;
        }
        
        if (d.assigned_to) {
          const u = userMap.get(d.assigned_to as string);
          assigned_user = u ? { id: u.id, name: u.name } : null;
        }
        
        return {
          ...d,
          field_values: (d.field_values && typeof d.field_values === 'object' && !Array.isArray(d.field_values)) 
            ? d.field_values as Record<string, any>
            : {},
          campaigns: d.campaigns as { id: string; name: string } | null,
          profiles,
          assigned_user,
          assigned_to: d.assigned_to as string | null,
          last_contact_at: d.last_contact_at as string | null,
          callback_scheduled_at: d.callback_scheduled_at as string | null,
          callback_notes: d.callback_notes as string | null
        };
      }) as Lead[];

      const entityIds = mappedLeads.flatMap(l => [
        l.entity_id,
      ]).filter(Boolean) as string[];
      if (entityIds.length > 0) {
        await resolveEntities(entityIds);
      }

      // Fetch interaction counts (30d) and deal associations for health score
      // Only on first page / refresh — loadMore reuses existing health data.
      const leadEntityIds = mappedLeads.map(l => l.entity_id).filter(Boolean) as string[];
      if (!append && leadEntityIds.length > 0) {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        const { data: healthData, error: healthError } = await (supabase as any)
          .rpc("get_lead_page_health", {
            p_org_id: activeCompanyId,
            p_entity_ids: [...new Set(leadEntityIds)],
            p_scope: requestedScope,
            p_since: thirtyDaysAgo.toISOString(),
          });

        const counts: Record<string, number> = {};
        const dealSet = new Set<string>();
        if (healthError) {
          console.error("Error loading lead health aggregates:", healthError);
          captureFlowError(healthError, "lead-lifecycle");
        } else {
          (healthData || []).forEach((row: {
            entity_id: string;
            interaction_count: number | string;
            has_open_deal: boolean;
          }) => {
            counts[row.entity_id] = Number(row.interaction_count) || 0;
            if (row.has_open_deal) dealSet.add(row.entity_id);
          });
        }
        saude = { counts, dealSet };

        // Pipeline (Deals/Propostas/Orçamentos) aggregate for the new
        // "Pipeline" column — same aggregate-RPC pattern as the health call
        // above, never raw per-row queries (see anewLeadsAggregateRpc.test.ts).
        const { data: pipelineRows, error: pipelineError } = await (supabase as any)
          .rpc("get_lead_page_pipeline", {
            p_org_id: activeCompanyId,
            p_entity_ids: [...new Set(leadEntityIds)],
            p_scope: requestedScope,
          });

        if (pipelineError) {
          console.error("Error loading lead pipeline aggregates:", pipelineError);
          captureFlowError(pipelineError, "lead-lifecycle");
        } else {
          const pipelineMap: Record<string, LeadPipelineEntry> = {};
          (pipelineRows || []).forEach((row: {
            entity_id: string;
            deal_count: number | string;
            deal_value: number | string;
            proposal_count: number | string;
            proposal_value: number | string;
            proposal_value_with_iva: number | string;
            quote_count: number | string;
            quote_value: number | string;
            quote_value_with_iva: number | string;
          }) => {
            pipelineMap[row.entity_id] = {
              deal_count: Number(row.deal_count) || 0,
              deal_value: Number(row.deal_value) || 0,
              proposal_count: Number(row.proposal_count) || 0,
              proposal_value: Number(row.proposal_value) || 0,
              proposal_value_with_iva: Number(row.proposal_value_with_iva) || 0,
              quote_count: Number(row.quote_count) || 0,
              quote_value: Number(row.quote_value) || 0,
              quote_value_with_iva: Number(row.quote_value_with_iva) || 0,
            };
          });
          pipeline = pipelineMap;
        }
      }

      // Client-side post-filter: ensure effective status alignment
      // When filtering by "new", exclude leads that are effectively visit_scheduled (via last_contact_result)
      // When filtering by "visit_scheduled", include leads that are effectively visit_scheduled regardless of raw status
      let finalLeads = mappedLeads;
      if (statusFilter === "new") {
        finalLeads = mappedLeads.filter(l => !isVisitScheduledSignal(l));
      } else if (statusFilter === "visit_scheduled") {
        // Server already returns status=visit_scheduled and scheduled_visit_id!=null
        // But we also need leads with last_contact_result indicating visit_scheduled
        // These are already included if raw status matches, but some may have status=new + last_contact_result signal
        // The server OR filter covers scheduled_visit_id, but not last_contact_result text matching
        // So we keep all results (server already filtered) — no extra exclusion needed
      }
      
      // A pagina vai inteira para a cache. A juncao das paginas e a remocao de
      // repetidos passam a ser feitas ao ler (ver `leads`, mais abaixo).
      return {
        leads: finalLeads,
        cheia: mappedLeads.length === PAGE_SIZE,
        saude,
        pipeline,
      };
    }
  }, [activeCompanyId, getPermissionScope, scopeAnewUserId, scopeAuthUserId, teamMemberIds, effectiveSearch, statusFilter, rejectionStatusNames, campaignFilter, assignedToFilter, contactResultFilter, sourceFilter, qualificationFilter, dateFrom, dateTo, dateField, onlyMine, resolveEntities]);

  /**
   * A lista de leads, gerida pela cache. A chave inclui a organizacao, o ambito
   * do utilizador e TODOS os filtros: mudar qualquer um deles e uma chave nova,
   * e uma chave nova le da base. E por isso que a lista deixa de poder ficar
   * diferente do que la esta -- ja nao depende de alguem se lembrar de a mandar
   * recarregar.
   */
  const leadsQuery = useInfiniteQuery({
    queryKey: [
      LEADS_LIST_QUERY_KEY, activeCompanyId, normalizeLeadScope(getPermissionScope("leads.view"), onlyMine),
      scopeAnewUserId, scopeAuthUserId, teamMemberIds, effectiveSearch, statusFilter, campaignFilter,
      assignedToFilter, contactResultFilter, sourceFilter, qualificationFilter, dateFrom, dateTo, dateField,
    ],
    queryFn: ({ pageParam }) => fetchLeadsPage(pageParam as number),
    initialPageParam: 0,
    getNextPageParam: (ultima, todas) => (ultima?.cheia ? todas.length : undefined),
    enabled: Boolean(activeCompanyId) && !scopeLoading && getPermissionScope("leads.view") !== "NONE",
    staleTime: 30 * 1000,
  });

  // Paginas juntas, sem repetidos. Uma lead pode aparecer em duas paginas se
  // outra for criada entretanto e empurrar a lista.
  const leads = useMemo(() => {
    const vistos = new Set<string>();
    const juntas: Lead[] = [];
    for (const pagina of leadsQuery.data?.pages ?? []) {
      for (const lead of pagina?.leads ?? []) {
        if (vistos.has(lead.id)) continue;
        vistos.add(lead.id);
        juntas.push(lead);
      }
    }
    return juntas;
  }, [leadsQuery.data]);

  // `scopeLoading` entra aqui de proposito: enquanto o ambito do utilizador nao
  // estiver resolvido a consulta esta parada, e sem isto a pagina piscava "sem
  // leads" antes de sequer tentar ler. Com a permissao a NONE, `scopeLoading` ja
  // e falso e o vazio e o correcto.
  const loading = scopeLoading || (leadsQuery.isPending && leadsQuery.fetchStatus !== "idle");
  const loadingMore = leadsQuery.isFetchingNextPage;
  const hasMore = Boolean(leadsQuery.hasNextPage);

  // Estes dois efeitos leem a lista (`leads`) e tem-na nas dependencias, que
  // sao avaliadas durante o render. Por isso vivem AQUI, depois de a lista
  // existir, e nao la em cima junto aos outros efeitos: la, a lista ainda nao
  // esta inicializada e o ecra rebentava ao abrir.

  useEffect(() => {
    const openIdParam = searchParams.get("open");
    const openLeadParam = searchParams.get("open_lead");
    const openLeadIsValidUuid = !!openLeadParam && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(openLeadParam);
    const openId = openIdParam || (openLeadIsValidUuid ? openLeadParam : null);
    if (!openId || !activeCompanyId || selectedLead) return;
    let cancelled = false;
    (async () => {
      try {
        const found = leads.find((l) => l.id === openId);
        if (found) {
          if (!cancelled) {
            setSelectedLead(found);
            setDetailTab("info");
            setShowDetails(true);
          }
        } else {
          let openQuery = (supabase as any)
            .from("anew_leads")
            .select(`
              id, entity_id, campaign_id,
              status, workflow_stage_id, assigned_to, created_by,
              organization_id, root_organization_id,
              created_at, updated_at, converted_at,
              converted_to_contact_id, converted_to_client_id, scheduled_visit_id,
              field_values, notes, lost_reason, source, source_id,
              last_contact_at, last_contact_result, contact_attempts,
              callback_scheduled_at, callback_notes, tags,
              qualification_type, qualified_at,
              campaigns(id, name)
            `)
            .eq("id", openId)
            .eq("organization_id", activeCompanyId)
            .is("deleted_at", null);
          const requestedScope = normalizeLeadScope(getPermissionScope("leads.view"), onlyMine);
          openQuery = applyLeadVisibilityFilter(
            openQuery,
            requestedScope,
            scopeAnewUserId,
            scopeAuthUserId,
            teamMemberIds,
          );
          const { data } = await openQuery.maybeSingle();
          if (!cancelled && data) {
            setSelectedLead({
              ...data,
              field_values: data.field_values && typeof data.field_values === "object"
                ? data.field_values
                : {},
            } as Lead);
            setDetailTab("info");
            setShowDetails(true);
          } else if (!cancelled) {
            toast({ title: t('leads.toast.notFound'), description: t('leads.toast.notFoundDesc'), variant: "destructive" });
          }
        }
      } finally {
        if (!cancelled) {
          const next = new URLSearchParams(searchParams);
          next.delete("open");
          next.delete("open_lead");
          setSearchParams(next, { replace: true });
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // selectedLead is intentionally excluded: re-running when a dialog is already
    // open would clobber the in-flight open state. The effect must only fire when
    // the ?open= param or org/scope context changes, not when the user navigates
    // within the already-open detail dialog.
  }, [
    searchParams,
    activeCompanyId,
    leads,
    getPermissionScope,
    onlyMine,
    scopeAnewUserId,
    scopeAuthUserId,
    teamMemberIds,
  ]);

  useEffect(() => {
    if (!activeCompanyId || showContactDialog || selectedLead) return;
    try {
      const raw = localStorage.getItem(LEAD_CONTACT_DIALOG_STATE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { leadId?: string; companyId?: string | null };
      if (!saved.leadId || saved.companyId !== activeCompanyId) return;
      const existing = leads.find((lead) => lead.id === saved.leadId);
      if (existing) {
        setSelectedLead(existing);
        setShowContactDialog(true);
      }
    } catch {
      localStorage.removeItem(LEAD_CONTACT_DIALOG_STATE_KEY);
    }
  }, [activeCompanyId, leads, selectedLead, showContactDialog]);

  // Os agregados da primeira pagina alimentam as colunas de saude e pipeline.
  const primeiraPagina = leadsQuery.data?.pages?.[0];
  useEffect(() => {
    if (!primeiraPagina) return;
    if (primeiraPagina.saude) {
      setLeadInteractionCounts(primeiraPagina.saude.counts);
      setLeadDealEntityIds(primeiraPagina.saude.dealSet);
    }
    if (primeiraPagina.pipeline) setLeadPipelineData(primeiraPagina.pipeline);
  }, [primeiraPagina]);

  // O erro de leitura deixou de ser engolido: se a lista nao carregar, diz-se.
  useEffect(() => {
    if (!leadsQuery.error) return;
    let cancelado = false;
    void (async () => {
      const description = await getFriendlyErrorMessage(leadsQuery.error);
      if (!cancelado) toast({ title: t('leads.toast.loadError'), description, variant: "destructive" });
    })();
    return () => { cancelado = true; };
  }, [leadsQuery.error, toast, t]);

  /**
   * Ponto unico de "os dados mudaram, re-le". Os catorze sitios que antes
   * sincronizavam a lista a mao continuam a chamar isto, mas agora limitam-se a
   * marcar a cache como velha -- quem re-le e a cache.
   */
  const loadLeads = useCallback((append = false) => {
    if (append) { void leadsQuery.fetchNextPage(); return; }
    void queryClient.invalidateQueries({ queryKey: [LEADS_LIST_QUERY_KEY] });
    // `fetchNextPage` tem identidade estavel na react-query v5; depender do
    // objecto `leadsQuery` inteiro recriaria esta funcao a cada leitura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryClient, leadsQuery.fetchNextPage]);

  /**
   * Actualizacoes imediatas da lista, para o ecra responder sem esperar pela
   * base. Antes escreviam num `useState` proprio; agora escrevem na cache, que
   * e o mesmo sitio de onde a lista e lida -- e por isso nao ha duas versoes da
   * verdade a poder divergir.
   *
   * A transformacao e aplicada pagina a pagina, o que so e correcto porque
   * nenhuma delas ACRESCENTA leads (substituem ou removem, sempre por id).
   * Acrescentar tem funcao propria, que escreve so na primeira pagina.
   */
  const transformarListaEmCache = useCallback((fn: (leads: Lead[]) => Lead[]) => {
    queryClient.setQueriesData({ queryKey: [LEADS_LIST_QUERY_KEY] }, (antigo: any) => {
      if (!antigo?.pages) return antigo;
      return { ...antigo, pages: antigo.pages.map((pagina: any) => ({ ...pagina, leads: fn(pagina?.leads ?? []) })) };
    });
  }, [queryClient]);

  const acrescentarLeadEmCache = useCallback((lead: Lead) => {
    queryClient.setQueriesData({ queryKey: [LEADS_LIST_QUERY_KEY] }, (antigo: any) => {
      if (!antigo?.pages?.length) return antigo;
      const [primeira, ...restantes] = antigo.pages;
      return { ...antigo, pages: [{ ...primeira, leads: [lead, ...(primeira?.leads ?? [])] }, ...restantes] };
    });
  }, [queryClient]);

  /**
   * Garante que a ficha (nome completo, email, telefone) esta na cache de
   * identidades ANTES de a lead aparecer na lista. Sem isto a linha nova usa o
   * nome das respostas do formulario e so corrige ao recarregar.
   */
  const refreshEntityIdentityNow = useCallback(
    (entityId: string | null | undefined) => refreshEntityIdentity({ invalidateEntities, resolveEntities }, entityId),
    [invalidateEntities, resolveEntities],
  );

  const KANBAN_LEADS_LIMIT = 500;

  // Load ALL leads matching the current filters (unpaginated, capped) to feed
  // the kanban board. Uses the exact same buildLeadsBaseQuery/filters as
  // loadLeads above — list and kanban can never drift out of sync because
  // they share this one query-building function.
  const loadKanbanLeads = useCallback(async () => {
    if (!activeCompanyId) return;

    const viewScope = getPermissionScope("leads.view");
    if (viewScope === "NONE") {
      setKanbanLeads([]);
      setKanbanTruncated(false);
      return;
    }

    setKanbanLoading(true);
    try {
      const requestedScope = normalizeLeadScope(viewScope, onlyMine);
      const query = buildLeadsBaseQuery({
        organizationId: activeCompanyId,
        requestedScope,
        scopeAnewUserId,
        scopeAuthUserId,
        teamMemberIds,
        filters: {
          statusFilter, campaignFilter, assignedToFilter, contactResultFilter,
          dateFrom, dateTo, dateField, effectiveSearch, sourceFilter, qualificationFilter,
          rejectionStatusNames,
        },
      });

      // Mesma chave de ordenacao da lista (ver LEADS_LIST_SORT_COLUMN): lista
      // e kanban partilham `buildLeadsBaseQuery` de proposito, e ordenar por
      // chaves diferentes fa-los-ia divergir -- com o tecto de
      // KANBAN_LEADS_LIMIT, seriam 500 leads escolhidas por criterios
      // diferentes dos das primeiras paginas da lista.
      const { data, error } = await query
        .order(LEADS_LIST_SORT_COLUMN, { ascending: false })
        .limit(KANBAN_LEADS_LIMIT);

      if (error) {
        const description = await getFriendlyErrorMessage(error);
        toast({ title: t('leads.toast.kanbanLoadError'), description, variant: "destructive" });
        return;
      }

      const allUserIds = new Set<string>();
      for (const d of (data || [])) {
        if (d.assigned_to) allUserIds.add(d.assigned_to as string);
      }

      const userMap = new Map<string, { id: string; name: string }>();
      if (allUserIds.size > 0) {
        const { data: usersData } = await supabase
          .from("anew_users")
          .select("id, name")
          .in("id", Array.from(allUserIds));
        for (const u of (usersData || [])) userMap.set(u.id, u);
      }

      const mappedLeads = (data || []).map((d) => {
        let assigned_user = null;
        if (d.assigned_to) {
          const u = userMap.get(d.assigned_to as string);
          assigned_user = u ? { id: u.id, name: u.name } : null;
        }
        return {
          ...d,
          field_values: (d.field_values && typeof d.field_values === 'object' && !Array.isArray(d.field_values))
            ? d.field_values as Record<string, any>
            : {},
          campaigns: d.campaigns as { id: string; name: string } | null,
          profiles: null,
          assigned_user,
          assigned_to: d.assigned_to as string | null,
          last_contact_at: d.last_contact_at as string | null,
          callback_scheduled_at: d.callback_scheduled_at as string | null,
          callback_notes: d.callback_notes as string | null,
        };
      }) as Lead[];

      const entityIds = mappedLeads.map(l => l.entity_id).filter(Boolean) as string[];
      if (entityIds.length > 0) {
        await resolveEntities(entityIds);
      }

      setKanbanLeads(mappedLeads);
      setKanbanTruncated(mappedLeads.length === KANBAN_LEADS_LIMIT);
    } finally {
      setKanbanLoading(false);
    }
  }, [activeCompanyId, toast, getPermissionScope, scopeAnewUserId, scopeAuthUserId, teamMemberIds, effectiveSearch, statusFilter, rejectionStatusNames, campaignFilter, assignedToFilter, contactResultFilter, sourceFilter, qualificationFilter, dateFrom, dateTo, dateField, onlyMine, resolveEntities]);

  // Persist a kanban drag: same status + workflow_stage_id update and
  // execute-workflow automation trigger as handleBulkStatusChange, for a
  // single lead moved between kanban columns instead of a bulk selection.
  // Extracted from handleKanbanStageDrop so a stage with is_rejection = true
  // can hold off calling this until the LeadLostReasonDialog is confirmed.
  const persistKanbanStageDrop = useCallback(async (leadId: string, newStage: WorkflowStage, lostReason?: string) => {
    const auditUserId = scopeAnewUserId || scopeAuthUserId || "";
    const updatePayload: any = { status: newStage.name, workflow_stage_id: newStage.id };
    if (lostReason) {
      updatePayload.lost_reason = lostReason;
    }

    try {
      const { error } = await withAuditContext(supabase, auditUserId, async () =>
        await supabase.from("anew_leads").update(updatePayload).eq("id", leadId)
      );

      if (error) {
        const description = await getFriendlyErrorMessage(error);
        toast({ title: t('leads.toast.statusUpdateError'), description, variant: "destructive" });
        return;
      }

      if (activeCompanyId) {
        const { error: workflowError } = await supabase.functions.invoke('execute-workflow', {
          body: {
            source_entity: 'lead',
            entity_id: leadId,
            new_stage_id: newStage.id,
            organization_id: activeCompanyId,
            triggered_by: scopeAuthUserId,
          },
        });
        if (workflowError) {
          console.error("Kanban stage-drop workflow execution failed:", workflowError);
          const workflowDescription = await getFriendlyErrorMessage(workflowError);
          toast({
            title: "Status atualizado com automações incompletas",
            description: workflowDescription,
            variant: "destructive",
          });
        }
      }

      loadKanbanLeads();
      loadStatusCounts();
      loadLeads();
    } catch (error: unknown) {
      const description = await getFriendlyErrorMessage(error);
      toast({ title: t('leads.toast.statusUpdateError'), description, variant: "destructive" });
    }
  }, [scopeAnewUserId, scopeAuthUserId, activeCompanyId, toast, loadKanbanLeads, loadStatusCounts, loadLeads, t]);

  const handleKanbanStageDrop = useCallback(async (leadId: string, newStageId: string) => {
    const newStage = workflowStages.find(s => s.id === newStageId);
    if (!newStage) return;

    // A lead arrastada já está em memória — o estágio de origem sai daqui, sem
    // query extra.
    const draggedLead = kanbanLeads.find(l => l.id === leadId);
    const fromStageId = (draggedLead as any)?.workflow_stage_id as string | null | undefined;

    // A validação do fluxo corre ANTES dos checks de is_conversion/is_rejection:
    // caso contrário o diálogo de motivo de perda abria-se antes de se saber
    // sequer se a transição é permitida.
    if (!isStageTransitionAllowed(fromStageId, newStage.id)) {
      toast({
        title: LEAD_STAGE_TRANSITION_BLOCKED_TITLE,
        description: leadStageTransitionBlockedMessage(stageLabelById(fromStageId), newStage.label),
        variant: "destructive",
      });
      return;
    }

    if (newStage.is_conversion) {
      toast({
        title: "Não é possível mover diretamente para esta fase",
        description: "Esta fase converte o lead num contacto — usa a ação \"Converter em Contacto\" no lead.",
        variant: "destructive",
      });
      return;
    }

    // "Perdida" stages (is_rejection = true) must always capture a reason
    // before writing anything — hold off and let the user confirm it in
    // LeadLostReasonDialog instead of saving immediately.
    if (newStage.is_rejection) {
      const identity = draggedLead?.entity_id ? getIdentity(draggedLead.entity_id) : null;
      const leadTitle = getEntityDisplayName(identity, draggedLead ? extractSmartField(draggedLead.field_values, ['name', 'nome', 'full_name', 'nome_completo', 'first_name']) : "") || undefined;
      setPendingLostDrop({ leadId, newStage, leadTitle });
      return;
    }

    await persistKanbanStageDrop(leadId, newStage);
  }, [workflowStages, toast, kanbanLeads, getIdentity, persistKanbanStageDrop, isStageTransitionAllowed, stageLabelById]);

  // Fetch kanban data only while that tab is visible, but keep it in sync
  // with every filter change made anywhere on the page (same dependency list
  // as the list/status-counts effect above), so switching to the kanban tab
  // always shows the same filtered set as the list and the dashboard.
  useEffect(() => {
    if (activeTab !== "list" || leadsSubView !== "kanban" || !activeCompanyId || scopeLoading) return;
    loadKanbanLeads();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, leadsSubView, activeCompanyId, scopeLoading, effectiveSearch, statusFilter, rejectionStatusNames, campaignFilter, assignedToFilter, contactResultFilter, sourceFilter, qualificationFilter, dateFrom, dateTo, dateField, onlyMine]);

  // Refresh a single lead in-place (prevents losing infinite scroll state)
  const refreshSingleLead = useCallback(async (leadId: string) => {
    if (!activeCompanyId) return;

    // L5: usar lista de colunas explícita (mesma de loadLeads) em vez de '*'
    // para reduzir payload e evitar trazer colunas internas como search_text.
    let refreshQuery = supabase
      .from("anew_leads")
      .select(`
        id, entity_id, campaign_id,
        status, workflow_stage_id, assigned_to, created_by,
        organization_id, root_organization_id,
        created_at, updated_at, converted_at,
        converted_to_contact_id, converted_to_client_id, scheduled_visit_id,
        field_values, notes, lost_reason, source, source_id,
        last_contact_at, last_contact_result, contact_attempts,
        last_activity_at,
        callback_scheduled_at, callback_notes,
        tags,
        qualification_type, qualified_at,
        campaigns(id, name)
      `)
      .eq("id", leadId)
      .is("deleted_at", null);

    refreshQuery = refreshQuery.eq("organization_id", activeCompanyId);

    const requestedScope = normalizeLeadScope(getPermissionScope("leads.view"), onlyMine);
    refreshQuery = applyLeadVisibilityFilter(
      refreshQuery,
      requestedScope,
      scopeAnewUserId,
      scopeAuthUserId,
      teamMemberIds,
    );

    const { data: d, error } = await refreshQuery.maybeSingle();

    if (error) {
      console.error("Error refreshing lead:", error);
      captureFlowError(error, "lead-lifecycle");
      return;
    }

    if (!d) {
      // Lead was deleted — remove from local state
      transformarListaEmCache((previous) =>
        reconcileRefreshedLead(previous, selectedLead, leadId, null).leads
      );
      if (selectedLead?.id === leadId) {
        setSelectedLead(null);
        setShowDetails(false);
        setShowContactDialog(false);
        setShowEditDialog(false);
        setShowVisitReassignDialog(false);
      }
      return null;
    }

    // Map the single lead — batch user lookups in parallel
    let profiles = null;
    let assigned_user = null;

    const userIdsToFetch = [...new Set([d.created_by, d.assigned_to].filter(Boolean))] as string[];
    if (userIdsToFetch.length > 0) {
      const { data: users } = await supabase
        .from("anew_users")
        .select("id, name")
        .in("id", userIdsToFetch);
      const userMap: Record<string, string> = {};
      (users || []).forEach(u => { userMap[u.id] = u.name || ''; });

      if (d.created_by && d.source !== 'web' && d.source !== 'api' && d.source !== 'import' && userMap[d.created_by]) {
        profiles = { name: userMap[d.created_by] };
      }
      if (d.assigned_to && userMap[d.assigned_to]) {
        assigned_user = { id: d.assigned_to, name: userMap[d.assigned_to] };
      }
    }

    const mapped: Lead = {
      ...d,
      // Ponto de fronteira: `d` vem do gerador de tipos do Supabase, que nao
      // conhece a CHECK constraint de qualification_type e o declara `string`.
      // A base garante 'sql' | 'mql'; o cast e so aqui, uma vez, e nao no resto
      // do ficheiro.
      qualification_type: (d.qualification_type ?? null) as 'sql' | 'mql' | null,
      field_values: (d.field_values && typeof d.field_values === 'object' && !Array.isArray(d.field_values))
        ? d.field_values as Record<string, any>
        : {},
      campaigns: d.campaigns as { id: string; name: string } | null,
      profiles,
      assigned_user,
      assigned_to: d.assigned_to as string | null,
      last_contact_at: d.last_contact_at as string | null,
      callback_scheduled_at: d.callback_scheduled_at as string | null,
      callback_notes: d.callback_notes as string | null,
    };

    // Resolve entity identities
    const entityIds = [mapped.entity_id].filter(Boolean) as string[];
    if (entityIds.length > 0) {
      await resolveEntities(entityIds);
    }

    transformarListaEmCache((previous) =>
      reconcileRefreshedLead(previous, selectedLead, leadId, mapped).leads
    );
    setSelectedLead((previous) => previous?.id === leadId ? mapped : previous);
    // Refresh status counts since the lead's status may have changed
    loadStatusCounts();
    // The Funil's current-stage highlight is cached separately (react-query,
    // staleTime 60s) and keyed only by leadId — it won't pick up a rule-engine
    // change (e.g. a newly-filled field satisfying a reached_when condition)
    // on its own since the lead's row data changing doesn't touch that
    // queryKey. Force it fresh on every refresh, same as Percurso already is.
    queryClient.invalidateQueries({ queryKey: ["lead-resolved-stage", leadId] });
    return mapped;
  }, [
    transformarListaEmCache,
    activeCompanyId,
    getPermissionScope,
    loadStatusCounts,
    onlyMine,
    queryClient,
    scopeAnewUserId,
    scopeAuthUserId,
    selectedLead,
    teamMemberIds,
  ]);

  /**
   * Single entry point for "a dialog just wrote to this lead".
   *
   * Both AnewLeadEditDialog and AnewLeadContactDialog can change the entity's
   * identity (first/last name, email, phone, VAT) and both report the affected
   * `entityId` in their callback payload. Refreshing the lead row alone is not
   * enough: the name/email/phone shown in the table row, in the detail header,
   * in the schedule-visit dialog and in RegisterCallDialog all come from
   * useEntityIdentity's cache, and resolveEntities() deliberately skips ids it
   * already holds — so the pre-edit values survived until a full page reload.
   * Dropping the cached entry first makes refreshSingleLead's resolveEntities()
   * re-fetch it.
   *
   * Callbacks that carry no payload (schedule visit, register call) fall back
   * to the selected lead and skip the identity invalidation, keeping their
   * previous behavior.
   */
  const handleLeadDialogUpdate = useCallback((payload?: { leadId?: string; entityId?: string | null }) => {
    const leadId = payload?.leadId ?? selectedLead?.id;
    if (!leadId) return;
    invalidateEntities([payload?.entityId ?? null]);
    void refreshSingleLead(leadId);

    const entityId = payload?.entityId ?? selectedLead?.entity_id ?? null;
    if (entityId) {
      window.dispatchEvent(new CustomEvent("entity-interaction-created", { detail: { entityId } }));
    }
  }, [invalidateEntities, refreshSingleLead, selectedLead]);

  /**
   * O cartao de qualificacao do separador Percurso acabou de gravar MQL/SQL.
   *
   * Reutiliza o mesmo ponto de entrada dos dialogos em vez de um caminho
   * paralelo. Chamado sem payload de proposito: a qualificacao nao altera a
   * identidade da entidade (nome/email/telefone/NIF), por isso nao ha cache de
   * identidades para invalidar — basta o refreshSingleLead, que re-le a linha
   * (incluindo qualification_type) e chama loadStatusCounts, onde os queryKeys
   * do painel sao invalidados para os cartoes de qualificacao acompanharem.
   */
  const handleLeadQualificationUpdated = useCallback(() => {
    handleLeadDialogUpdate();
  }, [handleLeadDialogUpdate]);

  // Load more leads for infinite scroll
  const loadMoreLeads = useCallback(() => {
    if (!loading && !loadingMore && hasMore) {
      loadLeads(true);
    }
  }, [loading, loadingMore, hasMore, loadLeads]);

  // Effective hasMore: stop loading when we've reached the RPC total
  const effectiveHasMore = hasMore && leads.length < paginationTotal;

  // Scroll infinito por IntersectionObserver, o mesmo que /proposals usa.
  //
  // O hook anterior (useInfiniteScroll) decidia pela GEOMETRIA do primeiro
  // antepassado com overflow: auto|scroll. Aqui a sentinela esta de facto
  // dentro do contentor que rola, por isso nao havia o disparo em cadeia que
  // se viu nas Propostas — mas isso depende de a arvore de DOM se manter tal
  // como esta hoje, e o proximo wrapper com `overflow` entre a tabela e a
  // sentinela reintroduzia o defeito em silencio. O IntersectionObserver
  // pergunta ao browser se o elemento esta realmente visivel e ja tem em conta
  // o recorte de TODOS os antepassados, seja qual for o que rola.
  const { sentinelRef: loadMoreRef } = useSentinelInView({
    onVisible: loadMoreLeads,
    enabled: effectiveHasMore,
    isLoading: loading || loadingMore,
  });

  // Debounce timers for search inputs (300ms) — cancels pending query on each keystroke
  // Load reference data for fields that store IDs (ref_district, ref_company, etc.)
  const loadReferenceData = async (fields: FieldDefinition[]) => {
    const refFields = fields.filter(f => f.field_type.startsWith('ref_'));
    if (refFields.length === 0) return;

    const types = new Set(refFields.map(f => f.field_type));
    const newRefData: Record<string, Record<string, string>> = {};

    // Pre-fetch orgIds once (shared by ref_company, ref_client)
    const orgIds = activeCompanyId ? await getDescendantOrgIds(activeCompanyId) : [];

    const loaders: Promise<void>[] = [];

    if (types.has('ref_district')) {
      loaders.push(
        Promise.resolve(supabase.from('administrative_divisions').select('id, name').eq('admin_level', 1)
          .then(({ data }) => {
            const map: Record<string, string> = {};
            (data || []).forEach(d => { map[d.id] = d.name; });
            refFields.filter(f => f.field_type === 'ref_district').forEach(f => { newRefData[f.field_key] = map; });
          }))
      );
    }

    if (types.has('ref_company') && orgIds.length > 0) {
      loaders.push(
        Promise.resolve(supabase.from('anew_organizations').select('id, name').in('id', orgIds)
          .then(({ data }) => {
            const map: Record<string, string> = {};
            (data || []).forEach(c => { map[c.id] = c.name; });
            refFields.filter(f => f.field_type === 'ref_company').forEach(f => { newRefData[f.field_key] = map; });
          }))
      );
    }

    if (types.has('ref_client') && activeCompanyId) {
      loaders.push(
        Promise.resolve(supabase.from('anew_clients').select('id, entity_id').eq('organization_id', activeCompanyId)
          .then(async ({ data: clients }) => {
            if (!clients) return;
            const eIds = (clients as any[]).map((c: any) => c.entity_id).filter(Boolean);
            if (eIds.length > 0) await resolveEntities(eIds);
            const map: Record<string, string> = {};
            (clients as any[]).forEach((c: any) => {
              const identity = getIdentity(c.entity_id);
              map[c.id] = identity?.display_name || `Client #${c.id.slice(0, 8)}`;
            });
            refFields.filter(f => f.field_type === 'ref_client').forEach(f => { newRefData[f.field_key] = map; });
          }))
      );
    }

    await Promise.all(loaders);
    setReferenceData(prev => ({ ...prev, ...newRefData }));
  };

  // Helper to resolve reference values
  const resolveFieldValue = useCallback((fieldKey: string, value: any): string => {
    if (!value) return "-";
    
    // Check if this field has reference data
    if (referenceData[fieldKey] && referenceData[fieldKey][value]) {
      return referenceData[fieldKey][value];
    }
    
    // If value looks like a UUID but we don't have reference data, show abbreviated
    if (typeof value === 'string' && value.match(/^[0-9a-f]{8}-[0-9a-f]{4}-/i)) {
      return value.substring(0, 8) + '...';
    }
    
    // Handle arrays (multi-select)
    if (Array.isArray(value)) {
      return value.map(v => referenceData[fieldKey]?.[v] || v).join(', ');
    }
    
    return sanitizeFieldValue(value);
  }, [referenceData]);

  // Smart field extraction: find value by pattern matching field keys
  const extractSmartField = (fieldValues: Record<string, any> | null, patterns: string[]): string => {
    if (!fieldValues) return "-";
    
    for (const key of Object.keys(fieldValues)) {
      if (key === '_meta') continue;
      const keyLower = key.toLowerCase();
      if (patterns.some(p => keyLower.includes(p))) {
        const value = fieldValues[key];
        if (value && value !== '') return String(value);
      }
    }
    return "-";
  };

  // Extract phone number from lead field values
  const extractPhoneFromLead = (fieldValues: Record<string, any> | null): string | null => {
    if (!fieldValues) return null;
    
    const phonePatterns = ['phone', 'telefone', 'tel', 'mobile', 'telemovel', 'contacto', 'celular'];

    for (const key of Object.keys(fieldValues)) {
      if (key === '_meta') continue;
      const keyLower = key.toLowerCase();
      if (phonePatterns.some(p => keyLower.includes(p))) {
        const value = fieldValues[key];
        if (value && value !== '') return String(value);
      }
    }
    return null;
  };

  /**
   * Nome, telefone e email TAL COMO APARECEM na lista.
   *
   * A ordenacao tem de usar exactamente estes valores. Antes procurava-os em
   * field_values["nome"|"telefone"|"email"] -- chaves que quase nenhuma lead tem
   * (medido: 1 nome, 0 telefones e 171 emails em 6078 leads) -- e por isso todas
   * as linhas empatavam e o clique no cabecalho nao mudava nada. O nome, em
   * particular, vem da ficha da pessoa e nao das respostas do formulario.
   *
   * Fica numa funcao so, usada pela ordenacao E pela linha da tabela, para as
   * duas nao voltarem a divergir.
   */
  const leadDisplayValues = (lead: Lead) => {
    const identity = lead.entity_id ? getIdentity(lead.entity_id) : null;
    const name = getEntityDisplayName(identity, extractSmartField(lead.field_values, ['name', 'nome', 'full_name', 'nome_completo', 'first_name']));
    return {
      name: name || "",
      phone: extractPhoneFromLead(lead.field_values) || "",
      email: extractSmartField(lead.field_values, ['email', 'e_mail', 'e-mail']) || "",
    };
  };

  // Format phone for WhatsApp link (remove non-digits, add country code if needed)
  const formatWhatsAppLink = (phone: string): string => {
    // Remove all non-digit characters
    let cleanPhone = phone.replace(/\D/g, '');
    
    // If starts with 00, remove it
    if (cleanPhone.startsWith('00')) {
      cleanPhone = cleanPhone.substring(2);
    }
    
    // If doesn't start with country code (assuming PT 351 if 9 digits)
    if (cleanPhone.length === 9 && (cleanPhone.startsWith('9') || cleanPhone.startsWith('2'))) {
      cleanPhone = '351' + cleanPhone;
    }
    
    return `https://wa.me/${cleanPhone}`;
  };

  // Check if a field key is a phone field
  const isPhoneField = (fieldKey: string): boolean => {
    const keyLower = fieldKey.toLowerCase();
    return ['phone', 'telefone', 'tel', 'mobile', 'telemovel', 'contacto', 'celular'].some(p => keyLower.includes(p));
  };

  const handleAddField = async () => {
    if (!configCampaignId || !newField.field_key || !newField.field_label) {
      toast({ title: t('leads.toast.fillCampaignAndField'), variant: "destructive" });
      return;
    }

    const { error } = await supabase
      .from("lead_field_definitions")
      .insert({
        campaign_id: configCampaignId,
        organization_id: activeCompanyId,
        field_key: newField.field_key.toLowerCase().replace(/\s+/g, '_'),
        field_label: newField.field_label,
        field_type: newField.field_type,
        is_required: newField.is_required,
        is_unique: newField.is_unique,
        contact_field_mapping: newField.contact_field_mapping || null,
        client_field_mapping: newField.client_field_mapping || null,
        sort_order: fieldDefs.length,
        created_by: scopeAnewUserId,
      });

    if (error) {
      toast({ title: t('leads.toast.fieldAddError'), description: error.message, variant: "destructive" });
    } else {
      toast({ title: t('leads.toast.fieldAdded') });
      setNewField({ field_key: "", field_label: "", field_type: "text", is_required: false, is_unique: false, contact_field_mapping: "", client_field_mapping: "" });
      loadFieldDefinitions(configCampaignId);
    }
  };

  const handleUpdateField = async () => {
    if (!editingField) return;

    const { error } = await supabase
      .from("lead_field_definitions")
      .update({
        field_label: editingField.field_label,
        field_type: editingField.field_type,
        is_required: editingField.is_required,
        is_unique: editingField.is_unique,
        contact_field_mapping: editingField.contact_field_mapping || null,
        client_field_mapping: editingField.client_field_mapping || null
      })
      .eq("id", editingField.id);

    if (error) {
      toast({ title: t('leads.toast.fieldUpdateError'), description: error.message, variant: "destructive" });
    } else {
      toast({ title: t('leads.toast.fieldUpdated') });
      setEditingField(null);
      loadFieldDefinitions(configCampaignId);
    }
  };

  const handleDeleteField = async (id: string) => {
    const { error } = await supabase
      .from("lead_field_definitions")
      .update({ is_active: false })
      .eq("id", id);

    if (error) {
      toast({ title: t('leads.toast.fieldDeleteError'), description: error.message, variant: "destructive" });
    } else {
      toast({ title: t('leads.toast.fieldDeleted') });
      loadFieldDefinitions(configCampaignId);
    }
  };

  // Auto-mapping aliases for common field names
  // A tabela de sinonimos que adivinhava campos (FIELD_ALIASES) e a
  // extractFieldsWithAutoMapping foram removidas: eram usadas SO pela conversao
  // em cliente, que deixou de recalcular a identidade da entidade. Ficam ainda
  // outras copias desta heuristica noutros pontos do ficheiro, para APRESENTACAO
  // -- essas nao escrevem nada.

  const openConversionDialog = (lead: Lead, type: 'client') => {
    setConversionLead(lead);
    setConversionType(type);
    setConversionCampaignId(lead.campaign_id || "");

    const cached = lead.entity_id ? getIdentity(lead.entity_id) : null;
    setConversionIdentity(cached);
    setShowConversionDialog(true);

    // A ficha pode ainda nao estar em cache (lead aberta por link directo, por
    // exemplo). Vale a pena ir busca-la: dizer "sem nome na ficha" por falta de
    // leitura seria a mesma mentira que adivinhar o nome pelo formulario.
    if (lead.entity_id && !cached) {
      const entityId = lead.entity_id;
      setConversionIdentityLoading(true);
      resolveEntities([entityId])
        .then(map => setConversionIdentity(map[entityId] || null))
        .finally(() => setConversionIdentityLoading(false));
    }
  };

  // Execute the actual conversion to client (converting to "contact" no longer
  // exists -- Contacts were merged into the Lead lifecycle, see the
  // 2026-07-15 contacts-to-leads merge).
  const executeConversion = async () => {
    if (!conversionLead || conversionLockRef.current) return;

    conversionLockRef.current = true;
    setIsConverting(true);
    try {
      await doConvertToClient(conversionLead, conversionCampaignId || null);
      setShowConversionDialog(false);
      setConversionLead(null);
    } finally {
      conversionLockRef.current = false;
      setIsConverting(false);
    }
  };

  const doConvertToClient = async (lead: Lead, selectedCampaignId: string | null) => {
    // Converter em cliente e dar um PAPEL a uma entidade que ja existe. Nao e
    // recalcular quem ela e.
    //
    // Ate 2026-09-02 este caminho reconstruia a identidade a partir dos
    // `field_values` da lead -- ou pelo `client_field_mapping` da campanha, ou
    // por uma tabela de sinonimos que adivinhava pelo nome da chave -- e
    // escrevia o resultado por cima de `anew_entities.first_name/last_name`.
    //
    // Tres razoes para sair:
    //   1. `anew_clients` nao tem nome, email nem telefone. O unico uso daqueles
    //      valores eram tres campos da ENTIDADE, que ja estavam la escritos
    //      correctamente pelo create-lead, com normalizacao e tudo.
    //   2. Escrevia por cima do que estava certo (`CASE WHEN o novo nao for
    //      nulo`, nao `CASE WHEN o actual estiver vazio`).
    //   3. O ramo do mapeamento era tudo-ou-nada: bastava UM campo mapeado para
    //      os outros serem ignorados em silencio, e lia de
    //      `lead_field_definitions` quando o mapeamento dos formularios vive em
    //      `form_fields`.
    //
    // O tipo de cliente continua a ser decidido -- mas pela entidade, que sabe
    // o que e, e nao por adivinhacao sobre os campos do formulario.

    const authUserId = scopeAuthUserId;
    if (!authUserId) throw new Error('Utilizador não autenticado');
    const convertedByUserId = scopeAnewUserId || authUserId;

    // Garantir link entidade↔org antes de tocar em anew_contacts / anew_clients / anew_entity_roles.
    if (lead.entity_id) {
      try {
        await ensureEntityOrgLink({
          entityId: lead.entity_id,
          organizationId: lead.organization_id,
          isPrimary: false,
        });
      } catch (linkErr: any) {
        console.error('[convertToClient] ensureEntityOrgLink failed', linkErr);
        toast({
          title: t('leads.toast.convertError'),
          description: `Não foi possível associar a entidade à organização: ${linkErr?.message || linkErr}`,
          variant: 'destructive',
        });
        return;
      }
    }

    // O tipo vem da entidade -- `anew_entities.type` -- e nao de haver ou nao um
    // campo chamado "empresa" no formulario.
    const entityIdentity = lead.entity_id ? getIdentity(lead.entity_id) : null;
    const clientType: "company" | "person" = clientTypeForEntity(entityIdentity?.type);
    const companyName = clientType === 'company'
      ? (entityIdentity?.display_name || null)
      : null;

    const rootOrgId = await resolveRootOrgId(lead.organization_id);
    const orgIdsToSync = Array.from(new Set([lead.organization_id, rootOrgId].filter(Boolean)));

    let sourceContactId: string | null = null;
    if (lead.entity_id) {
      const { data: contactRows, error: contactLookupError } = await supabase
        .from("anew_contacts")
        .select("id")
        .eq("entity_id", lead.entity_id)
        .eq("organization_id", lead.organization_id)
        .order("created_at", { ascending: true })
        .limit(1);

      if (contactLookupError) throw contactLookupError;
      sourceContactId = contactRows?.[0]?.id || null;
    }

    // Detect whether a client facet already existed for this entity/root-org,
    // purely to preserve the "reused vs newly created" toast copy below —
    // the actual reuse-or-create decision itself now happens inside the RPC.
    let clientAlreadyExisted = false;
    if (lead.entity_id) {
      const { data: existingClients, error: existingClientError } = await supabase
        .from("anew_clients")
        .select("id")
        .eq("entity_id", lead.entity_id)
        .eq("root_organization_id", rootOrgId)
        .order("created_at", { ascending: true })
        .limit(1);

      if (existingClientError) throw existingClientError;
      clientAlreadyExisted = !!existingClients?.[0]?.id;
    }

    const newCampaignId = selectedCampaignId && !lead.campaign_id ? selectedCampaignId : null;

    // So o que a RPC precisa para decidir o tipo de cliente. `first_name` e
    // `last_name` NAO vao de proposito: a RPC usa-os para escrever na entidade,
    // e a identidade da entidade nao se toca numa conversao.
    const clientDataForRpc = { company_name: companyName };

    let client: any = null;
    try {
      const { data, error: convertError } = await withAuditContext(supabase, convertedByUserId, async () =>
        await supabase.rpc("rpc_convert_lead_to_client", {
          p_lead_id: lead.id,
          p_client_data: clientDataForRpc,
          p_root_organization_id: rootOrgId,
          p_source_contact_id: sourceContactId,
          p_campaign_id: newCampaignId,
        })
      );

      if (convertError) {
        toast({ title: t('leads.toast.updateLeadError'), description: convertError.message, variant: "destructive" });
        return;
      }
      client = data;
    } catch (error: any) {
      toast({ title: t('leads.toast.updateLeadError'), description: error?.message || String(error), variant: "destructive" });
      return;
    }

    const clientId = client?.id ?? null;

    toast({ title: t('leads.toast.convertedToClient'), description: clientAlreadyExisted ? 'Cliente sincronizado sem duplicar registos.' : t('leads.toast.newClientCreated') });
    setShowDetails(false);
    loadLeads();
    loadStatusCounts();
  };

  const handleCreateDealFromLead = useCallback((lead: Lead) => {
    // Navigate to deals page with lead_id parameter to pre-fill the form
    navigate(`/deals?create_from_lead=${lead.id}`);
  }, [navigate]);

  // Ficha nova de Empresa: o RPC de criacao so grava o nome (o da empresa), por isso o tipo fixa-se
  // logo a seguir (rpc_set_entity_kind). Essa RPC exige permissao de edicao sobre a ficha: quem so
  // cria, ou atribui a lead a outro comercial, fica com a ficha com o nome certo mas tipo Pessoa.
  // Isso nao e um erro da criacao: avisa-se com clareza, sem toast de erro.
  const markNewEntityAsOrganization = async (entityId: string, company: string) => {
    const plan = planNameSave(
      { kind: "person", first: "", last: "", company: "" },
      { kind: "organization", first: "", last: "", company },
      "person",
    );
    const outcome = await runKindStep(supabase as any, entityId, plan);
    if (outcome.status === "missing") {
      toast({
        title: "Lead criada com o nome da empresa",
        description: "O tipo Empresa fica registado quando a base de dados for atualizada.",
      });
    } else if (outcome.status === "failed") {
      const err = outcome.error as { code?: string; message?: string } | null;
      const semPermissao = err?.code === "42501" || /permiss|privileg/i.test(err?.message ?? "");
      if (!semPermissao) captureFlowError(outcome.error, "lead-lifecycle");
      toast({
        title: "Lead criada com o nome da empresa",
        description: semPermissao
          ? "A ficha ficou com o nome da empresa, mas como Pessoa: registar o tipo Empresa exige permissão de edição. Quem a tiver pode escolher Empresa ao editar a lead."
          : "A ficha ficou com o nome da empresa, mas o tipo Empresa não ficou registado. Abra a lead, escolha Empresa e guarde para o corrigir.",
      });
    }
  };

  const handleCreateLead = async () => {
    if (!activeCompanyId) {
      toast({ title: t('leads.toast.createError'), description: 'Sem organização ativa', variant: "destructive" });
      return;
    }
    // Merge base + extra campaign fields for validation. Os campos base que a
    // campanha cobre não são desenhados no diálogo, por isso também não entram
    // na validação — exigi-los obrigaria a preencher uma caixa invisível.
    const visibleBaseFieldDefs = createLeadFieldDefs.filter(
      baseField => !isBaseFieldCoveredByCampaignFields(baseField.field_key, extraCampaignFieldDefs)
    );
    const baseAndExtraDefs = [...visibleBaseFieldDefs, ...extraCampaignFieldDefs];
    // Empresa precisa sempre de um campo onde viva o nome da empresa.
    const allFieldDefs = createKind === "organization" && !baseAndExtraDefs.some(isLeadCompanyField)
      ? [...baseAndExtraDefs, { field_key: "company_name", field_type: "text", contact_field_mapping: "company_name" } as any]
      : baseAndExtraDefs;
    // Descarta os valores dos campos base que a campanha já cobre. O diálogo
    // esconde-os quando a campanha é escolhida, mas o que a pessoa (ou o
    // preenchimento automático do browser) escreveu ANTES dessa escolha ficava
    // em memória e era gravado na mesma — foi assim que uma lead ficou com o
    // email/telefone de outra cliente ao lado do po_email/po_telefone certos.
    // A partir daqui trabalha-se só com leadValues, nunca com newLeadValues.
    const leadValuesAll = stripCampaignCoveredBaseValues(newLeadValues, createLeadFieldDefs, extraCampaignFieldDefs);
    // Empresa: nome e apelido estao escondidos e nao se gravam (nunca ficam o nome da empresa e o de uma pessoa).
    // Empresa: nome e apelido nao se gravam. Pessoa: nao ha campo de empresa (o nome da empresa so se
    // escreve escolhendo Empresa), por isso tambem nao se grava nenhum valor de empresa.
    const hiddenForKind = (d: any) => (createKind === "organization" ? isLeadPersonNameField(d) : isLeadCompanyField(d));
    const leadValues = Object.fromEntries(
      Object.entries(leadValuesAll).filter(([key]) => !allFieldDefs.some((d: any) => d.field_key === key && hiddenForKind(d))),
    );
    if (createKind === "organization" && !resolveLeadNames(allFieldDefs as any[], leadValues, "organization").company) {
      toast({ title: t('leads.toast.missingRequiredFields'), description: "Indique o nome da empresa", variant: "destructive" });
      return;
    }
    // "Required" means valid, not merely non-empty: a lone "-" used to satisfy
    // every required text field, producing leads with po_codigo_postal = "-".
    const defsToValidate = allFieldDefs.filter((d: any) => !hiddenForKind(d));
    const fieldErrors = validateLeadFieldValues(defsToValidate as any, leadValues);

    if (fieldErrors.length > 0) {
      toast({
        title: t('leads.toast.missingRequiredFields'),
        description: fieldErrors.map(e => e.message).join(", "),
        variant: "destructive",
      });
      return;
    }

    setCreatingLead(true);

    // Use already-resolved user IDs from usePermissionScope (no extra auth calls)
    const authUserId = scopeAuthUserId;
    const anewUserId = scopeAnewUserId;
    if (!authUserId) {
      toast({ title: t('leads.toast.createError'), description: 'Utilizador não autenticado', variant: "destructive" });
      setCreatingLead(false);
      return;
    }
    const createdByResolved = anewUserId || authUserId;
    const resolvedRootOrgId = activeCompanyId ? await resolveRootOrgId(activeCompanyId) : activeCompanyId;

    // ─── Compensable-state tracking (best-effort frontend rollback) ───
    type CompensableTable = "anew_leads" | "anew_entities" | "anew_entity_emails" | "anew_entity_phones";
    type CreatedRecord = { table: CompensableTable; id: string };
    const createdIds: CreatedRecord[] = [];
    let entityCreatedHere = false;
    let dbCommitted = false;

    const runCleanup = async (err: unknown) => {
      if (dbCommitted) {
        console.error("[runCleanup] called after commit — refusing to delete");
        return;
      }
      const failures: Array<{ what: string; reason: string }> = [];
      for (const rec of [...createdIds].reverse()) {
        try {
          const { error } = await supabase.from(rec.table).delete().eq("id", rec.id);
          if (error) failures.push({ what: `${rec.table}:${rec.id}`, reason: error.message });
        } catch (e: unknown) {
          failures.push({ what: `${rec.table}:${rec.id}`, reason: e instanceof Error ? e.message : String(e) });
        }
      }
      if (failures.length > 0) {
        console.error("[rollback] partial failure", failures);
        toast({
          title: "Erro ao criar lead — limpeza incompleta",
          description: `Não foi possível reverter ${failures.length} registo(s). Contacte o suporte.`,
          variant: "destructive",
        });
      } else if (err) {
        const description = await getFriendlyErrorMessage(err);
        toast({ title: t('leads.toast.createError'), description, variant: "destructive" });
      }
      // err===null (interrupção por duplicados): sem toast — o dialog comunica.
    };

    // Captured outside the inner try so post-commit can use them.
    let entityIdForPostCommit: string | null = null;
    let newLeadIdForPostCommit: string | null = null;
    let cleanFieldValuesForPostCommit: Record<string, any> = {};
    let assignedToForPostCommit: string | null = null;
    let selectedLeadSourceNameForPostCommit = "manual";
    let coherenceWarningForPostCommit: { storedName: string | null; storedEmail: string | null; storedPhone: string | null; matched: string[] } | null = null;
    let entityRenamePayloadForPostCommit: Record<string, any> | null = null;
    let companyForPostCommit = "";
    let entityReusedForPostCommit = false;

    try {
      try {
        // --- Extract contact data from field_values using field definitions ---
        // Nome da ficha: nome + apelido. O campo da empresa nao entra no nome.
        const resolvedNames = resolveLeadNames(allFieldDefs as any[], leadValues, createKind);
        companyForPostCommit = resolvedNames.company;
        let displayName = resolvedNames.displayName;
        let emailValue = '';
        let phoneValue = '';
        let vatValue = '';

        for (const fieldDef of allFieldDefs) {
          const val = leadValues[fieldDef.field_key];
          if (!val) continue;

          const mapping = (fieldDef as any).contact_field_mapping;
          const key = fieldDef.field_key.toLowerCase();
          const fType = fieldDef.field_type;

          // Email detection
          if (mapping === 'email' || fType === 'email' || key.includes('email')) {
            emailValue = String(val);
          }
          // Phone detection
          if (mapping === 'phone' || fType === 'phone' || key.includes('phone') || key.includes('telefone') || key.includes('telemovel')) {
            phoneValue = String(val);
          }
          // VAT detection
          if (mapping === 'vat' || key.includes('vat') || key.includes('nif')) {
            vatValue = String(val);
          }
          // Address fields are intentionally NOT collected here: the address is
          // persisted post-commit by syncEntityPrimaryAddressFromLead(), which
          // reads them straight from field_values.
        }

        emailValue = emailValue.trim().toLowerCase();
        phoneValue = phoneValue.trim();
        vatValue = vatValue.trim().toUpperCase();

        if (!displayName) {
          displayName = emailValue || phoneValue || 'Lead sem nome';
        }

        // --- 1. Resolve or create entity (deduplication by email/phone/vat) ---
        let entityId: string | null = null;
        let entityWasResolved = false;
        // Only a FULL identity match justifies renaming the reused entity below —
        // a partial match (e.g. matched only on email, name differs) means this
        // may be a different real-world person sharing an identifier, and must
        // never have its name silently overwritten.
        let entityFullMatch = false;
        let coherenceWarning: { storedName: string | null; storedEmail: string | null; storedPhone: string | null; matched: string[] } | null = null;

        if (emailValue || phoneValue || vatValue) {
          const candidate = await resolveEntityByIdentity({
            email: emailValue || null,
            phone: phoneValue || null,
            vat: vatValue || null,
            organizationId: activeCompanyId!,
          });
          if (candidate) {
            const coherence = await validateEntityCoherence(candidate, {
              name: displayName || null,
              email: emailValue || null,
              phone: phoneValue || null,
              vat: vatValue || null,
            });
            if (coherence.level === 'full') {
              entityId = candidate;
              entityWasResolved = true;
              entityFullMatch = true;
            } else if (coherence.level === 'partial' && coherence.phoneOnlyMatch) {
              // Phone is a weak signal (shared/reused far more than email or
              // VAT) — never auto-merge on phone alone, same policy HubSpot
              // uses for phone-based "potential duplicates".
              console.warn('[lead-create] Entity match rejected (phone-only signal, not strong enough to auto-reuse)', {
                rejectedEntityId: candidate,
                submitted: { name: displayName, email: emailValue, phone: phoneValue, vat: vatValue },
                stored: coherence.storedIdentity,
              });
            } else if (coherence.level === 'partial') {
              entityId = candidate;
              entityWasResolved = true;
              const matched: string[] = [];
              if (coherence.matches.email) matched.push('email');
              if (coherence.matches.phone) matched.push('telefone');
              if (coherence.matches.vat) matched.push('NIF');
              if (coherence.matches.name) matched.push('nome');
              coherenceWarning = {
                storedName: coherence.storedIdentity.name,
                storedEmail: coherence.storedIdentity.email,
                storedPhone: coherence.storedIdentity.phone,
                matched,
              };
              console.warn('[lead-create] Partial entity coherence — reusing with warning', {
                candidate, matched, stored: coherence.storedIdentity,
              });
            } else {
              console.warn('[lead-create] Entity match rejected (no coherence)', {
                rejectedEntityId: candidate,
                submitted: { name: displayName, email: emailValue, phone: phoneValue, vat: vatValue },
                stored: coherence.storedIdentity,
              });
            }
          }
        }

        // L2 — Dedup by display_name BEFORE creating the entity when no identifier.
        if (!entityId && !emailValue && !phoneValue && !vatValue) {
          const preCheck = await checkNameDuplicatesBeforeInsert(
            displayName,
            activeCompanyId!,
            {
              searchEntitiesByName: async (name, limit) => {
                const { data } = await supabase
                  .from("anew_entities")
                  .select("id")
                  .ilike("display_name", name)
                  .limit(limit);
                return (data || []) as Array<{ id: string }>;
              },
              findLeadsByEntityIds: async (ids, orgId) => {
                const { data } = await (supabase as any)
                  .from("anew_leads")
                  .select("id, status, entity_id, created_at, campaign_id, assigned_to, field_values, campaigns:campaigns!anew_leads_campaign_id_fkey(name), assigned_user:anew_users!anew_leads_assigned_to_fkey(name)")
                  .in("entity_id", ids)
                  .eq("organization_id", orgId)
                  .not("status", "in", '("converted","lost","rejected")')
                  .order("created_at", { ascending: false });
                return data || [];
              },
              // Contacts were merged into leads (Fase 1 migration, 2026-07-15):
              // every anew_contacts row already has a mirrored anew_leads row
              // for the same entity_id, and nothing creates new contact rows
              // anymore. Querying anew_contacts here only re-surfaces the
              // same person as a second, redundant "Contacto" match next to
              // the "Lead" match the query above already finds.
              findContactsByEntityIds: async () => [],
              findClientsByEntityIds: async (ids, orgId) => {
                const { data } = await supabase
                  .from("anew_clients")
                  .select("id, entity_id, status, created_at, assigned_to")
                  .in("entity_id", ids)
                  .eq("organization_id", orgId)
                  .not("status", "eq", "inactive");
                return data || [];
              },
            },
          );

          if (preCheck.hasDuplicates) {
            // Open dialog WITHOUT having created any entity — nothing to clean up.
            const allRawMatches = [
              ...preCheck.leads.map((el: any) => ({ ...el, _type: "lead" as const })),
              ...preCheck.clients.map((ec: any) => ({ ...ec, _type: "client" as const })),
            ];
            const matchEntityIds = [...new Set(allRawMatches.map((m: any) => m.entity_id).filter(Boolean))];
            const entityIdentityMap = new Map<string, { displayName: string; email: string | null; phone: string | null }>();
            if (matchEntityIds.length > 0) {
              const [entitiesRes, emailsRes, phonesRes] = await Promise.all([
                supabase.from("anew_entities").select("id, display_name").in("id", matchEntityIds),
                supabase.from("anew_entity_emails").select("entity_id, email").in("entity_id", matchEntityIds).eq("is_primary", true),
                supabase.from("anew_entity_phones").select("entity_id, phone_number").in("entity_id", matchEntityIds).eq("is_primary", true),
              ]);
              for (const eid of matchEntityIds) {
                const ent = (entitiesRes.data || []).find((e: any) => e.id === eid);
                const em = (emailsRes.data || []).find((e: any) => e.entity_id === eid);
                const ph = (phonesRes.data || []).find((p: any) => p.entity_id === eid);
                entityIdentityMap.set(eid, {
                  displayName: ent?.display_name || displayName,
                  email: em?.email || null,
                  phone: ph?.phone_number || null,
                });
              }
            }
            const sameOrgMatchFields = await fetchSameOrgMatchFields({
              orgId: activeCompanyId!, email: emailValue, phone: phoneValue, vat: vatValue,
            });
            const sameOrgFieldSets = await fetchSameOrgFieldsByEntity({
              orgId: activeCompanyId!, email: emailValue, phone: phoneValue, vat: vatValue,
            });
            const allMatches: import("@/components/shared/DuplicateEntityDialog").DuplicateMatch[] = allRawMatches.map((m: any) => {
              const identity = entityIdentityMap.get(m.entity_id) || { displayName, email: null, phone: null };
              return {
                id: m.id,
                entityId: m.entity_id,
                displayName: identity.displayName,
                email: identity.email,
                phone: identity.phone,
                status: m.status,
                type: m._type,
                createdAt: m.created_at,
                campaignName: m.campaigns?.name || null,
                assignedToName: m.assigned_user?.name || null,
                matchField: sameOrgMatchFields.get(m.entity_id),
                matchFields: sameOrgFieldSets.get(m.entity_id),
              };
            });
            const localEntityIds = [...new Set(allMatches.map((m) => m.entityId).filter(Boolean))];
            const groupMatches = await fetchGroupDuplicateMatches({
              orgId: activeCompanyId!, email: emailValue, phone: phoneValue, vat: vatValue,
              excludeEntityIds: localEntityIds,
            });

            if (groupMatches.length > 0) allMatches.push(...groupMatches);
            setDuplicateMatches(allMatches);
            setPendingLeadData({
              entityId: null,
              fieldValues: leadValues,
              assignedTo: leadValues._assigned_to || null,
              resolvedRootOrgId,
              createdBy: createdByResolved,
              displayName,
              emailValue,
              phoneValue,
              allFieldDefs,
              kind: createKind,
            });
            setDuplicateDialogOpen(true);
            return; // No writes — no cleanup
          }
        }

        if (!entityId) {
          // Nome e apelido vem da pessoa, nunca da empresa.
          const firstName = resolvedNames.firstName;
          const lastName = resolvedNames.lastName;

          const { data: createdEntityId, error: entityError } = await (supabase as any)
            .rpc("create_lead_entity_for_org", {
              p_organization_id: activeCompanyId,
              p_display_name: displayName.trim(),
              p_first_name: firstName,
              p_last_name: lastName,
            });

          if (entityError) {
            console.error('Error creating entity:', entityError);

            // 42501 fallback — try to resolve and REUSE an existing entity.
            // The entity was NOT created here — never push to createdIds.
            if (entityError.code === '42501' && (emailValue || phoneValue || vatValue)) {
              const fallbackEntityId = await resolveEntityByIdentity({
                email: emailValue || null,
                phone: phoneValue || null,
                vat: vatValue || null,
                organizationId: activeCompanyId!,
              });

              if (fallbackEntityId) {
                const coherence = await validateEntityCoherence(fallbackEntityId, {
                  name: displayName || null,
                  email: emailValue || null,
                  phone: phoneValue || null,
                  vat: vatValue || null,
                });
                if (coherence.level === 'none') {
                  console.error('[lead-create] Fallback entity rejected (no coherence)', {
                    rejectedEntityId: fallbackEntityId, stored: coherence.storedIdentity,
                  });
                  throw new Error('Não foi possível criar uma nova entidade e a existente não corresponde aos dados submetidos.');
                }
                entityId = fallbackEntityId;
                entityWasResolved = true;
              } else {
                throw entityError;
              }
            } else {
              throw entityError;
            }
          } else {
            entityId = createdEntityId as string;
            entityCreatedHere = true;
            createdIds.push({ table: "anew_entities", id: entityId });
          }
        }

        if (!entityId) {
          throw new Error('Não foi possível associar ou criar a entidade do lead');
        }

        // Local idempotent org link — is_primary only when WE created the entity here.
        // CASCADE on anew_entity_org_links handles cleanup if entity is deleted by rollback.
        try {
          await ensureEntityOrgLink({
            entityId,
            organizationId: activeCompanyId!,
            isPrimary: !entityWasResolved,
          });
        } catch (linkErr) {
          console.warn('[org-link] non-fatal failure', linkErr);
          captureFlowError(linkErr, "lead-lifecycle");
        }

        // --- DUPLICATE CHECK: existing leads/contacts/clients with same entity in same org ---
        const entityIdForCheck = entityId;
        const entityIdQueries = Promise.all([
          (supabase as any)
            .from("anew_leads")
            .select("id, status, entity_id, created_at, campaign_id, assigned_to, field_values, campaigns:campaigns!anew_leads_campaign_id_fkey(name), assigned_user:anew_users!anew_leads_assigned_to_fkey(name)")
            .eq("entity_id", entityIdForCheck)
            .eq("organization_id", activeCompanyId)
            .not("status", "in", '("converted","lost","rejected")')
            .order("created_at", { ascending: false }),
          supabase
            .from("anew_clients")
            .select("id, entity_id, status, created_at, assigned_to")
            .eq("entity_id", entityIdForCheck)
            .eq("organization_id", activeCompanyId)
            .not("status", "eq", "inactive"),
        ]);

        const nameNormalized = displayName.trim().toLowerCase();
        const nameBasedQuery = (nameNormalized && nameNormalized !== 'lead sem nome')
          ? supabase
              .from("anew_entities")
              .select("id, display_name, first_name, last_name")
              .ilike("display_name", nameNormalized)
              .neq("id", entityIdForCheck)
              .limit(20)
          : Promise.resolve({ data: [] as any[] });

        const [entityIdResults, nameEntities] = await Promise.all([entityIdQueries, nameBasedQuery]);
        const [{ data: existingLeads }, { data: existingClients }] = entityIdResults;

        let nameMatchedLeads: any[] = [];
        let nameMatchedClients: any[] = [];

        if (!(existingLeads?.length || existingClients?.length)) {
          const nameEntityIds = ((nameEntities as any)?.data || []).map((e: any) => e.id).filter(Boolean);
          if (nameEntityIds.length > 0) {
            const [nlRes, nclRes] = await Promise.all([
              (supabase as any)
                .from("anew_leads")
                .select("id, status, entity_id, created_at, campaign_id, assigned_to, field_values, campaigns:campaigns!anew_leads_campaign_id_fkey(name), assigned_user:anew_users!anew_leads_assigned_to_fkey(name)")
                .in("entity_id", nameEntityIds)
                .eq("organization_id", activeCompanyId)
                .not("status", "in", '("converted","lost","rejected")')
                .order("created_at", { ascending: false }),
              supabase
                .from("anew_clients")
                .select("id, entity_id, status, created_at, assigned_to")
                .in("entity_id", nameEntityIds)
                .eq("organization_id", activeCompanyId)
                .not("status", "eq", "inactive"),
            ]);
            nameMatchedLeads = nlRes.data || [];
            nameMatchedClients = nclRes.data || [];
          }
        }

        const allRawMatches = [
          ...(existingLeads || []).map((el: any) => ({ ...el, _type: "lead" as const })),
          ...(existingClients || []).map((ec: any) => ({ ...ec, _type: "client" as const })),
          ...nameMatchedLeads.map((el: any) => ({ ...el, _type: "lead" as const })),
          ...nameMatchedClients.map((ec: any) => ({ ...ec, _type: "client" as const })),
        ];

        const matchEntityIds = [...new Set(allRawMatches.map((m: any) => m.entity_id).filter(Boolean))];
        const entityIdentityMap = new Map<string, { displayName: string; email: string | null; phone: string | null }>();

        if (matchEntityIds.length > 0) {
          const [entitiesRes, emailsRes, phonesRes] = await Promise.all([
            supabase.from("anew_entities").select("id, display_name").in("id", matchEntityIds),
            supabase.from("anew_entity_emails").select("entity_id, email").in("entity_id", matchEntityIds).eq("is_primary", true),
            supabase.from("anew_entity_phones").select("entity_id, phone_number").in("entity_id", matchEntityIds).eq("is_primary", true),
          ]);
          for (const eid of matchEntityIds) {
            const ent = (entitiesRes.data || []).find((e: any) => e.id === eid);
            const em = (emailsRes.data || []).find((e: any) => e.entity_id === eid);
            const ph = (phonesRes.data || []).find((p: any) => p.entity_id === eid);
            entityIdentityMap.set(eid, {
              displayName: ent?.display_name || displayName,
              email: em?.email || null,
              phone: ph?.phone_number || null,
            });
          }
        }

        // Single Edge Function round-trip shared by the 3 lookups below (they
        // used to each call findEntityMatches independently with the exact
        // same params, tripling network latency for no extra verification).
        const orgEntityMatchesForCheck = await findEntityMatches({
          orgId: activeCompanyId!, email: emailValue || null, phone: phoneValue || null, nif: vatValue || null,
        }).catch((err) => {
          console.warn("[duplicate-check] findEntityMatches failed (non-fatal)", err);
          captureFlowError(err, "lead-lifecycle");
          return [] as Awaited<ReturnType<typeof findEntityMatches>>;
        });

        const sameOrgMatchFields2 = await fetchSameOrgMatchFields({
          orgId: activeCompanyId!, email: emailValue, phone: phoneValue, vat: vatValue, matches: orgEntityMatchesForCheck,
        });
        const sameOrgFieldSets2 = await fetchSameOrgFieldsByEntity({
          orgId: activeCompanyId!, email: emailValue, phone: phoneValue, vat: vatValue, matches: orgEntityMatchesForCheck,
        });
        const allMatches: import("@/components/shared/DuplicateEntityDialog").DuplicateMatch[] = allRawMatches.map((m: any) => {
          const identity = entityIdentityMap.get(m.entity_id) || { displayName, email: emailValue || null, phone: phoneValue || null };
          return {
            id: m.id,
            entityId: m.entity_id,
            displayName: identity.displayName,
            email: identity.email,
            phone: identity.phone,
            status: m.status,
            type: m._type,
            createdAt: m.created_at,
            campaignName: m.campaigns?.name || null,
            assignedToName: m.assigned_user?.name || null,
            matchField: sameOrgMatchFields2.get(m.entity_id),
            matchFields: sameOrgFieldSets2.get(m.entity_id),
          };
        });

        const localEntityIdsInScope = [...new Set(allMatches.map((m) => m.entityId).filter(Boolean))];
        const groupMatches = await fetchGroupDuplicateMatches({
          orgId: activeCompanyId!, email: emailValue, phone: phoneValue, vat: vatValue,
          excludeEntityIds: localEntityIdsInScope, matches: orgEntityMatchesForCheck,
        });
        if (groupMatches.length > 0) allMatches.push(...groupMatches);

        if (allMatches.length > 0) {
          // Interrupção por duplicados depois de já existirem escritas (entidade
          // criada agora ou link). Limpar antes de abrir o dialog.
          if (createdIds.length > 0) {
            await runCleanup(null);
          }
          setDuplicateMatches(allMatches);
          setPendingLeadData({
            entityId,
            fieldValues: leadValues,
            assignedTo: leadValues._assigned_to || null,
            resolvedRootOrgId,
            createdBy: createdByResolved,
            displayName,
            emailValue,
            phoneValue,
            allFieldDefs,
            kind: createKind,
          });
          setDuplicateDialogOpen(true);
          return;
        }

        // ─── Critical writes: single atomic RPC (email + phone + lead + role) ───
        const assignedTo = leadValues._assigned_to || null;
        const { _assigned_to, ...cleanFieldValues } = leadValues;
        const resolvedSourceName = (createLeadSourceId && createLeadSourceId !== "none")
          ? (leadSources.find(s => s.id === createLeadSourceId)?.name || "manual")
          : "manual";
        const resolvedSourceId = (createLeadSourceId && createLeadSourceId !== "none") ? createLeadSourceId : null;

        const newLead = await assertNoSupabaseError(
          supabase.rpc("rpc_create_lead_manual", {
            p_organization_id: activeCompanyId,
            p_root_organization_id: resolvedRootOrgId,
            p_entity_id: entityId,
            p_entity_created_here: entityCreatedHere,
            p_field_values: cleanFieldValues,
            p_email: emailValue || null,
            p_phone: phoneValue || null,
            p_source: resolvedSourceName,
            p_source_id: resolvedSourceId,
            p_campaign_id: createLeadCampaignId || null,
            p_assigned_to: assignedTo,
          }),
          "create lead (manual)",
        );
        if (newLead?.id) createdIds.push({ table: "anew_leads", id: newLead.id });
        dbCommitted = true;

        // Capture for post-commit
        entityIdForPostCommit = entityId;
        newLeadIdForPostCommit = newLead?.id || null;
        cleanFieldValuesForPostCommit = cleanFieldValues;
        assignedToForPostCommit = assignedTo;
        selectedLeadSourceNameForPostCommit = resolvedSourceName;
        coherenceWarningForPostCommit = coherenceWarning;
        entityReusedForPostCommit = entityWasResolved;

        if (entityWasResolved && entityFullMatch) {
          // Build rename payload — only for a FULLY-matched reused entity
          // (post-commit best-effort). A partial match must never trigger a
          // rename: it may be a different real-world person who happens to
          // share one identifier (email/phone/VAT), and silently overwriting
          // their existing name would corrupt shared entity data.
          const nameUpdate: Record<string, any> = { display_name: displayName.trim() };
          for (const fd of allFieldDefs) {
            const m = (fd as any).contact_field_mapping;
            if (m === 'first_name' && leadValues[fd.field_key]) nameUpdate.first_name = String(leadValues[fd.field_key]);
            if (m === 'last_name' && leadValues[fd.field_key]) nameUpdate.last_name = String(leadValues[fd.field_key]);
          }
          entityRenamePayloadForPostCommit = nameUpdate;
        }
      } catch (err: unknown) {
        console.error('Lead creation error:', err);
        if (createdIds.length === 0) {
          const description = await getFriendlyErrorMessage(err);
          toast({ title: t('leads.toast.createError'), description, variant: "destructive" });
        } else {
          await runCleanup(err);
        }
        return;
      }

      // ─── POST-COMMIT (isolated; failures here never trigger rollback) ───
      if (!entityIdForPostCommit) return;

      try {
        const addr = await syncEntityPrimaryAddressFromLead({
          supabase,
          entityId: entityIdForPostCommit,
          organizationId: activeCompanyId,
          fieldValues: leadValues,
          actorId: createdByResolved,
          allowOverwriteValid: false,
        });
        if (addr.decision === "error") {
          console.warn("[post-commit] address sync failed", addr.reason);
          captureFlowError(new Error(addr.reason ?? "post-commit address sync failed"), "lead-lifecycle");
          toast({
            title: t('leads.toast.addressSyncFailed'),
            description: addr.reason ?? undefined,
          });
        }
      } catch (e) {
        console.warn("[post-commit] address sync threw", e);
        captureFlowError(e, "lead-lifecycle");
        const description = await getFriendlyErrorMessage(e);
        toast({
          title: t('leads.toast.addressSyncFailed'),
          description,
        });
      }

      if (createKind === "organization" && entityCreatedHere && companyForPostCommit) {
        await markNewEntityAsOrganization(entityIdForPostCommit, companyForPostCommit);
      }

      if (entityRenamePayloadForPostCommit && entityReusedForPostCommit) {
        try {
          // Fill-in-missing-only, same convention as syncEntityPrimaryAddressFromLead's
          // allowOverwriteValid:false above — never overwrite a name field the
          // reused entity already has, even on a full identity match.
          const { data: currentEntity, error: fetchErr } = await (supabase
            .from("anew_entities") as any)
            .select("first_name, last_name, display_name")
            .eq("id", entityIdForPostCommit)
            .maybeSingle();
          if (fetchErr) {
            console.warn("[post-commit] entity rename: fetch current name failed", fetchErr.message);
            captureFlowError(fetchErr, "lead-lifecycle");
          } else {
            const safeUpdate: Record<string, any> = {};
            if (!currentEntity?.first_name && entityRenamePayloadForPostCommit.first_name) {
              safeUpdate.first_name = entityRenamePayloadForPostCommit.first_name;
            }
            if (!currentEntity?.last_name && entityRenamePayloadForPostCommit.last_name) {
              safeUpdate.last_name = entityRenamePayloadForPostCommit.last_name;
            }
            if (!currentEntity?.display_name && entityRenamePayloadForPostCommit.display_name) {
              safeUpdate.display_name = entityRenamePayloadForPostCommit.display_name;
            }
            if (Object.keys(safeUpdate).length > 0) {
              const { error } = await (supabase.from("anew_entities") as any)
                .update(safeUpdate)
                .eq("id", entityIdForPostCommit);
              if (error) {
                console.warn("[post-commit] entity rename failed", error.message);
                captureFlowError(error, "lead-lifecycle");
              }
            }
          }
        } catch (e) {
          console.warn("[post-commit] entity rename threw", e);
          captureFlowError(e, "lead-lifecycle");
        }
      }

      toast({ title: t('leads.toast.createSuccess') });
      if (coherenceWarningForPostCommit) {
        toast({
          title: '⚠️ Lead associado a entidade existente',
          description: `Apenas ${coherenceWarningForPostCommit.matched.join(' e ')} corresponde${coherenceWarningForPostCommit.matched.length === 1 ? '' : 'm'} à entidade "${coherenceWarningForPostCommit.storedName || 'sem nome'}". Verifica se é a mesma pessoa.`,
          duration: 8000,
        });
      }
      setShowCreateLead(false);
      setNewLeadValues({});
      setCreateLeadCampaignId("");
      setCreateLeadSourceId("");
      if (newLeadIdForPostCommit) {
        // A linha nova so mostrava o nome das respostas do formulario («Rui»)
        // ate recarregar: a ficha da pessoa nao estava na cache de identidades.
        // Larga-se a entrada antiga (ficha reutilizada ou renomeada) e le-se de novo.
        await refreshEntityIdentityNow(entityIdForPostCommit);
        acrescentarLeadEmCache({
          id: newLeadIdForPostCommit!,
          organization_id: activeCompanyId!,
          campaign_id: createLeadCampaignId || null,
          field_values: cleanFieldValuesForPostCommit,
          status: 'new',
          source: selectedLeadSourceNameForPostCommit,
          notes: null,
          tags: null,
          created_at: new Date().toISOString(),
          created_by: createdByResolved,
          converted_to_contact_id: null,
          converted_at: null,
          assigned_to: assignedToForPostCommit,
          entity_id: entityIdForPostCommit,
        } as Lead);
      }
      await loadStatusCounts();
    } finally {
      setCreatingLead(false);
    }
  };


  // Handle "Create anyway" from duplicate dialog — create a BRAND NEW entity
  // (the user is consciously rejecting the deduplication) and insert the lead
  // anchored to it. Never reuse pendingLeadData.entityId here, otherwise the
  // new lead would silently share an entity with the duplicates the user just
  // declined.
  const handleDuplicateCreateAnyway = async (reuseEntityIdArg?: string) => {
    if (!pendingLeadData) return;
    if (!activeCompanyId) {
      toast({ title: t('leads.toast.createError'), description: 'Sem organização ativa', variant: "destructive" });
      return;
    }
    // Guard: when wired directly to an onClick handler, React passes the
    // MouseEvent as the first argument. Only accept plain string ids; anything
    // else (event objects, etc.) is treated as "no reuse" to avoid sending a
    // circular structure to Supabase.
    const reuseEntityId = typeof reuseEntityIdArg === 'string' ? reuseEntityIdArg : undefined;

    // Pre-write DB revalidation (strict mode). Re-checks the strong-field
    // duplicates in BD right before writing — protects against stale matches
    // in the UI snapshot and against another user creating a duplicate
    // between dialog open and click. Does NOT close the race vs the INSERTs.
    if (pendingLeadData && activeCompanyId && !reuseEntityId) {
      try {
        const revalidation = await revalidateStrongDuplicatesBeforeWrite({
          orgId: activeCompanyId,
          email: pendingLeadData.emailValue || null,
          phone: pendingLeadData.phoneValue || null,
          vat: null,
        });
        if (revalidation.shouldBlock) {
          toast({
            title: "Duplicado confirmado",
            description: "Esta lead passou a colidir com outro registo nesta organização. Recarregue para ver os duplicados.",
            variant: "destructive",
          });
          setDuplicateMatches(revalidation.matches);
          setDuplicateDialogOpen(true);
          return;
        }
      } catch (revErr) {
        console.warn('[create-anyway] pre-write revalidation failed (non-fatal)', revErr);
        captureFlowError(revErr, "lead-lifecycle");
      }
    }

    setDuplicateDialogOpen(false);
    setCreatingLead(true);
    const {
      fieldValues, assignedTo, resolvedRootOrgId, createdBy,
      displayName, emailValue, phoneValue, allFieldDefs,
    } = pendingLeadData;
    const anywayKind: EntityKind = pendingLeadData.kind ?? "person";
    const anywayNames = resolveLeadNames(allFieldDefs as any[], fieldValues, anywayKind);

    // Cleanup tracking
    type CompensableTable = "anew_leads" | "anew_entities" | "anew_entity_emails" | "anew_entity_phones";
    type CreatedRecord = { table: CompensableTable; id: string };
    const createdIds: CreatedRecord[] = [];
    let entityCreatedHere = false;
    let dbCommitted = false;

    const runCleanup = async (err: unknown) => {
      if (dbCommitted) {
        console.error("[runCleanup/create-anyway] called after commit — refusing to delete");
        return;
      }
      const failures: Array<{ what: string; reason: string }> = [];
      for (const rec of [...createdIds].reverse()) {
        try {
          const { error } = await supabase.from(rec.table).delete().eq("id", rec.id);
          if (error) failures.push({ what: `${rec.table}:${rec.id}`, reason: error.message });
        } catch (e: unknown) {
          failures.push({ what: `${rec.table}:${rec.id}`, reason: e instanceof Error ? e.message : String(e) });
        }
      }
      if (failures.length > 0) {
        console.error("[rollback/create-anyway] partial failure", failures);
        toast({
          title: "Erro ao criar lead — limpeza incompleta",
          description: `Não foi possível reverter ${failures.length} registo(s). Contacte o suporte.`,
          variant: "destructive",
        });
      } else if (err) {
        const description = await getFriendlyErrorMessage(err);
        toast({ title: t('leads.toast.createError'), description, variant: "destructive" });
      }
    };

    let entityIdForPostCommit: string | null = null;
    let newLeadIdForPostCommit: string | null = null;
    let cleanFieldValuesForPostCommit: Record<string, any> = {};

    try {
      try {
        let entityId: string;
        if (reuseEntityId) {
          entityId = reuseEntityId;
          // Entidade reutilizada — NUNCA entra em createdIds.
        } else {
          // Nome e apelido vem da pessoa, nunca da empresa (o displayName
          // pode ser so a empresa, e partir uma firma em nome/apelido estraga-a).
          const { firstName, lastName } = anywayNames;

          const { data: newEntityId, error: entityError } = await (supabase as any)
            .rpc("create_lead_entity_for_org", {
              p_organization_id: activeCompanyId,
              p_display_name: (displayName || '').trim() || 'Lead sem nome',
              p_first_name: firstName,
              p_last_name: lastName,
            });
          if (entityError) throw entityError;
          entityId = newEntityId as string;
          entityCreatedHere = true;
          createdIds.push({ table: "anew_entities", id: entityId });

          try {
            await ensureEntityOrgLink({
              entityId,
              organizationId: activeCompanyId!,
              isPrimary: true,
            });
          } catch (linkErr) {
            console.warn('[org-link/create-anyway] non-fatal failure', linkErr);
            captureFlowError(linkErr, "lead-lifecycle");
          }
        }

        // ─── Critical writes: single atomic RPC (email + phone + lead + role) ───
        const { _assigned_to, ...cleanFieldValues } = fieldValues;
        const resolvedSourceName = (createLeadSourceId && createLeadSourceId !== "none")
          ? (leadSources.find(s => s.id === createLeadSourceId)?.name || "manual")
          : "manual";
        const resolvedSourceId = (createLeadSourceId && createLeadSourceId !== "none") ? createLeadSourceId : null;

        const newLead = await assertNoSupabaseError(
          supabase.rpc("rpc_create_lead_duplicate_override", {
            p_organization_id: activeCompanyId,
            p_root_organization_id: resolvedRootOrgId,
            p_entity_id: entityId,
            p_entity_created_here: entityCreatedHere,
            p_field_values: cleanFieldValues,
            p_email: emailValue || null,
            p_phone: phoneValue || null,
            p_source: resolvedSourceName,
            p_source_id: resolvedSourceId,
            p_campaign_id: createLeadCampaignId || null,
            p_assigned_to: assignedTo,
          }),
          "create lead (create-anyway)",
        );
        if (newLead?.id) createdIds.push({ table: "anew_leads", id: newLead.id });
        dbCommitted = true;

        entityIdForPostCommit = entityId;
        newLeadIdForPostCommit = newLead?.id || null;
        cleanFieldValuesForPostCommit = cleanFieldValues;
      } catch (err: unknown) {
        console.error('[create-anyway] failed:', err);
        if (createdIds.length === 0) {
          const description = await getFriendlyErrorMessage(err);
          toast({ title: t('leads.toast.createError'), description, variant: "destructive" });
        } else {
          await runCleanup(err);
        }
        return;
      }

      // POST-COMMIT
      if (!entityIdForPostCommit) return;

      try {
        const addr = await syncEntityPrimaryAddressFromLead({
          supabase, entityId: entityIdForPostCommit, organizationId: activeCompanyId, fieldValues, actorId: createdBy, allowOverwriteValid: false,
        });
        if (addr.decision === "error") {
          console.warn("[post-commit/create-anyway] address sync failed", addr.reason);
          captureFlowError(new Error(addr.reason ?? "post-commit address sync failed"), "lead-lifecycle");
          toast({ title: t('leads.toast.addressSyncFailed'), description: addr.reason ?? undefined });
        }
      } catch (e) {
        console.warn("[post-commit/create-anyway] address sync threw", e);
        captureFlowError(e, "lead-lifecycle");
        const description = await getFriendlyErrorMessage(e);
        toast({ title: t('leads.toast.addressSyncFailed'), description });
      }

      if (anywayKind === "organization" && entityCreatedHere && anywayNames.company) {
        await markNewEntityAsOrganization(entityIdForPostCommit, anywayNames.company);
      }

      toast({ title: t('leads.toast.createSuccess') });
      setShowCreateLead(false); setNewLeadValues({}); setCreateLeadCampaignId(""); setCreateLeadSourceId("");
      if (newLeadIdForPostCommit) {
        await refreshEntityIdentityNow(entityIdForPostCommit);
        acrescentarLeadEmCache({
          id: newLeadIdForPostCommit!, organization_id: activeCompanyId!,
          campaign_id: createLeadCampaignId || null, field_values: cleanFieldValuesForPostCommit,
          status: 'new', source: "manual", notes: null, tags: null, created_at: new Date().toISOString(),
          created_by: createdBy, converted_to_contact_id: null, converted_at: null,
          assigned_to: assignedTo, entity_id: entityIdForPostCommit,
        } as Lead);
      }
      await loadStatusCounts();
    } finally {
      setCreatingLead(false);
      setPendingLeadData(null);
      setDuplicateMatches([]);
    }
  };


  // Handle "Partilhar com esta org" from duplicate dialog (group scope only).
  // Calls RPC link_entity_to_org (the ONLY path that writes shared_from_org_id /
  // shared_by / shared_at). After sharing, continues creating the lead reusing
  // the shared entity_id.
  const handleDuplicateShareWithOrg = async (match: import("@/components/shared/DuplicateEntityDialog").DuplicateMatch) => {
    if (!pendingLeadData || !activeCompanyId) return;
    setCreatingLead(true);
    try {
      await linkEntityToOrg(match.entityId, activeCompanyId);
      // Reuse the (now-shared) entity instead of creating a new one.
      await handleDuplicateCreateAnyway(match.entityId);
    } catch (err: unknown) {
      const description = await getFriendlyErrorMessage(err);
      toast({ title: t('leads.toast.shareEntityError'), description, variant: "destructive" });
      setCreatingLead(false);
    }
  };



  // Handle "Open existing" from duplicate dialog
  const handleDuplicateOpenExisting = (match: import("@/components/shared/DuplicateEntityDialog").DuplicateMatch) => {
    setDuplicateDialogOpen(false);
    setShowCreateLead(false);
    setPendingLeadData(null);
    setDuplicateMatches([]);
    if (match.type === "contact") {
      navigate(`/leads?open=${match.id}`);
      return;
    }
    if (match.type === "client") {
      navigate(`/clients?open=${match.id}`);
      return;
    }
    // Lead — open in current page
    const existingLead = leads.find(l => l.id === match.id);
    if (existingLead) {
      setSelectedLead(existingLead);
      setShowDetails(true);
    } else {
      // Fetch and open even if not in current page
      (async () => {
        const { data } = await (supabase as any).from("anew_leads").select("*").eq("id", match.id).eq("organization_id", activeCompanyId).single();
        if (data) {
          setSelectedLead(data);
          setShowDetails(true);
        } else {
          toast({
            title: t('leads.toast.leadAlreadyExists'),
            description: t('leads.toast.leadAlreadyExistsDesc', { name: match.displayName }),
          });
        }
      })();
    }
  };

  // Handle "Update existing" from duplicate dialog
  const handleDuplicateUpdateExisting = async (match: import("@/components/shared/DuplicateEntityDialog").DuplicateMatch) => {
    if (!pendingLeadData) return;
    setCreatingLead(true);
    try {
      const { fieldValues } = pendingLeadData;
      const { _assigned_to, ...cleanFieldValues } = fieldValues;
      // Merge field_values — existing lead gets new data overlaid, and status becomes "new" if it was lost/rejected
      const { data: existingLead } = await (supabase as any).from("anew_leads").select("field_values, status").eq("id", match.id).eq("organization_id", activeCompanyId).single();
      const mergedValues = { ...(existingLead?.field_values || {}), ...cleanFieldValues };
      const newStatus = ["lost", "rejected"].includes(existingLead?.status) ? "new" : existingLead?.status;
      await (supabase as any).from("anew_leads").update({ field_values: mergedValues, status: newStatus, ...(fieldValues._assigned_to ? { assigned_to: fieldValues._assigned_to } : {}) }).eq("id", match.id).eq("organization_id", activeCompanyId).throwOnError();
      toast({
        title: t('leads.toast.leadUpdated'),
        description: t('leads.toast.leadUpdatedDesc', { name: match.displayName }),
      });
      setDuplicateDialogOpen(false);
      setShowCreateLead(false);
      setPendingLeadData(null);
      setDuplicateMatches([]);
      setNewLeadValues({});
      loadLeads();
      loadStatusCounts();
    } catch (err: unknown) {
      const description = await getFriendlyErrorMessage(err);
      toast({ title: t('leads.toast.updateError'), description, variant: "destructive" });
    } finally {
      setCreatingLead(false);
    }
  };

  // address, postal_code e city removidos por RGPD (minimização de dados):
  // morada/NIF só devem aparecer no fluxo de cliente/faturação, não na ficha de lead.
  const BASE_FIELD_KEYS = ['first_name', 'last_name', 'email', 'phone', 'company_name', 'notes'];
  const BASE_FIELD_KEY_SET = new Set(BASE_FIELD_KEYS.map((key) => key.toLowerCase()));
  const BASE_CONTACT_MAPPINGS = new Set(['first_name', 'last_name', 'email', 'phone', 'mobile', 'notes']);
  const BASE_CLIENT_MAPPINGS = new Set(['first_name', 'last_name', 'email', 'phone', 'company_name', 'name', 'notes']);

  const isMappedToBaseLeadField = (field: {
    field_key?: string | null;
    contact_field_mapping?: string | null;
    client_field_mapping?: string | null;
  }) => {
    const fieldKey = String(field.field_key || '').toLowerCase();
    const contactMapping = String(field.contact_field_mapping || '').toLowerCase();
    const clientMapping = String(field.client_field_mapping || '').toLowerCase();

    return (
      BASE_FIELD_KEY_SET.has(fieldKey) ||
      (!!contactMapping && BASE_CONTACT_MAPPINGS.has(contactMapping)) ||
      (!!clientMapping && BASE_CLIENT_MAPPINGS.has(clientMapping))
    );
  };
  
  useEffect(() => {
    // Always set base fields for the create dialog
    const baseFields = [
      { id: 'base_first_name', campaign_id: null, organization_id: null, field_key: 'first_name', field_label: t('leads.fields.firstName'), field_type: 'text', is_required: true, sort_order: 1, contact_field_mapping: 'first_name' },
      { id: 'base_last_name', campaign_id: null, organization_id: null, field_key: 'last_name', field_label: t('leads.fields.lastName'), field_type: 'text', is_required: true, sort_order: 2, contact_field_mapping: 'last_name' },
      { id: 'base_email', campaign_id: null, organization_id: null, field_key: 'email', field_label: t('leads.fields.email'), field_type: 'email', is_required: false, sort_order: 3, contact_field_mapping: 'email' },
      { id: 'base_phone', campaign_id: null, organization_id: null, field_key: 'phone', field_label: t('leads.fields.phone'), field_type: 'phone', is_required: false, sort_order: 4, contact_field_mapping: 'phone' },
      { id: 'base_company', campaign_id: null, organization_id: null, field_key: 'company_name', field_label: t('leads.fields.companyName'), field_type: 'text', is_required: false, sort_order: 5, client_field_mapping: 'name' },
      // address, postal_code e city removidos por RGPD: morada só no fluxo de cliente/faturação.
      { id: 'base_notes', campaign_id: null, organization_id: null, field_key: 'notes', field_label: t('leads.fields.notes'), field_type: 'textarea', is_required: false, sort_order: 6 },
    ];
    setCreateLeadFieldDefs(baseFields as any);
  }, []);

  // Load extra campaign fields when campaign changes
  useEffect(() => {
    const loadCampaignFields = async () => {
      if (!createLeadCampaignId) {
        setExtraCampaignFieldDefs([]);
        setCreateLeadFormId("");
        return;
      }

      // Check if campaign has an associated form
      const { data: campaign } = await supabase
        .from("campaigns")
        .select("form_id")
        .eq("id", createLeadCampaignId)
        .single();

      const formIdToUse = campaign?.form_id || "";
      if (formIdToUse) {
        setCreateLeadFormId(formIdToUse);
      }

      if (!formIdToUse) {
        // Fallback: load from lead_field_definitions
        const { data } = await supabase
          .from("lead_field_definitions")
          .select("*")
          .eq("campaign_id", createLeadCampaignId)
          .eq("is_active", true)
          .order("sort_order");
        if (data && data.length > 0) {
          setExtraCampaignFieldDefs(data);
          return;
        }
        setExtraCampaignFieldDefs([]);
        return;
      }

      // Load fields from form_fields
      const { data } = await supabase
        .from("form_fields")
        .select("*")
        .eq("form_id", formIdToUse)
        .eq("is_active", true)
        .order("step_number")
        .order("sort_order");

      // Map form fields (no filtering - all form fields shown; base fields hidden instead)
      const mappedFields = (data || [])
        .map(f => ({
          id: f.id,
          campaign_id: null,
          organization_id: null,
          field_key: f.field_key,
          field_label: f.field_label,
          field_type: f.field_type,
          is_required: f.is_required,
          is_unique: f.is_unique,
          options: f.options,
          sort_order: f.sort_order,
          contact_field_mapping: f.contact_field_mapping,
          client_field_mapping: f.client_field_mapping,
          placeholder: f.placeholder,
          help_text: f.help_text,
          display_style: f.display_style,
          // Validation constraints must survive the mapping — dropping them is
          // what let a lone "-" pass as a valid required postal code here while
          // the public form rejected it.
          pattern: f.pattern,
          pattern_message: f.pattern_message,
          min_length: f.min_length,
          max_length: f.max_length,
        }));

      setExtraCampaignFieldDefs(mappedFields);
    };
    loadCampaignFields();
  }, [createLeadCampaignId, availableForms]);

  const handleDeleteLead = useCallback(async (id: string) => {
    const auditUserId = scopeAnewUserId || scopeAuthUserId || "";
    let rpcError: any = null;
    try {
      await withAuditContext(supabase, auditUserId, async () => {
        const { error } = await (supabase as any).rpc("soft_delete_entity_facet", { p_kind: "lead", p_id: id });
        rpcError = error;
      });
    } catch (error: any) {
      rpcError = error;
    }

    if (rpcError) {
      toast({ title: t('leads.toast.deleteError'), description: rpcError.message, variant: "destructive" });
    } else {
      toast({ title: t('leads.toast.deleteSuccess') });
      transformarListaEmCache(prev => prev.filter(l => l.id !== id));
      loadStatusCounts();
    }
  }, [toast, t, loadStatusCounts, scopeAnewUserId, scopeAuthUserId, transformarListaEmCache]);

  // Assign lead to user
  const handleAssignLead = async (leadId: string, userId: string | null) => {
    // O dono e as visitas futuras da lead nunca divergem: a RPC muda o dono e a
    // base troca o recurso das visitas futuras; recusa se o novo dono não tem
    // recurso de agenda (ou se a lead ficaria sem dono com visita marcada).
    let ownerResult: Awaited<ReturnType<typeof setEntityOwner>>;
    try {
      ownerResult = await setEntityOwner("lead", leadId, userId);
    } catch (error) {
      const description = await getFriendlyErrorMessage(error);
      toast({ title: t('common.error'), description, variant: "destructive" });
      return;
    }

    toast({ title: userId ? t('leads.toast.assigned') : t('leads.toast.unassigned') });
    refreshSingleLead(leadId);

    if (ownerResult.affectedVisitIds.length > 0) {
      void notifyOwnerChangeVisits(activeCompanyId, ownerResult.affectedVisitIds).then((notified) => {
        if (notified > 0) toast({ title: t('scheduling.notify.clientNotified') });
      });
    }
  };

  // Bulk actions handlers
  const handleBulkDelete = async () => {
    if (selectedLeadIds.length === 0) return;

    setIsBulkDeleting(true);
    const auditUserId = scopeAnewUserId || scopeAuthUserId || "";
    let firstError: any = null;
    try {
      await withAuditContext(supabase, auditUserId, async () => {
        for (const id of selectedLeadIds) {
          const { error } = await (supabase as any).rpc("soft_delete_entity_facet", { p_kind: "lead", p_id: id });
          if (error && !firstError) firstError = error;
        }
      });
    } catch (error: any) {
      firstError = error;
    }

    if (firstError) {
      const description = await getFriendlyErrorMessage(firstError);
      toast({ title: t('leads.toast.deleteError'), description, variant: "destructive" });
    } else {
      toast({ title: t('leads.toast.bulkDeletedCount', { count: selectedLeadIds.length }) });
      setSelectedLeadIds([]);
      loadLeads();
      loadStatusCounts();
    }
    setIsBulkDeleting(false);
  };

  // Extracted from handleBulkStatusChange so a stage with is_rejection = true
  // can hold off calling this until the LeadLostReasonDialog is confirmed.
  const persistBulkStatusChange = async (
    newStatus: string,
    matchingStage: WorkflowStage | undefined,
    lostReason?: string,
    /** Subconjunto já filtrado pela restrição de transições; por omissão, tudo o que está selecionado. */
    targetLeadIds?: string[],
  ) => {
    const leadIdsToUpdate = targetLeadIds ?? selectedLeadIds;
    if (leadIdsToUpdate.length === 0) return;
    setIsBulkUpdating(true);
    const auditUserId = scopeAnewUserId || scopeAuthUserId || "";
    const updatePayload: any = { status: newStatus };
    if (matchingStage?.id) {
      updatePayload.workflow_stage_id = matchingStage.id;
    }
    if (lostReason) {
      updatePayload.lost_reason = lostReason;
    }
    try {
      const { error } = await withAuditContext(supabase, auditUserId, async () =>
        await supabase.from("anew_leads").update(updatePayload).in("id", leadIdsToUpdate)
      );

      if (error) {
        const description = await getFriendlyErrorMessage(error);
        toast({ title: t('leads.toast.statusUpdateError'), description, variant: "destructive" });
      } else {
        toast({ title: t('leads.toast.bulkStatusUpdatedCount', { count: leadIdsToUpdate.length }) });
        // Execute workflow for each lead BEFORE reloading
        if (matchingStage?.id && activeCompanyId) {
          const workflowResults = await mapWithConcurrency(leadIdsToUpdate, 5, async (leadId) => {
            const { error: workflowError } = await supabase.functions.invoke('execute-workflow', {
                body: {
                  source_entity: 'lead',
                  entity_id: leadId,
                  new_stage_id: matchingStage.id,
                  organization_id: activeCompanyId,
                  triggered_by: scopeAuthUserId,
                }
              });
            if (workflowError) {
              throw workflowError;
            }
            return leadId;
          });
          const failedWorkflows = workflowResults.filter((result) => result.status === "rejected");
          if (failedWorkflows.length > 0) {
            console.error("Bulk workflow execution failures:", failedWorkflows);
            const firstReason = (failedWorkflows[0] as PromiseRejectedResult).reason;
            const workflowDescription = await getFriendlyErrorMessage(firstReason);
            toast({
              title: "Status atualizado com automações incompletas",
              description: `${failedWorkflows.length} workflow(s) falharam e devem ser revistos. ${workflowDescription}`,
              variant: "destructive",
            });
          }
        }
        setSelectedLeadIds([]);
        // Reload AFTER workflow completes
        loadLeads();
        loadStatusCounts();
      }
    } catch (error: unknown) {
      const description = await getFriendlyErrorMessage(error);
      toast({ title: t('leads.toast.statusUpdateError'), description, variant: "destructive" });
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const handleBulkStatusChange = async (newStatus: string) => {
    if (selectedLeadIds.length === 0) return;

    // Find matching workflow stage. "lost" e "rejected" mapeiam para o mesmo
    // estágio terminal (is_rejection = true) — nenhuma org tem um estágio
    // literalmente chamado "lost", só "rejected" (mesma lógica usada em
    // AnewLeadEditDialog.resolveWorkflowStageId).
    const isLostLikeStatus = newStatus === "lost" || newStatus === "rejected";
    const matchingStage = workflowStages.find(
      s => s.name === newStatus || (isLostLikeStatus && s.is_rejection)
    );

    // Mesma regra que o Kanban já impunha (~handleKanbanStageDrop) e que
    // faltava aqui: uma fase de conversão tem de passar pela ação "Converter
    // em Contacto", nunca por uma mudança de estado em massa.
    if (matchingStage?.is_conversion) {
      toast({
        title: "Não é possível mover diretamente para esta fase",
        description: "Esta fase converte o lead num contacto — usa a ação \"Converter em Contacto\" em cada lead.",
        variant: "destructive",
      });
      return;
    }

    // N leads, cada uma com o seu estágio de origem: as que não têm ligação
    // desenhada até ao destino são excluídas, as restantes avançam.
    let leadIdsToUpdate = selectedLeadIds;
    let blockedCount = 0;
    if (matchingStage?.id) {
      const leadsById = new Map(leads.map(l => [l.id, l]));
      const allowed: string[] = [];
      for (const leadId of selectedLeadIds) {
        const fromStageId = (leadsById.get(leadId) as any)?.workflow_stage_id as string | null | undefined;
        if (isStageTransitionAllowed(fromStageId, matchingStage.id)) allowed.push(leadId);
        else blockedCount += 1;
      }
      leadIdsToUpdate = allowed;
    }

    if (leadIdsToUpdate.length === 0) {
      toast({
        title: LEAD_STAGE_TRANSITION_BLOCKED_TITLE,
        description: `${blockedCount === 1 ? "A lead selecionada não tem" : `As ${blockedCount} leads selecionadas não têm`} uma transição desenhada para "${matchingStage?.label ?? newStatus}". ${leadStageTransitionBlockedMessage()}`,
        variant: "destructive",
      });
      return;
    }

    if (blockedCount > 0) {
      toast({
        title: `${blockedCount} lead(s) ignorada(s)`,
        description: `Não existe transição desenhada do estágio atual dessas leads para "${matchingStage?.label ?? newStatus}". A alteração segue apenas para as restantes ${leadIdsToUpdate.length}.`,
      });
    }

    // "Perdida" stages (is_rejection = true) must always capture a reason
    // before writing anything, exactly like the Kanban drag-and-drop path —
    // hold off and let the user confirm it in LeadLostReasonDialog instead
    // of saving immediately.
    if (matchingStage?.is_rejection) {
      setPendingLostBulk({ newStatus, matchingStage, leadIds: leadIdsToUpdate });
      return;
    }

    await persistBulkStatusChange(newStatus, matchingStage, undefined, leadIdsToUpdate);
  };

  const handleBulkContactResultChange = async (resultId: string) => {
    if (selectedLeadIds.length === 0) return;

    setIsBulkUpdating(true);
    const auditUserId = scopeAnewUserId || scopeAuthUserId || "";
    const updateData = resultId === "clear"
      ? { last_contact_result: null }
      : { last_contact_result: resultId, last_contact_at: new Date().toISOString() };

    try {
      const { error } = await withAuditContext(supabase, auditUserId, async () =>
        await supabase.from("anew_leads").update(updateData).in("id", selectedLeadIds)
      );

      if (error) {
        const description = await getFriendlyErrorMessage(error);
        toast({ title: t('leads.toast.resultUpdateError'), description, variant: "destructive" });
      } else {
        toast({ title: t('leads.toast.bulkResultUpdatedCount', { count: selectedLeadIds.length }) });
        setSelectedLeadIds([]);
        loadLeads();
        loadStatusCounts();
      }
    } catch (error: unknown) {
      const description = await getFriendlyErrorMessage(error);
      toast({ title: t('leads.toast.resultUpdateError'), description, variant: "destructive" });
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const handleBulkAssigneeChange = async (userId: string) => {
    if (selectedLeadIds.length === 0) return;

    setIsBulkUpdating(true);
    const auditUserId = scopeAnewUserId || scopeAuthUserId || "";
    const newOwnerId = userId === "clear" ? null : userId;

    try {
      // Uma só RPC: as leads com visita futura cujo novo dono não tem recurso de
      // agenda NÃO falham o lote — ficam de fora e voltam em `skipped`. Em massa
      // não se enviam emails aos clientes.
      const result = await withAuditContext(supabase, auditUserId, () =>
        bulkSetEntityOwner("lead", selectedLeadIds, newOwnerId),
      );

      if (result.updatedIds.length > 0) {
        toast({ title: t('leads.toast.bulkAssigneeUpdatedCount', { count: result.updatedIds.length }) });
      }
      if (result.updatedIds.length === 0 && result.skipped.length === 0) {
        toast({ title: t('leads.toast.assigneeUpdateError'), variant: "destructive" });
      }
      if (result.skipped.length > 0) {
        toast({
          title: t('leads.toast.assigneeUpdateError'),
          description: t('leads.toast.bulkAssigneeSkipped', {
            count: result.skipped.length,
            names: describeSkipped(result.skipped),
          }),
          variant: "destructive",
        });
      }
      setSelectedLeadIds([]);
      loadLeads();
      loadStatusCounts();
    } catch (error: unknown) {
      const description = await getFriendlyErrorMessage(error);
      toast({ title: t('leads.toast.assigneeUpdateError'), description, variant: "destructive" });
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const toggleLeadSelection = useCallback((leadId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSelectedLeadIds(prev => 
      prev.includes(leadId) 
        ? prev.filter(id => id !== leadId)
        : [...prev, leadId]
    );
  }, []);

  // Distinct source options fetched from DB (covers all leads in org, not only loaded page)
  const [sourceOptions, setSourceOptions] = useState<string[]>([]);
  useEffect(() => {
    if (!activeCompanyId) return;
    let cancelled = false;
    (async () => {
      try {
        const requestedScope = normalizeLeadScope(getPermissionScope("leads.view"), onlyMine);
        const { data, error } = await (supabase as any).rpc("get_lead_source_options", {
          p_org_id: activeCompanyId,
          p_scope: requestedScope,
        });
        if (error || cancelled) return;
        setSourceOptions(
          (data || [])
            .map((row: { source?: string | null }) => row.source?.trim() || "")
            .filter(Boolean),
        );
      } catch (sourceErr) {
        captureFlowError(sourceErr, "lead-lifecycle");
        if (!cancelled) setSourceOptions([]);
      }
    })();
    return () => { cancelled = true; };
  }, [activeCompanyId, getPermissionScope, onlyMine]);

  // Filter (by source) + sort leads — memoized to stabilize reference
  const filteredLeads = useMemo(() => {
    const base = sourceFilter === "all"
      ? leads
      : sourceFilter === "none"
        ? leads.filter((l) => !l.source)
        : leads.filter((l) => (l.source || "") === sourceFilter);

    return [...base].sort((a, b) => {
      let aVal: any, bVal: any;
      
      switch (sortColumn) {
        case LEADS_LIST_SORT_COLUMN:
          aVal = leadListSortValue(a);
          bVal = leadListSortValue(b);
          break;
        case "created_at":
          aVal = new Date(a.created_at).getTime();
          bVal = new Date(b.created_at).getTime();
          break;
        // `last_contact_at` e coluna da tabela, nunca de `field_values`. Sem este
        // caso o clique no cabecalho caia no `default`, ia procurar
        // field_values["last_contact_at"], encontrava vazio em TODAS as linhas, e
        // a lista ficava exactamente na mesma ordem -- parecia que nao ordenava.
        // Quem nunca foi contactado conta como 0: fica no fim quando se ordena do
        // contacto mais recente para o mais antigo.
        case "last_contact_at":
          aVal = a.last_contact_at ? new Date(a.last_contact_at).getTime() : 0;
          bVal = b.last_contact_at ? new Date(b.last_contact_at).getTime() : 0;
          break;
        case "status":
          aVal = a.status;
          bVal = b.status;
          break;
        case "source":
          aVal = a.source || "";
          bVal = b.source || "";
          break;
        case "last_contact_result":
          aVal = a.last_contact_result || "";
          bVal = b.last_contact_result || "";
          break;
        case "campaign":
          aVal = a.campaigns?.name || "";
          bVal = b.campaigns?.name || "";
          break;
        // Nome, telefone e email ordenam pelo valor MOSTRADO na lista, nao pela
        // chave crua em field_values (que quase nenhuma lead tem preenchida).
        case "nome":
          aVal = leadDisplayValues(a).name;
          bVal = leadDisplayValues(b).name;
          break;
        case "telefone":
          aVal = leadDisplayValues(a).phone;
          bVal = leadDisplayValues(b).phone;
          break;
        case "email":
          aVal = leadDisplayValues(a).email;
          bVal = leadDisplayValues(b).email;
          break;
        default:
          // For field_values columns
          aVal = a.field_values?.[sortColumn] || "";
          bVal = b.field_values?.[sortColumn] || "";
      }
      
      if (typeof aVal === "string" && typeof bVal === "string") {
        return sortDirection === "asc" 
          ? aVal.localeCompare(bVal) 
          : bVal.localeCompare(aVal);
      }
      
      return sortDirection === "asc" ? aVal - bVal : bVal - aVal;
    });
    // `identityMap` e dependencia real: as fichas das pessoas chegam depois da
    // lista, e sem ela a ordenacao por Nome ficava feita com os nomes ainda por
    // resolver e nunca mais era refeita.
  }, [leads, sortColumn, sortDirection, sourceFilter, identityMap]);

  // Sinais da campanha de emails (pedido de presente, clique, resposta): destaque na lista e cartão no detalhe.
  const campanhaEntityIds = useMemo(
    () => [...filteredLeads.map((l) => l.entity_id || ""), selectedLead?.entity_id || ""].filter(Boolean),
    [filteredLeads, selectedLead?.entity_id],
  );
  const { data: campanhaPorEntidade } = useCampanhaSinais(campanhaEntityIds);

  const visibleStatusCounts = useMemo(() => {
    const counts: Record<string, number> = {};

    filteredLeads.forEach((lead) => {
      const effectiveStatus = getEffectiveStatus(lead);
      counts[effectiveStatus] = (counts[effectiveStatus] || 0) + 1;
    });

    return counts;
  }, [filteredLeads]);

  // Computed values that depend on filteredLeads
  const isAllSelected = filteredLeads.length > 0 && selectedLeadIds.length === filteredLeads.length;
  const isSomeSelected = selectedLeadIds.length > 0 && selectedLeadIds.length < filteredLeads.length;

  const selectAllFilteredLeads = () => {
    const allIds = filteredLeads.map(l => l.id);
    setSelectedLeadIds(allIds);
  };

  const handleSort = (column: string) => {
    if (sortColumn === column) {
      setSortDirection(prev => prev === "asc" ? "desc" : "asc");
    } else {
      setSortColumn(column);
      setSortDirection("asc");
    }
  };

  // SortIcon as a render function (not a component) to avoid unmount/remount
  const renderSortIcon = useCallback((column: string) => {
    if (sortColumn !== column) {
      return <ArrowUpDown className="w-3 h-3 ml-1 opacity-50" />;
    }
    return sortDirection === "asc" 
      ? <ArrowUp className="w-3 h-3 ml-1" /> 
      : <ArrowDown className="w-3 h-3 ml-1" />;
  }, [sortColumn, sortDirection]);

  // Get field definitions for the selected campaign filter (for display columns)
  const [displayFieldDefs, setDisplayFieldDefs] = useState<FieldDefinition[]>([]);
  
  useEffect(() => {
    const loadDisplayFields = async () => {
      if (campaignFilter !== "all") {
        const { data } = await supabase
          .from("lead_field_definitions")
          .select("id, campaign_id, field_key, field_label, field_type, is_required, is_unique, is_active, sort_order, options, placeholder, default_value, organization_id, contact_field_mapping, client_field_mapping")
          .eq("campaign_id", campaignFilter)
          .eq("is_active", true)
          .order("sort_order");
        setDisplayFieldDefs(data || []);
      } else {
        setDisplayFieldDefs([]);
      }
    };
    loadDisplayFields();
  }, [campaignFilter]);

  useEffect(() => {
    const scrollEl = leadsTableScrollRef.current;
    const scrollbarEl = leadsTableScrollbarRef.current;
    if (!scrollEl || !scrollbarEl) return;

    let syncingFromTable = false;
    let syncingFromScrollbar = false;

    const syncWidth = () => {
      const contentWidth = scrollEl.scrollWidth;
      setLeadsTableScrollWidth(contentWidth);
    };

    const handleTableScroll = () => {
      if (syncingFromScrollbar) return;
      syncingFromTable = true;
      scrollbarEl.scrollLeft = scrollEl.scrollLeft;
      requestAnimationFrame(() => {
        syncingFromTable = false;
      });
    };

    const handleScrollbarScroll = () => {
      if (syncingFromTable) return;
      syncingFromScrollbar = true;
      scrollEl.scrollLeft = scrollbarEl.scrollLeft;
      requestAnimationFrame(() => {
        syncingFromScrollbar = false;
      });
    };

    const resizeObserver = new ResizeObserver(() => {
      syncWidth();
      scrollbarEl.scrollLeft = scrollEl.scrollLeft;
    });

    resizeObserver.observe(scrollEl);
    if (scrollEl.firstElementChild instanceof HTMLElement) {
      resizeObserver.observe(scrollEl.firstElementChild);
    }

    scrollEl.addEventListener("scroll", handleTableScroll, { passive: true });
    scrollbarEl.addEventListener("scroll", handleScrollbarScroll, { passive: true });

    syncWidth();
    scrollbarEl.scrollLeft = scrollEl.scrollLeft;

    return () => {
      resizeObserver.disconnect();
      scrollEl.removeEventListener("scroll", handleTableScroll);
      scrollbarEl.removeEventListener("scroll", handleScrollbarScroll);
    };
  }, [filteredLeads.length, campaignFilter, loadingMore]);
  
  // Smart field detection: auto-detect common fields from all leads — memoized
  const smartDetectedColumns = useMemo(() => {
    if (campaignFilter !== "all" || leads.length === 0) return [];
    
    // Priority fields to look for (common lead fields)
    const priorityPatterns = [
      { patterns: ['name', 'nome', 'full_name', 'nome_completo', 'first_name', 'nome_proprio'], label: 'Nome' },
      { patterns: ['phone', 'telefone', 'tel', 'mobile', 'telemovel', 'contacto'], label: 'Telefone' },
      { patterns: ['email', 'e_mail', 'e-mail', 'correio'], label: 'Email' },
    ];
    
    // Collect all unique field keys from all leads (excluding _meta)
    const allFieldKeys = new Set<string>();
    leads.forEach(lead => {
      if (lead.field_values) {
        Object.keys(lead.field_values).forEach(key => {
          if (key !== '_meta') allFieldKeys.add(key);
        });
      }
    });
    
    const detectedColumns: { key: string; label: string }[] = [];
    const usedKeys = new Set<string>();
    
    // First, try to find priority fields
    for (const priority of priorityPatterns) {
      for (const key of allFieldKeys) {
        const keyLower = key.toLowerCase();
        if (priority.patterns.some(p => keyLower.includes(p)) && !usedKeys.has(key)) {
          detectedColumns.push({ key, label: priority.label });
          usedKeys.add(key);
          break;
        }
      }
    }
    
    return detectedColumns;
  }, [campaignFilter, leads]);
  
  const displayColumns = campaignFilter !== "all" 
    ? displayFieldDefs.slice(0, 4) 
    : smartDetectedColumns;

  // Memoized data for LeadsAIOrganization
  const aiOrgLeads = useMemo(() => leads.map(l => ({
    id: l.id,
    name: l.field_values?.nome || l.field_values?.name || 'Lead',
    postal_code: l.field_values?.codigo_postal || l.field_values?.postal_code,
    city: l.field_values?.cidade || l.field_values?.city,
    district: l.field_values?.distrito || l.field_values?.district,
    last_contacted_at: l.last_contact_at || undefined,
    callback_scheduled_at: l.callback_scheduled_at || undefined,
    status: l.status,
    created_at: l.created_at,
    value: l.field_values?.valor || l.field_values?.value
  })), [leads]);

  const handleRowViewDetails = useCallback((lead: any) => {
    setSelectedLead(lead);
    setDetailTab("info");
    setShowDetails(true);
  }, []);

  const handleRowContact = useCallback((lead: any) => {
    openContactDialogForLead(lead);
  }, [openContactDialogForLead]);

  const handleRowEdit = useCallback((lead: any) => {
    setSelectedLead(lead);
    setShowEditDialog(true);
  }, []);

  const handleRowEmail = useCallback(async (lead: any) => {
    const info = extractLeadContactInfo(lead.field_values || {});
    let emailAddr = "";
    let nameStr = "";
    // Prefer entity-level data (display_name + primary email) like proposals/contacts/clients
    if (lead.entity_id) {
      try {
        const [emailsRes, entityRes] = await Promise.all([
          (supabase as any).from("anew_entity_emails").select("email, is_primary").eq("entity_id", lead.entity_id).order("is_primary", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1),
          (supabase as any).from("anew_entities").select("display_name, first_name, last_name").eq("id", lead.entity_id).maybeSingle(),
        ]);
        emailAddr = emailsRes?.data?.[0]?.email || "";
        const ent = entityRes?.data;
        if (ent) {
          nameStr = getEntityDisplayName(ent);
        }
      } catch (e) {
        console.error("[AnewLeads] Failed to load entity email/name for row email action:", e);
        captureFlowError(e, "entity-email-send");
      }
    }
    // Fallback to lead field_values aliases (po_email, nome, etc.)
    if (!emailAddr) emailAddr = info.email || "";
    if (!nameStr) nameStr = info.name || "";
    setEmailTarget({ id: lead.entity_id || lead.id, name: nameStr || "Lead", email: emailAddr, leadId: lead.id, entityId: lead.entity_id || undefined });
    setShowEmailDialog(true);
  }, []);

  const handleRowWhatsApp = useCallback((lead: any) => {
    const fv = lead.field_values || {};
    const leadPhone = extractSmartField(fv, ['phone', 'telefone', 'tel', 'mobile', 'telemovel', 'celular']);
    const leadName = `${fv.first_name || fv.nome || ""} ${fv.last_name || fv.apelido || ""}`.trim();
    setWhatsAppContext({
      module: "leads",
      recipientName: leadName || "Lead",
      recipientPhone: leadPhone,
      leadId: lead.id,
      entityId: lead.entity_id || undefined,
      organizationId: lead.organization_id || undefined,
    });
    setShowWhatsAppDialog(true);
  }, [extractSmartField]);

  const handleRowConvertToClient = useCallback((lead: any) => {
    openConversionDialog(lead, 'client');
  }, [openConversionDialog]);

  const handleRowDuplicate = useCallback((lead: any) => {
    // Source field_values often store contact info under aliased keys
    // (e.g. "nome"/"po_email"/"telefone" from public forms/campaigns/imports)
    // rather than the canonical first_name/last_name/email/phone the create
    // dialog's baseFields read directly — normalize onto the canonical keys
    // so the dialog isn't left blank, same alias resolution already used by
    // handleRowEmail/handleRowWhatsApp.
    const info = extractLeadContactInfo(lead.field_values || {});
    const newValues: Record<string, any> = { ...(lead.field_values || {}) };
    delete newValues._meta;
    newValues.first_name = info.firstName || newValues.first_name || "";
    newValues.last_name = info.lastName || newValues.last_name || "";
    newValues.email = info.email || newValues.email || "";
    newValues.phone = info.phone || newValues.phone || "";
    setNewLeadValues(newValues);
    setCreateLeadCampaignId(lead.campaign_id || "");
    setShowCreateLead(true);
  }, []);

  const handleRowReassignVisit = useCallback((lead: any) => {
    setSelectedLead(lead);
    setShowVisitReassignDialog(true);
  }, []);

  return (
    <>
      {companyLoading ? (
        <div className="flex items-center justify-center h-64">
          <OlyviaLoader size={40} />
        </div>
      ) : !activeCompany ? (
        <div className="space-y-6">
          <div><h1 className="text-2xl sm:text-3xl font-bold">{t('leads.title')}</h1><p className="text-muted-foreground">{t('leads.subtitle')}</p></div>
          <NoOrganizationState inline />
        </div>
      ) : (
      <div className="space-y-6">
        <ModuleAlertsBanner alerts={leadAlerts} onDismiss={dismissLeadAlert} onAction={async (alert) => {
          // "Ligar agora" — mirrors the phone-resolution pattern used in AnewClients.tsx.
          // Lead alerts are grouped per-user, so action_config.entity_ids holds one or
          // more anew_leads.id values; the button acts on the first one in the list.
          const callTargetIds = alert.action_config?.entity_ids as string[] | undefined;
          const callTargetRef = callTargetIds?.[0];
          if (!callTargetRef) return;

          let callTargetLead: Lead | undefined = leads.find(
            (l) => l.id === callTargetRef || l.entity_id === callTargetRef
          );

          if (!callTargetLead) {
            const { data: fetchedLeadForCall } = await supabase
              .from("anew_leads")
              .select("id, entity_id, organization_id")
              .eq("organization_id", activeCompanyId)
              .or(`id.eq.${callTargetRef},entity_id.eq.${callTargetRef}`)
              .maybeSingle();

            if (fetchedLeadForCall?.entity_id) {
              await resolveEntities([fetchedLeadForCall.entity_id]);
              callTargetLead = fetchedLeadForCall as unknown as Lead;
            }
          }

          if (!callTargetLead?.entity_id) {
            toast({ title: t('leads.toast.notFound'), description: t('leads.toast.notFoundDesc'), variant: "destructive" });
            return;
          }

          const callIdentity = getIdentity(callTargetLead.entity_id);
          if (callIdentity?.phone) {
            const callPhoneNumber = `${(callIdentity.phone_country_code || '+351').replace(/\s/g, '')}${callIdentity.phone.replace(/\s/g, '')}`;
            window.location.href = `tel:${callPhoneNumber}`;
          } else {
            toast({ title: "Sem telefone", description: "Este lead não tem telefone associado.", variant: "destructive" });
          }
        }} onAlertClick={(alert) => {
          const entityIds = alert.action_config?.entity_ids as string[] | undefined;
          const alertRef = entityIds?.[0] || alert.entity_id;
          if (!alertRef) return;
          const found = leads.find((l: any) => l.id === alertRef || l.entity_id === alertRef);
          if (found) { handleRowViewDetails(found); }
        }} />
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl sm:text-3xl font-bold">{t('leads.title')}</h1>
              <HelpButton pageKey="marketing.leads" />
            </div>
            <p className="text-muted-foreground">
              {t('leads.subtitle')}
            </p>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" size="icon" onClick={() => loadLeads(false)} title={t('leads.refresh')}>
              <RefreshCw className="w-4 h-4" />
            </Button>
            <PermissionGate permission="leads.export">
              <Button variant="outline" size="icon" onClick={handleExport} disabled={exporting} title="Exportar leads">
                <Download className="w-4 h-4" />
              </Button>
            </PermissionGate>
            <PermissionGate permission="leads.import">
              <Button variant="outline" size="icon" onClick={() => setImportDialogOpen(true)} title="Importar leads">
                <Upload className="w-4 h-4" />
              </Button>
            </PermissionGate>
            <PermissionGate permission="leads.create">
              <Button onClick={() => { setCreateLeadCampaignId(""); setCreateLeadFormId(""); setCreateLeadSourceId(""); setNewLeadValues({}); setExtraCampaignFieldDefs([]); setShowCreateLead(true); }}>
                <Plus className="w-4 h-4 mr-2" />
                {t('leads.newLead')}
              </Button>
            </PermissionGate>
            <PermissionGate permission="leads.config">
              <Button variant="outline" onClick={() => setShowWorkflowConfig(true)}>
                <Workflow className="w-4 h-4 mr-2" />
                {t('leads.workflow')}
              </Button>
            </PermissionGate>
            <PermissionGate permission="leads.config">
              <Button variant="outline" onClick={() => setShowAISchedulingConfig(true)}>
                <Sparkles className="w-4 h-4 mr-2" />
                {t('leads.aiScheduling')}
              </Button>
            </PermissionGate>
          </div>
        </div>

        {/* Callbacks Alert */}
        {showCallbackAlert && todayCallbacks.length > 0 && (
          <Alert className="border-amber-500/50 bg-amber-50 dark:bg-amber-950/20">
            <BellRing className="h-4 w-4 text-amber-600" />
            <div className="flex-1">
              <AlertDescription className="flex items-center justify-between gap-2">
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="font-medium text-amber-800 dark:text-amber-200 hover:underline text-left"
                    >
                      {t('leads.callbacksToday').replace('{count}', String(todayCallbacks.length))}
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-80 p-0" align="start">
                    <div className="p-3 border-b">
                      <p className="text-sm font-medium">
                        {t('leads.callbacksToday').replace('{count}', String(todayCallbacks.length))}
                      </p>
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y">
                      {todayCallbacks.map((lead) => {
                        const info = extractLeadContactInfo(lead.field_values);
                        const time = lead.callback_scheduled_at
                          ? new Date(lead.callback_scheduled_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                          : null;
                        return (
                          <button
                            key={lead.id}
                            type="button"
                            className="w-full text-left p-3 hover:bg-muted/50 transition-colors flex items-center justify-between gap-2"
                            onClick={() => {
                              openContactDialogForLead(lead);
                            }}
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium truncate">
                                {info.name || 'Lead'}
                              </p>
                              {info.phone && (
                                <p className="text-xs text-muted-foreground truncate">{info.phone}</p>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {time && (
                                <span className="text-xs text-muted-foreground">{time}</span>
                              )}
                              <Phone className="w-3.5 h-3.5 text-amber-600" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </PopoverContent>
                </Popover>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-amber-500 text-amber-700 hover:bg-amber-100"
                    onClick={() => {
                      const firstCallback = todayCallbacks[0];
                      if (firstCallback) {
                        openContactDialogForLead(firstCallback);
                      }
                    }}
                  >
                    <Phone className="w-3 h-3 mr-1" />
                    {t('leads.callNow')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    onClick={() => setShowCallbackAlert(false)}
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              </AlertDescription>
            </div>
          </Alert>
        )}

        {/* Main Tabs */}
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "dashboard" | "list")} className="space-y-6">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <TabsList className="grid w-full max-w-sm grid-cols-2">
              <TabsTrigger value="dashboard" className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4" />
                {t('leads.tabs.dashboard')}
              </TabsTrigger>
              <TabsTrigger value="list" className="flex items-center gap-2">
                <List className="h-4 w-4" />
                {t('leads.tabs.list')}
              </TabsTrigger>
            </TabsList>
            
            {/* Stats summary for quick reference */}
            <div className="flex items-center gap-4 text-sm">
              <Button
                variant="ghost"
                size="sm"
                className="h-auto gap-2 px-2 py-1"
                onClick={() => {
                  setStatusFilter("all");
                  setCampaignFilter("all");
                  setAssignedToFilter("all");
                  setContactResultFilter("all");
                  setSourceFilter("all");
                  setQualificationFilter("all");
                  setOnlyMine(false);
                  setDateFrom(undefined);
                  setDateTo(undefined);
                  setActiveTab("list");
                  setLeadsSubView("list");
                }}
              >
                <div className="w-2 h-2 rounded-full bg-primary"></div>
                <span className="text-muted-foreground">{t('leads.stats.total')}:</span>
                <span className="font-semibold">{globalTotal}</span>
              </Button>
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-warning"></div>
                <span className="text-muted-foreground">{t('leads.stats.new')}:</span>
                <span className="font-semibold">{statusCounts['new'] || 0}</span>
              </div>
            {/* Average Health Score */}
            {(() => {
              const dist = { excellent: 0, good: 0, attention: 0, at_risk: 0, critical: 0 };
              let totalScore = 0;
              let countActive = 0;
              leads.forEach(l => {
                if (l.status === 'lost' || l.status === 'rejected') return;
                const resultObj = contactResults.find(r => r.id === l.last_contact_result);
                const hs = calculateLeadHealthScore({
                  lastContactResultName: resultObj?.name || null,
                  lastContactAt: l.last_contact_at || null,
                  createdAt: l.created_at,
                  status: l.status,
                  contactAttempts: l.contact_attempts || 0,
                });
                totalScore += hs.score;
                countActive++;
                dist[hs.level]++;
              });
              const avgHealth = countActive > 0 ? Math.round(totalScore / countActive) : 0;
              const healthColor = avgHealth >= 80 ? "text-green-600" : avgHealth >= 60 ? "text-blue-600" : avgHealth >= 40 ? "text-yellow-600" : avgHealth >= 20 ? "text-orange-600" : "text-red-600";
              return (
                <TooltipProvider delayDuration={200}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div className="flex items-center gap-2 cursor-help">
                        <Heart className={`w-3.5 h-3.5 ${healthColor}`} />
                        <span className="text-muted-foreground">Saúde Média:</span>
                        <span className={`font-semibold ${healthColor}`}>{avgHealth}/100</span>
                      </div>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="max-w-xs text-xs space-y-1 p-3">
                      <div>
                        <p className="font-semibold mb-1">📊 Distribuição ({countActive} leads activas)</p>
                        <div className="space-y-0.5">
                          <p>🟢 Excelente (80-100): <strong>{dist.excellent}</strong></p>
                          <p>🔵 Bom (60-79): <strong>{dist.good}</strong></p>
                          <p>🟡 Atenção (40-59): <strong>{dist.attention}</strong></p>
                          <p>🟠 Risco (20-39): <strong>{dist.at_risk}</strong></p>
                          <p>🔴 Crítico (0-19): <strong>{dist.critical}</strong></p>
                        </div>
                        <hr className="my-2 border-border" />
                        <p className="font-semibold mb-1">📐 Como é calculada?</p>
                        <p>Score de 0-100 baseado em 4 componentes:</p>
                        <ul className="list-disc ml-3 mt-1 space-y-0.5">
                          <li><strong>Resultado contacto</strong> — até 35 pts</li>
                          <li><strong>Dias sem contacto</strong> — até 25 pts</li>
                          <li><strong>Fase no funil</strong> — até 20 pts</li>
                          <li><strong>Tentativas vs resultado</strong> — até 20 pts</li>
                        </ul>
                        <p className="text-muted-foreground mt-1">Exclui leads Lost/Rejected da média.</p>
                      </div>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              );
            })()}
            </div>
          </div>

          {/* Dashboard Tab */}
          <TabsContent value="dashboard" className="space-y-6 mt-6">
            <LeadsDashboard
              leads={leads}
              workflowStages={workflowStages}
              campaigns={campaigns}
              companyId={activeCompanyId}
              query={dashboardQuery}
              teamMemberIds={teamMemberIds}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              statusCounts={statusCounts}
              // This repo fused the sibling Lovable repo's v1/v2 dashboard
              // split into a single implementation, so there is no separate
              // flag to gate this on here — always enabled.
              enableAIReport
            />
          </TabsContent>


          {/* List Tab */}
          <TabsContent value="list" className="space-y-6 mt-6">
            {/* AI Organization Suggestions */}
            <LeadsAIOrganization
              leads={aiOrgLeads}
              onSelectLeads={(ids) => {
                setSelectedLeadIds(ids);
                if (ids.length > 0) {
                  // Scroll to table
                  const tableElement = document.querySelector('[data-leads-table]');
                  if (tableElement) {
                    tableElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }
                  toast({
                    title: `🎯 ${ids.length} leads priorizadas`,
                    description: "As leads estão destacadas na tabela abaixo"
                  });
                }
              }}
              onOpenConfig={() => setShowAIConfig(true)}
              companyId={activeCompanyId}
            />

            {/* Quick Status Cards */}
            <div className="flex gap-3 overflow-x-auto pb-2">
              {workflowStages.length > 0 ? (
                workflowStages
                  .filter(stage => !['converted', 'callback_scheduled', 'proposal'].includes(stage.name))
                  .map(stage => (
                  <Card 
                    key={stage.id} 
                    className={`cursor-pointer hover:shadow-md transition-all min-w-[130px] flex-shrink-0 ${
                      statusFilter === stage.name ? 'ring-2 ring-primary shadow-md' : ''
                    }`}
                    onClick={() => setStatusFilter(stage.name === statusFilter ? "all" : stage.name)}
                  >
                    <CardContent className="p-3">
                      <div className="flex items-center gap-2">
                        <div 
                          className="w-2.5 h-2.5 rounded-full" 
                          style={{ backgroundColor: stage.color }}
                        />
                        <div className="text-xl font-bold">
                          {stage.is_rejection
                            ? sumRejectionStatusCounts(statusCounts, rejectionStatusNames)
                            : (statusCounts[stage.name] || 0)}
                        </div>
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">{stage.label}</div>
                    </CardContent>
                  </Card>
                ))
              ) : (
                [
                  { name: "new", label: t('contactResults.statuses.new'), color: "#3b82f6" },
                  { name: "contacted", label: t('contactResults.statuses.contacted'), color: "#f59e0b" },
                  { name: "callback_scheduled", label: t('contactResults.statuses.callbackScheduled'), color: "#a855f7" },
                  { name: "visit_scheduled", label: t('contactResults.statuses.visitScheduled'), color: "#06b6d4" },
                  { name: "qualified", label: t('contactResults.statuses.qualified'), color: "#22c55e" },
                  { name: "proposal_sent", label: t('contactResults.statuses.proposalSent'), color: "#6366f1" },
                  { name: "negotiation", label: t('contactResults.statuses.negotiation'), color: "#ec4899" },
                  { name: "lost", label: `${t('contactResults.statuses.lost')} / ${t('contactResults.statuses.rejected')}`, color: "#ef4444" },
                ].map(status => (
                  <Card 
                    key={status.name} 
                    className={`cursor-pointer hover:shadow-md transition-all min-w-[130px] flex-shrink-0 ${
                      statusFilter === status.name ? 'ring-2 ring-primary shadow-md' : ''
                    }`}
                    onClick={() => setStatusFilter(status.name === statusFilter ? "all" : status.name)}
                  >
                    <CardContent className="p-3">
                      <div className="flex items-center gap-2">
                        <div 
                          className="w-2.5 h-2.5 rounded-full" 
                          style={{ backgroundColor: status.color }}
                        />
                        <div className="text-xl font-bold">
                          {status.name === 'lost' 
                            ? sumRejectionStatusCounts(statusCounts, rejectionStatusNames)
                            : (statusCounts[status.name] || 0)}
                        </div>
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">{status.label}</div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>

            {/* Filters Section - Enhanced */}
            <Card className="bg-gradient-to-r from-muted/30 to-muted/10">
              <CardContent className="p-5">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center">
                      <Filter className="h-4 w-4 text-primary" />
                    </div>
                    <div>
                      <span className="font-semibold text-sm">Filtros Avançados</span>
                      <p className="text-xs text-muted-foreground">
                        {Math.min(filteredLeads.length, paginationTotal)} de {paginationTotal} leads
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {(searchTerm || campaignFilter !== "all" || statusFilter !== "all" || contactResultFilter !== "all" || qualificationFilter !== "all" || dateFrom || dateTo) && (
                      <Badge variant="secondary" className="gap-1">
                        <span className="text-xs">
                          {[
                            searchTerm && "Pesquisa",
                            campaignFilter !== "all" && "Campanha",
                            statusFilter !== "all" && "Status",
                            contactResultFilter !== "all" && "Resultado",
                            qualificationFilter !== "all" && t('leads.qualificationType.label'),
                            (dateFrom || dateTo) && "Data"
                          ].filter(Boolean).length} filtros ativos
                        </span>
                      </Badge>
                    )}
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      className="h-8 text-xs hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => {
                        setSearchTerm("");
                        setCampaignFilter("all");
                        setStatusFilter("all");
                        setContactResultFilter("all");
                        setSourceFilter("all");
                        setQualificationFilter("all");
                        setDateFrom(undefined);
                        setDateTo(undefined);
                      }}
                    >
                      <X className="h-3 w-3 mr-1" />
                      Limpar Tudo
                    </Button>
                  </div>
                </div>
                
                {/* Main Search */}
                <div className="mb-4">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input
                      placeholder="Pesquisar por nome, email, telefone, campanha..."
                      value={searchTerm}
                      onChange={e => setSearchTerm(e.target.value)}
                      className="pl-10 h-10 bg-background border-muted-foreground/20"
                    />
                    {searchTerm && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="absolute right-2 top-1/2 -translate-y-1/2 h-6 w-6"
                        onClick={() => setSearchTerm("")}
                      >
                        <X className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                  {searchTerm.length > 0 && searchTerm.length < 3 && (
                    <p className="text-xs text-muted-foreground mt-1">Digite pelo menos 3 caracteres para pesquisar</p>
                  )}
                </div>

                {/* Only Mine Toggle + Filter Grid */}
                <div className="flex items-end gap-3 mb-3">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-muted-foreground font-medium">Meus</span>
                    <div className="flex items-center gap-1.5 h-9">
                      <Switch checked={onlyMine} onCheckedChange={setOnlyMine} className="scale-75" />
                      <span className={cn("text-xs font-medium", onlyMine ? "text-primary" : "text-muted-foreground")}>Só os meus</span>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
                  {/* Campaign Filter */}
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Campanha</Label>
                    <Select value={campaignFilter} onValueChange={setCampaignFilter}>
                      <SelectTrigger className="h-9 bg-background">
                        <SelectValue placeholder="Todas" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas Campanhas</SelectItem>
                        {campaigns.map(c => (
                          <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Status Filter */}
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Status</Label>
                    <Select value={statusFilter} onValueChange={setStatusFilter}>
                      <SelectTrigger className="h-9 bg-background">
                        <SelectValue placeholder="Todos" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todos Status</SelectItem>
                        {workflowStages.length > 0 ? (
                          workflowStages.map(stage => (
                            <SelectItem key={stage.id} value={stage.name}>
                              <div className="flex items-center gap-2">
                                <div className="w-2 h-2 rounded-full" style={{ backgroundColor: stage.color }} />
                                {stage.label}
                              </div>
                            </SelectItem>
                          ))
                        ) : (
                          <>
                            <SelectItem value="new">{t('contactResults.statuses.new')}</SelectItem>
                            <SelectItem value="contacted">{t('contactResults.statuses.contacted')}</SelectItem>
                            
                            <SelectItem value="callback_scheduled">Callback Agendado</SelectItem>
                            <SelectItem value="visit_scheduled">Visita Agendada</SelectItem>
                            <SelectItem value="qualified">{t('contactResults.statuses.qualified')}</SelectItem>
                            <SelectItem value="converted">{t('contactResults.statuses.converted')}</SelectItem>
                            <SelectItem value="rejected">{t('contactResults.statuses.rejected')}</SelectItem>
                            <SelectItem value="lost">{t('contactResults.statuses.lost')}</SelectItem>
                          </>
                        )}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Contact Result Filter */}
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Resultado Contacto</Label>
                    <Select value={contactResultFilter} onValueChange={setContactResultFilter}>
                      <SelectTrigger className="h-9 bg-background">
                        <SelectValue placeholder="Todos" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todos Resultados</SelectItem>
                        <SelectItem value="none">Sem Contacto</SelectItem>
                        {contactResults.map(r => (
                          <SelectItem key={r.id} value={r.id}>
                            <div className="flex items-center gap-2">
                              <div className="w-2 h-2 rounded-full" style={{ backgroundColor: r.color }} />
                              {r.name}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Assigned To Filter */}
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">{t('leads.assignedTo')}</Label>
                    <Select value={assignedToFilter} onValueChange={setAssignedToFilter}>
                      <SelectTrigger className="h-9 bg-background">
                        <SelectValue placeholder="Todos" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todos</SelectItem>
                        <SelectItem value="unassigned">Não Atribuído</SelectItem>
                        {assignableCompanyUsers.map(u => (
                          <SelectItem key={u.id} value={u.id}>
                            <div className="flex items-center gap-2">
                              <User className="w-3 h-3" />
                              {u.name}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Source / Origem Filter */}
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Origem</Label>
                    <Select value={sourceFilter} onValueChange={setSourceFilter}>
                      <SelectTrigger className="h-9 bg-background">
                        <SelectValue placeholder="Todas" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas Origens</SelectItem>
                        <SelectItem value="none">Sem Origem</SelectItem>
                        {sourceOptions.map((s) => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Qualification Type Filter (SQL/MQL) — orthogonal to Status,
                      applied additionally (AND'ed) via applyLeadsServerFilters. */}
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">{t('leads.qualificationType.label')}</Label>
                    <Select value={qualificationFilter} onValueChange={setQualificationFilter}>
                      <SelectTrigger className="h-9 bg-background">
                        <SelectValue placeholder="Todos" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todos</SelectItem>
                        <SelectItem value="sql">{t('leads.qualificationType.sql')}</SelectItem>
                        <SelectItem value="mql">{t('leads.qualificationType.mql')}</SelectItem>
                        <SelectItem value="unclassified">{t('leads.qualificationType.unclassified')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Sobre que data o intervalo abaixo filtra. Sem isto o filtro
                      estava preso a data de criacao, e era impossivel pedir
                      "leads contactadas neste periodo": uma lead criada no mes
                      anterior e contactada este mes nunca aparecia. */}
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Filtrar data por</Label>
                    <Select value={dateField} onValueChange={(v) => setDateField(v as LeadsDateField)}>
                      <SelectTrigger className="h-9 bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="created_at">Data de criação</SelectItem>
                        <SelectItem value="last_contact_at">Data do último contacto</SelectItem>
                        <SelectItem value="ambos">Criada e contactada no período</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Date From */}
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Data Início</Label>
                    <Popover modal={false}>
                      <PopoverTrigger asChild>
                        <Button
                          variant="outline"
                          className={cn(
                            "h-9 w-full justify-start text-left font-normal bg-background",
                            !dateFrom && "text-muted-foreground"
                          )}
                        >
                          <CalendarIcon className="mr-2 h-4 w-4" />
                          {dateFrom ? format(dateFrom, "dd/MM/yyyy") : "Selecionar"}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar
                          mode="single"
                          selected={dateFrom}
                          onSelect={setDateFrom}
                          initialFocus
                          locale={pt}
                        />
                      </PopoverContent>
                    </Popover>
                  </div>

                  {/* Date To */}
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Data Fim</Label>
                    <Popover modal={false}>
                      <PopoverTrigger asChild>
                        <Button
                          variant="outline"
                          className={cn(
                            "h-9 w-full justify-start text-left font-normal bg-background",
                            !dateTo && "text-muted-foreground"
                          )}
                        >
                          <CalendarIcon className="mr-2 h-4 w-4" />
                          {dateTo ? format(dateTo, "dd/MM/yyyy") : "Selecionar"}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar
                          mode="single"
                          selected={dateTo}
                          onSelect={setDateTo}
                          initialFocus
                          locale={pt}
                        />
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>

                {/* Active Filters Pills */}
                {(searchTerm || onlyMine || campaignFilter !== "all" || statusFilter !== "all" || contactResultFilter !== "all" || qualificationFilter !== "all" || dateFrom || dateTo) && (
                  <div className="flex flex-wrap gap-2 mt-4 pt-4 border-t">
                    {onlyMine && (
                      <Badge variant="secondary" className="gap-1 pr-1">
                        <span>Só os meus</span>
                        <Button variant="ghost" size="icon" className="h-4 w-4 hover:bg-transparent" onClick={() => setOnlyMine(false)}>
                          <X className="h-3 w-3" />
                        </Button>
                      </Badge>
                    )}
                    {searchTerm && (
                      <Badge variant="secondary" className="gap-1 pr-1">
                        <span>Pesquisa: {searchTerm}</span>
                        <Button variant="ghost" size="icon" className="h-4 w-4 hover:bg-transparent" onClick={() => setSearchTerm("")}>
                          <X className="h-3 w-3" />
                        </Button>
                      </Badge>
                    )}
                    {campaignFilter !== "all" && (
                      <Badge variant="secondary" className="gap-1 pr-1">
                        <span>Campanha: {campaigns.find(c => c.id === campaignFilter)?.name}</span>
                        <Button variant="ghost" size="icon" className="h-4 w-4 hover:bg-transparent" onClick={() => setCampaignFilter("all")}>
                          <X className="h-3 w-3" />
                        </Button>
                      </Badge>
                    )}
                    {statusFilter !== "all" && (
                      <Badge variant="secondary" className="gap-1 pr-1">
                        <span>Status: {workflowStages.find(s => s.name === statusFilter)?.label || statusFilter}</span>
                        <Button variant="ghost" size="icon" className="h-4 w-4 hover:bg-transparent" onClick={() => setStatusFilter("all")}>
                          <X className="h-3 w-3" />
                        </Button>
                      </Badge>
                    )}
                    {contactResultFilter !== "all" && (
                      <Badge variant="secondary" className="gap-1 pr-1">
                        <span>Resultado: {contactResultFilter === "none" ? "Sem Contacto" : contactResults.find(r => r.id === contactResultFilter)?.name}</span>
                        <Button variant="ghost" size="icon" className="h-4 w-4 hover:bg-transparent" onClick={() => setContactResultFilter("all")}>
                          <X className="h-3 w-3" />
                        </Button>
                      </Badge>
                    )}
                    {qualificationFilter !== "all" && (
                      <Badge variant="secondary" className="gap-1 pr-1">
                        <span>{t('leads.qualificationType.label')}: {t(`leads.qualificationType.${qualificationFilter}`)}</span>
                        <Button variant="ghost" size="icon" className="h-4 w-4 hover:bg-transparent" onClick={() => setQualificationFilter("all")}>
                          <X className="h-3 w-3" />
                        </Button>
                      </Badge>
                    )}
                    {dateFrom && (
                      <Badge variant="secondary" className="gap-1 pr-1">
                        <span>De: {format(dateFrom, "dd/MM/yy")}</span>
                        <Button variant="ghost" size="icon" className="h-4 w-4 hover:bg-transparent" onClick={() => setDateFrom(undefined)}>
                          <X className="h-3 w-3" />
                        </Button>
                      </Badge>
                    )}
                    {dateTo && (
                      <Badge variant="secondary" className="gap-1 pr-1">
                        <span>Até: {format(dateTo, "dd/MM/yy")}</span>
                        <Button variant="ghost" size="icon" className="h-4 w-4 hover:bg-transparent" onClick={() => setDateTo(undefined)}>
                          <X className="h-3 w-3" />
                        </Button>
                      </Badge>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Bulk Actions Bar */}
            <LeadsBulkActions
              selectedCount={selectedLeadIds.length}
              totalCount={filteredLeads.length}
              onSelectAll={selectAllFilteredLeads}
              onClearSelection={() => setSelectedLeadIds([])}
              onBulkStatusChange={handleBulkStatusChange}
              onBulkContactResultChange={handleBulkContactResultChange}
              onBulkAssigneeChange={handleBulkAssigneeChange}
              onBulkDelete={handleBulkDelete}
              workflowStages={workflowStages}
              contactResults={contactResults}
              companyUsers={assignableCompanyUsers}
              isDeleting={isBulkDeleting}
              isUpdating={isBulkUpdating}
            />

            {/* Leads Table / Kanban toggle */}
            <div className="flex items-center justify-between p-4 border-b flex-shrink-0" data-leads-table>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <span>{filteredLeads.length} leads</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 border rounded-md p-0.5">
                  <Button
                    size="sm"
                    variant={leadsSubView === "list" ? "default" : "ghost"}
                    className="h-7 gap-1.5 px-2"
                    onClick={() => setLeadsSubView("list")}
                  >
                    <List className="h-3.5 w-3.5" />
                    Lista
                  </Button>
                  <Button
                    size="sm"
                    variant={leadsSubView === "kanban" ? "default" : "ghost"}
                    className="h-7 gap-1.5 px-2"
                    onClick={() => setLeadsSubView("kanban")}
                  >
                    <Columns3 className="h-3.5 w-3.5" />
                    Kanban
                  </Button>
                </div>
                <LeadsTableColumns
                  campaignId={campaignFilter !== "all" ? campaignFilter : undefined}
                  fieldDefinitions={columnFieldDefinitions}
                  onColumnsChange={setVisibleColumns}
                />
              </div>
            </div>

            {leadsSubView === "list" && (
            <Card className="flex flex-col max-h-[calc(100vh-280px)] overflow-hidden">
              <div
                ref={leadsTableScrollRef}
                className="flex-1 min-h-0 overflow-auto leads-table-scroll"
              >
                  <Table density="compact" className="min-w-[1200px]" containerClassName="overflow-visible">
                    <TableHeader>
                      <TableRow className="bg-muted/30">
                        {/* Checkbox Column */}
                        <TableHead className="w-10 text-center">
                          <Checkbox
                            checked={isAllSelected}
                            ref={(el) => {
                              if (el) {
                                (el as HTMLButtonElement & { indeterminate?: boolean }).indeterminate = isSomeSelected;
                              }
                            }}
                            onCheckedChange={(checked) => {
                              if (checked) {
                                selectAllFilteredLeads();
                              } else {
                                setSelectedLeadIds([]);
                              }
                            }}
                            aria-label="Selecionar todos"
                          />
                        </TableHead>
                        {/* Configurable headers — mirrors the cell switch in
                            LeadTableRow.tsx, driven by the same visibleColumns
                            (order + visibility from "Personalizar Colunas"). */}
                        {visibleColumns.map(column => {
                          switch (column.key) {
                            case "phone_icon":
                              return (
                                <TableHead key={column.id} className="w-10 text-center">
                                  <MessageCircle className="h-4 w-4 mx-auto text-green-600" />
                                </TableHead>
                              );
                            case "last_contact_at":
                              return (
                                <TableHead
                                  key={column.id}
                                  className="cursor-pointer hover:bg-muted/50 select-none w-28"
                                  onClick={() => handleSort("last_contact_at")}
                                >
                                  <div className="flex items-center gap-1">
                                    <Clock className="h-3.5 w-3.5" />
                                    <span className="text-xs">Últ. Contacto</span>
                                    {renderSortIcon("last_contact_at")}
                                  </div>
                                </TableHead>
                              );
                            case "campaign":
                              if (campaignFilter !== "all") {
                                return (
                                  <Fragment key={column.id}>
                                    {displayColumns.slice(3).map(col => (
                                      <TableHead
                                        key={col.field_key}
                                        className="cursor-pointer hover:bg-muted/50 select-none"
                                        onClick={() => handleSort(col.field_key)}
                                      >
                                        <div className="flex items-center">
                                          {col.field_label}
                                          {renderSortIcon(col.field_key)}
                                        </div>
                                      </TableHead>
                                    ))}
                                  </Fragment>
                                );
                              }
                              return (
                                <TableHead
                                  key={column.id}
                                  className="cursor-pointer hover:bg-muted/50 select-none"
                                  onClick={() => handleSort("campaign")}
                                >
                                  <div className="flex items-center">Campanha{renderSortIcon("campaign")}</div>
                                </TableHead>
                              );
                            case "name":
                              return (
                                <TableHead
                                  key={column.id}
                                  className="cursor-pointer hover:bg-muted/50 select-none"
                                  onClick={() => handleSort("nome")}
                                >
                                  <div className="flex items-center">Nome{renderSortIcon("nome")}</div>
                                </TableHead>
                              );
                            case "phone":
                              return (
                                <TableHead
                                  key={column.id}
                                  className="cursor-pointer hover:bg-muted/50 select-none"
                                  onClick={() => handleSort("telefone")}
                                >
                                  <div className="flex items-center">Telefone{renderSortIcon("telefone")}</div>
                                </TableHead>
                              );
                            case "pipeline":
                              return (
                                <TableHead key={column.id}>
                                  <div className="flex items-center">Pipeline</div>
                                </TableHead>
                              );
                            case "email":
                              return (
                                <TableHead
                                  key={column.id}
                                  className="cursor-pointer hover:bg-muted/50 select-none"
                                  onClick={() => handleSort("email")}
                                >
                                  <div className="flex items-center">Email{renderSortIcon("email")}</div>
                                </TableHead>
                              );
                            case "status":
                              return (
                                <TableHead
                                  key={column.id}
                                  className="cursor-pointer hover:bg-muted/50 select-none"
                                  onClick={() => handleSort("status")}
                                >
                                  <div className="flex items-center">Status{renderSortIcon("status")}</div>
                                </TableHead>
                              );
                            case "created_at":
                              return (
                                <TableHead
                                  key={column.id}
                                  className="cursor-pointer hover:bg-muted/50 select-none w-28"
                                  onClick={() => handleSort("created_at")}
                                >
                                  <div className="flex items-center">Criado{renderSortIcon("created_at")}</div>
                                </TableHead>
                              );
                            case "source":
                              return (
                                <TableHead
                                  key={column.id}
                                  className="w-32 cursor-pointer hover:bg-muted/50 select-none"
                                  onClick={() => handleSort("source")}
                                >
                                  <div className="flex items-center">Origem{renderSortIcon("source")}</div>
                                </TableHead>
                              );
                            case "assigned_to":
                              return (
                                <TableHead key={column.id} className="w-36">
                                  <div className="flex items-center">{t('leads.assignedTo')}</div>
                                </TableHead>
                              );
                            case "days_without_contact":
                              return (
                                <TableHead key={column.id} className="w-32">
                                  <div className="flex items-center gap-1">
                                    <Clock className="h-3.5 w-3.5" />
                                    <span className="text-xs">Dias s/ contacto</span>
                                  </div>
                                </TableHead>
                              );
                            default:
                              return (
                                <TableHead
                                  key={column.id}
                                  className="cursor-pointer hover:bg-muted/50 select-none"
                                  onClick={() => handleSort(column.key)}
                                >
                                  <div className="flex items-center">
                                    {column.label}
                                    {renderSortIcon(column.key)}
                                  </div>
                                </TableHead>
                              );
                          }
                        })}
                        {/* Actions Column - Last */}
                        <TableHead className="text-right sticky right-0 bg-muted/30 z-10 min-w-[180px]">Ações</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {loading ? (
                        <TableRow>
                          <TableCell colSpan={2 + visibleColumns.length} className="text-center py-8">
                            <OlyviaLoader size={28} text="A carregar..." />
                          </TableCell>
                        </TableRow>
                      ) : filteredLeads.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={2 + visibleColumns.length} className="text-center py-8 text-muted-foreground">
                            {campaigns.length === 0 && globalTotal === 0 ? (
                              <div className="space-y-2">
                                <p>Nenhuma campanha configurada. Crie uma campanha primeiro.</p>
                              </div>
                            ) : (
                              "Nenhuma lead encontrada"
                            )}
                          </TableCell>
                        </TableRow>
                      ) : (
                        filteredLeads.map(lead => {
                          // Mesma funcao que a ordenacao usa, para o que se ve e o
                          // que ordena nao poderem divergir.
                          const { name, phone, email } = leadDisplayValues(lead);
                          const isSelected = selectedLeadIds.includes(lead.id);

                          return (
                            <LeadTableRow
                              key={lead.id}
                              lead={lead}
                              isSelected={isSelected}
                              name={name}
                              phone={phone}
                              email={email}
                              campaignFilter={campaignFilter}
                              displayColumns={displayColumns}
                              visibleColumns={visibleColumns}
                              pipelineData={lead.entity_id ? leadPipelineData[lead.entity_id] : undefined}
                              campanhaSinais={lead.entity_id ? campanhaPorEntidade?.get(lead.entity_id) : undefined}
                              getStatusColor={getStatusColor}
                              getStatusLabel={getStatusLabel}
                              getEffectiveStatus={getEffectiveStatus}
                              getContactResultInfo={getContactResultInfo}
                              resolveFieldValue={resolveFieldValue}
                              onSelect={toggleLeadSelection}
                              onViewDetails={handleRowViewDetails}
                              onContact={handleRowContact}
                              onEdit={handleRowEdit}
                              onCreateDeal={handleCreateDealFromLead}
                              onConvertToClient={handleRowConvertToClient}
                              onDuplicate={handleRowDuplicate}
                              onDelete={handleDeleteLead}
                              onEmail={handleRowEmail}
                              onWhatsApp={handleRowWhatsApp}
                              onReassignVisit={handleRowReassignVisit}
                              t={t}
                            />
                          );
                        })
                      )}
                    </TableBody>
                  </Table>

                  {/* Infinite Scroll Trigger + Loading indicator */}
                  <div 
                    ref={loadMoreRef} 
                    className="py-4 flex items-center justify-center"
                  >
                    {loadingMore && !loading && (
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <OlyviaLoader size={20} inline />
                        <span className="text-sm">A carregar mais...</span>
                      </div>
                    )}
                    {!loadingMore && effectiveHasMore && filteredLeads.length > 0 && (
                      <span className="text-xs text-muted-foreground">
                        A mostrar {Math.min(filteredLeads.length, paginationTotal)} de {paginationTotal} leads
                      </span>
                    )}
                    {!effectiveHasMore && filteredLeads.length > 0 && (
                      <span className="text-xs text-muted-foreground">
                        Todos os {paginationTotal} leads carregados
                      </span>
                    )}
                  </div>
              </div>
            </Card>
            )}

            {leadsSubView === "kanban" && (
              <div className="space-y-4">
                {kanbanTruncated && (
                  <div className="text-xs text-muted-foreground bg-muted/50 border rounded-md px-3 py-2">
                    A mostrar as {KANBAN_LEADS_LIMIT} leads mais recentes que correspondem aos filtros atuais. Refina os filtros para ver leads mais antigas.
                  </div>
                )}
                {kanbanLoading ? (
                  <div className="flex items-center justify-center py-16 text-muted-foreground">
                    A carregar kanban...
                  </div>
                ) : workflowStages.length === 0 ? (
                  <div className="flex items-center justify-center py-16 text-muted-foreground">
                    Configura as fases do workflow de leads para usar o kanban.
                  </div>
                ) : (
                  <LeadsKanbanView
                    leads={kanbanLeads.map(lead => {
                      // Mesma funcao da lista e da ordenacao.
                      const { name, phone, email } = leadDisplayValues(lead);
                      return {
                        id: lead.id,
                        created_at: lead.created_at,
                        campaigns: lead.campaigns,
                        assigned_user: lead.assigned_user,
                        name,
                        phone,
                        email: email || null,
                      };
                    })}
                    stages={workflowStages.filter(s => s.is_active !== false)}
                    getStageIdForLead={(leadId) => {
                      const lead = kanbanLeads.find(l => l.id === leadId);
                      if (!lead) return undefined;
                      // Prefer workflow_stage_id (kept in sync with the configurable rule
                      // engine by recompute_leads_v2_buckets / auto_advance - see
                      // migrations 20261110540000/20261110570000) so the Kanban obeys
                      // whatever reached_when rules the org has configured, not just the
                      // raw literal status. Falls back to a literal-status match only for
                      // leads that were never resolved (workflow_stage_id still null).
                      const stageId = (lead as any).workflow_stage_id as string | null | undefined;
                      if (stageId && workflowStages.some(s => s.id === stageId)) {
                        return stageId;
                      }
                      const effectiveStatus = getEffectiveStatus(lead);
                      return workflowStages.find(s => s.name === effectiveStatus)?.id;
                    }}
                    onStageDrop={handleKanbanStageDrop}
                    onViewDetails={(leadId) => {
                      const lead = kanbanLeads.find(l => l.id === leadId);
                      if (lead) handleRowViewDetails(lead);
                    }}
                  />
                )}
              </div>
            )}
          </TabsContent>
        </Tabs>

        {/* Lead Details Dialog — Enhanced */}
        <Dialog open={showDetails} onOpenChange={setShowDetails}>
          <DialogContent className="max-w-5xl max-h-[92vh] overflow-hidden p-0">
            <div className="overflow-y-auto max-h-[92vh] px-6 py-5 space-y-4">
            {selectedLead && (() => {
              const fieldValues = selectedLead.field_values || {};
              const LEAD_FIELD_ALIASES: Record<string, string[]> = {
                name: ['name', 'nome', 'full_name', 'nome_completo', 'first_name', 'primeiro_nome', 'client_name', 'nome_cliente', 'contacto', 'contact_name', 'firstname', 'lastname', 'last_name'],
                email: ['email', 'e-mail', 'email_address', 'mail', 'e_mail', 'po_email'],
                phone: ['phone', 'telefone', 'tel', 'telemovel', 'mobile', 'celular', 'po_telefone'],
                address: ['address', 'morada', 'endereco', 'rua', 'endereço', 'street', 'po_morada'],
                city: ['city', 'cidade', 'localidade', 'concelho', 'po_localidade'],
                postal_code: ['postal_code', 'codigo_postal', 'cp', 'cep', 'postalcode', 'zip', 'po_codigo_postal'],
              };
              const normalizeStr = (str: string): string => str.toLowerCase().replace(/[-_\s]/g, '');
              const isEmptyPlaceholder = (v: string) => /^[-–—.,\s]*$/.test(v);
              const findLeadFieldValue = (aliases: string[]): string | null => {
                const normalizedAliases = aliases.map(normalizeStr);
                for (const key of Object.keys(fieldValues)) {
                  if (key === '_meta') continue;
                  const normalizedKey = normalizeStr(key);
                  if (normalizedAliases.some(alias => normalizedKey === alias || normalizedKey.includes(alias) || alias.includes(normalizedKey))) {
                    const value = fieldValues[key];
                    if (value && typeof value === 'string' && value.trim() && !isEmptyPlaceholder(value.trim())) return value.trim();
                  }
                }
                return null;
              };

              const identity = selectedLead.entity_id ? getIdentity(selectedLead.entity_id) : null;
              const leadName = getEntityDisplayName(identity, findLeadFieldValue(LEAD_FIELD_ALIASES.name) || "Lead");
              const leadEmail = identity?.email || findLeadFieldValue(LEAD_FIELD_ALIASES.email);
              const leadPhone = identity?.phone || findLeadFieldValue(LEAD_FIELD_ALIASES.phone);
              const leadAddress = identity?.address || findLeadFieldValue(LEAD_FIELD_ALIASES.address);
              const leadCity = identity?.city || findLeadFieldValue(LEAD_FIELD_ALIASES.city);
              const leadPostalCode = identity?.postal_code || findLeadFieldValue(LEAD_FIELD_ALIASES.postal_code);
              const fullAddress = [leadAddress, leadPostalCode, leadCity].filter(Boolean).join(', ') || null;

              const assignedUser = companyUsers.find(u => u.id === selectedLead.assigned_to);
              const assignedUserName = assignedUser?.name || null;

              // Health score for this lead
              const selectedEntityId = selectedLead.entity_id || "";
              const selectedResultObj = contactResults.find(r => r.id === selectedLead.last_contact_result);
              const healthScore = calculateLeadHealthScore({
                lastContactResultName: selectedResultObj?.name || null,
                lastContactAt: selectedLead.last_contact_at || null,
                createdAt: selectedLead.created_at,
                status: selectedLead.status,
                contactAttempts: selectedLead.contact_attempts || 0,
              });

              // Next action from entity_interactions
              const nextAction: { description: string; date: string } | null = null; // populated from interactions if available

              const getStatusLabel = (s: string) => {
                const stage = workflowStages.find(ws => ws.name === s);
                return stage?.label || s;
              };
              const getStatusColorLocal = (s: string) => {
                if (s === 'new') return 'border-blue-500 text-blue-600';
                if (s === 'contacted') return 'border-green-500 text-green-600';
                if (s === 'qualified') return 'border-purple-500 text-purple-600';
                if (s === 'converted') return 'border-emerald-500 text-emerald-600';
                if (s === 'lost' || s === 'rejected') return 'border-red-500 text-red-600';
                return 'border-primary text-primary';
              };

              return (
                <>
                  {/* HEADER */}
                  <LeadDetailHeader
                    leadName={leadName}
                    status={selectedLead.status}
                    source={selectedLead.source}
                    tags={selectedLead.tags}
                    healthScore={healthScore}
                    campaignName={selectedLead.campaigns?.name || null}
                    qualificationType={selectedLead.qualification_type || null}
                    getStatusLabel={getStatusLabel}
                    getStatusColor={getStatusColorLocal}
                    onClose={() => setShowDetails(false)}
                  />

                  {/* PIPELINE BAR */}
                  <LeadPipelineBar
                    currentStatus={selectedLead.status}
                    currentStageId={selectedLeadResolvedStage?.resolved_stage_id ?? null}
                    workflowStages={workflowStages}
                    furthestProgressStageId={selectedLeadResolvedStage?.furthest_progress_stage_id ?? null}
                  />

                  {/* SUMMARY BAR */}
                  <LeadSummaryBar
                    source={selectedLead.source}
                    lastInteractionAt={selectedLead.last_contact_at || null}
                    interactionCount={leadInteractionCounts[selectedEntityId] || 0}
                    createdAt={selectedLead.created_at}
                    nextAction={nextAction}
                  />

                  {/* SMART SUGGESTION */}
                  <LeadSmartSuggestion
                    lastInteractionAt={selectedLead.last_contact_at || null}
                    hasActiveDeal={leadDealEntityIds.has(selectedEntityId)}
                    hasNextAction={false}
                    status={selectedLead.status}
                    leadName={leadName}
                    onCall={() => {
                      setShowDetails(false);
                      openContactDialogForLead(selectedLead);
                    }}
                    onCreateDeal={async () => {
                      if (!selectedLead || !activeCompanyId) return;
                      const result = await createDealFromLead({
                        lead_id: selectedLead.id,
                        title: `Pedido - ${leadName}`,
                        organization_id: selectedLead.organization_id,
                        root_organization_id: selectedLead.root_organization_id || selectedLead.organization_id,
                        entity_id: selectedLead.entity_id || undefined,
                      });
                      if (result?.created_id) {
                        setShowDetails(false);
                        navigate(`/deals?open=${result.created_id}`);
                      }
                    }}
                  />

                  {/* CAMPANHA DE EMAILS: pediu presente / mostrou interesse */}
                  <CampanhaCartao
                    sinais={campanhaPorEntidade?.get(selectedEntityId)}
                    leadPhone={leadPhone || null}
                    leadEmail={leadEmail || null}
                  />

                  {/* TABS */}
                  <Tabs value={detailTab} onValueChange={setDetailTab} className="w-full">
                    <div className="overflow-x-auto">
                      <TabsList className="inline-flex w-auto min-w-full">
                        <TabsTrigger value="info">Info</TabsTrigger>
                        <TabsTrigger value="forms">Formulários ({leadDetailFormSubmissions.length})</TabsTrigger>
                        <TabsTrigger value="edit">Editar</TabsTrigger>
                        <TabsTrigger value="deals">Negócios</TabsTrigger>
                        <TabsTrigger value="quotes">Orçamentos</TabsTrigger>
                        <TabsTrigger value="proposals">Propostas</TabsTrigger>
                        <TabsTrigger value="contracts">Contratos</TabsTrigger>
                        <TabsTrigger value="emails">Emails</TabsTrigger>
                        <TabsTrigger value="notes">📝 Notas</TabsTrigger>
                        <TabsTrigger value="timeline">📜 Timeline</TabsTrigger>
                        <TabsTrigger value="scoring">📈 Scoring</TabsTrigger>
                        <TabsTrigger value="journey">🗺 Percurso</TabsTrigger>
                      </TabsList>
                    </div>

                    {/* TAB: INFO */}
                    <TabsContent value="info" className="mt-4">
                      <LeadInfoTab
                        lead={selectedLead}
                        fieldDefs={fieldDefs.filter(f => !isMappedToBaseLeadField(f))}
                        fieldValues={fieldValues}
                        leadName={leadName}
                        leadEmail={leadEmail}
                        leadPhone={leadPhone}
                        leadAddress={fullAddress}
                        status={selectedLead.status}
                        source={selectedLead.source}
                        assignedUserName={assignedUserName}
                        resolveFieldValue={resolveFieldValue}
                        deals={leadDetailDeals}
                        nextAction={nextAction}
                        onCreateDeal={async () => {
                          if (!selectedLead || !activeCompanyId) return;
                          const result = await createDealFromLead({
                            lead_id: selectedLead.id,
                            title: `Pedido - ${leadName}`,
                            organization_id: selectedLead.organization_id,
                            root_organization_id: selectedLead.root_organization_id || selectedLead.organization_id,
                            entity_id: selectedLead.entity_id || undefined,
                          });
                          if (result?.created_id) {
                            setShowDetails(false);
                            navigate(`/deals?open=${result.created_id}`);
                          }
                        }}
                        onScheduleAction={() => {
                          setShowDetails(false);
                          openContactDialogForLead(selectedLead);
                        }}
                      />
                    </TabsContent>

                    {/* TAB: FORMS */}
                    <TabsContent value="forms" className="mt-4">
                      {leadDetailFormsLoading ? (
                        <div className="flex justify-center py-8"><OlyviaLoader size={20} inline /></div>
                      ) : leadDetailFormSubmissions.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-8">Sem submissões de formulário associadas a esta lead</p>
                      ) : (
                        <div className="space-y-3">
                          {leadDetailFormSubmissions.map((card: LeadFormCard) => {
                            const entries = Object.entries(card.fieldValues || {}).filter(
                              ([key]) => key !== "_meta",
                            );
                            const isSubmission = card.kind === "submission";
                            return (
                              <Card
                                key={card.key}
                                className="border-l-4"
                                style={{ borderLeftColor: isSubmission ? "hsl(var(--muted-foreground))" : "hsl(var(--primary))" }}
                              >
                                <CardContent className="py-3 px-4 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-sm font-medium flex items-center gap-1.5">
                                      {isSubmission
                                        ? <FileText className="w-3.5 h-3.5 text-muted-foreground" />
                                        : <Workflow className="w-3.5 h-3.5 text-primary" />}
                                      {card.campaignName || "Sem campanha"}
                                    </p>
                                    <div className="flex items-center gap-2">
                                      {card.source && <span className="text-[10px] text-muted-foreground">{card.source}</span>}
                                      {/* Uma lead tem fase do funil; uma submissão tem estado de revisão. */}
                                      {isSubmission ? (
                                        <>
                                          <Badge variant="secondary" className="text-[10px]">Submissão</Badge>
                                          {card.reviewState && (
                                            <Badge
                                              variant={card.reviewState === "pending" ? "destructive" : "outline"}
                                              className="text-[10px]"
                                            >
                                              {LEAD_FORM_REVIEW_LABELS[card.reviewState]}
                                            </Badge>
                                          )}
                                        </>
                                      ) : (
                                        card.stageLabel && <Badge variant="outline" className="text-[10px] capitalize">{card.stageLabel}</Badge>
                                      )}
                                      {card.createdAt && (
                                        <span className="text-[10px] text-muted-foreground">
                                          {new Date(card.createdAt).toLocaleString("pt-PT")}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {/* Porque é que isto não criou lead nova. Sem esta linha o
                                      cartão mostra o que a pessoa preencheu e não explica nada. */}
                                  {card.matchReason && !card.conflictEntities && (
                                    <p className="text-[11px] text-muted-foreground flex items-start gap-1.5">
                                      <Link2 className="w-3.5 h-3.5 shrink-0 mt-px" />
                                      <span>{card.matchReason}</span>
                                    </p>
                                  )}

                                  {/* CONFLITO (06): o email aponta para uma entidade e o telefone para outra. */}
                                  {card.conflictEntities && (
                                    <div className="rounded-md border border-dashed border-amber-500/60 bg-amber-500/5 px-3 py-2 space-y-1">
                                      <p className="text-[11px] font-medium text-amber-700 flex items-center gap-1.5">
                                        <AlertCircle className="w-3.5 h-3.5" />
                                        Conflito: o email e o telefone apontam para pessoas diferentes
                                      </p>
                                      <div className="flex flex-wrap gap-1.5">
                                        {card.conflictEntities.map((entity) => (
                                          <Badge key={entity.id} variant="outline" className="text-[10px] border-amber-500/60">
                                            {entity.name}
                                          </Badge>
                                        ))}
                                      </div>
                                    </div>
                                  )}

                                  {/* Dado novo que a submissão trouxe e que NUNCA foi gravado na ficha. */}
                                  {(card.unsavedEmail || card.unsavedPhone) && (
                                    <div className="rounded-md border border-dashed px-3 py-2 space-y-1">
                                      {card.unsavedEmail && (
                                        <div className="flex items-center gap-2 text-xs">
                                          <Mail className="w-3.5 h-3.5 text-muted-foreground" />
                                          <span className="font-medium">{sanitizeFieldValue(card.unsavedEmail)}</span>
                                          <Badge variant="outline" className="text-[10px]">não gravado</Badge>
                                        </div>
                                      )}
                                      {card.unsavedPhone && (
                                        <div className="flex items-center gap-2 text-xs">
                                          <Phone className="w-3.5 h-3.5 text-muted-foreground" />
                                          <span className="font-medium">{sanitizeFieldValue(card.unsavedPhone)}</span>
                                          <Badge variant="outline" className="text-[10px]">não gravado</Badge>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                                    {entries.map(([key, value]) => {
                                      const resolvedValue = card.districtFieldKeys?.has(key)
                                        ? card.districtNameById?.[value as string] ?? value
                                        : value;
                                      return (
                                        <div key={key} className="flex items-baseline justify-between gap-2 text-xs border-b border-dashed py-1">
                                          <span className="text-muted-foreground">{card.fieldLabels?.[key] || humanizeFormFieldKey(key)}</span>
                                          <span className="font-medium text-right">{sanitizeFieldValue(resolvedValue)}</span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </CardContent>
                              </Card>
                            );
                          })}
                        </div>
                      )}
                    </TabsContent>

                    {/* TAB: EDIT */}
                    <TabsContent value="edit" className="mt-4">
                      <div className="text-center py-4">
                        <Button 
                          variant="outline"
                          onClick={() => {
                            setShowDetails(false);
                            setShowEditDialog(true);
                          }}
                        >
                          <Pencil className="w-4 h-4 mr-2" />
                          Abrir formulário de edição
                        </Button>
                      </div>
                    </TabsContent>

                    {/* TAB: DEALS */}
                    <TabsContent value="deals" className="mt-4">
                      <div className="space-y-4">
                        {leadDetailFinanceLoading ? (
                          <div className="flex justify-center py-8"><OlyviaLoader size={20} inline /></div>
                        ) : leadDetailDeals.length === 0 ? (
                          <p className="text-sm text-muted-foreground text-center py-4">Sem pedidos de proposta associados a esta lead</p>
                        ) : (
                          <div className="space-y-3">
                            {leadDetailDeals.map((deal: any) => (
                              <Card key={deal.id} className="border-l-4" style={{ borderLeftColor: deal.stages?.color || "hsl(var(--primary))" }}>
                                <CardContent className="py-3 px-4 flex items-center justify-between">
                                  <div>
                                    <p className="text-sm font-medium">{deal.title}</p>
                                    <div className="flex items-center gap-2 mt-0.5">
                                      {deal.stages && (
                                        <Badge variant="outline" className="text-[10px]" style={{ borderColor: deal.stages.color, color: deal.stages.color }}>
                                          {deal.stages.name}
                                        </Badge>
                                      )}
                                      {deal.probability != null && <span className="text-[10px] text-amber-600">{deal.probability}%</span>}
                                    </div>
                                  </div>
                                  <p className="text-sm font-bold text-green-600">€{Number(deal.value || 0).toLocaleString("pt-PT")}</p>
                                </CardContent>
                              </Card>
                            ))}
                          </div>
                        )}
                        <button
                          onClick={async () => {
                            if (!selectedLead || !activeCompanyId) return;
                            const result = await createDealFromLead({
                              lead_id: selectedLead.id,
                              title: `Pedido - ${leadName}`,
                              organization_id: selectedLead.organization_id,
                              root_organization_id: selectedLead.root_organization_id || selectedLead.organization_id,
                              entity_id: selectedLead.entity_id || undefined,
                            });
                            if (result?.created_id) {
                              setShowDetails(false);
                              navigate(`/deals?open=${result.created_id}`);
                            }
                          }}
                          className="w-full text-center text-xs text-muted-foreground hover:text-foreground border border-dashed rounded-md py-2"
                        >
                          + Novo Pedido de Proposta
                        </button>
                      </div>
                    </TabsContent>

                    {/* TAB: PROPOSALS */}
                    <TabsContent value="proposals" className="mt-4">
                      {leadDetailFinanceLoading ? (
                        <div className="flex justify-center py-8"><OlyviaLoader size={20} inline /></div>
                      ) : leadDetailProposals.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-8">Sem propostas associadas a esta lead</p>
                      ) : (
                        <div className="space-y-3">
                          {leadDetailProposals.map((p: any) => (
                            <Card key={p.id}>
                              <CardContent className="py-3 px-4 flex items-center justify-between">
                                <div>
                                  <p className="text-sm font-medium">{p.title}</p>
                                  <div className="flex items-center gap-2 mt-0.5">
                                    <Badge variant="outline" className="text-[10px]">
                                      {p.status === "sent" ? "Enviada" : p.status === "accepted" ? "Aceite" : p.status === "draft" ? "Rascunho" : p.status}
                                    </Badge>
                                    {p.created_at && <span className="text-[10px] text-muted-foreground">{new Date(p.created_at).toLocaleDateString("pt-PT")}</span>}
                                  </div>
                                </div>
                                <p className="text-sm font-bold">€{Number(p.value || 0).toLocaleString("pt-PT")}</p>
                              </CardContent>
                            </Card>
                          ))}
                        </div>
                      )}
                    </TabsContent>

                    {/* TAB: QUOTES */}
                    <TabsContent value="quotes" className="mt-4">
                      {leadDetailFinanceLoading ? (
                        <div className="flex justify-center py-8"><OlyviaLoader size={20} inline /></div>
                      ) : leadDetailQuotes.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-8">Sem orçamentos associados a esta lead</p>
                      ) : (
                        <div className="space-y-3">
                          {leadDetailQuotes.map((q: any) => (
                            <Card key={q.id}>
                              <CardContent className="py-3 px-4 flex items-center justify-between">
                                <div>
                                  <p className="text-sm font-medium">{q.title || q.quote_number || "Orçamento"}</p>
                                  <div className="flex items-center gap-2 mt-0.5">
                                    {q.quote_number && <span className="text-[10px] text-muted-foreground">{q.quote_number}</span>}
                                    {q.estado && <Badge variant="outline" className="text-[10px]">{q.estado}</Badge>}
                                    {q.created_at && <span className="text-[10px] text-muted-foreground">{new Date(q.created_at).toLocaleDateString("pt-PT")}</span>}
                                  </div>
                                </div>
                                <p className="text-sm font-bold">€{Number(q.total || 0).toLocaleString("pt-PT")}</p>
                              </CardContent>
                            </Card>
                          ))}
                        </div>
                      )}
                    </TabsContent>

                    {/* TAB: CONTRACTS */}
                    <TabsContent value="contracts" className="mt-4">
                      {selectedLead.entity_id && selectedLead.organization_id ? (
                        <ClientContractsTab
                          entityId={selectedLead.entity_id}
                          clientId=""
                          organizationId={selectedLead.organization_id}
                        />
                      ) : (
                        <p className="text-sm text-muted-foreground text-center py-8">Sem contratos associados a esta lead</p>
                      )}
                    </TabsContent>

                    {/* TAB: EMAILS */}
                    <TabsContent value="emails" className="mt-4">
                      <p className="text-sm text-muted-foreground text-center py-8">Emails enviados a esta lead</p>
                    </TabsContent>

                    {/* TAB: TIMELINE */}
                    <TabsContent value="timeline" className="mt-4">
                      <LeadTimelineTab
                        entityId={selectedLead.entity_id || null}
                        organizationId={selectedLead.organization_id}
                        onRegisterCall={() => setShowRegisterActivityDialog(true)}
                        userMap={Object.fromEntries(companyUsers.map(u => [u.id, u.name]))}
                      />
                    </TabsContent>

                    {/* TAB: SCORING */}
                    <TabsContent value="scoring" className="mt-4">
                      <div className="space-y-6">
                        <div className="text-center space-y-1">
                          <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">📈 Health Score</h3>
                          <p className="text-4xl font-bold">{healthScore.score}<span className="text-lg text-muted-foreground">/100</span></p>
                          <p className={`text-sm font-medium ${healthScore.color}`}>{healthScore.label}</p>
                        </div>
                        <div className="space-y-3">
                          {[
                            { label: "📞 Resultado do contacto", value: healthScore.breakdown.contactResult, max: 35 },
                            { label: "📅 Dias sem contacto", value: healthScore.breakdown.daysSinceContact, max: 25 },
                            { label: "🔄 Fase no funil", value: healthScore.breakdown.funnelStage, max: 20 },
                            { label: "🎯 Tentativas vs resultado", value: healthScore.breakdown.attemptsVsResult, max: 20 },
                          ].map((item) => (
                            <div key={item.label} className="space-y-1">
                              <div className="flex justify-between text-xs">
                                <span>{item.label}</span>
                                <span className="font-semibold">{item.value}/{item.max}</span>
                              </div>
                              <div className="h-2 bg-muted rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${item.value >= item.max * 0.7 ? 'bg-green-500' : item.value >= item.max * 0.4 ? 'bg-yellow-500' : 'bg-red-500'}`}
                                  style={{ width: `${(item.value / item.max) * 100}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </TabsContent>

                    {/* TAB: JOURNEY */}
                    <TabsContent value="journey" className="mt-4">
                      <LeadJourneyTab
                        lead={selectedLead}
                        interactionCount={leadInteractionCounts[selectedEntityId] || 0}
                        dealCount={0}
                        dealValue={0}
                        organizationId={selectedLead.organization_id}
                        userId={scopeAnewUserId || scopeAuthUserId || ""}
                        onQualificationUpdated={handleLeadQualificationUpdated}
                      />
                    </TabsContent>

                    {/* TAB: NOTES */}
                    <TabsContent value="notes" className="mt-4">
                      {selectedLead.entity_id ? (
                        <ClientNotesTab entityId={selectedLead.entity_id} organizationId={selectedLead.organization_id || ""} />
                      ) : (
                        <p className="text-sm text-muted-foreground text-center py-8">Esta lead não tem entidade associada para registar notas.</p>
                      )}
                    </TabsContent>
                  </Tabs>

                  {/* ACTION BUTTONS */}
                  <div className="border-t pt-4 flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <PermissionGate permission="leads.edit">
                        <Button size="sm" variant="outline" onClick={() => { setShowDetails(false); setShowEditDialog(true); }}>
                          <Pencil className="w-3.5 h-3.5 mr-1" /> Editar
                        </Button>
                      </PermissionGate>
                      <Button size="sm" variant="outline" onClick={() => { setShowDetails(false); openContactDialogForLead(selectedLead); }}>
                        <Phone className="w-3.5 h-3.5 mr-1" /> Chamada
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => {
                        setEmailTarget({ id: selectedLead.entity_id || selectedLead.id, name: leadName, email: leadEmail || "", leadId: selectedLead.id, entityId: selectedLead.entity_id || undefined });
                        setShowEmailDialog(true);
                      }}>
                        <Mail className="w-3.5 h-3.5 mr-1" /> Email
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => {
                        setWhatsAppContext({
                          module: "leads",
                          recipientName: leadName,
                          recipientPhone: leadPhone || undefined,
                          leadId: selectedLead.id,
                          entityId: selectedLead.entity_id || undefined,
                          organizationId: selectedLead.organization_id || undefined,
                        });
                        setShowWhatsAppDialog(true);
                      }}>
                        <MessageCircle className="w-3.5 h-3.5 mr-1" /> WhatsApp
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setDetailTab("notes")}>
                        <StickyNote className="w-3.5 h-3.5 mr-1" /> Nota
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setShowScheduleVisitDialog(true)}>
                        <CalendarIcon className="w-3.5 h-3.5 mr-1" /> Agendar Visita
                      </Button>
                      <PermissionGate permission="deals.create">
                        <Button size="sm" variant="outline" onClick={async () => {
                          if (!selectedLead || !activeCompanyId) return;
                          const result = await createDealFromLead({
                            lead_id: selectedLead.id,
                            title: `Pedido - ${leadName}`,
                            organization_id: selectedLead.organization_id,
                            root_organization_id: selectedLead.root_organization_id || selectedLead.organization_id,
                            entity_id: selectedLead.entity_id || undefined,
                          });
                          if (result?.created_id) {
                            setShowDetails(false);
                            navigate(`/deals?open=${result.created_id}`);
                          }
                        }}>
                          <Target className="w-3.5 h-3.5 mr-1" /> Criar Pedido
                        </Button>
                      </PermissionGate>
                    </div>
                    {selectedLead.status !== "converted" && (
                      <div className="flex items-center gap-2">
                        <PermissionGate permission="leads.convert">
                          <Button size="sm" onClick={() => openConversionDialog(selectedLead, 'client')} className="bg-primary">
                            <Building2 className="w-3.5 h-3.5 mr-1" /> Converter para Cliente
                          </Button>
                        </PermissionGate>
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
            </div>
          </DialogContent>
        </Dialog>

        {/* Conversion Dialog - Simplified confirmation */}
        <Dialog open={showConversionDialog} onOpenChange={(open) => {
          if (!open) {
            setShowConversionDialog(false);
            setConversionLead(null);
            setConversionIdentity(null);
          }
        }}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Converter para Cliente</DialogTitle>
            </DialogHeader>
            
            <div className="space-y-4 py-4">
              <p className="text-sm text-muted-foreground">
                Estes são os dados da ficha da pessoa. A conversão muda o papel — não altera nenhum deles:
              </p>

              {conversionLead && (() => {
                // O que aqui aparece TEM de ser o que fica gravado. Ate 2026-09-03
                // este bloco adivinhava nome, email, telefone e morada a partir dos
                // `field_values` do formulario, com listas de sinonimos. Isso deixou
                // de ser verdade quando a conversao deixou de escrever na pessoa: o
                // dialogo mostrava "EmbedTracking" e a ficha mantinha outro nome. Um
                // pedido de confirmacao que mostra o valor errado e pior do que nao
                // mostrar nada -- da confianca falsa a quem confirma.
                const identity = conversionIdentity;

                // O nome da ficha: `display_name` primeiro, com first/last como
                // recurso para fichas antigas onde o display ficou por preencher.
                const nomeDaFicha = getEntityDisplayName(identity) || null;

                const telefoneDaFicha = identity?.phone
                  ? [identity.phone_country_code, identity.phone].filter(Boolean).join(' ')
                  : null;

                const moradaDaFicha =
                  [identity?.address, identity?.postal_code, identity?.city]
                    .filter(Boolean)
                    .join(', ') || null;

                const isEmpresa = isOrganizationEntity(identity?.type);

                const InfoRow = ({ icon: Icon, label, value, emptyLabel }: { icon: any; label: string; value: string | null; emptyLabel: string }) => (
                  <div className="flex items-center gap-3">
                    <Icon className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                    <div>
                      <p className="text-xs text-muted-foreground">{label}</p>
                      <p className="text-sm font-medium">
                        {value || <span className="text-muted-foreground italic">{emptyLabel}</span>}
                      </p>
                    </div>
                  </div>
                );

                if (conversionIdentityLoading) {
                  return (
                    <div className="p-4 bg-muted rounded-lg">
                      <p className="text-sm text-muted-foreground">A ler a ficha da pessoa...</p>
                    </div>
                  );
                }

                // Sem entidade nao ha ficha nenhuma para mostrar. Dizemo-lo, em vez
                // de cair para o formulario.
                if (!conversionLead.entity_id || !identity) {
                  return (
                    <div className="p-4 bg-muted rounded-lg">
                      <p className="text-sm text-muted-foreground italic">
                        Esta lead não tem ficha de pessoa associada.
                      </p>
                    </div>
                  );
                }

                return (
                  <div className="p-4 bg-muted rounded-lg space-y-3">
                    <InfoRow
                      icon={isEmpresa ? Building2 : User}
                      label={isEmpresa ? 'Empresa' : 'Nome'}
                      value={nomeDaFicha}
                      emptyLabel="sem nome na ficha"
                    />
                    <InfoRow icon={Mail} label="Email" value={identity.email} emptyLabel="sem email na ficha" />
                    <InfoRow icon={Phone} label="Telefone" value={telefoneDaFicha} emptyLabel="sem telefone na ficha" />
                    {identity.vat && <InfoRow icon={Hash} label="NIF" value={identity.vat} emptyLabel="sem NIF na ficha" />}
                    {moradaDaFicha && <InfoRow icon={MapPin} label="Morada" value={moradaDaFicha} emptyLabel="sem morada na ficha" />}

                    {conversionLead.campaign_id && (
                      <div className="pt-2 mt-2 border-t">
                        <p className="text-xs text-muted-foreground">
                          Campanha associada: será registada na origem do cliente
                        </p>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setShowConversionDialog(false)} disabled={isConverting}>
                Cancelar
              </Button>
              <Button onClick={executeConversion} disabled={isConverting}>
                {isConverting ? (
                  <>
                    <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                    A converter...
                  </>
                ) : (
                  <>
                    <Building2 className="w-4 h-4 mr-2" />
                    Confirmar
                  </>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Fields Configuration Dialog */}
        <Dialog open={showFieldsConfig} onOpenChange={setShowFieldsConfig}>
          <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{t('campaigns.fields.title')}</DialogTitle>
            </DialogHeader>
            
            {/* Campaign Selector */}
            <div className="mb-4">
              <Label className="mb-2 block">{t('campaigns.fields.selectCampaign')}</Label>
              <Select value={configCampaignId} onValueChange={setConfigCampaignId}>
                <SelectTrigger>
                  <SelectValue placeholder={t('campaigns.fields.selectCampaignPlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {campaigns.map(c => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-sm text-muted-foreground mt-2">
                {t('campaigns.fields.perCampaignHint')}
              </p>
            </div>

            {!configCampaignId ? (
              <div className="text-center py-8 text-muted-foreground border-2 border-dashed rounded-lg">
                {campaigns.length === 0 ? (
                  <p>{t('campaigns.fields.noCampaigns')}</p>
                ) : (
                  <p>{t('campaigns.fields.selectCampaignAbove')}</p>
                )}
              </div>
            ) : (
              <>

            {/* Add New Field Form */}
            <Card className="mb-4">
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Plus className="w-4 h-4" />
                  {t('campaigns.fields.addNew')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>{t('campaigns.fields.fieldKey')}</Label>
                    <Input
                      placeholder={t('campaigns.fields.keyPlaceholder')}
                      value={newField.field_key}
                      onChange={e => setNewField({ ...newField, field_key: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>{t('campaigns.fields.displayLabel')}</Label>
                    <Input
                      placeholder={t('campaigns.fields.labelPlaceholder')}
                      value={newField.field_label}
                      onChange={e => setNewField({ ...newField, field_label: e.target.value })}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>{t('campaigns.fields.fieldType')}</Label>
                    <Select value={newField.field_type} onValueChange={v => setNewField({ ...newField, field_type: v })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="text">{t('fieldTypes.text')}</SelectItem>
                        <SelectItem value="email">Email</SelectItem>
                        <SelectItem value="phone">{t('fieldTypes.phone')}</SelectItem>
                        <SelectItem value="number">{t('fieldTypes.number')}</SelectItem>
                        <SelectItem value="date">{t('fieldTypes.date')}</SelectItem>
                        <SelectItem value="datetime">{t('fieldTypes.datetime')}</SelectItem>
                        <SelectItem value="boolean">{t('fieldTypes.boolean')}</SelectItem>
                        <SelectItem value="select">{t('fieldTypes.select')}</SelectItem>
                        <SelectItem value="textarea">{t('fieldTypes.textarea')}</SelectItem>
                        <SelectItem value="url">URL</SelectItem>
                        <SelectItem value="_separator1" disabled className="text-muted-foreground font-semibold">{t('fieldTypes.references')}</SelectItem>
                        <SelectItem value="ref_company">{t('fieldTypes.company')}</SelectItem>
                        <SelectItem value="ref_client">{t('fieldTypes.client')}</SelectItem>
                        <SelectItem value="ref_employee">{t('fieldTypes.employee')}</SelectItem>
                        <SelectItem value="_separator2" disabled className="text-muted-foreground font-semibold">{t('fieldTypes.lists')}</SelectItem>
                        <SelectItem value="list_products">{t('fieldTypes.productList')}</SelectItem>
                        <SelectItem value="list_services">{t('fieldTypes.serviceList')}</SelectItem>
                        <SelectItem value="ref_product">{t('fieldTypes.singleProduct')}</SelectItem>
                        <SelectItem value="ref_service">{t('fieldTypes.singleService')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Mapear para Contacto</Label>
                    <Select value={newField.contact_field_mapping} onValueChange={v => setNewField({ ...newField, contact_field_mapping: v })}>
                      <SelectTrigger>
                        <SelectValue placeholder="Sem mapeamento" />
                      </SelectTrigger>
                      <SelectContent>
                        {CONTACT_FIELDS.map(f => (
                          <SelectItem key={f.value || "_none"} value={f.value || "_none"}>{f.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>Mapear para Cliente</Label>
                    <Select value={newField.client_field_mapping} onValueChange={v => setNewField({ ...newField, client_field_mapping: v })}>
                      <SelectTrigger>
                        <SelectValue placeholder="Sem mapeamento" />
                      </SelectTrigger>
                      <SelectContent>
                        {CLIENT_FIELDS.map(f => (
                          <SelectItem key={f.value || "_none"} value={f.value || "_none"}>{f.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-center gap-4 pt-6">
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={newField.is_required}
                        onCheckedChange={v => setNewField({ ...newField, is_required: v })}
                      />
                      <Label>Obrigatório</Label>
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={newField.is_unique}
                        onCheckedChange={v => setNewField({ ...newField, is_unique: v })}
                      />
                      <Label>Único</Label>
                    </div>
                  </div>
                </div>
                <Button onClick={handleAddField} className="w-full">
                  <Plus className="w-4 h-4 mr-2" />
                  Adicionar Campo
                </Button>
              </CardContent>
            </Card>

            {/* Existing Fields */}
            <div className="space-y-2">
              <h4 className="font-medium text-sm text-muted-foreground uppercase tracking-wide">
                {t('campaigns.fields.configuredCount', { count: fieldDefs.length })}
              </h4>
              {fieldDefs.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground border-2 border-dashed rounded-lg">
                  {t('campaigns.fields.noFields')}
                </div>
              ) : (
                fieldDefs.map(field => (
                  <div key={field.id} className="flex items-center justify-between p-3 border rounded-lg hover:bg-muted/50 transition-colors">
                    {editingField?.id === field.id ? (
                      // Edit mode
                      <div className="flex-1 space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <Input
                            value={editingField.field_label}
                            onChange={e => setEditingField({ ...editingField, field_label: e.target.value })}
                            placeholder={t('campaigns.fields.label')}
                          />
                          <Select value={editingField.field_type} onValueChange={v => setEditingField({ ...editingField, field_type: v })}>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="text">{t('fieldTypes.text')}</SelectItem>
                              <SelectItem value="email">Email</SelectItem>
                              <SelectItem value="phone">{t('fieldTypes.phone')}</SelectItem>
                              <SelectItem value="number">{t('fieldTypes.number')}</SelectItem>
                              <SelectItem value="date">{t('fieldTypes.date')}</SelectItem>
                              <SelectItem value="datetime">{t('fieldTypes.datetime')}</SelectItem>
                              <SelectItem value="boolean">{t('fieldTypes.boolean')}</SelectItem>
                              <SelectItem value="select">{t('fieldTypes.select')}</SelectItem>
                              <SelectItem value="textarea">{t('fieldTypes.textarea')}</SelectItem>
                              <SelectItem value="url">URL</SelectItem>
                              <SelectItem value="_separator1" disabled className="text-muted-foreground font-semibold">{t('fieldTypes.references')}</SelectItem>
                              <SelectItem value="ref_company">{t('fieldTypes.company')}</SelectItem>
                              <SelectItem value="ref_client">{t('fieldTypes.client')}</SelectItem>
                              <SelectItem value="ref_employee">{t('fieldTypes.employee')}</SelectItem>
                              <SelectItem value="_separator2" disabled className="text-muted-foreground font-semibold">{t('fieldTypes.lists')}</SelectItem>
                              <SelectItem value="list_products">{t('fieldTypes.productList')}</SelectItem>
                              <SelectItem value="list_services">{t('fieldTypes.serviceList')}</SelectItem>
                              <SelectItem value="ref_product">{t('fieldTypes.singleProduct')}</SelectItem>
                              <SelectItem value="ref_service">{t('fieldTypes.singleService')}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <Select 
                            value={editingField.contact_field_mapping || "_none"} 
                            onValueChange={v => setEditingField({ ...editingField, contact_field_mapping: v === "_none" ? null : v })}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Mapear para Contacto" />
                            </SelectTrigger>
                            <SelectContent>
                              {CONTACT_FIELDS.map(f => (
                                <SelectItem key={f.value || "_none"} value={f.value || "_none"}>{f.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Select 
                            value={editingField.client_field_mapping || "_none"} 
                            onValueChange={v => setEditingField({ ...editingField, client_field_mapping: v === "_none" ? null : v })}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Mapear para Cliente" />
                            </SelectTrigger>
                            <SelectContent>
                              {CLIENT_FIELDS.map(f => (
                                <SelectItem key={f.value || "_none"} value={f.value || "_none"}>{f.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="flex items-center gap-4">
                          <div className="flex items-center gap-1">
                            <Switch
                              checked={editingField.is_required}
                              onCheckedChange={v => setEditingField({ ...editingField, is_required: v })}
                            />
                            <span className="text-xs">{t('campaigns.fields.required')}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <Switch
                              checked={editingField.is_unique}
                              onCheckedChange={v => setEditingField({ ...editingField, is_unique: v })}
                            />
                            <span className="text-xs">{t('campaigns.fields.unique')}</span>
                          </div>
                        </div>
                        <div className="flex gap-1 justify-end">
                          <Button size="sm" onClick={handleUpdateField}>{t('common.save')}</Button>
                          <Button size="sm" variant="ghost" onClick={() => setEditingField(null)}>{t('common.cancel')}</Button>
                        </div>
                      </div>
                    ) : (
                      // View mode
                      <>
                        <div className="flex items-center gap-2 flex-1">
                          <GripVertical className="w-4 h-4 text-muted-foreground" />
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-medium">{field.field_label}</span>
                              <span className="text-muted-foreground text-sm">({field.field_key})</span>
                            </div>
                            {field.contact_field_mapping && (
                              <div className="text-xs text-muted-foreground">
                                → Contacto: <span className="font-medium">{field.contact_field_mapping}</span>
                              </div>
                            )}
                            {field.client_field_mapping && (
                              <div className="text-xs text-muted-foreground">
                                → Cliente: <span className="font-medium">{field.client_field_mapping}</span>
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline">{field.field_type}</Badge>
                          {field.is_required && <Badge>Obrigatório</Badge>}
                          {field.is_unique && <Badge variant="secondary">Único</Badge>}
                          {(field.contact_field_mapping || field.client_field_mapping) && <Badge variant="default" className="bg-green-600">Mapeado</Badge>}
                          <Button variant="ghost" size="icon" onClick={() => setEditingField(field)}>
                            <Pencil className="w-4 h-4" />
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => handleDeleteField(field.id)}>
                            <Trash2 className="w-4 h-4 text-destructive" />
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
            </>
            )}

            <DialogFooter className="mt-4">
              <Button variant="outline" onClick={() => setShowFieldsConfig(false)}>
                Fechar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Create Lead Dialog */}
        <Dialog open={showCreateLead} onOpenChange={setShowCreateLead}>
          <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{t('leads.createLead') || 'Criar Nova Lead'}</DialogTitle>
            </DialogHeader>

            <PlanLimitWarning organizationId={activeCompanyId} limitType="leads" />

            {/* ── Campaign (optional) ── */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <Target className="h-4 w-4 text-primary" />
                  {t('leads.optionalCampaign') || 'Campanha (opcional)'}
                </h3>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs"
                  onClick={() => {
                    // Navigating away abandons this dialog and any data already
                    // typed into the lead form — this button lives inside the
                    // "New Lead" dialog and is easy to hit by mistake while
                    // reaching for the real submit button below, so guard
                    // against silent data loss when fields are already filled.
                    const hasUnsavedInput = Object.values(newLeadValues).some(
                      (v) => v !== undefined && v !== null && v !== ""
                    );
                    if (hasUnsavedInput && !window.confirm(
                      t('leads.confirmLeaveCreateForm') ||
                      'Vai saltar para a criação de formulários e perder os dados já preenchidos nesta lead. Continuar?'
                    )) {
                      return;
                    }
                    navigate('/forms');
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t('leads.createNewForm') || 'Criar Formulário'}
                  <ExternalLink className="h-3 w-3 ml-0.5" />
                </Button>
              </div>
              <Select value={createLeadCampaignId || ""} onValueChange={(v) => {
                setCreateLeadCampaignId(v);
                setCreateLeadFormId("");
              }}>
                <SelectTrigger>
                  <SelectValue placeholder={t('leads.selectCampaignPlaceholder') || 'Selecionar campanha...'} />
                </SelectTrigger>
                <SelectContent>
                  {campaigns.map(c => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="flex items-center gap-2">
                        {c.name}
                        {c.form_id && (
                          <Badge variant="outline" className="text-[10px] px-1 py-0">
                            <FileText className="h-2.5 w-2.5 mr-0.5" />
                            Form
                          </Badge>
                        )}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!createLeadCampaignId && (
                <p className="text-xs text-muted-foreground">
                  {t('leads.noCampaignNeeded') || 'Pode criar a lead sem campanha. Selecione uma campanha para adicionar campos extra.'}
                </p>
              )}
            </div>

            {/* Form indicator */}
            {createLeadCampaignId && createLeadFormId && (
              <div className="p-3 bg-primary/5 border border-primary/20 rounded-lg flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" />
                <div className="flex-1">
                  <span className="text-sm text-muted-foreground">{t('leads.usingForm') || 'Formulário'}:</span>
                  <span className="ml-2 text-sm font-medium">
                    {availableForms.find(f => f.id === createLeadFormId)?.name || 'Formulário associado'}
                  </span>
                </div>
                <Badge variant="secondary" className="text-xs">
                  {extraCampaignFieldDefs.length} {t('leads.additionalCampaignFields') || 'campos extra'}
                </Badge>
              </div>
            )}

            {/* ── Source (optional) ── */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-primary" />
                {t('leads.source') || 'Fonte da Lead'}
              </Label>
              <Select value={createLeadSourceId} onValueChange={setCreateLeadSourceId}>
                <SelectTrigger>
                  <SelectValue placeholder={t('leads.selectSource') || 'Selecionar fonte...'} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t('leads.noSource') || 'Sem fonte específica'}</SelectItem>
                  {leadSources.map(s => (
                    <SelectItem key={s.id} value={s.id}>
                      <span className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: s.color || '#6B7280' }} />
                        {s.name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="border-t pt-4 mt-2 space-y-1">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <User className="h-4 w-4 text-primary" />
                {t('leads.baseForm') || 'Dados Base'}
              </h3>
              <p className="text-xs text-muted-foreground">{t('leads.baseFormDesc') || 'Informação essencial da lead'}</p>
            </div>
            <EntityKindSelector value={createKind} onChange={setCreateKind} />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {createKind === "organization" && (() => {
                const companyKey = [...createLeadFieldDefs, ...extraCampaignFieldDefs].find(isLeadCompanyField)?.field_key ?? "company_name";
                return (
                  <div className="space-y-2 md:col-span-2">
                    <Label htmlFor="create-lead-company-name">Nome da empresa *</Label>
                    <Input
                      id="create-lead-company-name"
                      value={newLeadValues[companyKey] ?? ""}
                      onChange={(e) => setNewLeadValues({ ...newLeadValues, [companyKey]: e.target.value })}
                      aria-required="true"
                    />
                  </div>
                );
              })()}
              {createLeadFieldDefs
                // Esconde os campos base que a campanha/formulário já recolhe.
                // Mesma regra usada em handleCreateLead ao montar field_values:
                // esconder sem descartar deixava passar o valor escrito antes de
                // a campanha ser escolhida.
                .filter(baseField => !isBaseFieldCoveredByCampaignFields(baseField.field_key, extraCampaignFieldDefs))
                // O campo de empresa nunca aparece aqui (em Empresa ha o «Nome da empresa» acima; em Pessoa
                // nao ha empresa) e, em Empresa, nome e apelido tambem saem.
                .filter(f => !isLeadCompanyField(f) && (createKind !== "organization" || !isLeadPersonNameField(f)))
                .map(field => (
                <div key={field.id} className={field.field_type === 'textarea' || field.field_type === 'composite_address' ? 'md:col-span-2' : ''}>
                  <DynamicFormField
                    field={field}
                    value={newLeadValues[field.field_key]}
                    onChange={(value) => setNewLeadValues({ ...newLeadValues, [field.field_key]: value })}
                    campaignId={createLeadCampaignId || undefined}
                  />
                </div>
              ))}
            </div>

            {/* ── Extra campaign fields ── */}
            {extraCampaignFieldDefs.length > 0 && (
              <div className="border-t pt-4 mt-2 space-y-3">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <FileText className="h-4 w-4 text-primary" />
                  {t('leads.additionalCampaignFields') || 'Campos adicionais da campanha'}
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {extraCampaignFieldDefs.filter(f => !isLeadCompanyField(f) && (createKind !== "organization" || !isLeadPersonNameField(f))).map(field => (
                    <div key={field.id} className={field.field_type === 'textarea' || field.field_type === 'composite_address' ? 'md:col-span-2' : ''}>
                      <DynamicFormField
                        field={field}
                        value={newLeadValues[field.field_key]}
                        onChange={(value) => setNewLeadValues({ ...newLeadValues, [field.field_key]: value })}
                        campaignId={createLeadCampaignId || undefined}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ── Assignment ── */}
            <div className="border-t pt-4 mt-2 space-y-3">
              <Label className="mb-2 block">{t('leads.assignedToSales') || 'Atribuído a (Comercial)'}</Label>
              
              {/* Org tree filter */}
              {assignOrgTree.length > 1 && (
                <Select value={assignOrgFilter} onValueChange={(v) => {
                  setAssignOrgFilter(v);
                  setNewLeadValues((prev: any) => ({ ...prev, _assigned_to: "" }));
                }}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t('leads.filterByOrg') || 'Filtrar por organização...'} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('leads.allOrganizations') || 'Todas as organizações'}</SelectItem>
                    {assignOrgTree.map(node => (
                      <SelectItem key={node.id} value={node.id}>
                        <span style={{ paddingLeft: `${node.depth * 16}px` }} className="flex items-center gap-1">
                          {node.depth > 0 && <span className="text-muted-foreground">└</span>}
                          {node.name}
                          <span className="text-muted-foreground text-xs ml-1">({node.type})</span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {(() => {
                const leadDistrict = newLeadValues.distrito || newLeadValues.district || '';
                const leadDistrictLower = typeof leadDistrict === 'string' ? leadDistrict.toLowerCase() : '';
                const orgFilteredUsers = assignOrgFilter === "all"
                  ? assignableComercialUsers
                  : assignableComercialUsers.filter(u => u.org_ids.includes(assignOrgFilter));
                const filteredUsers = leadDistrictLower
                  ? orgFilteredUsers.filter(u => 
                      u.districts.length > 0 &&
                      u.districts.some(d => d.toLowerCase().includes(leadDistrictLower) || leadDistrictLower.includes(d.toLowerCase()))
                    )
                  : orgFilteredUsers;
                const usersToShow = leadDistrictLower ? filteredUsers : orgFilteredUsers;
                const showingAll = filteredUsers.length === 0 && leadDistrictLower && orgFilteredUsers.length > 0;
                
                return (
                  <>
                    <Select value={newLeadValues._assigned_to || ""} onValueChange={(v) => setNewLeadValues({ ...newLeadValues, _assigned_to: v })}>
                      <SelectTrigger>
                        <SelectValue placeholder={t('leads.selectComercial') || 'Selecionar comercial...'} />
                      </SelectTrigger>
                      <SelectContent>
                        {usersToShow.map(u => {
                          const displayDistricts = leadDistrictLower && u.districts.length > 0
                            ? u.districts.filter(d => d.toLowerCase().includes(leadDistrictLower) || leadDistrictLower.includes(d.toLowerCase()))
                            : u.districts;
                          return (
                            <SelectItem key={u.id} value={u.id}>
                              {u.name}
                              {displayDistricts.length > 0 && (
                                <span className="text-muted-foreground ml-1">({displayDistricts.join(', ')})</span>
                              )}
                            </SelectItem>
                          );
                        })}
                        {orgFilteredUsers.length === 0 && (
                          <div className="px-2 py-1.5 text-xs text-muted-foreground">
                            {t('leads.noComercialFound') || 'Nenhum comercial encontrado'}
                          </div>
                        )}
                      </SelectContent>
                    </Select>
                    {leadDistrictLower && filteredUsers.length > 0 && filteredUsers.length < orgFilteredUsers.length && (
                      <p className="text-xs text-muted-foreground mt-1">
                        {t('leads.showingComercialFrom') || 'Mostrando comerciais de'} {leadDistrict}
                      </p>
                    )}
                    {showingAll && (
                      <p className="text-xs text-destructive/70 mt-1">
                        {t('leads.noComercialInZone') || 'Nenhum comercial na zona de'} {leadDistrict} — {t('leads.showingAll') || 'a mostrar todos'}
                      </p>
                    )}
                  </>
                );
              })()}
            </div>

            <DialogFooter className="sticky bottom-0 -mx-6 -mb-6 mt-4 px-6 py-4 bg-background border-t z-10">
              <Button variant="outline" onClick={() => {
                setShowCreateLead(false);
                setNewLeadValues({});
                setCreateLeadCampaignId("");
                setCreateLeadFormId("");
              }}>
                {t('common.cancel') || 'Cancelar'}
              </Button>
              <Button
                data-testid="create-lead-submit"
                onClick={handleCreateLead}
                disabled={creatingLead}
              >
                {creatingLead ? (t('common.creating') || 'A criar...') : (t('leads.createLead') || 'Criar Lead')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <SensitiveExportDialog
          open={sensitiveExportOpen}
          onOpenChange={setSensitiveExportOpen}
          sensitiveFields={["email", "telefone", "NIF"]}
          loading={exporting}
          onConfirm={(includeSensitive) => void performExport(includeSensitive)}
        />

        <Dialog open={importDialogOpen} onOpenChange={(open) => { setImportDialogOpen(open); if (!open) setImportFile(null); }}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Importar Leads via CSV</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <p className="text-sm text-muted-foreground">
                O ficheiro CSV deve ter as colunas: <strong>nome</strong> (obrigatório), email, telefone, status.
              </p>
              <Label htmlFor="leads-csv-upload">Ficheiro CSV</Label>
              <input
                id="leads-csv-upload"
                type="file"
                accept=".csv"
                className="w-full text-sm"
                onChange={(e) => setImportFile(e.target.files?.[0] || null)}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => { setImportDialogOpen(false); setImportFile(null); }}>
                Cancelar
              </Button>
              <Button onClick={handleImport} disabled={!importFile || importing}>
                <Upload className="w-4 h-4 mr-2" />
                {importing ? "A importar..." : "Importar"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <LeadWorkflowConfig
          open={showWorkflowConfig}
          onOpenChange={setShowWorkflowConfig}
          companyId={activeCompanyId || null}
          onStagesUpdated={refetchWorkflowStages}
        />

        {/* Contact Dialog */}
        <AnewLeadContactDialog
          open={showContactDialog}
          onOpenChange={handleContactDialogOpenChange}
          lead={selectedLead as any}
          companyId={activeCompanyId || null}
          onLeadUpdated={handleLeadDialogUpdate}
        />

        <ScheduleLeadVisitDialog
          open={showScheduleVisitDialog}
          onOpenChange={setShowScheduleVisitDialog}
          lead={selectedLead as any}
          leadName={selectedLead ? getEntityDisplayName(getIdentity(selectedLead.entity_id), extractLeadContactInfo(selectedLead.field_values).name || "Lead") : ""}
          companyId={activeCompanyId || null}
          onScheduled={handleLeadDialogUpdate}
        />

        {/* Compact "Registar atividade" dialog, opened from the lead detail's Timeline
            tab. Renders on top of the lead detail dialog (which stays open). */}
        {selectedLead?.entity_id && (
          <RegisterCallDialog
            open={showRegisterActivityDialog}
            onOpenChange={setShowRegisterActivityDialog}
            entityId={selectedLead.entity_id}
            entityName={getEntityDisplayName(getIdentity(selectedLead.entity_id), extractLeadContactInfo(selectedLead.field_values).name)}
            organizationId={selectedLead.organization_id}
            onInteractionSaved={async () => {
              const lead = selectedLead;
              if (!lead) return;
              const { data: userData } = await supabase.auth.getUser();
              const businessUserId = await resolveBusinessUserId(userData?.user?.id);
              await supabase
                .from("anew_leads")
                .update({
                  contact_attempts: (lead.contact_attempts || 0) + 1,
                  last_contact_at: new Date().toISOString(),
                  last_contact_by: businessUserId,
                } as any)
                .eq("id", lead.id);
              refreshSingleLead(lead.id);
            }}
            onCallRegistered={handleLeadDialogUpdate}
          />
        )}

        {/* AI Scheduling Rules Config */}
        <LeadAISchedulingRulesConfig
          open={showAISchedulingConfig}
          onOpenChange={setShowAISchedulingConfig}
          companyId={activeCompanyId || null}
        />

        {/* Leads AI Config */}
        <LeadsAIConfig
          open={showAIConfig}
          onOpenChange={setShowAIConfig}
          companyId={activeCompanyId}
        />

        {/* Lead Edit Dialog */}
        <AnewLeadEditDialog
          open={showEditDialog}
          onOpenChange={setShowEditDialog}
          lead={selectedLead as any}
          companyId={activeCompanyId || ""}
          companyUsers={assignableCompanyUsers}
          onLeadUpdated={handleLeadDialogUpdate}
          userId={scopeAnewUserId || scopeAuthUserId || ""}
        />

        {/* Lost reason dialog — shared by Kanban drag-and-drop (pendingLostDrop)
            and bulk status change (pendingLostBulk); only one is ever set. */}
        <LeadLostReasonDialog
          open={!!pendingLostDrop || !!pendingLostBulk}
          onOpenChange={(open) => {
            if (!open) {
              setPendingLostDrop(null);
              setPendingLostBulk(null);
            }
          }}
          leadTitle={pendingLostDrop?.leadTitle}
          onConfirm={(reason) => {
            if (pendingLostDrop) {
              const { leadId, newStage } = pendingLostDrop;
              setPendingLostDrop(null);
              void persistKanbanStageDrop(leadId, newStage, reason);
            } else if (pendingLostBulk) {
              const { newStatus, matchingStage, leadIds } = pendingLostBulk;
              setPendingLostBulk(null);
              void persistBulkStatusChange(newStatus, matchingStage, reason, leadIds);
            }
          }}
        />

        {/* Visit Reassign Dialog */}
        <VisitReassignDialog
          open={showVisitReassignDialog}
          onOpenChange={setShowVisitReassignDialog}
          lead={selectedLead as any}
          companyId={activeCompanyId || ""}
          onUpdated={loadLeads}
        />

        {/* Send Email Dialog */}
        <SendEntityEmailDialog
          open={showEmailDialog}
          onOpenChange={setShowEmailDialog}
          module="leads"
          entityId={emailTarget.id}
          entityName={emailTarget.name}
          entityEmail={emailTarget.email}
          organizationId={activeCompanyId || undefined}
          leadId={emailTarget.leadId}
        />

        {/* WhatsApp Dialog */}
        <WhatsAppSendDialog
          open={showWhatsAppDialog}
          onOpenChange={setShowWhatsAppDialog}
          context={whatsAppContext}
        />

        {/* Duplicate Detection Dialog */}
        <DuplicateEntityDialog
          open={duplicateDialogOpen}
          onOpenChange={(open) => { setDuplicateDialogOpen(open); if (!open) { setPendingLeadData(null); setDuplicateMatches([]); } }}
          matches={duplicateMatches}
          entityType="lead"
          onOpenExisting={handleDuplicateOpenExisting}
          onUpdateExisting={handleDuplicateUpdateExisting}
          onCreateAnyway={handleDuplicateCreateAnyway}
          onShareWithOrg={handleDuplicateShareWithOrg}
          loading={creatingLead}
          strictBlocking={true}
        />
      </div>
      )}
    </>
  );
}
