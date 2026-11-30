/**
 * As viaturas nos Ativos (P7). Lógica pura, sem React: a leitura tolerante do que `rpc_viaturas_patrimonio_listar` e `rpc_patrimonio_cedidos_listar` respondem, os km contratados
 * contra os atuais, os meses que faltam ao contrato, os prazos do seguro e da inspeção, e o formulário do contrato (validação, os argumentos de `p_dados` só com o que mudou e o
 * campo a que cada erro ATV82 se refere). A viatura continua a viver na Frota; aqui só se apresenta o que ela não guarda (o código, o contrato, o cartão, a Via Verde, o GPS) e a
 * empresa utilizadora. Quem decide o que cada utilizador vê é a base: sem `fleet.costs` não vêm a renda nem o valor do seguro, sem `fleet.manage` não vêm o cartão (só os 4 últimos
 * dígitos), a Via Verde nem o GPS. O número completo do cartão nunca existe neste ficheiro: o formulário recusa-o antes de o enviar.
 */
import { codigoAtv } from "./errosAtivo";
import { dataReal, numeroDoCampo } from "./numeroCampo";

export const ESTADOS_VIATURA = ["active", "workshop", "stopped", "inactive", "sold"] as const;
export type EstadoViatura = (typeof ESTADOS_VIATURA)[number];

/** A cedência em vigor de uma viatura (a empresa a quem a proprietária a cedeu). */
export interface CedenciaAtual {
  id: string;
  orgUtilizadoraId: string;
  empresa: string;
  desde: string;
  ate: string | null;
  nota: string | null;
}

export interface ViaturaLista {
  id: string;
  matricula: string;
  marca: string;
  modelo: string;
  tipo: string | null;
  estado: EstadoViatura;
  combustivel: string;
  propriedade: string;
  kmAtuais: number;
  kmLidoEm: string | null;
  /** Nulo: a viatura ainda não tem registo de património (o código dá-se na primeira gravação). */
  codigo: string | null;
  codigoAntigo: string | null;
  contratoInicio: string | null;
  contratoFim: string | null;
  contratoMeses: number | null;
  kmContratados: number | null;
  manutencaoIncluida: boolean;
  seguroIncluido: boolean;
  seguroAte: string | null;
  seguroIsento: boolean;
  inspecaoAte: string | null;
  inspecaoIsenta: boolean;
  /** Só com `fleet.manage` (a base não os manda a quem só vê). */
  cartaoUltimos4: string | null;
  viaVerdeId: string | null;
  gpsImei: string | null;
  /** Só com `fleet.costs`. */
  rendaMensal: number | null;
  seguroValor: number | null;
  cedencia: CedenciaAtual | null;
  temRegisto: boolean;
}

/** Uma viatura que outra empresa do grupo cedeu a esta: só a matrícula, o modelo, o código, a empresa proprietária e as datas (nunca custos). */
export interface ViaturaCedida {
  cedenciaId: string;
  vehicleId: string;
  matricula: string;
  marca: string;
  modelo: string;
  codigo: string | null;
  empresaProprietaria: string;
  desde: string;
  ate: string | null;
}

/** Um ativo cedido a esta empresa: só o código, o nome, o tipo, o grupo, a empresa proprietária e as datas. */
export interface AtivoCedido {
  cedenciaId: string;
  ativoId: string;
  codigo: string | null;
  nome: string;
  tipo: string | null;
  grupo: string | null;
  empresaProprietaria: string;
  desde: string;
  ate: string | null;
}

export interface EmpresaDoGrupo {
  id: string;
  nome: string;
}

export interface ViaturasLidas {
  viaturas: ViaturaLista[];
  cedidas: ViaturaCedida[];
  total: number;
  truncado: boolean;
  podeGerir: boolean;
  podeVerCustos: boolean;
  /** As outras empresas do mesmo grupo (a quem se pode ceder); só vêm a quem gere. */
  empresasGrupo: EmpresaDoGrupo[];
}

export interface CedidosLidos {
  viaturas: ViaturaCedida[];
  ativos: AtivoCedido[];
}

