import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { marcarLogin } from "@/lib/monitorizacao/useRegistoNavegacao";
import { clientSupplierHome, fetchAccessKind, getClientSupplierSurface } from "@/hooks/useClientRole";
import { getSessionContext } from "@/lib/auth/sessionContext";
import { destinoDoLogin } from "@/lib/auth/destinoLogin";
import { temAcessoPortalBmg } from "@/lib/auth/portalBmg";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/useTranslation";
import { BotaoEntrada, Campo, CampoPassword, PaginaCasa } from "@/components/entrada/Pecas";
import { olharParaOCampo, useGestoDoLogin, type CampoComFoco } from "@/components/entrada/gestos";
import { palco } from "@/components/entrada/palco";
import { authLoginSchema, authSignupSchema } from "@/lib/validations";

type AuthMode = "login" | "register" | "forgot-password";

const MIN_PASSWORD_LENGTH = 8;
const AUTH_TIMEOUT_MS = 12000;

const Auth = () => {
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [rememberMe, setRememberMe] = useState(() => {
    return sessionStorage.getItem("rememberMe") === "true";
  });
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // Contagem decrescente do bloqueio: e INFORMACAO, nao uma decisao.
  //
  // Quem bloqueia e o servidor (funcao portal-login + tabela
  // auth_login_attempts, migracao 20261103010000). Este ecra limita-se a
  // repetir o que o servidor disse da ultima vez, para a pessoa saber quanto
  // falta sem ter de tentar as cegas. NAO impede o envio nem desliga o botao:
  // se o servidor entretanto libertar, ou se o bloqueio for de outra conta,
  // quem esta aqui tem de conseguir entrar.
  //
  // Guarda-se com o email a que pertence. Sem isso, falhar numa conta
  // trancava o formulario para TODAS as outras no mesmo separador -- e o
  // servidor conta as tentativas por conta, nao por browser.
  const [lockout, setLockout] = useState<{ email: string; until: number } | null>(() => {
    try {
      const val = sessionStorage.getItem("lockout");
      if (!val) return null;
      const parsed = JSON.parse(val);
      return typeof parsed?.until === "number" && typeof parsed?.email === "string" ? parsed : null;
    } catch {
      return null;
    }
  });
  const [lockoutCountdown, setLockoutCountdown] = useState(0);
  const navigate = useNavigate();
  const { toast } = useToast();
  const { t } = useTranslation();
  // A apresentação: o erro no cartão (`vez` muda a cada erro, para o cartão abanar outra vez), o campo em uso e o «já entrou».
  const [erro, setErro] = useState<{ vez: number; titulo: string; texto: string } | null>(null);
  const [campo, setCampo] = useState<CampoComFoco>(null);
  const [entrou, setEntrou] = useState(false);
  useGestoDoLogin({ aEnviar: loading, campo, aMostrar: showPassword, recuperar: mode === "forgot-password" });
  const mostrarErro = (texto: string, titulo = t("entrada.aviso.erro")) => {
    setErro((e) => ({ vez: (e?.vez ?? 0) + 1, titulo, texto }));
    palco.reagir("erro");
  };

  // Lockout countdown timer
  useEffect(() => {
    if (!lockout) return;
    const interval = setInterval(() => {
      const remaining = Math.ceil((lockout.until - Date.now()) / 1000);
      if (remaining <= 0) {
        setLockout(null);
        sessionStorage.removeItem("lockout");
        setLockoutCountdown(0);
      } else {
        setLockoutCountdown(remaining);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [lockout]);

  // Privacy decision: remember me only restores the email for the current browser session.
  // Legacy localStorage values are removed so the email is not persisted across sessions.
  useEffect(() => {
    const savedEmail = sessionStorage.getItem("savedEmail");
    if (rememberMe && savedEmail) {
      setEmail(savedEmail);
    }
    localStorage.removeItem("savedEmail");
    localStorage.removeItem("rememberMe");
  }, []);

  // Auth listener BEFORE getSession — prevents race conditions
  useEffect(() => {
    // A decisão (fornecedor, cliente, cliente+fornecedor, híbrido, CRM) está em lib/auth/destinoLogin.ts, igual à de antes; o
    // único caso novo é a conta sem perfil que é cliente do portal BMG (bmg_portal_eu) → /portal-edificio.
    const redirectByRole = async (userId: string) => {
      navigate(await destinoDoLogin(userId, {
        tipo: fetchAccessKind,
        contextoGuardado: getSessionContext,
        superficieGuardada: getClientSupplierSurface,
        inicioClienteFornecedor: clientSupplierHome,
        portalBmg: temAcessoPortalBmg,
      }));
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        redirectByRole(session.user.id);
      }
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        redirectByRole(session.user.id);
      }
    });

    return () => subscription.unsubscribe();
  }, [navigate]);

  const trimmedEmail = email.trim().toLowerCase();

  const validateForm = (): string | null => {
    if (mode === "register") {
      const result = authSignupSchema.safeParse({ fullName, email: trimmedEmail, password });
      return result.success ? null : result.error.issues[0]?.message ?? t("entrada.aviso.inesperado");
    }

    if (mode === "login") {
      const result = authLoginSchema.safeParse({ email: trimmedEmail, password });
      if (result.success) return null;
      if (result.error.issues[0]?.path[0] === "password") return t("entrada.aviso.semPassword");
      return t(trimmedEmail ? "entrada.aviso.emailMau" : "entrada.aviso.semEmail");
    }

    return null;
  };

  const withAuthTimeout = async <T,>(promise: Promise<T>, action: string): Promise<T> => {
    return Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        window.setTimeout(() => {
          reject(new Error(`${action} demorou demasiado tempo. Tente novamente dentro de instantes.`));
        }, AUTH_TIMEOUT_MS);
      }),
    ]);
  };

  const getErrorMessage = (error: unknown) => {
    const rawMessage = error instanceof Error ? error.message : "";
    const message = rawMessage.toLowerCase();

    if (
      message.includes("demorou demasiado tempo") ||
      message.includes("timeout") ||
      message.includes("network") ||
      message.includes("failed to fetch") ||
      message.includes("failed to send a request") ||
      message.includes("edge function")
    ) {
      return t("entrada.aviso.lento");
    }

    return rawMessage || t("entrada.aviso.inesperado");
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedEmail) {
      mostrarErro(t("entrada.aviso.semEmail"));
      return;
    }
    setLoading(true);
    setErro(null);

    try {
      const { error } = await withAuthTimeout(
        supabase.auth.resetPasswordForEmail(trimmedEmail, {
          redirectTo: `${window.location.origin}/reset-password`,
        }),
        "O pedido de recuperação"
      );

      if (error) throw error;

      toast({
        title: t("entrada.aviso.enviado"),
        description: t("entrada.aviso.enviadoTexto"),
      });
      setMode("login");
    } catch (error: unknown) {
      mostrarErro(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const validationError = validateForm();
    if (validationError) {
      mostrarErro(validationError);
      return;
    }

    // Nao se recusa o envio por causa da contagem local: quem decide e o
    // servidor. A contagem pode estar velha, pode ser de outra conta, e o
    // servidor pode ja ter libertado. Tenta-se sempre.

    setLoading(true);
    setErro(null);
    setEntrou(false);

    try {
      if (mode === "login") {
        // Login is brokered through the portal-login Edge Function, which
        // enforces server-side rate limiting (auth_login_attempts table)
        // before performing the actual password grant. This replaces the
        // old sessionStorage-only lockout, which was trivially bypassed by
        // clearing storage or using a private browsing tab.
        const { data: loginData, error: loginError } = await withAuthTimeout(
          supabase.functions.invoke("portal-login", {
            body: { email: trimmedEmail, password },
          }),
          "O login"
        );

        if (loginError) {
          let backendMessage: string | undefined;
          let retryAfterSeconds: number | undefined;
          try {
            const ctx: any = (loginError as any).context;
            let parsedBody: any;
            if (ctx && typeof ctx.json === "function") {
              parsedBody = await ctx.json();
            } else if (ctx && typeof ctx.text === "function") {
              const text = await ctx.text();
              try {
                parsedBody = JSON.parse(text);
              } catch {
                parsedBody = { message: text };
              }
            }
            backendMessage = parsedBody?.message || parsedBody?.error;
            retryAfterSeconds = parsedBody?.retry_after_seconds;
          } catch {
            // ignore parse errors, fall back to generic message below
          }

          if (typeof retryAfterSeconds === "number" && retryAfterSeconds > 0) {
            const until = Date.now() + retryAfterSeconds * 1000;
            const alvo = { email: email.trim().toLowerCase(), until };
            setLockout(alvo);
            sessionStorage.setItem("lockout", JSON.stringify(alvo));
            setLockoutCountdown(retryAfterSeconds);
          }

          throw new Error(backendMessage || loginError.message || "Não foi possível iniciar sessão.");
        }

        if (!loginData?.access_token || !loginData?.refresh_token) {
          throw new Error("Resposta inesperada do servidor de autenticação.");
        }

        // 4/12: cada login começa na empresa por omissão (a BMG Services, CompanyContext › empresaPorOmissao), não na da sessão anterior.
        // Antes de setSession: o SIGNED_IN que ele dispara já lê a empresa guardada.
        localStorage.removeItem("activeCompanyId");
        const { error: sessionError } = await supabase.auth.setSession({
          access_token: loginData.access_token,
          refresh_token: loginData.refresh_token,
        });
        if (sessionError) throw sessionError;
        // 14/12: a monitorização marca a primeira página como «entrou com a palavra-passe»
        marcarLogin();
        // a Olyvia abre a porta; quem muda de página continua a ser o SIGNED_IN, sem esperar por ela
        setEntrou(true);
        palco.reagir("certo");

        // Reset lockout UX state on success
        setLockout(null);
        sessionStorage.removeItem("lockout");

        // Persist only for the current browser session (more privacy than localStorage)
        if (rememberMe) {
          sessionStorage.setItem("rememberMe", "true");
          sessionStorage.setItem("savedEmail", trimmedEmail);
        } else {
          sessionStorage.removeItem("rememberMe");
          sessionStorage.removeItem("savedEmail");
        }
        // Clean any legacy localStorage values from prior versions
        localStorage.removeItem("rememberMe");
        localStorage.removeItem("savedEmail");

        toast({
          title: t("entrada.aviso.entrou"),
          description: t("entrada.aviso.entrouTexto"),
        });
      } else if (mode === "register") {
        sessionStorage.setItem("showWelcomeOrg", "true");

        const { error: signUpError } = await withAuthTimeout(
          supabase.auth.signUp({
            email: trimmedEmail,
            password,
            options: {
              emailRedirectTo: window.location.origin,
              data: {
                full_name: fullName.trim(),
              },
            },
          }),
          "O registo"
        );

        if (signUpError) {
          sessionStorage.removeItem("showWelcomeOrg");
          // Deliberately generic for the "already registered" case: confirming
          // that an email already has an account lets an attacker enumerate
          // real accounts one guess at a time. Other errors (weak password,
          // invalid format) don't reveal account existence, so they pass through.
          if (
            signUpError.message?.toLowerCase().includes("already registered") ||
            signUpError.message?.toLowerCase().includes("already been registered")
          ) {
            throw new Error("Não foi possível concluir o registo com os dados fornecidos.");
          }
          throw signUpError;
        }

        toast({
          title: t("entrada.aviso.criada"),
          description: t("entrada.aviso.criadaTexto"),
        });
      }
    } catch (error: unknown) {
      if (mode === "register") {
        sessionStorage.removeItem("showWelcomeOrg");
      }

      // O bloqueio (429 do portal-login) ja registou a contagem acima
      // and surfaces its own message via the thrown Error below.
      if (mode === "login" && lockout && Date.now() < lockout.until) {
        mostrarErro(getErrorMessage(error), t("entrada.aviso.bloqueada"));
        return;
      }

      mostrarErro(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  const escrever = { onFocus: () => setCampo("email"), onBlur: () => { setCampo(null); palco.definir({ olhar: null }); }, ...olharParaOCampo };
  const campoEmail = (
    <Campo id="email" type="email" rotulo={t("entrada.login.email")} placeholder={t("entrada.login.emailExemplo")} autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} required {...escrever} />
  );
  const bloqueado = mode === "login" && !!lockout && lockout.email === trimmedEmail && Date.now() < lockout.until;
  // bloqueada, a contagem já explica porquê: o erro só aparece também se for outro (o servidor não respondeu)
  const mensagemErro = erro && (!bloqueado || erro.texto === t("entrada.aviso.lento")) && <p key={erro.vez} role="alert" className="ent-erro"><strong>{erro.titulo}</strong>{erro.texto}</p>;
  const mudarModo = (m: AuthMode) => { setErro(null); setMode(m); };
  const familia = mode === "register" ? "registo" : mode === "forgot-password" ? "recuperar" : "login";

  return (
    <PaginaCasa titulo={t(`entrada.${familia}.titulo`)} texto={t(`entrada.${familia}.texto`)} abana={erro?.vez}>
      {mode === "forgot-password" ? (
        <form onSubmit={handleForgotPassword} className="ent-form">
          {campoEmail}
          {mensagemErro}
          <BotaoEntrada type="submit" disabled={loading}>{t(loading ? "entrada.recuperar.aEnviar" : "entrada.recuperar.enviar")}</BotaoEntrada>
          <button type="button" className="ent-ligacao" onClick={() => mudarModo("login")}>{t("entrada.recuperar.voltar")}</button>
        </form>
      ) : (
        <form onSubmit={handleSubmit} className="ent-form">
          {mode === "register" && (
            <Campo id="fullName" type="text" rotulo={t("entrada.registo.nome")} autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} required {...escrever} />
          )}
          {campoEmail}
          <CampoPassword
            id="password" rotulo={t("entrada.login.password")} autoComplete={mode === "register" ? "new-password" : "current-password"}
            mostrar={showPassword} aoMostrar={setShowPassword} aoFocar={(dentro) => setCampo(dentro ? "password" : null)}
            value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === "register" ? MIN_PASSWORD_LENGTH : undefined}
            nota={mode === "register" ? t("entrada.registo.minimo", { n: MIN_PASSWORD_LENGTH }) : undefined}
          />
          {mode === "login" && (
            <label htmlFor="rememberMe" className="ent-lembrar">
              <Checkbox id="rememberMe" checked={rememberMe} onCheckedChange={(checked) => setRememberMe(checked === true)} />
              {t("entrada.login.lembrar")}
            </label>
          )}
          {mensagemErro}
          {bloqueado && <p className="ent-erro"><strong role="alert">{t("entrada.aviso.bloqueada")}</strong>{t("entrada.login.bloqueio", { s: lockoutCountdown })}</p>}
          <BotaoEntrada type="submit" disabled={loading}>
            {mode === "register" ? t("entrada.registo.criar") : t(entrou ? "entrada.login.aAbrir" : loading ? "entrada.login.aEntrar" : "entrada.login.entrar")}
          </BotaoEntrada>
          {mode === "login" && <button type="button" className="ent-ligacao" onClick={() => mudarModo("forgot-password")}>{t("entrada.login.esqueceu")}</button>}
          {/* O registo aberto foi retirado do ecra: no login nao ha ja ligacao para criar conta, por isso este modo nao e alcancavel. */}
          {mode === "register" && <button type="button" className="ent-ligacao" onClick={() => mudarModo("login")}>{t("entrada.registo.jaTem")}</button>}
        </form>
      )}
    </PaginaCasa>
  );
};

export default Auth;
