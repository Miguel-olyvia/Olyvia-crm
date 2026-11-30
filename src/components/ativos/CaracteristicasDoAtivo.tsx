/**
 * A secção «Características» do detalhe de um ativo (P3b): o subtipo e os valores preenchidos, pela ordem da definição. Os valores de definições desativadas vão no fim, com
 * «(campo desativado)». «Ficha incompleta: falta X» quando há obrigatórios sem valor (ativos antigos e os criados pelo RH). «Editar características» (`ativos.edit`) abre o
 * diálogo. Sem definições para o tipo e sem valores guardados não há secção. As definições e os valores vêm da leitura dos campos e do próprio ativo (`patrimonio_json`).
 */
import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useCamposTipo } from "@/hooks/ativos/useCamposTipo";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { CaracteristicasDialogo } from "./CaracteristicasDialogo";
import { Linha, Seccao } from "./DetalheBlocos";
import { defsDoAtivo, emFalta, rotuloDoCampo, textoDoValor, type Lingua } from "./lib/camposTipo";
import type { Ativo } from "./lib/tipos";

interface Props {
  ativo: Ativo;
  /** Quem pode editar (`ativos.edit`) e o ativo está em vigor. */
  podeEditar: boolean;
}

export function CaracteristicasDoAtivo({ ativo, podeEditar }: Props) {
  const { t, language } = useTranslation();
  const lingua: Lingua = language === "en" ? "en" : "pt";
  const leitura = useCamposTipo(true);
  const [aEditar, setAEditar] = useState<Ativo | null>(null);
  const dados = leitura.dados;
  // A leitura falhou (um defeito; uma recusa ou a base sem a função não são erro): diz-o e deixa tentar de novo, em vez de a secção desaparecer sem explicação.
  if (!dados && leitura.estado === "erro") {
    return (
      <Seccao titulo={t("ativos.campos.titulo")} id="detalhe-caracteristicas-titulo" className="space-y-1">
        <div data-testid="caracteristicas-erro-leitura" className="flex flex-wrap items-center gap-3 py-2">
          <AvisoAtivo tom="erro" role="alert">{t("ativos.campos.erroLer")}</AvisoAtivo>
          <Button type="button" variant="outline" onClick={leitura.refazer} className={cn("min-h-11 rounded-xl", FOCO)}>{t("ativos.campos.tentarDeNovo")}</Button>
        </div>
      </Seccao>
    );
  }
  if (!dados) return null;

  const valores = ativo.camposTipo ?? {};
  const tipo = ativo.grupo === "servico" ? null : ativo.tipo;
  const aplicaveis = defsDoAtivo(dados.defs, ativo.grupo, tipo, ativo.subtipoId ?? null);
  const subtipo = ativo.subtipoId ? dados.subtipos.find((s) => s.id === ativo.subtipoId) ?? null : null;
  const preenchidas = aplicaveis.filter((d) => valores[d.chave] !== undefined);
  // Valores guardados de definições desativadas (ou de outro âmbito): ficam à vista, no fim, até alguém os apagar.
  const ativas = new Set(aplicaveis.map((d) => d.chave));
  const desativadas = dados.defs
    .filter((d) => d.grupo === ativo.grupo && d.tipo === tipo && !ativas.has(d.chave) && valores[d.chave] !== undefined)
    .sort((a, b) => a.ordem - b.ordem);
  const faltam = emFalta(valores, aplicaveis);
  const temAlgo = preenchidas.length > 0 || desativadas.length > 0 || subtipo !== null;
  const podeEditarAgora = podeEditar && (aplicaveis.length > 0 || dados.subtipos.some((s) => s.grupo === ativo.grupo && s.tipo === tipo && s.ativo));
  if (!temAlgo && faltam.length === 0 && !podeEditarAgora) return null;

  return (
    <>
      <Seccao titulo={t("ativos.campos.titulo")} id="detalhe-caracteristicas-titulo" className="space-y-1">
        {subtipo && <Linha rotulo={t("ativos.campos.subtipo")} id="detalhe-subtipo">{lingua === "en" && subtipo.rotuloEn ? subtipo.rotuloEn : subtipo.rotuloPt}</Linha>}
        {preenchidas.map((d) => (
          <Linha key={d.id} rotulo={rotuloDoCampo(d, lingua)} id={`detalhe-campo-${d.chave}`}>{textoDoValor(d, valores[d.chave], lingua)}</Linha>
        ))}
        {desativadas.map((d) => (
          <Linha key={d.id} rotulo={`${rotuloDoCampo(d, lingua)} ${t("ativos.campos.campoDesativado")}`} id={`detalhe-campo-${d.chave}`}>{textoDoValor(d, valores[d.chave], lingua)}</Linha>
        ))}
        {!temAlgo && <div><dd className="py-2 text-sm text-muted-foreground">{t("ativos.campos.vazio")}</dd></div>}
      </Seccao>
      {faltam.length > 0 && (
        <p role="note" data-testid="ficha-incompleta" className="-mt-2 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          {t("ativos.campos.fichaIncompleta", { campos: faltam.map((d) => rotuloDoCampo(d, lingua)).join(", ") })}
        </p>
      )}
      {podeEditarAgora && (
        <div className="-mt-2">
          <Button type="button" variant="outline" onClick={() => setAEditar(ativo)} className={cn("min-h-11 rounded-xl", FOCO)}>{t("ativos.campos.editar")}</Button>
        </div>
      )}
      <CaracteristicasDialogo ativo={aEditar} aoFechar={() => setAEditar(null)} />
    </>
  );
}
