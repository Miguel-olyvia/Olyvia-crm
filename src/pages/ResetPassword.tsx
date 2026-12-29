import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/useTranslation";
import { BotaoEntrada, CampoPassword, EsperaCasa, PaginaCasa } from "@/components/entrada/Pecas";
import { useGestoDoLogin, type CampoComFoco } from "@/components/entrada/gestos";
import { palco } from "@/components/entrada/palco";
import { passwordResetSchema } from "@/lib/validations";
import { fetchAccessKind } from "@/hooks/useClientRole";
import { spMarkPasswordChanged } from "@/lib/supplierPortal/spRpc";

const MIN_PASSWORD_LENGTH = 8;

// Link enviado pela edge function create-supplier-portal-access:
// /reset-password?token_hash=<hash>&type=recovery (ou invite).
function readTokenHashParams(): { tokenHash: string } | null {
  const params = new URLSearchParams(window.location.search);
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  if (!tokenHash || (type !== "recovery" && type !== "invite")) return null;
  return { tokenHash };
}

// O token é de uso único. Em desenvolvimento o StrictMode corre o efeito duas
// vezes: a 2.ª verificação falharia e mostraria "Link inválido". Partilha-se a
// mesma promessa por token_hash.
const tokenVerifications = new Map<string, Promise<boolean>>();
function verifyTokenHashOnce(tokenHash: string): Promise<boolean> {
  let pending = tokenVerifications.get(tokenHash);
  if (!pending) {
    pending = supabase.auth
      .verifyOtp({ token_hash: tokenHash, type: "recovery" })
      .then(({ data, error }) => !error && !!data?.session)
      .catch(() => false);
    tokenVerifications.set(tokenHash, pending);
  }
  return pending;
}

