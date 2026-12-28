// As cobranças da BMG Services e o TOConline (28/12/2026, migração 20270171600000). O que se diz em cada estado. Regras puras, com testes.
import type { Tom } from "../pecas";
import { diaMes, type Cobranca } from "./regrasCobrancas";
import { diaLisboa } from "../tarefas/regrasTarefas";

/** A única conta que fatura. É a que tem de estar escolhida no TOConline quando se vai buscar a ligação. */
export const EMPRESA_TOC = "BMGEST SERVIÇOS TECNICOS & GESTÃO, LDA";

/** bmg_beta_toc_estado. */
export interface EstadoToc {
  pode: boolean; pode_ligar: boolean; estado: "por_ligar" | "ligado" | "erro" | "desligado";
  api_url: string | null; serie_ft: string | null; serie_nc: string | null; isencao: string | null;
  ligado_em: string | null; ultimo_erro: string | null; ultimo_erro_em: string | null; ultima_leitura: string | null;
}
/** Uma linha de bmg_beta_toc_documentos: a fatura do TOConline de uma cobrança. */
export interface DocumentoToc {
  fatura_id: string; origem: "olyvia" | "mao"; estado: "a_emitir" | "emitido" | "erro" | "anulado" | "nao_encontrado"; erp_id: string | null; numero: string | null;
  total: number | string | null; em_falta: number | string | null; /** Abatida com uma nota de crédito: nada por pagar e nenhum recibo. */ creditada: boolean; atcud: string | null; data: string | null; erro: string | null; aviso: string | null; pedido_em: string | null; lido_em: string | null;
}
/** bmg_beta_toc_dados: o que vai na fatura. */
export interface DadosFatura {
  fatura_id: string; cliente_id: string; cliente: { nif: string; nome: string; morada: string | null; cp: string | null };
  linha: string; valor: number | string; iva_taxa: number | string; total: number | string; data: string; vencimento: string; falta: string | null;
}
export interface SerieToc { id: string; tipo: string; prefixo: string; at: string; atcud: string; omissao: boolean; ativa: boolean }
export interface CompraToc { id: string; numero: string; fornecedor: string; nif: string; data: string; vencimento: string; total: number; emFalta: number }

const horas = new Intl.DateTimeFormat("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" });
/** «28 dez, às 15:20», ou só a hora se foi hoje. */
export function quandoFoi(iso: string, hoje: string): string {
  const d = diaLisboa(iso), h = `às ${horas.format(new Date(iso))}`;
  return d === hoje ? h : `a ${diaMes(d)}, ${h}`;
}

/** Com a ligação feita (mesmo que a última leitura tenha falhado) pode emitir-se. */
export const estaLigado = (e: EstadoToc | null | undefined): e is EstadoToc => !!e && (e.estado === "ligado" || e.estado === "erro") && !!e.ligado_em;

export interface Passo { tom: Tom; titulo: string; texto: string; acao: string | null }
/** O estado da ligação e o passo exato que falta. `null`: falta o SQL. */
export function passoDaLigacao(e: EstadoToc | null, hoje: string): Passo {
  if (!e) return { tom: "aviso", titulo: "O TOConline ainda não está ligado", texto: "Falta correr o SQL «BMG 28» na base. Até lá, o número de cada fatura escreve-se à mão, como até aqui.", acao: null };
  const quem = e.pode_ligar ? null : "Quem tem acesso às configurações é que o pode ligar.";
  if (e.estado === "por_ligar" || e.estado === "desligado" || !e.ligado_em) {
    const erro = e.ultimo_erro ? ` Da última vez não deu: ${e.ultimo_erro}` : "";
    return { tom: erro ? "alerta" : "aviso", titulo: "Falta ligar o TOConline", texto: `${quem ?? "Faltam os quatro valores que estão no TOConline, em Empresa, Configurações, Dados API."}${erro}`, acao: e.pode_ligar ? "Ligar o TOConline" : null };
  }
  const visto = e.ultima_leitura ? ` Última leitura ${quandoFoi(e.ultima_leitura, hoje)}.` : "";
  if (e.estado === "erro" || e.ultimo_erro) return { tom: "alerta", titulo: "O TOConline deu um erro", texto: `${e.ultimo_erro ?? "A ligação falhou."}${e.ultimo_erro_em ? ` Foi ${quandoFoi(e.ultimo_erro_em, hoje)}.` : ""}${visto}`, acao: e.pode_ligar ? "Ver a ligação" : null };
  return { tom: "ok", titulo: "TOConline ligado", texto: `As faturas saem daqui e os pagamentos aparecem sozinhos.${visto}`, acao: e.pode_ligar ? "Ver a ligação" : null };
}

