// 4/12/2026: a página do link que se manda a quem vai entrar na Olyvia (Equipas de obra › Acessos à Olyvia). Dois tipos de link:
//   · técnico de fora (tipo «tecnico_fora»): sem sessão, mostra o convite e pede uma password nova (a conta cria-se no registo normal)
//     ou, se o e-mail já tem conta, a password dele. Com a sessão certa, aceita o convite e abre o Hoje do técnico.
//   · primeira entrada (tipo «primeira_entrada», 20270135200000): a pessoa já tem conta (ex.: um supervisor de obra) e nunca entrou.
//     Escolhe a password (neg_acesso_primeira_entrada_definir), entra com ela e abre a Olyvia com o perfil que já tinha.
import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { LogOut, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import olyviaIcon from "@/assets/olyvia-icon.png";
import { aceitarConvite, definirPassword, verConvite, type ClienteRpc, type ConviteVisto } from "@/emylia/equipa/acessosTecnicos";

const MIN_PASSWORD = 8;
const sb = supabase as unknown as ClienteRpc;
const CAMPO = "h-12 w-full rounded-lg border border-input bg-background px-3 text-[15px] font-normal";

export default function AcessoTecnico() {
  const { codigo = "" } = useParams();
  const [c, setC] = useState<ConviteVisto | null>(null);
  const [erroLer, setErroLer] = useState<string | null>(null);
  const [sessaoEmail, setSessaoEmail] = useState<string | null | undefined>(undefined);
  const [modo, setModo] = useState<"criar" | "entrar">("criar");
  const [pw, setPw] = useState("");
  const [ver, setVer] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [aFazer, setAFazer] = useState(false);

  const ler = useCallback(async () => {
    setErroLer(null); setC(null);
    const r = await verConvite(sb, codigo);
    if (r.erro) { setErroLer(r.erro); return; }
    const conv = r.c ?? { estado: "invalido" as const };
    setC(conv);
    // quem já tem o acesso ativo só precisa de entrar
    if (conv.estado === "ativo" && conv.tipo !== "primeira_entrada") setModo("entrar");
  }, [codigo]);
  useEffect(() => {
    let vivo = true;
    void ler();
    void supabase.auth.getSession().then(({ data }) => { if (vivo) setSessaoEmail(data.session?.user.email?.toLowerCase() ?? null); });
    return () => { vivo = false; };
  }, [ler]);

  const abrirOlyvia = (org: string | null) => {
    if (org) localStorage.setItem("activeCompanyId", org);
    window.location.assign("/home");
  };
  const entrarNaOlyvia = async () => {
    const r = await aceitarConvite(sb, codigo);
    if (r.erro) { setErro(r.erro); setAFazer(false); return; }
    abrirOlyvia(r.org);
  };
  const mudarModo = (m: "criar" | "entrar") => { setModo(m); setErro(null); setPw(""); };

  const primeira = c?.tipo === "primeira_entrada";

  const submeter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!c?.email) return;
    setErro(null);
    if ((modo === "criar" || primeira) && pw.length < MIN_PASSWORD) { setErro(`A password tem de ter pelo menos ${MIN_PASSWORD} caracteres.`); return; }
    setAFazer(true);
    if (primeira) {
      const r = await definirPassword(sb, codigo, pw);
      if (r.erro) { setErro(r.erro); setAFazer(false); return; }
      const { error } = await supabase.auth.signInWithPassword({ email: r.email ?? c.email, password: pw });
      if (error) { setErro("A password ficou gravada, mas a entrada falhou. Entre com o seu e-mail e esta password na página de entrada."); setAFazer(false); return; }
      abrirOlyvia(r.org);
      return;
    }
    if (modo === "criar") {
      const { data, error } = await supabase.auth.signUp({ email: c.email, password: pw, options: { data: { full_name: c.nome ?? "" } } });
      if (error && !/already/i.test(error.message)) { setErro(error.message.includes("Password") ? `A password não serve: ${error.message}` : "Não foi possível criar a conta. Tente outra vez."); setAFazer(false); return; }
      if (!data?.session) {
        setAFazer(false);
        // conta nova sem sessão: a base pede a confirmação do e-mail (a de teste confirma logo; a produção não)
        if (data?.user && (data.user.identities?.length ?? 0) > 0) {
          setAviso("Enviámos-lhe um e-mail para confirmar o endereço. Confirme-o e volte a abrir este link para entrar.");
          return;
        }
        // o e-mail já tem conta: entra-se com a password dessa conta
        mudarModo("entrar");
        setErro("Este e-mail já tem conta na Olyvia. Escreva a password dessa conta.");
        return;
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email: c.email, password: pw });
      if (error) { setErro("A password não está certa."); setAFazer(false); return; }
    }
    await entrarNaOlyvia();
  };

  const sair = async () => { await supabase.auth.signOut(); setSessaoEmail(null); setErro(null); };

  const conteudo = () => {
    if (erroLer) return (
      <div role="alert" className="space-y-3">
        <p className="text-[15px]">Não foi possível abrir o link agora. Veja se tem rede e tente de novo.</p>
        <Button type="button" variant="outline" className="min-h-12 w-full" onClick={() => void ler()}><RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />Tentar de novo</Button>
      </div>
    );
    if (!c || sessaoEmail === undefined) return <p role="status" className="text-[15px] text-muted-foreground">A abrir o link…</p>;
    if (c.estado === "invalido" || c.estado === "tirado" || (primeira && c.estado === "ativo")) return <p role="alert" className="text-[15px]">Este link já não vale. Peça um novo a quem lho mandou{primeira ? ", ou entre na página de entrada com a password que escolheu" : ""}.</p>;
    if (c.estado === "expirado") return <p role="alert" className="text-[15px]">Este link passou do prazo (14 dias). Peça um novo a quem lho mandou.</p>;
    const primeiro = (c.nome ?? "").split(" ")[0];
    if (aviso) return <p role="status" className="rounded-xl bg-muted px-3 py-3 text-[15px]">{aviso}</p>;
    const pedePassword = primeira || modo === "criar";
    const alertaErro = erro && <p id="erro-acesso" role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-[15px] text-destructive">{erro}</p>;
    return (
      <>
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Olá{primeiro ? ` ${primeiro}` : ""}</h1>
          <p className="text-[15px] text-muted-foreground">
            {primeira
              ? `A sua conta da Olyvia${c.empresa ? ` na ${c.empresa}` : ""} está pronta. Escolha a sua password para entrar.`
              : `${c.empresa ? `${c.empresa} deu-lhe acesso` : "Tem acesso"} à Olyvia: vai ver as suas tarefas nas obras e a sua agenda.`}
          </p>
        </div>
        {!primeira && sessaoEmail && sessaoEmail === c.email ? (
          <div className="space-y-3">
            <p className="text-[15px]">Já está com a conta <b className="font-medium break-all">{c.email}</b>.</p>
            <Button type="button" className="min-h-12 w-full text-base" disabled={aFazer} onClick={() => { setAFazer(true); void entrarNaOlyvia(); }}>{aFazer ? "A entrar…" : "Entrar"}</Button>
            {alertaErro}
          </div>
        ) : sessaoEmail && sessaoEmail !== c.email ? (
          <div className="space-y-3">
            <p className="text-[15px]">Está com outra conta (<span className="break-all">{sessaoEmail}</span>). O link é para <b className="font-medium break-all">{c.email}</b>.</p>
            <Button type="button" variant="outline" className="min-h-12 w-full" onClick={() => void sair()}><LogOut className="mr-2 h-4 w-4" aria-hidden="true" />Sair desta conta</Button>
            {alertaErro}
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(e) => void submeter(e)} noValidate>
            <label className="grid gap-1 text-sm font-medium">O seu e-mail
              <input type="email" value={c.email ?? ""} readOnly autoComplete="username" className={`${CAMPO} bg-muted`} />
            </label>
            <div className="grid gap-1">
              <label htmlFor="pw-acesso" className="text-sm font-medium">{pedePassword ? "Escolha uma password" : "A sua password"}</label>
              <div className="relative">
                <input id="pw-acesso" type={ver ? "text" : "password"} value={pw} onChange={(e) => setPw(e.target.value)} required autoFocus
                  autoComplete={pedePassword ? "new-password" : "current-password"} aria-describedby={erro ? "erro-acesso" : pedePassword ? "dica-acesso" : undefined}
                  aria-invalid={!!erro} className={`${CAMPO} pr-24`} />
                <button type="button" onClick={() => setVer(!ver)} aria-pressed={ver}
                  className="absolute right-1 top-1/2 min-h-11 -translate-y-1/2 rounded-md px-3 text-sm font-medium text-primary">{ver ? "Esconder" : "Mostrar"}</button>
              </div>
              {pedePassword && <p id="dica-acesso" className="text-sm text-muted-foreground">Pelo menos {MIN_PASSWORD} caracteres. Da próxima vez entra com este e-mail e esta password.</p>}
            </div>
            {alertaErro}
            <Button type="submit" className="min-h-12 w-full text-base" disabled={aFazer}>{aFazer ? "A entrar…" : pedePassword ? "Guardar a password e entrar" : "Entrar"}</Button>
            {!primeira && (
              <button type="button" className="min-h-11 w-full text-[15px] font-medium text-primary underline-offset-4 hover:underline"
                onClick={() => mudarModo(modo === "criar" ? "entrar" : "criar")}>
                {modo === "criar" ? "Já tenho password" : "Ainda não tenho password"}
              </button>
            )}
          </form>
        )}
      </>
    );
  };

  return (
    <main className="flex min-h-[100dvh] items-start justify-center bg-background px-4 py-8 sm:items-center sm:py-10">
      <div className="w-full max-w-md space-y-5 sm:rounded-2xl sm:border sm:border-border sm:bg-card sm:p-6 sm:shadow-[var(--shadow-sm)]">
        <p className="flex items-center gap-2 text-sm font-semibold"><img src={olyviaIcon} alt="" className="h-7 w-7" />Olyvia</p>
        {conteudo()}
      </div>
    </main>
  );
}
