/**
 * Os documentos e as fotos de um ativo, de uma licença ou de uma linha de comunicações (P6): o que o ecrã sabe deles e as regras que repete da base e da Edge Function
 * patrimonio-anexo (nove tipos, quatro formatos, 15 MB). Quem decide é a base: as faturas e os contratos só vêm com `ativos.custos.view` (a lista nem os traz), e só
 * se escreve com a permissão de editar o alvo. Aqui só se lê a resposta com tolerância, se oferecem os tipos certos e se recusa cedo o que a Edge Function recusaria.
 *
 * A lista nunca traz URL, caminho, bucket nem hash: um ficheiro só se abre por um URL assinado de curta duração que a Edge Function emite à hora.
 */

export const TIPOS_ANEXO = ["fatura", "contrato", "termo", "apolice", "participacao", "auto_abate", "garantia", "foto", "outro"] as const;
export type TipoAnexo = (typeof TIPOS_ANEXO)[number];

export type AlvoAnexo = "ativo" | "licenca" | "linha";

/** A fatura e o contrato só se veem e só se enviam com `ativos.custos.view`. */
export const TIPOS_DE_CUSTOS: readonly TipoAnexo[] = ["fatura", "contrato"];

/** O que uma licença ou uma linha aceita: os documentos de custo e «outro». O resto é do ativo. */
const TIPOS_DE_LICENCA_E_LINHA: readonly TipoAnexo[] = ["fatura", "contrato", "outro"];

export const MIMES_ANEXO = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
/** O `accept` do campo de ficheiro. */
export const ACEITA_ANEXO = MIMES_ANEXO.join(",");
/** 15 MB: o limite dos buckets, da CHECK da tabela e da Edge Function. */
export const TAMANHO_MAXIMO_ANEXO = 15 * 1024 * 1024;
/** O bucket da quarentena: é para onde o browser sobe o ficheiro (o URL assinado vem da Edge Function). */
export const BUCKET_QUARENTENA_PATRIMONIO = "patrimonio-documentos-quarantine";

export interface AnexoPatrimonio {
  id: string;
  tipo: TipoAnexo;
  nomeOriginal: string;
  mime: string;
  tamanho: number;
  criadoEm: string;
}

const registo = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const eTipo = (v: unknown): v is TipoAnexo => typeof v === "string" && (TIPOS_ANEXO as readonly string[]).includes(v);

/**
 * A chave `anexos` de uma leitura (`rpc_ativo_ler`, `rpc_licenca_ler`, `rpc_linha_ler`). `null` = a base não mandou a lista (base antiga, ou resposta estranha): o ecrã
 * não promete o que a base não deu. Uma linha sem id, sem tipo conhecido ou sem nome deita-se fora; nunca se guarda caminho, bucket nem hash.
 */
export function anexosDaResposta(bruto: unknown): AnexoPatrimonio[] | null {
  const r = registo(bruto);
  if (!r || !Array.isArray(r.anexos)) return null;
  return r.anexos.flatMap((x): AnexoPatrimonio[] => {
    const o = registo(x);
    if (!o || typeof o.id !== "string" || o.id === "" || !eTipo(o.tipo) || typeof o.nome_original !== "string" || o.nome_original === "") return [];
    return [{
      id: o.id,
      tipo: o.tipo,
      nomeOriginal: o.nome_original,
      mime: typeof o.mime === "string" ? o.mime : "",
      tamanho: typeof o.tamanho === "number" && Number.isFinite(o.tamanho) ? o.tamanho : 0,
      criadoEm: typeof o.created_at === "string" ? o.created_at : "",
    }];
  });
}

/**
 * Há uma participação válida (confirmada, não apagada e posterior à última reativação)? É a chave `tem_participacao` de `rpc_ativo_ler`, um booleano que a base dá mesmo a quem não
 * vê o termo nem a participação na lista (esses identificam a pessoa e só saem com a permissão de RH). `null` quando a base não a mandou: quem decide é a base (ATV80).
 */
