// 28/12/2026: a página do link que se manda a um colaborador da BMG. Escolhe a password (ou entra, se o email já tem conta) e fica com o
// botão do ponto. A conta cria-se no registo normal; quem dá o papel e liga à ficha é a base, com o código (migração 20270175000000).
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { dbBms, lerBms } from "@/hooks/bms/useOperacao";
import { useTemaEmpresa } from "@/hooks/useTemaEmpresa";
import { BotaoLigeiro, BotaoPrincipal, CARTAO, Campo, Carregando } from "@/components/bms/pecas";
import { erroDoLink, type ConvitePonto } from "@/components/bms/ponto/colaborador/regrasAcesso";
import { Predio } from "@/components/bms/Predio";
import { codigoDaLigacao } from "@/components/bms/percurso/regrasPercurso";
import { cn } from "@/lib/utils";

const TEMA = { tema: "bmg" as const, corAcento: null, modulos: { bmg_estetica: true } };
const MIN_PASSWORD = 8;

export default function EntrarNoPonto() {
  const codigo = codigoDaLigacao(useLocation().hash);
  return <Pagina key={codigo ?? "sem"} codigo={codigo} />;
}

function Pagina({ codigo }: { codigo: string | null }) {
  useTemaEmpresa(TEMA);
  const [c, setC] = useState<ConvitePonto | null>(codigo ? null : { estado: "invalido" }), [falhou, setFalhou] = useState(false), [sessao, setSessao] = useState<string | null | undefined>(undefined);
  const [modo, setModo] = useState<"criar" | "entrar">("criar"), [pw, setPw] = useState(""), [ver, setVer] = useState(false), [erro, setErro] = useState<string | null>(null), [aviso, setAviso] = useState<string | null>(null), [aFazer, setAFazer] = useState(false);

  const ler = useCallback(async () => {
    if (!codigo) return;
    setFalhou(false);
    try {
      const r = await lerBms<ConvitePonto>(dbBms.rpc("bmg_beta_ponto_acesso_ver", { p_codigo: codigo }));
      setC(r);
    } catch { setFalhou(true); }
  }, [codigo]);
  useEffect(() => {
    let vivo = true;
    void ler();
    supabase.auth.getSession().then(({ data }) => { if (vivo) setSessao(data.session?.user.email?.toLowerCase() ?? null); }, () => { if (vivo) setSessao(null); });
    return () => { vivo = false; };
  }, [ler]);
  useEffect(() => {
    const antes = document.title, novas = [["robots", "noindex, nofollow"], ["referrer", "no-referrer"]].map(([n, x]) => Object.assign(document.createElement("meta"), { name: n, content: x }));
    document.title = "Marcar o ponto"; document.head.append(...novas);
    return () => { document.title = antes; novas.forEach((m) => m.remove()); };
  }, []);

  async function aceitar() {
    const r = await lerBms<{ organization_id: string }>(dbBms.rpc("bmg_beta_ponto_acesso_aceitar", { p_codigo: codigo }));
    localStorage.setItem("activeCompanyId", r.organization_id);
    window.location.assign("/bmg/ponto");
  }
  /** Faz e, se falhar, diz porquê. Quando corre bem muda-se de página: o botão fica ocupado até lá. */
  async function tentar(f: () => Promise<string | void>) {
    if (aFazer) return;
    setAFazer(true); setErro(null);
    try { const m = await f(); if (m) { setErro(m); setAFazer(false); } } catch (e) { setErro(erroDoLink(e)); setAFazer(false); }
  }
  const submeter = (e: FormEvent) => {
    e.preventDefault();
    const email = c?.email;
    if (!email) return;
    if (modo === "criar" && pw.length < MIN_PASSWORD) return setErro(`A password tem de ter pelo menos ${MIN_PASSWORD} letras ou números.`);
    void tentar(async () => {
      if (modo === "entrar") {
        const { error } = await supabase.auth.signInWithPassword({ email, password: pw });
        if (error) return /invalid/i.test(error.message) ? "A password não está certa." : erroDoLink(error);
        return aceitar();
      }
      const { data, error } = await supabase.auth.signUp({ email, password: pw, options: { data: { full_name: c?.nome ?? "" } } });
      if (error && !/already/i.test(error.message)) return /password/i.test(error.message) ? "Essa password é fácil de adivinhar. Escolhe outra." : erroDoLink(error);
      if (data?.session) return aceitar();
      if (data?.user && (data.user.identities?.length ?? 0) > 0) { setAviso("Mandámos-te um email para confirmar o endereço. Confirma-o e volta a abrir este link."); setAFazer(false); return; }
      setModo("entrar"); setPw("");
      return "Este email já tem conta na Olyvia. Escreve a password dessa conta.";
    });
  };

  const primeiro = c?.nome?.trim() ?? "", alerta = erro ? <p id="ep-erro" role="alert" className="text-[15px] font-semibold text-destructive">{erro}</p> : null;
  let corpo: ReactNode;
  if (falhou) corpo = <Aviso titulo="Não deu para abrir o link" texto="Vê se tens rede e tenta outra vez."><BotaoPrincipal type="button" onClick={() => void ler()}>Tentar outra vez</BotaoPrincipal></Aviso>;
  else if (!c || sessao === undefined) corpo = <Carregando texto="A abrir o link…" />;
  else if (c.estado === "ativo") corpo = <Aviso titulo="Já tens a tua conta" texto="Entra com o teu email e a password que escolheste."><BotaoPrincipal type="button" onClick={() => window.location.assign(sessao ? "/bmg/ponto" : "/auth")}>Abrir o ponto</BotaoPrincipal></Aviso>;
  else if (c.estado === "expirado") corpo = <Aviso titulo="Este link passou do prazo" texto="Pede um novo à empresa." />;
  else if (c.estado === "invalido" || c.estado === "tirado") corpo = <Aviso titulo="Este link já não vale" texto="Pede um novo à empresa." />;
  else if (aviso) corpo = <Aviso titulo="Falta um passo" texto={aviso} />;
  else corpo = (
    <div className={cn(CARTAO, "bms-entra space-y-5 p-6 sm:p-8")}>
      <div>
        <h1 className="text-balance text-3xl font-bold">Olá{primeiro ? `, ${primeiro}` : ""}</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">Aqui marcas o ponto{c.empresa ? ` da ${c.empresa}` : ""}: um botão para a entrada e para a saída. {sessao ? "" : modo === "criar" ? "Falta só escolheres a tua password." : "Entra com a tua password."}</p>
      </div>
      {sessao && sessao === c.email ? (
        <><BotaoPrincipal type="button" disabled={aFazer} className="h-14 w-full text-base" onClick={() => void tentar(aceitar)}>{aFazer ? "A entrar…" : "Entrar"}</BotaoPrincipal>{alerta}</>
      ) : sessao ? (
        <><p className="text-[15px]">Estás com outra conta (<b className="break-all">{sessao}</b>). Este link é para <b className="break-all">{c.email}</b>.</p>
          <BotaoPrincipal type="button" disabled={aFazer} className="h-14 w-full text-base" onClick={() => void tentar(async () => { const { error } = await supabase.auth.signOut({ scope: "local" }); if (error) throw error; setSessao(null); setAFazer(false); })}>Sair dessa conta</BotaoPrincipal>{alerta}</>
      ) : (
        <form onSubmit={submeter} noValidate className="space-y-5">
          <Campo id="ep-email" rotulo="O teu email"><Input id="ep-email" type="email" readOnly value={c.email ?? ""} autoComplete="username" className="h-12 bg-muted" /></Campo>
          <Campo id="ep-pw" rotulo={modo === "criar" ? "Escolhe uma password" : "A tua password"} ajuda={modo === "criar" ? `Pelo menos ${MIN_PASSWORD} letras ou números.` : undefined}>
            <div className="relative">
              <Input id="ep-pw" type={ver ? "text" : "password"} value={pw} onChange={(e) => { setPw(e.target.value); setErro(null); }} autoComplete={modo === "criar" ? "new-password" : "current-password"} aria-invalid={!!erro} aria-describedby={erro ? "ep-erro" : undefined} className="h-12 pr-28" />
              <button type="button" aria-pressed={ver} onClick={() => setVer(!ver)} className="absolute right-1 top-1/2 h-11 -translate-y-1/2 rounded-full px-4 text-sm font-bold text-primary">{ver ? "Esconder" : "Mostrar"}</button>
            </div>
          </Campo>
          {alerta}
          <BotaoPrincipal type="submit" disabled={aFazer || !pw} className="h-14 w-full text-base">{aFazer ? "A entrar…" : modo === "criar" ? "Guardar e entrar" : "Entrar"}</BotaoPrincipal>
          <div className="flex justify-center"><BotaoLigeiro type="button" disabled={aFazer} onClick={() => { setModo(modo === "criar" ? "entrar" : "criar"); setPw(""); setErro(null); }}>{modo === "criar" ? "Já tenho password" : "Ainda não tenho password"}</BotaoLigeiro></div>
        </form>
      )}
    </div>
  );
  return (
    <main className="bms-pagina grid min-h-[100dvh] place-items-center bg-background px-4 py-10 text-foreground">
      <div className="w-full max-w-md">{corpo}</div>
    </main>
  );
}

function Aviso({ titulo, texto, children }: { titulo: string; texto: string; children?: ReactNode }) {
  return (
    <div className="space-y-3 text-center">
      <Predio semente="aviso" humor="dorme" className="mx-auto h-28" />
      <h1 className="text-balance text-2xl font-bold">{titulo}</h1>
      <p className="text-muted-foreground">{texto}</p>
      {children}
    </div>
  );
}
