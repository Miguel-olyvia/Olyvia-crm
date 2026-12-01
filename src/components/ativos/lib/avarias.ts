/**
 * As avarias que os colaboradores reportam de um equipamento que têm consigo (a área «Eu»): ficam no histórico do ativo como eventos «avaria»
 * (`rpc_patrimonio_avaria_reportar`) e `rpc_ativo_ler` devolve-os na lista `eventos`. A nota (a descrição) só vem a quem tem `ativos.edit`; aos outros
 * vem a nulo, e sem descrição não há nada para mostrar. O evento grava o autor a nulo de propósito (é quem tem o equipamento), por isso o ecrã nunca
 * mostra nem procura quem reportou: só a data e a descrição.
 */

export interface AvariaReportada {
  /** Quando foi reportada (o instante, como a base o deu). */
  em: string;
  /** O que o colaborador escreveu (5 a 500 caracteres). */
  descricao: string;
}

const registo = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/**
 * As avarias de uma leitura de `rpc_ativo_ler`, a mais recente primeiro. `null` = a base não mandou a lista de eventos (base antiga ou resposta estranha): o ecrã
 * não promete o que a base não deu. Um evento sem data, de outro tipo ou sem descrição deita-se fora; só se guarda a data e a descrição.
 */
export function avariasDaResposta(bruto: unknown): AvariaReportada[] | null {
  const raiz = registo(bruto);
  if (!raiz || !Array.isArray(raiz.eventos)) return null;
  const avarias = raiz.eventos.flatMap((x): AvariaReportada[] => {
    const e = registo(x);
    if (!e || e.tipo !== "avaria" || typeof e.em !== "string" || e.em === "" || typeof e.nota !== "string" || e.nota.trim() === "") return [];
    return [{ em: e.em, descricao: e.nota }];
  });
  // A base já manda do mais recente para o mais antigo; reordena-se por cautela. O Array.sort é estável: a igualdade fica pela ordem de chegada.
  return [...avarias].sort((a, b) => instante(b.em) - instante(a.em));
}

function instante(iso: string): number {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

const DIA_EM_LISBOA = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" });

/** O dia de uma avaria como «DD/MM/AAAA», em Lisboa (a empresa trabalha em Lisboa, seja qual for o fuso de quem abre o ecrã). Uma data ilegível volta como veio. */
export function avariaDia(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  const [a, m, d] = DIA_EM_LISBOA.format(new Date(t)).split("-");
  return `${d}/${m}/${a}`;
}
