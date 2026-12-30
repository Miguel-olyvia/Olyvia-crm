// BMLar Beta: regras puras dos contratos e das rotinas (sem React nem base de dados), para testar à parte.
import { DIAS_SEMANA, FREQUENCIAS, type Contrato, type Frequencia, type Rotina } from "@/lib/bms/tiposOperacao";
import { eUnica } from "../percurso/regrasPercurso";
import { SERVICOS, euros, numeroOuNulo, ouNulo, type Negocio, type Servico, type TipoAtivo } from "@/lib/bms/tipos";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** A data de hoje («AAAA-MM-DD») em Lisboa, seja qual for o fuso do browser. */
export const hoje = (): string => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};

/** «2026-12-18» → «18 de dezembro de 2026». Vazio ou inválido → «». */
export function dataPorExtenso(d: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d ?? "");
  if (!m) return "";
  const mes = MESES[Number(m[2]) - 1];
  return mes ? `${Number(m[3])} de ${mes} de ${m[1]}` : "";
}

/** O período de um contrato: «De 1 de janeiro de 2027 a 31 de dezembro de 2027» ou «Desde …». */
export function descreverPeriodo(c: Pick<Contrato, "data_inicio" | "data_fim">): string {
  const ini = dataPorExtenso(c.data_inicio);
  const fim = dataPorExtenso(c.data_fim);
  if (ini && fim) return `De ${ini} a ${fim}`;
  if (ini) return `Desde ${ini}`;
  return "Sem datas";
}

/** «Avença de 4 200,00 € · Trimestral» ou «Sem avença». */
export function descreverAvenca(c: Pick<Contrato, "tem_avenca" | "valor_avenca" | "periodicidade_pagamento">): string {
  if (eUnica(c.periodicidade_pagamento)) return c.valor_avenca != null ? `${euros(c.valor_avenca)}, uma só vez` : "Uma só vez";
  if (!c.tem_avenca) return "Sem avença";
  const valor = c.valor_avenca != null ? `Avença de ${euros(c.valor_avenca)}` : "Avença";
  const per = (c.periodicidade_pagamento ?? "").trim();
  return per ? `${valor} · ${per}` : valor;
}

