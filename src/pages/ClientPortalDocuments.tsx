import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { resolvePortalContractIdsForUsers } from "@/lib/portal/contractAccess";
import { usePortalCompany, type PortalOrg } from "@/contexts/PortalCompanyContext";
import { PortalOrgsErrorState } from "@/components/portal/PortalOrgsErrorState";
import { ClientPortalLayout } from "@/components/portal/ClientPortalLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FolderOpen, FileDown, Download } from "lucide-react";
import { usePortalFormato, usePortalT } from "@/portal-i18n";
import { registarAberturaNc } from "@/emylia/notasCreditoReal";

type Traduzir = ReturnType<typeof usePortalT>["t"];

interface PortalDocument {
  id: string;
  name: string; // nome do ficheiro (dado); vazio no PDF da proposta, cujo nome se monta na apresentação
  url: string;
  bucket?: string | null; // if set, url is a storage path inside this bucket
  type: string;
  source: "contract" | "proposal" | "quote";
  // Só no PDF gerado da proposta: o texto «Proposta {número}» NÃO se guarda montado (ficaria preso ao idioma
  // em que a lista foi carregada); guardam-se os dados e monta-se ao mostrar, com t().
  proposalPdf?: { ref: string; numero: string };
  date: string;
}

// Origem do anexo (chave do dicionário por tipo de entidade).
const ORIGEM_KEYS: Record<PortalDocument["source"], string> = {
  contract: "pc.documentos.origem.contrato",
  proposal: "pc.documentos.origem.proposta",
  quote: "pc.documentos.origem.orcamento",
};

function nomeDoDocumento(doc: PortalDocument, t: Traduzir): string {
  return doc.proposalPdf ? t("pc.documentos.propostaRef", { ref: doc.proposalPdf.ref }) : doc.name;
}

function origemDoDocumento(doc: PortalDocument, t: Traduzir): string {
  if (!doc.proposalPdf) return t(ORIGEM_KEYS[doc.source]);
  const { numero } = doc.proposalPdf;
  return numero ? t("pc.documentos.propostaRef", { ref: numero }) : t(ORIGEM_KEYS.proposal);
}

