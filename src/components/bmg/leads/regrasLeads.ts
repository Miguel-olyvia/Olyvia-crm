// BMG-Services (16/12): as regras e os textos fixos da jornada comercial das Leads de edifícios, tirados do protótipo aprovado
// (vault/olyvia-edificios/index.html: ETAPAS, RESULTADOS, LEAD_TABS, SLIDES) e das chaves do servidor (fase 2,
// 20270163010000_bmg_leads.sql). Aqui só rótulos e contas de apresentação: quem decide se a lead avança, se ganha ou se o
// orçamento se calcula é o servidor.
import type {
  ClassificacaoLead, CodigoServico, CorSemaforo, EstadoChecklist, EtapaLead, ResultadoLead,
} from "@/hooks/bmg/tiposF2";

/** As 11 etapas da jornada, pela ordem do manual (chave do servidor e rótulo). */
export const CHAVES_ETAPAS: readonly EtapaLead[] = [
  "entrada", "mql", "r1", "sql", "visita_levantamento", "diagnostico", "orcamento", "proposta", "r2", "followup_r3", "fecho",
];
export const ETAPAS = [
  "Entrada", "MQL", "R1", "SQL", "Visita de levantamento", "Diagnóstico", "Orçamento", "Proposta", "R2", "Follow-up / R3", "Fecho",
] as const;
export const ROTULO_ETAPA = Object.fromEntries(CHAVES_ETAPAS.map((k, i) => [k, ETAPAS[i]])) as Record<EtapaLead, string>;
export const rotuloEtapa = (e: string | null | undefined): string => (e ? ROTULO_ETAPA[e as EtapaLead] ?? e : "—");

/** Os resultados do fecho (colunas no fim do funil). */
export const CHAVES_RESULTADOS: readonly ResultadoLead[] = ["ganha", "perdida", "reativavel"];
export const RESULTADOS = ["Ganha", "Perdida", "Reativável"] as const;
export const ROTULO_RESULTADO: Record<ResultadoLead, string> = { ganha: "Ganha", perdida: "Perdida", reativavel: "Reativável" };

/** As colunas do funil: as 11 etapas e os 3 resultados. */
export const COLUNAS_FUNIL = [...ETAPAS, ...RESULTADOS] as const;
export const CHAVES_COLUNAS: readonly (EtapaLead | ResultadoLead)[] = [...CHAVES_ETAPAS, ...CHAVES_RESULTADOS];

/** O índice da etapa a partir do qual a coluna mostra o valor mensal (Orçamento em diante, como no protótipo). */
export const IDX_ORCAMENTO = 6;
/** O índice da etapa a partir do qual a lead conta como «em proposta ou depois». */
export const IDX_PROPOSTA = 7;
export const IDX_R2 = 8;
export const IDX_FECHO = 10;

export const ROTULO_CLASSIFICACAO: Record<ClassificacaoLead, string> = {
  nao_qualificada: "Não qualificada", mql: "MQL", sql: "SQL", perdida: "Perdida", reativavel: "Reativável",
};

/** Os separadores da ficha da lead. */
export const SEPARADORES_LEAD = [
  { id: "resumo", rotulo: "Resumo" },
  { id: "qualificacao", rotulo: "Qualificação" },
  { id: "levantamento", rotulo: "Ficha de levantamento" },
  { id: "diagnostico", rotulo: "Diagnóstico" },
  { id: "orcamento", rotulo: "Orçamento · Método BMG" },
  { id: "proposta", rotulo: "Proposta" },
  { id: "fecho", rotulo: "Fecho" },
] as const;
export type SeparadorLead = (typeof SEPARADORES_LEAD)[number]["id"];
export const eSeparador = (s: string): s is SeparadorLead => SEPARADORES_LEAD.some((x) => x.id === s);

