// BMG-Services (CRM → Pessoas, redesenho 22/12): a ficha da pessoa. Cabeçalho (avatar da empresa, papel·cargo, entidades,
// temperatura escrita), contactos com «Copiar», barra de ações (Ligar · WhatsApp · Email · Registar contacto · Editar · portal · «…»),
// o cartão «Próximo passo», os avisos, «Edifícios e leads» (com o mapa de decisão de cada lead dentro da ligação) e «Atividade»
// (contactos registados + linha do tempo numa só cronologia). As regras do portal, de desligar e do mapa são as de antes.
import { forwardRef, useId, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Building2, ChevronDown, Copy, KeyRound, Link2, MessageSquarePlus, Pencil, Send, Trash2, TriangleAlert, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Avatar, ChipEmpresa, Segmento, Selo, fData, fDataHora } from "../pecas";
import {
  ORIGENS_DE_CAMPO, infoPapel, rotuloInfluencia, textoPapel, textoPortal,
  type Evento, type ItemMapa, type Ligacao, type MapaDecisao, type PessoaBmg, type RegistoLido, type TomEvento,
} from "./pessoasBmg";
import { CANAIS, podeConvidar } from "./escritaPessoas";
import { hrefEmail, hrefTel, prazoExtenso, sobreRegisto, temperatura, textoTemperatura, type AcaoPendente, type CanalRapido, type Passo } from "./aContactar";
import type { InicialRegistar } from "./DialogosPessoa";
import { AcoesRapidas } from "./FilaContactar";
import { ItemMenu, MenuMais, PilulaTemperatura, copiar } from "./pecasPessoas";
import { textoRegistarPendente } from "./ComoCorreu";

const COR_TOM: Record<TomEvento, string> = { portal: "var(--bmg-a, hsl(var(--primary)))", ocorrencia: "var(--bmg-warn)", contacto: "var(--bmg-info)", marco: "var(--bmg-ok)" };
const ROTULO_CANAL = Object.fromEntries(CANAIS.map((c) => [c.k, c.rotulo])) as Record<string, string>;

/** «18/12» no ano corrente; «18/12/25» noutros anos. */
function dataCurta(iso: string, agora: Date): string {
  const d = new Date(iso);
  const dm = d.toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" });
  return d.getFullYear() === agora.getFullYear() ? dm : `${dm}/${String(d.getFullYear()).slice(2)}`;
}

/** A ligação veio de um campo da lead/edifício/portal: o «desligar» faz-se lá. */
const deCampo = (l: Ligacao) => l.origens.some((o) => (ORIGENS_DE_CAMPO as readonly string[]).includes(o));

export interface AcoesFicha {
  editar: () => void;
  apagar: () => void;
  registar: (inicial?: InicialRegistar) => void;
  mudarLigacao: (l: Ligacao) => void;
  desligar: (l: Ligacao) => void;
  /** null: não há a que ligar (sem permissão de editar leads nem edifícios). */
  ligar: (() => void) | null;
  /** Um apagar/desligar em curso (os botões ficam desativados). */
  ocupado: boolean;
  /** null: sem bmg.portal.gerir (a leitura diz). */
  portal: { convidar: () => void; reenviar: () => void; reenviando: boolean } | null;
  /** Ligar / WhatsApp / Email carregados (para o «Como correu?»). */
  contactar: (canal: CanalRapido) => void;
}

/* ------------------------------------------------------------------ mapa de decisão ------------------------------------------------------------------ */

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

