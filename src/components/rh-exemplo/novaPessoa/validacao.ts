// A validação do painel "Nova pessoa": o que o assistente real já valida (nomes, NIF e NISS com dígito de controlo e basta um
// dos dois, IBAN, BIC, números do contrato, obrigatórios pela configuração da admissão) mais as regras de interface que o
// painel acrescenta (datas coerentes, telefones, código postal, campos só do RH). Vazio nunca é erro, salvo nos campos
// obrigatórios; malformado é sempre erro. O cargo e o contrato são opcionais na admissão (a pessoa pode não passar): só se
// exigem o tipo de contrato e a data de início, juntos, se algum campo do contrato for escrito. Funções puras.
import type { ConfiguracaoCampo } from "@/components/rh-exemplo/lib/admissaoObrigatorios";
import { problemasDoRascunho } from "@/components/rh-exemplo/lib/novaPessoa";
import { codigosObrigatoriosDoFormulario, type CodigosIndisponiveis } from "@/components/rh-exemplo/lib/novaPessoaAdmissao";
import { contratoPreenchido, retribuicaoADefinir } from "@/components/rh-exemplo/lib/novaPessoaContrato";
import { numeroDe } from "@/components/rh-exemplo/lib/numeros";
import { ABAS_NOVA, abaDoCampo, CAMPO_DO_CODIGO, ordemDoCampo, seccaoDoCampo, type AbaNova } from "./ids";
import { textoOuNull, type ValoresNovaPessoa } from "./tiposNova";

export interface ProblemaNova {
  campoId: string;
  mensagemKey: string;
}

export interface OpcoesValidacao {
  /** A criação leva o envio do convite: a pessoa preenche o resto. */
  comConvite: boolean;
  config?: readonly ConfiguracaoCampo[] | null;
  /** AAAA-MM-DD, para decidir o que é "no futuro". */
  hoje: string;
  /** Os códigos que quem cria não pode escrever (banco e fardamento sem a permissão): não se exigem. */
  indisponiveis?: CodigosIndisponiveis;
  /**
   * Quem cria pode ver os grupos de permissões (`roles.view`) e por isso escolher um. `false` não exige o grupo: o campo
   * nem está no ecrã, e um erro num campo que não se vê não se corrige. O acesso fica como pendência, a concluir na ficha.
   * Por omissão (`undefined`) o grupo exige-se.
   */
  papelDisponivel?: boolean;
}

const OBRIGATORIO = "hr.form.erroObrigatorio";
const DATA_INVALIDA = "rhNova.erro.dataInvalida";
const DATA_FUTURA = "rhNova.erro.dataFutura";
const TELEFONE = /^\+?\d{9,15}$/;
const CODIGO_POSTAL = /^\d{4}-\d{3}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Os campos que são sempre obrigatórios: só o nome. Cargo, tipo de contrato, data de início e duodécimos NÃO: a admissão não
 * obriga a cargo nem a contrato (ver `idsObrigatorios` para o que se exige quando o contrato é preenchido).
 */
export const OBRIGATORIOS_FIXOS: ReadonlySet<string> = new Set(["hr-novo-primeiro-nome", "hr-novo-apelido"]);

/** Uma data ISO que existe de verdade (31 de fevereiro não passa). */
export function dataIsoValida(valor: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const d = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === valor;
}

const semSeparadores = (v: string): string => v.replace(/[\s.-]/g, "");

function acrescentar(lista: ProblemaNova[], campoId: string, mensagemKey: string): void {
  lista.push({ campoId, mensagemKey });
}

/** Uma data opcional: se escrita tem de existir e, se `semFuturo`, não pode ser depois de hoje. */
function problemaDeData(campoId: string, valor: string, hoje: string, semFuturo: boolean): ProblemaNova[] {
  if (textoOuNull(valor) === null) return [];
  if (!dataIsoValida(valor)) return [{ campoId, mensagemKey: DATA_INVALIDA }];
  return semFuturo && valor > hoje ? [{ campoId, mensagemKey: DATA_FUTURA }] : [];
}

