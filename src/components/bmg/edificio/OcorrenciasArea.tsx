// BMG-Services (21/12): as ocorrências dentro dos separadores Manutenção e Limpeza da ficha do edifício, para quem gere uma área
// não ter de saltar para o separador Ocorrências. Só lê o que a ficha (bmg_ler_edificio) já traz em `ocorrencias` — as mesmas que o
// separador Ocorrências mostra (o servidor já filtra pelo que a sessão pode ver). Clicar abre o detalhe existente (FichaOcorrencia).
//  - Manutenção: as por resolver ligadas a um equipamento + as das categorias técnicas (canalização, elétrica, elevador, AVAC,
//    serralharia — CHECK bmg_ocorrencias_categoria_check);
//  - Limpeza: as por resolver da categoria «limpeza»;
//  - o distintivo do cartão do equipamento: «1 aberta · alta».
import type { CSSProperties, MouseEvent } from "react";
import { Eye, Pencil, TriangleAlert } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  ROTULO_PRIORIDADE, type CategoriaOcorrencia, type FichaEdificio, type OcorrenciaResumo, type Prioridade,
} from "@/hooks/bmg/tipos";
import { cn } from "@/lib/utils";
import { SeloEstadoOc } from "../ocorrencias/EstadoEmLinha";
import { soLeitura } from "../ocorrencias/regras";
import { Avatar, Seccao, SeloPrioridade, SeloSla, SeloSoLeitura, Tabela, fEur } from "../pecas";
import { porResolver } from "./regrasFicha";

/** As categorias da manutenção (técnicas). «limpeza» é da Limpeza; «segurança» e «outro» só entram com equipamento. */
export const CATEGORIAS_MANUTENCAO: readonly CategoriaOcorrencia[] = ["canalizacao", "eletrica", "elevador", "avac", "serralharia"];
export const CATEGORIA_LIMPEZA: CategoriaOcorrencia = "limpeza";

const aberta = (o: Pick<OcorrenciaResumo, "estado">) => o.estado !== "resolvida";

/** As por resolver da manutenção: ligadas a um equipamento do edifício ou de categoria técnica (ordem de porResolver). */
export function ocorrenciasManutencao(f: Pick<FichaEdificio, "ocorrencias" | "equipamentos">): OcorrenciaResumo[] {
  const eqs = new Set((f.equipamentos ?? []).map((q) => q.id));
  return porResolver((f.ocorrencias ?? []).filter((o) =>
    (o.equipamento_id && eqs.has(o.equipamento_id)) || (o.categoria && CATEGORIAS_MANUTENCAO.includes(o.categoria))));
}

/** As por resolver da limpeza (categoria «limpeza»). */
export function ocorrenciasLimpeza(f: Pick<FichaEdificio, "ocorrencias">): OcorrenciaResumo[] {
  return porResolver((f.ocorrencias ?? []).filter((o) => o.categoria === CATEGORIA_LIMPEZA));
}

/** As ocorrências de um equipamento: por resolver (pela prioridade) e as anteriores (resolvidas, a mais recente primeiro). */
export function ocorrenciasDoEquipamento(l: readonly OcorrenciaResumo[] | null | undefined, equipamentoId: string): { abertas: OcorrenciaResumo[]; anteriores: OcorrenciaResumo[] } {
  const doEq = (l ?? []).filter((o) => o.equipamento_id === equipamentoId);
  return {
    abertas: porResolver(doEq),
    anteriores: doEq.filter((o) => !aberta(o))
      .sort((a, b) => String(b.resolvida_em ?? b.criada_em).localeCompare(String(a.resolvida_em ?? a.criada_em))),
  };
}

const PESO: Record<Prioridade, number> = { alta: 0, media: 1, baixa: 2 };

/** A prioridade mais alta de uma lista (null se vazia). */
export function maiorPrioridade(l: readonly Pick<OcorrenciaResumo, "prioridade">[]): Prioridade | null {
  let p: Prioridade | null = null;
  for (const o of l) if (p === null || (PESO[o.prioridade] ?? 3) < (PESO[p] ?? 3)) p = o.prioridade;
  return p;
}

/** «1 aberta · alta», «3 abertas · média»; vazio sem abertas. */
export function textoAbertas(l: readonly Pick<OcorrenciaResumo, "prioridade" | "estado">[]): string {
  const ab = l.filter(aberta);
  if (!ab.length) return "";
  const p = maiorPrioridade(ab);
  return `${ab.length} ${ab.length === 1 ? "aberta" : "abertas"}${p ? ` · ${(ROTULO_PRIORIDADE[p] ?? p).toLowerCase()}` : ""}`;
}

