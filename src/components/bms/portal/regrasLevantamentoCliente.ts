// O que o cliente vê enquanto mostra os imóveis dele, sem React nem base de dados.
import type { ImovelDoCliente } from "@/hooks/bms/useLevantamentoClienteBms";

type Imovel = Pick<ImovelDoCliente, "edificio" | "imagens" | "ativos" | "enviado_em" | "validado_em">;
export type EstadoImovel = "por_dizer" | "vazio" | "com_coisas" | "enviado" | "a_orcamentar";
export const estadoDoImovel = (i: Imovel): EstadoImovel => (i.validado_em ? "a_orcamentar" : i.enviado_em ? "enviado" : !i.edificio ? "por_dizer" : i.imagens || i.ativos.length ? "com_coisas" : "vazio");

/** O que impede o envio, ou `null` se já se pode enviar. */
export function porqueNaoEnvia(imoveis: readonly Imovel[]): string | null {
  const abertos = imoveis.map((i) => ({ i, e: estadoDoImovel(i) })).filter((x) => x.e !== "enviado" && x.e !== "a_orcamentar");
  if (!abertos.some((x) => x.e !== "por_dizer")) return "Comece por juntar um imóvel.";
  const vazio = abertos.find((x) => x.e === "vazio");
  return vazio ? `Falta mostrar «${vazio.i.edificio!.nome}»: imagens ou a lista do que lá há.` : null;
}

/** «3 áreas · 5 equipamentos · 1 posto» */
export function resumoDaLista(ativos: readonly { tipo: string }[]): string {
  const conta = (tipo: string, um: string, varios: string) => { const n = ativos.filter((x) => x.tipo === tipo).length; return n ? `${n} ${n === 1 ? um : varios}` : ""; };
  return [conta("espaco", "área", "áreas"), conta("equipamento", "equipamento", "equipamentos"), conta("posto", "posto", "postos")].filter(Boolean).join(" · ");
}
