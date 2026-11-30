/**
 * As regras puras dos anexos do patrimonio: que tipos existem, que alvos os aceitam, que formatos e que tamanho. Sem Deno, sem rede: testa-se com o vitest.
 * Tem de ser igual ao que a migration 20270132850000 impoe nas CHECK (o teste de contrato da migration confere) e a src/components/ativos/lib/anexos.ts.
 *
 * O formato conta pela ASSINATURA real do ficheiro (nunca pelo tipo que o browser declarou): pdf, png, jpeg e webp. Gif, executaveis, office e texto sao recusados.
 */

/** O bucket da quarentena e o final: privados, sem leitura directa; tudo por URL assinado desta Edge Function. */
export const BUCKET_QUARENTENA = "patrimonio-documentos-quarantine";
export const BUCKET_FINAL = "patrimonio-documentos";

export const LIMITES = {
  /** 15 MB: o limite dos dois buckets e da CHECK da tabela. */
  tamanhoMaxBytes: 15 * 1024 * 1024,
} as const;

export const ALVOS = ["ativo", "licenca", "linha"] as const;
export type Alvo = (typeof ALVOS)[number];

export const TIPOS_ANEXO = ["fatura", "contrato", "termo", "apolice", "participacao", "auto_abate", "garantia", "foto", "outro"] as const;
export type TipoAnexo = (typeof TIPOS_ANEXO)[number];

/** O que uma licenca ou uma linha aceita: so documentos de custo e «outro». O resto e do ativo. */
const TIPOS_DE_LICENCA_E_LINHA: readonly TipoAnexo[] = ["fatura", "contrato", "outro"];

/** Assinatura binaria reconhecida -> tipo MIME gravado. Nada mais e aceite. */
export const MIME_POR_ASSINATURA: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

const MIMES_ACEITES: readonly string[] = Object.values(MIME_POR_ASSINATURA);
const EXTENSAO_POR_MIME: Readonly<Record<string, string>> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export type CodigoAnexo = "anexo_tipo_invalido" | "anexo_formato_invalido" | "anexo_vazio" | "anexo_demasiado_grande";

export function eAlvo(valor: unknown): valor is Alvo {
  return typeof valor === "string" && (ALVOS as readonly string[]).includes(valor);
}

export function eTipoAnexo(valor: unknown): valor is TipoAnexo {
  return typeof valor === "string" && (TIPOS_ANEXO as readonly string[]).includes(valor);
}

/** O tipo serve a este alvo? Um ativo aceita os nove; uma licenca e uma linha so a fatura, o contrato e «outro». */
export function tipoServeAoAlvo(alvo: unknown, tipo: unknown): boolean {
  if (!eAlvo(alvo) || !eTipoAnexo(tipo)) return false;
  return alvo === "ativo" || TIPOS_DE_LICENCA_E_LINHA.includes(tipo);
}

/** A pre-verificacao do pedido de upload, pela mesma ordem das recusas da RPC de reserva: tipo, formato declarado, vazio, tamanho. `null` = segue. */
export function validarPedido(pedido: { alvo: unknown; tipo: unknown; tamanho: unknown; mime: unknown }): CodigoAnexo | null {
  if (!tipoServeAoAlvo(pedido.alvo, pedido.tipo)) return "anexo_tipo_invalido";
  const mime = typeof pedido.mime === "string" ? pedido.mime.trim().toLowerCase() : "";
  if (!MIMES_ACEITES.includes(mime)) return "anexo_formato_invalido";
  const tamanho = pedido.tamanho;
  if (typeof tamanho !== "number" || !Number.isFinite(tamanho) || tamanho <= 0) return "anexo_vazio";
  if (tamanho > LIMITES.tamanhoMaxBytes) return "anexo_demasiado_grande";
  return null;
}

/** A verificacao do ficheiro que de facto chegou: a assinatura REAL (nunca o tipo declarado) e o tamanho REAL. */
export function validarFicheiroReal(ficheiro: { assinatura: string | null; tamanho: number }): CodigoAnexo | null {
  const { assinatura, tamanho } = ficheiro;
  if (!assinatura || !(assinatura in MIME_POR_ASSINATURA)) return "anexo_formato_invalido";
  if (!Number.isFinite(tamanho) || tamanho <= 0) return "anexo_vazio";
  if (tamanho > LIMITES.tamanhoMaxBytes) return "anexo_demasiado_grande";
  return null;
}

/** pdf, jpg, png ou webp pelo tipo REAL; `null` para qualquer outro. */
export function extensaoDoMime(mime: string): string | null {
  return EXTENSAO_POR_MIME[mime] ?? null;
}
