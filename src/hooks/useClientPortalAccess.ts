import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { toast as sonnerToast } from "@/lib/toast";
import { useCompany } from "@/contexts/CompanyContext";

// Friendly mapping for backend error codes returned by create-client-portal-access
const PORTAL_ERROR_MESSAGES: Record<string, string> = {
  portal_email_is_crm_user:
    "Este email já pertence a um utilizador do CRM desta empresa. Use outro email para o acesso ao portal.",
  portal_email_used_by_other_entity:
    "Este email já está associado a outro cliente nesta organização. Use outro email para manter os acessos separados.",
  proposal_has_signed_contract:
    "Esta proposta tem um contrato já assinado. Para enviar valores alterados, crie uma nova proposta/adenda.",
};

/**
 * Tipos de documento aceites pela edge function create-client-portal-access.
 * `quote` e `direct_sale` já eram suportados no backend; faltava a união aqui.
 */
export type PortalDocumentType = "proposal" | "contract" | "quote" | "direct_sale";

/** Rótulo usado nos toasts de sucesso. Proposta/Contrato mantêm-se inalterados. */
const PORTAL_DOC_LABELS: Record<PortalDocumentType, string> = {
  proposal: "Proposta",
  contract: "Contrato",
  quote: "Orçamento",
  direct_sale: "Venda Direta",
};

interface UseClientPortalAccessOptions {
  onSuccess?: () => void;
}