export function participacaoDaResposta(bruto: unknown): boolean | null {
  const r = registo(bruto);
  return r && typeof r.tem_participacao === "boolean" ? r.tem_participacao : null;
}

/** Os tipos que se oferecem: um ativo tem os nove; uma licença e uma linha só a fatura, o contrato e «outro»; sem custos, nunca a fatura nem o contrato. */
export function tiposDisponiveis(alvo: AlvoAnexo, podeVerCustos: boolean): TipoAnexo[] {
  const doAlvo = alvo === "ativo" ? TIPOS_ANEXO : TIPOS_DE_LICENCA_E_LINHA;
  return doAlvo.filter((t) => podeVerCustos || !TIPOS_DE_CUSTOS.includes(t));
}

/** O que a Edge Function recusaria no pedido: vazio, grande, ou um formato que não é pdf, jpeg, png nem webp. `null` = segue (a assinatura real lê-se no servidor). */
export function validarFicheiroAnexo(ficheiro: { name: string; size: number; type: string }): "anexo_vazio" | "anexo_demasiado_grande" | "anexo_formato_invalido" | null {
  if (!MIMES_ANEXO.includes(ficheiro.type.trim().toLowerCase() as (typeof MIMES_ANEXO)[number])) return "anexo_formato_invalido";
  if (!Number.isFinite(ficheiro.size) || ficheiro.size <= 0) return "anexo_vazio";
  if (ficheiro.size > TAMANHO_MAXIMO_ANEXO) return "anexo_demasiado_grande";
  return null;
}

/** O formato de números e datas da língua do ecrã: português de Portugal, e o resto como o inglês (o `t()` cai para `en`). */
const localeDaLingua = (lingua: string): string => (lingua === "pt" ? "pt-PT" : "en-GB");

/** «512 B», «2 KB», «5 MB», «1,5 MB» (ponto decimal em inglês). Um tamanho que arredondaria a 1024 KB passa a MB. */
export function formatarTamanho(bytes: number, lingua = "pt"): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = Math.round(bytes / 1024);
  if (kb < 1024) return `${kb} KB`;
  const mb = Math.round((bytes / (1024 * 1024)) * 10) / 10;
  return `${new Intl.NumberFormat(localeDaLingua(lingua), { maximumFractionDigits: 1 }).format(mb)} MB`;
}

/** A data (só o dia, em UTC como a lista sempre mostrou) de um carimbo ISO: dd/mm/aaaa em português, «2 Nov 2026» em inglês. Vazio se não for uma data. */
export function formatarDataAnexo(iso: string, lingua = "pt"): string {
  const dia = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dia.getTime())) return "";
  const opcoes: Intl.DateTimeFormatOptions = lingua === "pt"
    ? { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }
    : { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" };
  return new Intl.DateTimeFormat(localeDaLingua(lingua), opcoes).format(dia);
}

/** Os códigos de erro da Edge Function (e os locais) que têm texto próprio. */
export const CODIGOS_ERRO_ANEXO = [
  "sem_permissao", "sem_sessao", "alvo_nao_encontrado", "anexo_nao_encontrado", "anexo_estado_invalido", "anexo_limite_alvo", "anexo_ativo_desativado",
  "pedido_invalido", "anexo_invalido", "anexo_tipo_invalido", "anexo_formato_invalido", "anexo_vazio", "anexo_demasiado_grande", "anexo_nao_carregado",
  "anexo_falha_envio", "anexo_falha_envio_tempo", "demasiadas_tentativas", "erro_inesperado",
] as const;
export type CodigoErroAnexo = (typeof CODIGOS_ERRO_ANEXO)[number];

/** A chave do texto de um erro: o do código, se o ecrã o conhece; senão o geral (`porOmissao`). Nunca o código em bruto. */
export function chaveDoErroAnexo(codigo: string | null | undefined, porOmissao: CodigoErroAnexo = "erro_inesperado"): string {
  const conhecido = typeof codigo === "string" && (CODIGOS_ERRO_ANEXO as readonly string[]).includes(codigo);
  return `ativos.anexos.erro.${conhecido ? codigo : porOmissao}`;
}
