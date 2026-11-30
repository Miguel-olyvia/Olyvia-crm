/**
 * O kit de peças de uma ferramenta (P3), puro: as peças como campos de formulário, a validação local (espelha `rpc_ativo_kit_pecas_gravar`) e o que
 * segue para a base. A regra de fundo (ATV64): uma peça com número de série, ou com valor acima do corte da organização, não é uma linha de texto,
 * é um ativo: tem de vir ligada a um ativo (`peca_ativo_id`). As outras são só descrição, quantidade e, a quem vê custos, o valor.
 */
import { numeroDoCampo } from "./numeroCampo";
import { numeroTexto } from "./validarAtivo";
import { LIMITES_ATIVO, type PecaDoKit } from "./tipos";

/** O máximo de peças por kit (o da base). */
export const MAX_PECAS = 300;
const DESCRICAO_MAXIMA = 120;
const QUANTIDADE_MAXIMA = 100000;

/** Uma peça no formulário: tudo texto, com uma chave só do ecrã (`chave`) para as listas e os erros. */
export interface PecaEditavel {
  chave: string;
  descricao: string;
  quantidade: string;
  valor: string;
  /** Só serve para dizer que a peça é um ativo: a base não guarda o número de série da peça (guarda-o o ativo ligado). */
  numSerie: string;
  /** O ativo a que a peça está ligada; vazio = peça simples. */
  pecaAtivoId: string;
}

export interface ErroPeca {
  descricao?: string;
  quantidade?: string;
  valor?: string;
  ligacao?: string;
}

let sequencia = 0;
/** Uma chave nova para uma peça acrescentada no ecrã. */
export const novaChavePeca = (): string => `peca-nova-${++sequencia}`;

/** Uma peça vazia (quantidade 1) para o botão «Adicionar peça». */
export const pecaVazia = (): PecaEditavel => ({ chave: novaChavePeca(), descricao: "", quantidade: "1", valor: "", numSerie: "", pecaAtivoId: "" });

/** As peças lidas, como campos de formulário. */
export const pecasEditaveis = (kit: readonly PecaDoKit[]): PecaEditavel[] =>
  kit.map((p) => ({
    chave: p.id,
    descricao: p.descricao,
    quantidade: String(p.quantidade),
    valor: p.valor === null ? "" : numeroTexto(p.valor),
    numSerie: "",
    pecaAtivoId: p.pecaAtivoId ?? "",
  }));

const aoCentimo = (n: number): number => Math.round((n + Number.EPSILON) * 100);

/** Os erros por peça (pela chave): vazio = pode enviar. Sem custos o valor não se escreve, por isso não conta (nem para o corte). */
export function validarPecas(pecas: readonly PecaEditavel[], corte: number, podeVerCustos: boolean): Record<string, ErroPeca> {
  const erros: Record<string, ErroPeca> = {};
  const vistos = new Set<string>();
  for (const p of pecas) {
    const e: ErroPeca = {};
    const descricao = p.descricao.trim();
    if (descricao.length < 1 || descricao.length > DESCRICAO_MAXIMA || /\p{Cc}/u.test(descricao)) e.descricao = "ativos.val.pecaDescricao";
    const quantidade = numeroDoCampo(p.quantidade);
    if (quantidade === null || !Number.isInteger(quantidade) || quantidade < 1 || quantidade > QUANTIDADE_MAXIMA) e.quantidade = "ativos.val.pecaQuantidade";
    const valor = podeVerCustos ? numeroDoCampo(p.valor) : null;
    if (valor !== null && (Number.isNaN(valor) || valor < 0 || valor > LIMITES_ATIVO.valorMaximo || Math.abs(valor * 100 - Math.round(valor * 100)) > 1e-6)) e.valor = "ativos.val.pecaValor";
    if (p.pecaAtivoId === "") {
      const acimaDoCorte = valor !== null && !Number.isNaN(valor) && aoCentimo(valor) > aoCentimo(corte);
      if (p.numSerie.trim() !== "" || acimaDoCorte) e.ligacao = "ativos.val.pecaLigacao";
    } else if (vistos.has(p.pecaAtivoId)) {
      e.ligacao = "ativos.val.pecaRepetida";
    } else {
      vistos.add(p.pecaAtivoId);
    }
    if (Object.keys(e).length > 0) erros[p.chave] = e;
  }
  return erros;
}

/** As peças no formato de `rpc_ativo_kit_pecas_gravar`: uma peça ligada leva só o ativo (o valor é o dele); uma simples leva o valor se o tem. */
export function pecasParaEnviar(pecas: readonly PecaEditavel[]): Record<string, unknown>[] {
  return pecas.map((p) => {
    const base: Record<string, unknown> = { descricao: p.descricao.trim(), quantidade: Number(numeroDoCampo(p.quantidade)) };
    if (p.pecaAtivoId !== "") return { ...base, peca_ativo_id: p.pecaAtivoId };
    const valor = numeroDoCampo(p.valor);
    return valor === null ? base : { ...base, valor: Math.round(valor * 100) / 100 };
  });
}

/** O valor das peças simples (quantidade x valor); `null` se nenhuma tem valor (ou sem custos). As peças ligadas valem o que o ativo vale. */
export function valorDoKit(kit: readonly PecaDoKit[]): number | null {
  const comValor = kit.filter((p) => p.valor !== null);
  if (comValor.length === 0) return null;
  return comValor.reduce((soma, p) => soma + p.quantidade * (p.valor as number), 0);
}