export function SeccaoMapa({ m, vistas, aoEditar, podeLigar, id }: {
  m: MapaDecisao; vistas: number | null; aoEditar?: (pessoaId: string) => void; podeLigar: (pessoaId: string) => boolean; id?: string;
}) {
  const linha = [`Etapa: ${m.etapa}`, m.apresentadaEm ? `proposta apresentada a ${fData(m.apresentadaEm)}` : null, vistas ? `vista ${vistas === 1 ? "1 vez" : `${vistas} vezes`} no portal` : null]
    .filter(Boolean).join(" · ");
  const editar = (x: ItemMapa) => (m.podeEditar && x.podeEditar && podeLigar(x.id) && aoEditar ? () => aoEditar(x.id) : undefined);
  const cartao = (titulo: string, x: ItemMapa, destaque = false, tirar?: RegExp) => (
    <CartaoMapa key={`${titulo}:${x.id}`} titulo={titulo} nome={x.nome} texto={(tirar ? x.texto.replace(tirar, "") : x.texto) || undefined}
      nota={x.nota} notaLigacao={x.notaLigacao} destaque={destaque} aoEditar={editar(x)} />
  );
  return (
    <section id={id} aria-label={`Mapa de decisão · Lead ${m.lead}`} className="bmg-entra mt-3 rounded-xl border border-[var(--bmg-line2)] p-3.5" data-mapa={m.leadId}>
      <div className="flex flex-wrap items-baseline justify-between gap-2.5">
        <h4 className="text-[15px] font-semibold">Mapa de decisão · Lead {m.lead}</h4>
        <span className="flex flex-wrap items-baseline gap-3">
          <span className="text-[13px] text-muted-foreground">{linha}</span>
          {m.href ? <Link to={m.href} className="text-[13px] font-semibold text-primary underline-offset-2 hover:underline">Abrir a lead{" "}<span className="sr-only">{m.lead}</span></Link> : null}
        </span>
      </div>
      <div className="mt-3 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
        {m.decide.map((x) => cartao("Decide", x, true, /^Decisor( · )?/))}
        {m.decisorPorIdentificar ? <CartaoMapa titulo="Decide" nome={m.decisorPorIdentificar} nota="Pessoa por identificar na lead." destaque /> : null}
        {m.filtra.map((x) => cartao("Filtra", x))}
        {m.influencia.map((x) => cartao("Influencia", x))}
        {m.contactos.map((x) => cartao("Contacto", x))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ atividade ------------------------------------------------------------------ */

type ItemAtividade = { k: "registo"; em: string; r: RegistoLido } | { k: "evento"; em: string; e: Evento };
type FiltroAtividade = "tudo" | "contactos" | "portal";
const tempo = (iso: string) => { const t = new Date(iso).getTime(); return Number.isNaN(t) ? 0 : t; };

function Atividade({ p, agora, extra }: { p: PessoaBmg; agora: Date; extra: readonly Evento[] }) {
  const [filtro, setFiltro] = useState<FiltroAtividade>("tudo");
  const itens = useMemo<ItemAtividade[]>(() => {
    const vistos = new Set(p.eventos.map((e) => `${e.em}|${e.texto}`));
    const eventos = [...p.eventos, ...extra.filter((e) => !vistos.has(`${e.em}|${e.texto}`))];
    // o evento de contacto que é o próprio registo (mesma hora e mesmo texto) já aparece no registo, com mais detalhe
    const doRegisto = new Set(p.registos.map((r) => `${tempo(r.em)}|${(r.resumo ?? "").trim()}`));
    const soltos = eventos.filter((e) => !(e.tom === "contacto" && doRegisto.has(`${tempo(e.em)}|${e.texto.trim()}`)));
    return [...p.registos.map((r) => ({ k: "registo" as const, em: r.em, r })), ...soltos.map((e) => ({ k: "evento" as const, em: e.em, e }))]
      .sort((a, b) => tempo(b.em) - tempo(a.em));
  }, [p.eventos, p.registos, extra]);
  const visiveis = itens.filter((x) => filtro === "tudo" || (filtro === "contactos" ? x.k === "registo" || x.e.tom === "contacto" : x.k === "evento" && x.e.tom === "portal"));
  const vazio = filtro === "tudo" ? "Sem contactos registados nem acontecimentos com data nas leads, nos edifícios e no portal."
    : filtro === "contactos" ? "Ainda sem contactos registados." : "Sem acontecimentos do portal.";
  return (
    <section aria-labelledby="pessoa-atividade" className="bmg-painel px-5 py-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 id="pessoa-atividade" className="text-base">
          Atividade{p.nRegistos ? <>{" "}<span className="ml-2 text-[13px] font-normal text-muted-foreground">{p.nRegistos === 1 ? "1 contacto registado" : `${p.nRegistos} contactos registados`}</span></> : null}
        </h3>
        <Segmento rotulo="Mostrar na atividade" valor={filtro} aoMudar={(v) => setFiltro(v as FiltroAtividade)}
          opcoes={[{ valor: "tudo", rotulo: "Tudo" }, { valor: "contactos", rotulo: "Contactos" }, { valor: "portal", rotulo: "Portal" }]} />
      </div>
      {visiveis.length ? (
        <ol className="flex flex-col gap-3">
          {visiveis.map((x, i) => x.k === "registo" ? (
            <li key={`r:${x.r.id}`} data-registo={x.r.id} className="flex gap-3">
              <time dateTime={x.em} className="w-[52px] shrink-0 pt-0.5 text-xs text-muted-foreground">{dataCurta(x.em, agora)}</time>
              <span aria-hidden="true" className="mt-[5px] h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COR_TOM.contacto }} />
              <div className="min-w-0 flex-1 rounded-xl border border-[var(--bmg-line2)] px-3 py-2.5 text-sm">
                <p className="text-xs text-muted-foreground">
                  <time dateTime={x.r.em}>{fDataHora(x.r.em)}</time> · {ROTULO_CANAL[x.r.canal] ?? "Contacto"}
                  {x.r.por_nome ? ` · por ${x.r.por_nome}` : ""}
                  {(() => { const s = sobreRegisto(x.r, p.ligacoes); return s ? <> · sobre <span className="text-foreground/80">{s.nome}</span></> : null; })()}
                </p>
                <p className="mt-0.5">{x.r.resumo}</p>
                {x.r.proximo_passo || x.r.proximo_em ? (
                  <p className="mt-1 text-xs"><span className="text-muted-foreground">Próximo passo · </span>{x.r.proximo_passo ?? ""}{x.r.proximo_em ? ` (${fData(x.r.proximo_em)})` : ""}</p>
                ) : null}
              </div>
            </li>
          ) : (
            <li key={`e:${x.em}|${x.e.texto}|${i}`} className="flex gap-3">
              <time dateTime={x.em} className="w-[52px] shrink-0 pt-0.5 text-xs text-muted-foreground">{dataCurta(x.em, agora)}</time>
              <span aria-hidden="true" className="mt-[5px] h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COR_TOM[x.e.tom] }} />
              <span className="min-w-0 flex-1 text-sm"><strong className="font-semibold">{x.e.tipo}</strong> — {x.e.texto}</span>
            </li>
          ))}
        </ol>
      ) : <p className="text-sm text-muted-foreground">{vazio}</p>}
      {filtro !== "portal" && p.nRegistos > p.registos.length ? (
        <p className="mt-3 text-xs text-muted-foreground">Mostram-se os {p.registos.length} mais recentes de {p.nRegistos}.</p>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ a ficha ------------------------------------------------------------------ */

function CartaoPasso({ p, passo, hoje, pendente, agora, acoes }: {
  p: PessoaBmg; passo: Passo | null; hoje: string; pendente: AcaoPendente | null; agora: Date; acoes: AcoesFicha;
}) {
  if (!passo && !p.podeEditar && !p.proximo) return null;
  const atrasado = !!passo?.em && passo.em < hoje;
  const sobreInicial = passo?.sobre ? `${passo.sobre.tipo}:${passo.sobre.id}` : undefined;
  return (
    <div className={cn("flex flex-col gap-2 rounded-xl px-3.5 py-3", atrasado ? "bg-[var(--bmg-quente-f)]" : "bg-primary/10")} data-testid="proximo-passo">
      <div className="flex flex-wrap items-start gap-2.5">
        <div className="min-w-0 flex-1 text-sm">
          <p className="text-xs font-semibold uppercase tracking-[.04em] text-muted-foreground">Próximo passo</p>
          {passo ? (
            <>
              <p className="mt-0.5 font-semibold">{passo.texto}{passo.sobre ? <span className="font-normal text-muted-foreground"> · {passo.sobre.nome}</span> : null}</p>
              <p className="mt-0.5 text-[13px]">
                {passo.em ? (
                  <>
                    <time dateTime={passo.em} className="font-semibold">{fData(passo.em)}</time>
                    {" · "}<span className={atrasado ? "font-semibold text-[var(--bmg-warn)]" : "text-muted-foreground"}>{prazoExtenso(passo.em, hoje)}</span>
                  </>
                ) : <span className="text-muted-foreground">Sem data</span>}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {passo.origem === "registo" ? `Do último contacto registado${passo.por ? ` (por ${passo.por})` : ""}` : "Da próxima ação da lead"}
              </p>
            </>
          ) : <p className="mt-0.5 text-muted-foreground">Sem próximo passo marcado.</p>}
          {/* a próxima ação da lead não se perde quando o passo vem de um registo (ou não há passo) */}
          {p.proximo && passo?.origem !== "lead" ? (
            <p className="mt-1 text-xs text-muted-foreground" data-proxima-lead>
              Próxima ação da lead · {/^\d{4}-\d{2}-\d{2}$/.test(p.proximo.slice(0, 10)) && fData(p.proximo.slice(0, 10)) !== "—" ? fData(p.proximo.slice(0, 10)) : p.proximo}
            </p>
          ) : null}
        </div>
        {p.podeEditar && passo ? (
          <button type="button" onClick={() => acoes.registar({ sobre: sobreInicial })}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-primary/30 bg-background px-3 text-[13px] font-semibold text-primary">
            Feito → registar
          </button>
        ) : null}
      </div>
      {p.podeEditar && pendente ? (
        <button type="button" onClick={() => acoes.registar({ canal: pendente.canal, em: new Date(pendente.hora), sobre: sobreInicial })}
          className="inline-flex min-h-10 items-center gap-1.5 self-start rounded-lg px-1 text-[13px] font-semibold text-primary underline-offset-2 hover:underline">
          <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />{textoRegistarPendente(pendente, agora.getTime())}
        </button>
      ) : null}
    </div>
  );
}

function LigacaoItem({ l, acoes, mapa, aberto, aoAlternar, children }: {
  l: Ligacao; acoes: AcoesFicha; mapa: MapaDecisao | null; aberto: boolean; aoAlternar: () => void; children?: ReactNode;
}) {
  const idMapa = useId();
  const podeDesligar = l.podeEditar && (!!l.manual || !!l.campoGanha);
  const explicacao = l.podeEditar && !podeDesligar && deCampo(l) ? `Desligar: muda-se no formulário ${l.tipo === "lead" ? "da lead" : "do edifício"}.` : null;
  return (
    <li data-ligacao={`${l.tipo}:${l.id}`} className="rounded-xl border border-[var(--bmg-line2)] px-3 py-2.5">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-primary/10 text-primary"><Building2 className="h-[18px] w-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{l.nome}</p>
          <p className="text-xs text-muted-foreground">{l.estado}</p>
          {l.nota ? <p className="text-xs italic text-muted-foreground">{l.nota}</p> : null}
          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            {l.href ? (
              <Link to={l.href} className="inline-flex min-h-6 items-center text-xs font-semibold text-primary underline-offset-2 hover:underline">
                {l.tipo === "lead" ? "Abrir a lead →" : "Abrir o edifício →"}{" "}<span className="sr-only">{l.nome}</span>
              </Link>
            ) : null}
            {mapa ? (
              <button type="button" onClick={aoAlternar} aria-expanded={aberto} aria-controls={aberto ? idMapa : undefined}
                className="inline-flex min-h-6 items-center gap-1 text-xs font-semibold text-primary underline-offset-2 hover:underline">
                Mapa de decisão{" "}<span className="sr-only">· Lead {mapa.lead}</span>
                <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", aberto && "rotate-180")} aria-hidden="true" />
              </button>
            ) : null}
          </span>
        </div>
        <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs",
          l.influencia === "decide" || (!l.influencia && l.papel === "decisor") ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
          {l.influencia ? rotuloInfluencia(l.influencia) : infoPapel(l.papel).naLigacao}
        </span>
        {l.podeEditar ? (
          <MenuMais rotulo={`Mais ações em ${l.nome}`}>
            {(fechar) => (
              <>
                <ItemMenu aoClicar={() => { fechar(); acoes.mudarLigacao(l); }}>
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />Mudar papel{" "}<span className="sr-only">em {l.nome}</span>
                </ItemMenu>
                {podeDesligar ? (
                  <ItemMenu destrutivo desativado={acoes.ocupado} separadoAcima aoClicar={() => { fechar(); acoes.desligar(l); }}>
                    <Unlink className="h-3.5 w-3.5" aria-hidden="true" />Desligar{" "}<span className="sr-only">de {l.nome}</span>
                  </ItemMenu>
                ) : explicacao ? (
                  <ItemMenu desativado separadoAcima><span className="text-xs">{explicacao}</span></ItemMenu>
                ) : null}
              </>
            )}
          </MenuMais>
        ) : null}
      </div>
      {mapa && aberto ? <div id={idMapa}>{children}</div> : null}
    </li>
  );
}

export interface PropsFicha {
  p: PessoaBmg;
  agora: Date;
  hoje: string;
  passo: Passo | null;
  portalLido: boolean;
  extra: readonly Evento[];
  acoes: AcoesFicha;
  erro: string | null;
  org: string | null;
  empresaDe: (id: string | null) => string | null;
  mapas: readonly MapaDecisao[];
  vistasMapa: (leadId: string) => number | null;
  editarNoMapa: (leadId: string, nomeLead: string) => (pessoaId: string) => void;
  podeLigarNoMapa: (leadId: string) => (pessoaId: string) => boolean;
  /** A ação rápida feita a esta pessoa, ainda por registar. */
  pendente: AcaoPendente | null;
  /** Telemóvel: a ficha é um ecrã próprio, com «Voltar» e a barra de ações em baixo. */
  aoVoltar?: () => void;
}

export const FichaPessoa = forwardRef<HTMLHeadingElement, PropsFicha>(function FichaPessoa(
  { p, agora, hoje, passo, portalLido, extra, acoes, erro, org, empresaDe, mapas, vistasMapa, editarNoMapa, podeLigarNoMapa, pendente, aoVoltar }, refTitulo,
) {
  // a leitura só traz o portal da empresa ativa: de uma pessoa de outra empresa (ex.: uma filha) não se diz nada sobre o portal
  const daEmpresaAtiva = !!org && p.organizationId === org;
  const portal = daEmpresaAtiva ? textoPortal(p, portalLido) : null;
  const empresa = empresaDe(p.organizationId);
  const portalNoutra = !daEmpresaAtiva && portalLido ? empresa : null;
  const filha = !!p.organizationId && !!org && p.organizationId !== org && !!empresa;
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(new Set());
  const alternar = (id: string) => setAbertos((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const t = temperatura(p, agora);
  const convidar = daEmpresaAtiva && !!acoes.portal && podeConvidar(p);
  const reenviar = daEmpresaAtiva && !!acoes.portal && p.portal?.estado === "convidado";
  const temMenu = p.podeEditar || !!p.telefone || !!p.email;

  return (
    <aside aria-label="Ficha da pessoa" className={cn("flex min-w-0 flex-col gap-3.5", aoVoltar && "pb-24")}>
      {aoVoltar ? (
        <button type="button" onClick={aoVoltar} className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm font-semibold text-primary">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />Voltar à lista
        </button>
      ) : null}
      <div className="bmg-painel flex flex-col gap-3.5 p-5">
        <div className="flex items-start gap-3.5">
          <Avatar nome={p.nome} empresa={empresa} tamanho={56} />
          <div className="min-w-0 flex-1">
            <h2 ref={refTitulo} tabIndex={-1} className="text-[22px] font-semibold leading-tight focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">{p.nome}</h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>{textoPapel(p)}</span>{filha ? <ChipEmpresa nome={empresa} /> : null}
            </p>
            {p.entidades.length ? <p className="text-sm text-muted-foreground">{p.entidades.join(" · ")}</p> : null}
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px]">
              <PilulaTemperatura t={t} />
              {t === "sem" ? <span className="text-muted-foreground">Ainda sem contacto com data</span>
                : <span className="text-muted-foreground">{" "}<span className="sr-only">· </span>{textoTemperatura(p, agora).replace(/^[^·]+· /, "")}</span>}
            </p>
          </div>
        </div>

        {/* os contactos escritos (com o número/endereço à vista) e o estado do portal */}
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          {p.telefone ? (hrefTel(p.telefone) ? (
            <a href={hrefTel(p.telefone)!} onClick={() => acoes.contactar("telefone")} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-muted px-3 text-foreground no-underline">
              <span className="sr-only">Telefonar para</span>{" "}{p.telefone}
            </a>
          ) : <span className="inline-flex min-h-9 items-center rounded-lg bg-muted px-3">{p.telefone}</span>) : null}
          {p.email ? (hrefEmail(p.email) ? (
            <a href={hrefEmail(p.email)!} onClick={() => acoes.contactar("email")} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-muted px-3 text-foreground no-underline">
              <span className="sr-only">Escrever para</span>{" "}{p.email}
            </a>
          ) : <span className="inline-flex min-h-9 items-center rounded-lg bg-muted px-3" title="Email com formato inválido">{p.email}</span>) : null}
          {portal ? <span data-portal><Selo tom={portal.ativo ? "ok" : "neutral"}>{portal.texto}</Selo></span> : null}
          {portalNoutra ? <span className="inline-flex min-h-9 items-center text-xs text-muted-foreground">O portal desta pessoa gere-se na empresa {portalNoutra}.</span> : null}
        </div>

        {/* a barra de ações */}
        <div className="flex flex-wrap items-center gap-2">
          {aoVoltar ? null : <AcoesRapidas p={p} aoContactar={acoes.contactar} comTexto />}
          {p.podeEditar ? (
            <button type="button" onClick={() => acoes.registar()} className="bmg-btn-pri inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-semibold">
              <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />Registar contacto
            </button>
          ) : null}
          {p.podeEditar ? (
            <Button type="button" variant="outline" className="min-h-11 gap-1.5" onClick={acoes.editar}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />Editar{" "}<span className="sr-only">{p.nome}</span>
            </Button>
          ) : null}
          {convidar ? (
            <Button type="button" variant="outline" className="min-h-11 gap-1.5" onClick={acoes.portal!.convidar} disabled={!p.email}
              aria-describedby={p.email ? undefined : "ficha-portal-sem-email"}>
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />Convidar para o portal
            </Button>
          ) : null}
          {reenviar ? (
            <Button type="button" variant="outline" className="min-h-11 gap-1.5" onClick={acoes.portal!.reenviar} disabled={acoes.portal!.reenviando}>
              <Send className="h-3.5 w-3.5" aria-hidden="true" />{acoes.portal!.reenviando ? "A enviar…" : "Reenviar convite"}
            </Button>
          ) : null}
          {temMenu ? (
            <MenuMais rotulo={`Mais ações para ${p.nome}`}>
              {(fechar) => (
                <>
                  {p.telefone ? <ItemMenu aoClicar={() => { fechar(); copiar(p.telefone!, "Telefone"); }}><Copy className="h-3.5 w-3.5" aria-hidden="true" />Copiar telefone</ItemMenu> : null}
                  {p.email ? <ItemMenu aoClicar={() => { fechar(); copiar(p.email!, "Email"); }}><Copy className="h-3.5 w-3.5" aria-hidden="true" />Copiar email</ItemMenu> : null}
                  {p.podeEditar ? (
                    <ItemMenu destrutivo desativado={acoes.ocupado} separadoAcima={!!p.telefone || !!p.email} aoClicar={() => { fechar(); acoes.apagar(); }}>
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Apagar{" "}<span className="sr-only">{p.nome}</span>
                    </ItemMenu>
                  ) : null}
                </>
              )}
            </MenuMais>
          ) : null}
        </div>
        {convidar && !p.email ? <p id="ficha-portal-sem-email" className="-mt-1.5 text-xs text-muted-foreground">Precisa de email: acrescente-o em «Editar».</p> : null}

        {erro ? (
          <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />{erro}
          </p>
        ) : null}

        <CartaoPasso p={p} passo={passo} hoje={hoje} pendente={pendente} agora={agora} acoes={acoes} />

        {p.avisos.map((a) => (
          <p key={a.texto} role="note" className="rounded-xl bg-[var(--bmg-quente-f)] px-3.5 py-2.5 text-[13px] text-[var(--bmg-warn)]">{a.texto}</p>
        ))}
      </div>

      <section aria-labelledby="pessoa-ligacoes" className="bmg-painel px-5 py-4">
        <h3 id="pessoa-ligacoes" className="mb-3 text-base">Edifícios e leads</h3>
        {p.ligacoes.length ? (
          <ul className="flex flex-col gap-2.5">
            {p.ligacoes.map((l) => {
              const m = l.tipo === "lead" ? mapas.find((x) => x.leadId === l.id) ?? null : null;
              return (
                <LigacaoItem key={`${l.tipo}:${l.id}`} l={l} acoes={acoes} mapa={m} aberto={!!m && abertos.has(m.leadId)} aoAlternar={() => m && alternar(m.leadId)}>
                  {m ? <SeccaoMapa m={m} vistas={vistasMapa(m.leadId)} aoEditar={editarNoMapa(m.leadId, m.lead)} podeLigar={podeLigarNoMapa(m.leadId)} /> : null}
                </LigacaoItem>
              );
            })}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Sem edifícios nem leads ligados.</p>}
        {p.podeEditar && acoes.ligar ? (
          <button type="button" onClick={acoes.ligar} className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-primary">
            <Link2 className="h-4 w-4" aria-hidden="true" />+ Ligar a edifício ou lead
          </button>
        ) : null}
      </section>

      <Atividade p={p} agora={agora} extra={extra} />

      {aoVoltar ? (
        <nav aria-label="Ações rápidas" className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-center gap-2 border-t border-[var(--bmg-line2,hsl(var(--border)))] bg-background/95 px-3 py-2.5 backdrop-blur">
          <AcoesRapidas p={p} aoContactar={acoes.contactar} comTexto />
          {p.podeEditar ? (
            <button type="button" onClick={() => acoes.registar()} className="bmg-btn-pri inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-semibold">
              <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />Registar
            </button>
          ) : null}
        </nav>
      ) : null}
    </aside>
  );
});
