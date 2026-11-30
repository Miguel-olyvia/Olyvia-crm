/**
 * Os campos da ficha de um ativo (P3): marca, modelo, fornecedor, garantia, código antigo, IT (nome do computador, sistema, RAM, disco), horímetro
 * manual e o IMEI do telemóvel. Puro: o texto dos campos, a validação local (espelha a de `patrimonio_detalhes_aplicar` e das CHECK de `ativo`, com
 * os mesmos limites) e o `p_detalhes` que segue para a base, só com o que mudou. Cada campo só existe no tipo a que serve: IT em portátil (pessoa) e
 * eletrónica (estrutura), horímetro em serviço, IMEI em telemóvel (pessoa).
 */
import { diaLisboa } from "@/hooks/pessoas/tempoLisboa";
import { hojeLocal } from "@/lib/hr/custoBase";
import type { CampoAtivo } from "./errosAtivo";
import { dataReal, numeroDoCampo } from "./numeroCampo";
import type { Ativo, FormaAquisicao, GrupoAtivo } from "./tipos";

/** O texto dos campos da ficha, como se escrevem no formulário (vazio = sem valor). */
export interface DetalhesFicha {
  marca: string;
  modelo: string;
  fornecedorId: string;
  garantiaAte: string;
  codigoAntigo: string;
  itNomePc: string;
  itSistema: string;
  itRamGb: string;
  itDiscoGb: string;
  horimetroHoras: string;
  horimetroEm: string;
}

export const DETALHES_VAZIOS: DetalhesFicha = {
  marca: "", modelo: "", fornecedorId: "", garantiaAte: "", codigoAntigo: "", itNomePc: "", itSistema: "", itRamGb: "", itDiscoGb: "", horimetroHoras: "", horimetroEm: "",
};

/** Os limites da base (`ativo_marca`, `ativo_modelo`, ... e `patrimonio_detalhes_aplicar`). */
export const LIMITES_FICHA = {
  marca: 60, modelo: 80, codigoAntigo: 60, itSistema: 60, itNomePc: 63, ramMax: 4096, discoMax: 1000000, horimetroMax: 999999999.9, imei: 15,
  dataMinima: "2000-01-01", dataMaxima: "2100-01-01",
} as const;

/** Onde o ativo está, para saber que campos da ficha lhe servem. */
export interface ContextoDetalhes {
  grupo: GrupoAtivo;
  tipo: string;
  forma: FormaAquisicao;
  dataCompra: string;
  inicioAluguer: string;
  /** O número de série escrito (num telemóvel é o IMEI). */
  numSerie: string;
}

export type ErrosDetalhes = Partial<Record<Extract<CampoAtivo, "marcaFicha" | "modeloFicha" | "garantia" | "codigoAntigo" | "itNomePc" | "itSistema" | "itRam" | "itDisco" | "horimetro" | "horimetroEm" | "numSerie">, string>>;

/** Os campos de IT só existem num portátil (pessoa) e em eletrónica (estrutura). */
export const aceitaIt = (grupo: GrupoAtivo, tipo: string): boolean => (grupo === "pessoa" && tipo === "portatil") || (grupo === "estrutura" && tipo === "eletronica");
/** O horímetro manual só existe nas máquinas de serviço. */
export const aceitaHorimetro = (grupo: GrupoAtivo): boolean => grupo === "servico";
/** O número de série de um telemóvel é o IMEI (15 dígitos). */
export const eTelemovel = (grupo: GrupoAtivo, tipo: string): boolean => grupo === "pessoa" && tipo === "telemovel";

const texto = (v: string | null | undefined): string => v ?? "";
const numeroTextoFicha = (n: number | null | undefined): string => (n === null || n === undefined ? "" : String(n).replace(".", ","));

/** Os campos da ficha de um ativo, como texto de formulário. */
export function detalhesDoAtivo(a: Ativo | null): DetalhesFicha {
  if (!a) return { ...DETALHES_VAZIOS };
  return {
    marca: texto(a.marca),
    modelo: texto(a.modelo),
    fornecedorId: texto(a.fornecedorId),
    garantiaAte: texto(a.garantiaAte),
    codigoAntigo: texto(a.codigoAntigo),
    itNomePc: texto(a.itNomePc),
    itSistema: texto(a.itSistema),
    itRamGb: numeroTextoFicha(a.itRamGb),
    itDiscoGb: numeroTextoFicha(a.itDiscoGb),
    horimetroHoras: numeroTextoFicha(a.horimetroHoras),
    horimetroEm: texto(a.horimetroEm),
  };
}

