// BMG-Services (CRM → Pessoas, fase 1, 21/12; fase 2, 22/12: lido de uma vez por bmg_ler_pessoas): o ecrã «Pessoas» das empresas
// BMG (maquete aprovada vault/maquetes/crm-pessoas-bmg). Os contactos dos clientes — quem decide, quem administra e quem vive nos
// edifícios — vindos das Leads de edifícios, das fichas dos edifícios e do portal do cliente, ligados às leads e aos edifícios.
// Fatia B (22/12): «+ Nova pessoa», editar e apagar, o papel/influência/nota em cada lead e edifício (também no mapa de decisão:
// Decide / Filtra / Influencia), ligar e desligar, e «Registar contacto». Sem colaboradores nem utilizadores da Olyvia.
// Redesenho (22/12, aprovado): «A contactar» (a fila do próximo passo por dia) / «Todas», temperatura pelo último contacto, filtros
// com contagens e vistas guardadas, estado no URL (o Voltar funciona), lista + ficha lado a lado (≥ 1024 px) ou ficha como ecrã
// próprio no telemóvel, ações rápidas com «Como correu?». A leitura (usePessoasBmg) e as escritas (escritaPessoas) são as mesmas.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { CalendarClock, CopyCheck, ListTodo, Plus, RefreshCw, Snowflake, TriangleAlert, Upload, Users, CalendarDays } from "lucide-react";
import { mensagemBmg } from "@/hooks/bmg/rpcBmg";
import { useOrgAtiva } from "@/hooks/bmg/escritaBmg";
import { useConvidarPortal } from "@/hooks/bmg/usePortalGestao";
import { useConfirmar } from "../edificio/Confirmar";
import { useCompany } from "@/contexts/CompanyContext";
import { moduloVisivel, type MapaModulos } from "@/lib/modulosOrg";
import { Cabecalho, Carregando, EmPreparacao, KpiRico, LinhaHoje, PERM_BMG, Segmento, VazioIlustrado, hojeExtenso, useTemBmg } from "../pecas";
import { contarPapeis, eventosPublicacao, mapaDecisao, type PessoaBmg, type Rotas } from "./pessoasBmg";
import { DialogoLigacao, DialogoPessoa, DialogoRegistar, type AlvoLigacao, type InicialRegistar } from "./DialogosPessoa";
import { DialogoImportar } from "./DialogoImportar";
import { DialogoDuplicados } from "./DialogoDuplicados";
import { textoAviso } from "./duplicados";
import { DialogoConvidarPortal } from "./ConvidarPortal";
import { diaLisboa, useApagarPessoa, useDesligarPessoa, usePermLigar } from "./escritaPessoas";
import { PERM_COMERCIAL, useDuplicados, usePessoasBmg, usePublicacoes } from "./usePessoasBmg";
import {
  FILTROS_VAZIOS, PARAM, apagarVista, armazem, chaveVistas, comoGrupo, comoVista, filaContactar, filtrar, filtrosDoUrl, filtrosParaUrl,
  guardarUltimaVista, guardarVista, lerUltimaVista, lerVistas, nFiltros, opcoesFiltros, passaFiltros, passoDe, temperatura, totalFila, vistaPorOmissao,
  chaveLigacao, type Filtros, type GrupoFila, type Vista, type VistaGuardada,
} from "./aContactar";
import { BarraFiltros, FichasFiltros } from "./FiltrosPessoas";
import { LinhaPessoa, ListaContactar, useRoving } from "./FilaContactar";
import { FichaPessoa, type AcoesFicha } from "./FichaPessoa";
import { BarraComoCorreu, useAcaoPendente } from "./ComoCorreu";
import { BotaoInfo, useAgoraVivo, useLargo, useUtilizadorId } from "./pecasPessoas";

export type { AcoesFicha } from "./FichaPessoa";

const ROTULO_VISTA: Record<Vista, string> = { contactar: "A contactar", todas: "Todas" };
const GRUPOS_TODOS: readonly GrupoFila[] = ["atraso", "hoje", "semana", "semData"];

