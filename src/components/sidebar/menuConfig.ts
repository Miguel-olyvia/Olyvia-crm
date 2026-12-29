import { LucideIcon, Sparkles } from "lucide-react";
import {
  Activity,
  Brain,
  Gauge,
  Building,
  Zap,
  LayoutDashboard,
  Users,
  Settings,
  Network,
  UserCog,
  AlertTriangle,
  HelpCircle,
  UsersRound,
  Crosshair,
  FileText,
  Megaphone,
  Target,
  FileCheck,
  BookOpen,
  Package,
  Wrench,
  Truck,
  ShoppingCart,
  Warehouse,
  BarChart3,
  Mail,
  Trash2,
  FileDown,
  ShieldAlert,
  ClipboardCheck,
  ListChecks,
  Receipt,
  Sun,
  ScanBarcode,
  ArrowLeftRight,
  IdCard,
  CalendarDays,
  CalendarRange,
  Clock,
  FolderOpen,
  MapPin,
  Coins,
  KeyRound,
  Fuel,
  FileBadge,
  TriangleAlert,
  Waypoints,
  CarFront,
  History as HistoryIcon,
  HardHat,
  Handshake,
  Boxes,
  Building2,
  CalendarClock,
  Smartphone,
  SlidersHorizontal,
  Eye,
  Briefcase,
  Inbox,
  BellRing,
  Trophy,
  PhoneOutgoing,
} from "lucide-react";
import type { InventoryCounterKey } from "@/hooks/useInventoryToday";
import { BASE_NOVO, INVENTARIO_NOVO_ATIVO } from "@/pages/inventario-novo/separadores";
import { paraSeparador } from "@/pages/inventario-novo/navegadorInventario";

/** O destino de um item do Inventário: com o novo Inventário ligado, o separador (/inventory/novo/<aba>); senão a rota clássica. */
const inv = (classico: string): string => (INVENTARIO_NOVO_ATIVO ? paraSeparador(classico) : classico);

export interface MenuItem {
  to: string;
  icon: LucideIcon;
  labelKey: string;
  permission?: string;
  permissions?: string[];
  /** When `permissions` is set, require ALL of them instead of the default ANY (OR) logic. */
  requireAll?: boolean;
  /** Só aparece com uma organização ativa e pessoas.view (useNegociosAtivos); já não há interruptor por organização. */
  requiresNegociosAtivos?: boolean;
  /**
   * Contador opcional (pílula no painel do menu), alimentado por
   * useInventoryToday. Zero ou null = sem pílula. Não mexe no alerta do rail.
   */
  counterKey?: InventoryCounterKey;
  /** Contador da Frota (pílula no painel do menu), lido da BD com as chaves dos ecrãs da Frota (useContadoresFrota). */
  frotaCounterKey?: "hoje" | "viaturas" | "ocorrencias" | "manutencao";
  /** Só o caminho exato realça a entrada (um ecrã filho com outra entrada, ou sem entrada, não a realça). */
  exact?: boolean;
  /** Só super_admin e system_admin (AppSidebar.canViewItem), como o `adminOnly` das rotas. */
  adminOnly?: boolean;
  /** Contador de texto (p.ex. «1 por aprovar»), alimentado por uma memória de exemplo e não pelo Inventário. */
  textCounter?: "rhDenunciasPorConfirmar" | "bmgPorValidar";
  /** Módulo da empresa (org_modulos) desta entrada; sem ele, o da secção. Ver lib/modulosOrg.ts. */
  modulo?: string;
}

export interface MenuSubSection {
  key: string;
  labelKey: string;
  items: MenuItem[];
  /** Abre já expandida no painel (o utilizador pode fechá-la). */
  defaultExpanded?: boolean;
}

export interface MenuSection {
  id: string;
  icon: LucideIcon;
  labelKey: string;
  paths: string[];
  permissions: string[];
  items: MenuItem[];
  subSections?: MenuSubSection[];
  /**
   * Destino aberto logo ao clicar no ícone do rail, sem o painel lateral (o destino já tem as entradas lá dentro, ex.
   * os separadores do novo Inventário). Os `items`/`subSections` continuam a decidir se a secção é visível
   * (canViewSection) e servem quando o campo está vazio.
   */
  abreDireto?: string;
  /** Módulo da empresa (org_modulos) da secção; sem ele, o `id`. Ver lib/modulosOrg.ts. */
  modulo?: string;
}

export interface TopLevelItem {
  id: string;
  to: string;
  icon: LucideIcon;
  labelKey: string;
  permissions: string[];
  /** Exige TODAS as `permissions` em vez de qualquer uma (OR, por omissão). */
  requireAll?: boolean;
  /**
   * Destino servido por outra aplicação no mesmo domínio (ex.: /operacao).
   * O react-router não o conhece, por isso a navegação tem de ser um
   * carregamento de página a sério — ver AppSidebar.handleTopLevelClick.
   */
  external?: boolean;
  /**
   * Só aparece a administradores (`super_admin` / `system_admin`), qualquer que
   * seja a permissão. Para páginas ainda não prontas para toda a gente: sem
   * isto, o item aparecia a todos e só bloqueava ao clicar.
   */
  adminOnly?: boolean;
  /** Módulo da empresa (org_modulos) da entrada; sem ele, o `id`. Ver lib/modulosOrg.ts. */
  modulo?: string;
}

/**
 * As permissões de cada entrada do RH, as mesmas das rotas /rh-exemplo/* em App.tsx (qualquer uma chega). Exportadas para a rota
 * e o menu não divergirem.
 */