const comControlo = (s: string): boolean => /\p{Cc}/u.test(s);
const textoLongo = (s: string, max: number): boolean => s.trim().length > max || comControlo(s);

/** Um inteiro de `min` a `max` escrito no campo (aceita «16» e «16,0»; recusa «1,5», texto e negativos). */
function inteiroEntre(s: string, min: number, max: number): boolean {
  const n = numeroDoCampo(s);
  return n === null || (Number.isInteger(n) && n >= min && n <= max);
}

/** Horas com no máximo uma casa decimal, de 0 ao máximo da base. */
function horasValidas(s: string): boolean {
  const n = numeroDoCampo(s);
  if (n === null) return true;
  if (Number.isNaN(n) || n < 0 || n > LIMITES_FICHA.horimetroMax) return false;
  return Math.abs(n * 10 - Math.round(n * 10)) < 1e-6;
}

/**
 * Os erros dos campos da ficha, por campo (chave do texto traduzido). Vazio = pode enviar. Tudo é opcional; um campo que não serve ao tipo não se valida.
 * `inicial` é o que o formulário abriu: apagar só a data da leitura de um ativo que a tinha, mantendo as horas, não se envia (a base recusa com ATV60).
 */
export function validarDetalhes(d: DetalhesFicha, ctx: ContextoDetalhes, hoje: string = hojeLocal(), inicial: DetalhesFicha = DETALHES_VAZIOS): ErrosDetalhes {
  const erros: ErrosDetalhes = {};
  if (textoLongo(d.marca, LIMITES_FICHA.marca)) erros.marcaFicha = "ativos.val.marca";
  if (textoLongo(d.modelo, LIMITES_FICHA.modelo)) erros.modeloFicha = "ativos.val.modeloFicha";
  if (textoLongo(d.codigoAntigo, LIMITES_FICHA.codigoAntigo)) erros.codigoAntigo = "ativos.val.codigoAntigo";

  const garantia = d.garantiaAte.trim();
  if (garantia !== "") {
    const base = ctx.forma === "alugado" ? ctx.inicioAluguer : ctx.dataCompra;
    if (!dataReal(garantia) || garantia < LIMITES_FICHA.dataMinima || garantia > LIMITES_FICHA.dataMaxima) erros.garantia = "ativos.val.garantia";
    else if (dataReal(base) && garantia < base) erros.garantia = "ativos.val.garantiaAntesCompra";
  }

  if (aceitaIt(ctx.grupo, ctx.tipo)) {
    if (textoLongo(d.itSistema, LIMITES_FICHA.itSistema)) erros.itSistema = "ativos.val.itSistema";
    const nome = d.itNomePc.trim();
    if (nome !== "" && (nome.length > LIMITES_FICHA.itNomePc || !/^[A-Za-z0-9-]+$/.test(nome))) erros.itNomePc = "ativos.val.itNomePc";
    if (!inteiroEntre(d.itRamGb, 1, LIMITES_FICHA.ramMax)) erros.itRam = "ativos.val.itRam";
    if (!inteiroEntre(d.itDiscoGb, 1, LIMITES_FICHA.discoMax)) erros.itDisco = "ativos.val.itDisco";
  }

  if (aceitaHorimetro(ctx.grupo)) {
    if (!horasValidas(d.horimetroHoras)) erros.horimetro = "ativos.val.horimetro";
    const em = d.horimetroEm.trim();
    const temHoras = numeroDoCampo(d.horimetroHoras) !== null;
    if (em !== "" && (!temHoras || !dataReal(em) || em < LIMITES_FICHA.dataMinima || em > hoje)) erros.horimetroEm = "ativos.val.horimetroEm";
    else if (em === "" && temHoras && inicial.horimetroEm.trim() !== "") erros.horimetroEm = "ativos.val.horimetroEmFalta";
  }

  const serie = ctx.numSerie.trim();
  if (eTelemovel(ctx.grupo, ctx.tipo) && serie !== "" && !/^\d{15}$/.test(serie)) erros.numSerie = "ativos.val.imei";
  return erros;
}

/** A última leitura do horímetro vinda das requisições (a saída ou o regresso mais recentes que a trazem): as horas e o dia (hora de Lisboa). */
export interface LeituraDasRequisicoes {
  horas: number;
  em: string;
}