// --------------------------------------------------------------------------------------------------------------- leitura tolerante
const registo = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const texto = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const numeroOuNull = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};
const estadoDe = (v: unknown): EstadoViatura => ((ESTADOS_VIATURA as readonly unknown[]).includes(v) ? (v as EstadoViatura) : "active");

function cedenciaDaResposta(bruto: unknown): CedenciaAtual | null {
  const r = registo(bruto);
  const id = texto(r?.id);
  const orgUtilizadoraId = texto(r?.org_utilizadora_id);
  const desde = texto(r?.desde);
  if (!r || !id || !orgUtilizadoraId || !desde) return null;
  return { id, orgUtilizadoraId, empresa: texto(r.empresa) ?? "", desde, ate: texto(r.ate), nota: texto(r.nota) };
}

function viaturaDaResposta(bruto: unknown): ViaturaLista | null {
  const r = registo(bruto);
  const id = texto(r?.id);
  const matricula = texto(r?.matricula);
  if (!r || !id || !matricula) return null;
  const codigo = texto(r.codigo);
  return {
    id,
    matricula,
    marca: texto(r.marca) ?? "",
    modelo: texto(r.modelo) ?? "",
    tipo: texto(r.tipo),
    estado: estadoDe(r.estado),
    combustivel: texto(r.combustivel) ?? "",
    propriedade: texto(r.propriedade) ?? "",
    kmAtuais: numeroOuNull(r.km_atuais) ?? 0,
    kmLidoEm: texto(r.km_lido_em),
    codigo,
    codigoAntigo: texto(r.codigo_antigo),
    contratoInicio: texto(r.contrato_inicio),
    contratoFim: texto(r.contrato_fim),
    contratoMeses: numeroOuNull(r.contrato_meses),
    kmContratados: numeroOuNull(r.km_contratados),
    manutencaoIncluida: r.manutencao_incluida === true,
    seguroIncluido: r.seguro_incluido === true,
    seguroAte: texto(r.seguro_ate),
    seguroIsento: r.seguro_isento === true,
    inspecaoAte: texto(r.inspecao_ate),
    inspecaoIsenta: r.inspecao_isenta === true,
    cartaoUltimos4: texto(r.cartao_combustivel_ultimos4),
    viaVerdeId: texto(r.via_verde_id),
    gpsImei: texto(r.gps_imei),
    rendaMensal: numeroOuNull(r.renda_mensal),
    seguroValor: numeroOuNull(r.seguro_valor),
    cedencia: cedenciaDaResposta(r.cedencia),
    temRegisto: codigo !== null,
  };
}

function viaturaCedidaDaResposta(bruto: unknown): ViaturaCedida | null {
  const r = registo(bruto);
  const cedenciaId = texto(r?.cedencia_id);
  const vehicleId = texto(r?.vehicle_id);
  const matricula = texto(r?.matricula);
  const desde = texto(r?.desde);
  if (!r || !cedenciaId || !vehicleId || !matricula || !desde) return null;
  return {
    cedenciaId, vehicleId, matricula, marca: texto(r.marca) ?? "", modelo: texto(r.modelo) ?? "", codigo: texto(r.codigo), empresaProprietaria: texto(r.empresa_proprietaria) ?? "", desde, ate: texto(r.ate),
  };
}

function ativoCedidoDaResposta(bruto: unknown): AtivoCedido | null {
  const r = registo(bruto);
  const cedenciaId = texto(r?.cedencia_id);
  const ativoId = texto(r?.ativo_id);
  const nome = texto(r?.nome);
  const desde = texto(r?.desde);
  if (!r || !cedenciaId || !ativoId || !nome || !desde) return null;
  return { cedenciaId, ativoId, codigo: texto(r.codigo), nome, tipo: texto(r.tipo), grupo: texto(r.grupo), empresaProprietaria: texto(r.empresa_proprietaria) ?? "", desde, ate: texto(r.ate) };
}

function empresaDaResposta(bruto: unknown): EmpresaDoGrupo | null {
  const r = registo(bruto);
  const id = texto(r?.id);
  const nome = texto(r?.nome);
  return id && nome ? { id, nome } : null;
}

