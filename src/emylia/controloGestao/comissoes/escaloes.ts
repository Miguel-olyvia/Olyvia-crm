/**
 * Controlo de Gestão · comissões · validação dos escalões no browser, com os MESMOS códigos que o servidor
 * (public.cg_comissao_escaloes_erro, migração 20270138800000). O servidor volta a validar ao gravar; isto serve para mostrar o erro
 * na linha certa enquanto se escreve.
 *
 * Escalões: [{ de, ate | null, taxa }] em percentagem, até 2 casas decimais; intervalos [de, ate), 1..20 linhas, contíguos e por
 * ordem; só o último pode ficar sem «até»; de em [−100, 100], ate em ]de, 100], taxa em [0, 100]. Chaves além de de/ate/taxa = formato.
 * Códigos: vazio | demasiados | formato:i | intervalo:i | buraco:i | sobreposicao:i | aberto_no_meio:i | taxa:i (i a contar de 0).
 */
export interface Escalao {
  de: number;
  ate: number | null;
  taxa: number;
}

export const MAX_ESCALOES = 20;

const ehNumero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const duasCasas = (v: number) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-7;
const ehObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** O erro de UMA linha, sem olhar para a anterior (formato, intervalo, taxa). */
function erroDaLinha(e: unknown, i: number): string | null {
  if (!ehObjeto(e) || !ehNumero(e.de) || !ehNumero(e.taxa) || ("ate" in e && e.ate !== null && !ehNumero(e.ate))
    || Object.keys(e).some((k) => k !== "de" && k !== "ate" && k !== "taxa")) return `formato:${i}`;
  const ate = ehNumero(e.ate) ? e.ate : null;
  if (!duasCasas(e.de) || !duasCasas(e.taxa) || (ate !== null && !duasCasas(ate))) return `formato:${i}`;
  if (e.de < -100 || e.de > 100 || (ate !== null && (ate <= e.de || ate > 100))) return `intervalo:${i}`;
  if (e.taxa < 0 || e.taxa > 100) return `taxa:${i}`;
  return null;
}

/** O primeiro erro da lista (o mesmo código que o servidor devolve), ou null se está bem. */
export function validarEscaloes(lista: unknown): string | null {
  if (lista === null || lista === undefined) return "vazio";
  if (!Array.isArray(lista)) return "formato:0";
  const n = lista.length;
  if (n === 0) return "vazio";
  if (n > MAX_ESCALOES) return "demasiados";
  let anterior: number | null = null;
  for (let i = 0; i < n; i++) {
    const erro = erroDaLinha(lista[i], i);
    if (erro) return erro;
    const e = lista[i] as Escalao;
    const ate = ehNumero(e.ate) ? e.ate : null;
    if (ate === null && i < n - 1) return `aberto_no_meio:${i}`;
    if (i > 0 && anterior !== null) {
      if (e.de > anterior) return `buraco:${i}`;
      if (e.de < anterior) return `sobreposicao:${i}`;
    }
    anterior = ate;
  }
  return null;
}

/** O erro de cada linha (para mostrar por baixo de cada uma): o servidor só diz o primeiro, aqui vêem-se todos. */
export function errosPorLinha(lista: readonly unknown[]): (string | null)[] {
  const n = lista.length;
  return lista.map((e, i) => {
    const proprio = erroDaLinha(e, i);
    if (proprio) return proprio;
    const x = e as Escalao;
    if (!ehNumero(x.ate) && i < n - 1) return `aberto_no_meio:${i}`;
    if (i > 0) {
      const ant = lista[i - 1] as Partial<Escalao> | undefined;
      const fim = ant && ehNumero(ant.ate) ? ant.ate : null;
      if (fim !== null) {
        if (x.de > fim) return `buraco:${i}`;
        if (x.de < fim) return `sobreposicao:${i}`;
      }
    }
    return null;
  });
}

const pc = (v: unknown) => (ehNumero(v) ? `${String(v).replace(".", ",")} %` : "—");

/** O texto de um código de erro dos escalões (com a lista, diz também onde devia começar a linha). */
export function mensagemEscaloes(codigo: string, lista?: readonly unknown[]): string {
  const [c, s] = codigo.split(":");
  const i = Number(s);
  const n = Number.isFinite(i) ? i + 1 : null;
  const ant = lista && Number.isFinite(i) && i > 0 ? (lista[i - 1] as Partial<Escalao> | undefined) : undefined;
  const fimAnt = ant ? pc(ant.ate) : null;
  switch (c) {
    case "vazio": return "Indica pelo menos um escalão.";
    case "demasiados": return `No máximo ${MAX_ESCALOES} escalões.`;
    case "formato": return `Escalão ${n}: valores inválidos (números com até 2 casas decimais).`;
    case "intervalo": return `Escalão ${n}: o «até» tem de ser maior do que o «de», entre −100 % e 100 %.`;
    case "buraco": return `Escalão ${n}: há um buraco — tem de começar onde acaba o anterior${fimAnt ? ` (${fimAnt})` : ""}.`;
    case "sobreposicao": return `Escalão ${n}: sobrepõe-se ao anterior — tem de começar onde ele acaba${fimAnt ? ` (${fimAnt})` : ""}.`;
    case "aberto_no_meio": return `Escalão ${n}: só o último escalão pode ficar sem «até».`;
    case "taxa": return `Escalão ${n}: a taxa tem de estar entre 0 % e 100 %.`;
    default: return "Escalões inválidos.";
  }
}
