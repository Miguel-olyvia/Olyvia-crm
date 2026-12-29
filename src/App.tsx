import { Suspense } from "react";
import { lazyPagina, registarPrecarga } from "@/lib/paginasLazy";
import { exigirQueSejaEu } from "@/lib/verComo";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { IndicadorGravacao } from "@/emylia/IndicadorGravacao";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation } from "react-router-dom";
import { CompanyProvider } from "@/contexts/CompanyContext";
import { PortalCompanyProvider } from "@/contexts/PortalCompanyContext";
import { PermissionsProvider } from "@/contexts/PermissionsContext";
import { SidebarExpandProvider } from "@/contexts/SidebarContext";
import { FornecedorFonteDenunciasReal } from "@/components/canal-denuncias/hooks/FonteDenunciasReal";
import ErrorBoundary from "@/components/ErrorBoundary";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { NaoAoTecnicoFora, SoTecnicoFora } from "@/components/SoTecnicoFora";
import { SoColaborador } from "@/components/bms/ponto/colaborador/SoColaborador";
import { GuardaModuloBmg } from "@/components/bmg/GuardaModuloBmg";
import { EntradaEdificios } from "@/components/bmg/tecnico/EntradaEdificios";
import { GuardaModuloBmgAlgum } from "@/components/bms/GuardaModuloBmgAlgum";
import { InicioBeta } from "@/components/bms/InicioBeta";
// O interruptor do novo Inventário (VITE_INVENTARIO_CLASSICO=1 desliga-o): ligado, as 9 rotas clássicas levam ao separador.
import { INVENTARIO_NOVO_ATIVO } from "./pages/inventario-novo/separadores";
import { RedirecionarParaSeparador } from "./pages/inventario-novo/RedirecionarParaSeparador";
import { PessoasRota } from "@/components/pessoas-lista/PessoasRota";
import { RedirectPreservandoPesquisa } from "@/components/pessoas-lista/RedirectPreservandoPesquisa";
import { ClientRouteGuard, CrmRouteGuard, SupplierRouteGuard } from "@/components/ClientRouteGuard";
import { LayoutRoute } from "@/components/Layout";
import { RotaNegocios } from "@/components/RotaNegocios";
import { RedirectRh } from "@/components/RedirectRh";
import { RedirectCatalogo } from "@/components/RedirectCatalogo";

// Critical routes loaded eagerly
// 10/12 (desempenho): a página pública «/» (Landing) já não vai no arranque de quem entra na app
const Index = lazyPagina(() => import("./pages/Index"));
// 10/12 (desempenho): o botão da voz carrega-se à parte, sem atrasar o primeiro ecrã; 11/12: se falhar, a página fica sem ele (OlyviaComandoLazy.tsx)
import { OlyviaComandoLazy } from "@/emylia/OlyviaComandoLazy";
import { ForaDasPaginasPublicas } from "@/components/bms/ForaDasPaginasPublicas";
// 15/12 (RH «wow», ponto 7): o Assistente do RH, só nas páginas de gestão do RH; decide pela rota antes de carregar (AssistenteRhMontagem.tsx)
import { AssistenteRhMontagem } from "@/components/rh-exemplo/assistente/AssistenteRhMontagem";
import Auth from "./pages/Auth";
import ChooseAccess from "./pages/ChooseAccess";
// 10/12 (desempenho): à parte (trazia os dicionários do portal, ~225 KB, para o arranque de todas as páginas)
const ResetPassword = lazyPagina(() => import("./pages/ResetPassword"));
import NotFound from "./pages/NotFound";

// All other routes lazy-loaded
const Dashboard = lazyPagina(() => import("./pages/Dashboard"));


const Proposals = lazyPagina(() => import("./pages/Proposals"));


const Settings = lazyPagina(() => import("./pages/Settings"));
const Quotes = lazyPagina(() => import("./pages/Quotes"));
const QuoteModels = lazyPagina(() => import("./pages/QuoteModels"));
const QuoteTemplates = lazyPagina(() => import("./pages/QuoteTemplates"));
const ProposalTemplates = lazyPagina(() => import("./pages/ProposalTemplates"));
const FlowBuilder = lazyPagina(() => import("./pages/FlowBuilder"));


const ApiKeys = lazyPagina(() => import("./pages/ApiKeys"));
const Campaigns = lazyPagina(() => import("./pages/Campaigns"));
const CampaignDetail = lazyPagina(() => import("./pages/CampaignDetail"));
const Channels = lazyPagina(() => import("./pages/Channels"));
const ChannelDetail = lazyPagina(() => import("./pages/ChannelDetail"));
const LeadSources = lazyPagina(() => import("./pages/LeadSources"));
const LeadContactResults = lazyPagina(() => import("./pages/LeadContactResults"));



const Stocks = lazyPagina(() => import("./pages/Stocks"));
const InventoryToday = lazyPagina(() => import("./pages/InventoryToday"));
const InventarioNovo = lazyPagina(() => import("./pages/inventario-novo/InventarioNovo"));
const StockMovements = lazyPagina(() => import("./pages/StockMovements"));
const Warehouses = lazyPagina(() => import("./pages/Warehouses"));
const Frota = lazyPagina(() => import("./pages/frota/Frota"));
const Edificios = lazyPagina(() => import("./pages/edificios/Edificios"));
const EdificiosGestao = lazyPagina(() => import("./pages/edificios/EdificiosGestao"));
const EdificiosHoje = lazyPagina(() => import("./pages/edificios/EdificiosHoje"));
// BMLar Beta (16/12): a estrutura da especificação «Grupo BMG 4 empresas» (/bmg/*), só nas empresas com os módulos bmg_* novos.
const Bms = lazyPagina(() => import("./pages/bms/Bms"));
const PropostaPublica = lazyPagina(() => import("./pages/bms/PropostaPublica"));
// 22/12: o portal de cada cliente da BMG Services, pela ligação dele
const MeuPortal = lazyPagina(() => import("./pages/bms/MeuPortal"));
// 23/12: o portal de cada fornecedor da BMG Services e a agenda dos técnicos dele, pela ligação
const PortalParceiro = lazyPagina(() => import("./pages/bms/PortalParceiro"));
const ContactoPublico = lazyPagina(() => import("./pages/bms/ContactoPublico"));
const EntrarNoPonto = lazyPagina(() => import("./pages/bms/EntrarNoPonto"));
// BMG-Services (fase 5): a área do cliente do portal de edifícios (conta sem anew_users; o /auth encaminha-a quando bmg_portal_eu().acesso).
const PortalEdificio = lazyPagina(() => import("./pages/PortalEdificio"));
const PurchaseOrders = lazyPagina(() => import("./pages/PurchaseOrders"));
const Receiving = lazyPagina(() => import("./pages/Receiving"));
const ClientOrders = lazyPagina(() => import("./pages/ClientOrders"));
const StockCounts = lazyPagina(() => import("./pages/StockCounts"));
const Suppliers = lazyPagina(() => import("./pages/Suppliers"));
const CatalogoRota = lazyPagina(() => import("./pages/CatalogoRota"));
const CatalogoGestao = lazyPagina(() => import("./pages/CatalogoGestao"));
const CatalogoFamilias = lazyPagina(() => import("./pages/CatalogoFamilias"));
const CatalogoFamiliaVer = lazyPagina(() => import("./pages/CatalogoFamiliaVer"));
const CatalogoProdutos = lazyPagina(() => import("./pages/CatalogoProdutos"));
const Ativos = lazyPagina(() => import("./pages/ativos/Ativos"));
const ControloGestao = lazyPagina(() => import("./pages/ControloGestao"));
const NegociosEmylia = lazyPagina(() => import("./pages/NegociosEmylia"));
// 26/11: os relatórios da Olyvia (negócios, obras, orçamento; PDF e Excel), a partir da base de conhecimento
const RelatoriosOlyvia = lazyPagina(() => import("./pages/RelatoriosOlyvia"));
// 27/11: o Cérebro da Olyvia (a base de conhecimento em grafo e os agentes a trabalhar)
const CerebroOlyvia = lazyPagina(() => import("./pages/CerebroOlyvia"));
const Monitorizacao = lazyPagina(() => import("./pages/Monitorizacao"));

const TeamHub = lazyPagina(() => import("./pages/TeamHub"));
const TechnicalSettings = lazyPagina(() => import("./pages/TechnicalSettings"));
const Scheduling = lazyPagina(() => import("./pages/Scheduling"));
const Atividades = lazyPagina(() => import("./pages/Atividades"));
const ContractTemplates = lazyPagina(() => import("./pages/ContractTemplates"));
const ClientContracts = lazyPagina(() => import("./pages/ClientContracts"));
const Countries = lazyPagina(() => import("./pages/Countries"));

const OrgChart = lazyPagina(() => import("./pages/OrgChart"));
const Home = lazyPagina(() => import("./pages/Home"));
const HojeInicio = lazyPagina(() => import("./pages/HojeInicio"));

const WelcomeGuide = lazyPagina(() => import("./pages/WelcomeGuide"));