function problemasDeTelefone(campoId: string, valor: string): ProblemaNova[] {
  if (textoOuNull(valor) === null || TELEFONE.test(semSeparadores(valor))) return [];
  return [{ campoId, mensagemKey: "rhNova.erro.telefone" }];
}

function problemasDeDatasPessoais(v: ValoresNovaPessoa, hoje: string): ProblemaNova[] {
  const p = v.pessoais;
  return [
    ...problemaDeData("hr-novo-data-nascimento", p.data_nascimento, hoje, true),
    ...problemaDeData("hr-novo-habilitacao-data", p.habilitacao_data_conclusao, hoje, true),
    ...problemaDeData("hr-novo-validade-documento", p.validade_documento, hoje, false),
    ...problemaDeData("hr-novo-carta-validade", p.carta_conducao_validade, hoje, false),
    ...problemaDeData("hr-novo-saude-validade", v.extra.saude_validade, hoje, false),
  ];
}

function problemasDeContactos(v: ValoresNovaPessoa): ProblemaNova[] {
  const e = v.extra;
  // O telefone pessoal já não é obrigatório ao criar: a pessoa indica-o na admissão (convite) e a seguir assina o contrato por
  // SMS. Quando está escrito, valida-se só o formato. O telefone de trabalho já não se pede aqui, por isso não se valida.
  const lista = [
    ...problemasDeTelefone("hr-novo-telefone-pessoal", v.pessoais.telefone_pessoal),
    ...problemasDeTelefone("hr-novo-emergencia-telefone", v.pessoais.emergencia_telefone),
    ...problemasDeTelefone("hr-novo-emergencia-telefone-alt", e.emergencia_telefone_alt),
  ];
  const cp = v.pessoais.morada_codigo_postal.trim();
  const portugal = v.pessoais.morada_pais.trim().toUpperCase() === "PT";
  if (cp !== "" && portugal && !CODIGO_POSTAL.test(cp)) acrescentar(lista, "hr-novo-morada-codigo-postal", "rhNova.erro.codigoPostal");
  if (e.emergencia_email.trim() !== "" && !EMAIL.test(e.emergencia_email.trim())) {
    acrescentar(lista, "hr-novo-emergencia-email", "hr.form.erroEmail");
  }
  return lista;
}

/** Percentagem 0 a 100 escrita à mão; vazio é válido. */
function problemaDePercentagem(campoId: string, valor: string): ProblemaNova[] {
  if (textoOuNull(valor) === null) return [];
  const n = numeroDe(valor);
  return n === null || n < 0 || n > 100 ? [{ campoId, mensagemKey: "hr.form.erroPercentagem" }] : [];
}

function problemasDeSaudeESindicato(v: ValoresNovaPessoa): ProblemaNova[] {
  return [
    ...problemaDePercentagem("hr-novo-saude-incapacidade", v.extra.saude_incapacidade),
    ...problemaDePercentagem("hr-novo-sindicato-quota", v.extra.sindicato_quota),
  ];
}

/**
 * As datas do contrato que dão as da pessoa: a de contratação (o início, obrigatória só se o contrato for preenchido: o contrato
 * é opcional na admissão) e a antiguidade (opcional, nunca depois do início). A contratação, a antiguidade e a saída da pessoa
 * derivam dos contratos.
 */
function problemasDasDatasDoContrato(v: ValoresNovaPessoa, hoje: string): ProblemaNova[] {
  const lista: ProblemaNova[] = [];
  const inicio = v.contrato.data_inicio.trim();
  if (inicio === "" && contratoPreenchido(v)) acrescentar(lista, "hr-novo-data-inicio", OBRIGATORIO);
  else lista.push(...problemaDeData("hr-novo-data-inicio", inicio, hoje, false));
  const nasc = v.pessoais.data_nascimento.trim();
  if (inicio !== "" && dataIsoValida(inicio) && dataIsoValida(nasc) && inicio < nasc) {
    acrescentar(lista, "hr-novo-data-inicio", "rhNova.erro.contratacaoAntesDoNascimento");
  }
  const antiguidade = v.contrato.data_antiguidade.trim();
  const invalida = problemaDeData("hr-novo-data-antiguidade", antiguidade, hoje, false);
  lista.push(...invalida);
  if (invalida.length === 0 && antiguidade !== "" && dataIsoValida(inicio) && antiguidade > inicio) {
    acrescentar(lista, "hr-novo-data-antiguidade", "rhNova.erro.antiguidadeDepoisContratacao");
  }
  return lista;
}