/** Os dias por extenso curto: [1] → «seg», [1,4] → «seg e qui», [1,3,5] → «seg, qua e sex». Ordenados e sem repetidos. */
export function descreverDias(dias: readonly number[]): string {
  const nomes = [...new Set(dias)]
    .sort((a, b) => a - b)
    .map((d) => DIAS_SEMANA.find((x) => x.id === d)?.curto.toLowerCase())
    .filter((x): x is string => !!x);
  if (nomes.length <= 1) return nomes[0] ?? "";
  return `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}

export const usaDiasDaSemana = (f: Frequencia): boolean => f === "diaria" || f === "semanal" || f === "quinzenal";
const DIAS_UTEIS = [1, 2, 3, 4, 5];
const ehDiasUteis = (dias: readonly number[]) => dias.length === 5 && DIAS_UTEIS.every((d) => dias.includes(d));

/** «HH:MM:SS» ou «HH:MM» → «HH:MM». */
export const horaCurta = (h: string | null | undefined): string => (h ?? "").slice(0, 5);

/** Minutos em texto curto: 720 → «12 h», 90 → «1 h 30 min», 45 → «45 min». */
export function descreverDuracao(min: number): string {
  const total = Math.round(min);
  if (!(total > 0)) return "";
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Sem maiúsculas nem acentos, para comparar nomes. */
const simples = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** A especialidade da rotina, ou nada quando repete o nome do serviço («Limpeza» no serviço Limpeza). */
export function especialidadeUtil(especialidade: string | null | undefined, nomeServico: string): string {
  const e = (especialidade ?? "").trim();
  return e && simples(e) !== simples(nomeServico) ? e : "";
}

/** «Todas as semanas, seg e qui, às 08:00, 90 min». Na frequência diária, os dias só aparecem se não forem de segunda a sexta. */
export function descreverFrequencia(r: Pick<Rotina, "frequencia" | "dias_semana" | "hora_inicio" | "duracao_min">): string {
  const nome = FREQUENCIAS.find((f) => f.id === r.frequencia)?.nome ?? r.frequencia;
  const partes = [nome];
  const dias = r.dias_semana ?? [], todos = new Set(dias).size === 7;
  // «Todas as semanas, seg, ter, qua, qui e sex» é o mesmo que «Todos os dias úteis», e lê-se pior
  if (r.frequencia !== "quinzenal" && usaDiasDaSemana(r.frequencia) && (todos || ehDiasUteis(dias))) partes[0] = todos ? "Todos os dias" : FREQUENCIAS.find((f) => f.id === "diaria")!.nome;
  else if (usaDiasDaSemana(r.frequencia) && dias.length > 0) partes.push(descreverDias(dias));
  const hora = horaCurta(r.hora_inicio);
  if (hora) partes.push(`às ${hora}`);
  if (r.duracao_min > 0) partes.push(descreverDuracao(r.duracao_min));
  return partes.join(", ");
}

/** O tipo de ativo que combina com o serviço (limpeza → espaço, manutenção → equipamento, front desk → posto). */
export const TIPO_ATIVO_DO_SERVICO: Record<Servico, TipoAtivo> = { limpeza: "espaco", manutencao: "equipamento", concierge: "posto" };

/** Nome sugerido: «Limpeza · Casa de banho piso 1», ou só o serviço sem ativo. */
export function nomeSugerido(servico: Servico, nomeServico: string, nomeAtivo?: string | null): string {
  void servico;
  const ativo = (nomeAtivo ?? "").trim();
  return ativo ? `${nomeServico} · ${ativo}` : nomeServico;
}

/** Campos das rotinas cuja mudança obriga a refazer as tarefas futuras: a agenda e o que as tarefas copiam da rotina. */
const CAMPOS_QUE_REFAZEM = [
  "frequencia", "dias_semana", "hora_inicio", "duracao_min", "data_inicio", "data_fim", "ativa",
  "edificio_id", "ativo_id", "servico", "nome", "descricao", "especialidade", "empresa_responsavel_id",
] as const;
export type DadosRotina = Pick<Rotina, (typeof CAMPOS_QUE_REFAZEM)[number] | "feriados">;

const normDias = (d: readonly number[] | null | undefined) => [...new Set(d ?? [])].sort((a, b) => a - b).join(",");
const norm = (v: string | null | undefined) => (v ?? "").trim();

export function rotinaMudouAgenda(antes: DadosRotina, depois: DadosRotina): boolean {
  return (
    antes.frequencia !== depois.frequencia ||
    normDias(antes.dias_semana) !== normDias(depois.dias_semana) ||
    horaCurta(antes.hora_inicio) !== horaCurta(depois.hora_inicio) ||
    antes.duracao_min !== depois.duracao_min ||
    (depois.feriados !== undefined && antes.feriados !== depois.feriados) ||
    antes.data_inicio !== depois.data_inicio ||
    norm(antes.data_fim) !== norm(depois.data_fim) ||
    antes.ativa !== depois.ativa ||
    antes.edificio_id !== depois.edificio_id ||
    norm(antes.ativo_id) !== norm(depois.ativo_id) ||
    antes.servico !== depois.servico ||
    norm(antes.nome) !== norm(depois.nome) ||
    norm(antes.descricao) !== norm(depois.descricao) ||
    norm(antes.especialidade) !== norm(depois.especialidade) ||
    norm(antes.empresa_responsavel_id) !== norm(depois.empresa_responsavel_id)
  );
}

/** Um contrato ativo que muda de datas obriga a refazer as rotinas ativas (as tarefas futuras seguem as datas). */
export function contratoMudouDatas(antes: Pick<Contrato, "estado" | "data_inicio" | "data_fim">, depois: Pick<Contrato, "estado" | "data_inicio" | "data_fim">): boolean {
  return antes.estado === "ativo" && depois.estado === "ativo" && (antes.data_inicio !== depois.data_inicio || norm(antes.data_fim) !== norm(depois.data_fim));
}

/** O aviso quando o registo ficou gravado mas a RPC das tarefas falhou; null se correu bem. */
export function avisoTarefas(erro: string | null | undefined): string | null {
  const e = (erro ?? "").trim();
  if (!e) return null;
  return `Ficou gravado, mas as tarefas não foram geradas: ${e.replace(/[.\s]+$/, "")}. Volta a gravar a rotina ou usa Gerar as tarefas.`;
}

/** O texto da confirmação quando há tarefas já com técnico; null se não houver. Com um técnico fixo, as novas nascem na agenda dele. */
export function textoConfirmarAtribuidas(n: number, fixo?: string | null): string | null {
  if (n <= 0) return null;
  if (fixo) return `${n === 1 ? "1 tarefa já entregue é refeita" : `${n} tarefas já entregues são refeitas`}. As novas entram na agenda de ${fixo}, quando estiver livre. Uma troca feita só para um dia perde-se.`;
  return `${n} ${n === 1 ? "tarefa já tem técnico e volta" : "tarefas já têm técnico e voltam"} a Por atribuir.`;
}

// ---------------------------------------------------------------------------------------------------------------- formulários
export interface FormContrato {
  titulo: string;
  estado: Contrato["estado"];
  data_inicio: string;
  data_fim: string;
  tem_avenca: boolean;
  valor_avenca: string;
  periodicidade_pagamento: string;
  notas: string;
}

/** Devolve a mensagem do primeiro problema, ou null se estiver tudo certo. */
export function validarContrato(f: FormContrato): string | null {
  if (!f.titulo.trim()) return "Escreve o título do contrato.";
  if (!f.data_inicio) return "Escolhe a data de início.";
  if (f.data_fim && f.data_fim < f.data_inicio) return "A data de fim não pode ser antes do início.";
  if (f.tem_avenca) {
    const v = numeroOuNulo(f.valor_avenca);
    if (v == null || v <= 0) return "Escreve o valor da avença (maior que zero).";
    if (!f.periodicidade_pagamento.trim()) return "Escreve a periodicidade de pagamento, por exemplo «Mensal».";
  }
  return null;
}

/** Do formulário para as colunas de bmg_beta_contratos. Sem avença, o valor e a periodicidade ficam vazios. */
export function contratoParaBase(f: FormContrato) {
  return {
    titulo: f.titulo.trim(),
    estado: f.estado,
    data_inicio: f.data_inicio,
    data_fim: ouNulo(f.data_fim),
    tem_avenca: f.tem_avenca,
    valor_avenca: f.tem_avenca ? numeroOuNulo(f.valor_avenca) : null,
    periodicidade_pagamento: f.tem_avenca ? ouNulo(f.periodicidade_pagamento) : null,
    notas: ouNulo(f.notas),
  };
}

export interface FormRotina {
  servico: Servico;
  edificio_id: string;
  ativo_id: string;
  nome: string;
  descricao: string;
  frequencia: Frequencia;
  dias_semana: number[];
  hora_inicio: string; // HH:MM
  duracao_min: string;
  especialidade: string;
  empresa_responsavel_id: string;
  /** O técnico fixo («» = ninguém). Só vai para a base quando ela já o guarda. */
  tecnico_pessoa_id?: string;
  data_inicio: string;
  data_fim: string;
}

export function validarRotina(f: FormRotina): string | null {
  if (!f.edificio_id) return "Escolhe o edifício.";
  if (!f.nome.trim()) return "Escreve o nome da rotina.";
  if (usaDiasDaSemana(f.frequencia) && f.dias_semana.length === 0) return "Escolhe pelo menos um dia da semana.";
  if (!/^([01]\d|2[0-3]):[0-5]\d/.test(f.hora_inicio)) return "Escolhe a hora de início.";
  const d = numeroOuNulo(f.duracao_min);
  if (d == null || !Number.isInteger(d) || d < 5 || d > 1440) return "A duração é em minutos, entre 5 e 1440.";
  if (!f.data_inicio) return "Escolhe a data de início.";
  if (f.data_fim && f.data_fim < f.data_inicio) return "A data de fim não pode ser antes do início.";
  return null;
}

/** Do formulário para as colunas de bmg_beta_rotinas. Só leva dias da semana quem os usa. */
export function rotinaParaBase(f: FormRotina) {
  return {
    servico: f.servico,
    edificio_id: f.edificio_id,
    ativo_id: ouNulo(f.ativo_id),
    nome: f.nome.trim(),
    descricao: ouNulo(f.descricao),
    frequencia: f.frequencia,
    dias_semana: usaDiasDaSemana(f.frequencia) ? [...new Set(f.dias_semana)].sort((a, b) => a - b) : [],
    hora_inicio: `${f.hora_inicio.slice(0, 5)}:00`,
    duracao_min: Math.round(numeroOuNulo(f.duracao_min) ?? 60),
    especialidade: ouNulo(f.especialidade),
    empresa_responsavel_id: ouNulo(f.empresa_responsavel_id),
    data_inicio: f.data_inicio,
    data_fim: ouNulo(f.data_fim),
  };
}

// ---------------------------------------------------------------------------------------------------------------- mais serviços
/** «Limpeza e manutenção: Sede». É o nome do negócio, da proposta e do contrato. */
export function tituloDoServico(servicos: readonly Servico[], onde: string): string {
  const n = SERVICOS.filter((s) => servicos.includes(s.id)).map((s, i) => (i ? s.nome.charAt(0).toLowerCase() + s.nome.slice(1) : s.nome));
  return `${n.length > 1 ? `${n.slice(0, -1).join(", ")} e ${n[n.length - 1]}` : n[0] ?? "Serviço"}: ${onde}`;
}
/** Os negócios que se começaram com este cliente e ainda não estão em serviço nem perdidos. */
export const negociosAAndar = (l: readonly Negocio[]): Negocio[] => l.filter((n) => n.fase !== "perdido" && n.fase !== "em_servico" && !n.renovado_por && !n.concluido_em);
