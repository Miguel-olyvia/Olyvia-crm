// Porque se perdem os negócios, o que se passou em cada um e os números do Pipeline (23/12/2026, migração 20270170300000).
// Regras puras, com testes. O histórico junta o que a base anota (bmg_beta_negocio_eventos) às datas das propostas, contratos e pagamentos.
import { NOME_FASE, type FaseNegocio, type Negocio } from "@/lib/bms/tipos";
import { diaMes, somarMeses } from "../cobrancas/regrasCobrancas";
import type { Tom } from "../pecas";
import { eUnica } from "./regrasPercurso";
import { diaLisboa, horaLisboa } from "../tarefas/regrasTarefas";

export type MotivoPerdido = NonNullable<Negocio["perdido_motivo"]>;
export const MOTIVOS: readonly { id: MotivoPerdido; nome: string }[] = [
  { id: "preco", nome: "Preço" }, { id: "concorrente", nome: "Escolheu outra empresa" }, { id: "sem_resposta", nome: "Deixou de responder" },
  { id: "sem_necessidade", nome: "Não precisa" }, { id: "mais_tarde", nome: "Agora não, mais tarde" }, { id: "outro", nome: "Outro" },
];
export const NOME_MOTIVO = Object.fromEntries(MOTIVOS.map((m) => [m.id, m.nome])) as Record<MotivoPerdido, string>;

/** Quando se volta a falar com quem disse que não. */
export const voltas = (hoje: string): { id: string; nome: string }[] => [{ id: "", nome: "Não" }, { id: somarMeses(hoje, 3), nome: "3 meses" }, { id: somarMeses(hoje, 6), nome: "6 meses" }, { id: somarMeses(hoje, 12), nome: "1 ano" }];
export function validarPerdido(motivo: MotivoPerdido | null, volta: string, hoje: string): string | null {
  if (!motivo) return "Escolhe o motivo.";
  if (motivo === "mais_tarde" && !volta) return "Escolhe quando voltamos a falar.";
  return volta && volta <= hoje ? "Escolhe um dia depois de hoje." : null;
}
/** Perdeu-se, mas ficou marcado voltar a falar, e já chegou o dia. */
export const horaDeVoltar = (n: Pick<Negocio, "fase" | "perdido_motivo" | "proximo_contacto">, hoje: string): boolean => n.fase === "perdido" && !!n.perdido_motivo && !!n.proximo_contacto && n.proximo_contacto <= hoje;

// ---------------------------------------------------------------------------------------------------------------- o histórico
export type TipoEvento = "chamada" | "visita" | "pedido_levantamento" | "levantamento_enviado" | "levantamento_validado" | "perdido" | "reaberto" | "passo";
export interface Evento { id: string; tipo: TipoEvento; dados: { resultado?: string; volta?: string; quando?: string; motivo?: MotivoPerdido; de?: FaseNegocio; para?: FaseNegocio }; quem_nome: string | null; created_at: string }
export interface PropostaDatas { id: string; created_at: string; respondida_em: string | null; estado: string; motivo_recusa: string | null }
export interface ContratoDatas { id: string; assinado_em: string | null; bmg_assinado_em?: string | null; proposta_id?: string | null; /** Começou sem assinatura, porque já estava combinado com quem é cliente. */ combinado_em?: string | null; combinado_nome?: string | null }
export interface PagamentoDatas { id: string; paga_em: string | null; descricao: string }
export interface LinhaHistorico { id: string; quando: string; texto: string; nota: string | null; tom: Tom }

const FIM_PROPOSTA: Record<string, { texto: string; tom: Tom } | undefined> = { aceite: { texto: "O cliente aceitou a proposta", tom: "ok" }, recusada: { texto: "O cliente não aceitou a proposta", tom: "aviso" }, ajuste: { texto: "O cliente pediu um ajuste", tom: "azul" } };

