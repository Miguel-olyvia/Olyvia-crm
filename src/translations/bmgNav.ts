// BMG-Services: os textos do menu e da guarda das rotas por empresa. Módulo próprio, no mesmo padrão de `frotaNav.ts`: o merge é
// feito em `tabelaFundida.ts`. Apenas en/pt: o `t()` cai para `en` quando o idioma ativo não tem a chave.
export const bmgNavTranslations: Record<string, Record<string, string>> = {
  en: {
    'bmg.moduloInexistente': '"{modulo}" is not available in {empresa}',
    'bmg.estaEmpresa': 'this company',
    'sidebar.edificios': 'Buildings',
    'sidebar.edificiosCarteira': 'Portfolio',
    'sidebar.edificiosOcorrencias': 'Incidents',
  },
  pt: {
    'bmg.moduloInexistente': '«{modulo}» não existe em {empresa}',
    'bmg.estaEmpresa': 'esta empresa',
    'sidebar.edificios': 'Edifícios',
    'sidebar.edificiosCarteira': 'Carteira',
    'sidebar.edificiosOcorrencias': 'Ocorrências',
  },
};
