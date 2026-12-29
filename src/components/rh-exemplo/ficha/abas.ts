// As dez abas da ficha de RH, pela ordem em que aparecem (o Custo, do fluxo 11, e a Carreira, da ficha 360°, e os Processos, do manual do RH, são as últimas).
export const ABAS_FICHA = [
  "visaoGeral", "laborais", "pessoais", "contratos", "planeamento", "ausencias", "documentos", "custo", "carreira", "processos",
] as const;
export type AbaFicha = (typeof ABAS_FICHA)[number];

export const ehAbaFicha = (valor: string): valor is AbaFicha => (ABAS_FICHA as readonly string[]).includes(valor);
