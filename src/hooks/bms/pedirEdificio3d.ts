// Pede o 3D ao Claude em duas voltas (função bmg-edificio-3d): primeiro a planta, com as imagens todas; depois as salas, uma ou poucas
// de cada vez, só com as imagens delas e em grande. As contas estão em regrasDetalhe.ts e regrasGerado.ts.
import type { ImagemPronta } from "@/components/bms/gerar/imagens";
import { escolherParaDesenho } from "@/components/bms/percurso/regrasVias";
import { AO_MESMO_TEMPO, EM_DUAS_PARTES, PARTES, aMeio, juntarDetalhe, juntarPartes, lerDetalhe, paraDuasPartes, partir, planoDe, textoDasSalas, trabalhos, type Detalhe, type Parte, type Trabalho, type Visto } from "@/components/bms/gerar/regrasDetalhe";
import { juntarSalasRepetidas } from "@/components/bms/gerar/regrasRepetidos";
import { lerResposta, type EdificioLido } from "@/components/bms/gerar/regrasGerado";
import { supabase } from "@/integrations/supabase/client";
import { exigirQueSejaEu } from "@/lib/verComo";

/** O que a função aceitava antes de 22/12/2026. */
const MAX_ANTES = 20;
/** O que cabe num pedido, em letras (a função recusa acima de 9 milhões). */
const MAX_PEDIDO = 8_500_000;
/** Quanto se espera pela primeira sala antes de pedir as outras, em milissegundos: só depois de ela começar é que as instruções, iguais em todas, ficam guardadas do lado do Claude e as outras as pagam a 5%. */
export const ESPERA_PRIMEIRA = 12_000;
type ErroFuncao = { name?: string; context?: { status?: number; json?: () => Promise<{ error?: unknown; campos?: unknown }> } };
/** Um erro que já traz o texto para a pessoa. `deVez`: repetir logo não adianta. `motivo`: «grande» (coisas a mais para uma resposta) ou «campos» (o pedido não passou nas regras da função nova). */
export class ErroDesenho extends Error { constructor(texto: string, public status?: number, public deVez = false, public motivo?: string) { super(texto); this.name = "ErroDesenho"; } }
export const TEXTO_DESISTIU = "O desenho parou a meio.";

async function chamar(corpo: Record<string, unknown>, sinal?: AbortSignal): Promise<unknown> {
  if (sinal?.aborted) throw new ErroDesenho(TEXTO_DESISTIU, undefined, true);
  const { data, error } = await supabase.functions.invoke("bmg-edificio-3d", { body: corpo, signal: sinal });
  if (sinal?.aborted) throw new ErroDesenho(TEXTO_DESISTIU, undefined, true);
  if (error) {
    const { name, context } = error as ErroFuncao, status = context?.status;
    let texto: unknown, campos: unknown;
    try { const j = await context?.json?.(); texto = j?.error; campos = j?.campos; } catch (e) { console.warn("[edificio 3d] resposta sem JSON", status, e); }
    console.warn("[edificio 3d] a função respondeu com erro", corpo.fase, name, status);
    const deVez = !!status && status >= 400 && status < 500;
    // a função ainda não está publicada: o Supabase responde 404 sem o nosso texto, ou o pedido nem passa (CORS)
    if (status === 404 && typeof texto !== "string") throw new ErroDesenho("O gerador ainda não está ligado nesta base: falta publicar a função bmg-edificio-3d.", status, true);
    if (typeof texto === "string" && texto) throw new ErroDesenho(texto, status, deVez, Array.isArray(campos) ? "campos" : undefined);
    if (status === 504 || status === 546) throw new ErroDesenho("Demorou demais. Tenta outra vez com menos imagens.", status);
    if (name === "FunctionsFetchError") throw new ErroDesenho("Não foi possível chegar ao gerador. Vê a ligação à internet; se estiver boa, a função bmg-edificio-3d ainda não está publicada nesta base.");
    // a resposta começou e não chegou ao fim
    if (!status && name !== "FunctionsHttpError") throw new ErroDesenho("A ligação caiu a meio do desenho. Tenta outra vez.");
    throw new ErroDesenho(`Não foi possível criar o 3D${status ? ` (erro ${status})` : ""}. Tenta outra vez.`, status, deVez);
  }
  // depois de começar a responder, a função já só pode dizer o erro no texto
  const { error: dito, deVez, motivo } = (data ?? {}) as { error?: unknown; deVez?: unknown; motivo?: unknown };
  if (typeof dito === "string" && dito) throw new ErroDesenho(dito, undefined, deVez === true, typeof motivo === "string" ? motivo : undefined);
  return data;
}