export const PERMISSOES_RH = {
  // A rota aceita também hr.pessoas.view.own (a própria ficha, useContextoFicha); o menu, que abre a lista, só hr.pessoas.view.
  pessoas: ["hr.pessoas.view"],
  organizacao: ["hr.pessoas.colocacao.view"],
  assiduidadeEAusencias: [
    "hr.ausencias.view", "hr.ausencias.aprovar.chefia", "hr.ausencias.aprovar.rh", "hr.assiduidade.view", "hr.assiduidade.equipa.view",
  ],
  centros: ["hr.locais.view"],
  modelos: ["hr.pessoas.documentos.modelos.view"],
  processamento: ["hr.processamento.periodo.view", "hr.vencimento.codigos.view", "hr.vencimento.subsidio.view"],
  custos: ["hr.pessoas.retribuicao.view"],
  denuncias: ["hr.denuncias.gerir"],
  // A regra de podeVerAdmissoes (PessoasRh).
  admissao: ["hr.pessoas.convite.enviar", "hr.onboarding.approve"],
};

/** As permissões das entradas de «Eu» (a própria pessoa; a permissão geral também chega). */
export const PERMISSOES_RH_EU = {
  documentos: ["hr.pessoas.documentos.view.own", "hr.pessoas.documentos.view"],
  ausencias: ["hr.ausencias.view.own", "hr.ausencias.pedir"],
  assiduidade: ["hr.assiduidade.view.own", "hr.assiduidade.picar"],
  // Os equipamentos que a empresa entregou à própria pessoa (P9): basta a ficha própria; a base resolve a pessoa pela conta.
  equipamentos: ["hr.pessoas.view.own"],
};

/** 29/12: as empresas da BMG têm roles. O menu pede o mesmo que a rota (App.tsx), para não mostrar um ecrã que depois não abre. */
export const PERMISSOES_BMG = {
  crm: ["bmg.comercial.ver", "bmg.edificios.ver", "pessoas.view"],
  operacao: ["bmg.edificios.ver", "hr.pessoas.view", "pessoas.view"],
  pulse: ["bmg.edificios.ver", "hr.pessoas.view", "pessoas.view", "hr.assiduidade.picar"],
  ponto: ["bmg.edificios.ver", "hr.pessoas.view", "pessoas.view", "hr.assiduidade.picar", "hr.assiduidade.view.own"],
};