/** Tudo o que se passou, do mais recente para o mais antigo. */
export function linhasDoHistorico(d: { criado: string; eventos: readonly Evento[]; propostas: readonly PropostaDatas[]; contratos: readonly ContratoDatas[]; pagamentos: readonly PagamentoDatas[]; /** Um trabalho de uma só vez. */ unica?: boolean }): LinhaHistorico[] {
  const out: LinhaHistorico[] = [{ id: "criado", quando: d.criado, texto: "Entrou no Pipeline", nota: null, tom: "neutro" }];
  const volta = (v?: string) => (v ? `Voltar a falar a ${diaMes(v)}` : null);
  for (const e of d.eventos) {
    const x = e.dados, junta = (texto: string, tom: Tom, nota: string | null = null) => out.push({ id: e.id, quando: e.created_at, texto, nota: [nota, e.quem_nome].filter(Boolean).join(" · ") || null, tom });
    switch (e.tipo) {
      case "chamada": junta(x.resultado === "nao_atendeu" ? "Ligou-se e não atendeu" : "Falou-se ao telefone", x.resultado === "nao_atendeu" ? "neutro" : "azul", volta(x.volta)); break;
      case "visita": junta("Visita marcada", "azul", x.quando ? `${diaMes(diaLisboa(x.quando))} às ${horaLisboa(x.quando)}` : null); break;
      case "pedido_levantamento": junta("Pediu-se o levantamento ao cliente", "azul"); break;
      case "levantamento_enviado": junta("O cliente enviou o levantamento", "ok"); break;
      case "levantamento_validado": junta("Levantamento confirmado", "ok"); break;
      case "perdido": junta("Perdido", "alerta", [x.motivo ? NOME_MOTIVO[x.motivo] : null, volta(x.volta)].filter(Boolean).join(" · ") || null); break;
      case "reaberto": junta("Voltou a abrir", "azul"); break;
      // a proposta, o contrato e o pagamento já têm linha própria: aqui só os passos que se mudaram à mão ou depois da chamada
      case "passo": if (x.para && !["proposta", "contrato", "em_servico"].includes(x.para)) junta(`Passou a ${NOME_FASE[x.para].toLowerCase()}`, "neutro"); break;
    }
  }
  const combinadas = new Set(d.contratos.filter((c) => c.combinado_em).map((c) => c.proposta_id));
  for (const p of d.propostas) {
    if (combinadas.has(p.id)) continue; // não seguiu para o cliente
    out.push({ id: `p:${p.id}`, quando: p.created_at, texto: "Proposta enviada", nota: null, tom: "lilas" });
    const fim = FIM_PROPOSTA[p.estado];
    if (p.respondida_em && fim) out.push({ id: `r:${p.id}`, quando: p.respondida_em, ...fim, nota: p.motivo_recusa });
  }
  for (const c of d.contratos) {
    if (c.combinado_em) out.push({ id: `c:${c.id}`, quando: c.combinado_em, texto: "Ficou combinado com o cliente", nota: c.combinado_nome ? `Disse que sim: ${c.combinado_nome}` : null, tom: "ok" });
    if (c.assinado_em) out.push({ id: `a:${c.id}`, quando: c.assinado_em, texto: "O cliente assinou o contrato", nota: null, tom: "ok" });
    if (c.bmg_assinado_em) out.push({ id: `b:${c.id}`, quando: c.bmg_assinado_em, texto: "A BMG Services assinou", nota: null, tom: "ok" });
  }
  // só o primeiro pagamento é da venda; os outros estão nas cobranças
  const primeiro = d.pagamentos.filter((p) => p.paga_em).sort((a, b) => a.paga_em!.localeCompare(b.paga_em!))[0];
  if (primeiro) out.push({ id: `f:${primeiro.id}`, quando: primeiro.paga_em!, texto: d.unica ? "O cliente pagou" : "Primeiro pagamento. O serviço começou", nota: null, tom: "ok" });
  return out.map((l, i) => ({ l, i })).sort((a, b) => Date.parse(b.l.quando) - Date.parse(a.l.quando) || b.i - a.i).map((x) => x.l);
}