/** O jsonb de `rpc_viaturas_patrimonio_listar` num formato seguro. Uma resposta vazia ou estranha dá zero viaturas; as permissões ausentes lêem-se como falsas. */
export function viaturasDaResposta(bruto: unknown): ViaturasLidas {
  const r = registo(bruto);
  const viaturas = lista(r?.viaturas).map(viaturaDaResposta).filter((v): v is ViaturaLista => v !== null);
  const total = numeroOuNull(r?.total);
  return {
    viaturas,
    cedidas: lista(r?.cedidas).map(viaturaCedidaDaResposta).filter((v): v is ViaturaCedida => v !== null),
    total: total !== null && total >= viaturas.length ? total : viaturas.length,
    truncado: r?.truncado === true,
    podeGerir: r?.pode_gerir === true,
    podeVerCustos: r?.pode_ver_custos === true,
    empresasGrupo: lista(r?.empresas_grupo).map(empresaDaResposta).filter((e): e is EmpresaDoGrupo => e !== null),
  };
}

/** O jsonb de `rpc_patrimonio_cedidos_listar`: as viaturas e os ativos cedidos a esta empresa. Uma resposta estranha dá listas vazias. */
export function cedidosDaResposta(bruto: unknown): CedidosLidos {
  const r = registo(bruto);
  return {
    viaturas: lista(r?.viaturas).map(viaturaCedidaDaResposta).filter((v): v is ViaturaCedida => v !== null),
    ativos: lista(r?.ativos).map(ativoCedidoDaResposta).filter((a): a is AtivoCedido => a !== null),
  };
}

// --------------------------------------------------------------------------------------------------------------- km, contrato e prazos
/** Um número de km com o espaço (inseparável) a separar os milhares, também abaixo de 10 000 («5 000», que o `Intl` de pt-PT escreveria «5000»). */
export const formatarKm = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

export interface KmDoContrato {
  contratados: number;
  atuais: number;
  /** Negativo quando já passou do contratado. */
  restantes: number;
  excedido: boolean;
  percentagem: number;
}

/** Os km atuais contra os contratados; `null` sem km contratados (não há com que comparar). */
export function kmDoContrato(v: Pick<ViaturaLista, "kmAtuais" | "kmContratados">): KmDoContrato | null {
  if (v.kmContratados === null || v.kmContratados <= 0) return null;
  return {
    contratados: v.kmContratados,
    atuais: v.kmAtuais,
    restantes: v.kmContratados - v.kmAtuais,
    excedido: v.kmAtuais > v.kmContratados,
    percentagem: Math.round((v.kmAtuais / v.kmContratados) * 100),
  };
}

const partesDaData = (d: string): [number, number, number] => {
  const [a, m, dia] = d.split("-").map(Number);
  return [a, m, dia];
};

/** Os meses INTEIROS de hoje ao fim do contrato (o dia do mês conta); `null` sem fim; nunca negativo. */
export function mesesEmFalta(fim: string | null, hoje: string): number | null {
  if (fim === null) return null;
  const [fa, fm, fd] = partesDaData(fim);
  const [ha, hm, hd] = partesDaData(hoje);
  const meses = (fa - ha) * 12 + (fm - hm) - (fd < hd ? 1 : 0);
  return Math.max(meses, 0);
}

export type EstadoDoContrato = "semContrato" | "vigor" | "terminaEmBreve" | "terminado";

/** Os meses a partir dos quais o contrato «termina em breve». */
export const MESES_DE_AVISO_DO_CONTRATO = 3;

export function estadoDoContrato(c: Pick<ViaturaLista, "contratoInicio" | "contratoFim">, hoje: string): EstadoDoContrato {
  if (c.contratoInicio === null && c.contratoFim === null) return "semContrato";
  if (c.contratoFim === null) return "vigor";
  if (c.contratoFim < hoje) return "terminado";
  return (mesesEmFalta(c.contratoFim, hoje) ?? 0) <= MESES_DE_AVISO_DO_CONTRATO ? "terminaEmBreve" : "vigor";
}

