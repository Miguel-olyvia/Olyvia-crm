// Negócios (Emylia, Fase 2.3 e 2.4 da migração): o quadro, a lista e a ficha do negócio da Emylia, desde a lead, ligados à base da
// organização ativa. Ao abrir lê o Catálogo (carregarCatalogo) e os negócios (neg_ler_negocios) e monta-os como a Emylia os usa. Cada ação
// do ecrã corre no motor da Emylia (acoes); depois, o que mudou grava-se negócio a negócio (sincronizarNegocios.ts). Um negócio novo nasce
// pela "Nova lead" do CRM. O Pipeline da equipa do RH continua em /pipeline.
// O papel ("A ver como") escolhe-se no «Modo de teste» (super-admin) até os papéis da Emylia estarem ligados aos utilizadores do CRM.
// 28/10 (Fase 3): o Hoje de cada papel (o do técnico é o HojeTecnico) e as Obras (OperacoesSimples: a lista e a página da obra) abrem
// aqui, com o mesmo Estado: o que se faz na obra grava-se pela obra_guardar_negocio, como o resto. O Inventário ainda não.
import { NegocioOuEstudio } from "@/emylia/EstudioEmPagina";
import { VigiaAgentes } from "@/emylia/estudioObra/VigiaAgentes";
import { NaFrente } from "@/emylia/NaFrente";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { FlaskConical } from "lucide-react";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { EnderecoAtivo } from "@/lib/paramUrl";
import { ecraDoEndereco, ecraDoEstado, ecraValido, irParaEcra, mesmoEcra, pesquisaDoEcra } from "@/emylia/enderecoNegocios";
import { EV_ABRIR, EV_FASE, EV_PESQUISA, FASES_NOMES, negocioPorNome, responderOlyvia } from "@/emylia/comandoOlyvia";
import { supabase } from "@/integrations/supabase/client";
import { useCompany } from "@/contexts/CompanyContext";
import { useMinhaPessoa } from "@/hooks/useMinhaPessoa";
import { resolveCurrentBusinessUserId } from "@/lib/identity/resolveBusinessUserId";
import { tecnicosComTrabalho } from "@/emylia/trabalhoObra";
import { TECS, acertarDiaDasObras, acoes, definirPerdaReal, definirPessoaLigada, definirRelogioReal, herdarFaturacao, marcarAutor, PAPEIS, seed, type Aviso, type Estado, type Negocio, type Papel, type Vista } from "@/emylia/motor";
import { semEstruturaDeExemplo } from "@/emylia/v2/custosModelo";
import { anularPerdaReal, mensagemDaPerda, perderNegocioReal } from "@/emylia/real/perdaReal";
import { NegociosSimples } from "@/emylia/NegociosSimples";
import { NegocioSimples } from "@/emylia/NegocioSimples";
import { comTemplatesNosPassos, dadosDaMinuta, type ContextoDosTemplates } from "@/components/pessoas/negocioEmylia/templatesDosPassos";
import { levarAoArranque, RESPOSTA_TESTE, type OpcoesArranque, type ResultadoArranque } from "@/emylia/real/levarAoArranque";
import { lerTemplates, lerTemplatesDoNegocio } from "@/hooks/pessoas/useTemplatesDoNegocio";
import { extractPromptTokens, substituteVariables } from "@/utils/contractVariables";
import { sanitizeRichHtml } from "@/utils/sanitize";
import { nomeEmpresa } from "@/emylia/acessosPortal";
import { PermPortalNegocios } from "@/emylia/PermPortalNegocios";
import { comVisitasDoCrm } from "@/components/pessoas/negocioEmylia/visitasDosPassos";
import { passosSoLeitura } from "@/emylia/passosSoLeitura";
import { HojeSimples } from "@/emylia/HojeSimples";
import { HojeTecnico, SemTecnicoLigado } from "@/emylia/HojeTecnico";
import { OperacoesSimples } from "@/emylia/OperacoesSimples";
import type { Ctx } from "@/emylia/pecas";
import { carregarCatalogo } from "@/emylia/real/carregarCatalogo";
import { limparCatalogoLido } from "@/emylia/real/catalogoLeve";
import { carregarCamposConfig, lerCamposConfig, lerCamposConfigBase } from "@/emylia/real/camposConfig";
import { definirEfeitosCampos, definirGravarEfeitos } from "@/emylia/efeitosLevantamento";
import { aplicarAgenda, aplicarCompromissos, carregarAgendaReal, carregarVisitasCrm, equipaReal, tecnicoDaConta } from "@/emylia/real/agendaReal";
import { definirVisitasCrm } from "@/emylia/equipa/visitasCrm";
import { definirEquipaReal } from "@/emylia/equipa/membros";
import { definirRhDaAgenda } from "@/emylia/equipa/rhDaAgenda";
import { definirCriadorContas, definirModoReal, definirResultadoConta, emailDaFicha, telefoneDaFicha, type EnvioAcesso, type ResultadoConta } from "@/emylia/acessosPortal";
import { marcarContaPortal } from "@/emylia/estadoContaPortal";
import { documentosDoNegocio, enviarAoPortal } from "@/emylia/real/portalReal";
import { definirModoTeste, podeModoTeste, simularCliente, simularFornecedor } from "@/emylia/real/modoTeste";
import { garantirMateriaisTeste, textoGarantir } from "@/emylia/real/materiaisTeste";
// FERRAMENTAS-TESTE (temporário, remover antes da main)
import { definirSimularClienteTeste, podeSimularClienteTeste } from "@/emylia/real/modoTeste";
import { definirGuardarCliente } from "@/emylia/EditarCliente";
import { linkEntityEmail, linkEntityPhone } from "@/utils/entityContactSync";
import { gravarMoradaPrincipal } from "@/emylia/real/gravarMoradaDaEntidade";
import { definirMoradaDaEntidade } from "@/emylia/MoradaDeQuemPede";
import { definirEncomendasReais, lerEncomendasReais } from "@/emylia/real/encomendaReal";
import { refNegocio } from "@/emylia/inventario/ponteNegocios";
import { lerFaturaErp } from "@/emylia/erpEticadata";
import { AVISO_FORA_DO_AMBITO, avisoDaFase, codigosDaFase, definirVerCustos, faltaDaFase, podeNeg } from "@/emylia/permissoes";
import { usePermissions } from "@/hooks/usePermissions";
import { usePodeVerCustos } from "@/hooks/usePodeVerCustos";
import { lerPermissoesReais, usePermissoesReaisNegocio } from "@/emylia/real/usePermissoesReais";
import { useSimularFuncao } from "@/emylia/real/simularFuncao";
import type { NegocioLido } from "@/emylia/real/negocioBase";
import { definirFotosObraDoPortal } from "@/emylia/real/obraFotosReal";
import { garantirServicosDosNegocios } from "@/emylia/real/negocioReal";
import { lerMoradaDaEntidade, lerMoradasDasPessoas, sugerirMoradas } from "@/emylia/real/moradaDaLead";
import { gravarDadosDaLead, lerDadosDasLeads, type FonteLead } from "@/emylia/real/dadosDaLead";
import { definirGuardarDadosLead, definirPodeAtribuirLead } from "@/emylia/DadosDaLead";
import { usePodeAtribuirComercial } from "@/hooks/pessoas/usePodeAtribuirComercial";
import { useVisitasDoNegocio } from "@/hooks/pessoas/useVisitasDoNegocio";
import { lerComerciais } from "@/hooks/pessoas/novaLead/comerciaisNovaLead";
import { procurarDuplicados } from "@/hooks/pessoas/novaLead/duplicadosNovaLead";
import { useRetratoEcra } from "@/emylia/real/retratoEcra";
import { horaDaLeituraDasObras, idsServico, lerNegocios, lerObras, montarNegocios, MSG_ALTERADO_NOUTRO_LADO, pedirNegocios, negocioParaOEcra, type IdsServico } from "@/emylia/real/negocioBase";
import { aplicarRececao, aplicarResposta, lerRececoes, lerRespostas, marcarRespostas, publicarVistas, type VistasGravadas } from "@/emylia/real/vistaCliente";
import { avisarCliente } from "@/emylia/real/avisosCliente";
import { fotografarNegocios, gravarMudancas, juntarFotografia, juntarObrasDaBase, renumerar, type RefNegocio } from "@/emylia/real/sincronizarNegocios";
import { criarReleituraObras, type ReleituraObras } from "@/emylia/real/releituraObras";
import { iniciarReleituraPeriodica } from "@/emylia/real/relerObrasPeriodico";
import { desligarEstudio } from "@/pages/prototipo-estudio/projetoGuardado";
import { contratosDasEcs, lerProntidoes, ligacaoInventario } from "@/emylia/real/inventarioReal";
import { aoMudarProntidao } from "@/emylia/inventario/prontidaoReal";
import { definirOrgErp } from "@/emylia/erpEticadata";
import { usePaginaInteira } from "@/hooks/usePaginaInteira";
import { aplicarNomesPapeis, aplicarPermissoesReais, definirPapeisEscolhiveis, aplicarGestoresObra, lerGestoresObra, lerMeusPapeis, papeisPermitidos, papelDeAbertura, reporNomesPapeis, VISTAS_NEGOCIO, type MeusPapeis } from "@/emylia/real/papeisReal";
import { atribuirPorAtribuir, tecnicosDepois } from "@/emylia/preparacaoObra";
import { aprovarPoReal, definirAprovadorPo, definirPedidorFalta, pedirFaltaReal, textoPedido } from "@/emylia/real/encomendaReal";
import { definirAjusteReal, desfazerAjusteReal } from "@/emylia/encomendasAjuste";
import { definirMateriaisReais } from "@/emylia/tarefasValidador";
import { lerCatalogo } from "@/emylia/v2/catalogoStore";
import { libertarSecundarios } from "@/lib/prioridadeCarga";
import { definirEstadoVivo } from "@/emylia/estadoVivo";
import { carregarEquipasObra } from "@/emylia/equipa/equipasObra";
import { aplicarFaturacao, lerFaturacaoDaFicha, precisaDaFicha } from "@/emylia/real/faturacaoDaFicha";
import { definirDadosPagamento, lerDadosPagamento } from "@/emylia/pagamentoCliente";
import { ImportarObra } from "@/emylia/importarObra/ImportarObra";
import { anexarFicheirosDaObra, contratoAssinadoDe, fecharVendaImportada } from "@/emylia/real/importarObraReal";
import { CATALOGO_TODO } from "@/emylia/catalogo";
import type { ObraImportada } from "@/emylia/importarObra/tipos";
import type { FicheiroObra } from "@/emylia/real/importarObraReal";
import "@/emylia/prototipo.css";
import "@/emylia/blocosPagina.css";

interface Toast extends Aviso { id: number }
type Gravacao = { k: "parado" } | { k: "a-gravar" } | { k: "gravado"; n: number } | { k: "erro"; t: string };
const VISTAS = new Set(["negocios", "negocio", "hoje", "operacoes"]);
/** As vistas da Emylia que abrem uma página da Olyvia: as Pessoas do CRM, as encomendas de cliente do Inventário e o Catálogo e custos. */
const PAGINA_REAL: Partial<Record<Vista, string>> = {
  pessoas: "/pessoas", leads: "/pessoas", clientes: "/pessoas", inventario: "/client-orders", catalogo: "/catalogo/servicos",
};
/** 4/12 (Rúben: «parece um site a abrir dentro do site»): os separadores (Hoje, Negócios, Operações) e as ligações (Pessoas, Inventário,
 *  Equipas de obra, Catálogo e custos) saíram do topo: tudo se abre pelo menu lateral e pelo endereço (?vista=hoje, ?vista=operacoes).
 *  O «Modo de teste» do super-admin fica fechado por omissão; aberto, continua aberto nesta sessão do browser (as outras páginas e o voltar). */
const CHAVE_MODO_TESTE = "olyvia.modoTeste.aberto";
const lerModoTesteAberto = (): boolean => { try { return sessionStorage.getItem(CHAVE_MODO_TESTE) === "1"; } catch { return false; } };

/** 10/11: a permissão que a rota de cada página real pede (ProtectedRoute em App.tsx) e o nome com que se avisa. As rotas só olham para o
 *  perfil da Olyvia: sem ela, a ligação levava a «Acesso negado». */
const PERM_PAGINA: readonly [string, string, string][] = [["/client-orders", "client_orders.view", "as encomendas de cliente"],
  ["/receiving", "receiving.view", "a Receção"], ["/purchase-orders", "purchase_orders.view", "as encomendas a fornecedor"],
  ["/catalogo", "services.view", "o Catálogo e custos"], ["/pessoas", "pessoas.view", "as Pessoas"]];
const permDaPagina = (url: string): readonly [string, string, string] | null =>
  PERM_PAGINA.find(([rota]) => url === rota || url.startsWith(rota + "?") || url.startsWith(rota + "/")) ?? null;

/** `vistaInicial`: a vista ao abrir sem ?vista= (a primeira página, /home, abre no Hoje). */

/** `enderecoNoUrl` (12/11): o passo, a fase e os Estúdios abertos vão para o endereço; nos testes fica em memória (o jsdom partilha o
 *  histórico entre testes, e um ?passo= de um teste abria o seguinte noutro passo). */
