/**
 * As requisições de máquinas do grupo Serviço (a lavadora sai às 9h com o Zé para a obra X, volta às 18h, com o horímetro e a checklist):
 * as formas que as RPC `rpc_maquina_*` devolvem (leitura TOLERANTE: uma chave em falta ou de forma errada dá `null`, nunca rebenta), o
 * «atrasada», as horas por omissão e as MESMAS regras de validação que a base aplica (migration 20270132000000), para mostrar o erro
 * junto do campo antes de ir à base. Puro: nada aqui toca na rede. Os erros saem como chaves de tradução.
 */
import { diaLisboa, horaLisboa, instanteLisboa } from "@/hooks/pessoas/tempoLisboa";
import { numeroDoCampo } from "./numeroCampo";

/** A checklist fixa, pela ordem de apresentação. Igual a `maquina_checklist_itens()` da migration. */
export const ITENS_CHECKLIST = ["limpa", "funciona", "sem_danos_visiveis", "acessorios_completos", "mangueiras_cabos"] as const;
export type ItemChecklist = (typeof ITENS_CHECKLIST)[number];
export type ChecklistValor = "ok" | "nc";
export type Checklist = Record<ItemChecklist, ChecklistValor>;
/** As respostas à medida que se dão: sem resposta por omissão. */
export type RespostasChecklist = Partial<Checklist>;

export const ESTADOS_REGRESSO = ["ok", "com_danos", "avariada"] as const;
export type EstadoRegresso = (typeof ESTADOS_REGRESSO)[number];

/** Os limites da base (CHECKs e RPC). As horas e os dias são os das regras ATV44 a ATV52. */
export const LIMITES_REQUISICAO = {
  destino: 200,
  acessorios: 500,
  notas: 1000,
  danos: 1000,
  danosMinimo: 3,
  horimetroMaximo: 1_000_000,
  /** A saída pode ser registada até 30 dias para trás. */
  saidaDiasAtras: 30,
  /** O regresso previsto fica a um ano da saída, no máximo. */
  regressoDiasMaximo: 366,
  /** Tolerância para o «agora» (relógios): saída e regresso não podem estar mais de 10 minutos no futuro. */
  toleranciaFuturoMs: 10 * 60_000,
} as const;

const MS_DIA = 86_400_000;

/** A requisição aberta de uma máquina, como vem em `rpc_ativos_listar` e `rpc_ativo_ler` (`requisicao_aberta`). */
export interface RequisicaoAberta {
  id: string;
  pessoaId: string | null;
  pessoaNome: string | null;
  /** Sempre preenchido: «código - título» da obra, ou o texto livre. */
  destino: string;
  opsObraId: string | null;
  saidaEm: string;
  regressoPrevistoEm: string;
  /** Como a base viu à hora da leitura; o ecrã recalcula com `estaAtrasada`. */
  atrasada: boolean;
}

/** Uma requisição (aberta ou devolvida), como vem em `rpc_maquina_requisicoes_listar`. */
export interface Requisicao {
  id: string;
  ativoId: string;
  ativoNome: string | null;
  ativoCodigo: string | null;
  armazemId: string | null;
  armazemNome: string | null;
  pessoaId: string | null;
  pessoaNome: string | null;
  opsObraId: string | null;
  destino: string;
  saidaEm: string;
  regressoPrevistoEm: string;
  atrasada: boolean;
  horimetroSaida: number | null;
  checklistSaida: Checklist | null;
  acessoriosSaida: string | null;
  notasSaida: string | null;
  estado: "aberta" | "devolvida";
  regressoEm: string | null;
  devolvidaPorPessoaId: string | null;
  devolvidaPorNome: string | null;
  horimetroRegresso: number | null;
  checklistRegresso: Checklist | null;
  acessoriosRegresso: string | null;
  estadoRegresso: EstadoRegresso | null;
  danosDescricao: string | null;
  notasRegresso: string | null;
  /** Só com `ativos.edit`. */
  autorizadaPorNome: string | null;
  registadoPorNome: string | null;
}

type Linha = Record<string, unknown>;
const objeto = (v: unknown): Linha | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Linha) : null);
const texto = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const numeroOuNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const eEstadoRegresso = (v: unknown): v is EstadoRegresso => (ESTADOS_REGRESSO as readonly unknown[]).includes(v);

/** Uma checklist guardada: um objecto com TODOS os itens e cada valor `ok` ou `nc`; qualquer outra forma dá `null`. */
export function checklistDaLinha(v: unknown): Checklist | null {
  const o = objeto(v);
  if (!o) return null;
  const saida = {} as Checklist;
  for (const item of ITENS_CHECKLIST) {
    const valor = o[item];
    if (valor !== "ok" && valor !== "nc") return null;
    saida[item] = valor;
  }
  return saida;
}