/** Dias de hoje até à data (negativo se já passou); `null` sem data. */
export function diasAte(data: string | null, hoje: string): number | null {
  if (data === null) return null;
  const [da, dm, dd] = partesDaData(data);
  const [ha, hm, hd] = partesDaData(hoje);
  return Math.round((Date.UTC(da, dm - 1, dd) - Date.UTC(ha, hm - 1, hd)) / 86_400_000);
}

export type PrazoDeViatura = "isento" | "semData" | "vencido" | "breve" | "ok";

/** Os dias a partir dos quais o seguro ou a inspeção «vencem em breve». */
export const DIAS_DE_AVISO_DO_PRAZO = 30;

export function prazoDe(data: string | null, isento: boolean, hoje: string): PrazoDeViatura {
  if (isento) return "isento";
  const dias = diasAte(data, hoje);
  if (dias === null) return "semData";
  if (dias < 0) return "vencido";
  return dias <= DIAS_DE_AVISO_DO_PRAZO ? "breve" : "ok";
}

// --------------------------------------------------------------------------------------------------------------- o formulário do contrato
const TEM_CONTROLO = /\p{Cc}/u;
const DATA_MINIMA = "2000-01-01";
const DATA_MAXIMA = "2100-01-01";
export const LIMITES_VIATURA = { codigoAntigo: 40, meses: 120, km: 5_000_000 } as const;

export interface CamposContrato {
  contratoInicio: string;
  contratoFim: string;
  contratoMeses: string;
  kmContratados: string;
  manutencaoIncluida: boolean;
  seguroIncluido: boolean;
  cartaoUltimos4: string;
  viaVerdeId: string;
  gpsImei: string;
  codigoAntigo: string;
}
export type CampoContrato = keyof CamposContrato;
/** Os erros por campo: cada valor é a CHAVE do texto (traduz-se no ecrã). */
export type ErrosContrato = Partial<Record<CampoContrato, string>>;

export const CONTRATO_VAZIO: CamposContrato = {
  contratoInicio: "", contratoFim: "", contratoMeses: "", kmContratados: "", manutencaoIncluida: false, seguroIncluido: false, cartaoUltimos4: "", viaVerdeId: "", gpsImei: "", codigoAntigo: "",
};

/** Os campos do formulário a partir de uma viatura da base (os números em texto, vazio onde é nulo). */
export function camposDoContrato(v: ViaturaLista): CamposContrato {
  return {
    contratoInicio: v.contratoInicio ?? "",
    contratoFim: v.contratoFim ?? "",
    contratoMeses: v.contratoMeses === null ? "" : String(v.contratoMeses),
    kmContratados: v.kmContratados === null ? "" : String(v.kmContratados),
    manutencaoIncluida: v.manutencaoIncluida,
    seguroIncluido: v.seguroIncluido,
    cartaoUltimos4: v.cartaoUltimos4 ?? "",
    viaVerdeId: v.viaVerdeId ?? "",
    gpsImei: v.gpsImei ?? "",
    codigoAntigo: v.codigoAntigo ?? "",
  };
}

const dataValida = (d: string): boolean => dataReal(d) && d >= DATA_MINIMA && d <= DATA_MAXIMA;
const inteiroEntre = (t: string, minimo: number, maximo: number): boolean => {
  const n = numeroDoCampo(t);
  return n !== null && Number.isInteger(n) && n >= minimo && n <= maximo;
};

