/**
 * As quatro accoes da Edge Function `patrimonio-anexo` (JWT do utilizador): `url` (reserva um lugar na quarentena e devolve o URL assinado de envio), `confirmar` (o servidor le a
 * assinatura REAL do ficheiro e promove-o), `remover` e `ver` (um URL assinado de curta duracao: a unica forma de abrir um ficheiro).
 *
 * Nunca lancam. Devolvem `ok` com `data`, ou nao-ok com o `codigo` que o servidor deu (`null` quando nao ha codigo: rede, resposta sem corpo). Uma recusa de negocio nao e defeito;
 * so o inesperado vai para o registo, e sem nome de ficheiro, sem caminho e sem corpo.
 *
 * O pedido nunca leva organization_id: o servidor tira-o da linha do alvo.
 */
import { supabase } from "@/integrations/supabase/client";
import { anexosDaResposta, type AlvoAnexo, type AnexoPatrimonio, type TipoAnexo } from "@/components/ativos/lib/anexos";
import { codigoDeErroEdge } from "@/lib/hr/errosAdmissao";
import { captureFlowError } from "@/lib/observability/captureFlowError";

const FUNCAO = "patrimonio-anexo";

/** Tempo maximo de uma chamada a Edge: passado isto a accao falha em vez de ficar pendurada. */
export const TEMPO_MAXIMO_EDGE_MS = 30_000;

/** Tipos de falha sem codigo do servidor; so isto vai para o registo (nunca o texto do erro). */
type TipoFalhaEdge = "tempo_esgotado" | "rede" | "falha_de_rede";

export interface RespostaAnexoPatrimonio<T> {
  ok: boolean;
  data: T | null;
  /** Presente so quando `ok` e falso e o servidor deu um motivo. */
  codigo: string | null;
}

export interface PedidoUploadAnexoPatrimonio {
  alvo: AlvoAnexo;
  alvoId: string;
  tipo: TipoAnexo;
  nome: string;
  tamanho: number;
  mime: string;
}

export interface UploadAnexoPatrimonio {
  anexoId: string;
  caminho: string;
  uploadToken: string;
}

export interface AnexoAberto {
  url: string;
  nomeOriginal: string;
  mime: string;
}

function eDefeito(codigo: string | null): boolean {
  return codigo === null || codigo === "erro_inesperado";
}

/** O registo recebe so o tipo de falha: nunca nome, caminho, token nem corpo. */
function erroSemDados(accao: string, motivo: string): Error {
  return new Error(`${FUNCAO}: ${accao}: ${motivo}`);
}

function falha<T>(accao: string, codigo: string | null, tipo: TipoFalhaEdge = "falha_de_rede"): RespostaAnexoPatrimonio<T> {
  if (eDefeito(codigo)) captureFlowError(erroSemDados(accao, codigo ?? tipo), FUNCAO);
  return { ok: false, data: null, codigo };
}

function nomeDe(valor: unknown): string {
  return typeof valor === "object" && valor !== null && "name" in valor ? String((valor as { name: unknown }).name) : "";
}

/** Uma excepcao de fetch: TypeError (rede, CORS, DNS) ou FunctionsFetchError; o resto e generico. */
function tipoDeExcepcao(e: unknown): TipoFalhaEdge {
  if (e instanceof TypeError || nomeDe(e) === "FunctionsFetchError") return "rede";
  return "falha_de_rede";
}

async function chamar(accao: string, corpo: Record<string, unknown>): Promise<RespostaAnexoPatrimonio<Record<string, unknown>>> {
  const controlador = new AbortController();
  let esgotou = false;
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<"esgotado">((resolve) => {
    temporizador = setTimeout(() => {
      esgotou = true;
      controlador.abort();
      resolve("esgotado");
    }, TEMPO_MAXIMO_EDGE_MS);
  });
  try {
    const resultado = await Promise.race([supabase.functions.invoke(FUNCAO, { body: { accao, ...corpo }, signal: controlador.signal }), limite]);
    if (resultado === "esgotado") return falha(accao, null, "tempo_esgotado");
    const { data, error } = resultado;
    if (error || data?.error) {
      const codigo = await codigoDeErroEdge(error, data);
      return falha(accao, codigo, nomeDe(error) === "FunctionsFetchError" ? "rede" : "falha_de_rede");
    }
    return { ok: true, data: (data ?? {}) as Record<string, unknown>, codigo: null };
  } catch (e) {
    return falha(accao, null, esgotou ? "tempo_esgotado" : tipoDeExcepcao(e));
  } finally {
    clearTimeout(temporizador);
  }
}

export async function pedirUploadAnexoPatrimonio(pedido: PedidoUploadAnexoPatrimonio): Promise<RespostaAnexoPatrimonio<UploadAnexoPatrimonio>> {
  const resposta = await chamar("url", {
    alvo: pedido.alvo,
    alvo_id: pedido.alvoId,
    tipo: pedido.tipo,
    nome: pedido.nome,
    tamanho: pedido.tamanho,
    mime: pedido.mime,
  });
  if (!resposta.ok) return { ok: false, data: null, codigo: resposta.codigo };
  const { anexo_id, caminho, upload_token } = resposta.data ?? {};
  if (typeof anexo_id !== "string" || typeof caminho !== "string" || typeof upload_token !== "string") return falha("url", null);
  return { ok: true, codigo: null, data: { anexoId: anexo_id, caminho, uploadToken: upload_token } };
}

export async function confirmarAnexoPatrimonio(pedido: { anexoId: string }): Promise<RespostaAnexoPatrimonio<{ anexo: AnexoPatrimonio }>> {
  const resposta = await chamar("confirmar", { anexo_id: pedido.anexoId });
  if (!resposta.ok) return { ok: false, data: null, codigo: resposta.codigo };
  const anexo = anexosDaResposta({ anexos: [resposta.data?.anexo] })?.[0];
  if (!anexo) return falha("confirmar", null);
  return { ok: true, codigo: null, data: { anexo } };
}

export async function removerAnexoPatrimonio(anexoId: string): Promise<RespostaAnexoPatrimonio<Record<string, never>>> {
  const resposta = await chamar("remover", { anexo_id: anexoId });
  if (!resposta.ok) return { ok: false, data: null, codigo: resposta.codigo };
  // So ok:true conta como remocao feita; um 200 vazio e uma resposta em que nao se pode confiar.
  if (resposta.data?.ok !== true) return falha("remover", null);
  return { ok: true, codigo: null, data: {} };
}

export async function verAnexoPatrimonio(anexoId: string): Promise<RespostaAnexoPatrimonio<AnexoAberto>> {
  const resposta = await chamar("ver", { anexo_id: anexoId });
  if (!resposta.ok) return { ok: false, data: null, codigo: resposta.codigo };
  const { url, nome_original, mime } = resposta.data ?? {};
  if (typeof url !== "string" || url === "") return falha("ver", null);
  return { ok: true, codigo: null, data: { url, nomeOriginal: typeof nome_original === "string" ? nome_original : "", mime: typeof mime === "string" ? mime : "" } };
}