/** O que se passa com a fatura desta cobrança. `ver`: precisa de uma pessoa. */
export function estadoDoDocumento(d: DocumentoToc | undefined, hoje: string): { texto: string; tom: Tom; ver: boolean } | null {
  if (!d) return null;
  switch (d.estado) {
    case "a_emitir": return { texto: "Não se sabe se a fatura chegou a sair. É preciso ver no TOConline.", tom: "aviso", ver: true };
    case "erro": return { texto: `A fatura não saiu. ${d.erro ?? ""}`.trim(), tom: "alerta", ver: true };
    case "anulado": case "nao_encontrado": return { texto: d.aviso ?? "Confirma esta fatura no TOConline.", tom: "aviso", ver: true };
    case "emitido": {
      if (d.aviso) return { texto: d.aviso, tom: "aviso", ver: true };
      const visto = d.lido_em ? ` Visto no TOConline ${quandoFoi(d.lido_em, hoje)}.` : "";
      if (d.em_falta != null && Number(d.em_falta) <= 0) return { texto: `Está paga no TOConline.${visto}`, tom: "ok", ver: false };
      return d.origem === "olyvia" || d.lido_em ? { texto: `Quando for paga no TOConline, a cobrança fecha-se sozinha.${visto}`, tom: "azul", ver: false } : null;
    }
  }
}

/** A fatura saiu pela Olyvia: o número já não se escreve à mão. */
export const numeroFechado = (d: DocumentoToc | undefined): boolean => !!d && d.origem === "olyvia" && (d.estado === "emitido" || d.estado === "a_emitir");
/** Ainda dá para emitir a fatura desta cobrança. */
export const podeEmitir = (c: Pick<Cobranca, "estado" | "documento">, d: DocumentoToc | undefined, e: EstadoToc | null | undefined): boolean => estaLigado(e) && e.pode && c.estado !== "anulada" && !c.documento && d?.estado !== "a_emitir" && d?.estado !== "emitido";
/** Com a fatura emitida, só se anula depois da nota de crédito no TOConline. */
export const podeAnular = (d: DocumentoToc | undefined): boolean => !numeroFechado(d) || (d!.estado === "emitido" && d!.creditada);
/** O número foi escrito por quem foi ver, e o TOConline ainda não o confirmou: pode corrigir-se. */
export const porConfirmar = (d: DocumentoToc | undefined): boolean => !!d && d.origem === "olyvia" && d.estado === "emitido" && !d.erp_id;

export const estadoDaSerie = (s: SerieToc): { texto: string; tom: Tom } => !s.ativa ? { texto: "Inativa", tom: "neutro" } : s.at === "active" ? { texto: "Comunicada à AT", tom: "ok" } : { texto: "Por comunicar à AT", tom: "aviso" };
/** O que falta nas séries para se poder faturar. */
export function faltaNasSeries(l: readonly SerieToc[]): string | null {
  const ft = l.filter((s) => s.tipo === "FT" && s.ativa);
  if (!ft.length) return "Não há nenhuma série de faturas ativa. Pede ao contabilista que a crie e a comunique à AT.";
  if (!ft.some((s) => s.at === "active")) return "A série das faturas ainda não está comunicada à AT. Pede ao contabilista que a comunique.";
  return null;
}

export interface FormLigacao { client_id: string; secret: string; oauth_url: string; api_url: string; serie_ft: string; serie_nc: string; isencao: string }
const doToconline = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" && /(^|\.)toconline\.pt$/i.test(x.hostname); } catch { return false; } };
/** `ja`: já há uma ligação guardada, e o que ficar em branco mantém-se. */
export function validarLigacao(f: FormLigacao, ja: boolean): string | null {
  const v = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.trim()])) as unknown as FormLigacao;
  if (!ja && !v.client_id) return "Falta o identificador.";
  if (!ja && !v.secret) return "Falta o segredo.";
  if ((v.oauth_url || !ja) && !doToconline(v.oauth_url)) return "O endereço OAuth começa por https:// e acaba em toconline.pt/oauth.";
  if ((v.api_url || !ja) && !doToconline(v.api_url)) return "O endereço da API começa por https:// e acaba em toconline.pt.";
  if (v.isencao && !/^M\d{2}$/i.test(v.isencao)) return "O motivo de isenção é um M e dois números, como M07.";
  return null;
}
