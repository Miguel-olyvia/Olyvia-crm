// 10/12/2026 (Rúben: gerir os acessos à Olyvia dentro do detalhe de cada técnico). A secção «Acesso à Olyvia» da janela do técnico
// (EditarFuncoesTecnico: o chip «Nome · ofício» do Estúdio da obra › Equipa, e a mesma janela em Equipas de obra e na área dos acessos).
// Mostra o estado (sem acesso, convite enviado, ativo, desativado), o e-mail e a função, e um próximo passo à vista para cada estado.
// Só recebe a `fonte` (estadoAcessoTecnico.FonteAcesso): as ações e as regras são as da área «Acessos à Olyvia», sem duplicar.
// Vive DENTRO do formulário da janela: por isso não tem <form> próprio e os botões são type="button".
// 10/12 (Rúben: «só a partir do email é que é possível gerar o acesso»): o acesso dá-se sempre com o e-mail da ficha (o campo E-mail, por
// cima). Sem e-mail gravado, o botão fica desligado e leva ao campo. Se o e-mail da ficha não for o de entrada, diz-se a diferença; o login
// não muda sozinho.
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, KeyRound, Link2, Loader2, Mail, MessageCircle, RefreshCw, RotateCcw, Share2, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { mensagemParaTecnico, mensagemPrimeiraEntrada } from "./acessosTecnicos";
import { diferencaDeEmail, FUNCAO_TECNICO_FORA, ROTULO_ESTADO, type EstadoDoAcesso, type FonteAcesso, type LinkDado, type ResultadoLink } from "./estadoAcessoTecnico";

const COR: Record<EstadoDoAcesso, { pilula: string; ponto: string }> = {
  sem: { pilula: "bg-muted text-muted-foreground", ponto: "bg-muted-foreground/60" },
  convite: { pilula: "bg-amber-100 text-amber-900 dark:bg-amber-900/30 dark:text-amber-200", ponto: "bg-amber-500" },
  ativo: { pilula: "bg-success/10 text-success", ponto: "bg-success" },
  desativado: { pilula: "bg-destructive/10 text-destructive", ponto: "bg-destructive" },
};

