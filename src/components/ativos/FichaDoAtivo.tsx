/**
 * Os campos da ficha de um ativo no detalhe (P3): marca, modelo, fornecedor, garantia, código antigo, dados de IT e horímetro manual. Só se mostra o
 * que está preenchido; sem nada preenchido não há secção. O nome do fornecedor vem de `rpc_ativo_ler` (a lista só traz o id): enquanto não chega,
 * se a leitura falhou ou se falta a permissão de ver fornecedores, o campo diz-o (nunca se mostra um identificador, nem o campo desaparece sem aviso).
 */
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { useTranslation } from "@/hooks/useTranslation";
import { Linha, Seccao } from "./DetalheBlocos";
import type { Ativo } from "./lib/tipos";

/** O estado da leitura completa do ativo (`rpc_ativo_ler`): lida, a carregar ou falhada. */
export type EstadoLeitura = "ok" | "carregar" | "falhou";

const numero = (n: number): string => String(n).replace(".", ",");

export function FichaDoAtivo({ a, leitura = "ok" }: { a: Ativo; leitura?: EstadoLeitura }) {
  const { t } = useTranslation();
  let fornecedor: string | null = null;
  if (a.fornecedorId) {
    if (leitura === "carregar") fornecedor = t("ativos.ficha.aCarregar");
    else if (leitura === "falhou") fornecedor = t("ativos.ficha.fornecedorNaoLido");
    else if (a.fornecedorNome) fornecedor = a.fornecedorApagado ? t("ativos.ficha.fornecedorApagado", { nome: a.fornecedorNome }) : a.fornecedorNome;
    else if (a.podeVerFornecedores === false) fornecedor = t("ativos.ficha.fornecedorSemPermissao");
  }
  const linhas: { id: string; rotulo: string; valor: string }[] = [
    ...(a.marca ? [{ id: "detalhe-marca", rotulo: t("ativos.ficha.marca"), valor: a.marca }] : []),
    ...(a.modelo ? [{ id: "detalhe-modelo", rotulo: t("ativos.ficha.modelo"), valor: a.modelo }] : []),
    ...(fornecedor ? [{ id: "detalhe-fornecedor", rotulo: t("ativos.ficha.fornecedor"), valor: fornecedor }] : []),
    ...(a.garantiaAte ? [{ id: "detalhe-garantia", rotulo: t("ativos.ficha.garantia"), valor: dataPt(a.garantiaAte) }] : []),
    ...(a.codigoAntigo ? [{ id: "detalhe-codigo-antigo", rotulo: t("ativos.ficha.codigoAntigo"), valor: a.codigoAntigo }] : []),
    ...(a.itNomePc ? [{ id: "detalhe-it-nome", rotulo: t("ativos.ficha.itNomePc"), valor: a.itNomePc }] : []),
    ...(a.itSistema ? [{ id: "detalhe-it-sistema", rotulo: t("ativos.ficha.itSistema"), valor: a.itSistema }] : []),
    ...(a.itRamGb != null ? [{ id: "detalhe-it-ram", rotulo: t("ativos.ficha.itRam"), valor: numero(a.itRamGb) }] : []),
    ...(a.itDiscoGb != null ? [{ id: "detalhe-it-disco", rotulo: t("ativos.ficha.itDisco"), valor: numero(a.itDiscoGb) }] : []),
    ...(a.horimetroHoras != null
      ? [{ id: "detalhe-horimetro", rotulo: t("ativos.ficha.horimetro"), valor: a.horimetroEm ? `${numero(a.horimetroHoras)} (${dataPt(a.horimetroEm)})` : numero(a.horimetroHoras) }]
      : []),
  ];
  if (linhas.length === 0) return null;
  return (
    <Seccao titulo={t("ativos.ficha.titulo")} id="detalhe-ficha-titulo">
      {linhas.map((l) => <Linha key={l.id} rotulo={l.rotulo} id={l.id}>{l.valor}</Linha>)}
    </Seccao>
  );
}