const ResetPassword = () => {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isRecovery, setIsRecovery] = useState(false);
  // Link do convite/reposição com token_hash (portal do fornecedor): enquanto
  // o verifyOtp corre mostra-se um carregamento em vez de "Link inválido".
  const [verifyingToken, setVerifyingToken] = useState(() => readTokenHashParams() !== null);
  // Link com token_hash aberto num browser com outra sessão: confirmar antes.
  const [sessionConflict, setSessionConflict] = useState<{ tokenHash: string; email: string } | null>(null);
  const navigate = useNavigate();
  const { toast } = useToast();
  const { t } = useTranslation();
  const [erro, setErro] = useState<{ vez: number; texto: string } | null>(null);
  const [campo, setCampo] = useState<CampoComFoco>(null);
  useGestoDoLogin({ aEnviar: loading, campo, aMostrar: showPassword, recuperar: false });
  const mostrarErro = (texto: string) => {
    setErro((e) => ({ vez: (e?.vez ?? 0) + 1, texto }));
    palco.reagir("erro");
  };

  const runTokenVerification = useCallback((tokenHash: string, isCancelled: () => boolean) => {
    void verifyTokenHashOnce(tokenHash).then((ok) => {
      // O token é de uso único: limpa-se o URL para um refresh não o reenviar.
      window.history.replaceState(window.history.state, "", window.location.pathname);
      if (isCancelled()) return;
      if (ok) setIsRecovery(true);
      setVerifyingToken(false);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setIsRecovery(true);
      }
    });

    // Check if already in a recovery session (hash fragment contains type=recovery)
    const hash = window.location.hash;
    if (hash.includes("type=recovery")) {
      setIsRecovery(true);
    }

    // ?token_hash=…&type=recovery|invite (contrato F3.1, 1.2 passo 3). O
    // cliente usa PKCE e não trata este formato sozinho: verifica-se aqui.
    // Se já houver uma sessão neste browser, o verifyOtp substitui-a: pede-se
    // confirmação antes (não se sabe de quem é o link sem o consumir).
    const tokenParams = readTokenHashParams();
    if (tokenParams) {
      const { tokenHash } = tokenParams;
      if (tokenVerifications.has(tokenHash)) {
        // Já confirmado/em curso (2.ª passagem do StrictMode): só aguardar.
        runTokenVerification(tokenHash, () => cancelled);
      } else {
        void supabase.auth.getSession().then(({ data: { session } }) => {
          if (cancelled) return;
          if (session?.user) {
            setSessionConflict({ tokenHash, email: session.user.email ?? "" });
            setVerifyingToken(false);
            return;
          }
          runTokenVerification(tokenHash, () => cancelled);
        });
      }
    }

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [runTokenVerification]);

  const handleConfirmSessionSwitch = async () => {
    if (!sessionConflict) return;
    const { tokenHash } = sessionConflict;
    setSessionConflict(null);
    setVerifyingToken(true);
    // Só esta aba/browser: as outras sessões do utilizador ficam intactas.
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    runTokenVerification(tokenHash, () => false);
  };

  const handleCancelSessionSwitch = () => {
    setSessionConflict(null);
    navigate("/", { replace: true });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const validation = passwordResetSchema.safeParse({ password, confirmPassword });
    if (!validation.success) {
      const campoMau = validation.error.issues[0]?.path[0];
      mostrarErro(campoMau === "confirmPassword" ? t("entrada.nova.diferentes") : campoMau === "password" ? t("entrada.nova.curta", { n: MIN_PASSWORD_LENGTH }) : t("entrada.aviso.inesperado"));
      return;
    }

    setLoading(true);
    setErro(null);

    try {
      const { data: updated, error } = await supabase.auth.updateUser({ password });

      if (error) throw error;
      palco.reagir("certo");

      toast({
        title: t("entrada.nova.feito"),
        description: t("entrada.nova.feitoTexto"),
      });

      // Encaminhar pelo tipo de conta (contrato F3.1, 1.2 passo 4). Se a
      // classificação falhar, segue para /home como antes (os guards
      // reencaminham a partir daí).
      let kind: Awaited<ReturnType<typeof fetchAccessKind>> | null = null;
      try {
        kind = await fetchAccessKind(updated?.user?.id ?? null);
      } catch {
        kind = null;
      }

      if (kind === "supplier_only") {
        try {
          await spMarkPasswordChanged();
        } catch {
          // Ignorado de propósito (contrato 2.3): o portal volta a pedir a
          // password no primeiro acesso se a marca não ficar gravada.
        }
        navigate("/supplier-portal");
        return;
      }
      if (kind === "client_only") {
        navigate("/client-portal");
        return;
      }

      navigate("/home");
    } catch (error: any) {
      mostrarErro(error.message);
    } finally {
      setLoading(false);
    }
  };

  if (sessionConflict) {
    return (
      <PaginaCasa titulo={t("entrada.nova.sessao")} texto={t("entrada.nova.sessaoTexto", { email: sessionConflict.email || t("entrada.nova.outraConta") })}>
        <div className="ent-form">
          <BotaoEntrada onClick={() => void handleConfirmSessionSwitch()}>{t("entrada.nova.continuar")}</BotaoEntrada>
          <button type="button" className="ent-ligacao" onClick={handleCancelSessionSwitch}>{t("entrada.nova.cancelar")}</button>
        </div>
      </PaginaCasa>
    );
  }

  if (!isRecovery && verifyingToken) return <EsperaCasa texto={t("entrada.nova.aValidar")} />;

  if (!isRecovery) {
    return (
      <PaginaCasa titulo={t("entrada.nova.invalido")} texto={t("entrada.nova.invalidoTexto")}>
        <div className="ent-form"><BotaoEntrada onClick={() => navigate("/auth")}>{t("entrada.recuperar.voltar")}</BotaoEntrada></div>
      </PaginaCasa>
    );
  }

  const comum = { autoComplete: "new-password", required: true, minLength: MIN_PASSWORD_LENGTH, mostrar: showPassword, aoFocar: (dentro: boolean) => setCampo(dentro ? "password" : null) };
  return (
    <PaginaCasa titulo={t("entrada.nova.titulo")} texto={t("entrada.nova.texto")} abana={erro?.vez}>
      <form onSubmit={handleSubmit} className="ent-form">
        <CampoPassword id="password" rotulo={t("entrada.nova.titulo")} nota={t("entrada.registo.minimo", { n: MIN_PASSWORD_LENGTH })} aoMostrar={setShowPassword} value={password} onChange={(e) => setPassword(e.target.value)} {...comum} />
        <CampoPassword id="confirmPassword" rotulo={t("entrada.nova.confirmar")} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} {...comum} />
        {erro && <p key={erro.vez} role="alert" className="ent-erro"><strong>{t("entrada.aviso.erro")}</strong>{erro.texto}</p>}
        <BotaoEntrada type="submit" disabled={loading}>{t(loading ? "entrada.nova.aGuardar" : "entrada.nova.guardar")}</BotaoEntrada>
      </form>
    </PaginaCasa>
  );
};

export default ResetPassword;