export function AcessoDoTecnico({ fonte, nome, emailFicha, emailPorGravar = false, irParaEmail }: {
  fonte: FonteAcesso; nome: string;
  /** O e-mail gravado na ficha: o único com que se dá acesso. */
  emailFicha: string;
  /** Escreveu-se outro e-mail na ficha e ainda não se gravou. */
  emailPorGravar?: boolean;
  /** Leva ao campo E-mail da ficha. */
  irParaEmail?: () => void;
}) {
  const { acesso: a } = fonte;
  const primeiro = nome.split(" ")[0] || nome;
  const [dar, setDar] = useState(false);
  const [funcao, setFuncao] = useState(""); // "" = técnico de fora (o acesso mais curto)
  const [novaFuncao, setNovaFuncao] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [aFazer, setAFazer] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [link, setLink] = useState<LinkDado | null>(null);
  const [copiado, setCopiado] = useState(false);
  const copiarRef = useRef<HTMLButtonElement>(null);
  const funcaoRef = useRef<HTMLSelectElement>(null);
  useEffect(() => { if (link) copiarRef.current?.focus(); }, [link]);
  useEffect(() => { if (dar) funcaoRef.current?.focus(); }, [dar]);

  const correr = async (f: () => Promise<ResultadoLink | { ok: true } | { ok: false; erro: string }>) => {
    setAFazer(true); setErro(null); setAviso(null);
    const r = await f();
    setAFazer(false);
    if (r.ok === false) { setErro(r.erro); return false; }
    if ("link" in r && r.link) { setCopiado(false); setLink(r.link); }
    if ("aviso" in r && r.aviso) setAviso(r.aviso);
    return true;
  };
  const email = emailFicha.trim();
  // só com o e-mail gravado na ficha (o que se escreveu e não se gravou ainda não conta)
  const podeDar = !!email && !emailPorGravar;
  const abrirDar = () => { setFuncao(""); setErro(null); setDar(true); };
  const criar = () => {
    if (!podeDar || aFazer) return;
    void correr(() => fonte.darAcesso({ email, funcaoId: funcao })).then((ok) => { if (ok) setDar(false); });
  };
  const diferenca = diferencaDeEmail(a, email);
  const copiar = async (url: string) => { try { await navigator.clipboard.writeText(url); setCopiado(true); } catch { setCopiado(false); } };
  const texto = (l: LinkDado) => (l.primeira ? mensagemPrimeiraEntrada : mensagemParaTecnico)(nome, fonte.empresa, l.url);
  const cor = COR[a.estado];
  const pendente = novaFuncao !== null && novaFuncao !== a.funcaoId ? novaFuncao : null;
  const fora = a.tipo === "fora";

  return (
    <section aria-labelledby="t-acesso-tecnico" className="space-y-3 rounded-2xl border border-border p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="t-acesso-tecnico" className="flex items-center gap-2 text-[15px] font-semibold"><KeyRound className="h-4 w-4 text-primary" aria-hidden="true" />Acesso à Olyvia</h3>
        {!fonte.aLer && (
          <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", cor.pilula)} data-estado={a.estado}>
            <span aria-hidden="true" className={cn("h-1.5 w-1.5 rounded-full", cor.ponto)} />{ROTULO_ESTADO[a.estado]}
          </span>
        )}
      </div>
      {fonte.exemplo && <p className="text-xs text-muted-foreground">Exemplo do protótipo: nada é gravado nem enviado.</p>}

      {fonte.aLer ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />A ver o acesso…</p>
      ) : fonte.erro ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <span className="min-w-0 flex-1">{fonte.erro}</span>
          <Button type="button" variant="ghost" className="min-h-11" onClick={fonte.recarregar}><RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />Tentar de novo</Button>
        </div>
      ) : (
        <>
          {/* quem é na Olyvia: o e-mail (é com ele que entra) e a função */}
          {a.estado !== "sem" && (
            <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
              <dt className="text-muted-foreground">E-mail</dt><dd className="min-w-0 break-all font-medium">{a.email || "—"}</dd>
              <dt className="text-muted-foreground">Função</dt><dd className="min-w-0 font-medium">{a.funcao || "Sem função nesta empresa"}</dd>
            </dl>
          )}
          <p className="text-sm text-muted-foreground">{a.detalhe}</p>

          {link && (
            <div role="status" className="space-y-2 rounded-xl border border-success/30 bg-success/5 p-3">
              <p className="text-sm"><b className="font-medium">Link criado.</b> Mande-o a {primeiro}. Vale 14 dias e só serve {link.primeira ? "uma vez, para escolher a password" : "para o e-mail que escreveu"}.</p>
              <p className="break-all rounded-lg bg-background px-3 py-2 font-mono text-xs" aria-label="O link do acesso">{link.url}</p>
              <div className="flex flex-wrap gap-2">
                <Button ref={copiarRef} type="button" className="min-h-11" onClick={() => void copiar(link.url)}>{copiado ? <Check className="mr-1.5 h-4 w-4" aria-hidden="true" /> : <Copy className="mr-1.5 h-4 w-4" aria-hidden="true" />}{copiado ? "Copiado" : "Copiar o link"}</Button>
                <Button asChild variant="outline" className="min-h-11">
                  <a href={`https://wa.me/?text=${encodeURIComponent(texto(link))}`} target="_blank" rel="noreferrer"><MessageCircle className="mr-1.5 h-4 w-4" aria-hidden="true" />WhatsApp</a>
                </Button>
                {typeof navigator !== "undefined" && "share" in navigator && (
                  <Button type="button" variant="ghost" className="min-h-11" onClick={() => { void navigator.share({ text: texto(link) }).catch(() => {}); }}><Share2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Partilhar</Button>
                )}
                <Button type="button" variant="ghost" className="min-h-11" onClick={() => setLink(null)}>Fechar</Button>
              </div>
            </div>
          )}

          {/* SEM ACESSO: o próximo passo é dar acesso, com o e-mail da ficha */}
          {a.estado === "sem" && !podeDar && !link && (
            <div className="space-y-3 rounded-xl bg-muted/40 p-3">
              <p className="flex items-start gap-2 text-sm"><Mail className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span id="acesso-sem-email">{emailPorGravar
                  ? `Grave a ficha primeiro. O acesso usa o e-mail gravado de ${primeiro}.`
                  : `Para dar acesso, ponha primeiro o e-mail de ${primeiro} na ficha, aqui em cima, e grave. É com ele que entra na Olyvia.`}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {irParaEmail && <Button type="button" variant="outline" className="min-h-11" onClick={irParaEmail}><Mail className="mr-1.5 h-4 w-4" aria-hidden="true" />{emailPorGravar ? "Ver o e-mail" : "Pôr o e-mail"}</Button>}
                <Button type="button" className="min-h-11" disabled aria-describedby="acesso-sem-email"><KeyRound className="mr-1.5 h-4 w-4" aria-hidden="true" />Dar acesso a {primeiro}</Button>
              </div>
            </div>
          )}
          {a.estado === "sem" && podeDar && !dar && !link && (
            <Button type="button" className="min-h-11 w-full sm:w-auto" onClick={abrirDar}><KeyRound className="mr-1.5 h-4 w-4" aria-hidden="true" />Dar acesso a {primeiro}</Button>
          )}
          {a.estado === "sem" && podeDar && dar && (
            <div role="group" aria-label={`Dar acesso a ${nome}`} className="space-y-3 rounded-xl bg-muted/40 p-3">
              <p className="text-sm">Entra com o e-mail da ficha: <b className="break-all font-medium">{email}</b></p>
              {fonte.podeDarConta && fonte.funcoes.length > 0 && (
                <label className="grid gap-1 text-sm font-medium">Função
                  <select ref={funcaoRef} value={funcao} onChange={(e) => setFuncao(e.target.value)} className="h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-[15px] font-normal">
                    <option value="">{FUNCAO_TECNICO_FORA} (só o seu dia e a agenda)</option>
                    {fonte.funcoes.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
                  </select>
                </label>
              )}
              <p className="text-sm text-muted-foreground">{funcao
                ? "Fica com a conta da empresa e esta função. Recebe o link da primeira entrada e escolhe a password."
                : "Vê só o seu dia nas obras e a sua agenda. Recebe um link e escolhe a password."}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" className="min-h-11" disabled={aFazer} onClick={criar}>{aFazer ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : <Link2 className="mr-1.5 h-4 w-4" aria-hidden="true" />}{aFazer ? "A criar…" : "Criar o acesso"}</Button>
                <Button type="button" variant="ghost" className="min-h-11" onClick={() => { setDar(false); setErro(null); }}>Cancelar</Button>
              </div>
            </div>
          )}

          {/* o e-mail da ficha não é o de entrada: não se troca o login sozinho */}
          {diferenca && (
            <div role="note" className="space-y-1 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-950 dark:text-amber-100">
              <p className="flex items-start gap-2 font-medium"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />O e-mail da ficha não é o e-mail com que entra.</p>
              <p className="break-all">Na ficha: <b className="font-medium">{diferenca.ficha}</b>. Entra com: <b className="font-medium">{diferenca.entra}</b>.</p>
              <p>{diferenca.comoResolver}</p>
            </div>
          )}

          {/* CONVITE ENVIADO: o próximo passo é (re)mandar o link */}
          {a.estado === "convite" && !link && (
            <Button type="button" className="min-h-11 w-full sm:w-auto" disabled={aFazer} onClick={() => void correr(fonte.novoLink)}>
              <Link2 className="mr-1.5 h-4 w-4" aria-hidden="true" />{a.linkPorAbrir ? "Mandar outro link" : "Link da primeira entrada"}
            </Button>
          )}

          {/* DESATIVADO: o próximo passo é reativar */}
          {a.estado === "desativado" && a.podeDesativar && (
            <Button type="button" className="min-h-11 w-full sm:w-auto" disabled={aFazer} onClick={() => void correr(fonte.reativar)}>
              <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden="true" />Reativar a conta
            </Button>
          )}

          {/* CONVITE ou ATIVO: mudar a função (conta da empresa) e, à parte, desativar ou tirar */}
          {(a.estado === "convite" || a.estado === "ativo") && (
            <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
              {a.tipo === "empresa" && a.podeMudarFuncao && fonte.funcoes.length > 0 && (
                <label className="grid min-w-0 flex-1 basis-56 gap-1 text-sm font-medium">Mudar a função
                  <select value={pendente ?? a.funcaoId ?? ""} disabled={aFazer} onChange={(e) => { setNovaFuncao(e.target.value); setErro(null); }}
                    className="h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-[15px] font-normal">
                    {!a.funcaoId && <option value="">Sem função nesta empresa</option>}
                    {a.funcaoId && !fonte.funcoes.some((f) => f.id === a.funcaoId) && <option value={a.funcaoId}>{a.funcao || "Função atual"}</option>}
                    {fonte.funcoes.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
                  </select>
                </label>
              )}
              {pendente && (
                <>
                  <Button type="button" className="min-h-11" disabled={aFazer} onClick={() => void correr(() => fonte.mudarFuncao(pendente)).then((ok) => { if (ok) setNovaFuncao(null); })}>{aFazer ? "A guardar…" : "Guardar a função"}</Button>
                  <Button type="button" variant="ghost" className="min-h-11" onClick={() => setNovaFuncao(null)}>Cancelar</Button>
                </>
              )}
              {!pendente && fora && a.estado === "ativo" && (
                <Button type="button" variant="outline" className="min-h-11" disabled={aFazer} onClick={() => void correr(fonte.novoLink)}><Link2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Link para outro telemóvel</Button>
              )}
              {!pendente && a.podeDesativar && !confirmar && (
                <Button type="button" variant="ghost" className="min-h-11 text-destructive hover:text-destructive" onClick={() => { setConfirmar(true); setErro(null); }}>
                  <UserX className="mr-1.5 h-4 w-4" aria-hidden="true" />{fora ? "Tirar o acesso" : "Desativar a conta"}
                </Button>
              )}
            </div>
          )}
          {confirmar && (a.estado === "convite" || a.estado === "ativo") && (
            <div role="group" aria-label={fora ? `Tirar o acesso de ${nome}?` : `Desativar a conta de ${nome}?`} className="flex flex-wrap items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
              <p className="basis-full text-sm">{fora ? `Tirar o acesso de ${nome}? Deixa de entrar na Olyvia.` : `Desativar a conta de ${nome}? Deixa de entrar na Olyvia, e pode reativar-se depois.`} As tarefas e as horas que registou ficam.</p>
              <Button type="button" variant="ghost" className="min-h-11" autoFocus onClick={() => setConfirmar(false)}>Não</Button>
              <Button type="button" variant="destructive" className="min-h-11" disabled={aFazer}
                onClick={() => void correr(fonte.desativar).then(() => { setConfirmar(false); setLink(null); })}>{fora ? "Sim, tirar o acesso" : "Sim, desativar"}</Button>
            </div>
          )}

          {aviso && <p role="status" className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">{aviso}</p>}
          {erro && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{erro}</p>}
          <p className="text-xs text-muted-foreground">Fica logo feito, não precisa de Gravar.</p>
        </>
      )}
    </section>
  );
}
