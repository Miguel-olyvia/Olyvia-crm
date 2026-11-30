/**
 * Os prazos de um ativo (P3: revisão, inspeção, seguro, calibração), puro: a validação local (espelha `rpc_ativo_prazo_registar`, ATV65), a conta do
 * próximo prazo pela periodicidade (a mesma da base: dia do mês mantido, ou o último dia do mês quando o mês seguinte é mais curto) e o estado de um
 * prazo (vencido, a vencer em 30 dias, em dia). Um histórico em que só se acrescenta.
 */
import { LIMITES_FICHA } from "./detalhesAtivo";
import { dataReal, numeroDoCampo } from "./numeroCampo";
import { TIPOS_PRAZO, type GrupoAtivo, type TipoPrazo } from "./tipos";

export { TIPOS_PRAZO };

/** Os campos do formulário de um prazo, como texto (vazio = sem valor). */
export interface CamposPrazo {
  tipo: TipoPrazo | "";
  feitoEm: string;
  proximoEm: string;
  periodicidade: string;
  horimetro: string;
  fornecedorId: string;
  nota: string;
}

export const PRAZO_VAZIO: CamposPrazo = { tipo: "", feitoEm: "", proximoEm: "", periodicidade: "", horimetro: "", fornecedorId: "", nota: "" };

export type ErrosPrazo = Partial<Record<keyof CamposPrazo, string>>;

/** Quantos dias antes do prazo se diz «a vencer». */
export const DIAS_A_VENCER = 30;

const NOTA_MAXIMA = 500;

/** O dia seguinte ao último dia do mês indicado, menos um: o último dia do mês `ano-mes`. */
const ultimoDiaDoMes = (ano: number, mes: number): number => new Date(Date.UTC(ano, mes, 0)).getUTCDate();

/** A data de `feitoEm` mais `meses` meses (AAAA-MM-DD), com o dia fixado no último do mês se o mês de destino é mais curto; `null` se não dá. */
export function proximoCalculado(feitoEm: string, meses: number): string | null {
  if (!dataReal(feitoEm) || !Number.isInteger(meses) || meses < 1) return null;
  const [a, m, d] = feitoEm.split("-").map(Number);
  const total = a * 12 + (m - 1) + meses;
  const ano = Math.floor(total / 12);
  const mes = (total % 12) + 1;
  const dia = Math.min(d, ultimoDiaDoMes(ano, mes));
  return `${String(ano).padStart(4, "0")}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

const dataNoIntervalo = (d: string): boolean => dataReal(d) && d >= LIMITES_FICHA.dataMinima && d <= LIMITES_FICHA.dataMaxima;

/** Os erros do formulário de um prazo, por campo (chave do texto traduzido). Vazio = pode enviar. */
export function validarPrazo(c: CamposPrazo, grupo: GrupoAtivo, hoje: string): ErrosPrazo {
  const erros: ErrosPrazo = {};
  if (!(TIPOS_PRAZO as readonly string[]).includes(c.tipo)) erros.tipo = "ativos.val.prazoTipo";
  const feito = c.feitoEm.trim();
  const proximo = c.proximoEm.trim();
  if (feito === "" && proximo === "") erros.feitoEm = "ativos.val.prazoData";
  if (feito !== "" && (!dataNoIntervalo(feito) || feito > hoje)) erros.feitoEm = "ativos.val.prazoFeito";
  if (proximo !== "" && (!dataNoIntervalo(proximo) || (feito !== "" && dataReal(feito) && proximo < feito))) erros.proximoEm = "ativos.val.prazoProximo";
  const meses = numeroDoCampo(c.periodicidade);
  if (meses !== null && (!Number.isInteger(meses) || meses < 1 || meses > 120)) erros.periodicidade = "ativos.val.prazoPeriodicidade";
  const horas = numeroDoCampo(c.horimetro);
  if (horas !== null) {
    if (grupo !== "servico") erros.horimetro = "ativos.val.prazoHorimetroSoServico";
    else if (Number.isNaN(horas) || horas < 0 || horas > LIMITES_FICHA.horimetroMax || Math.abs(horas * 10 - Math.round(horas * 10)) > 1e-6) erros.horimetro = "ativos.val.horimetro";
  }
  const nota = c.nota.trim();
  if (nota.length > NOTA_MAXIMA || /\p{Cc}/u.test(nota)) erros.nota = "ativos.val.prazoNota";
  return erros;
}

/** Os argumentos de `rpc_ativo_prazo_registar` (sem `p_ativo_id` nem `p_organization_id`). Só depois de `validarPrazo` vazio. */
export function argumentosDoPrazo(c: CamposPrazo): Record<string, unknown> {
  const apara = (s: string): string | null => (s.trim() === "" ? null : s.trim());
  return {
    p_tipo: c.tipo,
    p_feito_em: apara(c.feitoEm),
    p_proximo_em: apara(c.proximoEm),
    p_periodicidade_meses: numeroDoCampo(c.periodicidade),
    p_horimetro: numeroDoCampo(c.horimetro),
    p_fornecedor_id: apara(c.fornecedorId),
    p_nota: apara(c.nota),
  };
}

export type EstadoDoPrazo = "vencido" | "a_vencer" | "em_dia" | "sem_data";

/** Soma dias a uma data AAAA-MM-DD. */
function maisDias(d: string, dias: number): string {
  const [a, m, dia] = d.split("-").map(Number);
  const r = new Date(Date.UTC(a, m - 1, dia + dias));
  return `${String(r.getUTCFullYear()).padStart(4, "0")}-${String(r.getUTCMonth() + 1).padStart(2, "0")}-${String(r.getUTCDate()).padStart(2, "0")}`;
}

/** Vencido (antes de hoje), a vencer (de hoje a 30 dias) ou em dia; sem próxima data, «sem data». */
export function estadoDoPrazo(proximoEm: string | null, hoje: string): EstadoDoPrazo {
  if (!proximoEm) return "sem_data";
  if (proximoEm < hoje) return "vencido";
  return proximoEm <= maisDias(hoje, DIAS_A_VENCER) ? "a_vencer" : "em_dia";
}
