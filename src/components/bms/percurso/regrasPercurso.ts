// O percurso da venda (22/12/2026): chamada › orçamento › proposta no portal › contrato assinado › pagamento › serviço a andar.
// Os tipos do que a base devolve (migração 20270169200000) e as contas, sem React nem base de dados.
import { euros, numeroOuNulo, type Servico } from "@/lib/bms/tipos";

export type Periodicidade = "Mensal" | "Trimestral" | "Semestral" | "Anual";
export const PERIODICIDADES: readonly { id: Periodicidade; nome: string; meses: number; cada: string }[] = [
  { id: "Mensal", nome: "Mensal", meses: 1, cada: "por mês" },
  { id: "Trimestral", nome: "Trimestral", meses: 3, cada: "de 3 em 3 meses" },
  { id: "Semestral", nome: "Semestral", meses: 6, cada: "de 6 em 6 meses" },
  { id: "Anual", nome: "Anual", meses: 12, cada: "por ano" },
];
export const cadaQuanto = (p: Periodicidade): string => PERIODICIDADES.find((x) => x.id === p)?.cada ?? "";

export interface LinhaProposta {
  servico: Servico;
  descricao: string;
  /** Por mês, sem IVA. */
  valor: number;
}

export interface Percurso {
  id: string;
  negocio_id: string;
  /** O edifício desta venda (migração 20270169500000). */
  edificio?: { id: string; nome: string } | null;
  empresa: string;
  cliente: { nome: string; contacto: string | null };
  proposta: {
    titulo: string; linhas: LinhaProposta[]; valor_mes: number; iva_taxa: number; periodicidade: Periodicidade; meses: number; duracao_meses: number;
    data_inicio: string; validade: string; mensagem: string | null; condicoes: string; estado: "enviada" | "aceite" | "recusada" | "substituida"; enviada_em: string;
    respondida_em: string | null; respondida_nome: string | null; motivo_recusa: string | null; pre_visualizacao: boolean; fora_de_prazo: boolean;
  };
  contrato: {
    id: string; estado: "por_assinar" | "assinado" | "ativo" | "suspenso" | "terminado" | "rascunho"; conteudo: ConteudoContrato; data_inicio: string; data_fim: string | null;
    assinado_em: string | null; assinado_nome: string | null; pre_visualizacao: boolean;
  } | null;
  fatura: {
    id: string; descricao: string; periodo_inicio: string; periodo_fim: string; valor: number; iva_taxa: number; total: number; vencimento: string;
    estado: "preparada" | "paga"; pagamento_avisado_em: string | null; paga_em: string | null; documento: string | null;
  } | null;
  como_pagar: string | null;
}

export interface ConteudoContrato {
  empresa: string;
  cliente: { nome: string; nif: string | null; morada: string | null };
  titulo: string;
  linhas: LinhaProposta[];
  valor_mes: number;
  valor_periodo: number;
  iva_taxa: number;
  periodicidade: Periodicidade;
  duracao_meses: number;
  data_inicio: string;
  condicoes: string;
}

/** O que o cliente tem de fazer agora. */
export type EtapaCliente = "responder" | "fora_de_prazo" | "recusada" | "assinar" | "pagar" | "a_confirmar" | "servico" | "suspenso" | "terminado" | "em_revisao";
export function etapaDoPercurso(p: Percurso): EtapaCliente {
  // um contrato terminado antes do pagamento deixa a proposta «substituída», mas ninguém está a preparar outra
  if (p.contrato?.estado === "terminado") return "terminado";
  if (p.proposta.estado === "substituida") return "em_revisao";
  if (p.proposta.estado === "recusada") return "recusada";
  if (p.proposta.estado === "enviada") return p.proposta.fora_de_prazo ? "fora_de_prazo" : "responder";
  if (!p.contrato) return "terminado";
  if (p.contrato.estado === "suspenso") return "suspenso";
  if (p.contrato.estado === "por_assinar") return "assinar";
  if (p.contrato.estado === "assinado") return p.fatura?.pagamento_avisado_em ? "a_confirmar" : "pagar";
  return "servico";
}
/** Ainda há alguma coisa a tratar com o cliente. */
export const percursoAberto = (p: Percurso): boolean => ["responder", "fora_de_prazo", "assinar", "pagar", "a_confirmar"].includes(etapaDoPercurso(p));