export function useClientPortalAccess(options?: UseClientPortalAccessOptions) {
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { activeCompany } = useCompany();

  const generatePortalAccess = async (
    documentType: PortalDocumentType,
    documentId: string,
    forceNewPassword?: boolean
  ) => {
    if (!activeCompany) {
      toast({ title: "Erro", description: "Nenhuma organização ativa.", variant: "destructive" });
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-client-portal-access", {
        body: {
          document_type: documentType,
          document_id: documentId,
          organization_id: activeCompany.id,
          force_new_password: forceNewPassword || false,
        },
      });

      if (error) {
        // supabase.functions.invoke devolve um FunctionsHttpError genérico em status não-2xx.
        // A mensagem real do backend está no body da resposta (error.context).
        let backendMessage: string | undefined;
        try {
          const ctx: any = (error as any).context;
          if (ctx && typeof ctx.json === "function") {
            const body = await ctx.json();
            backendMessage = body?.error || body?.message;
          } else if (ctx && typeof ctx.text === "function") {
            const text = await ctx.text();
            try {
              const parsed = JSON.parse(text);
              backendMessage = parsed?.error || parsed?.message || text;
            } catch {
              backendMessage = text;
            }
          }
        } catch {
          // ignore parse errors
        }
        throw new Error(backendMessage || error.message || "Erro ao gerar acesso");
      }
      if (data?.error) throw new Error(data.error);

      // M10: copy ONLY the login URL — never put credentials in the clipboard
      // The URL is the one the function put in the email (production domain),
      // not the address of the sender's browser.
      const loginUrl: string | undefined =
        typeof data?.login_url === "string" && data.login_url ? data.login_url : undefined;
      if (loginUrl) {
        try {
          await navigator.clipboard.writeText(loginUrl);
        } catch {
          // clipboard may fail in some contexts
        }
      }

      const docLabel = PORTAL_DOC_LABELS[documentType];

      // BASE-USR-012: backend suppresses temp_password when SMTP succeeds.
      // Cases after the security fix:
      //   A) temp_password + smtp_warning=true  -> SMTP failed; show credentials for manual delivery
      //   B) smtp_warning=true, no temp_password -> SMTP failed; prompt out-of-band
      //   C) no temp_password, no smtp_warning   -> normal success (includes reopen/republish cases)
      if (data.temp_password && data.smtp_warning) {
        // Case A: SMTP failure with credentials available
        const reason = data.smtp_error_safe ? `Motivo: ${data.smtp_error_safe}\n\n` : "";
        sonnerToast.warning(`Falha no envio de email — entrega manual necessária`, {
          description: `Email: ${data.email}
Password: ${data.temp_password}

${reason}O email não foi enviado (erro SMTP). Entregue as credenciais ao cliente por um canal seguro (ex: telefone ou mensagem cifrada).

Apenas o link de login foi copiado para a área de transferência.`,
          duration: 15000,
        });
      } else if (data.smtp_warning) {
        // Case B: SMTP failure without credentials in response
        const reason = data.smtp_error_safe ? ` Motivo: ${data.smtp_error_safe}.` : "";
        sonnerToast.warning(`Falha no envio de email`, {
          description: `O email não foi enviado (erro SMTP).${reason} Contacte o cliente (${data.email ?? "email desconhecido"}) por outro canal para lhe fornecer as credenciais de acesso ao portal.`,
          duration: 12000,
        });
      } else if (data.credentials_for_manual_delivery && data.temp_password) {
        // Case D: "Reenviar credenciais". The email went out, but the operator
        // asked for the credentials so they can also hand them to the client
        // directly. The backend only returns temp_password for this explicit
        // action — see BASE-USR-012 in create-client-portal-access.
        const credentials = `Email: ${data.email}\nPassword: ${data.temp_password}`;
        sonnerToast.success("Credenciais novas emitidas", {
          description: `${credentials}\n\nO email foi enviado ao cliente. Esta password só é mostrada agora — não fica guardada em lado nenhum e não pode ser recuperada depois.`,
          duration: 60000,
          action: {
            label: "Copiar",
            onClick: () => {
              navigator.clipboard.writeText(credentials).then(
                () => sonnerToast.success("Credenciais copiadas"),
                () => sonnerToast.error("Não foi possível copiar. Copie manualmente do texto acima."),
              );
            },
          },
        });
      } else {
        // Case C: normal success
        sonnerToast.success(
          data.is_new_account ? `Conta criada e ${docLabel.toLowerCase()} enviado para o portal` : `${docLabel} enviado para o Portal Cliente`,
          {
            description: data.message || `O cliente foi notificado por email com o link de acesso ao portal.`,
            duration: 6000,
          }
        );
      }
      // The client already had portal access under a different email and the
      // backend moved the existing account instead of creating a second one.
      // Always say so: the previous address stops working from now on.
      if (data.portal_email_migrated_from) {
        sonnerToast.info("Email do acesso ao portal actualizado", {
          description: `O acesso passou de ${data.portal_email_migrated_from} para ${data.email}. O email antigo deixa de dar entrada no portal; a conta e o histórico do cliente foram mantidos.`,
          duration: 15000,
        });
      }
      // Contas de portal antigas desta ficha (ex.: email de outra pessoa da
      // casa) a que o backend retirou o acesso a este registo. Dizer sempre:
      // quem entrava com esses emails deixa de ver estes documentos.
      const revokedFrom: string[] = Array.isArray(data.portal_access_revoked_from)
        ? data.portal_access_revoked_from.filter((e: unknown): e is string => typeof e === "string" && e.length > 0)
        : [];
      if (revokedFrom.length > 0) {
        const list = revokedFrom.join(", ");
        sonnerToast.info(
          revokedFrom.length === 1 ? "Acesso ao portal retirado" : "Acessos ao portal retirados",
          {
            description: `O acesso ao portal de ${list} foi retirado desta ficha. Quem entrava com esse email deixa de ver os documentos deste cliente.`,
            duration: 15000,
          },
        );
      }

      options?.onSuccess?.();
    } catch (err: any) {
      const rawCode = (err?.message || "").trim();
      const friendly = PORTAL_ERROR_MESSAGES[rawCode] || err?.message || "Erro ao gerar acesso ao portal.";
      toast({
        title: "Erro",
        description: friendly,
        variant: "destructive",
      });
    } finally {

      setLoading(false);
    }
  };

  return { generatePortalAccess, loading };
}