export const topLevelItems: TopLevelItem[] = [
  {
    // "Hoje" (/home): o primeiro ecrã depois do login — o que a pessoa tem de
    // fazer agora. Fica no topo do rail, antes de tudo o resto.
    id: "home",
    to: "/home",
    icon: Sun,
    labelKey: "sidebar.today",
    permissions: [],
  },
  {
    id: "dashboard",
    to: "/dashboard",
    icon: LayoutDashboard,
    labelKey: "sidebar.dashboard",
    permissions: ["dashboard.view"],
  },
  {
    // Destino diário de um comercial: item plano no rail, como o Dashboard,
    // e não um submenu.
    id: "atividades",
    to: "/atividades",
    icon: ListChecks,
    labelKey: "sidebar.activities",
    // Já não é só de administradores: a página mostra sempre e só o dia da
    // própria pessoa (useMyDay / useMyDayTasks), por isso o comercial vê o seu.
    permissions: ["scheduling.items.view"],
  },
  {
    // Emylia (decisão de 27/10): as Operações vivem no CRM e a operacao-app deixa de se usar. Abre as Obras do /negocios.
    id: "operacao",
    to: "/negocios?vista=operacoes",
    icon: Wrench,
    labelKey: "sidebar.operations",
    // 10/11: as mesmas permissões com que a vista Operações aparece no /negocios (vistaPermitida) e que a rota aceita (RotaNegocios):
    // executar ou planear as obras (qualquer delas). Antes pedia a de operações E pessoas.view, e quem trabalha nas obras não o via.
    permissions: ["negocios.obra.executar", "negocios.obra.planear", "negocios.obra.ver"],
  },
  {
    // 4/12 (Rúben: a página das equipas de obra e dos acessos dos técnicos de fora não estava no menu): quem planeia as obras gere
    // as equipas; quem cria utilizadores dá os acessos. As mesmas permissões da rota /equipas-obra.
    id: "equipas-obra",
    to: "/equipas-obra",
    icon: UsersRound,
    labelKey: "sidebar.equipasObra",
    permissions: ["negocios.obra.planear", "users.create"],
  },
  {
    // 27/11 (Rúben: «uma nova área no menu para o cérebro, mostrar os agentes a trabalhar, e a base do conhecimento toda, como se fosse
    // Obsidian»): o Cérebro da Olyvia. As mesmas permissões da rota (quem trabalha nas obras ou vê os negócios); a RLS da base faz o resto.
    id: "cerebro",
    to: "/cerebro",
    icon: Brain,
    labelKey: "sidebar.cerebro",
    permissions: ["negocios.obra.planear", "negocios.obra.executar", "pessoas.view"],
  },
  {
    // Controlo de Gestão (painel do CEO): só para administradores; a mesma permissão da rota.
    id: "controlo-gestao",
    to: "/controlo-gestao",
    icon: Gauge,
    labelKey: "sidebar.controloGestao",
    permissions: ["controlo_gestao.view"],
  },
  {
    // 12/11 (Rúben: «o super admin precisa de, no menu inicial, conseguir ver a screen de todos os técnicos sem fazer login na conta
    // deles»): o ecrã de cada técnico, tal como ele o vê, escolhido numa lista. Só o super admin (a rota também: adminOnly).
    id: "tecnicos",
    to: "/tecnicos",
    icon: HardHat,
    labelKey: "sidebar.tecnicos",
    // 03/12 (supervisor de obra): também quem tem «Ver o ecrã dos técnicos» (a rota também)
    permissions: ["negocios.tecnicos.ver"],
    adminOnly: true,
  },
  // BMLar Beta (16/12, especificação «Grupo BMG 4 empresas», secções 4.2 e 4.3): só nas empresas com os módulos bmg_* novos ligados
  // (bmg_* fica desligado por omissão: a Mudelar e o Grupo BMLar não veem nada disto).
  {
    // Controlo de Gestão (24/12, BMG Services): receita, custo do trabalho e margem das quatro empresas. A mesma permissão do da Mudelar.
    id: "bmg-gestao",
    modulo: "bmg_crm",
    to: "/bmg/gestao",
    icon: Gauge,
    labelKey: "sidebar.controloGestao",
    permissions: ["controlo_gestao.view"],
  },
  {
    // Técnicos: na BMG Services os das três subempresas (só leitura); numa subempresa os seus.
    id: "bmg-tecnicos",
    modulo: "bmg_tecnicos",
    to: "/bmg/tecnicos",
    icon: HardHat,
    labelKey: "sidebar.bmgTecnicos",
    permissions: PERMISSOES_BMG.operacao,
  },
  {
    // Fornecedores (23/12, BMG Services): as empresas de fora, os serviços e os técnicos delas, e o portal de cada uma.
    id: "bmg-fornecedores",
    modulo: "bmg_crm",
    to: "/bmg/fornecedores",
    icon: Handshake,
    labelKey: "sidebar.bmgFornecedores",
    permissions: PERMISSOES_BMG.crm,
  },
  {
    // Pedidos (BMG Services, secção 9): os pedidos e as avarias dos clientes; cada um trata-se no separador Pedidos do cliente.
    id: "bmg-pedidos",
    modulo: "bmg_crm",
    to: "/bmg/pedidos",
    icon: Inbox,
    labelKey: "sidebar.bmgPedidos",
    permissions: PERMISSOES_BMG.crm,
  },
  {
    // Tarefas (BMG Services, secção 10): as tarefas das rotinas e dos pedidos, e o ecrã «Atribuir técnico». Só a mãe atribui.
    id: "bmg-tarefas",
    modulo: "bmg_crm",
    to: "/bmg/tarefas",
    icon: ListChecks,
    labelKey: "sidebar.bmgTarefas",
    permissions: PERMISSOES_BMG.crm,
  },
  {
    // Agenda (secções 4.3 e 11.1): as tarefas por técnico e por dia. As subempresas só veem.
    id: "bmg-agenda",
    modulo: "bmg_tecnicos",
    to: "/bmg/agenda",
    icon: CalendarDays,
    labelKey: "sidebar.bmgAgenda",
    permissions: PERMISSOES_BMG.operacao,
  },
  {
    // Ponto (23/12): cada colaborador das quatro empresas marca a entrada e a saída, com o sítio onde está.
    id: "bmg-ponto",
    modulo: "bmg_rh",
    to: "/bmg/ponto",
    icon: Clock,
    labelKey: "sidebar.bmgPonto",
    permissions: PERMISSOES_BMG.ponto,
  },
  {
    // Prémios (29/12): cada um vê a sua carteira por trazer pessoas e clientes; quem gere vê o painel.
    id: "bmg-premios",
    modulo: "bmg_rh",
    to: "/bmg/premios",
    icon: Trophy,
    labelKey: "sidebar.bmgPremios",
    permissions: PERMISSOES_BMG.ponto,
  },
  {
    // Pulse (secção 11.2): o ecrã do técnico, com check-in pela localização. Os técnicos são das subempresas.
    id: "bmg-pulse",
    modulo: "bmg_edificios_trabalho",
    to: "/bmg/pulse",
    icon: Smartphone,
    labelKey: "sidebar.bmgPulse",
    permissions: PERMISSOES_BMG.pulse,
  },
  {
    // Overview (secção 11.4): o ecrã de cada técnico, o que está a fazer agora e onde fez check-in.
    id: "bmg-overview",
    modulo: "bmg_overview",
    to: "/bmg/overview",
    icon: Eye,
    labelKey: "sidebar.bmgOverview",
    permissions: PERMISSOES_BMG.operacao,
  },
  {
    // Edifícios onde trabalham (subempresas): só os edifícios com ativos de que a empresa é responsável. Só leitura.
    id: "bmg-edificios",
    modulo: "bmg_edificios_trabalho",
    to: "/bmg/edificios",
    icon: Building2,
    labelKey: "sidebar.bmgEdificios",
    permissions: PERMISSOES_BMG.operacao,
  },
];

