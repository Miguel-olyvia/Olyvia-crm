/**
 * As quatro accoes dos anexos do patrimonio: `url`, `confirmar`, `remover` e `ver`. Toda a logica vive aqui; o index.ts so liga os portos (JWT, rate limit, CORS).
 *
 * Sem importar URLs https nem Deno: o cliente de servico entra por um tipo ESTRUTURAL (`ClientePatrimonio`), por isso o vitest testa isto com um falso.
 *
 * Segue o ciclo de hr-anexo-rh (reserva na quarentena, leitura da assinatura REAL, copia para o bucket final, promocao), trocando as rpc_hr_anexo_rh_* pelas
 * rpc_patrimonio_anexo_*. A Edge NAO decide permissoes: passa o auth uid, o alvo (ativo, licenca ou linha) e o tipo as RPCs, que leem o alvo (ou o anexo) pela chave
 * primaria, tiram a ORGANIZACAO DA LINHA e voltam a autorizar pelo alvo: ver exige a permissao de ver do alvo, escrever a de editar, e a fatura e o contrato exigem
 * ainda ativos.custos.view. Nenhuma organizacao entra pelo pedido.
 *
 * REGRAS QUE NAO SE PODEM PARTIR
 *  - O objecto final existe ANTES de a linha ser promovida, e desfaz-se se a base recusar: nunca ha linha promovida sem objecto.
 *  - Nunca se apaga o objecto final de uma linha cujo descarte a base nao confirmou: se a linha estiver promovida, o objecto e o que a sustenta.
 *  - Nunca se apagam objectos de uma linha sem a base ter confirmado que a apagou (remover).
 *  - So se tocam os buckets do patrimonio, e so em caminhos que a base devolveu e que tem a forma <organizacao>/<alvo>/<id do alvo>/<id do anexo>.
 *  - Nenhuma resposta traz organization_id nem o caminho FINAL (so `url` devolve o caminho da quarentena, que o browser precisa para subir o ficheiro). O URL
 *    assinado e a unica forma de abrir um ficheiro.
 *  - Erros sao sempre `{error: codigo_estavel}`: nunca texto da base nem do Storage.
 *  - Falhas de limpeza nao sao erro para quem pediu, mas ficam registadas (so tipo e codigo, nunca caminhos nem nomes): a base guarda o caminho da quarentena
 *    (caminho_quarentena) para uma limpeza futura os encontrar.
 */
import { detectSignature } from "../_shared/fileSignature.ts";
import { UUID_RE, eUuid } from "../_shared/uuid.ts";
import { copiarParaFinal, lerObjecto, sha256Hex, tentar, type BucketAnexos } from "../convite-admissao/accoesAnexos.ts";
import { sanitizarNomeOriginal } from "../convite-admissao/anexos.ts";
import { eCodigoPatrimonio, statusPatrimonio } from "./erros.ts";
import {
  BUCKET_FINAL,
  BUCKET_QUARENTENA,
  MIME_POR_ASSINATURA,
  eAlvo,
  eTipoAnexo,
  extensaoDoMime,
  validarFicheiroReal,
  validarPedido,
  type Alvo,
  type TipoAnexo,
} from "./regras.ts";

/** Bytes da cabeca de que a deteccao de assinatura precisa (a maior tem 12). */
const BYTES_DA_CABECA = 64;
/** O URL assinado de leitura vive 2 minutos: o suficiente para o browser o abrir. */
const VALIDADE_URL_SEGUNDOS = 120;

export interface BucketPatrimonio extends BucketAnexos {
  createSignedUrl(caminho: string, segundos: number): PromiseLike<{ data: { signedUrl: string } | null; error: unknown }>;
}

