// 10/12/2026: a fila das fotos realistas na base (migração 20270137100000). O browser pede (render_pedir), cria os dois links de envio
// do Storage (createSignedUploadUrl, válidos 2 horas) e entrega-os à fila (render_assinar); o computador das fotos pega no pedido,
// envia as fotos por esses links e dá-o por pronto. Para ver, links de leitura de 1 hora (createSignedUrl).
import { supabase } from "@/integrations/supabase/client";
import { orgDoModoReal } from "../acessosPortal";
import type { PedidoRender } from "./cenaRender";

export const BUCKET_RENDERS = "olyvia-renders";
export type EstadoPedido = "por_assinar" | "na_fila" | "a_fazer" | "pronto" | "erro";
export interface PedidoVisto {
  id: string; estado: EstadoPedido; impressao: string; caminho_antes: string; caminho_depois: string;
  pedido_em: string; comecou_em: string | null; acabou_em: string | null; segundos: number | null; erro: string | null; precisa_assinar: boolean;
}
export interface EstadoRender { pedido: PedidoVisto | null; anterior: PedidoVisto | null; a_frente: number | null; trabalhador_visto_em: string | null }
export interface FotosRender { antes: string; depois: string }

type ErroRpc = { message: string; code?: string } | null;
type RespostaRpc = { data: unknown; error: ErroRpc };
const rpc = (fn: string, args: Record<string, unknown>): PromiseLike<RespostaRpc> =>
  (supabase as unknown as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<RespostaRpc> }).rpc(fn, args);

/** Um erro da base em português: a função que ainda não existe (migração por aplicar) diz isso mesmo. */
export function mensagemDoErro(e: ErroRpc | Error | unknown): string {
  const x = e as { message?: string; code?: string } | null;
  if (x?.code === "PGRST202" || /could not find the function/i.test(x?.message ?? "")) return "A fila das fotos ainda não está ligada nesta base de dados.";
  if (x?.code === "RD003") return "Sem acesso a este negócio.";
  return x?.message || "Não deu para falar com a base de dados.";
}

function org(): string {
  const o = orgDoModoReal();
  if (!o) throw new Error("A foto realista só funciona com uma conta real.");
  return o;
}

async function chamar<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(fn, args);
  if (error) throw new Error(mensagemDoErro(error));
  return data as T;
}

export const lerEstadoRender = (numero: number, divisao: string, impressao: string): Promise<EstadoRender> =>
  chamar<EstadoRender>("render_estado", { p_org: org(), p_numero: numero, p_divisao: divisao, p_impressao: impressao });

export const pedirRender = (numero: number, divisao: string, impressao: string, cena: PedidoRender): Promise<PedidoVisto> =>
  chamar<PedidoVisto>("render_pedir", { p_org: org(), p_numero: numero, p_divisao: divisao, p_impressao: impressao, p_cena: cena });

/** 14/12 (a partida: «um fantasma no reflexo do espelho»). Sempre um pedido novo, só para o super admin; a base guarda-o à parte
 * (render_estado não o vê, nem o portal do cliente). O trabalhador põe o vulto no espelho; sem espelho, sai normal. */
export const pedirPartida = (numero: number, divisao: string, impressao: string, cena: PedidoRender): Promise<PedidoVisto> =>
  chamar<PedidoVisto>("render_pedir_partida", { p_org: org(), p_numero: numero, p_divisao: divisao, p_impressao: impressao, p_cena: cena });

/** A última partida da divisão (pedido null se não houver). Só super admin. */
export const lerEstadoPartida = (numero: number, divisao: string): Promise<EstadoRender> =>
  chamar<EstadoRender>("render_estado_partida", { p_org: org(), p_numero: numero, p_divisao: divisao });

/** Cria os dois links de envio e entrega-os à fila: o pedido fica na_fila. */
export async function assinarRender(p: PedidoVisto): Promise<PedidoVisto> {
  const b = supabase.storage.from(BUCKET_RENDERS);
  const [a, d] = await Promise.all([b.createSignedUploadUrl(p.caminho_antes), b.createSignedUploadUrl(p.caminho_depois)]);
  const falha = a.error ?? d.error;
  if (falha || !a.data?.token || !d.data?.token) throw new Error(`Não deu para preparar o envio das fotos: ${falha?.message ?? "sem token"}.`);
  return chamar<PedidoVisto>("render_assinar", { p_org: org(), p_id: p.id, p_token_antes: a.data.token, p_token_depois: d.data.token });
}

/** Os links (1 hora) para ver as duas fotos de um pedido pronto. */
export async function fotosDoPedido(p: PedidoVisto): Promise<FotosRender> {
  const { data, error } = await supabase.storage.from(BUCKET_RENDERS).createSignedUrls([p.caminho_antes, p.caminho_depois], 3600);
  const antes = data?.find((x) => x.path === p.caminho_antes)?.signedUrl, depois = data?.find((x) => x.path === p.caminho_depois)?.signedUrl;
  if (error || !antes || !depois) throw new Error(`Não deu para abrir as fotos: ${error?.message ?? "o Storage não as devolveu"}.`);
  return { antes, depois };
}

export interface ResultadoApagar { apagados: number; com_fotos: number; a_desenhar: number }

/** 14/12 (Rúben: «ter opção para apagar o 3d realista para gerar de novo»; migração 20270138910000). Apaga o 3D realista da divisão:
 * pede os caminhos das fotos, apaga-as do Storage (a política render_fotos_apagar: negocios.obra.planear) e depois os pedidos cujas
 * fotos já saíram. O que o Blender está a desenhar fica. A base recusa quem não planeia a obra. */
export async function apagarRender(numero: number, divisao: string): Promise<ResultadoApagar> {
  const o = org();
  const { caminhos } = await chamar<{ caminhos: string[]; a_desenhar: number }>("render_apagar_caminhos", { p_org: o, p_numero: numero, p_divisao: divisao });
  if (caminhos.length) {
    const { error } = await supabase.storage.from(BUCKET_RENDERS).remove(caminhos);
    if (error) throw new Error(`Não deu para apagar as fotos: ${error.message}.`);
  }
  const r = await chamar<ResultadoApagar>("render_apagar", { p_org: o, p_numero: numero, p_divisao: divisao });
  // o Storage não dá erro num caminho que a política recusa: só não o apaga. Então o pedido fica e diz-se.
  if (r.com_fotos > 0) throw new Error("Algumas fotos não saíram do Storage, por isso o 3D realista ficou. Tente de novo.");
  return r;
}

/** O computador das fotos está ligado: falou com a base nos últimos 2 minutos (pergunta pela fila de 8 em 8 s e, a desenhar, avisa de 30 em 30 s). */
export const trabalhadorLigado = (visto: string | null, agora = Date.now()): boolean => !!visto && agora - Date.parse(visto) < 120_000;
