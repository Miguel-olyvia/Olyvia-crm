// BMG-Services (CRM → Pessoas, fase 1, 21/12; fase 2, 22/12: lido de uma vez por bmg_ler_pessoas): o ecrã «Pessoas» das empresas
// BMG (maquete aprovada vault/maquetes/crm-pessoas-bmg). Os contactos dos clientes — quem decide, quem administra e quem vive nos
// edifícios — vindos das Leads de edifícios, das fichas dos edifícios e do portal do cliente, ligados às leads e aos edifícios.
// Fatia B (22/12): «+ Nova pessoa», editar e apagar, o papel/influência/nota em cada lead e edifício (também no mapa de decisão:
// Decide / Filtra / Influencia), ligar e desligar, e «Registar contacto». Sem colaboradores nem utilizadores da Olyvia.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { Building2, KeyRound, Link2, Mail, MessageSquarePlus, Pencil, Phone, Plus, RefreshCw, Search, Send, Trash2, Unlink, TriangleAlert, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mensagemBmg } from "@/hooks/bmg/rpcBmg";
import { useOrgAtiva } from "@/hooks/bmg/escritaBmg";
import { useConvidarPortal } from "@/hooks/bmg/usePortalGestao";
import { useConfirmar } from "../edificio/Confirmar";
import { useCompany } from "@/contexts/CompanyContext";
import { moduloVisivel, type MapaModulos } from "@/lib/modulosOrg";
import { cn } from "@/lib/utils";
import { Avatar, Cabecalho, Carregando, EmPreparacao, KpiRico, PERM_BMG, VazioIlustrado, fData, fDataHora, useTemBmg } from "../pecas";
import {
  ORIGENS_DE_CAMPO, contarPapeis, eventosPublicacao, filtrarPessoas, infoPapel, mapaDecisao, rotuloInfluencia, textoHa, textoPapel, textoPortal,
  type Evento, type ItemMapa, type Ligacao, type MapaDecisao, type Papel, type PessoaBmg, type Rotas, type TomEvento,
} from "./pessoasBmg";
import { DialogoLigacao, DialogoPessoa, DialogoRegistar, type AlvoLigacao } from "./DialogosPessoa";
import { DialogoImportar } from "./DialogoImportar";
import { DialogoConvidarPortal } from "./ConvidarPortal";
import { CANAIS, podeConvidar, useApagarPessoa, useDesligarPessoa, usePermLigar } from "./escritaPessoas";
import { PERM_COMERCIAL, usePessoasBmg, usePublicacoes } from "./usePessoasBmg";

const COR_TOM: Record<TomEvento, string> = { portal: "var(--bmg-a, hsl(var(--primary)))", ocorrencia: "var(--bmg-warn)", contacto: "var(--bmg-info)", marco: "var(--bmg-ok)" };

/** «18/12» no ano corrente; «18/12/25» noutros anos. */
function dataCurta(iso: string, agora: Date): string {
  const d = new Date(iso);
  const dm = d.toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" });
  return d.getFullYear() === agora.getFullYear() ? dm : `${dm}/${String(d.getFullYear()).slice(2)}`;
}

const hrefTel = (t: string) => `tel:${t.replace(/[^\d+]/g, "")}`;

function LinhaPessoa({ p, ativa, agora, aoEscolher }: { p: PessoaBmg; ativa: boolean; agora: Date; aoEscolher: () => void }) {
  const edificios = [...new Set(p.ligacoes.map((l) => l.nome))];
  return (
    <li className={cn("border-b border-[var(--bmg-line)] last:border-b-0", ativa && "bg-primary/5")}>
      <button type="button" onClick={aoEscolher} aria-current={ativa ? "true" : undefined} data-pessoa={p.id}
        className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--bmg-linha-hover)]">
        <Avatar nome={p.nome} tamanho={40} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{p.nome}</span>
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{infoPapel(p.papel).singular}</span>
          </span>
          {p.entidades.length ? <span className="text-[13px] text-muted-foreground">{p.entidades.join(" · ")}</span> : null}
          {edificios.length ? (
            <span className="flex flex-wrap gap-1.5">
              {edificios.slice(0, 3).map((e) => <span key={e} className="rounded-md bg-primary/10 px-2 py-0.5 text-[11px] text-primary">{e}</span>)}
              {edificios.length > 3 ? <span className="text-[11px] text-muted-foreground">+{edificios.length - 3}</span> : null}
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {p.ultimoContacto ? <span className="text-xs text-muted-foreground" title={`Último contacto a ${fData(p.ultimoContacto)}`}>{textoHa(p.ultimoContacto, agora)}</span> : null}
          {p.avisos[0] ? <span className="rounded-full bg-[var(--bmg-quente-f)] px-2 py-0.5 text-[11px] font-semibold text-[var(--bmg-warn)]">{p.avisos[0].curto}</span> : null}
        </span>
      </button>
    </li>
  );
}

