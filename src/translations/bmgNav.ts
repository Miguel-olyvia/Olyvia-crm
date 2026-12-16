// BMG-Services: os textos do menu e da guarda das rotas por empresa. Módulo próprio, no mesmo padrão de `frotaNav.ts`: o merge é
// feito em `tabelaFundida.ts`. Apenas en/pt: o `t()` cai para `en` quando o idioma ativo não tem a chave.
export const bmgNavTranslations: Record<string, Record<string, string>> = {
  en: {
    'bmg.moduloInexistente': '"{modulo}" is not available in {empresa}',
    'bmg.estaEmpresa': 'this company',
    'sidebar.edificios': 'Buildings',
    'sidebar.edificiosCarteira': 'Portfolio',
    'sidebar.edificiosOcorrencias': 'Incidents',
    'sidebar.edificiosAgenda': 'Operations schedule',
    'sidebar.edificiosEquipas': 'Teams',
    'sidebar.edificiosPortal': 'Client portal',
    'sidebar.edificiosContratosFaturacao': 'Contracts and billing',
    'sidebar.edificiosContratos': 'Contracts (retainers)',
    'sidebar.edificiosFaturacao': 'Billing',
    'sidebar.edificiosLeads': 'Building leads',
    'sidebar.edificiosParametros': 'BMG Method parameters',
  },
  pt: {
    'bmg.moduloInexistente': '«{modulo}» não existe em {empresa}',
    'bmg.estaEmpresa': 'esta empresa',
    'sidebar.edificios': 'Edifícios',
    'sidebar.edificiosCarteira': 'Carteira',
    'sidebar.edificiosOcorrencias': 'Ocorrências',
    'sidebar.edificiosAgenda': 'Agenda operacional',
    'sidebar.edificiosEquipas': 'Equipas',
    'sidebar.edificiosPortal': 'Portal do cliente',
    'sidebar.edificiosContratosFaturacao': 'Contratos e faturação',
    'sidebar.edificiosContratos': 'Contratos (avenças)',
    'sidebar.edificiosFaturacao': 'Faturação',
    'sidebar.edificiosLeads': 'Leads de edifícios',
    'sidebar.edificiosParametros': 'Parâmetros do Método BMG',
  },
};