/** A requisição aberta de uma linha de `rpc_ativos_listar` / `rpc_ativo_ler`; `null` se não há, ou se a forma não serve. */
export function requisicaoAbertaDaLinha(v: unknown): RequisicaoAberta | null {
  const l = objeto(v);
  if (!l) return null;
  const id = texto(l.id);
  const saidaEm = texto(l.saida_em);
  const regressoPrevistoEm = texto(l.regresso_previsto_em);
  if (!id || !saidaEm || !regressoPrevistoEm) return null;
  return {
    id,
    pessoaId: texto(l.pessoa_id),
    pessoaNome: texto(l.pessoa_nome),
    destino: texto(l.destino_texto) ?? "",
    opsObraId: texto(l.ops_obra_id),
    saidaEm,
    regressoPrevistoEm,
    atrasada: l.atrasada === true,
  };
}

/** Uma linha de `rpc_maquina_requisicoes_listar`; `null` se não tem id, datas ou um estado conhecido. */
export function requisicaoDaLinha(v: unknown): Requisicao | null {
  const l = objeto(v);
  if (!l) return null;
  const id = texto(l.id);
  const saidaEm = texto(l.saida_em);
  const regressoPrevistoEm = texto(l.regresso_previsto_em);
  if (!id || !saidaEm || !regressoPrevistoEm) return null;
  if (l.estado !== "aberta" && l.estado !== "devolvida") return null;
  return {
    id,
    ativoId: texto(l.ativo_id) ?? "",
    ativoNome: texto(l.ativo_nome),
    ativoCodigo: texto(l.ativo_codigo),
    armazemId: texto(l.armazem_id),
    armazemNome: texto(l.armazem_nome),
    pessoaId: texto(l.pessoa_id),
    pessoaNome: texto(l.pessoa_nome),
    opsObraId: texto(l.ops_obra_id),
    destino: texto(l.destino_texto) ?? "",
    saidaEm,
    regressoPrevistoEm,
    atrasada: l.atrasada === true,
    horimetroSaida: numeroOuNull(l.horimetro_saida),
    checklistSaida: checklistDaLinha(l.checklist_saida),
    acessoriosSaida: texto(l.acessorios_saida),
    notasSaida: texto(l.notas_saida),
    estado: l.estado,
    regressoEm: texto(l.regresso_em),
    devolvidaPorPessoaId: texto(l.devolvida_por_pessoa_id),
    devolvidaPorNome: texto(l.devolvida_por_nome),
    horimetroRegresso: numeroOuNull(l.horimetro_regresso),
    checklistRegresso: checklistDaLinha(l.checklist_regresso),
    acessoriosRegresso: texto(l.acessorios_regresso),
    estadoRegresso: eEstadoRegresso(l.estado_regresso) ? l.estado_regresso : null,
    danosDescricao: texto(l.danos_descricao),
    notasRegresso: texto(l.notas_regresso),
    autorizadaPorNome: texto(l.autorizada_por_nome),
    registadoPorNome: texto(l.regresso_registado_por_nome),
  };
}

/** A hora do `ultimo_regresso_em` ou de uma requisição, como milissegundos; `null` se o texto não é uma data. */
const milissegundos = (iso: string | null): number | null => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : t;
};

/** Atrasada: aberta e o regresso previsto já passou. Calcula-se na leitura, nunca se guarda. Uma devolvida nunca está atrasada. */
export function estaAtrasada(req: { estado?: "aberta" | "devolvida"; regressoPrevistoEm: string }, agoraMs: number): boolean {
  if (req.estado === "devolvida") return false;
  const previsto = milissegundos(req.regressoPrevistoEm);
  return previsto !== null && previsto < agoraMs;
}

// ---------------------------------------------------------------------------------------------------------------- horas (hora de Lisboa)
// A empresa trabalha em Lisboa (Europe/Lisbon, com a hora de verão), seja qual for o fuso da máquina de quem abre o ecrã: os campos, as horas
// por omissão (agora, 18:00) e o que se mostra («Atrasada desde», as etiquetas) são as de Lisboa. O que vai para a base são instantes
// absolutos (ISO com o desvio certo de Lisboa), nunca a hora escrita sem fuso.

const MS_DIA_LISBOA = 86_400_000;

