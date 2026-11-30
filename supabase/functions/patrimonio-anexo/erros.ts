/**
 * Catalogo de codigos de erro de patrimonio-anexo (documentos e fotos de ativos, licencas e linhas).
 *
 * Contrato de tres lados: as RPCs rpc_patrimonio_anexo_* devolvem jsonb com a chave `erro` igual a um destes codigos (ou sobem ATV79, que sai como
 * `anexo_invalido`); esta Edge traduz-os para `{error: codigo}`; o browser mapeia cada um para um texto (`ativos.anexos.erro.<codigo>`). Um motivo da base
 * que nao esteja aqui sai como `erro_inesperado`: nunca texto da base nem caminhos.
 *
 * Modulo puro (sem Deno, sem rede).
 */

export const CODIGOS_PATRIMONIO = [
  // Devolvidos pelas RPCs.
  "sem_permissao",
  "alvo_nao_encontrado",
  "anexo_nao_encontrado",
  "anexo_estado_invalido",
  "anexo_limite_alvo",
  "anexo_ativo_desativado",
  // Do pedido (a Edge recusa antes de chamar a base) e do ATV79 da base.
  "pedido_invalido",
  "anexo_invalido",
  "anexo_tipo_invalido",
  "anexo_formato_invalido",
  "anexo_vazio",
  "anexo_demasiado_grande",
  // So da Edge.
  "sem_sessao",
  "accao_desconhecida",
  "demasiadas_tentativas",
  "anexo_nao_carregado",
  "anexo_falha_envio",
  "erro_inesperado",
] as const;

export type CodigoPatrimonio = (typeof CODIGOS_PATRIMONIO)[number];

export function eCodigoPatrimonio(valor: unknown): valor is CodigoPatrimonio {
  return typeof valor === "string" && (CODIGOS_PATRIMONIO as readonly string[]).includes(valor);
}

const STATUS: Readonly<Record<CodigoPatrimonio, number>> = {
  sem_permissao: 403,
  alvo_nao_encontrado: 404,
  anexo_nao_encontrado: 404,
  anexo_estado_invalido: 409,
  anexo_limite_alvo: 429,
  anexo_ativo_desativado: 409,
  pedido_invalido: 400,
  anexo_invalido: 400,
  anexo_tipo_invalido: 400,
  anexo_formato_invalido: 400,
  anexo_vazio: 400,
  anexo_demasiado_grande: 413,
  sem_sessao: 401,
  accao_desconhecida: 400,
  demasiadas_tentativas: 429,
  anexo_nao_carregado: 409,
  anexo_falha_envio: 502,
  erro_inesperado: 500,
};

/** O estado HTTP de um codigo; um codigo fora do catalogo e um erro inesperado (500). */
export function statusPatrimonio(codigo: string): number {
  return eCodigoPatrimonio(codigo) ? STATUS[codigo] : 500;
}