/** Valida o formulário como a base: devolve a chave do texto do erro de cada campo (nada se está tudo certo). Tudo é opcional. */
export function validarContrato(c: CamposContrato): ErrosContrato {
  const e: ErrosContrato = {};
  const inicio = c.contratoInicio.trim();
  const fim = c.contratoFim.trim();
  if (inicio !== "" && !dataValida(inicio)) e.contratoInicio = "ativos.via.val.data";
  if (fim !== "") {
    if (!dataValida(fim)) e.contratoFim = "ativos.via.val.data";
    else if (inicio !== "" && dataValida(inicio) && fim <= inicio) e.contratoFim = "ativos.via.val.fim";
  }
  if (c.contratoMeses.trim() !== "" && !inteiroEntre(c.contratoMeses, 1, LIMITES_VIATURA.meses)) e.contratoMeses = "ativos.via.val.meses";
  if (c.kmContratados.trim() !== "" && !inteiroEntre(c.kmContratados, 1, LIMITES_VIATURA.km)) e.kmContratados = "ativos.via.val.km";
  // O cartão: só os 4 últimos dígitos. O número completo recusa-se aqui e nunca chega à base.
  const cartao = c.cartaoUltimos4.trim();
  if (cartao !== "" && !/^[0-9]{4}$/.test(cartao)) e.cartaoUltimos4 = "ativos.via.val.cartao";
  const viaVerde = c.viaVerdeId.trim();
  if (viaVerde !== "" && !/^[A-Za-z0-9]{4,40}$/.test(viaVerde)) e.viaVerdeId = "ativos.via.val.viaVerde";
  const imei = c.gpsImei.trim();
  if (imei !== "" && !/^[0-9]{15}$/.test(imei)) e.gpsImei = "ativos.via.val.imei";
  const antigo = c.codigoAntigo.trim();
  if (antigo.length > LIMITES_VIATURA.codigoAntigo || TEM_CONTROLO.test(antigo)) e.codigoAntigo = "ativos.via.val.codigoAntigo";
  return e;
}

export interface PermissoesDoContrato {
  /** Sem `fleet.manage` o cartão, a Via Verde e o GPS nunca se enviam (a base também recusa). */
  podeGerir: boolean;
}

interface ChaveDeDados {
  chave: string;
  /** Os dados que só quem gere pode escrever. */
  soGestor: boolean;
  /** O valor normalizado, comparável entre o formulário e o inicial. */
  valor: (c: CamposContrato) => string | number | boolean | null;
}

const textoOuNull = (t: string): string | null => (t.trim() === "" ? null : t.trim());
const inteiroOuNull = (t: string): number | null => {
  const n = numeroDoCampo(t);
  return n === null || Number.isNaN(n) ? null : n;
};

const CHAVES_DE_DADOS: readonly ChaveDeDados[] = [
  { chave: "contrato_inicio", soGestor: false, valor: (c) => textoOuNull(c.contratoInicio) },
  { chave: "contrato_fim", soGestor: false, valor: (c) => textoOuNull(c.contratoFim) },
  { chave: "contrato_meses", soGestor: false, valor: (c) => inteiroOuNull(c.contratoMeses) },
  { chave: "km_contratados", soGestor: false, valor: (c) => inteiroOuNull(c.kmContratados) },
  { chave: "manutencao_incluida", soGestor: false, valor: (c) => c.manutencaoIncluida },
  { chave: "seguro_incluido", soGestor: false, valor: (c) => c.seguroIncluido },
  { chave: "cartao_combustivel_ultimos4", soGestor: true, valor: (c) => textoOuNull(c.cartaoUltimos4) },
  { chave: "via_verde_id", soGestor: true, valor: (c) => textoOuNull(c.viaVerdeId) },
  { chave: "gps_imei", soGestor: true, valor: (c) => textoOuNull(c.gpsImei) },
  { chave: "codigo_antigo", soGestor: false, valor: (c) => textoOuNull(c.codigoAntigo) },
];

/**
 * O `p_dados` de `rpc_viatura_patrimonio_gravar`. Ao registar (`inicial` nulo) leva o que está preenchido (os sim e não só quando são «sim»: a base põe «não» por omissão); ao editar só
 * o que mudou (o que se apaga vai a `null`). O cartão, a Via Verde e o GPS só seguem a quem gere.
 */
export function argumentosDoContrato(c: CamposContrato, inicial: CamposContrato | null, permissoes: PermissoesDoContrato = { podeGerir: true }): Record<string, unknown> {
  const dados: Record<string, unknown> = {};
  for (const k of CHAVES_DE_DADOS) {
    if (k.soGestor && !permissoes.podeGerir) continue;
    const valor = k.valor(c);
    if (inicial === null) {
      if (valor === null || valor === false) continue;
      dados[k.chave] = valor;
    } else if (valor !== k.valor(inicial)) {
      dados[k.chave] = valor;
    }
  }
  return dados;
}

