import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Building2, Truck, UserRound } from "lucide-react";
import {
  clientSupplierHome,
  useClientRole,
  type ClientSupplierSurface,
  type SessionContext,
} from "@/hooks/useClientRole";
import { useTranslation } from "@/hooks/useTranslation";
import { EsperaCasa, PaginaCasa, Porta } from "@/components/entrada/Pecas";

/**
 * Context picker (Option 2). Shown only to a hybrid account — one that holds
 * both a CRM (internal) membership and a client (portal) membership on the same
 * login. The person chooses which surface to enter; the choice is stored and
 * the route guards route accordingly.
 *
 * This is a UX router, not a security boundary: the real data isolation is the
 * per-request RLS/route guards enforced by the account's actual roles. The
 * picker only decides which interface to show a user who legitimately has both.
 */
export default function ChooseAccess() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const {
    accessKind,
    loading,
    needsContextChoice,
    activeContext,
    chooseContext,
    isClientSupplier,
    clientSupplierSurface,
    chooseClientSupplierSurface,
  } = useClientRole();

  // client_supplier sem escolha guardada → mostra a escolha Cliente/Fornecedor.
  const needsSupplierChoice = isClientSupplier && clientSupplierSurface === null;

  useEffect(() => {
    if (loading) return;
    if (accessKind === "anonymous") {
      navigate("/auth", { replace: true });
      return;
    }
    // Conta do portal do fornecedor: tem uma só superfície.
    if (accessKind === "supplier_only") {
      navigate("/supplier-portal", { replace: true });
      return;
    }
    // Cliente + fornecedor: com escolha guardada vai direto; sem ela, fica aqui.
    if (accessKind === "client_supplier") {
      if (clientSupplierSurface) navigate(clientSupplierHome(clientSupplierSurface), { replace: true });
      return;
    }
    // Not a hybrid needing a choice → send them where they belong.
    if (!needsContextChoice && accessKind !== "no_profile") {
      navigate(activeContext === "portal" ? "/client-portal" : "/home", { replace: true });
    }
  }, [loading, accessKind, needsContextChoice, activeContext, clientSupplierSurface, navigate]);

  const pick = (ctx: SessionContext) => {
    chooseContext(ctx);
    navigate(ctx === "portal" ? "/client-portal" : "/home", { replace: true });
  };

  const pickSupplierSurface = (surface: ClientSupplierSurface) => {
    chooseClientSupplierSurface(surface);
    navigate(clientSupplierHome(surface), { replace: true });
  };

  if (needsSupplierChoice && !loading) {
    return (
      <PaginaCasa larga titulo={t("entrada.escolher.titulo")} texto={t("entrada.escolher.textoPortais")}>
        <div className="ent-portas">
          <Porta icone={<UserRound aria-hidden="true" />} nome={t("entrada.escolher.cliente")} texto={t("entrada.escolher.clienteTexto")} onClick={() => pickSupplierSurface("portal")} />
          <Porta icone={<Truck aria-hidden="true" />} nome={t("entrada.escolher.fornecedor")} texto={t("entrada.escolher.fornecedorTexto")} onClick={() => pickSupplierSurface("supplier")} />
        </div>
      </PaginaCasa>
    );
  }

  if (loading || (!needsContextChoice && accessKind !== "no_profile")) return <EsperaCasa />;

  if (accessKind === "no_profile") return <PaginaCasa titulo={t("entrada.escolher.semPerfil")} texto={t("entrada.escolher.semPerfilTexto")} />;

  return (
    <PaginaCasa larga titulo={t("entrada.escolher.titulo")} texto={t("entrada.escolher.textoEquipa")}>
      <div className="ent-portas">
        <Porta icone={<Building2 aria-hidden="true" />} nome={t("entrada.escolher.equipa")} texto={t("entrada.escolher.equipaTexto")} onClick={() => pick("crm")} />
        <Porta icone={<UserRound aria-hidden="true" />} nome={t("entrada.escolher.cliente")} texto={t("entrada.escolher.clienteTexto")} onClick={() => pick("portal")} />
      </div>
    </PaginaCasa>
  );
}
