// Textos do património dos Ativos (plano de 30/11, parte P1: os custos escondidos na base e as permissões novas). Módulo próprio, juntado em
// `tabelaFundida.ts`, para as partes seguintes (licenças, linhas, anexos) acrescentarem aqui sem mexer em `ativos.ts`. Apenas pt/en: nas
// outras línguas o `t()` cai para `en`. Os marcadores {x} são substituídos por quem usa a chave.
export const ativosPatrimonioTranslations: Record<"en" | "pt", Record<string, string>> = {
  pt: {
    "ativos.custos.semPermissao": "Sem permissão para ver custos",
    "ativos.custos.semPermissaoAjuda": "Os valores de compra, residual, manutenção e rendas só se veem com a permissão ativos.custos.view. Peça-a a quem gere as permissões.",
    "ativos.custos.semPermissaoEditar": "Registar e editar ativos mexe nos valores, por isso também pede ver custos (ativos.custos.view). Peça essa permissão a quem gere as permissões.",
  },
  en: {
    "ativos.custos.semPermissao": "No permission to see costs",
    "ativos.custos.semPermissaoAjuda": "Purchase values, residual values, maintenance and rents are only visible with the ativos.custos.view permission. Ask whoever manages permissions.",
    "ativos.custos.semPermissaoEditar": "Registering and editing assets changes those values, so it also needs the see-costs permission (ativos.custos.view). Ask whoever manages permissions for it.",
  },
};