const CAMPO_DA_CHAVE: Record<string, CampoContrato> = {
  contrato_inicio: "contratoInicio", contrato_fim: "contratoFim", contrato_meses: "contratoMeses", km_contratados: "kmContratados", manutencao_incluida: "manutencaoIncluida",
  seguro_incluido: "seguroIncluido", cartao_combustivel_ultimos4: "cartaoUltimos4", via_verde_id: "viaVerdeId", gps_imei: "gpsImei", codigo_antigo: "codigoAntigo",
};

const detalheDoErro = (erro: unknown): string | null => {
  const d = registo(erro)?.details;
  return typeof d === "string" && d.trim() !== "" ? d.trim() : null;
};

/** O campo a que um ATV82 se refere, pela chave que abre o motivo da base («gps_imei: o IMEI tem 15 dígitos»); nulo noutro código ou sem chave conhecida. */
export function campoDoErroViatura(erro: unknown): CampoContrato | null {
  if (codigoAtv(erro) !== "ATV82") return null;
  const chave = /^(\w+):/.exec(detalheDoErro(erro) ?? "")?.[1];
  return chave ? CAMPO_DA_CHAVE[chave] ?? null : null;
}

/** Os campos do diálogo da cedência a que um ATV83 pode referir-se. */
export type CampoCedencia = "empresa" | "desde" | "ate" | "nota";
const CAMPOS_DA_CEDENCIA: readonly string[] = ["empresa", "desde", "ate", "nota"];

/** O campo da cedência a que um ATV83 se refere, pela chave que abre o motivo («desde: Uma cedência começa hoje ou antes.»); nulo noutro código ou sem chave conhecida. */
export function campoDoErroCedencia(erro: unknown): CampoCedencia | null {
  if (codigoAtv(erro) !== "ATV83") return null;
  const chave = /^(\w+):/.exec(detalheDoErro(erro) ?? "")?.[1];
  return chave && CAMPOS_DA_CEDENCIA.includes(chave) ? (chave as CampoCedencia) : null;
}

/** O motivo da base (pt-PT) de um ATV82 ou ATV83, sem a chave que o abre; nulo noutro código ou sem motivo. */
export function motivoDaViatura(erro: unknown): string | null {
  const codigo = codigoAtv(erro);
  if (codigo !== "ATV82" && codigo !== "ATV83") return null;
  const d = detalheDoErro(erro);
  if (d === null) return null;
  const sem = d.replace(/^\w+:\s*/, "").trim();
  return sem === "" ? null : sem;
}

/** Uma chave de texto e os valores que preenchem as chaves `{nome}` dele. */
export interface MotivoTraduzivel {
  chave: string;
  params?: Record<string, string>;
}

interface MotivoConhecido {
  /** O motivo da base (pt-PT, sem a chave de campo), de ponta a ponta. */
  padrao: RegExp;
  chave: string;
  /** Os nomes dos parâmetros, pela ordem dos grupos de captura do padrão. */
  params?: readonly string[];
}