const pequenas = (l: readonly ImagemPronta[]) => l.map(({ origem, dados }) => ({ origem, dados }));
/** As imagens de um trabalho em grande, enquanto couberem no pedido; as que não couberem vão no tamanho normal. */
export function emGrande(imagens: readonly ImagemPronta[], quais: readonly number[], max = MAX_PEDIDO): { origem: ImagemPronta["origem"]; dados: string }[] {
  const l = quais.flatMap((i) => (imagens[i] ? [imagens[i]] : []));
  let falta = max - l.reduce((t, i) => t + i.dados.length, 0);
  return l.map((i) => { const a = i.grande ? i.grande.length - i.dados.length : 0; if (!i.grande || a > falta) return { origem: i.origem, dados: i.dados }; falta -= a; return { origem: i.origem, dados: i.grande }; });
}

export interface PedidoDesenho { edificioId: string; imagens: readonly ImagemPronta[]; notas: string; aoAndar?: (texto: string) => void; sinal?: AbortSignal; /** O edifício a meio: logo que a planta está medida e a cada parte que se acaba de ver. */ aoVer?: (m: ReturnType<typeof aMeio>) => void; /** Só para os testes. */ espera?: number; /** Ver a sala maior em duas partes ao mesmo tempo. */ duas?: boolean }
/** `cortadas`: imagens que não seguiram porque a função publicada ainda é a antiga. */
export async function pedirDesenho({ edificioId, imagens, notas, aoAndar, aoVer, sinal, espera = ESPERA_PRIMEIRA, duas = EM_DUAS_PARTES }: PedidoDesenho): Promise<{ lido: EdificioLido; cortadas: number }> {
  exigirQueSejaEu();
  const planta = (l: readonly ImagemPronta[]) => chamar({ fase: "planta", edificio_id: edificioId, imagens: pequenas(l), notas }, sinal);
  // `usadas`: as que a planta viu. É por elas que as salas dizem em que imagens aparecem.
  let data: unknown, cortadas = 0, usadas = imagens;
  aoAndar?.("A medir o espaço: salas, portas e janelas.");
  try { data = await planta(imagens); } catch (e) {
    // a função mais antiga recusa mais de 20 antes de gastar seja o que for: vai outra vez só com as que ela aceita
    if (!(e instanceof ErroDesenho) || e.status !== 400 || e.motivo === "campos" || imagens.length <= MAX_ANTES) throw e;
    console.warn("[edificio 3d] a função publicada ainda é a antiga: seguem só", MAX_ANTES, "imagens");
    usadas = escolherParaDesenho(imagens, MAX_ANTES);
    cortadas = imagens.length - usadas.length;
    data = await planta(usadas);
  }
  const cru = lerResposta(data), lido = cru && juntarSalasRepetidas(cru);
  if (!lido) throw new ErroDesenho("O desenho veio num formato inesperado. Tenta outra vez.");
  // a função antiga ignora a fase e já traz os móveis: fica como dantes
  if ((data as { fase?: unknown }).fase !== "planta") return { lido, cortadas };

  // a que tem mais para ver vai à frente: é a que demora mais, e assim esperar por ela não atrasa o fim
  const fila = trabalhos(lido, usadas.length).sort((a, b) => b.imagens.length - a.imagens.length), todos = [...fila], feitos: Visto[] = [], guardar = fila.length > 1, emDuas = duas ? paraDuasPartes(fila) : new Set<Trabalho>();
  const mostrar = () => { if (todos.length && !sinal?.aborted) aoVer?.(aMeio(lido, todos, feitos)); };
  mostrar();
  let total = fila.length, feitas = 0, parou: string | undefined;
  // diz-se o que se está mesmo a ver agora: o que já acabou sai da frase
  const emCurso = new Set<Trabalho>(), dizer = () => { if (emCurso.size) aoAndar?.(`A ver de perto ${textoDasSalas([...emCurso].flatMap((t) => t.salas))}. ${feitas} de ${total} ${total === 1 ? "parte vista" : "partes vistas"}.`); };
  async function ver(t: Trabalho): Promise<Visto[]> {
    const piso = lido!.pisos.find((p) => p.nivel === t.nivel)!, corpo = { fase: "detalhe", edificio_id: edificioId, imagens: emGrande(usadas, t.imagens), notas, guardar, plano: { ...planoDe(t, piso), rumo_cima: lido!.rumo_cima ?? 0 } };
    let porque: string | undefined, faltam: readonly Parte[] = emDuas.has(t) ? PARTES : [];
    const tenho: Partial<Record<Parte, Detalhe>> = {}, porques: Partial<Record<Parte, string>> = {};
    const emParte = (): Visto[] => [{ trabalho: t, detalhe: juntarPartes(tenho), porque: parou ?? PARTES.flatMap((k) => (!tenho[k] && porques[k]) || [])[0] ?? porque }];
    for (let vez = 0; vez < 2 && !parou; vez++) {
      try {
        const r = await chamar(faltam.length ? { ...corpo, partes: faltam } : corpo, sinal), vindas = (r as { partes?: unknown } | null)?.partes;
        // a função antiga não conhece as partes e devolve a sala inteira: serve à mesma
        if (faltam.length && Array.isArray(vindas)) {
          let grande = false;
          for (const v of vindas as { parte?: unknown; error?: unknown; deVez?: unknown; motivo?: unknown }[]) {
            const qual = faltam.find((k) => k === v?.parte), d = qual && typeof v.error !== "string" ? lerDetalhe(v) : null;
            if (qual && d) tenho[qual] = d;
            else { if (qual && typeof v.error === "string") porques[qual] = v.error; grande ||= v?.motivo === "grande"; console.warn("[edificio 3d] uma das partes da sala não se conseguiu ver", v?.parte, v?.error ?? "formato inesperado"); }
            // o que já se viu, e o que ia falhar outra vez da mesma maneira, não se volta a pedir
            if (d || v?.deVez === true) faltam = faltam.filter((k) => k !== qual);
          }
          if (tenho.fixo && tenho.movel) return [{ trabalho: t, detalhe: juntarPartes(tenho) }];
          if (!faltam.length && grande && !tenho.fixo && !tenho.movel) throw new ErroDesenho(porques.fixo ?? porques.movel ?? "Há coisas a mais nesta sala.", undefined, true, "grande");
          if (!faltam.length) break;
          continue;
        }
        const d = lerDetalhe(r);
        if (d) return [{ trabalho: t, detalhe: d }];
        console.warn("[edificio 3d] o pormenor veio num formato inesperado"); porque = undefined;
      } catch (e) {
        if (sinal?.aborted) throw e;
        console.warn("[edificio 3d] uma parte não se conseguiu ver", vez, e);
        if (!(e instanceof ErroDesenho)) continue;
        porque = e.message;
        // sem sessão, sem permissão ou no limite da hora: as outras partes também não passavam
        if (e.status === 401 || e.status === 403 || e.status === 429) parou = e.message;
        // coisas a mais para uma resposta só: metade das salas de cada vez
        const metades = e.motivo === "grande" && !tenho.fixo && !tenho.movel ? partir(t) : null;
        if (metades) { total++; const a = await ver(metades[0]); feitas++; return [...a, ...(await ver(metades[1]))]; }
        if (e.deVez) break;
      }
    }
    return emParte();
  }
  let largar = () => {};
  const primeira = new Promise<void>((ok) => { largar = ok; });
  await Promise.all(Array.from({ length: Math.min(AO_MESMO_TEMPO, fila.length) }, async (_, i) => {
    if (i) await Promise.race([primeira, new Promise((ok) => setTimeout(ok, espera))]);
    for (let t = fila.shift(); t; t = fila.shift()) { emCurso.add(t); dizer(); try { feitos.push(...(await ver(t))); } finally { largar(); emCurso.delete(t); } feitas++; dizer(); mostrar(); }
  }));
  return { lido: juntarDetalhe(lido, feitos), cortadas };
}