export const menuSections: MenuSection[] = [
  // BMLar Beta (16/12): CRM, Catálogo e RH da especificação (secções 4.2, 6 e 12), só com os módulos bmg_crm, bmg_catalogo e bmg_rh.
  {
    id: "bmg-crm",
    modulo: "bmg_crm",
    icon: Briefcase,
    labelKey: "sidebar.crm",
    paths: ["/bmg/pipeline", "/bmg/cold-calls", "/bmg/clientes", "/bmg/cobrancas", "/bmg/edificios"],
    permissions: PERMISSOES_BMG.crm,
    items: [
      { to: "/bmg/pipeline", icon: Target, labelKey: "sidebar.bmgPipeline", permissions: PERMISSOES_BMG.crm },
      { to: "/bmg/cold-calls", icon: PhoneOutgoing, labelKey: "sidebar.bmgColdCalls", permission: "bmg.comercial.ver" },
      { to: "/bmg/clientes", icon: Building2, labelKey: "sidebar.bmgClientes", permissions: PERMISSOES_BMG.crm },
      { to: "/bmg/cobrancas", icon: Receipt, labelKey: "sidebar.bmgCobrancas", permissions: PERMISSOES_BMG.crm },
    ],
  },
  {
    id: "bmg-catalogo",
    modulo: "bmg_catalogo",
    icon: Package,
    labelKey: "sidebar.catalogoCustos",
    paths: ["/bmg/servicos", "/bmg/produtos"],
    permissions: ["services.view"],
    items: [
      { to: "/bmg/servicos", icon: Wrench, labelKey: "sidebar.catalogoServicos", permission: "services.view" },
      { to: "/bmg/produtos", icon: Package, labelKey: "sidebar.bmgProdutos", permission: "services.view" },
    ],
  },
  {
    id: "bmg-rh",
    modulo: "bmg_rh",
    icon: IdCard,
    labelKey: "sidebar.rhExemploModulo",
    // 24/12: o RH todo, como na Mudelar. A configuração da admissão e as regras de fim de contrato abrem por botões da
    // lista de Pessoas: ficam em `paths` para esses botões não levarem ao início.
    paths: [
      "/rh-exemplo/pessoas", "/rh-exemplo/assiduidade-e-ausencias", "/rh-exemplo/custos", "/equipas-obra", "/rh-exemplo/centros", "/rh-exemplo/organizacao",
      "/rh-exemplo/documentos/modelos", "/rh-exemplo/processamento-salarial", "/rh-exemplo/admissao", "/rh-exemplo/contratos", "/rh-exemplo/denuncias", "/rh-exemplo/avisos",
    ],
    permissions: [],
    items: [
      { to: "/rh-exemplo/pessoas", icon: Users, labelKey: "sidebar.rhExemploPessoas", permissions: PERMISSOES_RH.pessoas },
      { to: "/rh-exemplo/avisos", icon: BellRing, labelKey: "sidebar.bmgRhAvisos", permissions: ["hr.pessoas.vinculos.edit"] },
      { to: "/rh-exemplo/organizacao", icon: Network, labelKey: "sidebar.rhExemploOrganizacao", permissions: PERMISSOES_RH.organizacao },
      { to: "/equipas-obra", icon: UsersRound, labelKey: "sidebar.bmgEquipas", permissions: ["negocios.obra.planear", "users.create"] },
      { to: "/rh-exemplo/assiduidade-e-ausencias", icon: CalendarRange, labelKey: "sidebar.bmgHorariosAusencias", permissions: PERMISSOES_RH.assiduidadeEAusencias },
      { to: "/rh-exemplo/custos", icon: Coins, labelKey: "sidebar.bmgCustosHora", permissions: PERMISSOES_RH.custos },
      { to: "/rh-exemplo/centros", icon: MapPin, labelKey: "sidebar.rhExemploCentros", permissions: PERMISSOES_RH.centros },
      { to: "/rh-exemplo/documentos/modelos", icon: FileText, labelKey: "sidebar.rhExemploModelos", permissions: PERMISSOES_RH.modelos },
      { to: "/rh-exemplo/processamento-salarial", icon: Receipt, labelKey: "sidebar.rhExemploProcessamento", permissions: PERMISSOES_RH.processamento },
      { to: "/rh-exemplo/denuncias", icon: ShieldAlert, labelKey: "sidebar.rhExemploDenuncias", permissions: PERMISSOES_RH.denuncias, textCounter: "rhDenunciasPorConfirmar" },
    ],
  },
  {
    id: "organizations",
    icon: Building,
    labelKey: "sidebar.organizations",
    // 03/11: as páginas antigas do catálogo (/products, /services, marcas, categorias...) redirecionam para o Catálogo (17/11: secção própria, abaixo).
    paths: ["/organizations", "/org-templates", "/org-chart", "/org-help", "/flow-builder"],
    permissions: ["organizations.view", "flow_builder.view"],
    items: [
      { to: "/organizations", icon: Building, labelKey: "sidebar.organizations", permission: "organizations.view" },
      { to: "/org-chart", icon: Network, labelKey: "sidebar.orgChart", permission: "organizations.view" },
      { to: "/flow-builder", icon: Zap, labelKey: "sidebar.flowBuilder", permission: "flow_builder.view" },
      { to: "/org-help", icon: HelpCircle, labelKey: "sidebar.help", permission: "organizations.view" },
    ],
  },
  {
    // Emylia (decisão de 27/10): o Catálogo e custos substitui os Produtos e os Serviços. 28/10: sai de Organizações para o topo.
    // 03/11: as páginas antigas (/products, /services, categorias, marcas, pacotes…) redirecionam para aqui. 17/11 (correção do utilizador):
    // secção com DOIS itens, Produtos e Serviços, ativos em todas as subrotas deles (sem `exact`); dentro de cada página a navegação é por
    // separadores (SeparadoresCatalogo), e cada separador é uma rota. Cada rota pede services.view; /catalogo-custos só encaminha (RedirectCatalogo).
    id: "catalogo",
    icon: Package,
    labelKey: "sidebar.catalogoCustos",
    // 16/12 (BMG-Services): + /edificios/parametros, para o grupo abrir no ecrã dos Parâmetros do Método BMG.
    paths: ["/catalogo", "/edificios/parametros"],
    permissions: ["services.view"],
    items: [
      { to: "/catalogo/produtos", icon: Package, labelKey: "sidebar.catalogoProdutos", permission: "services.view" },
      { to: "/catalogo/servicos", icon: Wrench, labelKey: "sidebar.catalogoServicos", permission: "services.view" },
      // BMG-Services (16/12): Parâmetros do Método BMG, só com o módulo bmg_edificios (a Mudelar não vê); como no protótipo, no fim.
      { to: "/edificios/parametros", icon: SlidersHorizontal, labelKey: "sidebar.edificiosParametros", permission: "bmg.metodo.ver", modulo: "bmg_edificios" },
    ],
  },
  {
    // Ativos (fase 1: o registo do que a empresa comprou). Permissão própria, ativos.view (só dos super admins, até darem a outros
    // papéis): quem não a tem não vê o ícone, e sem o registo na base (migration por aplicar) nenhum papel a tem, por isso não aparece.
    // Uma só página com separadores lá dentro: o ícone abre-a direto, sem painel.
    id: "ativos",
    icon: Boxes,
    labelKey: "sidebar.ativos",
    paths: ["/ativos"],
    // P4 e P5: abre também a quem só gere licenças (ativos.licencas.view) ou linhas (ativos.linhas.view); dentro do ecrã cada separador só aparece a quem o pode ver.
    permissions: ["ativos.view", "ativos.licencas.view", "ativos.linhas.view"],
    abreDireto: "/ativos",
    items: [
      { to: "/ativos", icon: Boxes, labelKey: "sidebar.ativos", permissions: ["ativos.view", "ativos.licencas.view", "ativos.linhas.view"] },
    ],
  },
  {
    id: "crm",
    icon: UsersRound,
    labelKey: "sidebar.crm",
    paths: ["/pessoas", "/negocios", "/leads/pending-submissions", "/edificios/leads"],
    permissions: ["pessoas.view", "platform.pending_submissions.view", "bmg.comercial.ver"],
    items: [
      { to: "/pessoas", icon: UsersRound, labelKey: "sidebar.people", permission: "pessoas.view", requiresNegociosAtivos: true },
      // BMG-Services (16/12): Leads de edifícios, só com o módulo bmg_edificios (a Mudelar não vê); como no protótipo, depois de Pessoas.
      { to: "/edificios/leads", icon: Building2, labelKey: "sidebar.edificiosLeads", permission: "bmg.comercial.ver", modulo: "bmg_edificios" },
      // Emylia (decisão 11, 27/10): os Negócios da Emylia desde a lead. 28/10 (noite, Rúben): o Pipeline sai do menu; /pipeline fica pelo endereço
      { to: "/negocios", icon: Target, labelKey: "sidebar.negociosEmylia", permission: "pessoas.view", requiresNegociosAtivos: true, modulo: "negocios" },
      { to: "/leads/pending-submissions", icon: FileText, labelKey: "sidebar.pendingSubmissions", permission: "platform.pending_submissions.view" },
    ],
  },
  {
    id: "marketing",
    icon: Megaphone,
    labelKey: "sidebar.marketing",
    paths: ["/campaigns", "/forms", "/lead-sources"],
    permissions: ["campaigns.view", "forms.view", "lead_sources.view"],
    items: [
      { to: "/campaigns", icon: Megaphone, labelKey: "sidebar.campaigns", permission: "campaigns.view" },
      // 03/11: a permissão da própria página (era channels.view); a rota pede a mesma.
      { to: "/lead-sources", icon: Crosshair, labelKey: "sidebar.leadSources", permission: "lead_sources.view" },
      { to: "/forms", icon: FileText, labelKey: "sidebar.forms", permission: "forms.view" },
    ],
  },
  {
    id: "inventory",
    icon: ShoppingCart,
    labelKey: "sidebar.inventory",
    // "/inventory" também cobre o novo Inventário (/inventory/novo/<aba>), para onde apontam os itens com ele ligado.
    paths: ["/inventory", "/purchase-orders", "/suppliers", "/stocks", "/stock-movements", "/client-orders", "/receiving", "/stock-counts", "/warehouses"],
    // Fallback só usado se nenhum item for visível (canViewSection olha
    // primeiro para os itens) — as mesmas permissões das rotas.
    permissions: ["inventory.view", "purchase_orders.view", "suppliers.view", "client_orders.view", "receiving.view", "warehouses.view"],
    // Novo Inventário ligado: o ícone abre /inventory/novo num clique (os 9 separadores vivem lá dentro), sem o painel.
    // Desligado (VITE_INVENTARIO_CLASSICO=1): o painel com a lista, como antes.
    abreDireto: INVENTARIO_NOVO_ATIVO ? BASE_NOVO : undefined,
    items: [
      // "Hoje" do Inventário: fila de trabalho e fluxo (rpc_inventory_today).
      { to: inv("/inventory"), icon: Sun, labelKey: "sidebar.inventoryToday", permission: "inventory.view", counterKey: "today" },
    ],
    // Cada item tem a permissão da sua rota (App.tsx): sem isto a secção
    // aparecia a todos e o clique dava "Acesso negado".
    subSections: [
      {
        key: "inventory-purchases",
        labelKey: "sidebar.inventoryPurchases",
        defaultExpanded: true,
        items: [
          { to: inv("/purchase-orders"), icon: ShoppingCart, labelKey: "sidebar.inventoryPurchaseOrders", permission: "purchase_orders.view", counterKey: "purchaseOrders" },
          { to: inv("/suppliers"), icon: Truck, labelKey: "sidebar.suppliers", permission: "suppliers.view", counterKey: "suppliers" },
        ],
      },
      {
        key: "inventory-warehouse",
        labelKey: "sidebar.inventoryWarehouse",
        defaultExpanded: true,
        items: [
          { to: inv("/stocks"), icon: BarChart3, labelKey: "sidebar.inventoryStocks", permission: "inventory.view", counterKey: "stocks" },
          { to: inv("/stock-movements"), icon: ArrowLeftRight, labelKey: "sidebar.stockMovements", permission: "inventory.view" },
          // Permissão própria (client_orders.view): quem trabalha no armazém vê as
          // encomendas de cliente sem precisar de acesso aos contratos. Os RPCs das
          // encomendas verificam a mesma permissão.
          { to: inv("/client-orders"), icon: ClipboardCheck, labelKey: "sidebar.inventoryClientOrders", permission: "client_orders.view", counterKey: "clientOrders", modulo: "encomendas-cliente" },
          // Receção por código: mesma regra da rota (permissão própria receiving.view).
          { to: inv("/receiving"), icon: ScanBarcode, labelKey: "sidebar.inventoryReceiving", permission: "receiving.view", counterKey: "receiving" },
          // Fase 5.4: acesso ao ecrã só exige inventory.view — inventory.count/
          // inventory.edit controlam ações dentro da página, não a visibilidade do menu.
          { to: inv("/stock-counts"), icon: ListChecks, labelKey: "sidebar.inventoryStockCounts", permission: "inventory.view", counterKey: "stockCounts" },
          { to: inv("/warehouses"), icon: Warehouse, labelKey: "sidebar.warehouses", permission: "warehouses.view" },
        ],
      },
    ],
  },
  {
    // Frota (tabelas fleet_*, RLS + RPCs), a seguir ao Inventário: as carrinhas são armazéns móveis. Abre com fleet.view
    // (gestão) ou fleet.self (o condutor vê a sua viatura), as mesmas das rotas /frota/* em App.tsx. O Hoje é /frota/hoje
    // (e /frota redireciona para lá): com "/frota" como item, a regra de item ativo do menu (pathname === to ||
    // startsWith(to + "/")) marcava o Hoje em todas as páginas da Frota. O grupo é escolhido pelo prefixo "/frota".
    id: "frota",
    // CarFront, para não repetir o Truck dos Fornecedores (Inventário › Compras).
    icon: CarFront,
    labelKey: "sidebar.frota",
    paths: ["/frota"],
    permissions: ["fleet.view", "fleet.self"],
    items: [
      { to: "/frota/hoje", icon: Sun, labelKey: "sidebar.frotaHoje", permissions: ["fleet.view", "fleet.self"], frotaCounterKey: "hoje" },
      { to: "/frota/viaturas", icon: Truck, labelKey: "sidebar.frotaViaturas", permissions: ["fleet.view", "fleet.self"], frotaCounterKey: "viaturas" },
      { to: "/frota/atribuicoes", icon: KeyRound, labelKey: "sidebar.frotaAtribuicoes", permissions: ["fleet.view", "fleet.self"] },
      { to: "/frota/condutores", icon: IdCard, labelKey: "sidebar.frotaCondutores", permissions: ["fleet.view", "fleet.self"] },
      { to: "/frota/manutencao", icon: Wrench, labelKey: "sidebar.frotaManutencao", permissions: ["fleet.view", "fleet.self"], frotaCounterKey: "manutencao" },
      { to: "/frota/custos", icon: Fuel, labelKey: "sidebar.frotaCustos", permissions: ["fleet.view", "fleet.self"] },
      { to: "/frota/ocorrencias", icon: TriangleAlert, labelKey: "sidebar.frotaOcorrencias", permissions: ["fleet.view", "fleet.self"], frotaCounterKey: "ocorrencias" },
      { to: "/frota/documentos", icon: FileBadge, labelKey: "sidebar.frotaDocumentos", permissions: ["fleet.view", "fleet.self"] },
      { to: "/frota/relatorios", icon: BarChart3, labelKey: "sidebar.frotaRelatorios", permissions: ["fleet.view", "fleet.self"] },
      { to: "/frota/atividade", icon: HistoryIcon, labelKey: "sidebar.frotaAtividade", permissions: ["fleet.view", "fleet.self"] },
      { to: "/frota/ligacoes", icon: Waypoints, labelKey: "sidebar.frotaLigacoes", permissions: ["fleet.view", "fleet.self"] },
    ],
  },
  {
    // BMG-Services (fase 1): Edifícios (tabelas bmg_*, RPCs bmg_*). Só aparece nas empresas com o módulo bmg_edificios ligado
    // (lib/modulosOrg.ts): na Mudelar, sem linhas em org_modulos, fica escondido e as rotas /edificios/* não abrem.
    id: "edificios",
    modulo: "bmg_edificios",
    icon: Building2,
    labelKey: "sidebar.edificios",
    paths: ["/edificios"],
    permissions: ["bmg.edificios.ver", "bmg.ocorrencias.ver", "bmg.portal.gerir", "bmg.contratos.ver", "bmg.faturacao.ver", "bmg.tecnico.area", "bmg.tarefas.validar", "bmg.equipas.editar"],
    items: [
      // 18/12: a área do técnico (o dia de quem está no terreno: turnos, limpezas, ocorrências, revisões e inspeções).
      { to: "/edificios/hoje", icon: Sun, labelKey: "sidebar.edificiosHoje", permission: "bmg.tecnico.area", modulo: "bmg_edificios" },
      // 23/12: o Comando (as decisões de quem distribui o trabalho pelas equipas).
      { to: "/edificios/comando", icon: Sparkles, labelKey: "sidebar.edificiosComando", permission: "bmg.equipas.editar", modulo: "bmg_edificios" },
      // 18/12: o que os técnicos marcaram feito, à espera de validação (contador bmg_contar_por_validar).
      { to: "/edificios/por-validar", icon: ListChecks, labelKey: "sidebar.edificiosPorValidar", permission: "bmg.tarefas.validar", modulo: "bmg_edificios", textCounter: "bmgPorValidar" },
      { to: "/edificios/carteira", icon: Building2, labelKey: "sidebar.edificiosCarteira", permission: "bmg.edificios.ver", modulo: "bmg_edificios" },
      { to: "/edificios/ocorrencias", icon: TriangleAlert, labelKey: "sidebar.edificiosOcorrencias", permission: "bmg.ocorrencias.ver", modulo: "bmg_edificios" },
      // 16/12: ecrãs das fases 3–5 (sem base de dados ainda), na ordem do protótipo.
      { to: "/edificios/agenda", icon: CalendarClock, labelKey: "sidebar.edificiosAgenda", permission: "bmg.ocorrencias.ver", modulo: "bmg_edificios" },
      { to: "/edificios/equipas", icon: HardHat, labelKey: "sidebar.edificiosEquipas", permission: "bmg.edificios.ver", modulo: "bmg_edificios" },
      { to: "/edificios/portal", icon: Smartphone, labelKey: "sidebar.edificiosPortal", permission: "bmg.portal.gerir", modulo: "bmg_edificios" },
    ],
    subSections: [
      {
        key: "edificios-contratos",
        labelKey: "sidebar.edificiosContratosFaturacao",
        defaultExpanded: true,
        items: [
          { to: "/edificios/contratos", icon: BookOpen, labelKey: "sidebar.edificiosContratos", permission: "bmg.contratos.ver", modulo: "bmg_edificios" },
          { to: "/edificios/faturacao", icon: Receipt, labelKey: "sidebar.edificiosFaturacao", permission: "bmg.faturacao.ver", modulo: "bmg_edificios" },
        ],
      },
    ],
  },
  {
    // Recursos Humanos: a gestão de toda a organização. Vem ANTES de "Eu" porque a barra lateral escolhe o primeiro grupo cujo
    // caminho é prefixo do URL, e `/rh-exemplo/documentos/modelos` e `/rh-exemplo/assiduidade-e-ausencias` começam pelos caminhos
    // do outro grupo. 03/11: cada item pede as permissões hr.* da sua rota (App.tsx) e o grupo aparece com qualquer delas
    // (era `users.view` em tudo, e um colaborador normal não via nada).
    id: "rh-exemplo",
    icon: IdCard,
    labelKey: "sidebar.rhExemploModulo",
    paths: [
      "/rh-exemplo/pessoas",
      "/rh-exemplo/assiduidade-e-ausencias",
      "/rh-exemplo/centros",
      "/rh-exemplo/organizacao",
      "/rh-exemplo/documentos/modelos",
      "/rh-exemplo/processamento-salarial",
      "/rh-exemplo/custos",
      "/rh-exemplo/admissao",
      "/rh-exemplo/contratos",
      "/rh-exemplo/denuncias",
    ],
    // Sem as de `admissao`: a entrada do índice saiu do menu (14/12) e o grupo não deve aparecer vazio só com elas.
    permissions: [...new Set(Object.entries(PERMISSOES_RH).filter(([k]) => k !== "admissao").flatMap(([, v]) => v))],
    items: [
      { to: "/rh-exemplo/pessoas", icon: Users, labelKey: "sidebar.rhExemploPessoas", permissions: PERMISSOES_RH.pessoas },
      { to: "/rh-exemplo/organizacao", icon: Network, labelKey: "sidebar.rhExemploOrganizacao", permissions: PERMISSOES_RH.organizacao },
      { to: "/rh-exemplo/assiduidade-e-ausencias", icon: CalendarRange, labelKey: "sidebar.rhExemploAssiduidadeEAusencias", permissions: PERMISSOES_RH.assiduidadeEAusencias },
      { to: "/rh-exemplo/centros", icon: MapPin, labelKey: "sidebar.rhExemploCentros", permissions: PERMISSOES_RH.centros },
      { to: "/rh-exemplo/documentos/modelos", icon: FileText, labelKey: "sidebar.rhExemploModelos", permissions: PERMISSOES_RH.modelos },
      { to: "/rh-exemplo/processamento-salarial", icon: Receipt, labelKey: "sidebar.rhExemploProcessamento", permissions: PERMISSOES_RH.processamento },
      { to: "/rh-exemplo/custos", icon: Coins, labelKey: "rhCustos.menu", permissions: PERMISSOES_RH.custos },
      // A gestão do canal de denúncias da organização ativa (anónimas e identificadas), com o contador «N por confirmar».
      { to: "/rh-exemplo/denuncias", icon: ShieldAlert, labelKey: "sidebar.rhExemploDenuncias", permissions: PERMISSOES_RH.denuncias, textCounter: "rhDenunciasPorConfirmar" },
      // O índice «Ver o Portal do colaborador» (/rh-exemplo/admissao) saiu do menu (14/12); a rota continua a abrir por endereço.
      // «Campos de admissão» e «Regras de fim de contrato» não têm entrada no menu: abrem por dois botões no cabeçalho da
      // lista de Pessoas, como no ramo de RH real. Os caminhos continuam em `paths` para o grupo se manter aberto nesses ecrãs.
    ],
  },
  {
    // «Eu»: ausências, assiduidade, documentos e denúncias da PRÓPRIA pessoa. Sem permissão de grupo (como Definições): aparece a
    // quem puder ver pelo menos um item, e «As minhas denúncias» basta a sessão (RhSemFichaDenuncias trata quem não tem ficha).
    id: "rh-exemplo-eu",
    icon: CalendarDays,
    labelKey: "sidebar.rhExemploEu",
    paths: ["/rh-exemplo/ausencias", "/rh-exemplo/assiduidade", "/rh-exemplo/documentos", "/rh-exemplo/meus-equipamentos", "/rh-exemplo/minhas-denuncias"],
    permissions: [],
    items: [
      { to: "/rh-exemplo/documentos", icon: FolderOpen, labelKey: "sidebar.rhExemploDocumentos", permissions: PERMISSOES_RH_EU.documentos },
      { to: "/rh-exemplo/ausencias", icon: CalendarDays, labelKey: "sidebar.rhExemploAusencias", permissions: PERMISSOES_RH_EU.ausencias },
      { to: "/rh-exemplo/assiduidade", icon: Clock, labelKey: "sidebar.rhExemploAssiduidade", permissions: PERMISSOES_RH_EU.assiduidade },
      // Os equipamentos, licenças, linhas e viaturas que a empresa lhe entregou, e o aviso de uma avaria (P9).
      { to: "/rh-exemplo/meus-equipamentos", icon: Boxes, labelKey: "sidebar.rhExemploMeusEquipamentos", permissions: PERMISSOES_RH_EU.equipamentos },
      // Canal de denúncias, do lado de quem denuncia: UMA entrada (denunciar num painel e acompanhar nas abas). Sem permissão.
      { to: "/rh-exemplo/minhas-denuncias", icon: Megaphone, labelKey: "sidebar.rhExemploMinhasDenuncias" },
    ],
  },
  {
    id: "users",
    icon: UserCog,
    labelKey: "sidebar.users",
    paths: ["/users", "/roles", "/utilizadores-perfis", "/acessos", "/export-audit", "/monitorizacao"],
    permissions: ["users.view", "roles.view", "monitorizacao.view"],
    items: [
      // Um só ecrã com Utilizadores e Roles em separadores; cada separador pede a sua permissão (users.view, roles.view).
      // /users continua a existir como rota da página antiga, sem item no menu; /roles redirecciona para /utilizadores-perfis?aba=roles.
      { to: "/utilizadores-perfis", icon: UserCog, labelKey: "sidebar.usersProfiles", permissions: ["users.view", "roles.view"] },
      // 4/12 (Rúben: «uma área para super admin onde se gere acessos»): o separador Acessos de /utilizadores-perfis (links de entrada,
      // técnicos de fora, perfil e permissões de cada um). /acessos também leva lá.
      { to: "/utilizadores-perfis?aba=acessos", icon: KeyRound, labelKey: "sidebar.acessosOlyvia", permissions: ["users.view", "users.create"], requireAll: true },
      // 14/12 (Rúben: «uma área de monitorização onde vemos todos os logins feitos e que páginas visitaram e quanto tempo»): só o
      // super admin e o administrador da empresa (monitorizacao.view, a mesma da rota).
      { to: "/monitorizacao", icon: Activity, labelKey: "sidebar.monitorizacao", permission: "monitorizacao.view" },
      { to: "/export-audit", icon: FileDown, labelKey: "sidebar.exportAudit", permission: "exports.audit.view" },
    ],
  },
  {
    id: "settings",
    icon: Settings,
    labelKey: "sidebar.settings",
    // 03/11: os templates e modelos dos documentos do negócio vêm do grupo Aquisição (que saiu do menu: o Negócios em /pessoas e
    // /negocios substitui-o). Cada item tem a permissão da sua rota em App.tsx (03/11: /proposal-templates passou a pedir proposals.manage,
    // /send-failures smtp.view e /trash trash.view).
    paths: [
      "/settings", "/smtp-management", "/email-templates", "/trash", "/send-failures",
      "/contract-templates", "/quote-templates", "/proposal-templates", "/quote-models", "/modelos-orcamento",
    ],
    permissions: [],
    items: [
      { to: "/settings", icon: Settings, labelKey: "sidebar.settings", permission: "settings.update" },
      { to: "/smtp-management", icon: Mail, labelKey: "sidebar.smtpManagement", permission: "smtp.view" },
      { to: "/email-templates", icon: Mail, labelKey: "sidebar.emailTemplates", permission: "email_templates.view" },
      { to: "/contract-templates", icon: BookOpen, labelKey: "sidebar.contractTemplates", permissions: ["client_contracts.view", "client_contracts.manage_templates"], modulo: "modelos-contrato" },
      { to: "/quote-templates", icon: FileCheck, labelKey: "today.quick.quotePdfTemplates", permission: "quotes.manage", modulo: "modelos-orcamento" },
      { to: "/proposal-templates", icon: FileText, labelKey: "sidebar.proposalTemplates", permission: "proposals.manage", modulo: "modelos-proposta" },
      { to: "/quote-models", icon: FileCheck, labelKey: "today.quick.quoteModels", permission: "quote_templates.view", modulo: "modelos-orcamento" },
      { to: "/send-failures", icon: AlertTriangle, labelKey: "sidebar.sendFailures", permission: "smtp.view" },
      { to: "/trash", icon: Trash2, labelKey: "sidebar.trash", permission: "trash.view" },
    ],
  },
  {
    id: "platform",
    icon: ShieldAlert,
    labelKey: "sidebar.platform",
    paths: ["/platform/support-access", "/platform/auth-audit-log", "/platform/data-erasure-requests"],
    permissions: ["platform.support_access.view", "platform.auth_audit_log.view", "rgpd.erasure.manage"],
    items: [
      { to: "/platform/support-access", icon: ShieldAlert, labelKey: "sidebar.supportAccess", permission: "platform.support_access.view" },
      { to: "/platform/auth-audit-log", icon: ShieldAlert, labelKey: "sidebar.authAuditLog", permission: "platform.auth_audit_log.view" },
      { to: "/platform/data-erasure-requests", icon: ShieldAlert, labelKey: "sidebar.dataErasureRequests", permission: "rgpd.erasure.manage" },
    ],
  },
];