/** Os motivos que `rpc_viatura_patrimonio_gravar` (ATV82, incluindo os genéricos que o ATV60 traz), `rpc_patrimonio_cedencia_gravar` e `rpc_patrimonio_cedencia_terminar` (ATV83) dizem. */
const MOTIVOS_CONHECIDOS: readonly MotivoConhecido[] = [
  { padrao: /^A viatura e a empresa de um registo não se mudam\.$/, chave: "ativos.via.motivo.registoFixo" },
  { padrao: /^já existe um ativo com este código\.$/, chave: "ativos.via.motivo.codigoDuplicado" },
  { padrao: /^não foi possível gerar um código livre\.$/, chave: "ativos.via.motivo.codigoNaoGerado" },
  { padrao: /^Os dados do contrato vêm num objeto\.$/, chave: "ativos.via.motivo.objeto" },
  { padrao: /^Há um dado do contrato que não existe\.$/, chave: "ativos.via.motivo.chaveDesconhecida" },
  { padrao: /^guarde só os últimos 4 dígitos, nunca o número completo\.$/, chave: "ativos.via.motivo.cartao" },
  { padrao: /^de 4 a 40 letras ou algarismos, sem espaços\.$/, chave: "ativos.via.motivo.viaVerde" },
  { padrao: /^o IMEI tem 15 dígitos\.$/, chave: "ativos.via.motivo.imei" },
  { padrao: /^o fim do contrato tem de ser depois do início\.$/, chave: "ativos.via.motivo.contratoFim" },
  { padrao: /^sim ou não\.$/, chave: "ativos.via.motivo.simNao" },
  { padrao: /^tem de ser texto\.$/, chave: "ativos.via.motivo.texto" },
  { padrao: /^no máximo (\d+) caracteres, sem caracteres de controlo\.$/, chave: "ativos.via.motivo.textoMax", params: ["n"] },
  { padrao: /^tem de ser um número inteiro\.$/, chave: "ativos.via.motivo.inteiro" },
  { padrao: /^inteiro entre (\d+) e (\d+)\.$/, chave: "ativos.via.motivo.inteiroEntre", params: ["min", "max"] },
  { padrao: /^data AAAA-MM-DD\.$/, chave: "ativos.via.motivo.dataFormato" },
  { padrao: /^a data não existe\.$/, chave: "ativos.via.motivo.dataInexistente" },
  { padrao: /^fora do intervalo permitido\.$/, chave: "ativos.via.motivo.dataIntervalo" },
  { padrao: /^Indique a viatura ou o ativo a ceder \(um só\)\.$/, chave: "ativos.via.motivo.alvo" },
  { padrao: /^O ativo não existe ou já está desativado\.$/, chave: "ativos.via.motivo.ativoInativo" },
  { padrao: /^A empresa utilizadora tem de ser outra empresa\.$/, chave: "ativos.via.motivo.mesmaEmpresa" },
  { padrao: /^A empresa utilizadora não é do mesmo grupo\.$/, chave: "ativos.via.motivo.foraDoGrupo" },
  { padrao: /^Uma cedência começa hoje ou antes\.$/, chave: "ativos.via.motivo.desdeFuturo" },
  { padrao: /^A data de início está fora do intervalo permitido\.$/, chave: "ativos.via.motivo.desdeIntervalo" },
  { padrao: /^A data de fim não pode ser anterior ao início\.$/, chave: "ativos.via.motivo.ateAntes" },
  { padrao: /^A nota tem no máximo 500 caracteres, sem caracteres de controlo\.$/, chave: "ativos.via.motivo.nota" },
  { padrao: /^Já está cedida nessas datas\.$/, chave: "ativos.via.motivo.sobreposicao" },
  { padrao: /^Uma cedência só se termina: a empresa, o alvo e o início não se mudam\.$/, chave: "ativos.via.motivo.soTermina" },
  { padrao: /^Cedência não encontrada\.$/, chave: "ativos.via.motivo.cedenciaNaoEncontrada" },
  { padrao: /^Esta cedência já terminou\.$/, chave: "ativos.via.motivo.cedenciaTerminada" },
  { padrao: /^A cedência não pode terminar antes de ter começado\.$/, chave: "ativos.via.motivo.terminarAntes" },
  { padrao: /^A nova data de fim não pode ser depois da atual\.$/, chave: "ativos.via.motivo.terminarDepois" },
];

/** A chave de texto (e os parâmetros) do motivo que a base deu a um ATV82 ou ATV83, para o mostrar na língua do ecrã; nulo se o motivo não é um dos conhecidos. */
export function chaveDoMotivo(erro: unknown): MotivoTraduzivel | null {
  const motivo = motivoDaViatura(erro);
  if (motivo === null) return null;
  for (const conhecido of MOTIVOS_CONHECIDOS) {
    const achado = conhecido.padrao.exec(motivo);
    if (!achado) continue;
    if (!conhecido.params) return { chave: conhecido.chave };
    return { chave: conhecido.chave, params: Object.fromEntries(conhecido.params.map((nome, i) => [nome, achado[i + 1]])) };
  }
  return null;
}