/** O distintivo do cartão do equipamento (botão próprio, fora do cartão): abre a ocorrência (uma) ou a ficha do equipamento (várias). */
export function DistintivoOcorrencias({ abertas, nome, aoAbrir }: { abertas: readonly OcorrenciaResumo[]; nome: string; aoAbrir: () => void }) {
  const texto = textoAbertas(abertas);
  if (!texto) return null;
  const p = maiorPrioridade(abertas);
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); aoAbrir(); }} data-testid="bmg-eq-ocorrencias"
      className={cn("bmg-chip mt-1.5 ml-1 cursor-pointer transition-opacity hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4462ff]", p ? `p-${p}` : "")}
      aria-label={`${nome}: ${texto.replace("·", "— prioridade")}. ${abertas.length === 1 ? "Abrir a ocorrência" : "Ver as ocorrências do equipamento"}`}>
      <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />{texto}
    </button>
  );
}

/** Cliques em botões/ligações dentro da linha não a abrem (como ListaOcorrencias). */
const deControlo = (e: MouseEvent) => !!(e.target as HTMLElement).closest?.("a,button,select,input,label");

/** A tabela curta das ocorrências por resolver de uma área (Manutenção ou Limpeza). */
export function SeccaoOcorrenciasArea({ titulo, itens, vazio, aoAbrir, testId }: {
  titulo: string;
  itens: readonly OcorrenciaResumo[];
  vazio: string;
  aoAbrir: (id: string) => void;
  testId?: string;
}) {
  return (
    <Seccao titulo={titulo} texto={itens.length ? `${itens.length} por resolver · prazo de resposta pelo SLA do contrato` : undefined}>
      <div data-testid={testId}>
        {!itens.length ? <p className="rounded-xl border border-dashed px-3.5 py-3 text-sm text-muted-foreground">{vazio}</p> : (
          <Tabela>
            <Table>
              <TableHeader><TableRow>
                <TableHead>Ocorrência</TableHead><TableHead>Equipamento / espaço</TableHead><TableHead>Estado</TableHead><TableHead>Prioridade</TableHead>
                <TableHead>Prazo SLA</TableHead><TableHead>Responsável</TableHead><TableHead>Fora de contrato</TableHead><TableHead><span className="sr-only">Abrir</span></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {itens.map((o, i) => {
                  const ver = soLeitura(o);
                  const I = ver ? Eye : Pencil;
                  return (
                    <TableRow key={o.id} data-testid="bmg-linha-oc-area" className="bmg-cascata cursor-pointer" style={{ "--i": Math.min(i, 12) } as CSSProperties}
                      onClick={(e) => { if (!deControlo(e)) aoAbrir(o.id); }}>
                      <TableCell className="min-w-[200px]">
                        <span className="flex flex-wrap items-center gap-1.5">
                          {o.numero ? <span className="font-mono text-xs text-muted-foreground">{o.numero}</span> : null}
                          <strong className="font-semibold">{o.titulo}</strong>
                          {ver ? <SeloSoLeitura empresa={o.empresa} /> : null}
                        </span>
                      </TableCell>
                      <TableCell>
                        {o.equipamento_nome ?? "—"}
                        <span className="block text-xs text-muted-foreground">{o.espaco_nome ?? "Sem espaço"}</span>
                      </TableCell>
                      <TableCell><SeloEstadoOc e={o.estado} /></TableCell>
                      <TableCell><SeloPrioridade p={o.prioridade} /></TableCell>
                      <TableCell><SeloSla o={o} /></TableCell>
                      <TableCell>
                        {o.responsavel_nome
                          ? <span className="inline-flex items-center gap-2 whitespace-nowrap"><Avatar nome={o.responsavel_nome} empresa={o.empresa} tamanho={28} />{o.responsavel_nome}</span>
                          : <span className="text-muted-foreground">Por atribuir</span>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{o.fora_contrato ? `Sim · ${o.orcamento_extra ? fEur(o.orcamento_extra) : "por orçamentar"}` : "Não"}</TableCell>
                      <TableCell className="text-right">
                        <button type="button" onClick={() => aoAbrir(o.id)}
                          className="inline-grid h-9 w-9 place-items-center rounded-full border border-border bg-card text-foreground transition-colors hover:bg-muted"
                          aria-label={`${ver ? "Ver" : "Abrir"} ocorrência ${o.numero ? `${o.numero} ` : ""}${o.titulo}`}>
                          <I className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Tabela>
        )}
      </div>
    </Seccao>
  );
}