export function PessoasBmgPagina({ modulos }: { modulos: MapaModulos }) {
  const { activeCompany, companies } = useCompany();
  const empresaDe = (id: string | null) => (id ? (companies ?? []).find((c) => c.id === id)?.name?.trim() || null : null);
  const agora = useAgoraVivo();
  const hoje = diaLisboa(agora);
  const moduloEdificios = moduloVisivel("bmg_edificios", modulos);
  // As ligações só levam às rotas com o módulo ligado (a guarda de /edificios/* manda embora sem ele) e com a permissão da rota.
  const tem = useTemBmg();
  const rotasLeads = moduloEdificios && tem(PERM_COMERCIAL);
  const rotasEdificios = moduloEdificios && tem(PERM_BMG.edificiosVer);
  const rotasBase = useMemo<Rotas>(() => ({ leads: rotasLeads, edificios: rotasEdificios }), [rotasLeads, rotasEdificios]);
  const dados = usePessoasBmg(rotasBase, agora);
  const duplicados = useDuplicados(dados.pessoas, dados.podeEditar);
  const org = useOrgAtiva();
  const utilizador = useUtilizadorId();
  const largo = useLargo();
  const navegar = useNavigate();
  const local = useLocation();

  /* ---------- o estado no URL: filtros, vista, grupo e pessoa ---------- */
  const [sp, setSp] = useSearchParams();
  const filtrosUrl = useMemo(() => filtrosDoUrl(sp), [sp]);
  // um filtro de ligação que já não existe nas pessoas lidas (outra empresa, vista antiga) não conta — e sai do URL (efeito em baixo)
  const ligacoesConhecidas = useMemo(() => new Set(dados.pessoas.flatMap((p) => p.ligacoes.map(chaveLigacao))), [dados.pessoas]);
  const lidas = !dados.carregando && !dados.erro && !dados.semAcesso && !dados.emPreparacao;
  const ligacaoOrfa = lidas && !!filtrosUrl.ligacao && !ligacoesConhecidas.has(filtrosUrl.ligacao);
  const filtros = useMemo(() => (ligacaoOrfa ? { ...filtrosUrl, ligacao: null } : filtrosUrl), [filtrosUrl, ligacaoOrfa]);
  const mudarUrl = (f: (n: URLSearchParams) => void, opcoes?: { push?: boolean }) =>
    setSp((atual) => { const n = new URLSearchParams(atual); f(n); return n; }, { replace: !opcoes?.push, state: opcoes?.push ? { pessoasBmg: true } : local.state });
  // a vista e os filtros mudam-se sem mexer na pessoa: só fica no URL a que o utilizador escolheu (ou que já lá vinha); a mostrada por
  // omissão (a 1.ª da lista, no ecrã largo) acompanha a lista
  const mudarVistaUrl = (f: (n: URLSearchParams) => void) => mudarUrl(f);
  const mudarFiltros = (f: Filtros) => mudarVistaUrl((n) => { const c = filtrosParaUrl(f, n); [...n.keys()].forEach((k) => n.delete(k)); c.forEach((v, k) => n.set(k, v)); });
  useEffect(() => {
    if (ligacaoOrfa) mudarUrl((n) => n.delete(PARAM.ligacao));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ligacaoOrfa]);

  const [dialogo, setDialogo] = useState<
    | { t: "pessoa"; pessoa: PessoaBmg | null }
    | { t: "ligacao"; pessoa: PessoaBmg; alvo: AlvoLigacao | null; titulo?: string }
    | { t: "registar"; pessoa: PessoaBmg; inicial?: InicialRegistar }
    | { t: "importar" }
    | { t: "duplicados" }
    | { t: "portal"; pessoa: PessoaBmg }
    | null
  >(null);
  const [erroFicha, setErroFicha] = useState<string | null>(null);
  const { confirmar, dialogo: dialogoConfirmar } = useConfirmar();
  const apagar = useApagarPessoa();
  const desligar = useDesligarPessoa();
  const reenviar = useConvidarPortal();
  const [aReenviar, setAReenviar] = useState<ReadonlySet<string>>(new Set());
  const pendente = useAcaoPendente();
  const pesquisaRef = useRef<HTMLInputElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const [mostrarFora, setMostrarFora] = useState<string | null>(null);

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Pessoas"; return () => { document.title = antes; }; }, []);

  /* ---------- a fila, a vista e a lista ---------- */
  const filaToda = useMemo(() => filaContactar(dados.pessoas, agora), [dados.pessoas, agora]);
  const filtradas = useMemo(() => filtrar(dados.pessoas, filtros, agora), [dados.pessoas, filtros, agora]);
  const fila = useMemo(() => filaContactar(filtradas, agora), [filtradas, agora]);
  const opcoes = useMemo(() => opcoesFiltros(dados.pessoas, filtros, agora), [dados.pessoas, filtros, agora]);
  // os cartões por papel contam todas as pessoas, como antes (total e «a tratar»)
  const contagens = useMemo(() => contarPapeis(dados.pessoas), [dados.pessoas]);
  const frios = useMemo(() => dados.pessoas.filter((p) => passaFiltros(p, filtros, agora, "temperatura") && temperatura(p, agora) === "frio").length,
    [dados.pessoas, filtros, agora]);
  const ultima = useMemo(() => lerUltimaVista(armazem("local"), org), [org]);
  // a vista por omissão decide-se uma vez, com os dados lidos (registar um contacto não a faz saltar de vista)
  const vistaInicial = useRef<Vista | null>(null);
  // trocar de empresa: os filtros, a vista e a pessoa eram da outra — limpa o URL e volta a decidir a vista
  const orgAntes = useRef(org);
  useEffect(() => {
    if (orgAntes.current && org && orgAntes.current !== org) {
      vistaInicial.current = null;
      setSp(new URLSearchParams(), { replace: true });
    }
    orgAntes.current = org;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [org]);
  const porOmissao = vistaPorOmissao(filaToda, ultima);
  if (!vistaInicial.current && !dados.carregando && dados.pessoas.length) vistaInicial.current = porOmissao;
  const vista: Vista = comoVista(sp.get(PARAM.vista)) ?? vistaInicial.current ?? porOmissao;
  const grupo = vista === "contactar" ? comoGrupo(sp.get(PARAM.grupo)) : null;
  const grupos = useMemo<readonly GrupoFila[]>(() => (grupo ? [grupo] : GRUPOS_TODOS), [grupo]);
  const mudarVista = (v: Vista) => { guardarUltimaVista(armazem("local"), org, v); mudarVistaUrl((n) => { n.set(PARAM.vista, v); n.delete(PARAM.grupo); }); };

  const idsLista = useMemo(() => (vista === "contactar"
    ? grupos.flatMap((g) => fila[g].map((x) => x.pessoa.id))
    : filtradas.map((p) => p.id)), [vista, grupos, fila, filtradas]);
  const sel = sp.get(PARAM.pessoa);
  const pedida = sel ? dados.pessoas.find((p) => p.id === sel) ?? null : null;
  // no ecrã largo há sempre uma ficha à vista (a 1.ª da lista); no telemóvel só a pedida (ecrã próprio)
  const escolhida = pedida ?? (largo ? dados.pessoas.find((p) => p.id === idsLista[0]) ?? null : null);
  const foraDaVista = !!escolhida && !idsLista.includes(escolhida.id);
  const datadasVisiveis = grupos.reduce((a, g) => a + (g === "semData" ? 0 : fila[g].length), 0);
  const semDataVisiveis = grupos.includes("semData") ? fila.semData.length : 0;
  const idsTodas = useMemo(() => filtradas.map((p) => p.id), [filtradas]);
  const rovingTodas = useRoving(idsTodas, escolhida?.id ?? null);
  useEffect(() => { setErroFicha(null); }, [escolhida?.id]);

  const escolher = (id: string) => {
    setMostrarFora(null);
    // no telemóvel a ficha é um ecrã próprio: entra no histórico, para o Voltar do sistema regressar à lista
    mudarUrl((n) => n.set(PARAM.pessoa, id), { push: !largo });
    // ao abrir uma pessoa, o foco vai para o nome dela na ficha (depois de a ficha nova estar desenhada)
    window.setTimeout(() => tituloRef.current?.focus(), 0);
  };
  /** Mostra a pessoa sem mexer nos filtros (fora da vista, a lista avisa). */
  const abrir = (id: string): boolean => {
    if (!dados.pessoas.some((p) => p.id === id)) return false;
    escolher(id);
    return true;
  };
  // juntar duas pessoas: se a ficha aberta (no URL) for a da que saiu, passa para a que ficou
  const [juntadas, setJuntadas] = useState<Readonly<Record<string, string>>>({});
  const ficou = sel ? juntadas[sel] : undefined;
  useEffect(() => {
    if (ficou) mudarUrl((n) => n.set(PARAM.pessoa, ficou));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ficou]);
  const voltar = () => {
    if ((local.state as { pessoasBmg?: boolean } | null)?.pessoasBmg) navegar(-1);
    else mudarUrl((n) => n.delete(PARAM.pessoa));
  };

  /* ---------- as ações da ficha ---------- */
  const permLigar = usePermLigar();
  // o erro de apagar/desligar só aparece se a mesma pessoa ainda estiver escolhida
  const escolhidaRef = useRef<string | null>(null);
  escolhidaRef.current = escolhida?.id ?? null;
  const erroDe = (id: string) => (e: unknown) => { if (escolhidaRef.current === id) setErroFicha(mensagemBmg(e)); };

  const acoes: AcoesFicha | null = escolhida ? {
    editar: () => setDialogo({ t: "pessoa", pessoa: escolhida }),
    registar: (inicial) => setDialogo({ t: "registar", pessoa: escolhida, inicial }),
    contactar: (canal) => pendente.marcar(escolhida.id, canal),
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
        apagar.mutateAsync(escolhida.id).then(() => mudarUrl((n) => n.delete(PARAM.pessoa)), erroDe(escolhida.id));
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

  /* ---------- o mapa de decisão e as publicações (só das leads da pessoa escolhida) ---------- */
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

  /* ---------- vistas guardadas ---------- */
  const chave = chaveVistas(utilizador, org);
  const [vistas, setVistas] = useState<VistaGuardada[]>([]);
  useEffect(() => { setVistas(lerVistas(armazem("local"), chave)); }, [chave]);
  const aplicarVista = (v: VistaGuardada) => {
    guardarUltimaVista(armazem("local"), org, v.vista);
    mudarVistaUrl((n) => { const c = filtrosParaUrl(v.filtros, n); [...n.keys()].forEach((k) => n.delete(k)); c.forEach((x, k) => n.set(k, x)); n.set(PARAM.vista, v.vista); n.delete(PARAM.grupo); });
  };

  /* ---------- «Como correu?» ---------- */
  const pessoaPendente = pendente.acao ? dados.pessoas.find((p) => p.id === pendente.acao!.pessoaId) ?? null : null;
  const registarPendente = () => {
    if (!pendente.acao || !pessoaPendente) return;
    pendente.esconder();
    setDialogo({ t: "registar", pessoa: pessoaPendente, inicial: { canal: pendente.acao.canal, em: new Date(pendente.acao.hora) } });
  };

  const novaPessoa = dados.podeEditar && !!org;
  const n = nFiltros(filtros);
  const nLista = vista === "contactar" ? datadasVisiveis : filtradas.length;
  const linhaHoje = `${hojeExtenso(agora)} · ${filaToda.atraso.length + filaToda.hoje.length
    ? [filaToda.atraso.length ? `${filaToda.atraso.length} em atraso` : null, filaToda.hoje.length ? `${filaToda.hoje.length} hoje` : null].filter(Boolean).join(", ")
    : "nada em atraso nem para hoje"}`;
  const kpiGrupo = (g: Exclude<GrupoFila, "semData">) => () => mudarVistaUrl((x) => { if (grupo === g) x.delete(PARAM.grupo); else x.set(PARAM.grupo, g); });
  const verFrios = () => { guardarUltimaVista(armazem("local"), org, "todas"); mudarVistaUrl((x) => { x.set(PARAM.temperatura, "frio"); x.set(PARAM.vista, "todas"); x.delete(PARAM.grupo); }); };

  const semResultados = (
    <VazioIlustrado titulo="Nenhuma pessoa com este filtro." texto="Tire um dos filtros ou procure outro nome, edifício ou telefone." className="m-4">
      <FichasFiltros filtros={filtros} opcoes={opcoes} aoMudar={mudarFiltros} />
      <button type="button" className="min-h-11 text-sm font-semibold text-primary" onClick={() => mudarFiltros(FILTROS_VAZIOS)}>Limpar filtros</button>
    </VazioIlustrado>
  );
  const linhaFora = escolhida && foraDaVista && mostrarFora === escolhida.id ? (
    <ul aria-label="Fora da vista"><LinhaPessoa p={escolhida} ativa foco={false} agora={agora} empresa={empresaDe(escolhida.organizationId)} aoEscolher={() => undefined} foraDaVista /></ul>
  ) : null;

  const corpoLista = (
    <section aria-label="Lista de pessoas" className="bmg-painel min-w-0 overflow-hidden lg:sticky lg:top-4 lg:flex lg:max-h-[calc(100vh-2rem)] lg:flex-col">
      {escolhida && foraDaVista && pedida && mostrarFora !== escolhida.id ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--bmg-line)] bg-muted/60 px-4 py-2.5 text-[13px]">
          <span><strong>{escolhida.nome}</strong> não cumpre a vista atual</span>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => setMostrarFora(escolhida.id)} className="min-h-8 text-primary underline-offset-2 hover:underline">Mostrar na mesma</button>
        </p>
      ) : null}
      <div className="min-h-0 flex-1 lg:overflow-y-auto">
        {vista === "contactar" ? (
          datadasVisiveis ? (
            <>
              {!grupo && fila.atraso.length + fila.hoje.length === 0 ? (
                <p className="border-b border-[var(--bmg-line)] px-4 py-2.5 text-[13px] text-muted-foreground">Nada em atraso nem para hoje.</p>
              ) : null}
              <ListaContactar fila={fila} grupos={grupos} hoje={hoje} agora={agora} escolhidaId={escolhida?.id ?? null} fixada={linhaFora}
                aoEscolher={escolher} aoContactar={(p, c) => pendente.marcar(p.id, c)} />
            </>
          ) : n && !semDataVisiveis ? semResultados : !dados.pessoas.some((p) => passoDe(p)) ? (
            <>{linhaFora}<VazioIlustrado titulo="Ainda sem próximos passos marcados." className="m-4"
              texto="Ao registar um contacto, marque o próximo passo e a data: a pessoa aparece aqui no dia certo." /></>
          ) : (
            <>
              {linhaFora}
              <VazioIlustrado className="m-4"
                titulo={semDataVisiveis ? "Nada com data em atraso, hoje ou esta semana." : "Nada em atraso nem para hoje."}
                texto={semDataVisiveis
                  ? `Só há ${semDataVisiveis === 1 ? "1 passo sem data" : `${semDataVisiveis} passos sem data`}: estão em «Sem data», aqui em baixo.`
                  : grupo ? "Nada neste grupo. Veja os outros dias em «A contactar»." : "Os próximos passos marcados para depois desta semana aparecem aqui quando chegar a altura."}>
                {frios ? (
                  <button type="button" onClick={verFrios} className="min-h-11 text-sm font-semibold text-primary underline-offset-2 hover:underline">
                    Ver {frios === 1 ? "1 pessoa sem contacto" : `${frios} pessoas sem contacto`} há mais de 30 dias
                  </button>
                ) : null}
              </VazioIlustrado>
              {semDataVisiveis ? (
                <ListaContactar fila={fila} grupos={["semData"]} hoje={hoje} agora={agora} escolhidaId={escolhida?.id ?? null} fixada={null}
                  aoEscolher={escolher} aoContactar={(p, c) => pendente.marcar(p.id, c)} />
              ) : null}
            </>
          )
        ) : filtradas.length || linhaFora ? (
          <div onKeyDown={rovingTodas.aoTeclar}>
            {linhaFora}
            <ul>
              {filtradas.map((p) => (
                <LinhaPessoa key={p.id} p={p} ativa={p.id === escolhida?.id} agora={agora} empresa={empresaDe(p.organizationId)} aoEscolher={() => escolher(p.id)}
                  foco={p.id === rovingTodas.foco} aoFocar={() => rovingTodas.aoFocar(p.id)} />
              ))}
            </ul>
            {!filtradas.length ? semResultados : null}
          </div>
        ) : semResultados}
      </div>
    </section>
  );

  const ficha = escolhida && acoes ? (
    <FichaPessoa key={escolhida.id} ref={tituloRef} p={escolhida} agora={agora} hoje={hoje} passo={passoDe(escolhida)} portalLido={dados.fontes.portal} extra={extra} acoes={acoes}
      erro={erroFicha} org={org} empresaDe={empresaDe} mapas={mapas} vistasMapa={(id) => publicacoes.get(id)?.vistas ?? null}
      editarNoMapa={editarNoMapa} podeLigarNoMapa={podeLigarNoMapa}
      pendente={pendente.acao && pendente.acao.pessoaId === escolhida.id ? pendente.acao : null}
      aoVoltar={largo ? undefined : voltar} />
  ) : null;

  const fichaMovel = !largo && !!pedida;

  return (
    <div className="bmg-mod bmg-entra" data-testid="bmg-pessoas">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-5">
        {fichaMovel ? null : (
          <Cabecalho
            migalha={`CRM${activeCompany?.name ? ` · ${activeCompany.name}` : ""}`}
            titulo="Pessoas"
            texto={(
              <>
                Os contactos dos clientes: quem decide, quem administra e quem vive nos edifícios — ligados às leads e aos edifícios.
                <BotaoInfo rotulo="Mais informação sobre Pessoas">Não inclui colaboradores nem utilizadores da Olyvia — esses estão em Recursos Humanos.</BotaoInfo>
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
        )}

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
        ) : fichaMovel ? ficha : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Segmento rotulo="Mostrar" valor={vista} aoMudar={mudarVista}
                opcoes={[
                  { valor: "contactar", rotulo: `A contactar (${totalFila(fila)})`, icone: ListTodo },
                  { valor: "todas", rotulo: `Todas (${filtradas.length})`, icone: Users },
                ]} />
              {vista === "contactar" ? <LinhaHoje quente={filaToda.atraso.length > 0} className="!m-0">{linhaHoje}</LinhaHoje> : null}
            </div>

            {duplicados.pares.length ? (
              <p className="flex flex-wrap items-center gap-x-2.5 text-[13px] text-muted-foreground" data-testid="aviso-duplicados">
                <CopyCheck className="h-4 w-4 shrink-0" aria-hidden="true" />{textoAviso(duplicados.pares.length)}
                <button type="button" onClick={() => setDialogo({ t: "duplicados" })}
                  className="inline-flex min-h-11 items-center rounded-lg px-1.5 font-semibold text-primary underline-offset-2 hover:underline">
                  Rever{" "}<span className="sr-only">os possíveis duplicados</span>
                </button>
              </p>
            ) : null}

            {vista === "contactar" ? (
              <section aria-label="A contactar" className="bmg-kpis">
                <KpiRico rotulo="Em atraso" valor={fila.atraso.length} icone={TriangleAlert} tom={fila.atraso.length ? "alerta" : undefined}
                  sub={fila.atraso.length ? "Passos com a data já passada" : "Nada em atraso"} subQuente={fila.atraso.length > 0}
                  aoClicar={kpiGrupo("atraso")} ativo={grupo === "atraso"} rotuloAcao="Mostrar só os passos em atraso" style={{ "--i": 0 } as CSSProperties} />
                <KpiRico rotulo="Hoje" valor={fila.hoje.length} icone={CalendarClock} sub={fila.hoje.length ? "Para tratar hoje" : "Nada para hoje"}
                  aoClicar={kpiGrupo("hoje")} ativo={grupo === "hoje"} rotuloAcao="Mostrar só os passos de hoje" style={{ "--i": 1 } as CSSProperties} />
                <KpiRico rotulo="Esta semana" valor={fila.semana.length} icone={CalendarDays} sub="De amanhã a domingo"
                  aoClicar={kpiGrupo("semana")} ativo={grupo === "semana"} rotuloAcao="Mostrar só os passos desta semana" style={{ "--i": 2 } as CSSProperties} />
                <KpiRico rotulo="Sem contacto >30 dias" valor={frios} icone={Snowflake} sub="Ver em «Todas»"
                  aoClicar={verFrios} rotuloAcao="Mostrar as pessoas sem contacto há mais de 30 dias" style={{ "--i": 3 } as CSSProperties} />
              </section>
            ) : (
              <section aria-label="Papéis" className="bmg-kpis">
                {contagens.map((c, i) => (
                  <KpiRico key={c.k} rotulo={c.nome} valor={c.total} sub={c.aTratar ? `${c.aTratar} a tratar` : "Nada pendente"} subQuente={c.aTratar > 0}
                    aoClicar={() => mudarFiltros({ ...filtros, papel: filtros.papel === c.k ? null : c.k })} ativo={filtros.papel === c.k} rotuloAcao={`Mostrar só: ${c.nome}`}
                    className="!py-3" style={{ "--i": i } as CSSProperties} />
                ))}
              </section>
            )}

            <BarraFiltros filtros={filtros} opcoes={opcoes} aoMudar={mudarFiltros} pesquisaRef={pesquisaRef}
              vistas={vistas} aoAplicarVista={aplicarVista}
              aoApagarVista={(nome) => setVistas(apagarVista(armazem("local"), chave, nome))}
              aoGuardarVista={(nome) => { if (utilizador) setVistas(guardarVista(armazem("local"), chave, { nome, filtros, vista })); }}
              comUtilizador={!!utilizador} />

            <p className="sr-only" aria-live="polite">{nLista === 1 ? "1 pessoa" : `${nLista} pessoas`} · vista {ROTULO_VISTA[vista]}</p>

            <div className="grid items-start gap-5 lg:grid-cols-[400px_minmax(0,1fr)]">
              {corpoLista}
              {largo ? <div className="min-w-0 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:pb-2">{ficha}</div> : null}
            </div>
          </>
        )}
      </div>
      <BarraComoCorreu
        pergunta={pendente.perguntar && pessoaPendente?.podeEditar && !dialogo && pendente.acao ? { nome: pessoaPendente.nome, canal: pendente.acao.canal } : null}
        aoRegistar={registarPendente} aoAgoraNao={pendente.esquecer} aoFechar={pendente.esconder} />
      {dialogo?.t === "pessoa" && org ? (
        <DialogoPessoa pessoa={dialogo.pessoa} org={org} aoFechar={() => setDialogo(null)} aoGuardar={(id) => { if (!dialogo.pessoa) escolher(id); }} aoAbrir={abrir} />
      ) : null}
      {dialogo?.t === "ligacao" ? <DialogoLigacao pessoa={dialogo.pessoa} alvo={dialogo.alvo} titulo={dialogo.titulo} aoFechar={() => setDialogo(null)} /> : null}
      {dialogo?.t === "importar" && org ? <DialogoImportar org={org} aoFechar={() => setDialogo(null)} /> : null}
      {dialogo?.t === "duplicados" ? (
        <DialogoDuplicados pares={duplicados.pares} haMais={duplicados.haMais} portalLido={dados.fontes.portal} aoFechar={() => setDialogo(null)}
          aoJuntar={(fica, sai) => setJuntadas((j) => ({ ...j, [sai]: fica }))} />
      ) : null}
      {dialogo?.t === "portal" ? <DialogoConvidarPortal pessoa={dialogo.pessoa} aoFechar={() => setDialogo(null)} /> : null}
      {dialogo?.t === "registar" ? (
        <DialogoRegistar pessoa={dialogo.pessoa} inicial={dialogo.inicial} aoFechar={() => setDialogo(null)}
          aoRegistar={() => { if (pendente.acao && pendente.acao.pessoaId === dialogo.pessoa.id) pendente.esquecer(); }} />
      ) : null}
      {dialogoConfirmar}
    </div>
  );
}

export default PessoasBmgPagina;