/** `verTecnicos` (12/11, /tecnicos, só o super admin): o ecrã de cada técnico, como ele o vê, sem entrar na conta dele (?tec=). */
/** `soOMeuDia` (4/12, a conta «Técnico de fora»): só o Hoje do técnico e a agenda dele, sem a barra de cima (papéis, separadores) nem os agentes. */
export default function NegociosEmylia({ vistaInicial: vistaDaRota, enderecoNoUrl = import.meta.env.MODE !== "test", verTecnicos = false, soOMeuDia = false }: { vistaInicial?: "hoje" | "operacoes"; enderecoNoUrl?: boolean; verTecnicos?: boolean; soOMeuDia?: boolean } = {}) {
  const vistaInicial = verTecnicos ? "hoje" : vistaDaRota;
  usePaginaInteira();
  const { activeCompany, isLoading } = useCompany();
  const org = activeCompany?.id ?? null;
  // 5/11: ver os custos e as margens do orçamento (quotes.view_costs por fn_cat_pode, a pergunta das RPCs que os devolvem). Põe-se em
  // permissoes.ts já no render (como S.tec mais abaixo), para que podeVerCustos() responda o mesmo nesta passagem; a ler, esconde.
  const verCustos = usePodeVerCustos();
  definirVerCustos(verCustos.aLer ? null : verCustos.pode);
  useEffect(() => () => definirVerCustos(undefined), []);
  // 17/11: ao sair, o Catálogo deixa de se dizer parcial (o protótipo e as outras organizações não herdam o estado)
  useEffect(() => () => limparCatalogoLido(), []);
  // 11/11 (teste da Obra, achado): o relógio real (motor: diaReal) nunca se ligava na app: o «hoje» das obras em curso ficava no dia em que
  // arrancaram (o Hoje do técnico, os atrasos e o Estúdio da obra erravam) e arrancar não punha o início em hoje. Com a base, liga-se.
  definirRelogioReal(!!org);
  useEffect(() => () => definirRelogioReal(false), []);
  // 5/11: as permissões das ações (podeNeg) vêm de fn_cat_pode, a MESMA pergunta do servidor (o perfil e o admin do sistema; 17/11: o
  // Papel no Negócio do RH já não conta), postas no motor com `simular: false`, como na ficha da pessoa. O «A ver como» continua a
  // escolher a vista e de quem é cada passo, mas já não muda o que se pode fazer. Com as reais postas, definirVerCustos é ignorado.
  // 12/11 («Simular função»): `simulados` são os códigos da função escolhida (null: as minhas, reais). Põe-nos no motor no lugar dos lidos
  // e `pode`, as rotas e o resto abaixo respondem só por eles; o que se lê e se grava na base segue as permissões reais.
  const simular = useSimularFuncao(org);
  // 13/11 (Rúben, «testes reais com users reais na Mudelar»): os seletores «A ver como» e «Simular função» são andaime de teste
  // (super-admin no ambiente de testes, como as Ferramentas de teste). Um user real não os vê — tem o seu papel e pronto.
  const [andaimeTeste, setAndaimeTeste] = useState(false);
  const [modoTesteAberto, setModoTesteAberto] = useState(lerModoTesteAberto);
  // 9/12: «Importar uma obra já vendida» (importarObra/ImportarObra.tsx)
  const [importarAberto, setImportarAberto] = useState(false);
  const alternarModoTeste = () => setModoTesteAberto((v) => {
    try { sessionStorage.setItem(CHAVE_MODO_TESTE, v ? "0" : "1"); } catch { /* sem armazenamento: fica só nesta página */ }
    return !v;
  });
  const simulados = simular.simulacao?.codigos ?? null;
  const simularRef = useRef<HTMLSelectElement>(null);
  const simuladosRef = useRef(simulados);
  simuladosRef.current = simulados;
  const perms = usePermissoesReaisNegocio(org, simulados);
  // 09/11: o perfil «Ser técnico de obra» (negocios.obra.tecnico) só dá o papel com a conta ligada a uma pessoa do RH; sem ela, o aviso
  const { hasPermission, loading: permsPerfilALer } = usePermissions();
  const tecnicoPorPerfil = simulados ? simulados.has("negocios.obra.tecnico") : hasPermission("negocios.obra.tecnico");
  // 09/11: ver as encomendas de cliente pelo perfil (client_orders.view). Num ref, porque carregarEncomendas corre dentro de efeitos
  // que guardam a primeira versão da função; a ler as permissões, conta como sim (o servidor decide na mesma).
  const verEncomendasPerfil = useRef(true);
  // LEITURA (carregarEncomendas): sempre a conta real, nunca a função simulada
  verEncomendasPerfil.current = permsPerfilALer || hasPermission("client_orders.view");
  // 09/11: o que quem entrou pode ver: fn_cat_pode (o perfil e o admin, como a base decide; lido em
  // usePermissoesReaisNegocio) OU o perfil da Olyvia (usePermissions). Enquanto se lê, só o perfil.
  const codigosReais = perms.leitura.k === "lidas" ? perms.leitura.codigos : null;
  const codigosLidos = simulados ?? codigosReais;
  const podeReal = (c: string): boolean => !!codigosReais?.has(c) || (!permsPerfilALer && hasPermission(c));
  // simulando, só contam os códigos da função (sem o `|| hasPermission` do perfil real)
  const pode = (c: string): boolean => (simulados ? simulados.has(c) : podeReal(c));
  // 11/11: ao sair da página, o «Mudar» do impacto ao lado dos campos deixa de aparecer
  useEffect(() => () => definirGravarEfeitos(null), []);
  // 10/11: as páginas reais (rotas da Olyvia) só contam o perfil. As ligações só aparecem com ela.
  const podeRota = (c: string): boolean => (simulados ? simulados.has(c) : !permsPerfilALer && hasPermission(c));
  // ao abrir uma, só se recusa com o perfil já lido (a ler, abre; a rota decide na mesma). Num ref para o `run` e as ligações ao
  // Inventário (guardadas em useCallback/useMemo).
  const negaRota = (c: string): boolean => (simulados ? !simulados.has(c) : !permsPerfilALer && !hasPermission(c));
  const negaRotaRef = useRef(negaRota);
  negaRotaRef.current = negaRota;
  // 09/11 (20270111100000): a leitura reduzida da base (fn_neg_so_execucao): sem pessoas.view, com negocios.obra.executar. Só as obras onde
  // trabalha, sem dinheiro; as funções do negócio inteiro recusam-no, por isso nem se chamam. Num ref, para os efeitos e o gravar.
  const soExecucao = !!codigosLidos && !pode("pessoas.view") && pode("negocios.obra.executar");
  // o que se lê e se grava decide-se pelas permissões REAIS (a leitura reduzida da base é a da conta real, não a da função simulada)
  const soExecucaoReal = !!codigosReais && !podeReal("pessoas.view") && podeReal("negocios.obra.executar");
  const soExecucaoRef = useRef(soExecucaoReal);
  soExecucaoRef.current = soExecucaoReal;
  // espera pela leitura das permissões (o que se lê ao abrir depende de soExecucao); resolve logo se já estão lidas
  const leituraRef = useRef(perms.leitura);
  leituraRef.current = perms.leitura;
  const esperasPerms = useRef<(() => void)[]>([]);
  useEffect(() => { if (perms.leitura.k === "lidas") for (const f of esperasPerms.current.splice(0)) f(); }, [perms.leitura]);
  const permsLidas = useCallback(() => new Promise<void>((ok) => {
    if (leituraRef.current.k === "lidas") ok(); else esperasPerms.current.push(ok);
  }), []);
  /** 09/11: os papéis lidos (neg_meus_papeis), também num ref pela mesma razão; null enquanto não se leem. */
  const meusRef = useRef<MeusPapeis | null>(null);
  /** 11/11: o papel escolhido à mão no «A ver como» nesta página (null: nenhum); respeita-se se os papéis se voltarem a ler. */
  const escolhaRef = useRef<Papel | null>(null);
  // 5/11: leads.assign para o comercial da lead (ComercialDaLead), da mesma maneira
  const podeAtribuir = usePodeAtribuirComercial();
  definirPodeAtribuirLead(podeAtribuir);
  useEffect(() => () => definirPodeAtribuirLead(null), []);
  // ?vista=operacoes (o "Operações" do menu) ou ?vista=hoje abre logo essa vista; o resto abre os Negócios
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const vistaPedida = params.get("vista") ?? vistaInicial ?? null;
  // 3/11: a notificação de uma mensagem do cliente (aos gestores de obra) abre a obra dele: ?vista=operacoes&obra=<número>
  const obraPedida = useRef(Number(params.get("obra")) || null);
  // 9/11: ?negocio=<número> abre esse negócio (a volta do Estúdio e o indicador da gravação, sem recarregar a app)
  const negocioPedido = useRef(Number(params.get("negocio")) || null);
  const S = useMemo<Estado>(() => {
    const s = semEstruturaDeExemplo(seed()); s.deals = []; s.clientes = []; s.deal = null; // 02/12: sem a estrutura de exemplo
    s.view = vistaPedida === "operacoes" || vistaPedida === "hoje" ? vistaPedida : "negocios";
    return s;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- a vista do endereço só conta ao abrir
  const [, setTique] = useState(0);
  const redesenhar = useCallback(() => setTique((t) => t + 1), []);
  const [pronto, setPronto] = useState(false);
  // 11/12 (desempenho; Rúben: «mais de 10 s a carregar as Operações»): o último ecrã das listas (Hoje, Operações, Negócios) fica guardado
  // neste browser e mostra-se logo na entrada seguinte, só para ver, enquanto se lê (retratoEcra.ts)
  const vistaLista = pronto && !S.deal && S.op == null && !verTecnicos && !soOMeuDia ? S.view : null;
  const retratoEcra = useRetratoEcra(supabase, org, verTecnicos || soOMeuDia ? null : S.view, vistaLista, pronto);
  // 12/11 (Rúben: «quero voltar atrás e manda para a página inicial»): o ecrã vai para o endereço (enderecoNegocios.ts). O endereço manda
  // quando muda por fora (as setas do browser, o menu «Operações», uma ligação); o estado manda quando muda cá dentro (abrir um negócio).
  const omissao = vistaInicial ?? "negocios";
  const pesquisa = params.toString();
  const pelaSeta = useRef(false), primeiraVez = useRef(true);
  useEffect(() => {
    if (!pronto) {
      // antes de ler os negócios, só a vista (o menu volta a pedir «Operações» ou «Hoje» com a página já aberta)
      if ((vistaPedida === "operacoes" || vistaPedida === "hoje") && S.view !== vistaPedida) { S.view = vistaPedida; S.deal = null; S.op = null; redesenhar(); }
      return;
    }
    // o endereço do router (o mesmo do browser na app; nos testes, o MemoryRouter)
    const pedido = ecraValido(ecraDoEndereco(params, omissao), S), agora = ecraDoEstado(S);
    if (agora && mesmoEcra(agora, pedido)) return;
    irParaEcra(S, pedido); pelaSeta.current = true; redesenhar();
  }, [pesquisa, pronto]); // eslint-disable-line react-hooks/exhaustive-deps -- só quando o endereço muda
  useEffect(() => {
    if (!pronto) return;
    const e = ecraDoEstado(S), atual = params;
    if (!e || mesmoEcra(e, ecraDoEndereco(atual, omissao))) { pelaSeta.current = primeiraVez.current = false; return; }
    navigate({ search: pesquisaDoEcra(e, atual, omissao) }, { replace: pelaSeta.current || primeiraVez.current });
    pelaSeta.current = primeiraVez.current = false;
    if (e.view === "negocio" || e.op != null) window.scrollTo({ top: 0 });
  });
  const [erroLer, setErroLer] = useState<string | null>(null);
  // 30/10 (20270101340000): os papéis de quem entrou, do RH; null enquanto se leem
  const [meus, setMeus] = useState<MeusPapeis | null>(null);
  const [gravacao, setGravacao] = useState<Gravacao>({ k: "parado" });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const tid = useRef(0);
  const refs = useRef(new Map<number, RefNegocio>());
  // 12/11: as visitas do CRM do negócio aberto (a mesma leitura e cache do passo das visitas): «Marcar a visita» fica feito com uma ativa
  const visitasAberto = useVisitasDoNegocio(S.view === "negocio" && S.deal !== null ? refs.current.get(S.deal)?.id ?? null : null, org);
  // os negócios do CRM (com documentos do CRM): lêem-se, mas nunca se gravam por aqui
  const soLeitura = useRef(new Set<number>());
  // 20/11 (permissões ecrã/servidor): os negócios fora do âmbito de pessoas.edit (a leitura diz pode_gravar = false; fn_neg_no_ambito):
  // abrem só de leitura, com o aviso. Não se tiram da gravação (a obra grava-se por obra_guardar_negocio, com outras regras)
  const foraDoAmbito = useRef(new Set<number>());
  // 11/11 (20270113130000): a permissão que cada negócio pede pela fase em que está na base (codigosDaFase); sem nenhuma delas fica só
  // de leitura, como o servidor (a assistente comercial depois de «Passar ao comercial» é um caso disto)
  const faseLida = useRef(new Map<number, readonly string[] | null>());
  const lerFases = (): void => { faseLida.current = new Map(S.deals.map((d) => [d.id, codigosDaFase(d)])); };
  const faltaDoNegocio = (n: number): string | null => faltaDaFase(faseLida.current.get(n));
  const bloqueadosAssistente = (): ReadonlySet<number> => new Set([...faseLida.current.keys()].filter((n) => faltaDoNegocio(n) !== null));
  // 11/11 (F1): o Catálogo não carregou: os negócios abrem só para consulta (sem o Catálogo, gravar perdia os serviços)
  const catalogoFalhou = useRef(false);
  const foto = useRef(new Map<number, string>());
  const ids = useRef<IdsServico | null>(null);
  const aGravar = useRef(false);
  // 28/10: os envios ao portal do cliente à espera de a gravação acabar (a proposta e o contrato têm de estar na base)
  const filaPortal = useRef<EnvioAcesso[]>([]);
  const deNovo = useRef(false);
  // 3/11: a perda (neg_perder_negocio / neg_anular_perda) foi à base: na próxima gravação relê-se o negócio, como depois do Financeiro
  const relerPedido = useRef(false);
  const [q, setQ] = useState("");

  // 17/11 (protótipo): a Olyvia por comando (OlyviaComando.tsx / comandoOlyvia.ts). Aqui cumpre-se o que é dos Negócios:
  //  · «procura o Nuno» → o termo na pesquisa do quadro;
  //  · «abre o Ruben Branco (na fase de negócio)» → abre o negócio com o nome mais parecido, na fase pedida (?fase= só se já passou);
  //  · «vai para a fase de visita» → muda a fase que se lê no negócio aberto.
  // Responde ao botão (responderOlyvia) com o que fez. Só navega: não muda nada no negócio.
  const pedidoOlyvia = useRef<{ nome: string; fase: number | null } | null>(null);
  const abrirPeloNome = useCallback((p: { nome: string; fase: number | null }) => {
    const d = negocioPorNome(S.deals.filter((x) => !x.perdido), p.nome) ?? negocioPorNome(S.deals, p.nome);
    if (!d) {
      S.view = "negocios"; S.deal = null; setQ(p.nome); redesenhar();
      responderOlyvia(`Não encontrei «${p.nome}» — pus na pesquisa.`, false);
      return;
    }
    const sp = new URLSearchParams();
    sp.set("negocio", String(d.id));
    let msg = `A abrir ${d.nome}`;
    if (p.fase != null) {
      if (p.fase < d.fase) { sp.set("fase", String(p.fase)); msg += ` · fase ${FASES_NOMES[p.fase]}`; }
      else if (p.fase > d.fase) msg += ` — ainda está em ${FASES_NOMES[d.fase]}`;
      else msg += ` · ${FASES_NOMES[p.fase]}`;
    }
    navigate({ pathname: "/negocios", search: "?" + sp.toString() });
    responderOlyvia(msg + ".");
  }, [S, navigate, redesenhar]);
  useEffect(() => {
    const aoPesquisar = (e: Event) => {
      const termo = (e as CustomEvent<string>).detail;
      // 17/11: "" limpa a pesquisa («limpa a pesquisa»); com termo, procura em todos (o filtro «Os meus» escondia o procurado)
      if (typeof termo !== "string") return;
      if (!termo) { setQ(""); return; }
      S.view = "negocios"; S.deal = null; S.filtro = "todos"; setQ(termo); redesenhar();
    };
    const aoAbrir = (e: Event) => {
      const p = (e as CustomEvent<{ nome: string; fase: number | null }>).detail;
      if (!p?.nome) return;
      // os negócios ainda a ler: fica pendente e abre-se quando chegarem
      if (!pronto) { pedidoOlyvia.current = p; return; }
      abrirPeloNome(p);
    };
    const aoFase = (e: Event) => {
      const f = (e as CustomEvent<{ fase: number }>).detail?.fase;
      const d = S.deal != null ? S.deals.find((x) => x.id === S.deal) : undefined;
      if (f == null || !d) { responderOlyvia("Abre primeiro um negócio.", false); return; }
      const sp = new URLSearchParams(window.location.search);
      sp.delete("passo");
      if (f < d.fase) { sp.set("fase", String(f)); responderOlyvia(`${d.nome} · fase ${FASES_NOMES[f]}.`); }
      else { sp.delete("fase"); responderOlyvia(f > d.fase ? `${d.nome} ainda está em ${FASES_NOMES[d.fase]}.` : `${d.nome} · ${FASES_NOMES[f]} (a fase atual).`, f <= d.fase); }
      navigate({ search: "?" + sp.toString() });
    };
    window.addEventListener(EV_PESQUISA, aoPesquisar);
    window.addEventListener(EV_ABRIR, aoAbrir);
    window.addEventListener(EV_FASE, aoFase);
    return () => {
      window.removeEventListener(EV_PESQUISA, aoPesquisar);
      window.removeEventListener(EV_ABRIR, aoAbrir);
      window.removeEventListener(EV_FASE, aoFase);
    };
  }, [S, pronto, abrirPeloNome, navigate, redesenhar]);
  useEffect(() => {
    if (pronto && pedidoOlyvia.current) { const p = pedidoOlyvia.current; pedidoOlyvia.current = null; abrirPeloNome(p); }
  }, [pronto, abrirPeloNome]);

  const avisar = useCallback((a: Aviso) => {
    const mostra = () => {
      const id = ++tid.current;
      setToasts((t) => [...t, { ...a, id }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), a.act ? 8000 : 5200);
    };
    if (a.atraso) setTimeout(mostra, a.atraso); else mostra();
  }, []);

  // o que a base devolveu passa a ser o estado (a leitura ao abrir e a releitura depois do Financeiro)
  const aplicarLidos = useCallback((lidos: Awaited<ReturnType<typeof lerNegocios>>) => {
    // 20/11 (20270125020000): com a versão lida, para a base recusar a gravação por cima de outra feita depois
    refs.current = new Map(lidos.map((n) => [n.linhas.negocio.numero, { id: n.id, entityId: n.entityId, versao: n.versao }]));
    soLeitura.current = new Set(lidos.filter((n) => n.docsCrm || catalogoFalhou.current).map((n) => n.linhas.negocio.numero));
    foraDoAmbito.current = new Set(lidos.filter((n) => n.podeGravar === false).map((n) => n.linhas.negocio.numero));
    S.deals = lidos.map(negocioParaOEcra);
    lerFases();
    // 11/11 (teste da Obra): numa organização real o «hoje» de cada obra em curso é o do calendário (antes da fotografia: não grava só por isso)
    acertarDiaDasObras(S.deals);
    // os serviços do Catálogo fora do modelo, que os negócios já usam, entram em S.svc
    garantirServicosDosNegocios(S, S.deals);
    S.seq = Math.max(1000, ...S.deals.map((d) => d.id)) + 1;
    foto.current = fotografarNegocios(S.deals);
    // 3/11: no Financeiro, o NIF e o email da faturação que faltam vêm da Lead (depois da fotografia: grava-se na próxima gravação)
    for (const d of S.deals) if (!soLeitura.current.has(d.id)) herdarFaturacao(d);
  }, [S]);
  // 11/12 (desempenho, 20270138400000): os negócios da parte das concluídas, lidos depois de a página abrir com os ativos, juntam-se aos que
  // já estão no ecrã, sem tocar nestes (nem na fotografia deles: o que se mudou entretanto continua por gravar). Um que já esteja (uma
  // releitura de tudo chegou primeiro) não se junta outra vez. Devolve os que entraram.
  const juntarLidos = useCallback((lidos: readonly NegocioLido[]): Negocio[] => {
    const ja = new Set([...refs.current.values()].map((r) => r.id));
    const novos = lidos.filter((n) => !ja.has(n.id));
    if (!novos.length) return [];
    // um negócio novo deste ecrã, ainda sem o número da base, com o número de um que chega: passa para o número seguinte livre
    let livre = Math.max(S.seq, ...S.deals.map((d) => d.id + 1), ...novos.map((n) => n.linhas.negocio.numero + 1));
    for (const n of novos) {
      const temp = S.deals.find((d) => d.id === n.linhas.negocio.numero);
      if (temp && !refs.current.has(temp.id)) renumerar(S, temp.id, livre++);
    }
    S.seq = Math.max(S.seq, livre);
    for (const n of novos) {
      const num = n.linhas.negocio.numero;
      refs.current.set(num, { id: n.id, entityId: n.entityId, versao: n.versao });
      if (n.docsCrm || catalogoFalhou.current) soLeitura.current.add(num);
      if (n.podeGravar === false) foraDoAmbito.current.add(num);
    }
    const deals = novos.map(negocioParaOEcra);
    acertarDiaDasObras(deals);
    garantirServicosDosNegocios(S, deals);
    S.deals = [...S.deals, ...deals].sort((a, b) => a.id - b.id);
    for (const d of deals) faseLida.current.set(d.id, codigosDaFase(d));
    juntarFotografia(foto.current, deals);
    for (const d of deals) if (!soLeitura.current.has(d.id)) herdarFaturacao(d);
    return deals;
  }, [S]);

  // 2/11 (20270103800000): a vista do cliente de cada negócio com proposta enviada (o portal real desenha-a com o ecrã da V1). Só se
  // grava a que mudou; um erro aqui não para o Negócio (o portal mostra a última vista gravada).
  const vistas = useRef<VistasGravadas>(new Map());
  // as respostas do cliente no portal já aplicadas ao negócio, à espera de a gravação acabar bem para se marcarem
  const respostasAplicadas = useRef<string[]>([]);
  const publicarVistasCliente = useCallback(async () => {
    // 09/11 (20270111100000): com a leitura reduzida a base recusa neg_vista_cliente_guardar (CT001): não se publica
    if (!org || soExecucaoRef.current) return;
    try {
      const erros = await publicarVistas(supabase, org, S, refs.current, vistas.current);
      if (erros.length) console.warn("[portal] vistas do cliente por gravar:", erros);
    } catch (e) { console.warn("[portal] vistas do cliente:", (e as Error).message); }
  }, [org, S]);
  // 2/11 (20270104000000): os avisos ao cliente por email (fatura por pagar, pagamento recebido, plano, início do serviço, fase
  // concluída, auto para assinar). A base devolve só os que ninguém enviou; um erro aqui não para o Negócio.
  const avisarClientes = useCallback(async () => {
    if (!org) return;
    for (const d of S.deals) {
      const ref = refs.current.get(d.id);
      if (!ref || !d.orc?.enviada) continue;
      try {
        const r = await avisarCliente(supabase, org, ref.id, d, window.location.origin);
        if (r.erros.length) console.warn("[portal] avisos ao cliente:", r.erros);
      } catch (e) { console.warn("[portal] avisos ao cliente:", (e as Error).message); }
    }
  }, [org, S]);

  // grava o que mudou; se mudar outra vez enquanto grava, volta a gravar no fim
  const gravar = useCallback(async () => {
    if (!org || !ids.current) return;
    if (aGravar.current) { deNovo.current = true; return; }
    aGravar.current = true;
    setGravacao({ k: "a-gravar" });
    let relerFinanceiro = false, semErros = true;
    const alterados = new Set<string>();
    try {
      do {
        deNovo.current = false;
        // 09/11 (20270111100000): com a leitura reduzida só se grava a obra (neg_guardar_negocio recusa-o; sem o «Não gravou»)
        const r = await gravarMudancas(supabase, org, S, refs.current, foto.current, ids.current, new Set([...soLeitura.current, ...bloqueadosAssistente()]), { soObra: soExecucaoRef.current, lerObras: () => lerObras(supabase, org, { leve: true }) });
        if (r.reler) relerFinanceiro = true;
        if (relerPedido.current) { relerPedido.current = false; relerFinanceiro = true; }
        // 20/11 (20270125020000): gravado noutro lado depois de se ler: relê-se no fim (o que se mudou aqui nesse negócio perde-se e diz-se)
        for (const n of r.alterados ?? []) { alterados.add(n); semErros = false; }
        if (r.erros.length) { semErros = false; setGravacao({ k: "erro", t: r.erros.join(" · ") }); avisar({ msg: "Não gravou", sub: r.erros[0], kind: "bad" }); }
        else setGravacao({ k: "gravado", n: r.gravados });
        for (const a of r.avisos) avisar({ msg: "Gravado, com um aviso", sub: a, kind: "" });
      } while (deNovo.current);
      // 11/11 (fim de contacto): gravado sem erros, o que está no ecrã é o da base: o negócio passado agora ao comercial fica só de leitura
      if (semErros) lerFases();
      // 2/11 (20270103900000): as respostas do cliente aplicadas ao abrir ficam marcadas, agora que o negócio está gravado
      if (semErros && respostasAplicadas.current.length) {
        try { await marcarRespostas(supabase, org, respostasAplicadas.current.splice(0)); }
        catch (e) { avisar({ msg: "As respostas do cliente não ficaram marcadas", sub: (e as Error).message, kind: "bad" }); }
      }
      // 28/10: o portal do cliente, depois de gravar (o documento já está na base): a conta real e o email de acesso
      for (const e of filaPortal.current.splice(0)) {
        const id = Number(e.conta.ref), ref = refs.current.get(id), d = S.deals.find((x) => x.id === id), email = d ? emailDaFicha(d) : null;
        const telefone = d ? telefoneDaFicha(d) : null;
        const r: ResultadoConta = !email ? { fase: "erro", msg: "Falta um email válido na ficha do cliente." }
          : !telefone ? { fase: "erro", msg: "Falta o telefone do cliente com indicativo do país (por exemplo +351 912 345 678)." }
          : !ref ? { fase: "erro", msg: "O negócio ainda não está gravado na base." }
          : await enviarAoPortal(supabase, org, ref, email, e, undefined, telefone);
        definirResultadoConta(e.n, r);
        marcarContaPortal(S, e, r);
        if (r.fase === "erro") avisar({ msg: "O portal do cliente não recebeu o documento", sub: r.msg, kind: "bad" });
        else if (r.fase === "pronta") avisar(r.email?.enviado
          ? { msg: r.nova ? "Conta do portal criada" : "Documento no portal do cliente", sub: `Email enviado para ${r.email.para ?? email}`, kind: "ok" }
          : { msg: "O email do portal não seguiu", sub: `${r.email?.motivo ? r.email.motivo + ". " : ""}${r.password ? `Entregue ao cliente: ${email} · password ${r.password}` : "Contacte o cliente por outro canal."}`, kind: "bad" });
      }
      // F3: com fatura, pagamento ou anulação no servidor, relê-se: a encomenda de cliente da base (contrato e número), a fase e a prontidão
      if (relerFinanceiro) {
        const relidos = await lerNegocios(supabase, org, ids.current, S.campos, { semSugestoes: soExecucaoRef.current });
        aplicarLidos(relidos);
        await carregarEncomendas(relidos);
        if (!soExecucaoRef.current) await lerProntidoes(supabase, org, contratosDasEcs(S.deals));
      }
      if (alterados.size) {
        setGravacao({ k: "erro", t: MSG_ALTERADO_NOUTRO_LADO });
        avisar({ msg: MSG_ALTERADO_NOUTRO_LADO, sub: [...alterados].join(" · "), kind: "bad" });
      }
      await publicarVistasCliente();
      await avisarClientes();
    } catch (e) {
      avisar({ msg: "Não foi possível atualizar os negócios", sub: (e as Error).message, kind: "bad" });
    } finally {
      aGravar.current = false;
      redesenhar();
    }
  }, [org, S, avisar, redesenhar, aplicarLidos, publicarVistasCliente, avisarClientes]);
  // 20/11 (permissões ecrã/servidor): depois de marcar (ou remarcar) a visita no CRM, relê-se: a base pode ter passado o negócio ao comercial
  // da visita (assigned_to) e quem marcou deixar de o poder gravar (pode_gravar)
  const relerDepoisDaVisita = (): void => { relerPedido.current = true; void gravar(); };

  // 19/11 (Rúben: «o técnico, ao completar uma task, que esteja ligado o input de término no Estúdio da obra», e o contrário): as obras
  // releem-se da base a cada 20 s (com o separador à vista e nada a gravar). O que outra pessoa gravou (o técnico no Hoje, o gestor no
  // Estúdio) entra aqui sem apagar o que este ecrã ainda não gravou (juntarObrasDaBase), e diz-se o que mudou nas tarefas.
  // 20/11 (auditoria, lote 3): lê tudo uma vez e depois só as obras que mudaram (obra_ler_negocios_desde; sem ela, tudo como antes); com o
  // separador escondido o relógio pára (relerObrasPeriodico.ts). A leitura guarda onde ficou por organização (sobrevive a refazer o efeito).
  const releitura = useRef<{ org: string; r: ReleituraObras } | null>(null);
  useEffect(() => {
    if (!org || !pronto) return;
    if (releitura.current?.org !== org) releitura.current = { org, r: criarReleituraObras(supabase, org, horaDaLeituraDasObras(org)) };
    const { r } = releitura.current;
    return iniciarReleituraPeriodica({
      podeLer: () => !aGravar.current && S.deals.some((d) => d.obra?.plano),
      ler: () => r.ler(),
      confirmar: (l) => r.confirmar(l),
      aplicar: ({ lidas }) => {
        if (aGravar.current) return false; // começou a gravar entretanto: esta leitura não conta (volta na seguinte)
        const mudados = juntarObrasDaBase(S, refs.current, foto.current, lidas);
        if (!mudados.length) return true;
        const N = mudados.flatMap((m) => m.novidades.map((t) => ({ d: m.d, t })));
        if (N.length === 1) avisar({ msg: N[0].t, sub: N[0].d.nome, kind: "ok" });
        else if (N.length > 1) avisar({ msg: `${N.length} tarefas mudaram`, sub: [...new Set(N.map((x) => x.d.nome))].join(" · "), kind: "ok" });
        redesenhar();
        return true;
      },
    });
  }, [org, pronto, S, avisar, redesenhar]);
  // 20/11: a página dos negócios abriu (com um estado novo): a ligação que o Estúdio tinha à página anterior deixa de valer
  useEffect(() => { desligarEstudio(); }, []);

  // 28/10: a encomenda de cliente e as encomendas a fornecedor de cada negócio, da base (as emitidas no servidor)
  // 04/12: `aoAbrir` aceita as encomendas lidas há menos de 2 minutos (voltar à página não as lê todas outra vez); depois de gravar, da base
  const carregarEncomendas = useCallback(async (lidos: readonly NegocioLido[], aoAbrir = false) => {
    if (!org) return;
    // 09/11: quem não vê encomendas de cliente (sem client_orders.view no perfil, ex.: o técnico) não as pede: a base recusava-as e o
    // aviso «A encomenda de cliente não carregou» aparecia sempre. Fica sem nenhuma. 17/11: só pelo perfil (ou quem vê todos); o Papel
    // no Negócio do RH já não as dá.
    const m = meusRef.current;
    const veEncomendas = verEncomendasPerfil.current || !m || m.todos;
    if (!veEncomendas) { definirEncomendasReais(new Map()); redesenhar(); return; }
    const pares = lidos.flatMap((n) => {
      const d = S.deals.find((x) => x.id === n.linhas.negocio.numero);
      return n.ec?.emitida_em && d ? [{ ref: refNegocio(d), contrato: n.ec.contract_id }] : [];
    });
    const r = await lerEncomendasReais(supabase, org, pares, aoAbrir ? 120_000 : 0);
    definirEncomendasReais(r.mapa);
    if (r.erros.length) avisar({ msg: "A encomenda de cliente não carregou", sub: r.erros[0], kind: "bad" });
    redesenhar();
  }, [org, S, avisar, redesenhar]);

  // 3/11: no Financeiro, o nome e o NIF dos dados de faturação vêm da ficha do cliente (Edge Function nif-faturacao). Pede-se uma vez
  // por negócio e por sessão; sem permissão ou sem a função publicada fica como antes (escreve-se à mão).
  const fichaPedida = useRef(new Set<number>());
  const preencherDaFicha = useCallback(() => {
    if (!org) return;
    for (const d of S.deals) {
      const ref = refs.current.get(d.id);
      if (!ref || fichaPedida.current.has(d.id) || !precisaDaFicha(d)) continue;
      fichaPedida.current.add(d.id);
      void lerFaturacaoDaFicha(supabase, org, ref.id).then((x) => {
        const atual = S.deals.find((y) => y.id === d.id);
        if (!x || !atual || !precisaDaFicha(atual) || !aplicarFaturacao(atual, x)) return;
        redesenhar();
        void gravar();
      }).catch(() => { /* fica como antes: escreve-se à mão */ });
    }
  }, [org, S, redesenhar, gravar]);

  // 3/11: o nome de quem entrou, nas entradas novas do histórico (depois de gravar, a base guarda-o: 20270105100000)
  const nomeEu = useRef("");
  const run = useCallback((fn: () => void) => {
    fn();
    marcarAutor(S.deals, nomeEu.current);
    preencherDaFicha();
    // 28/10: as vistas da Emylia que já têm página real na Olyvia abrem-na (o que mudou grava-se na mesma, antes de sair)
    let fora = VISTAS.has(S.view) ? null : PAGINA_REAL[S.view] ?? null;
    // 10/11: sem a permissão da rota (pelo perfil), avisa em vez de abrir a página e ficar em «Acesso negado»
    const perm = fora ? permDaPagina(fora) : null;
    if (fora && perm && negaRotaRef.current(perm[1])) {
      avisar({ msg: `Não tem permissão para abrir ${perm[2]}`, sub: `Peça ao administrador a permissão «${perm[1]}» no seu perfil.`, kind: "bad" });
      fora = null;
      S.view = S.deal ? "negocio" : "negocios";
    }
    if (!VISTAS.has(S.view)) {
      if (!fora) avisar({ msg: "Este ecrã ainda não está ligado", sub: "Fica no negócio.", kind: "" });
      S.view = S.deal ? "negocio" : "negocios";
    }
    redesenhar();
    void gravar();
    if (fora) navigate(fora);
  }, [S, avisar, redesenhar, gravar, navigate, preencherDaFicha]);
  const go = useCallback((fn: () => void) => () => run(fn), [run]);
  // F3: abrir a encomenda de cliente, a Receção e as compras vai às páginas reais, filtradas pela encomenda do negócio
  // 10/11: as ligações ao Inventário real (abrirInv, abrirRececao, abrirInvLista…) também só abrem a página com a permissão da rota
  // 27/11 (Rúben: «passa todos os negócios que importamos via contrato para o arranque de obra»): as Ferramentas de teste levam negócios
  // até à obra em curso pelos passos da app (real/levarAoArranque.ts). Num ref: o modo de teste liga-se num efeito, e isto usa o A e o run.
  const arranqueRef = useRef<(ids: number[], aoPasso: (t: string) => void, opcoes?: OpcoesArranque) => Promise<ResultadoArranque[]>>(async () => []);
  const A = useMemo(() => acoes(S, avisar, run, ligacaoInventario((url) => {
    const perm = permDaPagina(url);
    if (perm && negaRotaRef.current(perm[1])) {
      avisar({ msg: `Não tem permissão para abrir ${perm[2]}`, sub: `Peça ao administrador a permissão «${perm[1]}» no seu perfil.`, kind: "bad" });
      return;
    }
    navigate(url);
  })), [S, avisar, run, navigate]);
  arranqueRef.current = async (lista, aoPasso, opcoes) => {
    if (!org) return [];
    const esperarGravacao = async () => { await gravar(); while (aGravar.current) await new Promise((r) => setTimeout(r, 300)); };
    const reler = async () => {
      await esperarGravacao();
      const relidos = await lerNegocios(supabase, org, ids.current, S.campos, { semSugestoes: soExecucaoRef.current });
      aplicarLidos(relidos);
      await carregarEncomendas(relidos);
      await lerProntidoes(supabase, org, contratosDasEcs(S.deals));
      redesenhar();
    };
    const refDe = (d: Negocio) => { const r = refs.current.get(d.id); if (!r) throw new Error(`O negócio ${d.id} ainda não está gravado na base.`); return r.id; };
    const dep = {
      S, A, run, esperarGravacao, reler, hoje: () => new Date().toISOString().slice(0, 10),
      prepararMinuta: async (d: Negocio) => {
        const negId = refDe(d);
        const lido = await lerTemplatesDoNegocio(negId);
        const t = lerTemplates(lido.data);
        if (t.minuta_id && t.contrato_corpo_html) return;
        const { data, error } = await (supabase as unknown as { from: (x: string) => { select: (c: string) => { eq: (c: string, v: unknown) => { eq: (c: string, v: unknown) => PromiseLike<{ data: { id: string; name: string; body_html: string }[] | null; error: { message?: string } | null }> } } } })
          .from("client_contract_templates").select("id, name, body_html").eq("organization_id", org).eq("is_active", true);
        if (error) throw new Error(error.message ?? "Não deu para ler as minutas.");
        const L = data ?? [];
        const m = L.find((x) => /\[TESTE\]/i.test(x.name)) ?? L.find((x) => /teste/i.test(x.name)) ?? L[0];
        if (!m) throw new Error("A organização não tem nenhuma minuta de contrato ativa.");
        const resp = Object.fromEntries(extractPromptTokens(m.body_html).map((k) => [k, RESPOSTA_TESTE]));
        const c = { negocioId: negId, ctx: { S, A } as unknown as Ctx, d, podeEditar: true } as ContextoDosTemplates;
        const corpo = sanitizeRichHtml(substituteVariables(m.body_html, dadosDaMinuta(d, c, nomeEmpresa(), resp)));
        const r = await (supabase as unknown as { rpc: (f: string, a: unknown) => PromiseLike<{ error: { message?: string } | null }> })
          .rpc("neg_definir_templates_negocio", { p_negocio_id: negId, p_dados: { minuta_id: m.id, minuta_respostas: resp, contrato_corpo_html: corpo } });
        if (r.error) throw new Error(r.error.message ?? "Não deu para gravar a minuta.");
      },
      assinarContrato: async (d: Negocio) => {
        const t = lerTemplates((await lerTemplatesDoNegocio(refDe(d))).data);
        if (!t.contrato_id) throw new Error("O contrato ainda não está na base.");
        await simularCliente(supabase, "sign_contract", t.contrato_id);
      },
      garantirMateriais: async (contrato: string) => {
        const r = await garantirMateriaisTeste(supabase, org, contrato, await resolveCurrentBusinessUserId());
        if (r.deFora.length) avisar(textoGarantir(r));
      },
    };
    const out: ResultadoArranque[] = [];
    for (const id of lista) {
      aoPasso(`${id}…`);
      try { out.push(await levarAoArranque(dep, id, (t) => aoPasso(`${id}: ${t}`), opcoes)); }
      catch (e) { out.push({ id, nome: S.deals.find((x) => x.id === id)?.nome ?? "?", ok: false, ficou: (e as Error).message, feito: [] }); }
    }
    const ok = out.filter((r) => r.ok).length;
    avisar({ msg: `${ok} de ${out.length} em obra (teste)`, sub: out.filter((r) => !r.ok).map((r) => `${r.id}: ${r.ficou}`).join(" · ") || "Todos arrancaram.", kind: ok === out.length ? "ok" : "bad" });
    return out;
  };
  useEffect(() => { definirOrgErp(org); return () => definirOrgErp(null); }, [org]);
  // 4/11: os dados da empresa para o cliente pagar (o passo «Pagamento» e «Ver como o cliente»); sem eles, nada de exemplo
  useEffect(() => {
    let desfazer = definirDadosPagamento(null);
    let vivo = true;
    // 09/11 (20270111100000): depois de ler as permissões; com a leitura reduzida a base recusa-o, por isso não se pede
    if (org) void permsLidas().then(() => {
      if (!vivo || soExecucaoRef.current) return;
      return (supabase as unknown as { rpc: (f: string, a: unknown) => Promise<{ data: unknown; error: unknown }> })
        .rpc("neg_dados_pagamento_ler", { p_org: org })
        .then(({ data, error }) => { if (vivo && !error) { desfazer(); desfazer = definirDadosPagamento(lerDadosPagamento(data)); } });
    });
    return () => { vivo = false; desfazer(); };
  }, [org, permsLidas]);
  useEffect(() => aoMudarProntidao(redesenhar), [redesenhar]);

  // 12/11 («Simular função»): o que se leu ao abrir (a pessoa, `todos` e o Técnico; e as permissões reais), guardado para recalcular o papel de
  // abertura e os papéis escolhíveis quando muda a simulação, SEM recarregar o catálogo e os campos. null enquanto não se leram.
  const papeisBase = useRef<{ rh: MeusPapeis; codigos: ReadonlySet<string> | null } | null>(null);
  /** Aplica os papéis (nomes, escolhíveis, `meus`) e devolve o papel de abertura. 17/11: as vistas vêm só das permissões (papelDeAbertura,
   *  a mesma conta a simular e com as reais). Simulando, o RH fica neutro (sem o Técnico da base, sem «todos») para que só os códigos da
   *  função decidam, e o Técnico vem de negocios.obra.tecnico (como antes). */
  const aplicarPapeis = useCallback((base: { rh: MeusPapeis; codigos: ReadonlySet<string> | null }, sim: ReadonlySet<string> | null): { mp: MeusPapeis; papel: Papel | null } => {
    const rh: MeusPapeis = sim ? { papeis: [], pessoa: base.rh.pessoa, todos: false } : base.rh;
    const r = papelDeAbertura(rh, sim ?? base.codigos, S.role, escolhaRef.current);
    let mp = r.meus, papel = r.papel;
    if (sim && sim.has("negocios.obra.tecnico") && !mp.papeis.includes("tecnico")) { mp = { ...mp, papeis: [...mp.papeis, "tecnico"] }; papel = papel ?? "tecnico"; }
    aplicarNomesPapeis(mp); aplicarPermissoesReais(); definirPapeisEscolhiveis(papeisPermitidos(mp));
    // meusRef (o que decide as LEITURAS, carregarEncomendas) fica sempre com os papéis reais, nunca os simulados
    if (!sim) meusRef.current = mp;
    setMeus(mp);
    return { mp, papel };
  }, [S]);
  /** A escolha à mão do «A ver como» e o papel de antes de simular, para o «Voltar à minha» os repor; null: não se simula. */
  const antesDeSimular = useRef<{ escolha: Papel | null; role: Papel } | null>(null);
  // muda a simulação (escolher, trocar, repor): recalcula só os papéis. Ao simular, a escolha à mão do «A ver como» deixa de valer (fica
  // guardada, uma só vez: trocar de função não a perde) e ao repor volta, com o papel que se via.
  useEffect(() => {
    const base = papeisBase.current;
    if (!base) { antesDeSimular.current = null; return; }
    const antes = antesDeSimular.current;
    if (simulados) {
      if (!antes) antesDeSimular.current = { escolha: escolhaRef.current, role: S.role };
      escolhaRef.current = null;
    } else if (antes) {
      escolhaRef.current = antes.escolha;
      antesDeSimular.current = null;
    }
    const { mp, papel } = aplicarPapeis(base, simulados);
    if (!simulados && antes && papeisPermitidos(mp).includes(antes.role)) S.role = antes.role;
    else if (papel) S.role = papel;
    redesenhar();
  }, [simulados]); // eslint-disable-line react-hooks/exhaustive-deps -- só quando muda a simulação
  // o «Mudar» do impacto dos campos (pessoas.config) segue a simulação; a função de gravar fica guardada ao abrir (null: não se pode)
  const gravarEfeitosRef = useRef<Parameters<typeof definirGravarEfeitos>[0]>(null);
  useEffect(() => {
    if (gravarEfeitosRef.current) definirGravarEfeitos(pode("pessoas.config") ? gravarEfeitosRef.current : null);
  }, [simulados]); // eslint-disable-line react-hooks/exhaustive-deps -- só quando muda a simulação

  useEffect(() => {
    if (!org) return;
    let vivo = true;
    setPronto(false); setErroLer(null);
    papeisBase.current = null; gravarEfeitosRef.current = null;
    // 11/12 (desempenho; Rúben: «mais de 10 s a carregar as Operações»): os negócios e as obras pedem-se logo, mal se sabe a organização
    // (antes só depois dos papéis, das permissões, do Catálogo, da agenda e das visitas: ~2,5 s parados); montam-se mais abaixo, no mesmo
    // sítio de sempre. As sugestões do formulário esperam por saber se a leitura é só a da execução (quem não as pode ler nem as pede).
    let definirSemSugestoes: (v: boolean) => void = () => undefined;
    const pSemSugestoes = new Promise<boolean>((ok) => { definirSemSugestoes = ok; });
    // 11/12 (desempenho, 20270138400000): primeiro os ativos (a página fica pronta com eles), as concluídas a seguir, por trás. Com uma
    // obra ou um negócio no endereço lê-se tudo de uma vez (pode ser um concluído).
    const parte = obraPedida.current || negocioPedido.current ? undefined : "ativos" as const;
    const pNegocios = pedirNegocios(supabase, org, { semSugestoes: pSemSugestoes, parte }).then((v) => ({ v }), (e: unknown) => ({ e }));
    (async () => {
      // 30/10: a pessoa do RH ligada à conta, `todos` (pessoas.edit, admin) e o Técnico (neg_meus_papeis; 17/11: os outros papéis saíram)
      const rh = await lerMeusPapeis(supabase, org);
      if (!vivo) return;
      // 17/11: as vistas vêm SÓ das permissões negocios.* do perfil (fn_cat_pode); o Papel no Negócio do RH saiu. Quem vê todos
      // (pessoas.edit, admin) abre no papel que as permissões dão; o «A ver como» continua com todos. Uma escolha à mão mantém-se.
      const codigos = await lerPermissoesReais(org);
      if (!vivo) return;
      // 12/11: guarda o que se leu (para a simulação recalcular os papéis). O que se lê e grava aqui decide-se pelos papéis REAIS (mp);
      // se já se simula (a lista de funções chegou durante a abertura), a simulação aplica-se por cima, só no ecrã.
      papeisBase.current = { rh, codigos };
      const { mp, papel } = aplicarPapeis(papeisBase.current, null);
      if (!papel) { setErroLer("Não tem nenhum papel no Negócio. Peça um perfil com permissões do Negócio."); return; }
      S.role = papel;
      if (simuladosRef.current) {
        antesDeSimular.current = { escolha: escolhaRef.current, role: S.role };
        escolhaRef.current = null;
        const s = aplicarPapeis(papeisBase.current, simuladosRef.current);
        if (s.papel) S.role = s.papel;
      }
      // 09/11 (20270111100000): quem vê todos (admin, pessoas.edit) nunca tem a leitura reduzida e segue logo; os outros esperam pelas
      // permissões, para não pedir o que a base lhes recusa (as linhas de negócio, os ajustes dos campos, as sugestões, a prontidão)
      if (!mp.todos) await permsLidas();
      if (!vivo) return;
      const so = !mp.todos && soExecucaoRef.current;
      // 23/11 (revisão no 1015: «abrir o Estúdio da obra pelo endereço fica 10 a 15 s em "A ler os negócios…"»): as leituras que não
      // dependem do Catálogo começam já, ao mesmo tempo que ele (antes iam uma a uma, depois dele); aplicam-se pela ordem de sempre
      const ja = <T,>(p: Promise<T>) => p.then((v) => ({ v }), (e: unknown) => ({ e }));
      const tirar = async <T,>(p: Promise<{ v: T } | { e: unknown }>): Promise<T> => { const r = await p; if ("e" in r) throw r.e; return r.v; };
      const pEquipas = carregarEquipasObra(supabase, org).catch(() => undefined);
      const pCampos = so ? undefined : ja(lerCamposConfigBase(supabase, org));
      const pGestores = ja(lerGestoresObra(supabase, org));
      const pAgenda = ja(carregarAgendaReal(supabase, org));
      const pVisitas = ja(carregarVisitasCrm(supabase, org));
      const pRececoes = ja(lerRececoes(supabase, org)), pRespostas = ja(lerRespostas(supabase, org));
      definirSemSugestoes(so);
      // 11/11 (F1): um erro do Catálogo (ex.: CT001) não bloqueia o ecrã: avisa e os negócios abrem só para consulta
      const cat = await carregarCatalogo(supabase, org, S, { semLinhasModelo: so, tolerante: true, leve: true });
      catalogoFalhou.current = !!cat.erro;
      if (cat.erro) avisar({ msg: "O Catálogo não carregou", sub: `${cat.erro} Os negócios abrem só para consulta.`, kind: "bad" });
      // 9/11: as equipas de obra da empresa (o plano escolhe a equipa toda ou nenhum membro); um erro aqui não para nada
      await pEquipas;
      // 3/11 (Rúben): os campos das fases e o impacto no orçamento como a organização os ajustou (Pessoas › Workflow); sem ajustes, os de sempre
      await carregarCamposConfig(supabase, org, S, { semLer: so, ...(pCampos ? { lido: tirar(pCampos) } : {}) });
      // 11/11 (Rúben): quem configura os campos (pessoas.config) muda o impacto de uma resposta ao lado do campo
      const gravarEfeitos: NonNullable<typeof gravarEfeitosRef.current> = async (efeitos) => {
        const { data, error } = await supabase.rpc("neg_guardar_campos_config" as never, { p_org: org, p_campos: null, p_efeitos: efeitos } as never);
        if (error) return error.message || "Não foi possível gravar.";
        definirEfeitosCampos(lerCamposConfig(data).efeitos);
        return null;
      };
      gravarEfeitosRef.current = so ? null : gravarEfeitos;
      definirGravarEfeitos(!so && pode("pessoas.config") ? gravarEfeitos : null);
      // 30/10: o responsável de obra (o técnico vê-o no Hoje) é o Gestor de obra do RH
      aplicarGestoresObra(await tirar(pGestores));
      // 30/10: os materiais que o Gestor de obra junta às tarefas são os produtos e consumíveis do Catálogo (com o id, para a encomenda)
      const K = lerCatalogo(), custo = new Map([...K.produtos.map((p) => [p.id, { preco: p.custo, forn: p.fornecedor }] as const),
        ...(K.consumiveisCriados ?? []).map((c) => [c.id, { preco: c.preco, forn: c.fornecedor }] as const)]);
      definirMateriaisReais(cat.produtos.map((p) => {
        const c = custo.get(p.id);
        return { n: p.name, q: 1, un: p.unidade ?? "un", produto: p.id, ...(c?.preco ? { preco: c.preco } : {}), ...(c?.forn ? { forn: c.forn } : {}) };
      }));
      // 28/10: as ausências aprovadas no RH dos técnicos (plano e agenda); um erro aqui não impede os negócios de abrir
      const ag = await tirar(pAgenda);
      if (ag.erro) avisar({ msg: "A agenda do RH não carregou", sub: ag.erro, kind: "bad" });
      // 29/10: as visitas marcadas no CRM (Pipeline, agenda) também na agenda da Emylia
      const vc = await tirar(pVisitas);
      if (vc.erro) avisar({ msg: "As visitas da agenda do CRM não carregaram", sub: vc.erro, kind: "bad" });
      ids.current = idsServico(cat.M.ids.servico);
      const pedidos = await tirar(pNegocios);
      const lidos = montarNegocios(pedidos, ids.current, S.campos);
      if (!vivo) return;
      aplicarLidos(lidos);
      // 12/11: o plano da obra conta também o que a agenda real já tem marcado aos técnicos fora dos negócios lidos (tarefas de obra, visitas)
      aplicarCompromissos(TECS, new Set(S.deals.map((d) => d.id)));
      // 4/11: a morada que a lead já trazia (a da ficha da pessoa), para o passo «Morada da obra»; um erro a ler não para nada
      void lerMoradasDasPessoas(supabase, [...refs.current.values()].map((r) => r.entityId)).then((m) => {
        if (!vivo) return;
        sugerirMoradas(S.deals, (d) => refs.current.get(d.id)?.entityId, m);
        redesenhar();
      });
      // 4/11: o que a lead trouxe da Nova lead (os campos da Olyvia original), para a fase Lead; um erro a ler não para nada
      void lerDadosDasLeads(supabase, org, [...refs.current.values()].map((r) => r.entityId)).then(({ porPessoa, fontes }) => {
        if (!vivo) return;
        for (const d of S.deals) {
          const e = refs.current.get(d.id)?.entityId, x = e ? porPessoa.get(e) : undefined;
          if (x) d.dadosLead = x; else delete d.dadosLead;
        }
        setFontesLead(fontes);
        redesenhar();
      });
      // 2/11 (20270103800000): o auto de receção que o cliente assinou no portal passa a assinado na obra (o relatório final); grava-se a seguir
      const rececoes = await tirar(pRececoes);
      if (!vivo) return;
      const recebidas = S.deals.filter((d) => { const ref = refs.current.get(d.id); return !!ref && aplicarRececao(d, rececoes.get(ref.id)); }).length;
      // 2/11 (20270103900000): as respostas do cliente no portal (aviso de pagamento, adendas) com as ações da V1; grava-se a seguir
      const respostas = await tirar(pRespostas);
      if (!vivo) return;
      const numeroDe = new Map([...refs.current].map(([n, r]) => [r.id, n]));
      const numeroDeNegocio = (id: string): number | undefined => [...refs.current].find(([, r]) => r.id === id)?.[0];
      const Aresp = acoes(S, avisar, (fn) => fn());
      for (const r of respostas) {
        const d = S.deals.find((x) => x.id === numeroDe.get(r.negocio));
        if (d && aplicarResposta(d, Aresp, r)) respostasAplicadas.current.push(r.id);
      }
      // 3/11: o que veio do portal (o cliente avisou, assinou, recebeu a obra) não é de ninguém da equipa
      marcarAutor(S.deals, "");
      // 30/10: os planos por aprovar com tarefas por atribuir (o RH não tinha técnicos do ofício quando se geraram) ficam com os técnicos
      // que o RH já tem; grava-se a obra a seguir. Só quem grava a obra (o Gestor de obra; ou quem vê todos) o faz.
      // 27/11 (obra Schroeder): com «Técnicos escolhidos depois» o plano por aprovar fica sem técnicos (não se preenchem ao abrir)
      const atribuidas = mp.todos || mp.papeis.includes("operacoes") ? S.deals.reduce((a, d) => a + (tecnicosDepois(d) ? 0 : atribuirPorAtribuir(d.obra.plano)), 0) : 0;
      // F3: a prontidão das encomendas de cliente emitidas (o passo «À espera dos materiais»); 09/11: não com a leitura reduzida (recusa-a)
      if (!so) await lerProntidoes(supabase, org, contratosDasEcs(S.deals));
      if (!vivo) return;
      // 3/11: a obra pedida no endereço (a notificação de uma mensagem do cliente), se o negócio já tem plano
      const op = obraPedida.current;
      if (op && S.deals.some((x) => x.id === op && x.obra.plano)) { S.view = "operacoes"; S.op = op; S.deal = null; }
      const np = negocioPedido.current;
      if (np && S.deals.some((x) => x.id === np)) { S.view = "negocio"; S.deal = np; S.op = null; }
      setPronto(true);
      // 11/12 (desempenho): a página já mostra os dados: os contadores do menu, as notificações e o chat podem ir (prioridadeCarga)
      libertarSecundarios();
      // 9/11: o Estúdio (no mesmo separador) lê daqui o Catálogo, os técnicos e as obras marcadas, para o plano da obra da visita
      definirEstadoVivo(S, org);
      preencherDaFicha();
      // 2/11: a vista do cliente grava-se depois de as encomendas carregarem (leva o estado dos materiais) e só depois os avisos
      const pEncomendas = carregarEncomendas(lidos, true).catch(() => undefined).then(() => publicarVistasCliente()).then(avisarClientes);
      // 11/12 (desempenho, 20270138400000): a parte das concluídas, por trás; entra com os mesmos passos da abertura
      if (parte) {
        void (async () => {
          const p2 = await pedirNegocios(supabase, org, { parte: "concluidos" });
          if (!vivo) return;
          const lidos2 = montarNegocios({ ...p2, autores: pedidos.autores, sugestoes: pedidos.sugestoes }, ids.current, S.campos);
          const deals = juntarLidos(lidos2);
          if (!vivo || !deals.length) return;
          aplicarCompromissos(TECS, new Set(S.deals.map((d) => d.id)));
          const entidades = deals.map((d) => refs.current.get(d.id)?.entityId).filter((e): e is string => !!e);
          void lerMoradasDasPessoas(supabase, entidades).then((m) => {
            if (!vivo) return;
            sugerirMoradas(deals, (d) => refs.current.get(d.id)?.entityId, m);
            redesenhar();
          });
          void lerDadosDasLeads(supabase, org, entidades).then(({ porPessoa, fontes }) => {
            if (!vivo) return;
            for (const d of deals) {
              const e = refs.current.get(d.id)?.entityId, x = e ? porPessoa.get(e) : undefined;
              if (x) d.dadosLead = x; else delete d.dadosLead;
            }
            if (fontes.length) setFontesLead((ant) => [...ant, ...fontes.filter((f) => !ant.some((a) => JSON.stringify(a) === JSON.stringify(f)))]);
            redesenhar();
          });
          const recebidas2 = deals.filter((d) => { const ref = refs.current.get(d.id); return !!ref && aplicarRececao(d, rececoes.get(ref.id)); }).length;
          const meus = new Set(deals.map((d) => d.id));
          let respondidas = 0;
          for (const r of respostas) {
            const n = numeroDeNegocio(r.negocio);
            const d = n != null && meus.has(n) ? S.deals.find((x) => x.id === n) : undefined;
            if (d && aplicarResposta(d, Aresp, r)) { respostasAplicadas.current.push(r.id); respondidas++; }
          }
          marcarAutor(deals, "");
          redesenhar();
          // as encomendas de todos (depois das da abertura: cada leitura substitui as anteriores), a vista do cliente e os avisos
          await pEncomendas;
          if (!vivo) return;
          void carregarEncomendas([...lidos, ...lidos2], true).catch(() => undefined).then(() => publicarVistasCliente()).then(avisarClientes);
          if (recebidas2 || respondidas) void gravar();
        })().catch((e: Error) => { if (vivo) avisar({ msg: "Os negócios concluídos não carregaram", sub: e.message, kind: "bad" }); });
      }
      if (recebidas) avisar({ msg: "Obra recebida pelo cliente", sub: `${recebidas} ${recebidas === 1 ? "auto de receção foi assinado" : "autos de receção foram assinados"} no portal.`, kind: "ok" });
      if (atribuidas) avisar({ msg: "Técnicos atribuídos", sub: `${atribuidas} ${atribuidas === 1 ? "tarefa ficou" : "tarefas ficaram"} com um técnico do RH.`, kind: "ok" });
      if (atribuidas || recebidas || respostasAplicadas.current.length) void gravar();
    })().catch((e: Error) => { if (vivo) setErroLer(e.message); }).finally(() => definirSemSugestoes(true));
    return () => { vivo = false; definirSemSugestoes(true); };
  }, [org, S, avisar, carregarEncomendas, aplicarLidos, permsLidas]); // eslint-disable-line react-hooks/exhaustive-deps -- gravar só depois de ler
  useEffect(() => () => reporNomesPapeis(), []);
  // 3/11 (20270105200000): perder e anular a perda gravam-se pelas funções da base (neg_guardar_negocio ignora o estado e o motivo); depois,
  // com sucesso ou não, grava-se o resto e relê-se o negócio (a base é que diz se ficou perdido). A base pede negocios.perder.
  useEffect(() => {
    if (!org) return;
    const depois = () => { relerPedido.current = true; redesenhar(); void gravar(); };
    definirPerdaReal({
      perder: (d, fase, motivo) => {
        const ref = refs.current.get(d.id);
        if (!ref) { avisar({ msg: "A perda não ficou gravada", sub: "O negócio ainda não está gravado na base.", kind: "bad" }); return; }
        void perderNegocioReal(ref.id, fase, motivo)
          .catch((e) => { d.perdido = false; avisar({ msg: "A perda não ficou gravada", sub: mensagemDaPerda(e), kind: "bad" }); })
          .finally(depois);
      },
      anular: (d, razao) => {
        const ref = refs.current.get(d.id);
        if (!ref) return;
        void anularPerdaReal(ref.id, razao)
          .catch((e) => { d.perdido = true; avisar({ msg: "A perda não foi anulada", sub: mensagemDaPerda(e), kind: "bad" }); })
          .finally(depois);
      },
    });
    return () => definirPerdaReal(null);
  }, [org, avisar, redesenhar, gravar]);
  // 9/11 (Rúben: «o super admin deve sempre ter botões para fazer ações pelo cliente e pelo fornecedor»): numa base com o modo de teste
  // ligado, o super admin da organização aceita a proposta e assina o contrato pelo cliente (o caminho do portal) e confirma a encomenda
  // pelo fornecedor; depois relê o negócio (a fase, o contrato e as encomendas vêm da base). Sem modo de teste, os botões não existem.
  useEffect(() => {
    if (!org) return;
    let vivo = true;
    const reler = async () => {
      const relidos = await lerNegocios(supabase, org, ids.current, S.campos, { semSugestoes: soExecucaoRef.current });
      aplicarLidos(relidos);
      await carregarEncomendas(relidos);
    };
    const peloCliente = async (d: Negocio, acao: "sign_proposal" | "sign_contract") => {
      const ref = refs.current.get(d.id);
      try {
        if (!ref) throw new Error("O negócio ainda não está gravado na base.");
        const docs = await documentosDoNegocio(supabase, ref.id);
        const doc = acao === "sign_proposal" ? docs.proposal : docs.contract;
        if (!doc) throw new Error(acao === "sign_proposal" ? "A proposta ainda não está na base." : "O contrato ainda não está na base.");
        await simularCliente(supabase, acao, doc);
        await reler();
        avisar({ msg: acao === "sign_proposal" ? "Proposta aceite pelo cliente (teste)" : "Contrato assinado pelo cliente (teste)", sub: "Pelo caminho do portal, sem o código por SMS.", kind: "ok" });
      } catch (e) {
        avisar({ msg: "O teste não foi feito", sub: (e as Error).message, kind: "bad" });
      } finally { redesenhar(); }
    };
    void podeModoTeste(supabase, org).then((pode) => {
      if (!vivo) return;
      setAndaimeTeste(pode); // os seletores de teste do topo seguem o mesmo modo de teste das Ferramentas
      definirModoTeste(!pode ? null : {
        aceitarProposta: (d) => peloCliente(d, "sign_proposal"),
        assinarContrato: (d) => peloCliente(d, "sign_contract"),
        confirmarFornecedor: async (uuid) => {
          try {
            await simularFornecedor(supabase, uuid);
            await reler();
            avisar({ msg: "Encomenda confirmada pelo fornecedor (teste)", sub: "Como no portal do fornecedor.", kind: "ok" });
          } catch (e) {
            avisar({ msg: "O teste não foi feito", sub: (e as Error).message, kind: "bad" });
          } finally { redesenhar(); }
        },
        levarAoArranque: (lista, aoPasso, opcoes) => arranqueRef.current(lista, aoPasso, opcoes),
        // 27/11 (Rúben: «um botão para dar "ok" aos materiais de uma obra»): recebe as POs da obra e dá entrada do que falta, sem fornecedores
        garantirMateriais: async (contrato) => {
          try {
            const r = await garantirMateriaisTeste(supabase, org, contrato, await resolveCurrentBusinessUserId());
            await reler();
            avisar(textoGarantir(r));
          } catch (e) {
            avisar({ msg: "O teste não foi feito", sub: (e as Error).message, kind: "bad" });
          } finally { redesenhar(); }
        },
      });
    });
    // FERRAMENTAS-TESTE (temporário, remover antes da main): aceitar/assinar como o cliente no passo do negócio (19/11: só o super admin)
    void podeSimularClienteTeste(supabase, org).then((pode) => {
      if (!vivo) return;
      definirSimularClienteTeste(!pode ? null : {
        aceitarProposta: (d) => peloCliente(d, "sign_proposal"),
        assinarContrato: (d) => peloCliente(d, "sign_contract"),
      });
    });
    return () => { vivo = false; definirModoTeste(null); definirSimularClienteTeste(null); /* FERRAMENTAS-TESTE */ };
  }, [org, S, avisar, redesenhar, aplicarLidos, carregarEncomendas]);

  // 30/10: Compras e armazém aprova a encomenda a fornecedor no passo dos materiais; depois relê as encomendas do negócio
  useEffect(() => {
    if (!org) return;
    definirAprovadorPo(async (uuid) => {
      try {
        const r = await aprovarPoReal(supabase, uuid);
        avisar(r.publicada ? { msg: "Encomenda aprovada", sub: "Já está no portal do fornecedor.", kind: "ok" }
          : { msg: "Encomenda aprovada", sub: r.aviso ?? "O fornecedor não tem portal: envie-lhe a encomenda por email.", kind: "ok" });
        const relidos = await lerNegocios(supabase, org, ids.current, S.campos, { semSugestoes: soExecucaoRef.current });
        await carregarEncomendas(relidos);
      } catch (e) {
        avisar({ msg: "A encomenda não foi aprovada", sub: (e as Error).message, kind: "bad" });
      } finally { redesenhar(); }
    });
    return () => definirAprovadorPo(null);
  }, [org, avisar, carregarEncomendas, redesenhar]);
  // 19/11 (auditoria, lote 2): «Pedir o que falta ao fornecedor» no passo Materiais da obra, a RPC do Inventário; depois relê as encomendas
  useEffect(() => {
    if (!org) return;
    definirPedidorFalta(async (contrato) => {
      try {
        avisar(textoPedido(await pedirFaltaReal(supabase, contrato)));
        const relidos = await lerNegocios(supabase, org, ids.current, S.campos, { semSugestoes: soExecucaoRef.current });
        await carregarEncomendas(relidos);
      } catch (e) {
        avisar({ msg: "Não foi possível pedir ao fornecedor", sub: (e as Error).message, kind: "bad" });
      } finally { redesenhar(); }
    });
    return () => definirPedidorFalta(null);
  }, [org, avisar, carregarEncomendas, redesenhar]);
  // 30/10 (20270101350000): os materiais novos da obra (o Gestor de obra) vão à encomenda a fornecedor da base, pendente para Compras
  useEffect(() => {
    if (!org) return;
    definirAjusteReal((d, motivo, linhas) => {
      const ref = refs.current.get(d.id);
      void (async () => {
        try {
          if (!ref) throw new Error("O negócio ainda não está gravado na base.");
          const { data, error } = await supabase.rpc("obra_encomendar_materiais" as never, { p_org: org, p_negocio: ref.id, p_motivo: motivo,
            p_linhas: linhas.map((l) => ({ produto: l.produto, q: l.q, n: l.n, tarefa: l.tarefa })) } as never);
          if (error) throw new Error(error.message);
          // 30/10 (20270101400000): cada material é uma linha da encomenda de cliente; o stock reserva-se primeiro (reservadas)
          const r = (data ?? {}) as { encomendas?: { numero: string; fornecedor: string | null }[]; fora?: { n: string; motivo: string }[]; reservadas?: number };
          const pos = r.encomendas ?? [], fora = r.fora ?? [], reservadas = r.reservadas ?? 0;
          if (reservadas) avisar({ msg: "Materiais novos reservados para a obra", sub: `${reservadas} ${reservadas === 1 ? "material havia" : "materiais havia"} em stock: ficam reservados para esta obra.`, kind: "ok" });
          if (pos.length) avisar({ msg: "Materiais novos pedidos ao fornecedor", kind: "ok",
            sub: `${pos.map((p) => `${p.numero}${p.fornecedor ? `, ${p.fornecedor}` : ""}`).join(" · ")} · a aprovar por Compras e armazém` });
          if (fora.length) {
            avisar({ msg: "Materiais sem fornecedor", sub: `${fora.map((x) => `${x.n} (${x.motivo})`).join(" · ")}. Ligue um fornecedor preferido no Catálogo.`, kind: "bad", atraso: 300 });
            run(() => desfazerAjusteReal(d, linhas.filter((l) => fora.some((x) => x.n === l.n))));
          }
          const relidos = await lerNegocios(supabase, org, ids.current, S.campos, { semSugestoes: soExecucaoRef.current });
          await carregarEncomendas(relidos);
        } catch (e) {
          avisar({ msg: "Os materiais novos não foram pedidos", sub: (e as Error).message, kind: "bad" });
          run(() => desfazerAjusteReal(d, linhas));
        }
      })();
    });
    return () => { definirAjusteReal(null); definirMateriaisReais(null); };
  }, [org, avisar, carregarEncomendas, run]);

  // 29/10 (visto no teste no browser): como na V1 (PrototipoNegocios), o "pulse" acende a secção uma vez e desliga-se. Sem isto, um
  // "Fechar levantamento" com campos em falta deixava o pulse "falta" ligado e a página voltava sempre ao primeiro passo com falta
  // (não se conseguia abrir outro passo); e os negócios novos deixam de estar marcados como "frescos" depois de se mostrarem.
  useEffect(() => {
    const alvo = S.pulse;
    if (!alvo) return;
    S.pulse = null;
    document.getElementById(alvo)?.scrollIntoView({ behavior: "smooth", block: alvo === "verif" ? "center" : "start" });
  });
  useEffect(() => { S.deals.forEach((d) => (d.fresh = false)); });

  // 29/10: como na V1, o pagamento valida-se sozinho a partir do Eticadata (a ponte erp-fatura): as faturas por pagar leem-se a cada
  // 2 minutos; sem o ERP ao alcance, volta a tentar de 10 em 10 minutos, sem avisos. Só para quem pode validar pagamentos e nunca no técnico.
  useEffect(() => {
    if (!pronto) return;
    let t = 0, parado = false;
    const volta = async () => {
      const porPagar = S.deals.filter((d) => d.fin.fatura?.n && !d.fin.pago && !d.perdido);
      let proxima = 10 * 60_000;
      if (porPagar.length && S.role !== "tecnico" && podeNeg(S.role, "finance.validate_payment")) {
        const r = await lerFaturaErp(porPagar[0].fin.fatura!.n);
        if (parado) return;
        if ("info" in r || r.motivo === "nao_existe") { run(() => porPagar.forEach((d) => A.verificarErp(d.id, true))); proxima = 2 * 60_000; }
      }
      t = window.setTimeout(() => { void volta(); }, proxima);
    };
    t = window.setTimeout(() => { void volta(); }, 5_000);
    return () => { parado = true; window.clearTimeout(t); };
  }, [A, S, pronto, run]);

  // 29/10: "Editar os dados do cliente" (menu do negócio) também muda o contacto do CRM: o nome, o email e o telefone principais da ficha
  // da pessoa (anew_entities). O resto (NIF, morada da obra) fica no negócio e grava-se com ele.
  // 4/11: na fase Lead, «O que veio na lead» grava na pessoa (gravarDadosDaLead); as fontes e os comerciais para escolher
  const [fontesLead, setFontesLead] = useState<FonteLead[]>([]);
  const [comerciaisLead, setComerciaisLead] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!org) return;
    let vivo = true;
    void lerComerciais(org).then((c) => { if (vivo) setComerciaisLead(c.users.map((u) => ({ id: u.id, name: u.name }))); }).catch(() => undefined);
    return () => { vivo = false; };
  }, [org]);
  useEffect(() => definirGuardarDadosLead(async (d, m) => {
    if (!org || !d.dadosLead) throw new Error("Não foi possível gravar: o negócio não tem pessoa.");
    return gravarDadosDaLead(supabase, org, d.dadosLead, m);
  }, { fontes: fontesLead, comerciais: comerciaisLead }), [org, fontesLead, comerciaisLead]);

  // 4/11: «Morada de quem pede» (fase Lead): lê e grava a morada da ficha do cliente (a da obra é outra e grava-se com o negócio)
  useEffect(() => definirMoradaDaEntidade({
    ler: async (entityId) => {
      const m = await lerMoradaDaEntidade(supabase, entityId);
      return m ? { rua: m.morada, cp: m.cp, localidade: m.localidade, fracao: m.fracao } : null;
    },
    gravar: async (entityId, m) => {
      if (!org) throw new Error("Não foi possível gravar: falta a organização.");
      return gravarMoradaPrincipal(entityId, org, m);
    },
  }), [org]);

  useEffect(() => definirGuardarCliente((d, x, mudou, o) => {
    const ref = refs.current.get(d.id);
    if (!ref) return;
    void (async () => {
      if (mudou.includes("nome")) {
        const { error } = await (supabase.from("anew_entities" as never) as unknown as { update: (r: object) => { eq: (c: string, v: string) => Promise<{ error: { message: string } | null }> } })
          .update({ display_name: x.nome.trim() }).eq("id", ref.entityId);
        if (error) throw new Error(error.message);
      }
      // com o acesso a seguir para o portal, é esse envio que põe o email no contacto (garantirEmailDoContacto)
      if (mudou.includes("email") && x.email.trim() && !o.portal) await linkEntityEmail(ref.entityId, x.email.trim().toLowerCase());
      if (mudou.includes("telefone") && x.telefone.trim()) await linkEntityPhone(ref.entityId, x.telefone.trim());
      avisar({ msg: "Dados do cliente gravados", sub: "No negócio e no contacto do CRM", kind: "ok" });
    })().catch((e: Error) => avisar({ msg: "O contacto do CRM não ficou atualizado", sub: e.message, kind: "bad" }));
  }), [avisar]);

  // a letra da Emylia (Lexend)
  useEffect(() => {
    if (document.getElementById("pn-lexend")) return;
    const l = document.createElement("link");
    l.id = "pn-lexend"; l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=Lexend:wght@400;500;600&display=swap";
    document.head.appendChild(l);
  }, []);

  // 28/10: a equipa da agenda (os técnicos do RH e quem entrou, com o papel do "A ver como") e o técnico da conta (o Hoje do técnico fica
  // no dele). Ao sair da página, a agenda volta a não ter equipa real nem ausências.
  const minha = useMinhaPessoa();
  // o nome de quem entrou: o da ficha do RH; sem ficha, o da conta (anew_users), para as visitas com o nome dele lhe aparecerem na agenda
  const [nomeConta, setNomeConta] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const id = await resolveCurrentBusinessUserId();
      if (!id) return;
      const { data } = await (supabase.from("anew_users" as never) as unknown as { select: (c: string) => { eq: (c: string, v: string) => { maybeSingle: () => Promise<{ data: { name: string | null; email: string | null } | null }> } } })
        .select("name, email").eq("id", id).maybeSingle();
      if (vivo && data) setNomeConta(data.name?.trim() || data.email?.split("@")[0] || null);
    })().catch(() => undefined);
    return () => { vivo = false; };
  }, []);
  // 30/10: sem ler o RH (sem permissão nele), a pessoa vem da conta pelos papéis (neg_meus_papeis)
  const eu = minha.loading ? null : { pessoaId: minha.pessoaId ?? meus?.pessoa?.id ?? null, nome: minha.nome ?? meus?.pessoa?.nome ?? nomeConta ?? "Eu" };
  nomeEu.current = eu && eu.nome !== "Eu" ? eu.nome : "";
  // 19/11 (auditoria): o que a conta aceita (as medidas) fica com a pessoa, não com o papel
  useEffect(() => { definirPessoaLigada(eu && eu.nome !== "Eu" ? { id: eu.pessoaId, nome: eu.nome } : null); }, [eu?.pessoaId, eu?.nome]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => definirPessoaLigada(null), []);
  const tecConta = pronto ? tecnicoDaConta(S.tecnicos ?? [], eu) : null;
  useEffect(() => {
    if (!pronto) return;
    definirEquipaReal(equipaReal(S.tecnicos ?? [], eu, S.role));
  }, [pronto, S, S.role, eu?.pessoaId, eu?.nome]); // eslint-disable-line react-hooks/exhaustive-deps -- eu é recriado a cada render
  useEffect(() => () => { definirEquipaReal(null); aplicarAgenda([]); definirRhDaAgenda(null); definirEncomendasReais(null); definirVisitasCrm(null); }, []);
  // 28/10: o modo real da V1 (2.0): o portal com a conta real e o email do cliente obrigatório, e a leitura do Eticadata pela ponte
  useEffect(() => {
    if (!org) return;
    definirModoReal(org, activeCompany?.name ?? "");
    definirFotosObraDoPortal(false); // 20/11: as fotografias da obra lêem-se como equipa (neg_obra_foto)
    const desligar = definirCriadorContas((e) => {
      if (e.conta.tipo !== "cliente") return;
      definirResultadoConta(e.n, { fase: "a criar" });
      marcarContaPortal(S, e, { fase: "a criar" });
      filaPortal.current.push(e);
    });
    return () => { desligar(); definirModoReal(null); };
  }, [org, activeCompany?.name, S]);
  // 12/11 (/tecnicos): o super admin vê o ecrã do técnico escolhido (?tec=), mesmo que a conta dele seja de um técnico
  if (verTecnicos) {
    if (S.role !== "tecnico") S.role = "tecnico";
    if (S.view !== "hoje") { S.view = "hoje"; S.deal = null; S.op = null; }
    const tecPedido = params.get("tec");
    // sem ?tec= (a primeira vez, ou o «voltar» até lá), o de omissão do Hoje do técnico (o primeiro com trabalho hoje)
    // (o mesmo que HojeTecnico mostra; o motor usa S.tec para quem regista, por isso nunca fica vazio)
    const tecValido = tecPedido && TECS.some((x) => x.id === tecPedido) ? tecPedido : tecnicosComTrabalho(S.deals)[0] ?? TECS[0]?.id;
    if (S.tec !== tecValido) S.tec = tecValido;
  } else if (tecConta && S.tec !== tecConta) S.tec = tecConta;
  // 4/12: o técnico de fora fica sempre no Hoje (um «abrir a obra» da agenda não o leva a outra vista)
  if (soOMeuDia && S.view !== "hoje") { S.view = "hoje"; S.deal = null; S.op = null; }
  // 09/11: quem só pode ser o técnico (sem ver todos) fica sempre fixo no seu, mesmo sem técnico ligado (null: o aviso), e nunca vê o de outro
  const fixarTecnico = !verTecnicos && (!!tecConta || (!!meus && !meus.todos && S.role === "tecnico"));
  // 09/11: cada separador só aparece a quem tem a permissão dele (perfil OU admin): o Hoje sempre; os Negócios (e a ficha) com
  // pessoas.view; as Operações com negocios.obra.executar ou negocios.obra.planear. As outras vistas (que abrem páginas reais) não se tocam.
  const vistaPermitida = (v: Vista): boolean =>
    v === "negocios" || v === "negocio" ? pode("pessoas.view")
      : v === "operacoes" ? pode("negocios.obra.executar") || pode("negocios.obra.planear") || pode("negocios.obra.ver")
      : true;
  // numa vista que não pode ver (o endereço, o menu, uma ligação dentro de um ecrã), fica no Hoje; só com as permissões lidas
  if (codigosLidos && !permsPerfilALer && !vistaPermitida(S.view)) { S.view = "hoje"; S.deal = null; S.op = null; }
  const ctx: Ctx = { S, A, run, go, q, setQ, ...(fixarTecnico ? { tecnicoFixo: { ref: tecConta } } : {}),
    // 03/12: quem não planeia a obra (o supervisor de obra) vê o ecrã do técnico só a ler: registar por ele seria recusado pelo servidor
    ...(verTecnicos ? { verTecnicos: { escolher: (id: string) => navigate({ search: "?tec=" + encodeURIComponent(id) }), soLer: !pode("negocios.obra.planear") } } : {}),
    podeCriarNegocio: pode("pessoas.create"), podeVerNegocio: pode("pessoas.view"), podeVerInventario: podeRota("client_orders.view"),
    podeVerCatalogo: podeRota("services.view"),
    ...(pode("pessoas.create") && pode("negocios.orcamento.editar") && pode("negocios.proposta.decidir") && pode("negocios.contrato.editar") ? { importarObra: () => setImportarAberto(true) } : {}),
    idNegocioBase: (numero) => refs.current.get(numero)?.id ?? null,
    // a leitura reduzida também quando é a da conta REAL: os dados que a base não devolveu não se desenham como se existissem
    ...(soExecucao || soExecucaoReal ? { leituraReduzida: true } : {}) };
  // 09/11: o perfil de técnico de obra sem a conta ligada a uma pessoa do RH: sem papel, o aviso de ligar a conta em vez do erro
  const semContaLigada = !!meus && !meus.todos && !meus.pessoa && meus.papeis.length === 0 && tecnicoPorPerfil;
  const doCrm = S.view === "negocio" && S.deal != null && soLeitura.current.has(S.deal);
  const faltaAqui = S.view === "negocio" && S.deal != null && !doCrm ? faltaDoNegocio(S.deal) : null;
  const comOComercialAqui = faltaAqui !== null;
  const foraDoAmbitoAqui = S.view === "negocio" && S.deal != null && !doCrm && foraDoAmbito.current.has(S.deal);
  const negocioSoLeitura = comOComercialAqui || foraDoAmbitoAqui;

  // 4/12: o «Modo de teste» só aparece ao super-admin no ambiente de teste (fn_modo_teste_para_mim, o mesmo das Ferramentas de teste).
  // Antes, o «Simular função» aparecia a quem conseguisse ler as funções da organização; agora é andaime de teste como o «A ver como».
  const temModoTeste = !verTecnicos && !soOMeuDia && andaimeTeste;
  if (isLoading) return <OlyviaLoader className="min-h-[50vh] p-6" />;
  if (!org) return <div className="p-6">Escolha uma organização para ver os negócios.</div>;
  // 9/12: cria a obra importada pela ação do motor (como um clique), espera que fique gravada na base e anexa-lhe os ficheiros
  const criarObraImportada = async (m: ObraImportada, fs: FicheiroObra[], aoPasso: (t: string) => void): Promise<{ id: number; falhas: string[]; avisos: string[] } | null> => {
    if (!org) return null;
    // 9/12 (MD1487 na lead 1076): sem o Catálogo, ou com o negócio só para consulta, a gravação não escreve nada e a obra ficava só no ecrã
    // (e na vista do cliente): pára-se antes de mexer no negócio
    if (catalogoFalhou.current) throw new Error("O Catálogo não carregou, por isso nada se grava nesta página. Volte a abrir a página e importe outra vez. Não foi criado nada.");
    if (m.negocioId != null && soLeitura.current.has(m.negocioId))
      throw new Error(`O negócio ${m.negocioId} abre só para consulta (tem documentos do CRM). Escolha outra lead ou importe como cliente novo. Não foi criado nada.`);
    const falta = m.negocioId != null ? faltaDoNegocio(m.negocioId) : null;
    if (falta) throw new Error(`${avisoDaFase(falta)} Não foi criado nada.`);
    // 9/12 (teste do MD 1586): o cliente pode já existir na organização (outro negócio dele); o negócio importado fica dessa pessoa.
    // Sem esta procura, a base recusava criar outra pessoa com o mesmo email ou telefone e o negócio não gravava.
    if (m.negocioId == null && !m.pessoaId && (m.email || m.tel)) {
      aoPasso("A procurar o cliente nas Pessoas…");
      const { pessoas } = await procurarDuplicados(org, { nome: m.nome, email: m.email || null, telefone: m.tel || null, nif: null });
      const existe = pessoas.find((p) => p.visivel && p.entityId);
      if (existe?.entityId) m = { ...m, pessoaId: existe.entityId };
      else if (pessoas.length) throw new Error("Já existe nas Pessoas alguém com este email ou telefone, mas não o consegue ver. Peça acesso a essa pessoa ou mude o contacto antes de importar.");
    }
    let id = -1;
    run(() => { id = A.importarObra(m); });
    if (id < 0) return null; // o motor já avisou porquê (o ecrã de importar diz para ver o aviso)
    aoPasso("A gravar o negócio, o orçamento e o plano…");
    const esperar = async () => { await gravar(); while (aGravar.current) await new Promise((r) => setTimeout(r, 300)); };
    await esperar();
    for (let k = 0; k < 10 && !refs.current.get(id); k++) { await new Promise((r) => setTimeout(r, 600)); await esperar(); }
    // não se cria outra vez: o negócio está no ecrã e a gravação volta a tentar a cada mudança
    if (!refs.current.get(id)) throw new Error(`O negócio ${id} ficou no ecrã mas a base ainda não o gravou (veja o aviso «Não gravou»). Não importe outra vez: feche esta janela, abra o negócio ${id} e, quando gravar, junte os ficheiros na janela do contrato.`);
    // 9/12: a proposta aceite e o contrato assinado (ou a venda direta) na base; sem isto o negócio ficava na fase Negócio (o 1113)
    aoPasso(m.semContrato ? "A dar a venda direta como aceite…" : "A dar a proposta como aceite e o contrato como assinado…");
    let faltaEmpresa = false;
    try {
      ({ faltaEmpresa } = await fecharVendaImportada(org, refs.current.get(id)!.id, m.semContrato ? null : contratoAssinadoDe(fs) ?? "contrato importado"));
    } catch (e) {
      throw new Error(`O negócio ${id} ficou gravado, mas a base não o deu como ${m.semContrato ? "venda aceite" : "aceite e assinado"}: ${(e as Error).message}. Não importe outra vez.`);
    }
    const falhas = await anexarFicheirosDaObra(org, id, fs, aoPasso);
    const avisos: string[] = [];
    if (faltaEmpresa) avisos.push("O contrato ficou assinado pelo cliente, mas falta a assinatura da empresa (não pode assinar contratos): quem os assina faz «Marcar como assinado» no contrato, e o negócio passa a ganho.");
    aoPasso("A ler o negócio da base…");
    try { aplicarLidos(await lerNegocios(supabase, org, ids.current, S.campos, { semSugestoes: soExecucaoRef.current })); }
    catch (e) { avisos.push(`A releitura do negócio falhou (${(e as Error).message}): recarregue a página para ver o estado certo.`); }
    redesenhar();
    return { id, falhas, avisos };
  };

  return (
    // 04/11/2026: a permissão real de mandar a proposta / o contrato ao portal, para os botões dos passos (permPortalPasso.tsx)
    <PermPortalNegocios>
    {/* 12/11: o passo, a fase que se lê e os Estúdios abertos também vão para o endereço (?passo=, ?fase=, ?estudio=) */}
    <EnderecoAtivo.Provider value={enderecoNoUrl ? "pesquisa" : false}>
    <div className="pn calma pg-root min-h-full bg-background" data-vista={S.view}>
      {/* 25/11 (plano «Obra Viva», etapa 3a): os agentes vigiam todas as obras enquanto a Olyvia está aberta (não desenha nada) */}
      {pronto && !verTecnicos && !soOMeuDia && <VigiaAgentes ctx={ctx} />}
      {ctx.importarObra && (
        <ImportarObra aberto={importarAberto} fechar={() => setImportarAberto(false)} org={org}
          servicos={CATALOGO_TODO.map((c) => ({ id: c.id, n: c.n, un: c.un, ...(c.sku ? { sku: c.sku } : {}) }))}
          criar={criarObraImportada} abrirObra={(id) => run(() => { A.abrirPlano(id); })}
          leads={importarAberto ? S.deals.filter((d) => !d.perdido && !d.anulado && d.fase < 4 && !d.orc?.aceite && refs.current.get(d.id))
            .map((d) => ({ id: d.id, nome: d.nome, tel: d.tel ?? "", email: d.f.email ?? "", morada: d.f.morada ?? "", cp: d.f.cp ?? "", localidade: d.f.localidade ?? "",
              fase: FASES_NOMES[d.fase] ?? "", servico: d.servico })) : []} />
      )}
      {/* 4/12 (Rúben: «parece que tenho um site a abrir dentro do site»): sem barra no topo; a página começa logo pelo conteúdo. As vistas
          abrem-se pelo menu lateral. O «A ver como» e o «Simular função» (andaime de teste, 13/11) ficam atrás de um botão discreto
          «Modo de teste», só para o super-admin no ambiente de teste, e abrem-se na própria linha, sem janela por cima. */}
      {temModoTeste && (
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 px-4 pt-2 text-[15px]">
          {modoTesteAberto && (
            <div id="modo-teste-seletores" role="group" aria-label="Modo de teste" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
              <label className="flex min-w-0 items-center gap-2">
                <span className="hidden text-muted-foreground sm:inline">A ver como</span>
                <select aria-label="A ver como" className="min-h-11 max-w-[60vw] rounded-lg border border-input bg-card px-3 sm:max-w-none" value={S.role}
                  onChange={(e) => run(() => { S.role = escolhaRef.current = e.target.value as Papel; })}>
                  {(meus ? papeisPermitidos(meus) : VISTAS_NEGOCIO).map((p) => <option key={p} value={p}>{PAPEIS[p].n}</option>)}
                </select>
              </label>
              {/* 12/11: «Simular função» (só no ecrã): escolhe uma função da organização e o ecrã responde só com as permissões dela. Só depois de a
                  página abrir (os papéis e os dados ao abrir são os reais). */}
              {simular.funcoes && simular.funcoes.length > 0 && (
                <label className="flex min-w-0 items-center gap-2">
                  <span className="hidden text-muted-foreground sm:inline">Simular função</span>
                  <select ref={simularRef} aria-label="Simular função" aria-busy={simular.aLer} className="min-h-11 max-w-[60vw] rounded-lg border border-input bg-card px-3 sm:max-w-none" value={simular.simulacao?.id ?? ""}
                    disabled={!pronto} onChange={(e) => { if (!simular.aLer) void simular.escolher(e.target.value); }}>
                    <option value="">A minha (real)</option>
                    {simular.funcoes.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>
                </label>
              )}
            </div>
          )}
          {simular.erro && <span role="alert" className="min-w-0 text-sm text-destructive">{simular.erro}</span>}
          <button type="button" onClick={alternarModoTeste} aria-expanded={modoTesteAberto} aria-controls={modoTesteAberto ? "modo-teste-seletores" : undefined}
            className={"inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm hover:bg-muted " + (modoTesteAberto ? "font-medium text-foreground" : "text-muted-foreground")}>
            <FlaskConical className="h-4 w-4" aria-hidden="true" />Modo de teste
          </button>
        </div>
      )}
      {/* 12/11 (/tecnicos): sem a barra de cima, o estado da gravação fica num canto (o que se regista no ecrã do técnico grava) */}
      {(verTecnicos || soOMeuDia) && (
        <span role="status" aria-live="polite" className="pointer-events-none fixed bottom-3 left-3 z-40 rounded-full bg-card/95 px-3 py-1 text-sm shadow-[var(--shadow-sm)] empty:p-0 empty:shadow-none sm:pointer-events-auto sm:static sm:block sm:bg-transparent sm:px-8 sm:pt-3 sm:text-right sm:shadow-none">
          {gravacao.k === "a-gravar" && <span className="text-muted-foreground">A gravar…</span>}
          {gravacao.k === "gravado" && <span className="text-muted-foreground">Gravado</span>}
          {gravacao.k === "erro" && <span className="text-destructive">Não gravou: {gravacao.t}</span>}
        </span>
      )}
      {/* o contentor existe sempre (para o leitor de ecrã anunciar a mudança) e só se preenche ao simular */}
      <div role="status" aria-label="Simulação de função"
        className={simular.simulacao ? "mx-4 mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-[15px] text-foreground" : undefined}>
        {simular.simulacao && (
          <>
            <span className="min-w-0">A simular a função {simular.simulacao.nome}. Só muda o que vê: os dados e as gravações seguem as suas permissões reais (um botão que a sua conta não permite será recusado); custos, retribuições e atribuição de comercial seguem a sua conta real.</span>
            <button type="button" onClick={() => { simular.voltar(); simularRef.current?.focus(); }} className="min-h-10 rounded-lg border border-input bg-card px-3 font-medium text-foreground hover:bg-muted">Voltar à minha</button>
          </>
        )}
      </div>
      {erroLer ? (semContaLigada ? <SemTecnicoLigado /> : <p className="p-6 text-destructive">{erroLer}</p>)
        : perms.leitura.k === "falhou" ? (
          <div role="alert" className="m-4 flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-[15px]">
            <span className="text-destructive">Não foi possível ler as suas permissões nos negócios: sem elas, os negócios não abrem.</span>
            <button type="button" onClick={perms.repetir} className="min-h-10 rounded-lg border border-input bg-card px-3 font-medium hover:bg-muted">Tentar de novo</button>
          </div>
        )
        : !pronto || perms.leitura.k === "a-ler" ? (retratoEcra.retrato && !verTecnicos && !soOMeuDia
          ? <RetratoAAtualizar html={retratoEcra.retrato} />
          : <OlyviaLoader text="A ler os negócios…" className="min-h-[50vh] p-6" />)
        : S.view === "hoje" ? <div ref={retratoEcra.ref} className="contents">{S.role === "tecnico" ? <HojeTecnico {...ctx} /> : <HojeSimples {...ctx} />}</div>
        : S.view === "operacoes" ? <div ref={retratoEcra.ref} className="contents"><OperacoesSimples {...ctx} /></div>
        : S.view === "negocio" && S.deal && S.deals.some((d) => d.id === S.deal) ? <>
            {doCrm && (
              <p role="alert" className="mx-4 mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[15px] text-amber-900">
                {catalogoFalhou.current
                  ? "O Catálogo não carregou: o negócio fica só para consulta; o que mudar neste ecrã não se grava. Volte a abrir a página."
                  : "Este negócio é do CRM: abra-o em Contratos/Propostas. Aqui fica só para consulta; o que mudar neste ecrã não se grava."}
              </p>
            )}
            {comOComercialAqui && (
              <p role="status" className="mx-4 mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[15px] text-amber-900">{avisoDaFase(faltaAqui as string)}</p>
            )}
            {foraDoAmbitoAqui && (
              <p role="status" className="mx-4 mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[15px] text-amber-900">{AVISO_FORA_DO_AMBITO}</p>
            )}
            {/* 12/11: sem a permissão da fase (e não sendo do CRM), os passos e os botões que mudam o negócio ficam desativados: nada se grava.
                20/11: o mesmo fora do âmbito de pessoas.edit (pode_gravar = false). Depois de marcar a visita relê-se (o negócio pode ter
                passado ao comercial da visita e sair do âmbito de quem marcou) */}
            {/* 4/12 (Rúben: «nada de overlays»): um Estúdio aberto (?estudio=) fica no lugar do negócio, que deixa de estar montado */}
            <NegocioOuEstudio ctx={ctx} d={S.deals.find((d) => d.id === S.deal)!}>
            <NegocioSimples key={S.deal} {...ctx} soLeitura={negocioSoLeitura} ajustarPassos={(passos, d) => {
              const r = refs.current.get(d.id), c = { negocioId: r?.id ?? null, ctx, d, podeEditar: !doCrm && !negocioSoLeitura };
              const ajustados = comVisitasDoCrm(comTemplatesNosPassos(passos, c), { ...c, entityId: r?.entityId ?? null, visitasCrm: r?.id ? visitasAberto.visitas : undefined, aposGravarVisita: relerDepoisDaVisita });
              return negocioSoLeitura ? passosSoLeitura(ajustados) : ajustados;
            }} />
            </NegocioOuEstudio>
          </>
        : <div ref={retratoEcra.ref} className="contents"><NegociosSimples {...ctx} /></div>}
      {/* 4/12: sem a barra de cima, o estado da gravação fica colado ao fundo do ecrã, à esquerda (sticky: segue a largura da área da página,
          com ou sem o menu lateral); vazio, não ocupa espaço */}
      {!verTecnicos && !soOMeuDia && (
        <span role="status" aria-live="polite" className="pointer-events-none sticky bottom-3 z-40 ml-4 block w-fit max-w-[calc(100%-2rem)] rounded-full bg-card/95 px-3 py-1 text-sm shadow-[var(--shadow-sm)] empty:p-0 empty:shadow-none">
          {gravacao.k === "a-gravar" && <span className="text-muted-foreground">A gravar…</span>}
          {gravacao.k === "gravado" && <span className="text-muted-foreground">Gravado</span>}
          {gravacao.k === "erro" && <span className="text-destructive">Não gravou: {gravacao.t}</span>}
        </span>
      )}
      {/* 26/11: os avisos iam dentro da página e ficavam por baixo do Estúdio da obra («Antecipar o resto» parecia não fazer nada) */}
      {/* 29/11 (Rúben: «notificações devem aparecer no canto inferior esquerdo na obra»): no Estúdio da obra o painel da tarefa está à
          direita, por isso os avisos vão para a esquerda */}
      <NaFrente z={700}><div className={params.get("obra") ? "toasts esquerda" : "toasts"} aria-live="polite">
        {toasts.slice(-2).map((t) => (
          <div key={t.id} className={"toast " + (t.kind || "")} role="status">
            <i>{t.kind === "ok" ? "✓" : t.kind === "auto" ? "⚡" : t.kind === "bad" ? "!" : "i"}</i>
            <div>{t.msg}{t.sub ? <small>{t.sub}</small> : null}</div>
            {t.act ? <button onClick={() => { t.act!.fn(); setToasts((x) => x.filter((y) => y.id !== t.id)); }}>{t.act.label}</button> : <span />}
          </div>
        ))}
      </div></NaFrente>
    </div>
    </EnderecoAtivo.Provider>
    </PermPortalNegocios>
  );
}

/** 11/12: o último ecrã guardado (retratoEcra.ts), só para ver enquanto se lê: inerte (nem foco nem cliques), com «A atualizar…». */
function RetratoAAtualizar({ html }: { html: string }) {
  return (
    <div aria-busy="true" className="relative">
      <p role="status" className="sticky top-2 z-10 mx-auto mt-2 w-fit rounded-full bg-card/95 px-3 py-1 text-sm text-muted-foreground shadow-[var(--shadow-sm)]">A atualizar…</p>
      <div data-retrato="" aria-hidden="true" className="pointer-events-none select-none"
        ref={(el) => { el?.setAttribute("inert", ""); }} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