const PessoasCrm = lazyPagina(() => import("./pages/PessoasCrm"));
const PessoasPipeline = lazyPagina(() => import("./pages/PessoasPipeline"));
const UtilizadoresPerfis = lazyPagina(() => import("./pages/UtilizadoresPerfis"));
const PessoaRhDetalhe = lazyPagina(() => import("./pages/rh-exemplo/PessoaRhDetalhe"));
const RhAssiduidadeEAusencias = lazyPagina(() => import("./pages/rh-exemplo/RhAssiduidadeEAusencias"));
const RhMinhasAusencias = lazyPagina(() => import("./pages/rh-exemplo/RhMinhasAusencias"));
const UmSoPonto = lazyPagina(() => import("./components/bms/ponto/UmSoPonto"));
const RhMeuPonto = lazyPagina(() => import("./pages/rh-exemplo/RhMeuPonto"));
const RhMeusDocumentos = lazyPagina(() => import("./pages/rh-exemplo/RhMeusDocumentos"));
const RhMeusEquipamentos = lazyPagina(() => import("./pages/rh-exemplo/RhMeusEquipamentos"));
const RhCentrosTrabalho = lazyPagina(() => import("./pages/rh-exemplo/RhCentrosTrabalho"));
const RhOrganizacao = lazyPagina(() => import("./pages/rh-exemplo/RhOrganizacao"));
const RhModelosDocumentos = lazyPagina(() => import("./pages/rh-exemplo/RhModelosDocumentos"));
const RhProcessamentoSalarial = lazyPagina(() => import("./pages/rh-exemplo/RhProcessamentoSalarial"));
const RhConfiguracaoAdmissao = lazyPagina(() => import("./pages/rh-exemplo/RhConfiguracaoAdmissao"));
const RhAvisos = lazyPagina(() => import("./pages/rh-exemplo/RhAvisos"));
const RhCustos = lazyPagina(() => import("./pages/rh-exemplo/RhCustos"));
const RhRegrasFimContrato = lazyPagina(() => import("./pages/rh-exemplo/RhRegrasFimContrato"));
const RhConviteAdmissao = lazyPagina(() => import("./pages/rh-exemplo/RhConviteAdmissao"));
const RhPortalColaborador = lazyPagina(() => import("./pages/rh-exemplo/RhPortalColaborador"));
const RhAdmissaoIndice = lazyPagina(() => import("./pages/rh-exemplo/RhAdmissaoIndice"));
const NovaDenuncia = lazyPagina(() => import("./pages/canal-denuncias/NovaDenuncia"));
const AcompanharDenuncia = lazyPagina(() => import("./pages/canal-denuncias/AcompanharDenuncia"));
const RhMinhasDenuncias = lazyPagina(() => import("./pages/rh-exemplo/RhMinhasDenuncias"));
const RhDenuncias = lazyPagina(() => import("./pages/rh-exemplo/RhDenuncias"));
const PendingFormSubmissions = lazyPagina(() => import("./pages/PendingFormSubmissions"));
// AnewContacts page retired: Contacto merged into Lead lifecycle (Fase 1). Route removed from routing, file kept on disk for reference.
const Gallery = lazyPagina(() => import("./pages/Gallery"));
const MarketingApi = lazyPagina(() => import("./pages/MarketingApi"));
const MarketingIntegration = lazyPagina(() => import("./pages/MarketingIntegration"));
const PostalCodesImport = lazyPagina(() => import("./pages/PostalCodesImport"));
const PublicLeadForm = lazyPagina(() => import("./pages/PublicLeadForm"));
const TestIframe = lazyPagina(() => import("./pages/TestIframe"));
const TestWidget = lazyPagina(() => import("./pages/TestWidget"));
const MarketingHelp = lazyPagina(() => import("./pages/MarketingHelp"));
const Forms = lazyPagina(() => import("./pages/Forms"));
const AILearning = lazyPagina(() => import("./pages/AILearning"));
const AIAssistantAdmin = lazyPagina(() => import("./pages/AIAssistantAdmin"));
const AIAssistantConfig = lazyPagina(() => import("./pages/AIAssistantConfig"));
const DocsArchitecture = lazyPagina(() => import("./pages/docs/DocsArchitecture"));
const DocsUserModel = lazyPagina(() => import("./pages/docs/DocsUserModel"));
const DocsApi = lazyPagina(() => import("./pages/docs/DocsApi"));
const DocsDatabase = lazyPagina(() => import("./pages/docs/DocsDatabase"));
const DocsIntegrations = lazyPagina(() => import("./pages/docs/DocsIntegrations"));
const DocsEdgeFunctions = lazyPagina(() => import("./pages/docs/DocsEdgeFunctions"));
const DocsAuthentication = lazyPagina(() => import("./pages/docs/DocsAuthentication"));
const DocsGuides = lazyPagina(() => import("./pages/docs/DocsGuides"));
const DocsPermissions = lazyPagina(() => import("./pages/docs/DocsPermissions"));
const DocsAutoScheduling = lazyPagina(() => import("./pages/docs/DocsAutoScheduling"));
const DocsTranslations = lazyPagina(() => import("./pages/docs/DocsTranslations"));
const DocsInviteLinks = lazyPagina(() => import("./pages/docs/DocsInviteLinks"));
const DocsEmbedWidget = lazyPagina(() => import("./pages/docs/DocsEmbedWidget"));
const Landing = lazyPagina(() => import("./pages/Landing"));
const Organizations = lazyPagina(() => import("./pages/Organizations"));
const OrganizationDetail = lazyPagina(() => import("./pages/OrganizationDetail"));
const OrgTemplates = lazyPagina(() => import("./pages/OrgTemplates"));
const OrgHelp = lazyPagina(() => import("./pages/OrgHelp"));
const NeedsAssessmentConfig = lazyPagina(() => import("./pages/NeedsAssessmentConfig"));
const UsersNew = lazyPagina(() => import("./pages/UsersNew"));
const SmtpManagement = lazyPagina(() => import("./pages/SmtpManagement"));
const EmailTemplates = lazyPagina(() => import("./pages/EmailTemplates"));
const Trash = lazyPagina(() => import("./pages/Trash"));
const SendFailures = lazyPagina(() => import("./pages/SendFailures"));
const NotificationsPage = lazyPagina(() => import("./pages/Notifications"));
const AlertSettings = lazyPagina(() => import("./pages/AlertSettings"));
const ExportAudit = lazyPagina(() => import("./pages/ExportAudit"));
const SupportAccess = lazyPagina(() => import("./pages/SupportAccess"));
const AuthAuditLog = lazyPagina(() => import("./pages/AuthAuditLog"));
const DataErasureRequests = lazyPagina(() => import("./pages/DataErasureRequests"));
const BookingManage = lazyPagina(() => import("./pages/BookingManage"));
const ConviteAdmissao = lazyPagina(() => import("./pages/ConviteAdmissao"));
// 4/12: o link que o gestor manda a um técnico de fora (Equipas de obra › Acessos)
const AcessoTecnico = lazyPagina(() => import("./pages/AcessoTecnico"));
const BookingConfirm = lazyPagina(() => import("./pages/BookingConfirm"));
// 5/11 (Rúben): o Estúdio do projeto (o antes, o estilo, o depois, o 3D e a proposta), com um catálogo de teste, sem conta
const EstudioProjeto = lazyPagina(() => import("./pages/prototipo-estudio/EstudioProjeto"));
const PrototipoEstudioPlano = lazyPagina(() => import("./pages/prototipo-estudio/PrototipoEstudioPlano"));
const PrototipoEstudioObra = lazyPagina(() => import("./pages/prototipo-estudio/PrototipoEstudioObra"));
const PrototipoTecnico = lazyPagina(() => import("./pages/prototipo-estudio/PrototipoTecnico"));
const PrototipoMonitorizacao = lazyPagina(() => import("./pages/prototipo-estudio/PrototipoMonitorizacao"));
const PrototipoNegocioSimples = lazyPagina(() => import("./pages/prototipo-estudio/PrototipoNegocioSimples"));
const EquipasObra = lazyPagina(() => import("./pages/EquipasObra"));
const PlaneadorCozinha = lazyPagina(() => import("./pages/prototipo-estudio/cozinha/PlaneadorCozinha"));
const ClientPortal = lazyPagina(() => import("./pages/ClientPortal"));
const ClientPortalProposalDetail = lazyPagina(() => import("./pages/ClientPortalProposalDetail"));
const ClientPortalNegocios = lazyPagina(() => import("./pages/ClientPortalNegocios"));
const ClientPortalNegocio = lazyPagina(() => import("./pages/ClientPortalNegocio"));
const ClientPortalContractDetail = lazyPagina(() => import("./pages/ClientPortalContractDetail"));
const ClientPortalDocuments = lazyPagina(() => import("./pages/ClientPortalDocuments"));
// Portal do Fornecedor (F3.1): contexto sp_whoami + layout montados uma vez.
const SupplierPortalShell = lazyPagina(() => import("./components/supplier-portal/SupplierPortalLayout"));
const SupplierPortal = lazyPagina(() => import("./pages/SupplierPortal"));
const SupplierPortalCatalog = lazyPagina(() => import("./pages/SupplierPortalCatalog"));
const SupplierPortalOrders = lazyPagina(() => import("./pages/SupplierPortalOrders"));
const SupplierPortalOrderDetail = lazyPagina(() => import("./pages/SupplierPortalOrderDetail"));
const SupplierPortalProfile = lazyPagina(() => import("./pages/SupplierPortalProfile"));
const SupplierPortalContract = lazyPagina(() => import("./pages/SupplierPortalContract"));