/** Um contrato a termo (certo ou incerto) sem o motivo escrito vale como contrato sem termo. */
const aTermo = (v: ValoresNovaPessoa): boolean => v.contrato.tipo_contrato.startsWith("termo_");

/**
 * Os campos só do RH: data de contratação, tipo de contrato e duodécimos. Nunca vão para o convite. Todos opcionais: o tipo e a
 * data de início exigem-se juntos se algum campo do contrato for escrito; os duodécimos só se houver cargo E contrato (só então
 * há retribuição a definir).
 */
function problemasDoRh(v: ValoresNovaPessoa, hoje: string): ProblemaNova[] {
  const lista: ProblemaNova[] = [...problemasDasDatasDoContrato(v, hoje)];
  if (v.contrato.tipo_contrato === "" && contratoPreenchido(v)) acrescentar(lista, "hr-novo-tipo-contrato", OBRIGATORIO);
  if (v.contrato.duodecimos_pct === "" && retribuicaoADefinir(v)) acrescentar(lista, "hr-novo-duodecimos", OBRIGATORIO);
  if (v.contrato.tipo_contrato === "termo_certo" && v.contrato.data_fim.trim() === "") {
    acrescentar(lista, "hr-novo-data-fim", OBRIGATORIO);
  }
  if (aTermo(v) && v.extra.motivo_termo.trim() === "") acrescentar(lista, "hr-novo-motivo-termo", OBRIGATORIO);
  return lista;
}

function problemasDoAcesso(v: ValoresNovaPessoa, papelDisponivel: boolean): ProblemaNova[] {
  if (!v.extra.criar_acesso) return [];
  const lista: ProblemaNova[] = [];
  if (papelDisponivel && v.acesso.role_id === "") acrescentar(lista, "hr-novo-papel", "hr.acesso.erroPapelObrigatorio");
  const email = v.extra.email_acesso.trim();
  if (email === "") acrescentar(lista, "hr-novo-email-acesso", OBRIGATORIO);
  else if (!EMAIL.test(email)) acrescentar(lista, "hr-novo-email-acesso", "hr.form.erroEmail");
  return lista;
}

const algum = (...valores: string[]): boolean => valores.some((valor) => valor.trim() !== "");

/**
 * Grupos que só se gravam inteiros: o que a base não grava não se perde em silêncio.
 *  - contacto de emergência: sem nome e telefone não há linha (o telefone alternativo, o e-mail e a relação iam fora);
 *  - titular, banco e agência da conta: só se gravam com o número (a RPC exige-o).
 */
function problemasDeGruposIncompletos(v: ValoresNovaPessoa): ProblemaNova[] {
  const p = v.pessoais;
  const e = v.extra;
  const lista: ProblemaNova[] = [];
  if (algum(p.emergencia_nome, p.emergencia_relacao, p.emergencia_telefone, e.emergencia_telefone_alt, e.emergencia_email)) {
    if (p.emergencia_nome.trim() === "") acrescentar(lista, "hr-novo-emergencia-nome", OBRIGATORIO);
    if (p.emergencia_telefone.trim() === "") acrescentar(lista, "hr-novo-emergencia-telefone", OBRIGATORIO);
  }
  if (algum(p.conta_titular, p.conta_banco, e.conta_agencia) && p.conta_numero.trim() === "") {
    acrescentar(lista, "hr-novo-conta-numero", OBRIGATORIO);
  }
  return lista;
}

