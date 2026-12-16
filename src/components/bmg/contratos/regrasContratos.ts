// BMG-Services (fase 3): rótulos e regras de ecrã dos contratos-avença. As ações só aparecem com `pode_editar` (o servidor calcula:
// bmg.contratos.editar na dona do edifício, contrato não terminado) e no estado em que a RPC as aceita — o servidor volta a
// verificar tudo; aqui só se esconde o que não se pode fazer.
import type { InventoryTone } from "@/components/inventory/ui/tones";
import type {
  ConsumiveisModo, Contrato, EstadoContratoVista, IndiceAtualizacao, Periodicidade, PrazoContrato, ServicoCodigo, TipoEventoContrato,
} from "@/hooks/bmg/tiposF3";

export const ROTULO_ESTADO_CONTRATO: Record<EstadoContratoVista, string> = {
  proposta: "Proposta", ativo: "Ativo", em_renovacao: "Em renovação", denunciado: "Denunciado", terminado: "Terminado",
};
export const TOM_ESTADO_CONTRATO: Record<EstadoContratoVista, InventoryTone> = {
  proposta: "info", ativo: "ok", em_renovacao: "warn", denunciado: "bad", terminado: "neutral",
};
/** As opções do filtro de estado (o protótipo + «Denunciado»). */
export const FILTRO_ESTADOS: readonly EstadoContratoVista[] = ["ativo", "em_renovacao", "proposta", "denunciado", "terminado"];

export const ROTULO_PERIODICIDADE: Record<Periodicidade, string> = { mensal: "Mensal", trimestral: "Trimestral", anual: "Anual" };
export const ROTULO_INDICE: Record<IndiceAtualizacao, string> = { cct: "CCT", smn: "SMN", ipc_ine: "IPC INE" };
export const ROTULO_CONSUMIVEIS: Record<ConsumiveisModo, string> = { incluido: "Incluídos na avença", extra: "Cobrados como extra" };
export const ROTULO_SERVICO: Record<ServicoCodigo, string> = {
  S1: "Facility Management", S2: "Manutenção", S3: "Limpeza", S4: "Concierge",
};
/**
 * Só para PRÉ-SELECIONAR a empresa no «Novo contrato»: o papel que costuma prestar cada serviço. A lista de empresas vem sempre
 * da ligação do edifício (dados) e quem decide se a empresa presta o serviço é o servidor (bmg_servico_da_empresa, BMG007): o
 * concierge pode ser de uma empresa própria (BMConcierge), não se assume a BMGest.
 */
export const PAPEL_SUGERIDO: Record<ServicoCodigo, string> = { S1: "gestor", S2: "manutencao", S3: "limpeza", S4: "concierge" };

export const ROTULO_EVENTO_CONTRATO: Record<TipoEventoContrato, string> = {
  criado: "Criado", editado: "Alterado", ativado: "Ativado", renovado: "Renovado", renovacao_automatica: "Renovação automática",
  denunciado: "Denunciado", denuncia_retirada: "Denúncia retirada", terminado: "Terminado", atualizado: "Atualização anual",
  atualizacao_anulada: "Atualização anulada",
};

/** «hoje», «amanhã», «em 12 dias», «há 3 dias». */
export function relDias(d: number | null | undefined): string {
  if (d == null || !Number.isFinite(d)) return "";
  if (d === 0) return "hoje";
  if (d === 1) return "amanhã";
  if (d === -1) return "ontem";
  return d > 0 ? `em ${d} dias` : `há ${-d} dias`;
}

/** A renovação está a tratar (0–60 dias). */
export const renovacaoProxima = (d: number | null | undefined) => d != null && d >= 0 && d <= 60;

/** «4 h / 24 h», «—» sem SLA. */
export function fSla(c: Pick<Contrato, "sla_urgente_h" | "sla_normal_h">): string {
  if (c.sla_urgente_h == null && c.sla_normal_h == null) return "—";
  return `${c.sla_urgente_h ?? "—"} h / ${c.sla_normal_h ?? "—"} h`;
}

/** «IPC INE · 2,5 % previsto», ou só o índice. */
export function fAtualizacao(c: Pick<Contrato, "atualizacao_indice" | "atualizacao_pct_prevista">): string {
  const i = ROTULO_INDICE[c.atualizacao_indice] ?? c.atualizacao_indice;
  return c.atualizacao_pct_prevista == null ? i : `${fPct(c.atualizacao_pct_prevista)} (${i})`;
}

export const fPct = (v: number | null | undefined) =>
  v == null || !Number.isFinite(Number(v)) ? "—" : `${Number(v).toLocaleString("pt-PT", { maximumFractionDigits: 2 })} %`;

/** A RPC de renovação manual só aceita nos 120 dias antes da data de renovação. */
export const DIAS_RENOVAR = 120;

/** As ações que cada estado aceita (iguais às guardas das RPC), já só para quem pode editar. */
export function acoesContrato(c: Contrato, hoje = hojeIso()) {
  const e = c.pode_editar && c.estado !== "terminado";
  return {
    editar: e,
    ativar: e && c.estado === "proposta",
    renovar: e && c.estado === "ativo" && c.dias_para_renovacao <= DIAS_RENOVAR,
    denunciar: e && c.estado === "ativo",
    retirarDenuncia: e && c.estado === "denunciado" && (!c.fim_em || c.fim_em >= hoje),
    terminar: e,
    atualizar: e && (c.estado === "ativo" || c.estado === "denunciado"),
  };
}

/** Os prazos das outras empresas: os que não estão na lista de contratos (o gestor FM vê-os sem valores). */
export function prazosSoDePrazo(prazos: readonly PrazoContrato[], contratos: readonly Pick<Contrato, "id">[]): PrazoContrato[] {
  const ids = new Set(contratos.map((c) => c.id));
  return prazos.filter((p) => !ids.has(p.id));
}

/** Filtra a lista pelo estado mostrado e pela pesquisa (edifício, serviço, número, empresa). */
export function filtrarContratos(l: readonly Contrato[], estado: EstadoContratoVista | "", pesquisa: string): Contrato[] {
  const q = pesquisa.trim().toLocaleLowerCase("pt-PT");
  return l.filter((c) => (!estado || c.estado_vista === estado)
    && (!q || [c.edificio_nome, c.servico_nome, c.numero, c.empresa].some((x) => (x ?? "").toLocaleLowerCase("pt-PT").includes(q))));
}

/** A data de hoje «YYYY-MM-DD» (hora local). */
export function hojeIso(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** «YYYY-MM-DD» + n meses (o mesmo cálculo do servidor para a data de renovação). */
export function somarMeses(iso: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return "";
  const a = Number(m[1]), mes = Number(m[2]) - 1 + n, dia = Number(m[3]);
  const ano = a + Math.floor(mes / 12), mm = ((mes % 12) + 12) % 12;
  const ultimo = new Date(ano, mm + 1, 0).getDate();
  return hojeIso(new Date(ano, mm, Math.min(dia, ultimo)));
}

/** A fração do ciclo atual já decorrida (0–100), para a barra dos cartões. */
export function decorridoCiclo(c: Pick<Contrato, "renovacao" | "duracao_meses">, hoje = hojeIso()): number {
  const ini = somarMeses(c.renovacao, -c.duracao_meses);
  const t0 = Date.parse(ini), t1 = Date.parse(c.renovacao), t = Date.parse(hoje);
  if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 <= t0) return 0;
  return Math.max(0, Math.min(100, ((t - t0) / (t1 - t0)) * 100));
}