// 11/12 (Rúben: «o menu devia manter-se, para ter uma transição fluida»): o código destas páginas pede-se ao passar o rato ou o foco no
// menu (AppSidebar) e, depois do primeiro ecrã, as mais usadas (Layout). O endereço mais comprido ganha.
registarPrecarga({
  "/home": HojeInicio, "/negocios": NegociosEmylia, "/tecnicos": NegociosEmylia, "/cerebro": CerebroOlyvia,
  "/catalogo": CatalogoRota, "/catalogo/servicos": CatalogoRota, "/catalogo/produtos": CatalogoProdutos,
  "/pessoas": PessoasCrm, "/pipeline": PessoasPipeline, "/controlo-gestao": ControloGestao, "/dashboard": Dashboard,
  "/atividades": Atividades, "/equipas-obra": EquipasObra, "/utilizadores-perfis": UtilizadoresPerfis,
  "/ativos": Ativos, "/frota": Frota, "/inventory/novo": InventarioNovo, "/monitorizacao": Monitorizacao,
  "/edificios": Edificios,
});

const queryClient = new QueryClient({
  // «Ver como» (BMG Beta): enquanto um administrador vê como outra pessoa, nada se grava em nome dele. Fora disso não faz nada.
  mutationCache: new MutationCache({ onMutate: exigirQueSejaEu }),
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 10 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

// Empresa ativa do portal — monta uma só vez para todas as rotas do portal,
// fora do CRM: uma conta de portal não tem work-orgs e o CompanyProvider não
// lhe serve de nada (ver src/contexts/PortalCompanyContext.tsx).
const PortalCompanyRoute = () => (
  <PortalCompanyProvider>
    <Outlet />
  </PortalCompanyProvider>
);

// 20/11: o endereço da cópia antiga do protótipo. Os links que ela partilhava (?portal=<código> da proposta e do contrato,
// ?login=1 dos portais) vão para o portal do cliente; o resto vai para os Negócios.
const PrototipoAntigo = () => {
  const q = new URLSearchParams(useLocation().search);
  return <Navigate to={q.has("portal") || q.has("login") ? "/client-portal/negocios" : "/negocios"} replace />;
};

const PageLoader = () => (
  <div className="min-h-screen flex items-center justify-center bg-background">
    <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
  </div>
);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <ErrorBoundary>
        <Toaster />
        <Sonner />
        {/* 9/11: a gravação da visita continua por toda a app (o Estúdio); o indicador em baixo */}
        <IndicadorGravacao />
        {/* 11/12: a navegação é uma transição (v7_startTransition): a página anterior fica à vista até o código da nova chegar,
            em vez de o ecrã ficar em branco; a barra fina no topo do conteúdo diz que está a carregar (Layout) */}
        <BrowserRouter future={{ v7_startTransition: true }}>
          <SidebarExpandProvider>
            <CompanyProvider>
              <PermissionsProvider>
              {/* Canal de denúncias: a fonte REAL (RPCs e Edge) por baixo de tudo, menu incluído. Sem ela os ecrãs do canal
                  usariam a loja de exemplo: nunca se monta o canal real sem este fornecedor (ver FonteDenunciasReal.tsx). */}
              <FornecedorFonteDenunciasReal>
              <Suspense fallback={<PageLoader />}>
                {/* 4/12: a conta «Técnico de fora» só abre o /home (o Hoje do técnico e a agenda) */}
                <SoTecnicoFora>
                {/* 28/12: a conta de um colaborador da BMG só abre o botão do ponto */}
                <SoColaborador>
                <Routes>
                  {/* Public routes */}
                  <Route path="/" element={<Index />} />
                  <Route path="/auth" element={<Auth />} />
                  {/* os emails de acesso apontam para /login */}
                  <Route path="/login" element={<Navigate to="/auth" replace />} />
                  <Route path="/reset-password" element={<ResetPassword />} />
                  <Route path="/escolher-acesso" element={<ChooseAccess />} />
                  <Route path="/form" element={<PublicLeadForm />} />
                  <Route path="/form/:formId" element={<PublicLeadForm />} />
                  <Route path="/lead-form/:formId" element={<PublicLeadForm />} />
                  <Route path="/campaign/:campaignId" element={<PublicLeadForm />} />
                  {/* Páginas de teste do iframe e do widget (desenvolvimento): só o administrador de sistema. */}
                  <Route path="/test-iframe" element={<ProtectedRoute systemAdminOnly><TestIframe /></ProtectedRoute>} />
                  <Route path="/test-widget" element={<ProtectedRoute systemAdminOnly><TestWidget /></ProtectedRoute>} />
                  <Route path="/booking/manage" element={<BookingManage />} />
                  <Route path="/booking/cancel" element={<BookingManage />} />
                  {/* O convite de admissao abre-se SEM sessao, pelo link do e-mail:
                      fica fora do ProtectedRoute de proposito. Quem manda e a
                      validade do token, verificada na Edge Function. */}
                  <Route path="/admissao/:token" element={<ConviteAdmissao />} />
                  <Route path="/acesso-tecnico/:codigo" element={<AcessoTecnico />} />
                  {/* 22/12: a proposta da BMG Services que o cliente abre SEM sessão; o código vai depois do «#» e quem o confirma é a base. */}
                  <Route path="/bmg/proposta" element={<PropostaPublica />} />
                  <Route path="/bmg/meu" element={<MeuPortal />} />
                  <Route path="/bmg/parceiro" element={<PortalParceiro />} />
                  <Route path="/bmg/contacto" element={<ContactoPublico />} />
                  {/* 28/12: o link que se manda a um colaborador para passar a marcar o ponto (o código vai depois do «#»). */}
                  <Route path="/bmg/entrar" element={<EntrarNoPonto />} />
                  <Route path="/booking/confirm" element={<BookingConfirm />} />
                  {/* 20/11 (auditoria 19/11): a cópia antiga do protótipo de Negócios (pages/prototipo-negocios) saiu. Os endereços
                      antigos levam ao sítio certo: o portal do cliente para os links partilhados (?portal=, ?login=1), os Negócios para
                      o resto (a «Chamada em direto» é o «Tudo na chamada» de cada negócio). */}
                  <Route path="/prototipo/negocios" element={<PrototipoAntigo />} />
                  <Route path="/prototipo/chamada" element={<Navigate to="/negocios" replace />} />
                  <Route path="/prototipo/estudio" element={<EstudioProjeto />} />
                  <Route path="/prototipo/estudio-plano" element={<PrototipoEstudioPlano />} />
                  <Route path="/prototipo/estudio-obra" element={<PrototipoEstudioObra />} />
                  <Route path="/prototipo/tecnico" element={<PrototipoTecnico />} />
                  <Route path="/prototipo/monitorizacao" element={<PrototipoMonitorizacao />} />
                  <Route path="/prototipo/negocio-simples" element={<PrototipoNegocioSimples />} />
                  <Route path="/prototipo/cozinha" element={<PlaneadorCozinha />} />
                  {/* Portal do colaborador de exemplo (página pública, sem sessão: acesso temporário pelo link) */}
                  <Route path="/rh-exemplo/portal-colaborador/:token" element={<RhPortalColaborador />} />
                  {/* O endereço antigo do link de admissão redireciona para o portal */}
                  <Route path="/rh-exemplo/admissao/:token" element={<RhConviteAdmissao />} />
                  {/* Canal de denúncias de exemplo: páginas públicas (sem sessão), dados em memória */}
                  <Route path="/canal-denuncias/nova" element={<NovaDenuncia />} />
                  <Route path="/canal-denuncias/acompanhar" element={<AcompanharDenuncia />} />

                  {/* Client portal — guard + layout mount once for all portal routes */}
                  <Route element={<ClientRouteGuard />}>
                    <Route element={<PortalCompanyRoute />}>
                      <Route path="/client-portal" element={<ClientPortal />} />
                      <Route path="/client-portal/negocios" element={<ClientPortalNegocios />} />
                      <Route path="/client-portal/negocios/:id" element={<ClientPortalNegocio />} />
                      <Route path="/client-portal/proposals" element={<Navigate to="/client-portal/negocios" replace />} />
                      <Route path="/client-portal/proposals/:id" element={<ClientPortalProposalDetail />} />
                      <Route path="/client-portal/contracts" element={<Navigate to="/client-portal/negocios" replace />} />
                      <Route path="/client-portal/contracts/:id" element={<ClientPortalContractDetail />} />
                      <Route path="/client-portal/documents" element={<ClientPortalDocuments />} />
                    </Route>
                  </Route>

                  {/* Portal do cliente BMG-Services (edifícios): conta sem anew_users; a página exige sessão e bmg_portal_eu().acesso */}
                  <Route path="/portal-edificio" element={<PortalEdificio />} />

                  {/* Portal do Fornecedor — só contas supplier_only (sem anew_users); só RPCs sp_* */}
                  <Route element={<SupplierRouteGuard />}>
                    <Route element={<SupplierPortalShell />}>
                      <Route path="/supplier-portal" element={<SupplierPortal />} />
                      <Route path="/supplier-portal/catalog" element={<SupplierPortalCatalog />} />
                      <Route path="/supplier-portal/orders" element={<SupplierPortalOrders />} />
                      <Route path="/supplier-portal/orders/:id" element={<SupplierPortalOrderDetail />} />
                      <Route path="/supplier-portal/profile" element={<SupplierPortalProfile />} />
                      <Route path="/supplier-portal/contract" element={<SupplierPortalContract />} />
                    </Route>
                  </Route>

                  {/* CRM routes — guard + Layout mount once; pages render via Outlet */}
                  <Route element={<CrmRouteGuard />}>
                    <Route element={<LayoutRoute />}>
                      {/* BMLar Beta (18/12): numa empresa Beta o /home é o «Hoje» da BMG Services (mãe) ou a Agenda (subempresa); nas outras, o «Hoje» de sempre */}
                      <Route path="/home" element={<InicioBeta hoje={<Bms key="hoje" ecra="hoje" />}><HojeInicio /></InicioBeta>} />
                      <Route path="/dashboard" element={<ProtectedRoute permission="dashboard.view" allowWithoutCompany><Dashboard /></ProtectedRoute>} />
                      <Route path="/anew-clients" element={<RedirectPreservandoPesquisa />} />
                      <Route path="/company-groups" element={<Navigate to="/organizations" replace />} />
                      <Route path="/anew-contacts" element={<RedirectPreservandoPesquisa />} />
                      <Route path="/anew-leads" element={<RedirectPreservandoPesquisa />} />
                      <Route path="/calendar" element={<Navigate to="/scheduling" replace />} />
                      <Route path="/modelos-orcamento" element={<Navigate to="/quote-models" replace />} />
                      <Route path="/clients" element={<RedirectPreservandoPesquisa />} />
                      <Route path="/contacts" element={<RedirectPreservandoPesquisa />} />
                      <Route path="/atividades" element={<ProtectedRoute permission="scheduling.items.view"><Atividades /></ProtectedRoute>} />
                      <Route path="/leads" element={<RedirectPreservandoPesquisa />} />
                      <Route path="/pessoas" element={<ProtectedRoute permission="pessoas.view"><PessoasRota><PessoasCrm /></PessoasRota></ProtectedRoute>} />
                      <Route path="/pipeline" element={<ProtectedRoute permission="pessoas.view"><PessoasRota><PessoasPipeline /></PessoasRota></ProtectedRoute>} />
                      <Route path="/negocios" element={<RotaNegocios><NegociosEmylia /></RotaNegocios>} />
                      <Route path="/relatorios/olyvia" element={<RotaNegocios><RelatoriosOlyvia /></RotaNegocios>} />
                      {/* 27/11: o Cérebro (a base de conhecimento como grafo, os agentes ao vivo); no menu: «Cérebro» */}
                      <Route path="/cerebro" element={<ProtectedRoute permissions={["negocios.obra.planear", "negocios.obra.executar", "pessoas.view"]}><CerebroOlyvia /></ProtectedRoute>} />
                      <Route path="/controlo-gestao" element={<ProtectedRoute permission="controlo_gestao.view"><ControloGestao /></ProtectedRoute>} />
                      <Route path="/monitorizacao" element={<ProtectedRoute permission="monitorizacao.view"><Monitorizacao /></ProtectedRoute>} />
                      {/* 4/12: as equipas de obra e os acessos dos técnicos de fora, dentro do layout (com o menu); no menu: «Equipas de obra» */}
                      <Route path="/equipas-obra" element={<ProtectedRoute permissions={["negocios.obra.planear", "users.create"]}><EquipasObra /></ProtectedRoute>} />
                      {/* 12/11: o ecrã de cada técnico, como ele o vê, para o super admin (sem entrar na conta dele); no menu: «Técnicos» */}
                      <Route path="/tecnicos" element={<ProtectedRoute adminOnly permissions={["negocios.tecnicos.ver"]}><RotaNegocios><NegociosEmylia verTecnicos /></RotaNegocios></ProtectedRoute>} />
                      {/* Utilizadores e Roles num só ecrã: entra quem tem users.view OU roles.view; cada separador pede a sua. */}
                      <Route path="/utilizadores-perfis" element={<ProtectedRoute permissions={["users.view", "roles.view"]}><UtilizadoresPerfis /></ProtectedRoute>} />
                      {/* Uma só rota (`:id?`): abrir e fechar a ficha muda o endereço PELO ROUTER sem remontar a página. */}
                      <Route path="/rh-exemplo/pessoas/:id?" element={<ProtectedRoute permissions={["hr.pessoas.view", "hr.pessoas.view.own"]}><PessoaRhDetalhe /></ProtectedRoute>} />
                      <Route path="/rh-exemplo/assiduidade-e-ausencias" element={<ProtectedRoute permissions={["hr.ausencias.view", "hr.ausencias.aprovar.chefia", "hr.ausencias.aprovar.rh", "hr.assiduidade.view", "hr.assiduidade.equipa.view"]}><RhAssiduidadeEAusencias /></ProtectedRoute>} />
                      <Route path="/rh-exemplo/ausencias" element={<ProtectedRoute permissions={["hr.ausencias.view.own", "hr.ausencias.pedir"]}><RhMinhasAusencias /></ProtectedRoute>} />
                      <Route path="/rh-exemplo/assiduidade" element={<ProtectedRoute permissions={["hr.assiduidade.view.own", "hr.assiduidade.picar"]}><UmSoPonto><RhMeuPonto /></UmSoPonto></ProtectedRoute>} />
                      <Route path="/rh-exemplo/documentos" element={<ProtectedRoute permissions={["hr.pessoas.documentos.view.own", "hr.pessoas.documentos.view"]}><RhMeusDocumentos /></ProtectedRoute>} />
                      {/* P9: os equipamentos entregues à própria pessoa e o aviso de uma avaria (a base resolve a pessoa pela conta). */}
                      <Route path="/rh-exemplo/meus-equipamentos" element={<ProtectedRoute permissions={["hr.pessoas.view.own"]}><RhMeusEquipamentos /></ProtectedRoute>} />
                      <Route path="/rh-exemplo/centros" element={<ProtectedRoute permission="hr.locais.view"><RhCentrosTrabalho /></ProtectedRoute>} />
                      <Route path="/rh-exemplo/organizacao" element={<ProtectedRoute permission="hr.pessoas.colocacao.view"><RhOrganizacao /></ProtectedRoute>} />
                      <Route path="/rh-exemplo/documentos/modelos" element={<ProtectedRoute permission="hr.pessoas.documentos.modelos.view"><RhModelosDocumentos /></ProtectedRoute>} />
                      <Route path="/rh-exemplo/processamento-salarial" element={<ProtectedRoute permissions={["hr.processamento.periodo.view", "hr.vencimento.codigos.view", "hr.vencimento.subsidio.view"]}><RhProcessamentoSalarial /></ProtectedRoute>} />
                      {/* Link antigo: as horas extra da pessoa passaram a ser uma aba de «O meu ponto». */}
                      <Route path="/rh-exemplo/minhas-horas-extra" element={<Navigate to="/rh-exemplo/assiduidade?aba=horas-extra" replace />} />
                      <Route path="/rh-exemplo/custos" element={<ProtectedRoute permission="hr.pessoas.retribuicao.view"><RhCustos /></ProtectedRoute>} />
                      <Route path="/rh-exemplo/avisos" element={<ProtectedRoute permission="hr.pessoas.vinculos.edit"><RhAvisos /></ProtectedRoute>} />
                      <Route path="/rh-exemplo/admissao" element={<ProtectedRoute permissions={["hr.pessoas.convite.enviar", "hr.onboarding.approve"]}><RhAdmissaoIndice /></ProtectedRoute>} />
                      <Route path="/rh-exemplo/admissao/configuracao" element={<ProtectedRoute permission="hr.admissao.obrigatorios.gerir"><RhConfiguracaoAdmissao /></ProtectedRoute>} />
                      <Route path="/rh-exemplo/contratos/configuracao" element={<ProtectedRoute permission="hr.contratos.regras.gerir"><RhRegrasFimContrato /></ProtectedRoute>} />
                      {/* Canal de denúncias de exemplo, dentro da app: A minha área (Denúncias: denunciar num painel e acompanhar) e a gestão no RH */}
                      <Route path="/rh-exemplo/denunciar" element={<Navigate to="/rh-exemplo/minhas-denuncias?nova=1" replace />} />
                      {/* As denúncias da própria pessoa: só sessão (o menu também não pede permissão). */}
                      <Route path="/rh-exemplo/minhas-denuncias" element={<RhMinhasDenuncias />} />
                      <Route path="/rh-exemplo/denuncias" element={<ProtectedRoute permission="hr.denuncias.gerir"><RhDenuncias /></ProtectedRoute>} />
                      <Route path="/canal-denuncias/gestao" element={<Navigate to="/rh-exemplo/denuncias" replace />} />
                      <Route path="/leads/pending-submissions" element={<ProtectedRoute permission="platform.pending_submissions.view"><PendingFormSubmissions /></ProtectedRoute>} />
                      {/* 06/11: os Pedidos de Proposta são do CRM antigo; /deals e /negocio-metas levam para /negocios (as páginas ficam em disco). */}
                      <Route path="/deals" element={<Navigate to="/negocios" replace />} />
                      <Route path="/negocio-metas" element={<Navigate to="/negocios" replace />} />
                      <Route path="/proposals" element={<ProtectedRoute permission="proposals.view"><Proposals /></ProtectedRoute>} />
                      {/* 03/11: a Aquisição saiu do menu (o Negócios substitui-a). A ajuda e a Venda Direta antiga levam para /negocios; /quotes, /proposals e /client-contracts ficam vivas (a ficha do /pessoas ainda as usa). */}
                      <Route path="/acquisition-help" element={<Navigate to="/negocios" replace />} />
                      <Route path="/quotes" element={<ProtectedRoute permission="quotes.view"><Quotes /></ProtectedRoute>} />
                      <Route path="/quote-models" element={<ProtectedRoute permission="quote_templates.view"><QuoteModels /></ProtectedRoute>} />
                      <Route path="/proposal-templates" element={<ProtectedRoute permission="proposals.manage"><ProposalTemplates /></ProtectedRoute>} />
                      <Route path="/quote-templates" element={<ProtectedRoute permission="quotes.manage"><QuoteTemplates /></ProtectedRoute>} />
                      <Route path="/direct-sales" element={<Navigate to="/negocios" replace />} />
                      {/* 03/11/2026: as páginas antigas do catálogo (produtos, serviços, marcas, pacotes, categorias, atributos, unidades, taxas, itens de catálogo) deram lugar ao Catálogo e custos. */}
                      <Route path="/catalog-items" element={<Navigate to="/catalogo-custos" replace />} />
                      <Route path="/users" element={<ProtectedRoute permission="users.view"><UsersNew /></ProtectedRoute>} />
                      {/* O editor antigo de roles deu lugar ao separador Roles de /utilizadores-perfis (que já pede roles.view). */}
                      <Route path="/roles" element={<Navigate to="/utilizadores-perfis?aba=roles" replace />} />
                      {/* 4/12: a área dos acessos (super admin) é o separador Acessos de /utilizadores-perfis (que pede users.create). */}
                      <Route path="/acessos" element={<Navigate to="/utilizadores-perfis?aba=acessos" replace />} />
                      <Route path="/api-keys" element={<ProtectedRoute permissions={["settings.update", "api_keys.view"]}><ApiKeys /></ProtectedRoute>} />
                      <Route path="/forms" element={<ProtectedRoute permission="forms.view"><Forms /></ProtectedRoute>} />
                      <Route path="/campaigns" element={<ProtectedRoute permission="campaigns.view"><Campaigns /></ProtectedRoute>} />
                      <Route path="/campaigns/:id" element={<ProtectedRoute permission="campaigns.view"><CampaignDetail /></ProtectedRoute>} />
                      <Route path="/channels" element={<ProtectedRoute permission="campaigns.view"><Channels /></ProtectedRoute>} />
                      <Route path="/channels/:id" element={<ProtectedRoute permission="campaigns.view"><ChannelDetail /></ProtectedRoute>} />
                      <Route path="/lead-sources" element={<ProtectedRoute permission="lead_sources.view"><LeadSources /></ProtectedRoute>} />
                      <Route path="/lead-contact-results" element={<ProtectedRoute permission="leads.config"><LeadContactResults /></ProtectedRoute>} />
                      <Route path="/gallery" element={<ProtectedRoute systemAdminOnly><Gallery /></ProtectedRoute>} />
                      <Route path="/products" element={<Navigate to="/catalogo-custos" replace />} />
                      <Route path="/product-configurator-lab" element={<Navigate to="/catalogo-custos" replace />} />
                      <Route path="/product-categories" element={<Navigate to="/catalogo-custos" replace />} />
                      <Route path="/product-subcategories" element={<Navigate to="/catalogo-custos" replace />} />
                      <Route path="/product-attributes" element={<Navigate to="/catalogo-custos" replace />} />
                      <Route path="/brands" element={<Navigate to="/catalogo-custos" replace />} />
                      <Route path="/units-of-measure" element={<Navigate to="/catalogo-custos" replace />} />
                      <Route path="/bundles" element={<Navigate to="/catalogo-custos" replace />} />
                      {/* Inventário › Hoje e Movimentos (livro stock_movements): mesma permissão de leitura que a RLS exige (inventory.view). */}
                      <Route path="/inventory" element={INVENTARIO_NOVO_ATIVO ? <RedirecionarParaSeparador /> : <ProtectedRoute permission="inventory.view"><InventoryToday /></ProtectedRoute>} />
                      {/* O novo Inventário (moldura do Estúdio com os 9 ecrãs clássicos embebidos): a permissão OR do item Inventário no menu (menuConfig.ts). */}
                      <Route path="/inventory/novo/:aba?" element={<ProtectedRoute permissions={["inventory.view", "purchase_orders.view", "suppliers.view", "client_orders.view", "receiving.view", "warehouses.view"]}><InventarioNovo /></ProtectedRoute>} />
                      <Route path="/stock-movements" element={INVENTARIO_NOVO_ATIVO ? <RedirecionarParaSeparador /> : <ProtectedRoute permission="inventory.view"><StockMovements /></ProtectedRoute>} />
                      <Route path="/stocks" element={INVENTARIO_NOVO_ATIVO ? <RedirecionarParaSeparador /> : <ProtectedRoute permission="inventory.view"><Stocks /></ProtectedRoute>} />
                      <Route path="/warehouses" element={INVENTARIO_NOVO_ATIVO ? <RedirecionarParaSeparador /> : <ProtectedRoute permission="warehouses.view"><Warehouses /></ProtectedRoute>} />
                      {/* Frota de exemplo (dados em memória/localStorage, sem tabelas): ainda não há permissões fleet.*, por isso usa as do
                          Inventário — inventory.view para ver (as carrinhas são armazéns móveis) e inventory.edit, dentro do ecrã, para registar. */}
                      <Route path="/frota" element={<Navigate to="/frota/hoje" replace />} />
                      <Route path="/frota/hoje" element={<ProtectedRoute permissions={["fleet.view", "fleet.self"]}><Frota key="hoje" ecra="hoje" /></ProtectedRoute>} />
                      <Route path="/frota/viaturas" element={<ProtectedRoute permissions={["fleet.view", "fleet.self"]}><Frota key="viaturas" ecra="viaturas" /></ProtectedRoute>} />
                      <Route path="/frota/atribuicoes" element={<ProtectedRoute permissions={["fleet.view", "fleet.self"]}><Frota key="atribuicoes" ecra="atribuicoes" /></ProtectedRoute>} />
                      <Route path="/frota/condutores" element={<ProtectedRoute permissions={["fleet.view", "fleet.self"]}><Frota key="condutores" ecra="condutores" /></ProtectedRoute>} />
                      <Route path="/frota/manutencao" element={<ProtectedRoute permissions={["fleet.view", "fleet.self"]}><Frota key="manutencao" ecra="manutencao" /></ProtectedRoute>} />
                      <Route path="/frota/custos" element={<ProtectedRoute permissions={["fleet.view", "fleet.self"]}><Frota key="custos" ecra="custos" /></ProtectedRoute>} />
                      <Route path="/frota/ocorrencias" element={<ProtectedRoute permissions={["fleet.view", "fleet.self"]}><Frota key="ocorrencias" ecra="ocorrencias" /></ProtectedRoute>} />
                      <Route path="/frota/documentos" element={<ProtectedRoute permissions={["fleet.view", "fleet.self"]}><Frota key="documentos" ecra="documentos" /></ProtectedRoute>} />
                      <Route path="/frota/relatorios" element={<ProtectedRoute permissions={["fleet.view", "fleet.self"]}><Frota key="relatorios" ecra="relatorios" /></ProtectedRoute>} />
                      <Route path="/frota/atividade" element={<ProtectedRoute permissions={["fleet.view", "fleet.self"]}><Frota key="atividade" ecra="atividade" /></ProtectedRoute>} />
                      <Route path="/frota/ligacoes" element={<ProtectedRoute permissions={["fleet.view", "fleet.self"]}><Frota key="ligacoes" ecra="ligacoes" /></ProtectedRoute>} />
                      {/* BMG-Services (fase 1): Edifícios. Só abre com o módulo bmg_edificios ligado na empresa (GuardaModuloBmg: na Mudelar volta a /home). */}
                      <Route element={<GuardaModuloBmg modulo="bmg_edificios"><Outlet /></GuardaModuloBmg>}>
                        {/* 18/12: os técnicos (área do técnico sem a carteira) entram no seu dia; os outros na carteira (EntradaEdificios). */}
                        <Route path="/edificios" element={<ProtectedRoute permissions={["bmg.edificios.ver", "bmg.tecnico.area"]}><EntradaEdificios /></ProtectedRoute>} />
                        <Route path="/edificios/hoje" element={<ProtectedRoute permission="bmg.tecnico.area"><EdificiosHoje /></ProtectedRoute>} />
                        {/* 23/12: o Comando (as decisões de quem distribui o trabalho pelas equipas). */}
                        <Route path="/edificios/comando" element={<ProtectedRoute permission="bmg.equipas.editar"><EdificiosGestao key="comando" ecra="comando" /></ProtectedRoute>} />
                        {/* 18/12: a validação das tarefas dos técnicos (antes de /edificios/:id). */}
                        <Route path="/edificios/por-validar" element={<ProtectedRoute permission="bmg.tarefas.validar"><EdificiosGestao key="por-validar" ecra="por-validar" /></ProtectedRoute>} />
                        <Route path="/edificios/carteira" element={<ProtectedRoute permission="bmg.edificios.ver"><Edificios key="carteira" ecra="carteira" /></ProtectedRoute>} />
                        <Route path="/edificios/ocorrencias" element={<ProtectedRoute permission="bmg.ocorrencias.ver"><Edificios key="ocorrencias" ecra="ocorrencias" /></ProtectedRoute>} />
                        {/* 16/12: ecrãs das fases 3–5 sem base de dados ainda (estado vazio honesto, ações desativadas «Disponível na fase N»). */}
                        <Route path="/edificios/agenda" element={<ProtectedRoute permission="bmg.ocorrencias.ver"><EdificiosGestao key="agenda" ecra="agenda" /></ProtectedRoute>} />
                        <Route path="/edificios/equipas" element={<ProtectedRoute permission="bmg.edificios.ver"><EdificiosGestao key="equipas" ecra="equipas" /></ProtectedRoute>} />
                        <Route path="/edificios/portal" element={<ProtectedRoute permission="bmg.portal.gerir"><EdificiosGestao key="portal" ecra="portal" /></ProtectedRoute>} />
                        <Route path="/edificios/contratos" element={<ProtectedRoute permission="bmg.contratos.ver"><EdificiosGestao key="contratos" ecra="contratos" /></ProtectedRoute>} />
                        <Route path="/edificios/faturacao" element={<ProtectedRoute permission="bmg.faturacao.ver"><EdificiosGestao key="faturacao" ecra="faturacao" /></ProtectedRoute>} />
                        {/* 16/12: Leads de edifícios (entrada no menu CRM), sem base de dados ainda (fase 2). */}
                        <Route path="/edificios/leads" element={<ProtectedRoute permission="bmg.comercial.ver"><EdificiosGestao key="leads" ecra="leads" /></ProtectedRoute>} />
                        {/* 16/12: a proposta gerada da lead (13 diapositivos, edição, apresentação R2, PDF), antes da ficha da lead e de /edificios/:id. */}
                        <Route path="/edificios/leads/:id/proposta" element={<ProtectedRoute permission="bmg.comercial.ver"><EdificiosGestao key="proposta" ecra="proposta" /></ProtectedRoute>} />
                        {/* 16/12 (fase 2): a ficha de cada lead de edifício, antes de /edificios/:id. */}
                        <Route path="/edificios/leads/:id" element={<ProtectedRoute permission="bmg.comercial.ver"><EdificiosGestao key="lead" ecra="lead" /></ProtectedRoute>} />
                        {/* 16/12: Parâmetros do Método BMG, no menu Catálogo e custos (sem base de dados ainda, fase 2). */}
                        <Route path="/edificios/parametros" element={<ProtectedRoute permission="bmg.metodo.ver"><EdificiosGestao key="parametros" ecra="parametros" /></ProtectedRoute>} />
                        <Route path="/edificios/:id" element={<ProtectedRoute permission="bmg.edificios.ver"><Edificios key="ficha" ecra="ficha" /></ProtectedRoute>} />
                      </Route>
                      {/* BMLar Beta (16/12): CRM (Pipeline, Clientes › Edifícios › Ativos), Técnicos e Edifícios onde trabalham. Cada grupo só abre com o seu módulo
                          bmg_* ligado (GuardaModuloBmg: na Mudelar e no Grupo BMLar volta a /home). Quem lê e quem escreve decide-o a RLS das tabelas bmg_beta_*. */}
                      <Route element={<GuardaModuloBmg modulo="bmg_crm"><Outlet /></GuardaModuloBmg>}>
                        <Route path="/bmg/pipeline" element={<ProtectedRoute permissions={["bmg.comercial.ver", "bmg.edificios.ver", "pessoas.view"]}><Bms key="pipeline" ecra="pipeline" /></ProtectedRoute>} />
                        <Route path="/bmg/cobrancas" element={<ProtectedRoute permissions={["bmg.comercial.ver", "bmg.edificios.ver", "pessoas.view"]}><Bms key="cobrancas" ecra="cobrancas" /></ProtectedRoute>} />
                        {/* 29/12: Cold calls com os contactos do Apollo. A chave fica no servidor (função bmg-apollo). */}
                        <Route path="/bmg/cold-calls" element={<ProtectedRoute permission="bmg.comercial.ver"><Bms key="coldcalls" ecra="coldcalls" /></ProtectedRoute>} />
                        <Route path="/bmg/clientes" element={<ProtectedRoute permissions={["bmg.comercial.ver", "bmg.edificios.ver", "pessoas.view"]}><Bms key="clientes" ecra="clientes" /></ProtectedRoute>} />
                        <Route path="/bmg/clientes/:id" element={<ProtectedRoute permissions={["bmg.comercial.ver", "bmg.edificios.ver", "pessoas.view"]}><Bms key="cliente" ecra="cliente" /></ProtectedRoute>} />
                        {/* 18/12: o portal do cliente em pré-visualização (secção 13), aberto pela equipa a partir da ficha do cliente. */}
                        <Route path="/bmg/portal/:clienteId" element={<ProtectedRoute permissions={["bmg.comercial.ver", "bmg.edificios.ver", "pessoas.view"]}><Bms key="portal" ecra="portal" /></ProtectedRoute>} />
                        {/* 18/12: Pedidos (secção 9) e Tarefas com «Atribuir técnico» (secção 10): só a BMG Services. */}
                        <Route path="/bmg/ver-como" element={<Navigate to="/bmg/overview" replace />} />
                        {/* 24/12: Controlo de Gestão das quatro empresas: receita, custo do trabalho e margem. A mesma permissão do da Mudelar. */}
                        <Route path="/bmg/gestao" element={<ProtectedRoute permission="controlo_gestao.view"><Bms key="gestao" ecra="gestao" /></ProtectedRoute>} />
                        <Route path="/bmg/fornecedores" element={<ProtectedRoute permissions={["bmg.comercial.ver", "bmg.edificios.ver", "pessoas.view"]}><Bms key="fornecedores" ecra="fornecedores" /></ProtectedRoute>} />
                        <Route path="/bmg/pedidos" element={<ProtectedRoute permissions={["bmg.comercial.ver", "bmg.edificios.ver", "pessoas.view"]}><Bms key="pedidos" ecra="pedidos" /></ProtectedRoute>} />
                        <Route path="/bmg/tarefas" element={<ProtectedRoute permissions={["bmg.comercial.ver", "bmg.edificios.ver", "pessoas.view"]}><Bms key="tarefas" ecra="tarefas" /></ProtectedRoute>} />
                      </Route>
                      <Route element={<GuardaModuloBmg modulo="bmg_catalogo"><Outlet /></GuardaModuloBmg>}>
                        {/* 28/12: o nosso inventário de produtos, no menu Catálogo e custos. Só a BMG Services o lê (RLS). */}
                        <Route path="/bmg/produtos" element={<ProtectedRoute permission="services.view"><Bms key="produtos" ecra="produtos" /></ProtectedRoute>} />
                        {/* 29/12: os serviços da ficha da lead, com preços, equipamentos, consumíveis, técnicos e ligações. */}
                        <Route path="/bmg/servicos" element={<ProtectedRoute permission="services.view"><Bms key="catalogo" ecra="catalogo" /></ProtectedRoute>} />
                      </Route>
                      <Route path="/bmg/edificios/:id" element={<GuardaModuloBmgAlgum modulos={["bmg_crm", "bmg_edificios_trabalho"]}><ProtectedRoute permissions={["bmg.edificios.ver", "hr.pessoas.view", "pessoas.view"]}><Bms key="edificio" ecra="edificio" /></ProtectedRoute></GuardaModuloBmgAlgum>} />
                      <Route element={<GuardaModuloBmg modulo="bmg_edificios_trabalho"><Outlet /></GuardaModuloBmg>}>
                        <Route path="/bmg/edificios" element={<ProtectedRoute permissions={["bmg.edificios.ver", "hr.pessoas.view", "pessoas.view"]}><Bms key="edificios" ecra="edificios" /></ProtectedRoute>} />
                        {/* 18/12: Pulse (secção 11.2), o ecrã do técnico com check-in pela localização. Os técnicos são das subempresas. */}
                        <Route path="/bmg/pulse" element={<ProtectedRoute permissions={["bmg.edificios.ver", "hr.pessoas.view", "pessoas.view", "hr.assiduidade.picar"]}><Bms key="pulse" ecra="pulse" /></ProtectedRoute>} />
                      </Route>
                      <Route element={<GuardaModuloBmg modulo="bmg_tecnicos"><Outlet /></GuardaModuloBmg>}>
                        <Route path="/bmg/tecnicos" element={<ProtectedRoute permissions={["bmg.edificios.ver", "hr.pessoas.view", "pessoas.view"]}><Bms key="tecnicos" ecra="tecnicos" /></ProtectedRoute>} />
                        {/* 18/12: Agenda por técnico e por dia (secções 4.3 e 11.1); as subempresas só veem. */}
                        <Route path="/bmg/agenda" element={<ProtectedRoute permissions={["bmg.edificios.ver", "hr.pessoas.view", "pessoas.view"]}><Bms key="agenda" ecra="agenda" /></ProtectedRoute>} />
                      </Route>
                      <Route element={<GuardaModuloBmg modulo="bmg_rh"><Outlet /></GuardaModuloBmg>}>
                        {/* 23/12: Ponto. Cada colaborador marca o seu; quem vê a equipa decide-se na base (hr.assiduidade.view). */}
                        <Route path="/bmg/ponto" element={<ProtectedRoute permissions={["bmg.edificios.ver", "hr.pessoas.view", "pessoas.view", "hr.assiduidade.picar", "hr.assiduidade.view.own"]}><Bms key="ponto" ecra="ponto" /></ProtectedRoute>} />
                        {/* 29/12: Prémios por trazer pessoas e clientes. Cada um vê a sua carteira; o painel de todos decide-se na base. */}
                        <Route path="/bmg/premios" element={<ProtectedRoute permissions={["bmg.edificios.ver", "hr.pessoas.view", "pessoas.view", "hr.assiduidade.picar", "hr.assiduidade.view.own"]}><Bms key="premios" ecra="premios" /></ProtectedRoute>} />
                      </Route>
                      <Route element={<GuardaModuloBmg modulo="bmg_overview"><Outlet /></GuardaModuloBmg>}>
                        {/* 18/12: Overview (secção 11.4): o ecrã de cada técnico, o que faz agora e onde fez check-in. */}
                        <Route path="/bmg/overview" element={<ProtectedRoute permissions={["bmg.edificios.ver", "hr.pessoas.view", "pessoas.view"]}><Bms key="overview" ecra="overview" /></ProtectedRoute>} />
                      </Route>
                      <Route path="/purchase-orders" element={INVENTARIO_NOVO_ATIVO ? <RedirecionarParaSeparador /> : <ProtectedRoute permission="purchase_orders.view"><PurchaseOrders /></ProtectedRoute>} />
                      {/* Receção por código (Fase 2): permissão própria receiving.view (categoria 'receiving'). O servidor exige ainda purchase_orders.view OU .receive para consultar (rpc_receiving_lookup) e receiving.receive + purchase_orders.receive + inventory.edit para receber (can_receive / rpc_receive_by_code); sem isso o ecrã fica em modo consulta. */}
                      <Route path="/receiving" element={INVENTARIO_NOVO_ATIVO ? <RedirecionarParaSeparador /> : <ProtectedRoute permission="receiving.view"><Receiving /></ProtectedRoute>} />
                      {/* Permissão própria client_orders.view — o armazém vê as encomendas sem precisar de ver contratos. Mesma verificação dos RPCs (rpc_list_client_order_documents/rpc_get_client_order_document). */}
                      <Route path="/client-orders" element={INVENTARIO_NOVO_ATIVO ? <RedirecionarParaSeparador /> : <ProtectedRoute permission="client_orders.view"><ClientOrders /></ProtectedRoute>} />
                      {/* Fase 5.4: acesso ao ecrã só exige inventory.view — inventory.count/inventory.edit controlam ações DENTRO da página (contar/resolver/finalizar), não o acesso à rota. */}
                      <Route path="/stock-counts" element={INVENTARIO_NOVO_ATIVO ? <RedirecionarParaSeparador /> : <ProtectedRoute permission="inventory.view"><StockCounts /></ProtectedRoute>} />
                      <Route path="/suppliers" element={INVENTARIO_NOVO_ATIVO ? <RedirecionarParaSeparador /> : <ProtectedRoute permission="suppliers.view"><Suppliers /></ProtectedRoute>} />
                      <Route path="/services" element={<Navigate to="/catalogo-custos" replace />} />
                      {/* 17/11: o Catálogo tem páginas (menu lateral). /catalogo-custos só encaminha (?sec=, ?servico=, ?produto=, ?consumivel=, ?criar=, ?atributos=). */}
                      <Route path="/catalogo-custos" element={<RedirectCatalogo />} />
                      <Route path="/catalogo" element={<Navigate to="/catalogo/servicos" replace />} />
                      <Route path="/catalogo/produtos" element={<ProtectedRoute permission="services.view"><CatalogoProdutos /></ProtectedRoute>} />
                      <Route path="/catalogo/produtos/categorias" element={<ProtectedRoute permission="services.view"><CatalogoGestao separador="categorias" /></ProtectedRoute>} />
                      <Route path="/catalogo/produtos/subcategorias" element={<ProtectedRoute permission="services.view"><CatalogoGestao separador="subcategorias" /></ProtectedRoute>} />
                      <Route path="/catalogo/produtos/modelos" element={<ProtectedRoute permission="services.view"><CatalogoGestao separador="modelos" /></ProtectedRoute>} />
                      <Route path="/catalogo/produtos/marcas" element={<ProtectedRoute permission="services.view"><CatalogoGestao separador="marcas" /></ProtectedRoute>} />
                      <Route path="/catalogo/produtos/atributos" element={<ProtectedRoute permission="services.view"><CatalogoGestao separador="atributos" /></ProtectedRoute>} />
                      <Route path="/catalogo/produtos/referencia" element={<ProtectedRoute permission="services.view"><CatalogoGestao separador="sku" /></ProtectedRoute>} />
                      <Route path="/catalogo/produtos/familias" element={<ProtectedRoute permission="services.view"><CatalogoFamilias /></ProtectedRoute>} />
                      <Route path="/catalogo/produtos/familias/:id" element={<ProtectedRoute permission="services.view"><CatalogoFamiliaVer /></ProtectedRoute>} />
                      <Route path="/catalogo/produtos/:id" element={<ProtectedRoute permission="services.view"><CatalogoProdutos /></ProtectedRoute>} />
                      <Route path="/catalogo/servicos" element={<ProtectedRoute permission="services.view"><CatalogoRota seccao="servicos" /></ProtectedRoute>} />
                      <Route path="/catalogo/servicos/equipamentos" element={<ProtectedRoute permission="services.view"><CatalogoRota seccao="equipamentos" /></ProtectedRoute>} />
                      <Route path="/catalogo/servicos/consumiveis" element={<ProtectedRoute permission="services.view"><CatalogoRota seccao="consumiveis" /></ProtectedRoute>} />
                      <Route path="/catalogo/servicos/tecnicos" element={<ProtectedRoute permission="services.view"><CatalogoRota seccao="tecnicos" /></ProtectedRoute>} />
                      <Route path="/catalogo/servicos/:sid" element={<ProtectedRoute permission="services.view"><CatalogoRota seccao="servicos" /></ProtectedRoute>} />
                      <Route path="/catalogo/servicos/ligacoes" element={<ProtectedRoute permission="services.view"><CatalogoRota seccao="ligacoes" /></ProtectedRoute>} />
                      {/* Ativos (fase 1: o registo): ativos.view, permissão própria dos super admins (a família antiga assets.* fica escondida). */}
                      <Route path="/ativos" element={<ProtectedRoute permissions={["ativos.view", "ativos.licencas.view", "ativos.linhas.view"]}><Ativos /></ProtectedRoute>} />
                      {/* o endereço da primeira versão (as Ligações eram uma página própria) */}
                      <Route path="/catalogo/ligacoes" element={<Navigate to="/catalogo/servicos/ligacoes" replace />} />
                      <Route path="/service-categories" element={<Navigate to="/catalogo-custos" replace />} />
                      <Route path="/service-subcategories" element={<Navigate to="/catalogo-custos" replace />} />
                      <Route path="/service-catalog-items" element={<Navigate to="/catalogo-custos" replace />} />
                      <Route path="/service-fees" element={<Navigate to="/catalogo-custos" replace />} />
                      <Route path="/settings" element={<ProtectedRoute permission="settings.update"><Settings /></ProtectedRoute>} />
                      <Route path="/alert-settings" element={<ProtectedRoute permission="settings.update"><AlertSettings /></ProtectedRoute>} />
                      <Route path="/docs/architecture" element={<ProtectedRoute systemAdminOnly><DocsArchitecture /></ProtectedRoute>} />
                      <Route path="/docs/user-model" element={<ProtectedRoute systemAdminOnly><DocsUserModel /></ProtectedRoute>} />
                      <Route path="/docs/api" element={<ProtectedRoute systemAdminOnly><DocsApi /></ProtectedRoute>} />
                      <Route path="/docs/database" element={<ProtectedRoute systemAdminOnly><DocsDatabase /></ProtectedRoute>} />
                      <Route path="/docs/integrations" element={<ProtectedRoute systemAdminOnly><DocsIntegrations /></ProtectedRoute>} />
                      <Route path="/docs/edge-functions" element={<ProtectedRoute systemAdminOnly><DocsEdgeFunctions /></ProtectedRoute>} />
                      <Route path="/docs/authentication" element={<ProtectedRoute systemAdminOnly><DocsAuthentication /></ProtectedRoute>} />
                      <Route path="/docs/guides" element={<ProtectedRoute systemAdminOnly><DocsGuides /></ProtectedRoute>} />
                      <Route path="/docs/permissions" element={<ProtectedRoute systemAdminOnly><DocsPermissions /></ProtectedRoute>} />
                      <Route path="/docs/auto-scheduling" element={<ProtectedRoute permissions={["scheduling.items.view", "scheduling.boards.view", "scheduling.resources.view"]}><DocsAutoScheduling /></ProtectedRoute>} />
                      <Route path="/docs/translations" element={<ProtectedRoute systemAdminOnly><DocsTranslations /></ProtectedRoute>} />
                      <Route path="/docs/invite-links" element={<ProtectedRoute permission="users.view"><DocsInviteLinks /></ProtectedRoute>} />
                      <Route path="/docs/embed-widget" element={<ProtectedRoute systemAdminOnly><DocsEmbedWidget /></ProtectedRoute>} />
                      {/* Team Hub (Beta, no cabeçalho de todos): só sessão — o servidor deixa qualquer autenticado ler e cada um escrever as suas entradas. */}
                      <Route path="/team-hub" element={<TeamHub />} />
                      <Route path="/technical-settings" element={<ProtectedRoute permission="settings.update"><TechnicalSettings /></ProtectedRoute>} />
                      <Route path="/scheduling" element={<ProtectedRoute permissions={["scheduling.items.view", "scheduling.boards.view", "scheduling.resources.view"]}><Scheduling /></ProtectedRoute>} />
                      <Route path="/contract-templates" element={<ProtectedRoute permissions={["client_contracts.view", "client_contracts.manage_templates"]}><ContractTemplates /></ProtectedRoute>} />
                      <Route path="/client-contracts" element={<ProtectedRoute permission="client_contracts.view"><ClientContracts /></ProtectedRoute>} />
                      <Route path="/countries" element={<ProtectedRoute permission="settings.update"><Countries /></ProtectedRoute>} />
                      <Route path="/org-chart" element={<ProtectedRoute permission="organizations.view"><OrgChart /></ProtectedRoute>} />
                      <Route path="/ai-learning" element={<ProtectedRoute permission="settings.update"><AILearning /></ProtectedRoute>} />
                      <Route path="/ai-assistant-admin" element={<ProtectedRoute permission="settings.update"><AIAssistantAdmin /></ProtectedRoute>} />
                      <Route path="/ai-assistant-config" element={<ProtectedRoute permission="settings.update"><AIAssistantConfig /></ProtectedRoute>} />
                      {/* Guia de boas-vindas, ajuda do marketing e documentação da API do marketing: páginas estáticas (só lêem o nome da própria pessoa) — só sessão. */}
                      <Route path="/welcome" element={<WelcomeGuide />} />
                      <Route path="/postal-codes-import" element={<ProtectedRoute systemAdminOnly><PostalCodesImport /></ProtectedRoute>} />
                      <Route path="/marketing-api" element={<MarketingApi />} />
                      <Route path="/marketing-integration" element={<ProtectedRoute permission="settings.update"><MarketingIntegration /></ProtectedRoute>} />
                      <Route path="/marketing-help" element={<MarketingHelp />} />
                      {/* 03/11/2026: o RH antigo (/rh/*) deixou de montar as páginas antigas; cada rota leva ao equivalente em /rh-exemplo/*
                          (RedirectRh mantém o :id, a query e o hash). Quem decide o acesso é a rota de destino. */}
                      <Route path="/rh/pessoas/:id?" element={<RedirectRh para="/rh-exemplo/pessoas/:id?" />} />
                      <Route path="/rh/documentos" element={<RedirectRh para="/rh-exemplo/documentos" />} />
                      <Route path="/rh/ausencias" element={<RedirectRh para="/rh-exemplo/ausencias" />} />
                      <Route path="/rh/ausencias/aprovacoes" element={<RedirectRh para="/rh-exemplo/assiduidade-e-ausencias?dominio=ausencias&tab=aprovacoes" />} />
                      <Route path="/rh/ausencias/organizacao" element={<RedirectRh para="/rh-exemplo/assiduidade-e-ausencias?dominio=ausencias" />} />
                      <Route path="/rh/assiduidade" element={<RedirectRh para="/rh-exemplo/assiduidade" />} />
                      <Route path="/rh/assiduidade/organizacao" element={<RedirectRh para="/rh-exemplo/assiduidade-e-ausencias?dominio=assiduidade" />} />
                      <Route path="/rh/assiduidade-e-ausencias" element={<RedirectRh para="/rh-exemplo/assiduidade-e-ausencias" />} />
                      <Route path="/rh/centros" element={<RedirectRh para="/rh-exemplo/centros" />} />
                      <Route path="/rh/admissao/configuracao" element={<RedirectRh para="/rh-exemplo/admissao/configuracao" />} />
                      <Route path="/rh/contratos/configuracao" element={<RedirectRh para="/rh-exemplo/contratos/configuracao" />} />
                      <Route path="/rh/cargos" element={<RedirectRh para="/rh-exemplo/pessoas?tab=cargos" />} />
                      <Route path="/rh/documentos/modelos" element={<RedirectRh para="/rh-exemplo/documentos/modelos" />} />
                      <Route path="/rh/documentos/clausulas" element={<RedirectRh para="/rh-exemplo/documentos/modelos" />} />
                      <Route path="/rh/processamento-salarial" element={<RedirectRh para="/rh-exemplo/processamento-salarial" />} />
                      <Route path="/organizations" element={<ProtectedRoute permission="organizations.view" allowWithoutCompany><Organizations /></ProtectedRoute>} />
                      <Route path="/organizations/:id" element={<ProtectedRoute permission="organizations.view"><OrganizationDetail /></ProtectedRoute>} />
                      <Route path="/org-templates" element={<ProtectedRoute permission="organizations.view"><OrgTemplates /></ProtectedRoute>} />
                      <Route path="/org-help" element={<ProtectedRoute permission="organizations.view"><OrgHelp /></ProtectedRoute>} />
                      <Route path="/flow-builder" element={<ProtectedRoute permission="flow_builder.view"><FlowBuilder /></ProtectedRoute>} />
                      <Route path="/needs-assessment-config" element={<ProtectedRoute permission="settings.update"><NeedsAssessmentConfig /></ProtectedRoute>} />
                      <Route path="/smtp-management" element={<ProtectedRoute permission="smtp.view"><SmtpManagement /></ProtectedRoute>} />
                      {/* Notificações: só as da própria pessoa (RLS user_id = auth.uid()) — só sessão, sem código de permissão. */}
                      <Route path="/notifications" element={<NotificationsPage />} />
                      <Route path="/email-templates" element={<ProtectedRoute permission="email_templates.view"><EmailTemplates /></ProtectedRoute>} />
                      <Route path="/trash" element={<ProtectedRoute permission="trash.view"><Trash /></ProtectedRoute>} />
                      <Route path="/send-failures" element={<ProtectedRoute permission="smtp.view"><SendFailures /></ProtectedRoute>} />
                      <Route path="/export-audit" element={<ProtectedRoute permission="exports.audit.view"><ExportAudit /></ProtectedRoute>} />
                      <Route path="/platform/support-access" element={<ProtectedRoute permission="platform.support_access.view"><SupportAccess /></ProtectedRoute>} />
                      <Route path="/platform/auth-audit-log" element={<ProtectedRoute permission="platform.auth_audit_log.view"><AuthAuditLog /></ProtectedRoute>} />
                      <Route path="/platform/data-erasure-requests" element={<ProtectedRoute permission="rgpd.erasure.manage"><DataErasureRequests /></ProtectedRoute>} />
                    </Route>
                  </Route>

                  {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
                  <Route path="*" element={<NotFound />} />
                </Routes>
                </SoColaborador>
                </SoTecnicoFora>
              </Suspense>
              {/* 17/11 (protótipo): a Olyvia por comando de voz — botão flutuante que navega pela app (OlyviaComando.tsx); 4/12: não ao técnico de fora */}
              <ForaDasPaginasPublicas>
                <NaoAoTecnicoFora><OlyviaComandoLazy /></NaoAoTecnicoFora>
                <NaoAoTecnicoFora><AssistenteRhMontagem /></NaoAoTecnicoFora>
              </ForaDasPaginasPublicas>
              </FornecedorFonteDenunciasReal>
              </PermissionsProvider>
            </CompanyProvider>
          </SidebarExpandProvider>
        </BrowserRouter>
      </ErrorBoundary>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
