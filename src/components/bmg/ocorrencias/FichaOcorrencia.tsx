// BMG-Services (fase 1): o detalhe de uma ocorrência numa folha lateral (DocumentSheet do Inventário real, como a ficha da viatura):
// dados, estado (Iniciar / Resolver / Reabrir com o porquê quando não pode), o fluxo da corretiva, o material e a linha do tempo.
// Ocorrências de outras empresas abrem só para leitura (sem pode_editar nem pode_executar), com o selo «só leitura». O técnico
// (pode_executar sem pode_editar) só executa: Iniciar / Concluir, notas e material; reabrir, editar e estimativas são do responsável.
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { CircleCheck, Pencil, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { DocInfoGrid, DocSection, DocumentSheetContent } from "@/components/inventory/DocumentSheet";
import { useMudarEstadoOcorrencia, useNotaOcorrencia, useOcorrencia } from "@/hooks/bmg/useOcorrencias";
import { ROTULO_ORIGEM, ROTULO_TIPO_OCORRENCIA, type EstadoOcorrencia, type OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { Carregando, ChipEmpresa, EmPreparacao, ErroLeitura, SeloEstadoOcorrencia, SeloPrioridade, SeloSoLeitura, fDataHora, fEur } from "../pecas";
import { AnelSla } from "./AnelSla";
import { BotaoPorta, EstimativaCorretiva } from "./EstimativaCorretiva";
import { FormOcorrencia } from "./FormOcorrencia";
import { MaterialOcorrencia } from "./MaterialOcorrencia";
import { SO_EXECUCAO, podeExecutarOc, podeMudarPara, podeNota, soLeitura } from "./regras";

const TIPO_EVENTO: Record<string, string> = {
  criada: "Registada", editada: "Alterada", estado: "Estado", estimativa: "Estimativa", aprovacao: "Decisão do cliente", material: "Material", nota: "Nota",
};

/** Os botões de estado: avançar (Iniciar / Concluir) com pode_executar; Reabrir só com pode_editar (o técnico não o vê). */
export function AcoesEstado({ o }: { o: OcorrenciaResumo }) {
  const mudar = useMudarEstadoOcorrencia();
  const ir = (estado: EstadoOcorrencia) => mudar.mutate({ id: o.id, estado });
  if (o.estado === "resolvida") {
    return o.pode_editar ? <BotaoPorta porta={podeMudarPara(o, "aberta")} icone={RotateCcw} aoClicar={() => ir("aberta")}>Reabrir</BotaoPorta> : null;
  }
  return (
    <>
      {o.estado === "aberta" ? <BotaoPorta porta={podeMudarPara(o, "em_curso")} icone={Play} aoClicar={() => ir("em_curso")}>Iniciar</BotaoPorta> : null}
      <BotaoPorta porta={podeMudarPara(o, "resolvida")} variant="default" icone={CircleCheck} aoClicar={() => ir("resolvida")}>Concluir</BotaoPorta>
    </>
  );
}

export function FichaOcorrencia({ id, verCustos, aoFechar }: { id: string; verCustos: boolean; aoFechar: () => void }) {
  const { detalhe, carregando, emPreparacao, erro } = useOcorrencia(id);
  const [editar, setEditar] = useState(false);
  const [nota, setNota] = useState("");
  const acrescentarNota = useNotaOcorrencia();
  const idNota = useId();
  const o = detalhe?.ocorrencia;
  return (
    <>
      <Sheet open onOpenChange={(a) => { if (!a) aoFechar(); }}>
        <DocumentSheetContent
          crumbs={o ? <>Ocorrências › {o.edificio_nome}</> : "Ocorrências"}
          title={o ? `${o.numero ? `${o.numero} · ` : ""}${o.titulo}` : "Ocorrência"}
          badges={o ? (
            <>
              <SeloEstadoOcorrencia e={o.estado} /><SeloPrioridade p={o.prioridade} /><ChipEmpresa nome={o.empresa} />
              {soLeitura(o) ? <SeloSoLeitura empresa={o.empresa} /> : null}
            </>
          ) : null}
          onClose={aoFechar}
          footer={o ? {
            left: <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setEditar(true)}><Pencil className="h-4 w-4" aria-hidden="true" />{o.pode_editar ? "Editar" : "Ver dados"}</Button>,
            right: <AcoesEstado o={o} />,
          } : null}
        >
          {emPreparacao ? <EmPreparacao /> : erro ? <ErroLeitura erro={erro} /> : carregando || !o || !detalhe ? <Carregando texto="A carregar a ocorrência…" /> : (
            <>
              <DocInfoGrid className="my-0" items={[
                { label: "Edifício", value: <Link to={`/edificios/${o.edificio_id}`} className="text-primary underline-offset-2 hover:underline">{o.edificio_nome}</Link> },
                { label: "Espaço", value: o.espaco_nome ?? "Sem espaço" },
                { label: "Equipamento", value: o.equipamento_nome ?? "—" },
                { label: "Tipo", value: ROTULO_TIPO_OCORRENCIA[o.tipo] ?? o.tipo },
                { label: "Responsável", value: o.responsavel_nome ?? "Por atribuir" },
                { label: "Origem", value: o.origem ? ROTULO_ORIGEM[o.origem] : "—" },
                { label: "Registada", value: fDataHora(o.criada_em) },
                { label: "SLA", value: <AnelSla o={o} tamanho={28} /> },
                o.fora_contrato ? { label: "Extra fora do contrato", value: o.orcamento_extra ? fEur(o.orcamento_extra) : "Por orçamentar" } : null,
                o.descricao ? { label: "Descrição", value: <span className="whitespace-pre-line">{o.descricao}</span>, wide: true } : null,
              ]} />
              {!o.pode_editar && podeExecutarOc(o) ? <p className="rounded-md border bg-muted/50 px-3 py-2 text-sm">{SO_EXECUCAO}</p> : null}
              {podeNota(o).ok ? (
                <form className="space-y-1.5" onSubmit={(e) => {
                  e.preventDefault();
                  const t = nota.trim();
                  if (t) acrescentarNota.mutate({ id: o.id, texto: t }, { onSuccess: () => setNota("") });
                }}>
                  <label htmlFor={idNota} className="text-sm font-medium">Nota</label>
                  <Textarea id={idNota} rows={2} maxLength={2000} value={nota} onChange={(e) => setNota(e.target.value)}
                    placeholder="O que foi feito, o que falta, o que se encontrou. Fica na linha do tempo." />
                  <Button type="submit" size="sm" variant="outline" disabled={!nota.trim() || acrescentarNota.isPending}>
                    {acrescentarNota.isPending ? "A gravar…" : "Acrescentar nota"}
                  </Button>
                </form>
              ) : null}
              {o.tipo === "corretiva" ? (
                <DocSection title="Corretiva: estimativa, aprovação e execução">
                  <EstimativaCorretiva o={o} estimativas={detalhe.estimativas ?? []} />
                </DocSection>
              ) : null}
              <DocSection title="Material">
                <MaterialOcorrencia o={o} material={detalhe.material ?? []} verCustos={verCustos} />
              </DocSection>
              <DocSection title="Linha do tempo">
                {detalhe.eventos?.length ? (
                  <ol className="space-y-2 border-l pl-4">
                    {detalhe.eventos.map((e) => (
                      <li key={e.id} className="text-sm">
                        <span className="font-medium">{TIPO_EVENTO[e.tipo] ?? e.tipo}</span>
                        {e.texto ? <span className="text-muted-foreground"> · {e.texto}</span> : null}
                        <span className="block text-xs text-muted-foreground">{fDataHora(e.em)}{e.por_nome ? ` · ${e.por_nome}` : ""}</span>
                      </li>
                    ))}
                  </ol>
                ) : <p className="text-sm text-muted-foreground">Sem registos.</p>}
              </DocSection>
            </>
          )}
        </DocumentSheetContent>
      </Sheet>
      {editar && o ? <FormOcorrencia ocorrencia={o} aoFechar={() => setEditar(false)} /> : null}
    </>
  );
}