export interface AcoesFicha {
  editar: () => void;
  apagar: () => void;
  registar: () => void;
  mudarLigacao: (l: Ligacao) => void;
  desligar: (l: Ligacao) => void;
  /** null: não há a que ligar (sem permissão de editar leads nem edifícios). */
  ligar: (() => void) | null;
  /** Um apagar/desligar em curso (os botões ficam desativados). */
  ocupado: boolean;
  /** null: sem bmg.portal.gerir (a leitura diz). */
  portal: { convidar: () => void; reenviar: () => void; reenviando: boolean } | null;
}

/** A ligação veio de um campo da lead/edifício/portal: o «desligar» faz-se lá. */
const deCampo = (l: Ligacao) => l.origens.some((o) => (ORIGENS_DE_CAMPO as readonly string[]).includes(o));
const ROTULO_CANAL = Object.fromEntries(CANAIS.map((c) => [c.k, c.rotulo])) as Record<string, string>;

function FichaPessoa({ p, agora, portalLido, extra, acoes, erro, org, empresaDe }: {
  p: PessoaBmg; agora: Date; portalLido: boolean; extra: readonly Evento[]; acoes: AcoesFicha; erro: string | null;
  org: string | null; empresaDe: (id: string | null) => string | null;
}) {
  // a leitura só traz o portal da empresa ativa: de uma pessoa de outra empresa (ex.: uma filha) não se diz nada sobre o portal
  const daEmpresaAtiva = !!org && p.organizationId === org;
  const portal = daEmpresaAtiva ? textoPortal(p, portalLido) : null;
  const portalNoutra = !daEmpresaAtiva && portalLido ? empresaDe(p.organizationId) : null;
  const eventos = useMemo(() => {
    const vistos = new Set(p.eventos.map((e) => `${e.em}|${e.texto}`));
    return [...p.eventos, ...extra.filter((e) => !vistos.has(`${e.em}|${e.texto}`))].sort((a, b) => new Date(b.em).getTime() - new Date(a.em).getTime());
  }, [p.eventos, extra]);
  return (
    <aside aria-label="Ficha da pessoa" className="flex min-w-0 flex-[1_1_440px] flex-col gap-3.5">
      <div className="bmg-painel flex flex-col gap-3.5 p-5">
        <div className="flex items-center gap-3.5">
          <Avatar nome={p.nome} tamanho={56} />
          <div className="min-w-0 flex-1">
            <h2 className="text-[22px] font-semibold leading-tight">{p.nome}</h2>
            <p className="text-sm text-muted-foreground">{[textoPapel(p), ...p.entidades].join(" · ")}</p>
          </div>
          {p.podeEditar ? (
            <div className="flex shrink-0 gap-1.5">
              <Button type="button" size="sm" variant="outline" className="min-h-9 gap-1.5" onClick={acoes.editar}>
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />Editar<span className="sr-only"> {p.nome}</span>
              </Button>
              <Button type="button" size="sm" variant="outline" className="min-h-9 gap-1.5 text-destructive" onClick={acoes.apagar} disabled={acoes.ocupado}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Apagar<span className="sr-only"> {p.nome}</span>
              </Button>
            </div>
          ) : null}
        </div>
        {erro ? (
          <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />{erro}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2 text-[13px]">
          {p.telefone ? (
            <a href={hrefTel(p.telefone)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-muted px-3 text-foreground no-underline">
              <Phone className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only">Telefonar para</span>{" "}{p.telefone}
            </a>
          ) : null}
          {p.email ? (
            <a href={`mailto:${p.email}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-muted px-3 text-foreground no-underline">
              <Mail className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only">Escrever para</span>{" "}{p.email}
            </a>
          ) : null}
          {portal ? (
            <span data-portal className={cn("inline-flex min-h-9 items-center rounded-lg px-3", portal.ativo ? "bg-[hsla(150,60%,40%,0.12)] text-[var(--bmg-ok)]" : "bg-muted text-muted-foreground")}>
              {portal.texto}
            </span>
          ) : null}
          {portalNoutra ? <span className="inline-flex min-h-9 items-center text-xs text-muted-foreground">O portal desta pessoa gere-se na empresa {portalNoutra}.</span> : null}
          {daEmpresaAtiva && acoes.portal && podeConvidar(p) ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" className="min-h-9 gap-1.5" onClick={acoes.portal.convidar} disabled={!p.email}
                aria-describedby={p.email ? undefined : "ficha-portal-sem-email"}>
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />Convidar para o portal
              </Button>
              {p.email ? null : <span id="ficha-portal-sem-email" className="text-xs text-muted-foreground">Precisa de email: acrescente-o em «Editar».</span>}
            </span>
          ) : null}
          {daEmpresaAtiva && acoes.portal && p.portal?.estado === "convidado" ? (
            <Button type="button" size="sm" variant="outline" className="min-h-9 gap-1.5" onClick={acoes.portal.reenviar} disabled={acoes.portal.reenviando}>
              <Send className="h-3.5 w-3.5" aria-hidden="true" />{acoes.portal.reenviando ? "A enviar…" : "Reenviar convite"}
            </Button>
          ) : null}
        </div>
        {p.proximo || p.podeEditar ? (
          <div className="flex flex-wrap items-center gap-2.5 rounded-xl bg-primary/10 px-3.5 py-3">
            <p className="min-w-0 flex-1 text-sm">
              {p.proximo
                ? <><span className="text-muted-foreground">Próximo passo · </span><strong className="font-semibold">{fData(p.proximo)}</strong></>
                : <span className="text-muted-foreground">Sem próximo passo marcado.</span>}
            </p>
            {p.podeEditar ? (
              <button type="button" onClick={acoes.registar} className="bmg-btn-pri inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-semibold">
                <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />Registar contacto
              </button>
            ) : null}
          </div>
        ) : null}
        {p.avisos.map((a) => (
          <p key={a.texto} role="note" className="rounded-xl bg-[var(--bmg-quente-f)] px-3.5 py-2.5 text-[13px] text-[var(--bmg-warn)]">{a.texto}</p>
        ))}
      </div>

      <section aria-labelledby="pessoa-ligacoes" className="bmg-painel px-5 py-4">
        <h3 id="pessoa-ligacoes" className="mb-3 text-base">Edifícios e papel em cada um</h3>
        {p.ligacoes.length ? (
          <ul className="flex flex-col gap-2.5">
            {p.ligacoes.map((l) => (
              <li key={`${l.tipo}:${l.id}`} data-ligacao={`${l.tipo}:${l.id}`} className="flex items-center gap-3 rounded-xl border border-[var(--bmg-line2)] px-3 py-2.5">
                <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-primary/10 text-primary"><Building2 className="h-[18px] w-[18px]" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{l.nome}</p>
                  <p className="text-xs text-muted-foreground">{l.estado}</p>
                  {l.nota ? <p className="text-xs italic text-muted-foreground">{l.nota}</p> : null}
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {l.href ? (
                      <Link to={l.href} className="text-xs font-semibold text-primary underline-offset-2 hover:underline">
                        {l.tipo === "lead" ? "Abrir a lead →" : "Abrir o edifício →"}{" "}<span className="sr-only">{l.nome}</span>
                      </Link>
                    ) : null}
                    {l.podeEditar ? (
                      <button type="button" onClick={() => acoes.mudarLigacao(l)} className="min-h-6 text-xs font-semibold text-primary underline-offset-2 hover:underline">
                        Mudar papel<span className="sr-only"> em {l.nome}</span>
                      </button>
                    ) : null}
                    {l.podeEditar && (l.manual || l.campoGanha) ? (
                      <button type="button" onClick={() => acoes.desligar(l)} disabled={acoes.ocupado} className="inline-flex min-h-6 items-center gap-1 text-xs font-semibold text-destructive underline-offset-2 hover:underline">
                        <Unlink className="h-3 w-3" aria-hidden="true" />Desligar<span className="sr-only"> de {l.nome}</span>
                      </button>
                    ) : l.podeEditar && deCampo(l) ? (
                      <span className="text-xs text-muted-foreground">Desligar: muda-se no formulário {l.tipo === "lead" ? "da lead" : "do edifício"}.</span>
                    ) : null}
                  </span>
                </div>
                <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs",
                  l.influencia === "decide" || (!l.influencia && l.papel === "decisor") ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
                  {l.influencia ? rotuloInfluencia(l.influencia) : infoPapel(l.papel).naLigacao}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Sem edifícios nem leads ligados.</p>}
        {p.podeEditar && acoes.ligar ? (
          <button type="button" onClick={acoes.ligar} className="mt-3 inline-flex min-h-9 items-center gap-1.5 text-[13px] font-semibold text-primary">
            <Link2 className="h-4 w-4" aria-hidden="true" />+ Ligar a edifício ou lead
          </button>
        ) : null}
      </section>

      <section aria-labelledby="pessoa-registos" className="bmg-painel px-5 py-4">
        <h3 id="pessoa-registos" className="mb-3 text-base">Contactos registados{p.nRegistos ? ` (${p.nRegistos})` : ""}</h3>
        {p.registos.length ? (
          <>
            <ul className="flex flex-col gap-2.5">
              {p.registos.map((r) => (
                <li key={r.id} data-registo={r.id} className="rounded-xl border border-[var(--bmg-line2)] px-3 py-2.5 text-sm">
                  <p className="text-xs text-muted-foreground"><time dateTime={r.em}>{fDataHora(r.em)}</time> · {ROTULO_CANAL[r.canal] ?? "Contacto"}</p>
                  <p className="mt-0.5">{r.resumo}</p>
                  {r.proximo_passo ? (
                    <p className="mt-1 text-xs"><span className="text-muted-foreground">Próximo passo · </span>{r.proximo_passo}{r.proximo_em ? ` (${fData(r.proximo_em)})` : ""}</p>
                  ) : null}
                </li>
              ))}
            </ul>
            {p.nRegistos > p.registos.length ? (
              <p className="mt-2 text-xs text-muted-foreground">Mostram-se os {p.registos.length} mais recentes de {p.nRegistos}.</p>
            ) : null}
          </>
        ) : <p className="text-sm text-muted-foreground">Ainda sem contactos registados.</p>}
      </section>

      <section aria-labelledby="pessoa-tempo" className="bmg-painel px-5 py-4">
        <h3 id="pessoa-tempo" className="mb-3 text-base">Linha do tempo</h3>
        {eventos.length ? (
          <ol className="flex flex-col gap-3">
            {eventos.map((e, i) => (
              <li key={`${e.em}|${e.texto}|${i}`} className="flex gap-3">
                <time dateTime={e.em} className="w-[52px] shrink-0 pt-0.5 text-xs text-muted-foreground">{dataCurta(e.em, agora)}</time>
                <span aria-hidden="true" className="mt-[5px] h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COR_TOM[e.tom] }} />
                <span className="min-w-0 flex-1 text-sm"><strong className="font-semibold">{e.tipo}</strong> — {e.texto}</span>
              </li>
            ))}
          </ol>
        ) : <p className="text-sm text-muted-foreground">Sem acontecimentos com data nas leads, nos edifícios e no portal.</p>}
      </section>
    </aside>
  );
}

function CartaoMapa({ titulo, nome, texto, nota, notaLigacao, destaque, aoEditar }: {
  titulo: string; nome: string; texto?: string; nota?: string | null; notaLigacao?: string | null; destaque?: boolean; aoEditar?: () => void;
}) {
  return (
    <div className={cn("rounded-[14px] p-3.5", destaque ? "bg-primary/10" : "bg-muted")}>
      <div className="flex items-start justify-between gap-2">
        <p className={cn("text-xs font-semibold uppercase tracking-[.04em]", destaque ? "text-primary" : "text-muted-foreground")}>{titulo}</p>
        {aoEditar ? (
          <button type="button" onClick={aoEditar} className="-m-1 inline-flex min-h-6 min-w-6 items-center justify-center rounded p-1 text-muted-foreground hover:text-primary">
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only">Definir a influência de {nome}</span>
          </button>
        ) : null}
      </div>
      <p className="mt-1.5 font-semibold">{nome}{texto ? <span className="font-normal text-muted-foreground"> · {texto}</span> : null}</p>
      {notaLigacao ? <p className="mt-1 text-[13px] text-muted-foreground">{notaLigacao}</p> : null}
      {nota ? <p className={cn("mt-1 text-[13px]", /^Sem contacto/.test(nota) ? "text-[var(--bmg-warn)]" : "text-muted-foreground")}>{nota}</p> : null}
    </div>
  );
}

function SeccaoMapa({ m, vistas, aoEditar, podeLigar }: {
  m: MapaDecisao; vistas: number | null; aoEditar?: (pessoaId: string) => void; podeLigar: (pessoaId: string) => boolean;
}) {
  const linha = [`Etapa: ${m.etapa}`, m.apresentadaEm ? `proposta apresentada a ${fData(m.apresentadaEm)}` : null, vistas ? `vista ${vistas === 1 ? "1 vez" : `${vistas} vezes`} no portal` : null]
    .filter(Boolean).join(" · ");
  const editar = (x: ItemMapa) => (m.podeEditar && x.podeEditar && podeLigar(x.id) && aoEditar ? () => aoEditar(x.id) : undefined);
  const cartao = (titulo: string, x: ItemMapa, destaque = false, tirar?: RegExp) => (
    <CartaoMapa key={`${titulo}:${x.id}`} titulo={titulo} nome={x.nome} texto={(tirar ? x.texto.replace(tirar, "") : x.texto) || undefined}
      nota={x.nota} notaLigacao={x.notaLigacao} destaque={destaque} aoEditar={editar(x)} />
  );
  return (
    <section aria-label={`Mapa de decisão · Lead ${m.lead}`} className="bmg-painel p-5" data-mapa={m.leadId}>
      <div className="flex flex-wrap items-baseline justify-between gap-2.5">
        <h3 className="text-lg">Mapa de decisão · Lead {m.lead}</h3>
        <span className="flex flex-wrap items-baseline gap-3">
          <span className="text-[13px] text-muted-foreground">{linha}</span>
          {m.href ? <Link to={m.href} className="text-[13px] font-semibold text-primary underline-offset-2 hover:underline">Abrir a lead{" "}<span className="sr-only">{m.lead}</span></Link> : null}
        </span>
      </div>
      <div className="mt-4 grid gap-3.5 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]">
        {m.decide.map((x) => cartao("Decide", x, true, /^Decisor( · )?/))}
        {m.decisorPorIdentificar ? <CartaoMapa titulo="Decide" nome={m.decisorPorIdentificar} nota="Pessoa por identificar na lead." destaque /> : null}
        {m.filtra.map((x) => cartao("Filtra", x))}
        {m.influencia.map((x) => cartao("Influencia", x))}
        {m.contactos.map((x) => cartao("Contacto", x))}
      </div>
    </section>
  );
}

export function PessoasBmgPagina({ modulos }: { modulos: MapaModulos }) {
  const { activeCompany, companies } = useCompany();
  const empresaDe = (id: string | null) => (id ? (companies ?? []).find((c) => c.id === id)?.name?.trim() || null : null);
  const agora = useMemo(() => new Date(), []);
  const moduloEdificios = moduloVisivel("bmg_edificios", modulos);
  // As ligações só levam às rotas com o módulo ligado (a guarda de /edificios/* manda embora sem ele) e com a permissão da rota.
  const tem = useTemBmg();
  const rotasLeads = moduloEdificios && tem(PERM_COMERCIAL);
  const rotasEdificios = moduloEdificios && tem(PERM_BMG.edificiosVer);
  const rotasBase = useMemo<Rotas>(() => ({ leads: rotasLeads, edificios: rotasEdificios }), [rotasLeads, rotasEdificios]);
  const dados = usePessoasBmg(rotasBase, agora);

  const [papel, setPapel] = useState<Papel | null>(null);
  const [texto, setTexto] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const org = useOrgAtiva();
  const [dialogo, setDialogo] = useState<
    | { t: "pessoa"; pessoa: PessoaBmg | null }
    | { t: "ligacao"; pessoa: PessoaBmg; alvo: AlvoLigacao | null; titulo?: string }
    | { t: "registar"; pessoa: PessoaBmg }
    | { t: "importar" }
    | { t: "portal"; pessoa: PessoaBmg }
    | null
  >(null);
  const [erroFicha, setErroFicha] = useState<string | null>(null);
  const { confirmar, dialogo: dialogoConfirmar } = useConfirmar();
  const apagar = useApagarPessoa();
  const desligar = useDesligarPessoa();
  const reenviar = useConvidarPortal();
  const [aReenviar, setAReenviar] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Pessoas"; return () => { document.title = antes; }; }, []);

  const contagens = useMemo(() => contarPapeis(dados.pessoas), [dados.pessoas]);
  const lista = useMemo(() => filtrarPessoas(dados.pessoas, papel, texto), [dados.pessoas, papel, texto]);
  const escolhida = lista.find((p) => p.id === sel) ?? lista[0] ?? null;
  useEffect(() => { setErroFicha(null); }, [escolhida?.id]);
  /** Mostra a pessoa (limpa os filtros para ela aparecer na lista). */
  const abrir = (id: string): boolean => {
    if (!dados.pessoas.some((p) => p.id === id)) return false;
    setPapel(null); setTexto(""); setSel(id);
    return true;
  };
  const permLigar = usePermLigar();
  // o erro de apagar/desligar só aparece se a mesma pessoa ainda estiver escolhida
  const escolhidaRef = useRef<string | null>(null);
  escolhidaRef.current = escolhida?.id ?? null;
  const erroDe = (id: string) => (e: unknown) => { if (escolhidaRef.current === id) setErroFicha(mensagemBmg(e)); };

  const acoes: AcoesFicha | null = escolhida ? {
    editar: () => setDialogo({ t: "pessoa", pessoa: escolhida }),
    registar: () => setDialogo({ t: "registar", pessoa: escolhida }),
    ligar: permLigar.podeLeads || permLigar.podeEdificios ? () => setDialogo({ t: "ligacao", pessoa: escolhida, alvo: null }) : null,
    ocupado: apagar.isPending || desligar.isPending,
    portal: dados.fontes.portal ? {
      convidar: () => setDialogo({ t: "portal", pessoa: escolhida }),
      // o hook do Portal do cliente invalida e diz no toast se o email saiu (ou o aviso do SMTP / o erro)
      reenviar: () => {
        const u = escolhida.portal?.utilizador_id;
        if (u && !aReenviar.has(u)) {
          setAReenviar((s) => new Set(s).add(u));
          // mutateAsync (não os callbacks do mutate, que só correm na última chamada): o toast do sucesso/erro é o do hook
          reenviar.mutateAsync({ id: u }).catch(() => undefined).finally(() => setAReenviar((s) => { const n = new Set(s); n.delete(u); return n; }));
        }
      },
      // só o botão da pessoa cujo convite está a sair fica desativado
      reenviando: !!escolhida.portal && aReenviar.has(escolhida.portal.utilizador_id),
    } : null,
    mudarLigacao: (l) => setDialogo({ t: "ligacao", pessoa: escolhida, alvo: { tipo: l.tipo, id: l.id, nome: l.nome } }),
    apagar: () => confirmar({
      titulo: `Apagar ${escolhida.nome}?`,
      texto: "Saem as ligações feitas aqui; os contactos registados ficam no histórico. Quem é contacto de uma lead/edifício ou tem portal ativo não se apaga aqui.",
      acao: "Apagar",
      aoConfirmar: () => {
        setErroFicha(null);
        if (apagar.isPending) return;
        apagar.mutateAsync(escolhida.id).then(() => setSel(null), erroDe(escolhida.id));
      },
    }),
    desligar: (l) => confirmar({
      titulo: `Desligar de ${l.nome}?`,
      texto: l.manual && l.campoGanha
        ? `${escolhida.nome} deixa de estar ligada a este edifício: saem a ligação feita aqui e a que veio da lead ganha.`
        : l.campoGanha
          ? `${escolhida.nome} deixa de estar ligada a este edifício (a ligação veio da lead ganha).`
          : `${escolhida.nome} deixa de estar ligada ${l.tipo === "lead" ? "a esta lead" : "a este edifício"} (a ligação feita aqui).`,
      acao: "Desligar",
      aoConfirmar: () => {
        setErroFicha(null);
        if ((l.manual || l.campoGanha) && !desligar.isPending) {
          desligar.mutateAsync({ manual: l.manual?.id ?? null, ganha: l.campoGanha?.id ?? null }).catch(erroDe(escolhida.id));
        }
      },
    }),
  } : null;

  const leadsDaPessoa = useMemo(() => {
    if (!escolhida) return [];
    const ids = new Set(escolhida.ligacoes.filter((l) => l.tipo === "lead").map((l) => l.id));
    return dados.leads.filter((c) => ids.has(c.id));
  }, [escolhida, dados.leads]);
  const comProposta = leadsDaPessoa.filter((c) => !!c.proposta_apresentada_em).map((c) => c.id);
  const publicacoes = usePublicacoes(comProposta, dados.fontes.leads);
  const extra = useMemo(
    () => leadsDaPessoa.flatMap((c) => { const pb = publicacoes.get(c.id); return pb ? eventosPublicacao(pb, c.nome) : []; }),
    [leadsDaPessoa, publicacoes],
  );
  const mapas = useMemo(() => leadsDaPessoa.map((c) => mapaDecisao(c, dados.pessoas, rotasBase)), [leadsDaPessoa, dados.pessoas, rotasBase]);

  const filtroAtual = contagens.find((c) => c.k === papel);
  const novaPessoa = dados.podeEditar && !!org;
  // o mapa só oferece ligar à lead pessoas da mesma empresa da lead (já ligadas a ela, ou da empresa da lead)
  const podeLigarNoMapa = (leadId: string) => (pessoaId: string) => {
    const p = dados.pessoas.find((x) => x.id === pessoaId);
    if (!p) return false;
    if (p.ligacoes.some((l) => l.tipo === "lead" && l.id === leadId)) return true;
    const o = dados.leads.find((c) => c.id === leadId)?.organizationId;
    return !!o && o === p.organizationId;
  };
  const editarNoMapa = (leadId: string, nomeLead: string) => (pessoaId: string) => {
    const p = dados.pessoas.find((x) => x.id === pessoaId);
    if (p) setDialogo({ t: "ligacao", pessoa: p, alvo: { tipo: "lead", id: leadId, nome: nomeLead }, titulo: `Mapa de decisão · ${p.nome}` });
  };

  return (
    <div className="bmg-mod bmg-entra" data-testid="bmg-pessoas">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-5">
        <Cabecalho
          migalha={`CRM${activeCompany?.name ? ` · ${activeCompany.name}` : ""}`}
          titulo="Pessoas"
          texto={(
            <>
              Os contactos dos clientes: quem decide, quem administra e quem vive nos edifícios — ligados às leads e aos edifícios.
              <span className="mt-1.5 block text-[13px]">Não inclui colaboradores nem utilizadores da Olyvia — esses estão em Recursos Humanos.</span>
            </>
          )}
          acoes={novaPessoa ? (
            <span className="flex flex-wrap gap-2.5">
              <button type="button" onClick={() => setDialogo({ t: "importar" })}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--bmg-line2,hsl(var(--border)))] bg-background px-4 text-sm">
                <Upload className="h-4 w-4" aria-hidden="true" />Importar contactos
              </button>
              <button type="button" onClick={() => setDialogo({ t: "pessoa", pessoa: null })}
                className="bmg-btn-pri inline-flex min-h-11 items-center gap-1.5 rounded-lg px-[18px] text-sm font-semibold">
                <Plus className="h-4 w-4" aria-hidden="true" />Nova pessoa
              </button>
            </span>
          ) : null}
        />

        {dados.carregando ? <Carregando texto="A juntar os contactos dos clientes…" /> : dados.semAcesso ? (
          <div className="bmg-painel">
            <VazioIlustrado titulo="Sem acesso aos contactos dos clientes."
              texto="Os contactos vêm das Leads de edifícios, das fichas dos edifícios e do portal do cliente; o seu perfil não tem acesso a nenhum destes." className="border-0 shadow-none" />
          </div>
        ) : dados.emPreparacao ? (
          <div className="bmg-painel"><EmPreparacao /></div>
        ) : dados.erro ? (
          <div className="bmg-painel" role="alert">
            <VazioIlustrado titulo="Não foi possível ler os contactos. Tente de novo." className="border-0 shadow-none">
              <button type="button" onClick={dados.recarregar}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold text-primary">
                <RefreshCw className="h-4 w-4" aria-hidden="true" />Tentar de novo
              </button>
            </VazioIlustrado>
          </div>
        ) : !dados.pessoas.length ? (
          <div className="bmg-painel">
            <VazioIlustrado titulo="Ainda sem contactos de clientes."
              texto="Aparecem aqui os contactos das leads de edifícios, os administradores e contactos dos edifícios e quem tem acesso ao portal do cliente." className="border-0 shadow-none" />
          </div>
        ) : (
          <>
            <section aria-label="Papéis" className="bmg-kpis">
              {contagens.map((c, i) => (
                <KpiRico key={c.k} rotulo={c.nome} valor={c.total} sub={c.aTratar ? `${c.aTratar} a tratar` : "Nada pendente"} subQuente={c.aTratar > 0}
                  aoClicar={() => setPapel((x) => (x === c.k ? null : c.k))} ativo={papel === c.k} rotuloAcao={`Mostrar só: ${c.nome}`}
                  style={{ "--i": i } as CSSProperties} />
              ))}
            </section>

            <div className="flex flex-wrap items-start gap-5">
              <section aria-label="Lista de pessoas" className="bmg-painel min-w-0 flex-[1_1_420px] overflow-hidden">
                <div className="flex flex-wrap items-center gap-2.5 border-b border-[var(--bmg-line)] px-4 py-3.5">
                  <label className="bmg-pesq">
                    <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="sr-only">Procurar pessoa</span>
                    <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Procurar nome, edifício ou telefone" />
                  </label>
                  <span className="rounded-full bg-primary/10 px-3 py-2 text-[13px] text-primary" aria-live="polite">{filtroAtual ? filtroAtual.nome : "Todos os papéis"}</span>
                  {papel ? (
                    <button type="button" onClick={() => setPapel(null)} className="min-h-9 px-2.5 text-[13px] font-semibold text-primary">Ver todos</button>
                  ) : null}
                </div>
                {lista.length ? (
                  <ul>
                    {lista.map((p) => <LinhaPessoa key={p.id} p={p} ativa={p.id === escolhida?.id} agora={agora} aoEscolher={() => setSel(p.id)} />)}
                  </ul>
                ) : (
                  <VazioIlustrado titulo="Nenhuma pessoa com este filtro." texto="Tente outro nome, edifício ou telefone." className="m-4">
                    <button type="button" className="text-sm font-semibold text-primary" onClick={() => { setPapel(null); setTexto(""); }}>Ver todos</button>
                  </VazioIlustrado>
                )}
              </section>
              {escolhida && acoes ? <FichaPessoa p={escolhida} agora={agora} portalLido={dados.fontes.portal} extra={extra} acoes={acoes} erro={erroFicha} org={org} empresaDe={empresaDe} /> : null}
            </div>

            {mapas.map((m) => <SeccaoMapa key={m.leadId} m={m} vistas={publicacoes.get(m.leadId)?.vistas ?? null} aoEditar={editarNoMapa(m.leadId, m.lead)} podeLigar={podeLigarNoMapa(m.leadId)} />)}
          </>
        )}
      </div>
      {dialogo?.t === "pessoa" && org ? (
        <DialogoPessoa pessoa={dialogo.pessoa} org={org} aoFechar={() => setDialogo(null)} aoGuardar={(id) => { if (!dialogo.pessoa) { setPapel(null); setTexto(""); setSel(id); } }} aoAbrir={abrir} />
      ) : null}
      {dialogo?.t === "ligacao" ? <DialogoLigacao pessoa={dialogo.pessoa} alvo={dialogo.alvo} titulo={dialogo.titulo} aoFechar={() => setDialogo(null)} /> : null}
      {dialogo?.t === "importar" && org ? <DialogoImportar org={org} aoFechar={() => setDialogo(null)} /> : null}
      {dialogo?.t === "portal" ? <DialogoConvidarPortal pessoa={dialogo.pessoa} aoFechar={() => setDialogo(null)} /> : null}
      {dialogo?.t === "registar" ? <DialogoRegistar pessoa={dialogo.pessoa} aoFechar={() => setDialogo(null)} /> : null}
      {dialogoConfirmar}
    </div>
  );
}

export default PessoasBmgPagina;