/** O valor de um `<input type="datetime-local">`: «AAAA-MM-DDTHH:mm», na hora de Lisboa; vazio se `d` não é uma data. */
export function paraInputLisboa(d: Date): string {
  const iso = Number.isNaN(d.getTime()) ? null : d.toISOString();
  const dia = diaLisboa(iso);
  const hora = horaLisboa(iso);
  return dia && hora ? `${dia}T${hora}` : "";
}

/**
 * O contrário: o instante em que o relógio de Lisboa marca essa data e hora, ou `null` se o texto não é uma data e hora reais — incluindo a
 * hora que não existe (a que salta na mudança de hora de março).
 */
export function deInputLisboa(s: string): Date | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(s.trim());
  if (!m) return null;
  const iso = instanteLisboa(m[1], m[2]);
  if (!iso) return null;
  const d = new Date(iso);
  return paraInputLisboa(d) === `${m[1]}T${m[2]}` ? d : null;
}

/** O regresso previsto por omissão: hoje às 18:00 de Lisboa, ou amanhã às 18:00 se já passou (ou é) essa hora. */
export function regressoPrevistoPorOmissao(agora: Date): Date {
  const hoje = diaLisboa(agora.toISOString());
  const hojeAs18 = hoje ? deInputLisboa(`${hoje}T18:00`) : null;
  if (!hoje || !hojeAs18) return new Date(agora.getTime() + MS_DIA_LISBOA);
  if (agora.getTime() < hojeAs18.getTime()) return hojeAs18;
  const [a, m, d] = hoje.split("-").map(Number);
  const amanha = new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10);
  return deInputLisboa(`${amanha}T18:00`) ?? new Date(hojeAs18.getTime() + MS_DIA_LISBOA);
}

/** A saída por omissão: agora, ao minuto, e nunca antes do último regresso desta máquina (a base recusa com ATV45). */
export function saidaPorOmissao(agora: Date, ultimoRegressoEm: string | null): Date {
  const d = new Date(agora.getTime());
  d.setSeconds(0, 0);
  const ultimo = milissegundos(ultimoRegressoEm);
  if (ultimo === null || ultimo <= d.getTime()) return d;
  // O campo só tem minutos: arredonda para cima, para nunca ficar antes do regresso.
  const u = new Date(ultimo);
  if (u.getSeconds() > 0 || u.getMilliseconds() > 0) {
    u.setSeconds(0, 0);
    u.setMinutes(u.getMinutes() + 1);
  }
  return u;
}

// ---------------------------------------------------------------------------------------------------------------- validação

export type CampoRequisicao = "pessoa" | "destino" | "datas" | "horimetro" | "checklist" | "acessorios" | "notas" | "regressoEm" | "estadoRegresso" | "danos" | "armazemCasa";
export type ErrosRequisicao = Partial<Record<CampoRequisicao, string>>;

export interface FormRequisicao {
  pessoaId: string;
  destinoTipo: "obra" | "texto";
  opsObraId: string;
  destinoTexto: string;
  /** `datetime-local`: «AAAA-MM-DDTHH:mm». */
  saida: string;
  regressoPrevisto: string;
  horimetro: string;
  checklist: RespostasChecklist;
  acessorios: string;
  notas: string;
}

export interface FormRegresso {
  pessoaId: string;
  regressoEm: string;
  horimetro: string;
  checklist: RespostasChecklist;
  acessorios: string;
  estado: EstadoRegresso;
  danos: string;
  notas: string;
}

const checklistCompleta = (c: RespostasChecklist): boolean => ITENS_CHECKLIST.every((i) => c[i] === "ok" || c[i] === "nc");
const umaCasa = (n: number): number => Math.round(n * 10) / 10;

/** O horímetro escrito: `{ valor: null }` vazio, `{ erro }` ilegível ou fora dos limites, `{ valor }` legível. */
function lerHorimetro(t: string): { valor: number | null; erro: boolean } {
  const n = numeroDoCampo(t);
  if (n === null) return { valor: null, erro: false };
  if (Number.isNaN(n) || n < 0 || n >= LIMITES_REQUISICAO.horimetroMaximo) return { valor: null, erro: true };
  return { valor: umaCasa(n), erro: false };
}

/**
 * As regras da saída (as da RPC `rpc_maquina_requisitar`): pessoa, destino (uma obra OU um texto), datas (saída entre há 30 dias e agora,
 * regresso previsto depois da saída e a um ano no máximo, saída nunca antes do último regresso), horímetro (opcional, nunca abaixo do
 * último valor conhecido), checklist toda respondida e os limites dos textos. Devolve as chaves de tradução, por campo.
 */