export const ORIGENS = ["Site", "LinkedIn", "Recomendação", "Parceiro", "Evento", "Prospeção ativa"] as const;
export const DECISORES = ["COO", "CEO", "Facility Manager", "Procurement", "Board"] as const;
export const NICHOS = [
  "Corporate", "Banca", "Seguradoras", "Hotelaria", "Logística", "Indústria", "Residências estudantes/sénior", "Promotores imobiliários",
  "Parques empresariais", "Embaixadas", "Congressos e feiras", "Stands automóveis",
] as const;
export const NIVEIS = ["Standard", "Premium", "Luxury"] as const;
export const ESTILOS = [
  { v: "azulejo", l: "Azulejo" }, { v: "pombalino", l: "Pombalino" }, { v: "moderno", l: "Moderno" }, { v: "vidro", l: "Vidro" },
] as const;

/** Os serviços (S1 Facility Management está sempre incluído). A empresa que presta cada um quando a lead é ganha. */
export const SERVICOS_LEAD = [
  { cod: "S1", nome: "Facility Management", empresa: "BMGest", sempre: true },
  { cod: "S2", nome: "Manutenção", empresa: "BM24", nota: "BM24 ou subcontrato" },
  { cod: "S3", nome: "Limpeza", empresa: "BMClean" },
  { cod: "S4", nome: "Concierge", empresa: "BMConcierge" },
] as const;
export const NOME_SERVICO: Record<CodigoServico, string> = { S1: "Facility Management", S2: "Manutenção", S3: "Limpeza", S4: "Concierge" };
export const EMPRESA_SERVICO: Record<CodigoServico, string> = { S1: "BMGest", S2: "BM24", S3: "BMClean", S4: "BMConcierge" };

/** A proposta em 13 diapositivos. */
export const DIAPOSITIVOS = [
  "Capa", "Quem somos: BMG-Services", "O que ouvimos", "Problemas → Solução → Resultado", "Âmbito dos serviços",
  "Modelo de FM e interlocutor único", "Equipa e organização", "Níveis de serviço (SLA)", "Plano de arranque (90 dias)",
  "Reporting e KPIs", "Investimento: Good, Better, Best", "Condições contratuais", "Próximos passos",
] as const;

/** Os três pacotes do orçamento. */
export const PACOTES = ["Good", "Better", "Best"] as const;

export const VALIDADE_PROPOSTA_DIAS = 30;

/** «Visita de levantamento» → «Visita» (a legenda curta das barras do funil). */
export const rotuloCurto = (etapa: string): string => etapa.split(" ")[0] ?? etapa;

/** O tom do selo de um estado (classes bmg-chip sla-*). */
export type TomEstado = "bom" | "mau" | "medio" | "info" | "sem";

export const TOM_GATE: Record<EstadoChecklist, TomEstado> = { ok: "bom", falha: "mau", por: "sem" };
export const TEXTO_GATE: Record<EstadoChecklist, string> = { ok: "cumprido", falha: "falhou", por: "por responder" };

export const SEMAFORO: Record<CorSemaforo, { tom: TomEstado; texto: string }> = {
  verde: { tom: "bom", texto: "Verde" },
  amarelo: { tom: "medio", texto: "Amarelo · abaixo do alvo" },
  vermelho: { tom: "mau", texto: "Vermelho · abaixo do piso" },
  neutro: { tom: "sem", texto: "Sem dados" },
};

/** «38,5 %» (pt-PT). */
export const fPct = (v: number | null | undefined, casas = 1): string =>
  v == null || !Number.isFinite(Number(v)) ? "—" : `${Number(v).toLocaleString("pt-PT", { maximumFractionDigits: casas })} %`;

/** O texto do pedido de motivo da perda: «preço» sozinho não chega (o servidor recusa com BMG063). */
export const motivoSoPreco = (m: string): boolean =>
  ["preco", "preço", "price", "caro"].includes(m.toLocaleLowerCase("pt").replace(/[^\p{L}]/gu, ""));
