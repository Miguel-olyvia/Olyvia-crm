// As nove abas da ficha de RH, pela ordem em que aparecem (o Custo, do fluxo 11, e a Carreira, da ficha 360°, são as últimas).
export const ABAS_FICHA = [
  "visaoGeral", "laborais", "pessoais", "contratos", "planeamento", "ausencias", "documentos", "custo", "carreira",
] as const;
export type AbaFicha = (typeof ABAS_FICHA)[number];

export const ehAbaFicha = (valor: string): valor is AbaFicha => (ABAS_FICHA as readonly string[]).includes(valor);
