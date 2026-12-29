// 4/12/2026 (Rúben: «criar uma área na equipa onde se cria e gere acessos aos técnicos de fora»; depois «valida porque não temos a tab
// de equipas pronta a criar acessos à plataforma; devemos já criar o acesso do Rui para ele supervisionar esta obra»).
// Na página Equipas de obra (#acessos; o separador Equipa do Estúdio da obra tem um botão para aqui). Três grupos:
//   · «Dar acesso a um técnico de fora»: escolhe-se o técnico e o e-mail; sai um link (não há e-mail a sair da Olyvia) que se copia
//     ou manda por WhatsApp. O técnico escolhe a password e entra só no seu dia e na sua agenda.
//   · «Têm conta e nunca entraram» (ex.: o Rui, supervisor de obra): o link da primeira entrada (20270135910000). A pessoa escolhe a
//     password e entra com o perfil que já tem.
//   · os técnicos de fora com acesso (mandar outro link, tirar) e, recolhidos, os que já entram com a conta da empresa.
// 9/12 (Rúben: «falta poder gerir os acessos e criar acessos»). Com `contas` (useContasDaEquipa): ao dar acesso escolhe-se a FUNÇÃO (técnico
// de fora, ou uma função da empresa: cria a conta, liga-a à ficha do RH e sai logo o link da primeira entrada); em cada conta da empresa
// muda-se a função, desativa-se e reativa-se; as contas desativadas ficam à parte, com «Reativar».
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTextosDeServicos } from "@/contexts/TextosDeServicosContext";
import { Check, Copy, KeyRound, Link2, MessageCircle, Pencil, RefreshCw, RotateCcw, Share2, ShieldCheck, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { EquipaObra } from "./equipasObra";
import type { ContaDaEquipa, GestaoContas } from "./contasEquipa";
import type { Tecnico } from "./tecnicos";
import {
  darAcesso, darPrimeiraEntrada, linkDoAcesso, listarAcessos, mensagemParaTecnico, mensagemPrimeiraEntrada, tirarAcesso,
  type AcessoTecnico, type ClienteRpc,
} from "./acessosTecnicos";

const dataCurta = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-PT", { day: "numeric", month: "long" }) : "");
const passou = (iso: string | null) => !!iso && new Date(iso) < new Date();

interface Props {
  sb: ClienteRpc | null;
  org: string | null;
  empresa: string;
  tecs: readonly Tecnico[];
  equipas: readonly EquipaObra[];
  /** Para os testes: o endereço de onde sai o link. */
  origem?: string;
  /** 4/12: na área dos acessos (Utilizadores e perfis): abre o perfil e as permissões de quem tem conta da empresa. */
  aoVerPerfil?: (a: AcessoTecnico) => void;
  /** 4/12: abre a ficha do técnico (nome e ofícios). */
  aoEditarTecnico?: (pessoaId: string) => void;
  /** 9/12: as contas da empresa (dar conta com função, mudar a função, desativar, reativar). Sem isto, só os links. */
  contas?: GestaoContas | null;
}

type Link = { pessoa: string; nome: string; url: string; primeira: boolean };

export function AcessosTecnicosFora({ sb, org, empresa, tecs, equipas, origem, aoVerPerfil, aoEditarTecnico, contas }: Props) {
  const deServicos = useTextosDeServicos();
  const [L, setL] = useState<AcessoTecnico[] | null>(null);
  const [erroLer, setErroLer] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState<{ pessoa: string | null; t: string } | null>(null);
  const [quem, setQuem] = useState("");
  const [email, setEmail] = useState("");
  const [outro, setOutro] = useState<string | null>(null); // «Mandar outro link» aberto para esta pessoa (técnico de fora)
  const [aFazer, setAFazer] = useState(false);
  const [link, setLink] = useState<Link | null>(null);
  const [tirar, setTirar] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [funcao, setFuncao] = useState(""); // "" = técnico de fora; senão o id da função da empresa
  const [novaFuncao, setNovaFuncao] = useState<{ pessoa: string; id: string } | null>(null);
  const [desativar, setDesativar] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const copiarRef = useRef<HTMLButtonElement>(null);

  const ler = useCallback(async () => {
    if (!sb || !org) return;
    const r = await listarAcessos(sb, org);
    if (r.erro) { setErroLer(r.erro); return; }
    setErroLer(null); setL(r.L);
  }, [sb, org]);
  useEffect(() => { void ler(); }, [ler]);
  useEffect(() => { if (link) copiarRef.current?.focus(); }, [link]);
  // vindo do Estúdio da obra («Acessos à Olyvia» → /equipas-obra#acessos): a página abre aqui
  const veio = useRef(false);
  useEffect(() => {
    if (!L || veio.current || typeof window === "undefined" || window.location.hash !== "#acessos") return;
    veio.current = true;
    document.getElementById("acessos")?.scrollIntoView?.({ block: "start" });
  }, [L]);

  const tec = (id: string) => tecs.find((t) => t.id === id);
  // sem a migração 20270135910000 a base não manda o nome: fica o do técnico ou, para os outros, o e-mail
  const nomeDe = (a: AcessoTecnico) => a.nome || tec(a.pessoaId)?.n || a.email || "Sem nome";
  const empresaDe = (id: string) => equipas.find((e) => e.ativa && e.membros.includes(id))?.nome ?? "";
  const oficio = (id: string) => { const t = tec(id); const e = empresaDe(id); return [t?.sk, e].filter(Boolean).join(" · "); };

  const grupos = useMemo(() => {
    const desligada = (a: AcessoTecnico) => a.tipo !== "tecnico_fora" && contas?.contaPorEmail(a.email)?.ativa === false;
    const desativadas = (L ?? []).filter(desligada);
    const A = (L ?? []).filter((a) => !desligada(a));
    const porNome = (a: AcessoTecnico, b: AcessoTecnico) => nomeDe(a).localeCompare(nomeDe(b), "pt");
    // quem tem conta e nunca entrou (ou tem o link da primeira entrada por abrir)
    const nunca = A.filter((a) => !a.ultimoAcesso && (a.tipo === "conta" || (a.tipo === "primeira_entrada" && a.estado !== "ativo"))).sort(porNome);
    const fora = A.filter((a) => a.tipo === "tecnico_fora" && a.estado !== "conta").sort((a, b) =>
      (a.estado === "tirado" ? 1 : 0) - (b.estado === "tirado" ? 1 : 0) || porNome(a, b));
    const entram = A.filter((a) => !nunca.includes(a) && !fora.includes(a)).sort(porNome);
    // os técnicos que ainda podem receber um acesso de técnico de fora: sem conta e sem acesso em curso
    const livres = tecs.filter((t) => { const a = A.find((x) => x.pessoaId === t.id); return !a || (a.tipo === "tecnico_fora" && a.estado === "tirado"); })
      .slice().sort((a, b) => a.n.localeCompare(b.n, "pt"));
    return { nunca, fora, entram, livres, desativadas: desativadas.sort(porNome) };
  }, [L, tecs, equipas, contas]); // eslint-disable-line react-hooks/exhaustive-deps

  const mostrar = (pessoa: string, nome: string, codigo: string, primeira: boolean) => {
    setCopiado(false);
    setLink({ pessoa, nome, url: linkDoAcesso(codigo, origem), primeira });
  };
  const criarFora = async (pessoa: string, mail: string) => {
    if (!sb || !org || !pessoa) return;
    setAFazer(true); setErroAcao(null);
    const r = await darAcesso(sb, org, pessoa, mail);
    setAFazer(false);
    if (r.erro || !r.codigo) { setErroAcao({ pessoa, t: r.erro ?? "Não foi possível." }); return; }
    setQuem(""); setEmail(""); setOutro(null);
    mostrar(pessoa, tec(pessoa)?.n ?? L?.find((a) => a.pessoaId === pessoa)?.nome ?? "", r.codigo, false);
    await ler();
  };
  /** 9/12: a conta da empresa com a função escolhida; depois, o link da primeira entrada (a pessoa escolhe a password). */
  const criarEmpresa = async (pessoa: string, mail: string, funcaoId: string) => {
    if (!sb || !org || !contas || !pessoa) return;
    const nome = tec(pessoa)?.n ?? "";
    setAFazer(true); setErroAcao(null); setAviso(null);
    const r = await contas.criarConta({ pessoaId: pessoa, nome, email: mail, funcaoId });
    if (r.ok === false) { setAFazer(false); setErroAcao({ pessoa, t: r.erro }); await ler(); return; }
    if (r.aviso) { setAFazer(false); setAviso(r.aviso); setQuem(""); setEmail(""); await ler(); return; }
    const l = await darPrimeiraEntrada(sb, org, pessoa);
    setAFazer(false);
    setQuem(""); setEmail("");
    await ler();
    if (l.erro || !l.codigo) { setErroAcao({ pessoa, t: `A conta foi criada. O link da primeira entrada não saiu: ${l.erro ?? "tente «Link da primeira entrada»."}` }); return; }
    mostrar(pessoa, nome, l.codigo, true);
  };
  const escolherTecnico = (id: string) => {
    setQuem(id); setErroAcao(null);
    // o e-mail da ficha do RH, se ainda não se escreveu nenhum
    const daFicha = id ? contas?.emailDaFicha(id) ?? "" : "";
    if (daFicha && !email.trim()) setEmail(daFicha);
  };
  const correr = async (pessoa: string, f: () => Promise<{ ok: boolean; erro?: string }>) => {
    setAFazer(true); setErroAcao(null);
    const r = await f();
    setAFazer(false);
    if (!r.ok) { setErroAcao({ pessoa, t: ("erro" in r && r.erro) || "Não foi possível." }); return false; }
    await ler();
    return true;
  };
  const criarPrimeira = async (a: AcessoTecnico) => {
    if (!sb || !org) return;
    setAFazer(true); setErroAcao(null);
    const r = await darPrimeiraEntrada(sb, org, a.pessoaId);
    setAFazer(false);
    if (r.erro || !r.codigo) { setErroAcao({ pessoa: a.pessoaId, t: r.erro ?? "Não foi possível." }); return; }
    mostrar(a.pessoaId, nomeDe(a), r.codigo, true);
    await ler();
  };
  const confirmarTirar = async (id: string) => {
    if (!sb || !org) return;
    setAFazer(true); setErroAcao(null);
    const e = await tirarAcesso(sb, org, id);
    setAFazer(false); setTirar(null);
    if (e) { setErroAcao({ pessoa: id, t: e }); return; }
    if (link?.pessoa === id) setLink(null);
    await ler();
  };
  const copiar = async (url: string) => {
    try { await navigator.clipboard.writeText(url); setCopiado(true); } catch { setCopiado(false); }
  };

  if (!sb || !org) return null;
  const botaoPerfil = (a: AcessoTecnico) => aoVerPerfil && a.tipo !== "tecnico_fora" ? (
    <Button type="button" variant="ghost" className="min-h-11" onClick={() => aoVerPerfil(a)}><ShieldCheck className="mr-1.5 h-4 w-4" aria-hidden="true" />Perfil e permissões</Button>
  ) : null;
  const botaoEditar = (id: string) => aoEditarTecnico && tec(id) ? (
    <Button type="button" variant="ghost" className="min-h-11" onClick={() => aoEditarTecnico(id)}><Pencil className="mr-1.5 h-4 w-4" aria-hidden="true" />Editar</Button>
  ) : null;
  const erroDe = (pessoa: string | null) => erroAcao && erroAcao.pessoa === pessoa
    ? <p role="alert" className="basis-full rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{erroAcao.t}</p> : null;
  /** 9/12: a função, desativar e reativar de uma conta da empresa (com `contas`). */
  const gerirConta = (a: AcessoTecnico) => {
    if (!contas || a.tipo === "tecnico_fora") return null;
    const c: ContaDaEquipa | null = contas.contaPorEmail(a.email);
    if (!c) return null;
    const n = nomeDe(a);
    const pendente = novaFuncao?.pessoa === a.pessoaId ? novaFuncao.id : null;
    const mudou = !!pendente && pendente !== c.funcaoId;
    return (
      <>
        {c.ativa && c.podeMudarFuncao && contas.funcoes.length > 0 ? (
          <select aria-label={`Função de ${n}`} value={pendente ?? c.funcaoId ?? ""} disabled={aFazer}
            onChange={(e) => { setNovaFuncao({ pessoa: a.pessoaId, id: e.target.value }); setErroAcao(null); }}
            className="h-11 min-w-0 max-w-full rounded-lg border border-input bg-background px-3 text-[15px]">
            {!c.funcaoId && <option value="">Sem função nesta empresa</option>}
            {c.funcaoId && !contas.funcoes.some((f) => f.id === c.funcaoId) && <option value={c.funcaoId}>{c.funcaoNome ?? "Função atual"}</option>}
            {contas.funcoes.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
          </select>
        ) : c.ativa && c.funcaoNome ? <span className="text-sm text-muted-foreground">{c.funcaoNome}</span> : null}
        {mudou && (
          <>
            <Button type="button" className="min-h-11" disabled={aFazer}
              onClick={() => void correr(a.pessoaId, () => contas.mudarFuncao(c.utilizadorId, pendente!)).then((ok) => { if (ok) setNovaFuncao(null); })}>
              {aFazer ? "A guardar…" : "Guardar a função"}
            </Button>
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => setNovaFuncao(null)}>Cancelar</Button>
          </>
        )}
        {c.ativa && c.podeDesativar && desativar !== a.pessoaId && !mudou && (
          <Button type="button" variant="ghost" className="min-h-11 text-destructive hover:text-destructive" onClick={() => { setDesativar(a.pessoaId); setErroAcao(null); }}>
            <UserX className="mr-1.5 h-4 w-4" aria-hidden="true" />Desativar
          </Button>
        )}
        {!c.ativa && c.podeDesativar && (
          <Button type="button" variant="outline" className="min-h-11" disabled={aFazer} onClick={() => void correr(a.pessoaId, () => contas.reativar(c.utilizadorId))}>
            <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden="true" />Reativar
          </Button>
        )}
        {desativar === a.pessoaId && (
          <div role="group" aria-label={`Desativar a conta de ${n}?`} className="flex basis-full flex-wrap items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
            <p className="basis-full text-[15px]">Desativar a conta de {n}? Deixa de entrar na Olyvia. As tarefas e as horas ficam, e pode reativar-se depois.</p>
            <Button type="button" variant="ghost" className="min-h-11" autoFocus onClick={() => setDesativar(null)}>Não</Button>
            <Button type="button" variant="destructive" className="min-h-11" disabled={aFazer}
              onClick={() => void correr(a.pessoaId, () => contas.desativar(c.utilizadorId)).then(() => setDesativar(null))}>Sim, desativar</Button>
          </div>
        )}
      </>
    );
  };
  const texto = (l: Link) => (l.primeira ? mensagemPrimeiraEntrada : mensagemParaTecnico)(l.nome, empresa, l.url);

  return (
    <section id="acessos" aria-labelledby="t-acessos" className="scroll-mt-20 space-y-4 rounded-2xl bg-card p-4 sm:border sm:border-border sm:p-5 sm:shadow-[var(--shadow-sm)]">
      <div className="space-y-1">
        <h2 id="t-acessos" className="flex items-center gap-2 text-lg font-semibold"><KeyRound className="h-5 w-5 text-primary" aria-hidden="true" />Acessos à Olyvia</h2>
        <p className="text-[15px] text-muted-foreground">Dê acesso a um técnico de fora. Ele recebe um link, escolhe a password e vê só o seu dia e a sua agenda. Quem já tem conta da empresa e nunca entrou recebe aqui o link da primeira entrada.</p>
        <p className="text-sm text-muted-foreground">Fica logo feito, não precisa de Gravar.</p>
      </div>

      {erroLer && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl bg-destructive/10 px-3 py-2 text-[15px] text-destructive">
          <span className="min-w-0 flex-1">{erroLer}</span>
          <Button type="button" variant="ghost" className="min-h-11" onClick={() => void ler()}><RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />Tentar de novo</Button>
        </div>
      )}
      {!L && !erroLer && <p role="status" className="text-[15px] text-muted-foreground">A ler os acessos…</p>}

      {link && (
        <div role="status" className="space-y-2 rounded-xl border border-success/30 bg-success/5 p-3">
          <p className="text-[15px]"><b className="font-medium">Link criado.</b> Mande-o {link.nome ? `a ${link.nome.split(" ")[0]}` : "à pessoa"}. Vale 14 dias e só serve {link.primeira ? "uma vez, para escolher a password" : "para o e-mail que escreveu"}.</p>
          <p className="break-all rounded-lg bg-background px-3 py-2 font-mono text-sm" aria-label="O link do acesso">{link.url}</p>
          <div className="flex flex-wrap gap-2">
            <Button ref={copiarRef} type="button" className="min-h-11" onClick={() => void copiar(link.url)}>{copiado ? <Check className="mr-1.5 h-4 w-4" aria-hidden="true" /> : <Copy className="mr-1.5 h-4 w-4" aria-hidden="true" />}{copiado ? "Copiado" : "Copiar o link"}</Button>
            <Button asChild variant="outline" className="min-h-11">
              <a href={`https://wa.me/?text=${encodeURIComponent(texto(link))}`} target="_blank" rel="noreferrer"><MessageCircle className="mr-1.5 h-4 w-4" aria-hidden="true" />Mandar por WhatsApp</a>
            </Button>
            {typeof navigator !== "undefined" && "share" in navigator && (
              <Button type="button" variant="ghost" className="min-h-11" onClick={() => { void navigator.share({ text: texto(link) }).catch(() => {}); }}><Share2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Partilhar</Button>
            )}
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => setLink(null)}>Fechar</Button>
          </div>
        </div>
      )}

      {L && (
        <>
          <form aria-labelledby="t-dar" className="space-y-3 rounded-xl bg-muted/40 p-3" onSubmit={(e) => { e.preventDefault(); void (funcao && contas ? criarEmpresa(quem, email, funcao) : criarFora(quem, email)); }}>
            <h3 id="t-dar" className="text-[15px] font-semibold">{contas ? "Dar acesso à Olyvia" : "Dar acesso a um técnico de fora"}{grupos.livres.length > 0 && <span className="font-normal text-muted-foreground"> · {grupos.livres.length} sem acesso</span>}</h3>
            {grupos.livres.length ? (
              <div className="flex flex-wrap items-end gap-2">
                <label className="grid w-full min-w-0 flex-none gap-1 text-sm font-medium sm:w-auto sm:flex-1 sm:min-w-[12rem]">Técnico
                  <select value={quem} onChange={(e) => escolherTecnico(e.target.value)} required className="h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-[15px] font-normal">
                    <option value="">Escolher…</option>
                    {grupos.livres.map((t) => <option key={t.id} value={t.id}>{t.n}{oficio(t.id) ? ` · ${oficio(t.id)}` : ""}</option>)}
                  </select>
                </label>
                <label className="grid w-full min-w-0 flex-none gap-1 text-sm font-medium sm:w-auto sm:flex-1 sm:min-w-[14rem]">E-mail do técnico (é com ele que entra)
                  <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off"
                    className="h-11 rounded-lg border border-input bg-background px-3 text-[15px] font-normal" placeholder="nome@exemplo.pt" />
                </label>
                {contas && (contas.podeCriar && contas.funcoes.length > 0 ? (
                  <label className="grid w-full min-w-0 flex-none gap-1 text-sm font-medium sm:w-auto sm:flex-1 sm:min-w-[19rem]">Função
                    <select value={funcao} onChange={(e) => setFuncao(e.target.value)} className="h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-[15px] font-normal">
                      <option value="">Técnico de fora (só o seu dia e a agenda)</option>
                      {contas.funcoes.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
                    </select>
                  </label>
                ) : contas.aLer ? <p role="status" className="basis-full text-sm text-muted-foreground">A ler as funções…</p> : null)}
                <Button type="submit" className="min-h-11" disabled={aFazer || !quem || !email.trim()}>{aFazer ? "A criar…" : "Criar o link"}</Button>
                {contas && <p className="basis-full text-sm text-muted-foreground">{funcao
                  ? "Fica com a conta da empresa e esta função. Recebe o link da primeira entrada e escolhe a password."
                  : `Vê só o seu dia ${deServicos ? "de serviços" : "nas obras"} e a sua agenda. Recebe um link e escolhe a password.`}</p>}
                {quem && erroDe(quem)}
              </div>
            ) : <p className="text-sm text-muted-foreground">Todos os técnicos já têm conta ou acesso. Os técnicos novos criam-se {deServicos ? "em Pessoas" : "no Estúdio da obra (Equipa › Novo subcontratado) ou no RH"}.</p>}
          </form>
          {aviso && <p role="status" className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">{aviso}</p>}

          {grupos.nunca.length > 0 && (
            <div className="space-y-1">
              <h3 className="text-[15px] font-semibold">Têm conta e nunca entraram <span className="font-normal text-muted-foreground">· {grupos.nunca.length}</span></h3>
              <ul className="divide-y divide-border" aria-label="Têm conta e nunca entraram">
                {grupos.nunca.map((a) => {
                  const porAbrir = a.tipo === "primeira_entrada" && a.estado === "pendente";
                  const estado = porAbrir
                    ? (passou(a.expiraEm) ? "O link passou do prazo" : `Link por abrir · vale até ${dataCurta(a.expiraEm)}`)
                    : `Tem conta${a.contaPropria ? ` (${a.contaPropria})` : ""} e ainda não escolheu a password`;
                  return (
                    <li key={a.pessoaId} aria-label={nomeDe(a)} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-[15px] font-medium">{nomeDe(a)}{nomeDe(a) !== a.email && <span className="font-normal text-muted-foreground"> · {a.email}</span>}</p>
                        <p className="text-sm text-muted-foreground">{estado}</p>
                      </div>
                      <Button type="button" variant="outline" className="min-h-11" disabled={aFazer} onClick={() => void criarPrimeira(a)}>
                        <Link2 className="mr-1.5 h-4 w-4" aria-hidden="true" />{porAbrir ? "Mandar outro link" : "Link da primeira entrada"}
                      </Button>
                      {gerirConta(a)}
                      {botaoPerfil(a)}
                      {erroDe(a.pessoaId)}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {grupos.fora.length > 0 && (
            <div className="space-y-1">
              <h3 className="text-[15px] font-semibold">Técnicos de fora <span className="font-normal text-muted-foreground">· {grupos.fora.filter((a) => a.estado === "ativo").length} com acesso</span></h3>
              <ul className="divide-y divide-border" aria-label="Técnicos e acessos">
                {grupos.fora.map((a) => {
                  const n = nomeDe(a), emp = oficio(a.pessoaId);
                  const estado = a.estado === "ativo" ? `Tem acesso · ${a.email}${a.ultimoAcesso ? ` · entrou a ${dataCurta(a.ultimoAcesso)}` : ""}`
                    : a.estado === "pendente" ? (passou(a.expiraEm) ? `O link passou do prazo · ${a.email}` : `Link por abrir · ${a.email} · vale até ${dataCurta(a.expiraEm)}`)
                    : "Acesso tirado";
                  const temAcesso = a.estado === "ativo" || a.estado === "pendente";
                  return (
                    <li key={a.pessoaId} className="space-y-2 py-3" aria-label={n}>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-[15px] font-medium">{n}{emp && <span className="font-normal text-muted-foreground"> · {emp}</span>}</p>
                          <p className={cn("break-words text-sm", a.estado === "ativo" ? "text-success" : "text-muted-foreground")}>{estado}</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {botaoEditar(a.pessoaId)}
                          {temAcesso && outro !== a.pessoaId && <Button type="button" variant="ghost" className="min-h-11" onClick={() => { setOutro(a.pessoaId); setEmail(a.email); setTirar(null); setErroAcao(null); }}><Link2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Mandar outro link</Button>}
                          {!temAcesso && <Button type="button" variant="ghost" className="min-h-11" onClick={() => { setQuem(a.pessoaId); setEmail(a.email); }}><KeyRound className="mr-1.5 h-4 w-4" aria-hidden="true" />Dar acesso outra vez</Button>}
                          {temAcesso && tirar !== a.pessoaId && <Button type="button" variant="ghost" className="min-h-11 text-destructive hover:text-destructive" onClick={() => { setTirar(a.pessoaId); setOutro(null); }}><UserX className="mr-1.5 h-4 w-4" aria-hidden="true" />Tirar o acesso</Button>}
                        </div>
                      </div>
                      {outro === a.pessoaId && (
                        <form className="flex flex-wrap items-end gap-2 rounded-xl bg-muted/40 p-3" onSubmit={(e) => { e.preventDefault(); void criarFora(a.pessoaId, email); }}>
                          <label className="grid min-w-[14rem] flex-1 gap-1 text-sm font-medium">E-mail do técnico
                            <input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off"
                              className="h-11 rounded-lg border border-input bg-background px-3 text-[15px] font-normal" />
                          </label>
                          <Button type="submit" className="min-h-11" disabled={aFazer || !email.trim()}>{aFazer ? "A criar…" : "Criar o link"}</Button>
                          <Button type="button" variant="ghost" className="min-h-11" onClick={() => setOutro(null)}>Cancelar</Button>
                          {a.estado === "ativo" && <p className="basis-full text-sm text-muted-foreground">Ele continua a entrar com a password dele. O link novo serve para entrar noutro telemóvel; o anterior deixa de valer.</p>}
                        </form>
                      )}
                      {tirar === a.pessoaId && (
                        <div role="group" aria-label={`Tirar o acesso de ${n}?`} className="flex flex-wrap items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
                          <p className="basis-full text-[15px]">Tirar o acesso de {n}? Deixa de entrar na Olyvia. As tarefas e as horas que registou ficam.</p>
                          <Button type="button" variant="ghost" className="min-h-11" autoFocus onClick={() => setTirar(null)}>Não</Button>
                          <Button type="button" variant="destructive" className="min-h-11" disabled={aFazer} onClick={() => void confirmarTirar(a.pessoaId)}>Sim, tirar o acesso</Button>
                        </div>
                      )}
                      {erroDe(a.pessoaId)}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {grupos.entram.length > 0 && (
            <details className="rounded-xl cartao px-3 py-1">
              <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-medium">{grupos.entram.length} já entram com a conta da empresa</summary>
              <ul className="divide-y divide-border pb-1" aria-label="Entram com a conta da empresa">
                {grupos.entram.map((a) => (
                  <li key={a.pessoaId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                    <p className="min-w-0 flex-1">
                      <span className="break-words font-medium">{nomeDe(a)}</span>
                      <span className="text-muted-foreground">{nomeDe(a) !== a.email && a.email ? ` · ${a.email}` : ""}{a.contaPropria ? ` · ${a.contaPropria}` : ""}{a.ultimoAcesso ? ` · entrou a ${dataCurta(a.ultimoAcesso)}` : ""}</span>
                    </p>
                    {gerirConta(a)}
                    {botaoPerfil(a)}
                    {erroDe(a.pessoaId)}
                  </li>
                ))}
              </ul>
            </details>
          )}

          {grupos.desativadas.length > 0 && (
            <details className="rounded-xl cartao px-3 py-1">
              <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-medium">{grupos.desativadas.length} {grupos.desativadas.length === 1 ? "conta desativada" : "contas desativadas"}</summary>
              <ul className="divide-y divide-border pb-1" aria-label="Contas desativadas">
                {grupos.desativadas.map((a) => (
                  <li key={a.pessoaId} aria-label={nomeDe(a)} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                    <p className="min-w-0 flex-1">
                      <span className="break-words font-medium">{nomeDe(a)}</span>
                      <span className="text-muted-foreground">{nomeDe(a) !== a.email && a.email ? ` · ${a.email}` : ""}{a.contaPropria ? ` · ${a.contaPropria}` : ""} · desativada</span>
                    </p>
                    {gerirConta(a)}
                    {botaoPerfil(a)}
                    {erroDe(a.pessoaId)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