export function validarRequisicao(f: FormRequisicao, agora: Date, ultimoRegressoEm: string | null, ultimoHorimetro: number | null): ErrosRequisicao {
  const erros: ErrosRequisicao = {};
  if (f.pessoaId === "") erros.pessoa = "ativos.requisicao.val.pessoa";

  const texto = f.destinoTexto.trim();
  if (f.destinoTipo === "obra" ? f.opsObraId === "" : texto === "" || texto.length > LIMITES_REQUISICAO.destino) erros.destino = "ativos.requisicao.val.destino";

  const saida = deInputLisboa(f.saida);
  const volta = deInputLisboa(f.regressoPrevisto);
  const ultimo = milissegundos(ultimoRegressoEm);
  if (!saida || !volta) erros.datas = "ativos.requisicao.val.datas";
  else if (saida.getTime() < agora.getTime() - LIMITES_REQUISICAO.saidaDiasAtras * MS_DIA) erros.datas = "ativos.requisicao.val.saidaAntiga";
  else if (saida.getTime() > agora.getTime() + LIMITES_REQUISICAO.toleranciaFuturoMs) erros.datas = "ativos.requisicao.val.saidaFuturo";
  else if (volta.getTime() <= saida.getTime()) erros.datas = "ativos.requisicao.val.regressoAntes";
  else if (volta.getTime() > saida.getTime() + LIMITES_REQUISICAO.regressoDiasMaximo * MS_DIA) erros.datas = "ativos.requisicao.val.regressoLonge";
  else if (ultimo !== null && saida.getTime() < ultimo) erros.datas = "ativos.requisicao.val.saidaAntesRegresso";

  const h = lerHorimetro(f.horimetro);
  if (h.erro) erros.horimetro = "ativos.requisicao.val.horimetro";
  else if (h.valor !== null && ultimoHorimetro !== null && h.valor < umaCasa(ultimoHorimetro)) erros.horimetro = "ativos.requisicao.val.horimetroMenorAnterior";

  if (!checklistCompleta(f.checklist)) erros.checklist = "ativos.requisicao.val.checklist";
  if (f.acessorios.trim().length > LIMITES_REQUISICAO.acessorios) erros.acessorios = "ativos.requisicao.val.acessorios";
  if (f.notas.trim().length > LIMITES_REQUISICAO.notas) erros.notas = "ativos.requisicao.val.notas";
  return erros;
}

/**
 * As regras do regresso (as da RPC `rpc_maquina_regresso`): quem devolve, hora (depois da saída e não no futuro), horímetro (obrigatório
 * se houve na saída e nunca menor), checklist toda respondida, danos descritos (3 caracteres) com «com danos» ou «avariada».
 */
export function validarRegresso(f: FormRegresso, requisicao: { saidaEm: string; horimetroSaida: number | null }, agora: Date): ErrosRequisicao {
  const erros: ErrosRequisicao = {};
  if (f.pessoaId === "") erros.pessoa = "ativos.requisicao.val.pessoa";

  const quando = deInputLisboa(f.regressoEm);
  const saida = milissegundos(requisicao.saidaEm);
  if (!quando) erros.regressoEm = "ativos.regresso.val.regressoEm";
  else if (saida !== null && quando.getTime() < saida) erros.regressoEm = "ativos.regresso.val.antesSaida";
  else if (quando.getTime() > agora.getTime() + LIMITES_REQUISICAO.toleranciaFuturoMs) erros.regressoEm = "ativos.regresso.val.futuro";

  const h = lerHorimetro(f.horimetro);
  if (h.erro) erros.horimetro = "ativos.requisicao.val.horimetro";
  else if (h.valor === null && requisicao.horimetroSaida !== null) erros.horimetro = "ativos.regresso.val.horimetroFalta";
  else if (h.valor !== null && requisicao.horimetroSaida !== null && h.valor < umaCasa(requisicao.horimetroSaida)) erros.horimetro = "ativos.regresso.val.horimetroMenor";

  if (!checklistCompleta(f.checklist)) erros.checklist = "ativos.requisicao.val.checklist";
  if (f.estado !== "ok" && f.danos.trim().length < LIMITES_REQUISICAO.danosMinimo) erros.danos = "ativos.regresso.val.danos";
  else if (f.danos.trim().length > LIMITES_REQUISICAO.danos) erros.danos = "ativos.regresso.val.danosLongo";
  if (f.acessorios.trim().length > LIMITES_REQUISICAO.acessorios) erros.acessorios = "ativos.requisicao.val.acessorios";
  if (f.notas.trim().length > LIMITES_REQUISICAO.notas) erros.notas = "ativos.requisicao.val.notas";
  return erros;
}

/** O horímetro escrito como número para a RPC (uma casa decimal); `null` se vazio ou ilegível (a validação já o recusou). */
export const horimetroParaBase = (t: string): number | null => lerHorimetro(t).valor;