// ---------------------------------------------------------------------------------------------------------------- os números
export interface NumerosPipeline { abertos: number; valorAberto: number; semValor: number; ganhos: number; perdidos: number; /** O que está em aberto em trabalhos de uma só vez: não se soma ao que é por mês. */ valorUnico: number; /** 0 a 100; `null` com menos de cinco negócios fechados. */ fecho: number | null; motivos: { nome: string; n: number }[] }
/** Abaixo disto uma percentagem não diz nada. */
export const MINIMO_FECHADOS = 5;
/** Os negócios entrados no último ano. As renovações não contam para a taxa de fecho: já eram clientes. Quem se ganhou e já renovou
 *  conta uma vez, pelo negócio de origem: por isso aqui entram todos, também os que já saíram do quadro. */
export function numerosDoPipeline(negocios: readonly Negocio[], hoje: string): NumerosPipeline {
  const abertos = negocios.filter((n) => n.fase !== "perdido" && n.fase !== "em_servico"), desde = somarMeses(hoje, -12);
  const novos = negocios.filter((n) => !n.renova_contrato_id && diaLisboa(n.created_at) >= desde), ganhos = novos.filter((n) => n.fase === "em_servico").length, perdidosL = novos.filter((n) => n.fase === "perdido");
  const conta = new Map<MotivoPerdido, number>();
  for (const n of perdidosL) if (n.perdido_motivo) conta.set(n.perdido_motivo, (conta.get(n.perdido_motivo) ?? 0) + 1);
  const fechados = ganhos + perdidosL.length;
  return {
    abertos: abertos.length, valorAberto: Math.round(abertos.reduce((s, n) => s + Number(n.valor_mensal ?? 0) * 100, 0)) / 100, semValor: abertos.filter((n) => !n.valor_mensal && !n.valor_unico).length, valorUnico: Math.round(abertos.reduce((s, n) => s + Number(n.valor_unico ?? 0) * 100, 0)) / 100,
    ganhos, perdidos: perdidosL.length, fecho: fechados >= MINIMO_FECHADOS ? Math.round((ganhos / fechados) * 100) : null,
    motivos: [...conta].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ nome: NOME_MOTIVO[id], n })),
  };
}

const limpo = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Procura no nome, no contacto, no cliente, no email e no telefone (com ou sem espaços). */
export function procurarNegocios(l: readonly Negocio[], texto: string, cliente: (id: string) => string | undefined): Negocio[] {
  const p = limpo(texto).split(/\s+/).filter(Boolean), digitos = texto.replace(/\D/g, "");
  if (!p.length) return [...l];
  return l.filter((n) => {
    if (digitos.length >= 4 && !/[a-z]/i.test(texto) && (n.contacto_telefone ?? "").replace(/\D/g, "").includes(digitos)) return true;
    const t = limpo([n.titulo, n.contacto_nome, n.contacto_email, n.cliente_id ? cliente(n.cliente_id) : null].filter(Boolean).join(" "));
    return p.every((x) => t.includes(x));
  });
}

// ---------------------------------------------------------------------------------------------------------------- renovar
/** Quantos dias antes do fim se oferece a renovação. */
export const DIAS_RENOVAR = 90;
export type EstadoRenovacao = { que: "renovar" } | { que: "a_decorrer"; negocioId: string } | { que: "renovado" };
/** O que dizer da renovação de um contrato; `null` enquanto falta muito (ou se não tem fim). */
export function renovacaoDo(c: { id: string; estado: string; data_fim: string | null; periodicidade_pagamento?: string | null }, negocios: readonly Pick<Negocio, "id" | "fase" | "renova_contrato_id">[], hoje: string): EstadoRenovacao | null {
  // um trabalho de uma só vez acaba e pronto
  if (eUnica(c.periodicidade_pagamento)) return null;
  const n = negocios.find((x) => x.renova_contrato_id === c.id && x.fase !== "perdido");
  if (n) return n.fase === "em_servico" ? { que: "renovado" } : { que: "a_decorrer", negocioId: n.id };
  if (!c.data_fim || (c.estado !== "ativo" && c.estado !== "suspenso")) return null;
  return (Date.parse(`${c.data_fim}T12:00:00Z`) - Date.parse(`${hoje}T12:00:00Z`)) / 864e5 <= DIAS_RENOVAR ? { que: "renovar" } : null;
}