/**
 * A leitura mais recente do horímetro nas requisições de uma máquina (a da saída ou a do regresso, a que tiver a data mais recente), ou `null` se
 * nenhuma tem leitura. Só se lê: é a leitura das requisições, que a ficha não altera. Com a mesma hora ganha o regresso.
 */
export function ultimaLeituraDasRequisicoes(
  requisicoes: readonly { saidaEm: string; horimetroSaida: number | null; regressoEm: string | null; horimetroRegresso: number | null }[],
): LeituraDasRequisicoes | null {
  let melhor: { horas: number; instante: number; iso: string } | null = null;
  const considerar = (horas: number | null, iso: string | null) => {
    if (horas === null || !iso) return;
    const instante = new Date(iso).getTime();
    if (Number.isNaN(instante)) return;
    if (melhor === null || instante >= melhor.instante) melhor = { horas, instante, iso };
  };
  for (const r of requisicoes) {
    considerar(r.horimetroSaida, r.saidaEm);
    considerar(r.horimetroRegresso, r.regressoEm);
  }
  const achada = melhor as { horas: number; instante: number; iso: string } | null;
  const em = achada ? diaLisboa(achada.iso) : null;
  return achada && em ? { horas: achada.horas, em } : null;
}

const apara = (s: string): string | null => (s.trim() === "" ? null : s.trim());

/**
 * O `p_detalhes` dos campos da ficha: só as chaves que mudaram em relação ao que o formulário abriu (`inicial`), com o que se apagou a `null`. Um
 * campo que não serve ao tipo conta como vazio: não se envia e, se o ativo o tinha, apaga-se. Só depois de `validarDetalhes` vazio.
 */
export function detalhesParaEnviar(atual: DetalhesFicha, inicial: DetalhesFicha, ctx: ContextoDetalhes): Record<string, unknown> {
  const it = aceitaIt(ctx.grupo, ctx.tipo);
  const horas = aceitaHorimetro(ctx.grupo);
  const efetivo: DetalhesFicha = {
    ...atual,
    itNomePc: it ? atual.itNomePc : "", itSistema: it ? atual.itSistema : "", itRamGb: it ? atual.itRamGb : "", itDiscoGb: it ? atual.itDiscoGb : "",
    horimetroHoras: horas ? atual.horimetroHoras : "", horimetroEm: horas ? atual.horimetroEm : "",
  };
  const r: Record<string, unknown> = {};
  const texto = (chave: string, campo: keyof DetalhesFicha) => {
    if ((apara(efetivo[campo]) ?? "") !== (apara(inicial[campo]) ?? "")) r[chave] = apara(efetivo[campo]);
  };
  const inteiro = (chave: string, campo: keyof DetalhesFicha) => {
    if ((apara(efetivo[campo]) ?? "") === (apara(inicial[campo]) ?? "")) return;
    const n = numeroDoCampo(efetivo[campo]);
    r[chave] = n === null ? null : n;
  };
  texto("marca", "marca");
  texto("modelo", "modelo");
  texto("fornecedor_id", "fornecedorId");
  texto("garantia_ate", "garantiaAte");
  texto("codigo_antigo", "codigoAntigo");
  texto("it_nome_pc", "itNomePc");
  texto("it_sistema", "itSistema");
  inteiro("it_ram_gb", "itRamGb");
  inteiro("it_disco_gb", "itDiscoGb");
  const horasMudaram = (apara(efetivo.horimetroHoras) ?? "") !== (apara(inicial.horimetroHoras) ?? "");
  const dataMudou = (apara(efetivo.horimetroEm) ?? "") !== (apara(inicial.horimetroEm) ?? "");
  if (horasMudaram) {
    const n = numeroDoCampo(efetivo.horimetroHoras);
    r.horimetro_horas = n === null ? null : n;
    // Apagar as horas apaga a data da leitura. Uma leitura nova só leva a data se ela foi escrita ou mudou: mudar só as horas não reenvia a antiga
    // (a base põe a de hoje).
    if (n === null) r.horimetro_em = null;
    else if (dataMudou && apara(efetivo.horimetroEm) !== null) r.horimetro_em = apara(efetivo.horimetroEm);
  } else if (dataMudou) {
    r.horimetro_em = apara(efetivo.horimetroEm);
  }
  return r;
}
