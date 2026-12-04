// 4/12/2026: a página do link que o gestor manda a um técnico de fora (Equipas de obra › Acessos dos técnicos de fora). Sem sessão: mostra
// o convite (nome, empresa, e-mail) e pede uma password nova (a conta cria-se no registo normal) ou, se o e-mail já tem conta, a password
// dele. Com a sessão certa, aceita o convite (neg_acesso_tecnico_aceitar) e abre o Hoje do técnico.
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { HardHat, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { aceitarConvite, verConvite, type ClienteRpc, type ConviteVisto } from "@/emylia/equipa/acessosTecnicos";

const MIN_PASSWORD = 8;
const sb = supabase as unknown as ClienteRpc;

export default function AcessoTecnico() {
  const { codigo = "" } = useParams();
  const [c, setC] = useState<ConviteVisto | null>(null);
  const [sessaoEmail, setSessaoEmail] = useState<string | null | undefined>(undefined);
  const [modo, setModo] = useState<"criar" | "entrar">("criar");
  const [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aFazer, setAFazer] = useState(false);

  useEffect(() => {
    let vivo = true;
    void verConvite(sb, codigo).then((r) => { if (vivo) { setC(r.c ?? { estado: "invalido" }); if (r.erro) setErro(r.erro); } });
    void supabase.auth.getSession().then(({ data }) => { if (vivo) setSessaoEmail(data.session?.user.email?.toLowerCase() ?? null); });
    return () => { vivo = false; };
  }, [codigo]);

  const entrarNaOlyvia = async () => {
    const r = await aceitarConvite(sb, codigo);
    if (r.erro) { setErro(r.erro); setAFazer(false); return; }
    if (r.org) localStorage.setItem("activeCompanyId", r.org);
    window.location.assign("/home");
  };

  const submeter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!c?.email) return;
    setErro(null);
    if (modo === "criar") {
      if (pw.length < MIN_PASSWORD) { setErro(`A password tem de ter pelo menos ${MIN_PASSWORD} caracteres.`); return; }
      if (pw !== pw2) { setErro("As duas passwords não são iguais."); return; }
    }
    setAFazer(true);
    if (modo === "criar") {
      const { data, error } = await supabase.auth.signUp({ email: c.email, password: pw, options: { data: { full_name: c.nome ?? "" } } });
      if (error && !/already/i.test(error.message)) { setErro(error.message.includes("Password") ? `A password não serve: ${error.message}` : "Não foi possível criar a conta. Tente outra vez."); setAFazer(false); return; }
      if (!data?.session) {
        setAFazer(false);
        // conta nova sem sessão: a base pede a confirmação do e-mail (a de teste confirma logo; a produção não)
        if (data?.user && (data.user.identities?.length ?? 0) > 0) {
          setErro("Enviámos-lhe um e-mail para confirmar o endereço. Confirme-o e volte a abrir este link para entrar.");
          return;
        }
        // o e-mail já tem conta: entra-se com a password dessa conta
        setModo("entrar"); setPw2("");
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
    if (!c || sessaoEmail === undefined) return <p role="status" className="text-[15px] text-muted-foreground">A abrir o convite…</p>;
    if (c.estado === "invalido" || c.estado === "tirado") return <p role="alert" className="text-[15px]">Este link já não vale. Peça um novo a quem lho mandou.</p>;
    if (c.estado === "expirado") return <p role="alert" className="text-[15px]">Este link passou do prazo (14 dias). Peça um novo a quem lho mandou.</p>;
    const primeiro = (c.nome ?? "").split(" ")[0];
    return (
      <>
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Olá{primeiro ? ` ${primeiro}` : ""}</h1>
          <p className="text-[15px] text-muted-foreground">{c.empresa ? `A ${c.empresa} deu-lhe acesso` : "Tem acesso"} à Olyvia: vai ver as suas tarefas nas obras e a sua agenda.</p>
        </div>
        {sessaoEmail && sessaoEmail === c.email ? (
          <div className="space-y-3">
            <p className="text-[15px]">Já está com a conta <b className="font-medium">{c.email}</b>.</p>
            <Button type="button" className="min-h-12 w-full text-base" disabled={aFazer} onClick={() => { setAFazer(true); void entrarNaOlyvia(); }}>{aFazer ? "A entrar…" : "Entrar"}</Button>
          </div>
        ) : sessaoEmail ? (
          <div className="space-y-3">
            <p className="text-[15px]">Está com outra conta ({sessaoEmail}). O convite é para <b className="font-medium">{c.email}</b>.</p>
            <Button type="button" variant="outline" className="min-h-12 w-full" onClick={() => void sair()}><LogOut className="mr-2 h-4 w-4" aria-hidden="true" />Sair desta conta</Button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(e) => void submeter(e)}>
            <label className="grid gap-1 text-sm font-medium">O seu e-mail
              <input type="email" value={c.email ?? ""} readOnly autoComplete="username" className="h-12 rounded-lg border border-input bg-muted px-3 text-[15px] font-normal" />
            </label>
            <label className="grid gap-1 text-sm font-medium">{modo === "criar" ? "Escolha uma password" : "A sua password"}
              <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required autoFocus
                autoComplete={modo === "criar" ? "new-password" : "current-password"} minLength={modo === "criar" ? MIN_PASSWORD : undefined}
                className="h-12 rounded-lg border border-input bg-background px-3 text-[15px] font-normal" />
            </label>
            {modo === "criar" && (
              <label className="grid gap-1 text-sm font-medium">Repita a password
                <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required autoComplete="new-password"
                  className="h-12 rounded-lg border border-input bg-background px-3 text-[15px] font-normal" />
              </label>
            )}
            {modo === "criar" && <p className="text-sm text-muted-foreground">Pelo menos {MIN_PASSWORD} caracteres. Da próxima vez entra com este e-mail e esta password.</p>}
            <Button type="submit" className="min-h-12 w-full text-base" disabled={aFazer}>{aFazer ? "A entrar…" : modo === "criar" ? "Criar a password e entrar" : "Entrar"}</Button>
            <button type="button" className="min-h-11 w-full text-[15px] font-medium text-primary underline-offset-4 hover:underline"
              onClick={() => { setModo(modo === "criar" ? "entrar" : "criar"); setErro(null); setPw(""); setPw2(""); }}>
              {modo === "criar" ? "Já tenho password" : "Ainda não tenho password"}
            </button>
          </form>
        )}
      </>
    );
  };

  return (
    <main className="flex min-h-[100dvh] items-start justify-center bg-background px-4 py-10 sm:items-center">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-sm)]">
        <p className="flex items-center gap-2 text-sm font-semibold text-primary"><HardHat className="h-5 w-5" aria-hidden="true" />Olyvia · Obras</p>
        {conteudo()}
        {erro && <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-[15px] text-destructive">{erro}</p>}
      </div>
    </main>
  );
}
