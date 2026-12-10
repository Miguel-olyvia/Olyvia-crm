/**
 * Ler um contrato de trabalho em PDF com a Edge Function `hr-ler-contrato` (Gemini), para o separador Contratos da ficha
 * pré-preencher o cartão «Novo contrato». Nada se grava: a Edge so devolve os campos lidos e os avisos.
 *
 * Nunca lanca. Devolve `ok` com os campos e os avisos TAL COMO VIERAM (quem chama valida-os contra as opcoes do formulario),
 * ou nao-ok com o codigo do erro. O registo de erros recebe so o tipo de falha: nunca o nome do ficheiro, o conteudo nem a
 * resposta.
 */
import { supabase } from "@/integrations/supabase/client";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { corpoDeErroEdge } from "@/lib/hr/errosAdmissao";
import { ficheiroEPdf } from "@/components/rh-exemplo/lib/ficheiroPdf";

const FUNCAO = "hr-ler-contrato";
/** Sem fluxo proprio no registo (nao se mexe na lista partilhada): a leitura vem logo depois de anexar, por isso conta como esse fluxo. */
const FLUXO_REGISTO = "hr-documentos-anexar-ficheiro";

/** O mesmo limite da Edge: 10 MB de PDF. */
export const MAX_PDF_BYTES = 10 * 1024 * 1024;

export type CodigoErroLeituraPdf =
  | "grande"
  | "nao_pdf"
  | "sem_permissao"
  | "limite"
  | "ocupado"
  | "nao_configurado"
  | "sessao"
  | "erro";

export type ResultadoLeituraPdf =
  | { ok: true; campos: unknown; avisos: unknown }
  | { ok: false; codigo: CodigoErroLeituraPdf };

const CODIGOS: readonly CodigoErroLeituraPdf[] = [
  "grande", "nao_pdf", "sem_permissao", "limite", "ocupado", "nao_configurado", "sessao",
];

/** Do codigo que a Edge devolveu ao codigo que o ecra traduz (o resto -- `nao_lido`, `pedido_invalido`, rede -- e «erro»). */
export function codigoDaLeitura(codigo: string | null): CodigoErroLeituraPdf {
  return codigo !== null && (CODIGOS as readonly string[]).includes(codigo) ? (codigo as CodigoErroLeituraPdf) : "erro";
}

/** A mesma regra que o dialogo de anexar usa (uma so copia, em rh-exemplo/lib: o dialogo nao pode importar de @/lib/hr). */
export { ficheiroEPdf };

function b64DeBytes(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function lerContratoPdf(args: {
  organizationId: string;
  pessoaId: string;
  ficheiro: File;
}): Promise<ResultadoLeituraPdf> {
  if (!ficheiroEPdf(args.ficheiro)) return { ok: false, codigo: "nao_pdf" };
  if (args.ficheiro.size > MAX_PDF_BYTES) return { ok: false, codigo: "grande" };
  try {
    const b64 = b64DeBytes(new Uint8Array(await args.ficheiro.arrayBuffer()));
    const { data, error } = await supabase.functions.invoke(FUNCAO, {
      body: { organizationId: args.organizationId, pessoaId: args.pessoaId, mime: "application/pdf", b64 },
    });
    if (error || !data || typeof data !== "object" || "error" in data) {
      const corpo = await corpoDeErroEdge(error, data);
      const codigo = codigoDaLeitura(typeof corpo?.error === "string" ? corpo.error : null);
      if (codigo === "erro") captureFlowError(new Error(`${FUNCAO}: ${typeof corpo?.error === "string" ? corpo.error : "sem_corpo"}`), FLUXO_REGISTO);
      return { ok: false, codigo };
    }
    const resposta = data as { campos?: unknown; avisos?: unknown };
    return { ok: true, campos: resposta.campos ?? null, avisos: resposta.avisos ?? [] };
  } catch {
    captureFlowError(new Error(`${FUNCAO}: falha_de_rede`), FLUXO_REGISTO);
    return { ok: false, codigo: "erro" };
  }
}
