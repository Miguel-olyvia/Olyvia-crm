// 4/12/2026 (Rúben: «criar uma área na equipa onde se cria e gere acessos aos técnicos de fora»). Na página Equipas de obra: cada técnico,
// a empresa (a equipa dele) e o estado do acesso. «Dar acesso» pede o e-mail e cria um link (não há e-mail a sair da Olyvia): copia-se ou
// manda-se por WhatsApp. O técnico abre-o, escolhe a password e entra só no seu dia e na sua agenda. «Tirar o acesso» fecha-lhe a porta.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy, KeyRound, Link2, MessageCircle, Search, Share2, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { EquipaObra } from "./equipasObra";
import type { Tecnico } from "./tecnicos";
import { darAcesso, linkDoAcesso, listarAcessos, mensagemParaTecnico, tirarAcesso, type AcessoTecnico, type ClienteRpc } from "./acessosTecnicos";

const dataCurta = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-PT", { day: "numeric", month: "long" }) : "");

interface Props {
  sb: ClienteRpc | null;
  org: string | null;
  empresa: string;
  tecs: readonly Tecnico[];
  equipas: readonly EquipaObra[];
  /** Para os testes: o endereço de onde sai o link. */
  origem?: string;
}

export function AcessosTecnicosFora({ sb, org, empresa, tecs, equipas, origem }: Props) {
  const [L, setL] = useState<AcessoTecnico[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null); // a pessoa com o formulário do e-mail aberto
  const [email, setEmail] = useState("");
  const [aFazer, setAFazer] = useState(false);
  const [link, setLink] = useState<{ pessoa: string; url: string } | null>(null);
  const [tirar, setTirar] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [q, setQ] = useState("");

  const ler = useCallback(async () => {
    if (!sb || !org) return;
    const r = await listarAcessos(sb, org);
    setL(r.L); setErro(r.erro);
  }, [sb, org]);
  useEffect(() => { void ler(); }, [ler]);

  const empresaDe = (id: string) => equipas.find((e) => e.ativa && e.membros.includes(id))?.nome ?? "";
  const acessoDe = (id: string) => L?.find((a) => a.pessoaId === id);
  const ordem = (id: string) => { const a = acessoDe(id); return !a ? 3 : a.estado === "ativo" ? 0 : a.estado === "pendente" ? 1 : a.estado === "tirado" ? 2 : 4; };
  const lista = useMemo(() => {
    const t = q.trim().toLowerCase();
    return [...tecs].filter((x) => !t || x.n.toLowerCase().includes(t) || empresaDe(x.id).toLowerCase().includes(t))
      .sort((a, b) => ordem(a.id) - ordem(b.id) || empresaDe(a.id).localeCompare(empresaDe(b.id), "pt") || a.n.localeCompare(b.n, "pt"));
  }, [tecs, L, q, equipas]); // eslint-disable-line react-hooks/exhaustive-deps

  const abrir = (id: string) => { setAberto(id); setEmail(acessoDe(id)?.email ?? ""); setErro(null); setLink(null); setTirar(null); };
  const criar = async (t: Tecnico) => {
    if (!sb || !org) return;
    setAFazer(true); setErro(null);
    const r = await darAcesso(sb, org, t.id, email);
    setAFazer(false);
    if (r.erro || !r.codigo) { setErro(r.erro); return; }
    setAberto(null); setCopiado(false);
    setLink({ pessoa: t.id, url: linkDoAcesso(r.codigo, origem) });
    await ler();
  };
  const confirmarTirar = async (id: string) => {
    if (!sb || !org) return;
    setAFazer(true); setErro(null);
    const e = await tirarAcesso(sb, org, id);
    setAFazer(false); setTirar(null);
    if (e) { setErro(e); return; }
    if (link?.pessoa === id) setLink(null);
    await ler();
  };
  const copiar = async (url: string) => {
    try { await navigator.clipboard.writeText(url); setCopiado(true); } catch { setCopiado(false); }
  };

  if (!sb || !org) return null;
  const comAcesso = L?.filter((a) => a.estado === "ativo").length ?? 0;
  return (
    <section aria-labelledby="t-acessos" className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-sm)] sm:p-5">
      <div>
        <h2 id="t-acessos" className="flex items-center gap-2 text-lg font-semibold"><KeyRound className="h-5 w-5 text-primary" aria-hidden="true" />Acessos dos técnicos de fora
          {L && <span className="font-normal text-muted-foreground">· {comAcesso} com acesso</span>}</h2>
        <p className="text-[15px] text-muted-foreground">Um técnico de fora entra na Olyvia só para ver o seu dia nas obras e a sua agenda. Dê-lhe acesso aqui: sai um link para lhe mandar, e ele escolhe a password.</p>
      </div>
      {erro && <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-[15px] text-destructive">{erro}</p>}
      {tecs.length > 8 && (
        <label className="relative block max-w-sm">
          <span className="sr-only">Procurar um técnico</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar pelo nome ou empresa"
            className="h-11 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-[15px]" />
        </label>
      )}
      {!L && !erro && <p role="status" className="text-[15px] text-muted-foreground">A ler os acessos…</p>}
      {L && (
        <ul className="divide-y divide-border" aria-label="Técnicos e acessos">
          {lista.map((t) => {
            const a = acessoDe(t.id), emp = empresaDe(t.id);
            const estado = !a ? "Sem acesso"
              : a.estado === "ativo" ? `Tem acesso · ${a.email}${a.ultimoAcesso ? ` · entrou a ${dataCurta(a.ultimoAcesso)}` : ""}`
              : a.estado === "pendente" ? (a.expiraEm && new Date(a.expiraEm) < new Date() ? `O link passou do prazo · ${a.email}` : `Link por abrir · ${a.email} · vale até ${dataCurta(a.expiraEm)}`)
              : a.estado === "tirado" ? "Acesso tirado"
              : `Já tem conta da empresa${a.contaPropria ? ` (${a.contaPropria})` : ""}`;
            const podeDar = !a || a.estado === "tirado";
            const temAcesso = a && (a.estado === "ativo" || a.estado === "pendente");
            return (
              <li key={t.id} className="space-y-2 py-3" aria-label={t.n}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-medium">{t.n} <span className="font-normal text-muted-foreground">· {t.sk || "sem ofício"}{emp ? ` · ${emp}` : ""}</span></p>
                    <p className={cn("text-sm", a?.estado === "ativo" ? "text-success" : "text-muted-foreground")}>{estado}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {podeDar && aberto !== t.id && <Button type="button" variant="outline" className="min-h-11" onClick={() => abrir(t.id)}><KeyRound className="mr-1.5 h-4 w-4" aria-hidden="true" />Dar acesso</Button>}
                    {temAcesso && aberto !== t.id && <Button type="button" variant="ghost" className="min-h-11" onClick={() => abrir(t.id)}><Link2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Link novo</Button>}
                    {temAcesso && tirar !== t.id && <Button type="button" variant="ghost" className="min-h-11 text-destructive hover:text-destructive" onClick={() => { setTirar(t.id); setAberto(null); }}><UserX className="mr-1.5 h-4 w-4" aria-hidden="true" />Tirar o acesso</Button>}
                  </div>
                </div>
                {aberto === t.id && (
                  <form className="flex flex-wrap items-end gap-2 rounded-xl bg-muted/40 p-3" onSubmit={(e) => { e.preventDefault(); void criar(t); }}>
                    <label className="grid min-w-[14rem] flex-1 gap-1 text-sm font-medium">E-mail do técnico (é com ele que entra)
                      <input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off"
                        className="h-11 rounded-lg border border-input bg-background px-3 text-[15px] font-normal" placeholder="nome@exemplo.pt" />
                    </label>
                    <Button type="submit" className="min-h-11" disabled={aFazer || !email.trim()}>{aFazer ? "A criar…" : "Criar o link"}</Button>
                    <Button type="button" variant="ghost" className="min-h-11" onClick={() => setAberto(null)}>Cancelar</Button>
                    {a?.estado === "ativo" && <p className="basis-full text-sm text-muted-foreground">Ele continua a entrar com a password dele. O link novo serve para entrar noutro telemóvel; o anterior deixa de valer.</p>}
                  </form>
                )}
                {tirar === t.id && (
                  <div role="alertdialog" aria-label={`Tirar o acesso de ${t.n}?`} className="flex flex-wrap items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
                    <p className="basis-full text-[15px]">Tirar o acesso de {t.n}? Deixa de entrar na Olyvia. As tarefas e as horas que registou ficam.</p>
                    <Button type="button" variant="destructive" className="min-h-11" disabled={aFazer} onClick={() => void confirmarTirar(t.id)}>Sim, tirar o acesso</Button>
                    <Button type="button" variant="ghost" className="min-h-11" onClick={() => setTirar(null)}>Não</Button>
                  </div>
                )}
                {link?.pessoa === t.id && (
                  <div role="status" className="space-y-2 rounded-xl border border-success/30 bg-success/5 p-3">
                    <p className="text-[15px]"><b className="font-medium">Link criado.</b> Mande-o ao {t.n.split(" ")[0]}. Vale 14 dias e só dá para o e-mail que escreveu.</p>
                    <p className="break-all rounded-lg bg-background px-3 py-2 font-mono text-sm" aria-label="O link do acesso">{link.url}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" className="min-h-11" onClick={() => void copiar(link.url)}>{copiado ? <Check className="mr-1.5 h-4 w-4" aria-hidden="true" /> : <Copy className="mr-1.5 h-4 w-4" aria-hidden="true" />}{copiado ? "Copiado" : "Copiar o link"}</Button>
                      <Button asChild variant="outline" className="min-h-11">
                        <a href={`https://wa.me/?text=${encodeURIComponent(mensagemParaTecnico(t.n, empresa, link.url))}`} target="_blank" rel="noreferrer"><MessageCircle className="mr-1.5 h-4 w-4" aria-hidden="true" />Mandar por WhatsApp</a>
                      </Button>
                      {typeof navigator !== "undefined" && "share" in navigator && (
                        <Button type="button" variant="ghost" className="min-h-11" onClick={() => { void navigator.share({ text: mensagemParaTecnico(t.n, empresa, link.url) }).catch(() => {}); }}><Share2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Partilhar</Button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {L && !tecs.length && <p className="text-[15px] text-muted-foreground">Ainda não há técnicos. Crie-os no Estúdio da obra (Equipa › Subcontratados) ou no RH.</p>}
    </section>
  );
}
