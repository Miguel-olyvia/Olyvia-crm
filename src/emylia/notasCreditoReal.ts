// 03/12/2026: a nota de crédito no servidor: o envio do PDF e o registo (neg_nc_registar) no CRM, e a abertura no portal
// (portal_nc_aberta). As regras e a leitura de d.f estão em notasCredito.ts.
import { supabase } from "@/integrations/supabase/client";
import { parseValidateUploadResponse, resolveValidateUploadErrorMessage } from "@/lib/uploadErrors";
import { generateSecureFileName } from "@/utils/secureFileUpload";
import { alvoDoNegocio } from "./DocumentosParaCliente";
import { NC_MAX_MB, notasCredito, type CamposNc, type NotaCredito } from "./notasCredito";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sbAny = supabase as any;

/** Envia o PDF (quarentena → validate-upload → «documents», no caminho do contrato) e regista a nota (neg_nc_registar). Devolve a
 *  lista nova; lança Error com a mensagem para o ecrã. */
export async function registarNotaCreditoReal(org: string, negocioNumero: number, c: CamposNc, f: File): Promise<NotaCredito[]> {
  if (f.size > NC_MAX_MB * 1024 * 1024) throw new Error(`O PDF passa de ${NC_MAX_MB} MB.`);
  const alvo = await alvoDoNegocio(org, negocioNumero);
  if (alvo?.tipo !== "contract") throw new Error("O negócio não tem contrato: o PDF da nota de crédito liga-se ao contrato.");
  const caminho = `${org}/contract/${alvo.id}/${generateSecureFileName(f)}`;
  const up = await supabase.storage.from("documents-quarantine").upload(caminho, f);
  if (up.error) throw new Error(up.error.message);
  const v = await supabase.functions.invoke("validate-upload", { body: { quarantineBucket: "documents-quarantine", finalBucket: "documents", path: caminho } });
  const vr = parseValidateUploadResponse(v.data);
  if (v.error || !vr.ok) throw new Error(await resolveValidateUploadErrorMessage(vr, v.error));
  const r = await sbAny.rpc("neg_nc_registar", {
    p_org: org, p_negocio_numero: negocioNumero, p_numero: c.numero.trim(), p_valor: c.valor, p_motivo: c.motivo,
    p_caminho: caminho, p_ficheiro: f.name, p_tipo: f.type || "application/pdf", p_tamanho: f.size,
  });
  if (r.error) {
    await supabase.storage.from("documents").remove([caminho]);
    throw new Error(r.error.message);
  }
  return notasCredito({ f: { nc_lista: JSON.stringify(r.data?.lista ?? []) } });
}

/** Portal: regista que o cliente abriu o documento (portal_nc_aberta; um documento que não é nota de crédito não faz nada).
 *  Nunca falha para o cliente: o registo é em silêncio. */
export async function registarAberturaNc(documentoId: string): Promise<void> {
  try { await sbAny.rpc("portal_nc_aberta", { p_documento_id: documentoId }); } catch { /* silêncio */ }
}

/** Portal: baixa o PDF da nota (a regra do bucket deixa a conta de portal ler o caminho do contrato) e regista a abertura. */
export async function abrirNotaCreditoPortal(n: Pick<NotaCredito, "id" | "doc" | "ficheiro">): Promise<boolean> {
  const { data, error } = await supabase.storage.from("documents").download(n.doc);
  if (error || !data) return false;
  void registarAberturaNc(n.id);
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url; a.download = n.ficheiro || "nota-de-credito.pdf";
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/** CRM: baixa o PDF da nota (os membros da organização leem o bucket «documents»). */
export async function baixarPdfNc(n: Pick<NotaCredito, "doc" | "ficheiro">): Promise<boolean> {
  const { data, error } = await supabase.storage.from("documents").download(n.doc);
  if (error || !data) return false;
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url; a.download = n.ficheiro || "nota-de-credito.pdf";
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