// M6: resolve the storage bucket for a document. The `documents` table has no
// `bucket` column, so we infer it: absolute URLs need no signed URL; relative
// paths live in the default "documents" bucket.
function resolveDocBucket(fileUrl: string): string | null {
  if (!fileUrl) return null;
  if (/^https?:\/\//i.test(fileUrl)) return null;
  return "documents";
}

const ClientPortalDocuments = () => {
  const { toast } = useToast();
  const { t } = usePortalT();
  const { formatarData } = usePortalFormato();
  const [documents, setDocuments] = useState<PortalDocument[]>([]);
  const [loading, setLoading] = useState(true);
  // Empresa ativa do portal — ver src/contexts/PortalCompanyContext.tsx.
  const { activeOrg, isLoading: orgsLoading, isError: orgsError, hasMultiple } = usePortalCompany();

  useEffect(() => {
    let cancelled = false;

    async function load(org: PortalOrg) {
      if (!cancelled) setLoading(true);

      const allDocs: PortalDocument[] = [];

      // Colunas legadas da linha de portal DESTA empresa.
      const proposalIds = org.proposalId ? [org.proposalId] : [];
      const quoteIds    = org.quoteId    ? [org.quoteId]    : [];

      // Resolução partilhada (coluna legada + client_portal_documents) — ver
      // src/lib/portal/contractAccess.ts. Usar só `contract_id` escondia aqui os
      // anexos dos contratos concedidos por documento; o `orgScope` corta o que
      // pertence a outra empresa do grupo.
      const contractIds = await resolvePortalContractIdsForUsers(
        [{ id: org.portalUserId, contract_id: org.contractId }],
        { organizationId: org.organizationId, entityId: org.entityId },
      );
      if (cancelled) return;

      // Quotes visíveis indirectamente (via proposta ou contrato)
      const indirectQuoteIds = new Set<string>(quoteIds);
      if (proposalIds.length > 0) {
        const { data: qs } = await supabase
          .from("quotes")
          .select("id")
          .in("proposal_id", proposalIds);
        if (cancelled) return;
        (qs || []).forEach(q => indirectQuoteIds.add(q.id));
      }
      if (contractIds.length > 0) {
        const { data: cs } = await supabase
          .from("client_contracts")
          .select("quote_id")
          .in("id", contractIds)
          .not("quote_id", "is", null);
        if (cancelled) return;
        (cs || []).forEach(c => c.quote_id && indirectQuoteIds.add(c.quote_id));
      }

      // PDF gerado da proposta (proposals.document_url) — não é anexo, mantém-se à parte
      if (proposalIds.length > 0) {
        const { data: proposals } = await supabase
          .from("proposals")
          .select("id, title, proposal_number, document_url, created_at")
          .in("id", proposalIds)
          .not("document_url", "is", null);
        if (cancelled) return;

        (proposals || []).forEach(p => {
          if (p.document_url) {
            allDocs.push({
              id: `prop-${p.id}`,
              name: "",
              url: p.document_url,
              type: "PDF",
              source: "proposal",
              proposalPdf: { ref: p.proposal_number || p.title, numero: p.proposal_number || "" },
              date: p.created_at,
            });
          }
        });
      }

      // Anexos unificados via documents (RLS trata do resto)
      const docFilters: Array<{ type: PortalDocument["source"]; ids: string[] }> = [];
      if (contractIds.length > 0) docFilters.push({ type: "contract", ids: contractIds });
      if (proposalIds.length > 0) docFilters.push({ type: "proposal", ids: proposalIds });
      const allQuoteIds = Array.from(indirectQuoteIds);
      if (allQuoteIds.length > 0) docFilters.push({ type: "quote", ids: allQuoteIds });

      for (const f of docFilters) {
        const { data: docs } = await (supabase as any)
          .from("documents")
          .select("id, file_name, file_url, file_type, document_type, created_at, entity_type")
          .eq("entity_type", f.type)
          // Redundante com a RLS do portal (que já exige visible_to_client),
          // mas deixa a intenção escrita onde se lê: só anexos marcados como
          // visíveis pelo utilizador do CRM chegam ao cliente.
          .eq("visible_to_client", true)
          .in("entity_id", f.ids)
          .order("created_at", { ascending: false });
        if (cancelled) return;

        (docs || []).forEach((d: any) => {
          allDocs.push({
            id: d.id,
            name: d.file_name,
            url: d.file_url,
            bucket: resolveDocBucket(d.file_url), // M6
            type: (d.file_type || d.document_type || "").toString().toUpperCase(),
            source: f.type,
            date: d.created_at,
          });
        });
      }

      // M8: dedupe by composite key (bucket|url)
      const seen = new Set<string>();
      const deduped = allDocs.filter(d => {
        const key = `${d.bucket ?? "url"}:${d.url}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      // Sort by date desc
      deduped.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      if (cancelled) return;
      setDocuments(deduped);
      setLoading(false);
    }

    if (orgsLoading) return;
    if (!activeOrg) {
      setDocuments([]);
      setLoading(false);
      return;
    }

    void load(activeOrg);

    return () => { cancelled = true; };
  }, [activeOrg, orgsLoading]);

  return (
    <ClientPortalLayout>
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-foreground">{t("pc.documentos.titulo")}</h2>

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map(i => <Skeleton key={i} className="h-16 w-full" />)}
          </div>
        ) : orgsError ? (
          // Falha a carregar o âmbito: nunca apresentar como "não tem nada".
          <PortalOrgsErrorState />
        ) : documents.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center">
              <FolderOpen className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-muted-foreground">
                {t("pc.documentos.vazio")}
              </p>
              {hasMultiple && (
                <p className="text-xs text-muted-foreground mt-1.5">
                  {t("pc.documentos.vazioTroqueEmpresa")}
                </p>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2">
            {documents.map(doc => {
              const nome = nomeDoDocumento(doc, t);
              const handleDownload = async (e: React.MouseEvent) => {
                e.preventDefault();
                try {
                  if (doc.bucket && !/^https?:\/\//i.test(doc.url)) {
                    // Bucket privado — usar download() com auth (evita signed URL que pode falhar no portal)
                    const { data, error } = await supabase.storage.from(doc.bucket).download(doc.url);
                    if (error || !data) throw error || new Error("download failed");
                    // 03/12: se este anexo for a nota de crédito de um negócio, fica registado que o cliente a abriu
                    if (doc.source === "contract") void registarAberturaNc(doc.id);
                    const blobUrl = URL.createObjectURL(data);
                    const a = document.createElement("a");
                    a.href = blobUrl;
                    a.download = nome || t("pc.documentos.nomeOmissao");
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
                    return;
                  }
                  // URL pública completa (ex: proposals.document_url)
                  const res = await fetch(doc.url);
                  if (!res.ok) throw new Error(`HTTP ${res.status}`);
                  const blob = await res.blob();
                  const blobUrl = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = blobUrl;
                  a.download = nome || t("pc.documentos.nomeOmissao");
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
                } catch (err) {
                  console.error("download failed", err);
                  toast({ title: t("pc.documentos.erroDescarregar.titulo"), description: t("pc.documentos.erroDescarregar.descricao"), variant: "destructive" });
                }
              };
              return (
                <Card key={doc.id}>
                  <CardContent className="p-3">
                    <button
                      type="button"
                      onClick={handleDownload}
                      className="w-full flex items-center gap-3 hover:bg-muted/30 rounded p-1 transition-colors text-left"
                    >
                      <FileDown className="h-5 w-5 text-primary shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{nome}</p>
                        <p className="text-xs text-muted-foreground">
                          {origemDoDocumento(doc, t)} • {doc.type} • {formatarData(doc.date, "curto")}
                        </p>
                      </div>
                      <Button variant="ghost" size="sm" asChild>
                        <span><Download className="h-4 w-4" /></span>
                      </Button>
                    </button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </ClientPortalLayout>
  );
};

export default ClientPortalDocuments;