/** O minimo do cliente de servico de que as accoes precisam. */
export interface ClientePatrimonio {
  rpc(nome: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
  storage: { from(bucket: string): BucketPatrimonio };
}

export type AccaoPatrimonio = "url" | "confirmar" | "remover" | "ver";
export const ACCOES_PATRIMONIO: readonly string[] = ["url", "confirmar", "remover", "ver"];

export function eAccaoPatrimonio(accao: unknown): accao is AccaoPatrimonio {
  return typeof accao === "string" && ACCOES_PATRIMONIO.includes(accao);
}

export interface RespostaAccao {
  status: number;
  body: Record<string, unknown>;
}

export interface PedidoAccaoPatrimonio {
  accao: string;
  svc: ClientePatrimonio;
  /** Auth uid (uuid) de quem esta autenticado. */
  authUid: string;
  payload: Record<string, unknown> | null;
  /** Falhas inesperadas (Sentry). Nunca recebe caminhos nem nomes. */
  registarErro?: (erro: unknown) => void;
}

type RegistarErro = (e: unknown) => void;

const erro = (codigo: string): RespostaAccao => ({ status: statusPatrimonio(codigo), body: { error: codigo } });
const inesperado = (): RespostaAccao => erro("erro_inesperado");

function comoObjecto(valor: unknown): Record<string, unknown> | null {
  return valor !== null && typeof valor === "object" && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null;
}

function motivoDaResposta(data: unknown): string | null {
  const motivo = comoObjecto(data)?.erro;
  return typeof motivo === "string" ? motivo : null;
}

/** Um motivo da base, como resposta: so codigos do catalogo; o resto e inesperado e fica registado (sem o texto). */
function respostaDeMotivo(motivo: string, registarErro?: RegistarErro): RespostaAccao {
  if (eCodigoPatrimonio(motivo)) return erro(motivo);
  registarErro?.(new Error("patrimonio-anexo: motivo de anexo fora do catalogo"));
  return inesperado();
}

/** O ATV79 da base (anexo invalido) e uma recusa de negocio; qualquer outro erro da base e inesperado e fica registado. */
function respostaDeErroDaBase(e: { message?: string }, registarErro?: RegistarErro): RespostaAccao {
  if (typeof e.message === "string" && /\bATV79\b/.test(e.message)) return erro("anexo_invalido");
  registarErro?.(e);
  return inesperado();
}

/** Quem chama tem de ser um humano com JWT: uma chamada com a chave de servico nao tem utilizador para a auditoria. `null` = segue. */
export function recusarSeNaoForHumano(caller: { isServiceRole: boolean }): RespostaAccao | null {
  return caller.isServiceRole ? erro("sem_permissao") : null;
}

// -- url ---------------------------------------------------------------------

function descartar(svc: ClientePatrimonio, authUid: string, anexoId: string, motivo: string, registarErro?: RegistarErro): Promise<boolean> {
  return tentar(() => svc.rpc("rpc_patrimonio_anexo_descartar", { p_auth_uid: authUid, p_anexo_id: anexoId, p_motivo: motivo }), registarErro);
}

/** Descarta a reserva (liberta a vaga) e diz se a base o confirmou. Quando nao confirma, a falha fica registada. */
async function descartarOuRegistar(svc: ClientePatrimonio, authUid: string, anexoId: string, motivo: string, registarErro?: RegistarErro): Promise<boolean> {
  const confirmado = await descartar(svc, authUid, anexoId, motivo, registarErro);
  if (!confirmado) registarErro?.(new Error("patrimonio-anexo: descarte da reserva nao confirmado"));
  return confirmado;
}

async function accaoUrl(p: PedidoAccaoPatrimonio): Promise<RespostaAccao> {
  const { svc, authUid, payload, registarErro } = p;
  const alvo = payload?.alvo;
  const alvoId = payload?.alvo_id;
  const tipo = payload?.tipo;
  const nome = payload?.nome;
  const tamanho = payload?.tamanho;
  const mime = payload?.mime;
  if (!eAlvo(alvo) || typeof alvoId !== "string" || !UUID_RE.test(alvoId)) return erro("pedido_invalido");
  if (typeof tipo !== "string" || typeof nome !== "string" || typeof mime !== "string") return erro("pedido_invalido");
  if (typeof tamanho !== "number" || !Number.isSafeInteger(tamanho) || tamanho <= 0) return erro("pedido_invalido");

  const recusa = validarPedido({ alvo, tipo, tamanho, mime });
  if (recusa) return erro(recusa);

  const { data, error } = await svc.rpc("rpc_patrimonio_anexo_reservar", {
    p_auth_uid: authUid,
    p_alvo: alvo,
    p_alvo_id: alvoId,
    p_tipo: tipo,
    p_nome_original: sanitizarNomeOriginal(nome),
    p_tamanho: tamanho,
    p_mime: mime.trim().toLowerCase(),
  });
  if (error) return respostaDeErroDaBase(error, registarErro);
  const motivo = motivoDaResposta(data);
  if (motivo) return respostaDeMotivo(motivo, registarErro);

  const reserva = comoObjecto(data);
  const anexoId = reserva?.anexo_id;
  const caminho = reserva?.caminho;
  if (typeof anexoId !== "string" || !UUID_RE.test(anexoId) || typeof caminho !== "string" || caminho === "") {
    registarErro?.(new Error("patrimonio-anexo: reservar devolveu uma forma inesperada"));
    return inesperado();
  }

  let uploadToken: string | null = null;
  try {
    const { data: assinado, error: erroAssinar } = await svc.storage.from(BUCKET_QUARENTENA).createSignedUploadUrl(caminho, { upsert: false });
    if (erroAssinar) registarErro?.(erroAssinar);
    uploadToken = typeof assinado?.token === "string" && assinado.token !== "" ? assinado.token : null;
  } catch (e) {
    registarErro?.(e);
  }
  if (!uploadToken) {
    // A reserva conta para o tecto do alvo: liberta-a em vez de a deixar a ocupar uma vaga.
    await descartarOuRegistar(svc, authUid, anexoId, "upload_abandonado", registarErro);
    return erro("anexo_falha_envio");
  }

  return { status: 200, body: { ok: true, anexo_id: anexoId, caminho, upload_token: uploadToken } };
}

// -- confirmar ---------------------------------------------------------------

interface ContextoAnexo {
  tipo: TipoAnexo;
  caminho: string;
  organizationId: string;
  alvo: Alvo;
  alvoId: string;
}

function lerContexto(data: unknown): ContextoAnexo | null {
  const c = comoObjecto(data);
  if (!c || !eTipoAnexo(c.tipo) || !eAlvo(c.alvo)) return null;
  const { caminho, organization_id: org, alvo_id: alvoId } = c;
  if (typeof caminho !== "string" || caminho === "") return null;
  if (!eUuid(org) || !eUuid(alvoId)) return null;
  return { tipo: c.tipo, caminho, organizationId: org, alvo: c.alvo, alvoId };
}

/** Recusas do contexto que dizem que a linha nao e deste utilizador (ou ja nao esta pendente): nao se descarta. */
const MOTIVOS_DE_OUTRA_LINHA: readonly string[] = ["anexo_nao_encontrado", "sem_permissao", "alvo_nao_encontrado", "anexo_estado_invalido"];

function motivoDeDescarte(codigo: string): "demasiado_grande" | "formato_invalido" {
  return codigo === "anexo_demasiado_grande" ? "demasiado_grande" : "formato_invalido";
}

interface DadosDaPromocao {
  svc: ClientePatrimonio;
  authUid: string;
  anexoId: string;
  caminhoFinal: string;
  caminhoQuarentena: string;
  mime: string;
  tamanho: number;
  hash: string;
  registarErro?: RegistarErro;
}

/**
 * Desfaz uma copia que a base nao aceitou. O objecto final so se apaga depois de a base confirmar o descarte da linha: sem essa confirmacao a linha pode estar
 * promovida, e o objecto e o que a sustenta.
 */
async function desfazerCopia(d: DadosDaPromocao): Promise<void> {
  const descartado = await descartar(d.svc, d.authUid, d.anexoId, "upload_abandonado", d.registarErro);
  if (!descartado) return;
  await tentar(() => d.svc.storage.from(BUCKET_FINAL).remove([d.caminhoFinal]), d.registarErro);
  await tentar(() => d.svc.storage.from(BUCKET_QUARENTENA).remove([d.caminhoQuarentena]), d.registarErro);
}

/** Promove a linha ao objecto final; se a base recusar ou rebentar, desfaz e devolve a resposta. */
async function promoverOuDesfazer(d: DadosDaPromocao): Promise<{ anexo: Record<string, unknown> } | { resposta: RespostaAccao }> {
  let promovido: { data: unknown; error: { message?: string; code?: string } | null };
  try {
    promovido = await d.svc.rpc("rpc_patrimonio_anexo_promover", {
      p_auth_uid: d.authUid,
      p_anexo_id: d.anexoId,
      p_caminho_final: d.caminhoFinal,
      p_mime: d.mime,
      p_tamanho: d.tamanho,
      p_hash: d.hash,
    });
  } catch (e) {
    d.registarErro?.(e);
    await desfazerCopia(d);
    return { resposta: inesperado() };
  }
  if (promovido.error) {
    const resposta = respostaDeErroDaBase(promovido.error, d.registarErro);
    await desfazerCopia(d);
    return { resposta };
  }
  const motivo = motivoDaResposta(promovido.data);
  const anexo = comoObjecto(comoObjecto(promovido.data)?.anexo);
  if (motivo || !anexo) {
    await desfazerCopia(d);
    return { resposta: motivo ? respostaDeMotivo(motivo, d.registarErro) : inesperado() };
  }
  return { anexo };
}

async function accaoConfirmar(p: PedidoAccaoPatrimonio): Promise<RespostaAccao> {
  const { svc, authUid, payload, registarErro } = p;
  const anexoId = payload?.anexo_id;
  if (typeof anexoId !== "string" || !UUID_RE.test(anexoId)) return erro("pedido_invalido");

  const { data: dadosContexto, error: erroContexto } = await svc.rpc("rpc_patrimonio_anexo_contexto", { p_auth_uid: authUid, p_anexo_id: anexoId });
  // Daqui para a frente a linha pode ser deste utilizador e estar pendente a ocupar uma vaga: todo o erro definitivo descarta-a antes de responder.
  const descartarReserva = () => descartarOuRegistar(svc, authUid, anexoId, "upload_abandonado", registarErro);
  if (erroContexto) {
    registarErro?.(erroContexto);
    await descartarReserva();
    return inesperado();
  }
  const motivoContexto = motivoDaResposta(dadosContexto);
  if (motivoContexto) {
    if (!MOTIVOS_DE_OUTRA_LINHA.includes(motivoContexto)) await descartarReserva();
    return respostaDeMotivo(motivoContexto, registarErro);
  }
  const contexto = lerContexto(dadosContexto);
  if (!contexto) {
    registarErro?.(new Error("patrimonio-anexo: contexto do anexo com forma inesperada"));
    await descartarReserva();
    return inesperado();
  }

  const quarentena = svc.storage.from(BUCKET_QUARENTENA);
  // So se mexe na quarentena depois de a base confirmar o descarte; se nao confirmar, a linha pendente guarda o caminho.
  const descartarELimpar = async (): Promise<void> => {
    if (await descartarReserva()) await tentar(() => quarentena.remove([contexto.caminho]), registarErro);
  };
  const bytes = await lerObjecto(quarentena, contexto.caminho, registarErro);
  if (!bytes) {
    await descartarELimpar();
    return erro("anexo_nao_carregado");
  }

  const tamanho = bytes.length;
  const assinatura = detectSignature(bytes.subarray(0, BYTES_DA_CABECA));
  const recusa = validarFicheiroReal({ assinatura, tamanho });
  if (recusa) {
    if (await descartarOuRegistar(svc, authUid, anexoId, motivoDeDescarte(recusa), registarErro)) {
      await tentar(() => quarentena.remove([contexto.caminho]), registarErro);
    }
    return erro(recusa);
  }

  const mime = MIME_POR_ASSINATURA[assinatura as string];
  const extensao = extensaoDoMime(mime);
  if (!extensao) {
    registarErro?.(new Error("patrimonio-anexo: tipo real sem extensao conhecida"));
    await descartarELimpar();
    return inesperado();
  }
  const hash = await sha256Hex(bytes);
  const caminhoFinal = `${contexto.organizationId}/${contexto.alvo}/${contexto.alvoId}/${anexoId}.${extensao}`;

  // O objecto final tem de existir ANTES de a linha ser promovida.
  if (!(await copiarParaFinal(svc.storage.from(BUCKET_FINAL), caminhoFinal, bytes, mime, hash, registarErro))) {
    await descartarELimpar();
    return erro("anexo_falha_envio");
  }

  const resultado = await promoverOuDesfazer({
    svc, authUid, anexoId, caminhoFinal, caminhoQuarentena: contexto.caminho, mime, tamanho, hash, registarErro,
  });
  if ("resposta" in resultado) return resultado.resposta;
  const { anexo } = resultado;

  // A linha promovida guarda o caminho da quarentena (caminho_quarentena): se este remove falhar, uma limpeza futura encontra-o.
  await tentar(() => quarentena.remove([contexto.caminho]), registarErro);

  return {
    status: 200,
    body: {
      ok: true,
      anexo: {
        id: anexo.id ?? anexoId,
        tipo: anexo.tipo,
        nome_original: anexo.nome_original,
        tamanho: anexo.tamanho,
        mime: anexo.mime,
        created_at: anexo.created_at,
      },
    },
  };
}

// -- remover -----------------------------------------------------------------

/** O caminho de um objecto do patrimonio: <organizacao>/<alvo>/<id do alvo>/<id do anexo>.<extensao>. Nada fora desta forma se apaga. */
const CAMINHO_DO_PATRIMONIO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(ativo|licenca|linha)\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(bin|pdf|jpg|jpeg|png|webp)$/;

interface AlvoDeRemocao {
  bucket: string;
  caminho: string;
}

/** Os objectos a tirar depois de a base apagar a linha: so os dos buckets do patrimonio e so em caminhos com a forma certa; sem repeticoes. */
function alvosDaRemocao(data: unknown): AlvoDeRemocao[] {
  const d = comoObjecto(data);
  const candidatos: { bucket: unknown; caminho: unknown }[] = [
    { bucket: d?.bucket, caminho: d?.caminho },
    { bucket: BUCKET_QUARENTENA, caminho: d?.caminho_quarentena },
  ];
  const vistos = new Set<string>();
  const alvos: AlvoDeRemocao[] = [];
  for (const c of candidatos) {
    if ((c.bucket !== BUCKET_FINAL && c.bucket !== BUCKET_QUARENTENA) || typeof c.caminho !== "string" || !CAMINHO_DO_PATRIMONIO.test(c.caminho)) continue;
    const chave = `${c.bucket}/${c.caminho}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    alvos.push({ bucket: c.bucket, caminho: c.caminho });
  }
  return alvos;
}

async function accaoRemover(p: PedidoAccaoPatrimonio): Promise<RespostaAccao> {
  const { svc, authUid, payload, registarErro } = p;
  const anexoId = payload?.anexo_id;
  if (typeof anexoId !== "string" || !UUID_RE.test(anexoId)) return erro("pedido_invalido");

  const { data, error } = await svc.rpc("rpc_patrimonio_anexo_remover", { p_auth_uid: authUid, p_anexo_id: anexoId });
  if (error) return respostaDeErroDaBase(error, registarErro);
  const motivo = motivoDaResposta(data);
  if (motivo) return respostaDeMotivo(motivo, registarErro);

  // A linha ja esta apagada: so agora saem os objectos.
  for (const alvo of alvosDaRemocao(data)) {
    await tentar(() => svc.storage.from(alvo.bucket).remove([alvo.caminho]), registarErro);
  }
  return { status: 200, body: { ok: true } };
}

// -- ver ---------------------------------------------------------------------

async function accaoVer(p: PedidoAccaoPatrimonio): Promise<RespostaAccao> {
  const { svc, authUid, payload, registarErro } = p;
  const anexoId = payload?.anexo_id;
  if (typeof anexoId !== "string" || !UUID_RE.test(anexoId)) return erro("pedido_invalido");

  const { data, error } = await svc.rpc("rpc_patrimonio_anexo_ver", { p_auth_uid: authUid, p_anexo_id: anexoId });
  if (error) return respostaDeErroDaBase(error, registarErro);
  const motivo = motivoDaResposta(data);
  if (motivo) return respostaDeMotivo(motivo, registarErro);

  const ficheiro = comoObjecto(data);
  const { bucket, caminho, nome_original: nome, mime } = ficheiro ?? {};
  // Um anexo confirmado vive sempre no bucket final: qualquer outra coisa e uma resposta em que nao se pode confiar.
  if (bucket !== BUCKET_FINAL || typeof caminho !== "string" || caminho === "" || typeof nome !== "string" || typeof mime !== "string") {
    registarErro?.(new Error("patrimonio-anexo: ver devolveu uma forma inesperada"));
    return inesperado();
  }

  let url: string | null = null;
  try {
    const { data: assinado, error: erroAssinar } = await svc.storage.from(BUCKET_FINAL).createSignedUrl(caminho, VALIDADE_URL_SEGUNDOS);
    if (erroAssinar) registarErro?.(erroAssinar);
    url = typeof assinado?.signedUrl === "string" && assinado.signedUrl !== "" ? assinado.signedUrl : null;
  } catch (e) {
    registarErro?.(e);
  }
  if (!url) return inesperado();

  return { status: 200, body: { ok: true, url, nome_original: nome, mime, expira_em_segundos: VALIDADE_URL_SEGUNDOS } };
}

// -- despacho ----------------------------------------------------------------

export async function tratarAccaoPatrimonio(pedido: PedidoAccaoPatrimonio): Promise<RespostaAccao> {
  if (!eAccaoPatrimonio(pedido.accao)) return erro("accao_desconhecida");
  if (!eUuid(pedido.authUid)) return erro("sem_sessao");
  const normalizado = { ...pedido, payload: comoObjecto(pedido.payload) };
  try {
    switch (pedido.accao) {
      case "url":
        return await accaoUrl(normalizado);
      case "confirmar":
        return await accaoConfirmar(normalizado);
      case "remover":
        return await accaoRemover(normalizado);
      default:
        return await accaoVer(normalizado);
    }
  } catch (e) {
    pedido.registarErro?.(e);
    return inesperado();
  }
}