export const PASSOS_CLIENTE = ["Proposta", "Contrato", "Pagamento", "Serviço"] as const;
/** Quantos passos já estão feitos (0 a 4). */
export function passosFeitos(e: EtapaCliente): number {
  return e === "servico" ? 4 : e === "pagar" || e === "a_confirmar" ? 2 : e === "assinar" ? 1 : 0;
}

/** Duas casas, a meio para cima, sem o erro dos binários (1,005 dá 1,01). */
export const centimos = (n: number): number => Math.round((n + Number.EPSILON) * 100 + 1e-7) / 100;
export const comIva = (valor: number, taxa: number): number => centimos(valor * (1 + taxa / 100));
/** «1 250 €» ou «1 250,50 €». */
export const dinheiro = (n: number): string => euros(n).replace(/,00(?=\D*$)/, "");

// ---------------------------------------------------------------------------------------------------------------- o orçamento
export interface FormOrcamento {
  valores: Partial<Record<Servico, string>>;
  descricoes: Partial<Record<Servico, string>>;
  periodicidade: Periodicidade;
  data_inicio: string;
  iva_taxa: number;
  duracao_meses: string;
  validade_dias: string;
  mensagem: string;
  condicoes: string;
}

/** O que se lê de uma proposta para fazer outra a partir dela. */
export interface PropostaAnterior { linhas: LinhaProposta[]; periodicidade: Periodicidade; data_inicio: string; iva_taxa: number; duracao_meses: number; mensagem: string | null; condicoes: string }

/** Corrigir uma proposta começa pelo que lá estava. O início só fica se ainda não passou. */
export function orcamentoDaProposta(p: PropostaAnterior, dia: string): FormOrcamento {
  const linhas = Array.isArray(p.linhas) ? p.linhas : [];
  return {
    valores: Object.fromEntries(linhas.map((l) => [l.servico, String(Number(l.valor)).replace(".", ",")])),
    descricoes: Object.fromEntries(linhas.map((l) => [l.servico, l.descricao ?? ""])),
    periodicidade: p.periodicidade, data_inicio: p.data_inicio > dia ? p.data_inicio : diaUtilDaquiA(dia, 15), iva_taxa: Number(p.iva_taxa),
    duracao_meses: String(p.duracao_meses), validade_dias: "30", mensagem: p.mensagem ?? "", condicoes: p.condicoes,
  };
}

/** As condições de partida. São um ponto de partida em linguagem simples: a BMG Services valida-as antes de as usar com clientes. */
export const CONDICOES_BASE = [
  "1. A BMG Services presta os serviços descritos nesta proposta, nos edifícios indicados pelo cliente.",
  "2. O serviço começa na data de início. Se o primeiro pagamento só for recebido depois, começa nesse dia.",
  "3. O valor é pago no início de cada período. Ao valor acresce o IVA à taxa em vigor.",
  "4. O que não está descrito nesta proposta é orçamentado à parte e só avança com a aprovação do cliente.",
  "5. O cliente dá acesso aos espaços e aos equipamentos nos horários combinados.",
  "6. Qualquer das partes pode terminar o contrato com 60 dias de aviso por escrito.",
].join("\n");

export const servicosDoForm = (f: FormOrcamento): Servico[] => (["limpeza", "manutencao", "concierge"] as const).filter((s) => f.valores[s] !== undefined);
export const totalDoForm = (f: FormOrcamento): number => centimos(servicosDoForm(f).reduce((s, x) => s + (numeroOuNulo(milhares(f.valores[x])) ?? 0), 0));

/** «1 250,00» e «1.250,00» também são números. Um ponto só com três casas a seguir («1.250») lê-se como milhares. */
export function milhares(v: string | undefined): string {
  const t = (v ?? "").replace(/[\s€]/g, "");
  return t.includes(",") ? t.replace(/\./g, "") : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
}

