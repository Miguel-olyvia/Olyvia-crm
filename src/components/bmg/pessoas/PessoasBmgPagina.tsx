// BMG-Services (CRM → Pessoas, fase 1, 21/12; fase 2, 22/12: lido de uma vez por bmg_ler_pessoas): o ecrã «Pessoas» das empresas
// BMG (maquete aprovada vault/maquetes/crm-pessoas-bmg). Os contactos dos clientes — quem decide, quem administra e quem vive nos
// edifícios — vindos das Leads de edifícios, das fichas dos edifícios e do portal do cliente, ligados às leads e aos edifícios.
// Só leitura nesta fase: as ações são ligações (abrir a lead, abrir o edifício, telefonar, escrever) e «+ Nova pessoa» leva às
// Leads de edifícios. Sem colaboradores nem utilizadores da Olyvia.
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { Building2, Mail, Phone, Plus, RefreshCw, Search } from "lucide-react";
import { useCompany } from "@/contexts/CompanyContext";
import { moduloVisivel, type MapaModulos } from "@/lib/modulosOrg";
import { cn } from "@/lib/utils";
import { Avatar, Cabecalho, Carregando, EmPreparacao, KpiRico, PERM_BMG, VazioIlustrado, fData, useTemBmg } from "../pecas";
import {
  contarPapeis, eventosPublicacao, filtrarPessoas, infoPapel, mapaDecisao, textoHa, textoPapel, textoPortal,
  type Evento, type MapaDecisao, type Papel, type PessoaBmg, type Rotas, type TomEvento,
} from "./pessoasBmg";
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

function FichaPessoa({ p, agora, portalLido, extra }: { p: PessoaBmg; agora: Date; portalLido: boolean; extra: readonly Evento[] }) {
  const portal = textoPortal(p, portalLido);
  const eventos = useMemo(() => {
    const vistos = new Set(p.eventos.map((e) => `${e.em}|${e.texto}`));
    return [...p.eventos, ...extra.filter((e) => !vistos.has(`${e.em}|${e.texto}`))].sort((a, b) => new Date(b.em).getTime() - new Date(a.em).getTime());
  }, [p.eventos, extra]);
  return (
    <aside aria-label="Ficha da pessoa" className="flex min-w-0 flex-[1_1_440px] flex-col gap-3.5">
      <div className="bmg-painel flex flex-col gap-3.5 p-5">
        <div className="flex items-center gap-3.5">
          <Avatar nome={p.nome} tamanho={56} />
          <div className="min-w-0">
            <h2 className="text-[22px] font-semibold leading-tight">{p.nome}</h2>
            <p className="text-sm text-muted-foreground">{[textoPapel(p), ...p.entidades].join(" · ")}</p>
          </div>
        </div>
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
        </div>
        {p.proximo ? (
          <p className="rounded-xl bg-primary/10 px-3.5 py-3 text-sm"><span className="text-muted-foreground">Próximo passo · </span><strong className="font-semibold">{fData(p.proximo)}</strong></p>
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
                  {l.href ? (
                    <Link to={l.href} className="text-xs font-semibold text-primary underline-offset-2 hover:underline">
                      {l.tipo === "lead" ? "Abrir a lead →" : "Abrir o edifício →"}{" "}<span className="sr-only">{l.nome}</span>
                    </Link>
                  ) : null}
                </div>
                <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs", l.papel === "decisor" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
                  {infoPapel(l.papel).naLigacao}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Sem edifícios nem leads ligados.</p>}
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

function CartaoMapa({ titulo, nome, texto, nota, destaque }: { titulo: string; nome: string; texto?: string; nota?: string | null; destaque?: boolean }) {
  return (
    <div className={cn("rounded-[14px] p-3.5", destaque ? "bg-primary/10" : "bg-muted")}>
      <p className={cn("text-xs font-semibold uppercase tracking-[.04em]", destaque ? "text-primary" : "text-muted-foreground")}>{titulo}</p>
      <p className="mt-1.5 font-semibold">{nome}{texto ? <span className="font-normal text-muted-foreground"> · {texto}</span> : null}</p>
      {nota ? <p className={cn("mt-1 text-[13px]", /^Sem contacto/.test(nota) ? "text-[var(--bmg-warn)]" : "text-muted-foreground")}>{nota}</p> : null}
    </div>
  );
}

function SeccaoMapa({ m, vistas }: { m: MapaDecisao; vistas: number | null }) {
  const linha = [`Etapa: ${m.etapa}`, m.apresentadaEm ? `proposta apresentada a ${fData(m.apresentadaEm)}` : null, vistas ? `vista ${vistas === 1 ? "1 vez" : `${vistas} vezes`} no portal` : null]
    .filter(Boolean).join(" · ");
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
        {m.decide.map((x) => <CartaoMapa key={x.id} titulo="Decide" nome={x.nome} texto={x.texto.replace(/^Decisor( · )?/, "") || undefined} nota={x.nota} destaque />)}
        {m.decisorPorIdentificar ? <CartaoMapa titulo="Decide" nome={m.decisorPorIdentificar} nota="Pessoa por identificar na lead." destaque /> : null}
        {m.contactos.map((x) => <CartaoMapa key={x.id} titulo="Contacto" nome={x.nome} texto={x.texto} nota={x.nota} />)}
      </div>
    </section>
  );
}

export function PessoasBmgPagina({ modulos }: { modulos: MapaModulos }) {
  const { activeCompany } = useCompany();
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

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Pessoas"; return () => { document.title = antes; }; }, []);

  const contagens = useMemo(() => contarPapeis(dados.pessoas), [dados.pessoas]);
  const lista = useMemo(() => filtrarPessoas(dados.pessoas, papel, texto), [dados.pessoas, papel, texto]);
  const escolhida = lista.find((p) => p.id === sel) ?? lista[0] ?? null;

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
  const novaPessoa = rotasLeads && dados.podeCriarLead;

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
            <Link to="/edificios/leads" className="bmg-btn-pri inline-flex min-h-11 items-center gap-1.5 rounded-lg px-[18px] text-sm font-semibold"
              title="Cada pessoa nova entra como contacto de uma lead em Leads de edifícios">
              <Plus className="h-4 w-4" aria-hidden="true" />Nova pessoa{" "}<span className="sr-only">(abre as Leads de edifícios, onde se cria a lead)</span>
            </Link>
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
              {escolhida ? <FichaPessoa p={escolhida} agora={agora} portalLido={dados.fontes.portal} extra={extra} /> : null}
            </div>

            {mapas.map((m) => <SeccaoMapa key={m.leadId} m={m} vistas={publicacoes.get(m.leadId)?.vistas ?? null} />)}
          </>
        )}
      </div>
    </div>
  );
}

export default PessoasBmgPagina;
