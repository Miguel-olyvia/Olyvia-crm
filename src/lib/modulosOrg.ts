// BMG-Services (fase 0): os módulos de cada empresa (org_modulos, lidos por rpc_org_contexto). Regra de ouro: a Mudelar, e qualquer
// organização sem linhas, fica exatamente como hoje. Por isso:
//  - os módulos que já existem (ids das secções/entradas do menuConfig) ficam visíveis, a não ser que a empresa os desligue (=== false);
//  - os módulos novos bmg_* só aparecem se a empresa os ligar (=== true);
//  - um mapa vazio (sem linhas, RPC em falta ou com erro) mostra tudo menos os bmg_*.

/** O mapa de módulos da empresa ativa: chave do módulo → ligado/desligado. Chaves ausentes seguem a regra por omissão. */
export type MapaModulos = Readonly<Record<string, boolean>>;

/** Os módulos novos da BMG: desligados por omissão. */
export const PREFIXO_BMG = "bmg_";

export const ehModuloBmg = (chave: string): boolean => chave.startsWith(PREFIXO_BMG);

/** O módulo aparece na empresa ativa? */
export function moduloVisivel(chave: string, mapa: MapaModulos | null | undefined): boolean {
  const valor = mapa?.[chave];
  if (ehModuloBmg(chave)) return valor === true;
  return valor !== false;
}

/** O mapa não tem nenhuma linha (a Mudelar, ou o contexto ainda não chegou / falhou): nada se filtra nem se redireciona. */
export const mapaVazio = (mapa: MapaModulos | null | undefined): boolean => !mapa || Object.keys(mapa).length === 0;