export function validarOrcamento(f: FormOrcamento, hoje: string): string | null {
  const s = servicosDoForm(f);
  if (s.length === 0) return "Escolhe pelo menos um serviço.";
  for (const x of s) {
    const v = numeroOuNulo(milhares(f.valores[x]));
    if (v == null || v <= 0) return "Escreve o valor por mês de cada serviço.";
    if (v > 1_000_000) return "Há um valor demasiado alto. Confirma os números.";
  }
  if (!f.data_inicio) return "Escolhe a data de início.";
  if (f.data_inicio < hoje) return "A data de início já passou.";
  const dur = Number(f.duracao_meses);
  if (!Number.isInteger(dur) || dur < 1 || dur > 60) return "A duração vai de 1 a 60 meses.";
  const val = Number(f.validade_dias);
  if (!Number.isInteger(val) || val < 1 || val > 180) return "A validade vai de 1 a 180 dias.";
  if (!f.condicoes.trim()) return "Faltam as condições do contrato.";
  return null;
}

export function orcamentoParaBase(f: FormOrcamento) {
  return {
    linhas: servicosDoForm(f).map((s) => ({ servico: s, descricao: (f.descricoes[s] ?? "").trim(), valor: centimos(numeroOuNulo(milhares(f.valores[s]))!) })),
    periodicidade: f.periodicidade,
    data_inicio: f.data_inicio,
    iva_taxa: f.iva_taxa,
    duracao_meses: Number(f.duracao_meses),
    validade_dias: Number(f.validade_dias),
    mensagem: f.mensagem.trim(),
    condicoes: f.condicoes.trim(),
  };
}

// ---------------------------------------------------------------------------------------------------------------- a chamada
export type ResultadoChamada = "quer" | "pensar" | "nao_atendeu" | "nao_quer";
export const pedeData = (r: ResultadoChamada | null): boolean => r === "pensar" || r === "nao_atendeu";

/** O dia útil daqui a `dias` dias (ao fim de semana passa para segunda). `hoje` e o resultado em AAAA-MM-DD. */
export function diaUtilDaquiA(hoje: string, dias: number): string {
  const d = new Date(`${hoje}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Um número de telefone para `tel:` e WhatsApp: só algarismos e o «+». Um número português de 9 algarismos leva o 351. */
export function telefoneLimpo(v: string | null | undefined): string | null {
  const t = (v ?? "").replace(/[^\d+]/g, "").replace(/^00/, "+").replace(/(?!^)\+/g, "");
  if (/^[29]\d{8}$/.test(t)) return `+351${t}`;
  return /^\+?\d{9,15}$/.test(t) ? (t.startsWith("+") ? t : `+${t}`) : null;
}

// ---------------------------------------------------------------------------------------------------------------- a ligação do cliente
/** O código vai depois do «#»: essa parte nunca chega ao servidor nem aos registos de navegação. */
export const ligacaoDoCliente = (origem: string, codigo: string): string => `${origem}/bmg/proposta#${codigo}`;
/** O portal do cliente (todos os edifícios dele), e não só uma venda. */
export const ligacaoDoPortal = (origem: string, codigo: string): string => `${origem}/bmg/meu#${codigo}`;
export const codigoDaLigacao = (hash: string): string | null => {
  const c = hash.replace(/^#/, "").trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(c) ? c : null;
};
export function textoDoConvite(contacto: string | null, ligacao: string): string {
  const nome = (contacto ?? "").trim().split(/\s+/)[0];
  return `Olá${nome ? ` ${nome}` : ""}, aqui está a nossa proposta. Pode ver, aceitar e assinar nesta ligação:\n${ligacao}\n\nBMG Services`;
}

/** O erro é de a base ainda não ter as tabelas ou as funções deste percurso. */
export const faltaSqlDoPercurso = (e: unknown): boolean =>
  ["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"].includes((e as { code?: string } | null)?.code ?? "");
