// BMG-Services (fase 1): o detalhe de uma ocorrência numa folha lateral (DocumentSheet do Inventário real, como a ficha da viatura):
// dados, estado (Iniciar / Resolver / Reabrir com o porquê quando não pode), o fluxo da corretiva, o material e a linha do tempo.
// Ocorrências de outras empresas abrem só para leitura (sem pode_editar nem pode_executar), com o selo «só leitura». O técnico
// (pode_executar sem pode_editar) só executa: Iniciar / Concluir, notas e material; reabrir, editar e estimativas são do responsável.
// Visual do tema v2 (protótipo): selos de estado, prioridade, empresa e SLA; o cartão do SLA com o anel; o responsável com avatar;
// a linha do tempo com pontos e as iniciais de quem registou.
// 20270166300000: categoria, impacto, deteção, quem reportou (o contacto só quando o servidor o manda: executar/editar), acesso e
// a galeria das fotografias (URL assinado; ver em grande; remover com pode_apagar; carregar com pode_executar).
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { CircleCheck, Pencil, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { DocInfoGrid, DocSection, DocumentSheetContent } from "@/components/inventory/DocumentSheet";
import { useMudarEstadoOcorrencia, useNotaOcorrencia, useOcorrencia } from "@/hooks/bmg/useOcorrencias";
import {
  ROTULO_ACESSO, ROTULO_CATEGORIA, ROTULO_ORIGEM, ROTULO_TIPO_OCORRENCIA, type EstadoOcorrencia, type OcorrenciaResumo,
} from "@/hooks/bmg/tipos";
import { Avatar, Carregando, ChipEmpresa, EmPreparacao, ErroLeitura, SeloPrioridade, SeloSla, SeloSoLeitura, fDataHora, fEur } from "../pecas";
import { AnelSla } from "./AnelSla";
import { SeloEstadoOc } from "./EstadoEmLinha";
import { BotaoPorta, EstimativaCorretiva } from "./EstimativaCorretiva";
import { FormOcorrencia } from "./FormOcorrencia";
import { FotosOcorrencia, type FotoEmFila } from "./FotosOcorrencia";
import { SelosImpacto } from "./form/CamposDetalhe";
import { MaterialOcorrencia } from "./MaterialOcorrencia";
import { AcoesValidacaoOcorrencia } from "../validacao/AcoesValidacaoOcorrencia";
import { SeloEmVerificacao, emVerificacao } from "../validacao/SeloValidacao";
import { SO_EXECUCAO, podeExecutarOc, podeMudarPara, podeNota, soLeitura } from "./regras";

const TIPO_EVENTO: Record<string, string> = {
  criada: "Registada", editada: "Alterada", estado: "Estado", estimativa: "Estimativa", aprovacao: "Decisão do cliente", material: "Material", nota: "Nota",
};
/** A cor do ponto de cada evento na linha do tempo (decorativa: o tipo está escrito ao lado). */
const COR_EVENTO: Record<string, string> = {
  criada: "bg-[#4462ff]", estado: "bg-[hsl(152_60%_36%)]", estimativa: "bg-[#c99a4a]", aprovacao: "bg-[#c99a4a]", material: "bg-[#8c9dff]",
};

/** O cartão do SLA (o anel da linha do tempo do protótipo): anel, selo e o prazo do contrato. */
function CartaoSla({ o }: { o: OcorrenciaResumo }) {
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-2xl border bg-card px-4 py-3 shadow-sm">
      <AnelSla o={o} tamanho={54} comTexto={false} />
      <div className="min-w-0 space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Prazo de resposta</p>
        <SeloSla o={o} />
        <p className="text-xs text-muted-foreground">
          {o.sla_horas && o.sla_limite
            ? `SLA de ${o.sla_horas} h do contrato · ${o.estado === "resolvida" ? "limite era" : "limite"} ${fDataHora(o.sla_limite)}`
            : "Sem SLA no contrato desta empresa."}
          {o.estado === "resolvida" && o.resolvida_em ? ` · resolvida ${fDataHora(o.resolvida_em)}` : ""}
        </p>
      </div>
    </div>
  );
}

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
  const [fila, setFila] = useState<FotoEmFila[]>([]);
  const o = detalhe?.ocorrencia;
  const fotos = detalhe?.fotos ?? [];
  const reportou = o ? [o.reportado_por_nome, o.reportado_por_fracao].filter(Boolean).join(" · ") : "";
  return (
    <>
      <Sheet open onOpenChange={(a) => { if (!a) aoFechar(); }}>
        <DocumentSheetContent
          crumbs={o ? <>Ocorrências › {o.edificio_nome}</> : "Ocorrências"}
          title={o ? `${o.numero ? `${o.numero} · ` : ""}${o.titulo}` : "Ocorrência"}
          badges={o ? (
            <>
              <SeloEstadoOc e={o.estado} />{emVerificacao(o) ? <SeloEmVerificacao /> : null}<SeloPrioridade p={o.prioridade} /><ChipEmpresa nome={o.empresa} /><SeloSla o={o} />
              {soLeitura(o) ? <SeloSoLeitura empresa={o.empresa} /> : null}
            </>
          ) : null}
          onClose={aoFechar}
          footer={o ? {
            left: <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setEditar(true)}><Pencil className="h-4 w-4" aria-hidden="true" />{o.pode_editar ? "Editar" : "Ver dados"}</Button>,
            right: <><AcoesValidacaoOcorrencia o={o} /><AcoesEstado o={o} /></>,
          } : null}
        >
          {emPreparacao ? <EmPreparacao /> : erro ? <ErroLeitura erro={erro} /> : carregando || !o || !detalhe ? <Carregando texto="A carregar a ocorrência…" /> : (
            <>
              <CartaoSla o={o} />
              <DocInfoGrid className="my-0" items={[
                { label: "Edifício", value: <Link to={`/edificios/${o.edificio_id}`} className="text-primary underline-offset-2 hover:underline">{o.edificio_nome}</Link> },
                { label: "Espaço", value: o.espaco_nome ?? "Sem espaço" },
                { label: "Equipamento", value: o.equipamento_nome ?? "—" },
                { label: "Tipo", value: ROTULO_TIPO_OCORRENCIA[o.tipo] ?? o.tipo },
                { label: "Categoria", value: o.categoria ? ROTULO_CATEGORIA[o.categoria] ?? o.categoria : "—" },
                { label: "Responsável", value: o.responsavel_nome
                  ? <span className="inline-flex items-center gap-2"><Avatar nome={o.responsavel_nome} empresa={o.empresa} tamanho={26} />{o.responsavel_nome}</span>
                  : "Por atribuir" },
                { label: "Origem", value: o.origem ? ROTULO_ORIGEM[o.origem] : "—" },
                { label: "Registada", value: fDataHora(o.criada_em) },
                o.detetada_em ? { label: "Detetada", value: fDataHora(o.detetada_em) } : null,
                { label: "Impacto", value: <SelosImpacto i={o} vazio="Sem impacto assinalado" /> },
                reportou ? { label: "Reportado por", value: reportou } : null,
                o.reportado_por_contacto ? { label: "Contacto de quem reportou", value: o.reportado_por_contacto } : null,
                o.acesso || o.acesso_notas ? {
                  label: "Acesso ao local", wide: !!o.acesso_notas,
                  value: <>{o.acesso ? ROTULO_ACESSO[o.acesso] ?? o.acesso : null}{o.acesso && o.acesso_notas ? " · " : null}{o.acesso_notas ? <span className="whitespace-pre-line">{o.acesso_notas}</span> : null}</>,
                } : null,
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
              <DocSection title={fotos.length ? `Fotografias (${fotos.length})` : "Fotografias"}>
                <FotosOcorrencia fotos={fotos} fila={fila} aoMudarFila={setFila} podeCarregar={podeExecutarOc(o)} ocorrenciaId={o.id}
                  prefixo={detalhe.fotos_prefixo} />
              </DocSection>
              <DocSection title="Material">
                <MaterialOcorrencia o={o} material={detalhe.material ?? []} verCustos={verCustos} />
              </DocSection>
              <DocSection title="Linha do tempo">
                {detalhe.eventos?.length ? (
                  <ol className="relative space-y-3 pl-6 before:absolute before:bottom-2 before:left-[7px] before:top-2 before:w-0.5 before:rounded before:bg-gradient-to-b before:from-border before:to-transparent">
                    {detalhe.eventos.map((e) => (
                      <li key={e.id} className="relative text-sm">
                        <span aria-hidden="true" className={`absolute -left-6 top-3 h-4 w-4 rounded-full border-[3px] border-card ring-2 ring-border ${COR_EVENTO[e.tipo] ?? "bg-muted-foreground"}`} />
                        <div className="flex items-start gap-3 rounded-xl border bg-card px-3 py-2 shadow-sm">
                          <div className="min-w-0 flex-1">
                            <span className="font-semibold">{TIPO_EVENTO[e.tipo] ?? e.tipo}</span>
                            {e.texto ? <span className="whitespace-pre-line text-muted-foreground"> · {e.texto}</span> : null}
                            <span className="block text-xs text-muted-foreground">{fDataHora(e.em)}{e.por_nome ? ` · ${e.por_nome}` : ""}</span>
                          </div>
                          {e.por_nome ? <Avatar nome={e.por_nome} tamanho={26} /> : null}
                        </div>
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