/** Os problemas do assistente real, sem os "obrigatório" das secções que se pedem à pessoa no convite. */
function problemasDoAssistente(v: ValoresNovaPessoa, o: OpcoesValidacao): ProblemaNova[] {
  return problemasDoRascunho(v, { comConvite: o.comConvite, config: o.config ?? undefined, indisponiveis: o.indisponiveis })
    .map((p): ProblemaNova => ({ campoId: p.campoId, mensagemKey: p.mensagemKey }))
    .filter((p) => {
      const seccao = seccaoDoCampo(p.campoId);
      const adiado = !o.comConvite && seccao !== undefined && v.extra.noConvite[seccao] === true;
      return !(adiado && p.mensagemKey === OBRIGATORIO);
    });
}

/** Todos os problemas, sem repetir campo (fica o primeiro) e pela ordem do ecrã. */
export function problemasDaNova(v: ValoresNovaPessoa, o: OpcoesValidacao): ProblemaNova[] {
  const todos = [
    ...problemasDoAssistente(v, o),
    ...problemasDoRh(v, o.hoje),
    ...problemasDeDatasPessoais(v, o.hoje),
    ...problemasDeContactos(v),
    ...problemasDeSaudeESindicato(v),
    ...problemasDeGruposIncompletos(v),
    ...problemasDoAcesso(v, o.papelDisponivel !== false),
  ];
  const vistos = new Set<string>();
  return todos
    .filter((p) => (vistos.has(p.campoId) ? false : (vistos.add(p.campoId), true)))
    .sort((a, b) => ordemDoCampo(a.campoId) - ordemDoCampo(b.campoId));
}

export interface ResumoNova {
  total: number;
  porAba: Record<AbaNova, number>;
}

/** Quantos campos têm erro, no total e por aba (o contador e o aviso de cada aba). */
export function resumoDeProblemas(problemas: readonly ProblemaNova[]): ResumoNova {
  const porAba = Object.fromEntries(ABAS_NOVA.map((a) => [a, 0])) as Record<AbaNova, number>;
  for (const p of problemas) porAba[abaDoCampo(p.campoId)] += 1;
  return { total: problemas.length, porAba };
}

/** O primeiro campo com erro pela ordem do ecrã, ou `null`. */
export function primeiroProblema(problemas: readonly ProblemaNova[]): ProblemaNova | null {
  return problemas[0] ?? null;
}

/**
 * Os ids dos campos que se exigem agora para a pessoa: os nomes, os que a configuração da admissão põe na posição "no convite"
 * (só quando o RH preenche; a enviar convite, a pessoa é que os preenche), menos as secções adiadas; e, se algum campo do
 * contrato foi escrito, o tipo de contrato e a data de início (os duodécimos só com cargo e contrato).
 */
export function idsObrigatorios(v: ValoresNovaPessoa, o: OpcoesValidacao): ReadonlySet<string> {
  const ids = new Set<string>(OBRIGATORIOS_FIXOS);
  for (const codigo of codigosObrigatoriosDoFormulario(o.comConvite, o.config, o.indisponiveis)) {
    const campo = CAMPO_DO_CODIGO[codigo];
    if (campo && v.extra.noConvite[campo.seccao] !== true) ids.add(campo.id);
  }
  if (o.comConvite) ids.add("hr-novo-email-pessoal");
  if (v.extra.criar_acesso) {
    if (o.papelDisponivel !== false) ids.add("hr-novo-papel");
    ids.add("hr-novo-email-acesso");
  }
  if (contratoPreenchido(v)) {
    ids.add("hr-novo-tipo-contrato");
    ids.add("hr-novo-data-inicio");
  }
  if (retribuicaoADefinir(v)) ids.add("hr-novo-duodecimos");
  if (v.contrato.tipo_contrato === "termo_certo") ids.add("hr-novo-data-fim");
  if (aTermo(v)) ids.add("hr-novo-motivo-termo");
  return ids;
}