/** Um texto livre opcional para a RPC: aparado, e `null` se vazio. */
export const textoOuNull = (t: string): string | null => (t.trim() === "" ? null : t.trim());

/** As respostas completas como `Checklist`; só se chama depois de a validação garantir que está completa. */
export const checklistCompletaDe = (c: RespostasChecklist): Checklist => {
  const saida = {} as Checklist;
  for (const item of ITENS_CHECKLIST) saida[item] = c[item] ?? "ok";
  return saida;
};

/** Formata «dd/MM HH:mm» na hora de Lisboa (a lista e o detalhe); «—» se a data não é legível. */
export function dataHoraCurta(iso: string): string {
  const dia = diaLisboa(iso);
  const hora = horaLisboa(iso);
  return dia && hora ? `${dia.slice(8, 10)}/${dia.slice(5, 7)} ${hora}` : "—";
}

// ---------------------------------------------------------------------------------------------------------------- opções dos diálogos

/** O que `rpc_maquinas_opcoes` devolve para os diálogos: armazéns utilizáveis, pessoas que podem levantar, obras por fazer. */
export interface OpcoesMaquina {
  armazens: { id: string; codigo: string | null; nome: string }[];
  pessoas: { id: string; nome: string }[];
  obras: { id: string; codigo: string | null; titulo: string; estado: string }[];
  checklistItens: string[];
}

const listaDe = (v: unknown): Linha[] => (Array.isArray(v) ? v.filter((x): x is Linha => objeto(x) !== null) : []);

/** A resposta de `rpc_maquinas_opcoes`. Tolerante: uma chave em falta é uma lista vazia, e uma linha sem id fica de fora. */
export function opcoesMaquinaDaResposta(dados: unknown): OpcoesMaquina {
  const raiz = objeto(dados) ?? {};
  return {
    armazens: listaDe(raiz.armazens).flatMap((w) => {
      const id = texto(w.id);
      return id ? [{ id, codigo: texto(w.codigo), nome: texto(w.nome) ?? id }] : [];
    }),
    pessoas: listaDe(raiz.pessoas).flatMap((p) => {
      const id = texto(p.id);
      return id ? [{ id, nome: texto(p.nome) ?? id }] : [];
    }),
    obras: listaDe(raiz.obras).flatMap((o) => {
      const id = texto(o.id);
      return id ? [{ id, codigo: texto(o.codigo), titulo: texto(o.titulo) ?? id, estado: texto(o.estado) ?? "" }] : [];
    }),
    checklistItens: Array.isArray(raiz.checklist_itens) ? raiz.checklist_itens.filter((i): i is string => typeof i === "string") : [],
  };
}

/**
 * A requisição aberta de uma máquina como `Requisicao`, a partir do que a lista traz (para registar o regresso quando o histórico ainda não
 * chegou ou não se leu). Sem o horímetro à saída (não vem na lista): a base exige-o na mesma e recusa com ATV47 se faltar.
 */
export function requisicaoDaAberta(ativo: { id: string; nome: string; codigo: string | null }, a: RequisicaoAberta): Requisicao {
  return {
    id: a.id, ativoId: ativo.id, ativoNome: ativo.nome, ativoCodigo: ativo.codigo, armazemId: null, armazemNome: null, pessoaId: a.pessoaId, pessoaNome: a.pessoaNome,
    opsObraId: a.opsObraId, destino: a.destino, saidaEm: a.saidaEm, regressoPrevistoEm: a.regressoPrevistoEm, atrasada: a.atrasada, horimetroSaida: null,
    checklistSaida: null, acessoriosSaida: null, notasSaida: null, estado: "aberta", regressoEm: null, devolvidaPorPessoaId: null, devolvidaPorNome: null,
    horimetroRegresso: null, checklistRegresso: null, acessoriosRegresso: null, estadoRegresso: null, danosDescricao: null, notasRegresso: null,
    autorizadaPorNome: null, registadoPorNome: null,
  };
}

/** O maior horímetro registado nas requisições de uma máquina (saída ou regresso), ou `null` se nunca houve. */
export function ultimoHorimetroDe(requisicoes: readonly Requisicao[]): number | null {
  let maior: number | null = null;
  for (const r of requisicoes) {
    for (const h of [r.horimetroSaida, r.horimetroRegresso]) if (h !== null && (maior === null || h > maior)) maior = h;
  }
  return maior;
}

/** Um horímetro como se lê no ecrã: vírgula decimal, sem zeros a mais («10,5», «50»). */
export const horimetroTexto = (n: number): string => String(n).replace(".", ",");
