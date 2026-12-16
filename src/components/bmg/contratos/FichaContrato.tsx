// BMG-Services (fase 3): a ficha de um contrato numa folha lateral (DocumentSheet, como a ficha da ocorrência): condições, prazos,
// atualizações anuais, avenças (últimas 24) e histórico. As ações (editar, ativar, renovar, denunciar, retirar a denúncia,
// terminar, atualização anual, anular atualização) só aparecem com `pode_editar` e no estado em que o servidor as aceita.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Ban, CalendarPlus, CircleCheck, FileX2, Pencil, RotateCcw, TrendingUp, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DocInfoGrid, DocSection, DocumentSheetContent } from "@/components/inventory/DocumentSheet";
import { useContrato } from "@/hooks/bmg/useContratos";
import type { AtualizacaoContrato } from "@/hooks/bmg/tiposF3";
import { Carregando, ChipEmpresa, EmPreparacao, ErroLeitura, Selo, SeloSoLeitura, Tabela, fData, fDataHora, fEur } from "../pecas";
import { DialogoAnularAtualizacao, DialogoContrato, type AcaoContrato } from "./DialogosContrato";
import { FormContrato } from "./FormContrato";
import {
  ROTULO_CONSUMIVEIS, ROTULO_ESTADO_CONTRATO, ROTULO_EVENTO_CONTRATO, ROTULO_INDICE, ROTULO_PERIODICIDADE, TOM_ESTADO_CONTRATO,
  acoesContrato, fAtualizacao, fPct, fSla, relDias, renovacaoProxima,
} from "./regrasContratos";

const ROTULO_AVENCA = { por_faturar: "Por faturar", faturada: "Faturada", anulada: "Anulada" } as const;
const TOM_AVENCA = { por_faturar: "warn", faturada: "ok", anulada: "neutral" } as const;
const mesAno = (iso: string) => { const m = /^(\d{4})-(\d{2})/.exec(iso); return m ? `${m[2]}/${m[1]}` : iso; };

export function FichaContrato({ id, aoFechar }: { id: string; aoFechar: () => void }) {
  const { detalhe: c, carregando, emPreparacao, erro } = useContrato(id);
  const [acao, setAcao] = useState<AcaoContrato | null>(null);
  const [editar, setEditar] = useState(false);
  const [anular, setAnular] = useState<AtualizacaoContrato | null>(null);
  const pode = c ? acoesContrato(c) : null;

  const botao = (a: AcaoContrato, rotulo: string, Icone: typeof Pencil, variante: "outline" | "default" | "destructive" = "outline") => (
    <Button key={a} type="button" size="sm" variant={variante} className="gap-1.5" onClick={() => setAcao(a)}>
      <Icone className="h-4 w-4" aria-hidden="true" />{rotulo}
    </Button>
  );

  return (
    <>
      <Sheet open onOpenChange={(a) => { if (!a) aoFechar(); }}>
        <DocumentSheetContent
          crumbs={c ? <>Contratos › {c.edificio_nome}</> : "Contratos"}
          title={c ? `${c.numero} · ${c.servico_nome}` : "Contrato"}
          badges={c ? (
            <>
              <Selo tom={TOM_ESTADO_CONTRATO[c.estado_vista] ?? "neutral"}>{ROTULO_ESTADO_CONTRATO[c.estado_vista] ?? c.estado_vista}</Selo>
              <ChipEmpresa nome={c.empresa} />
              {!c.pode_editar ? <SeloSoLeitura empresa={c.empresa} /> : null}
            </>
          ) : null}
          onClose={aoFechar}
          footer={c && pode && (pode.editar || pode.terminar) ? {
            left: (
              <>
                {pode.editar ? <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setEditar(true)}><Pencil className="h-4 w-4" aria-hidden="true" />Editar</Button> : null}
                {pode.terminar ? botao("terminar", "Terminar", FileX2, "destructive") : null}
              </>
            ),
            right: (
              <>
                {pode.ativar ? botao("ativar", "Ativar", CircleCheck, "default") : null}
                {pode.renovar ? botao("renovar", "Renovar", CalendarPlus) : null}
                {pode.atualizar ? botao("atualizar", "Atualização anual", TrendingUp) : null}
                {pode.denunciar ? botao("denunciar", "Denunciar", Ban) : null}
                {pode.retirarDenuncia ? botao("retirar", "Retirar denúncia", Undo2) : null}
              </>
            ),
          } : null}
        >
          {emPreparacao ? <EmPreparacao texto="Os contratos ainda não estão ligados à base de dados desta empresa." />
            : erro ? <ErroLeitura erro={erro} />
            : carregando || !c ? <Carregando texto="A carregar o contrato…" />
            : (
              <>
                <DocInfoGrid className="my-0" items={[
                  { label: "Edifício", value: <Link to={`/edificios/${c.edificio_id}`} className="text-primary underline-offset-2 hover:underline">{c.edificio_nome}</Link> },
                  { label: "Serviço", value: `${c.servico_codigo} · ${c.servico_nome}` },
                  { label: "Valor mensal (sem IVA)", value: <strong>{fEur(c.valor_mensal)}</strong> },
                  Number(c.valor_mensal) !== Number(c.valor_mensal_inicial) ? { label: "Valor inicial", value: fEur(c.valor_mensal_inicial) } : null,
                  { label: "Periodicidade", value: ROTULO_PERIODICIDADE[c.periodicidade] ?? c.periodicidade },
                  { label: "Início", value: fData(c.inicio) },
                  { label: "Duração do ciclo", value: `${c.duracao_meses} meses` },
                  {
                    label: "Renovação", value: (
                      <>{fData(c.renovacao)}{c.estado === "ativo" ? <span className={renovacaoProxima(c.dias_para_renovacao) ? "ml-1 font-medium text-amber-700 dark:text-warning" : "ml-1 text-muted-foreground"}>({relDias(c.dias_para_renovacao)})</span> : null}</>
                    ),
                  },
                  { label: "Renovação automática", value: c.renovacao_automatica ? "Sim" : "Não (termina na data de renovação)" },
                  c.denuncia_ate ? { label: "Denúncia até", value: <>{fData(c.denuncia_ate)} <span className="text-muted-foreground">({c.aviso_denuncia_dias} dias de aviso)</span></> } : null,
                  { label: "SLA (urgente / normal)", value: fSla(c) },
                  { label: "Consumíveis", value: ROTULO_CONSUMIVEIS[c.consumiveis_modo] ?? c.consumiveis_modo },
                  { label: "Atualização anual", value: fAtualizacao(c) },
                  c.ativado_em ? { label: "Ativo desde", value: fData(c.ativado_em) } : null,
                  c.denunciado_em ? { label: "Denunciado", value: `${fData(c.denunciado_em)} pelo ${c.denuncia_por === "bmg" ? "BMG-Services" : "cliente"}${c.denuncia_motivo ? ` · ${c.denuncia_motivo}` : ""}` } : null,
                  c.fim_em ? { label: c.estado === "terminado" ? "Terminou a" : "Termina a", value: fData(c.fim_em) } : null,
                  c.terminado_motivo ? { label: "Motivo do fim", value: c.terminado_motivo } : null,
                  { label: "Origem", value: c.origem === "lead_ganha" ? "Lead ganha" : "Manual" },
                  c.notas ? { label: "Notas", value: <span className="whitespace-pre-line">{c.notas}</span>, wide: true } : null,
                ]} />

                <DocSection title="Atualizações anuais">
                  {c.atualizacoes?.length ? (
                    <Tabela>
                      <Table aria-label="Atualizações anuais">
                        <TableHeader><TableRow><TableHead>Efeito</TableHead><TableHead>Índice</TableHead><TableHead className="text-right">Valor</TableHead><TableHead>Comunicada</TableHead><TableHead /></TableRow></TableHeader>
                        <TableBody>
                          {c.atualizacoes.map((a) => (
                            <TableRow key={a.id} className={a.anulada_em ? "text-muted-foreground line-through" : undefined}>
                              <TableCell>{fData(a.data_efeito)}</TableCell>
                              <TableCell>{ROTULO_INDICE[a.indice] ?? a.indice} · {fPct(a.pct)}</TableCell>
                              <TableCell className="whitespace-nowrap text-right tabular-nums">{fEur(a.valor_anterior)} → {fEur(a.valor_novo)}</TableCell>
                              <TableCell>{fData(a.comunicada_em)}{a.comunicada_ref ? ` · ${a.comunicada_ref}` : ""}</TableCell>
                              <TableCell className="text-right">
                                {a.anulada_em ? <span className="no-underline">Anulada</span>
                                  : c.pode_editar ? <Button type="button" size="sm" variant="ghost" className="gap-1.5" onClick={() => setAnular(a)}><RotateCcw className="h-4 w-4" aria-hidden="true" />Anular</Button> : null}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </Tabela>
                  ) : <p className="text-sm text-muted-foreground">Ainda sem atualizações.</p>}
                </DocSection>

                <DocSection title="Avenças">
                  {c.avencas?.length ? (
                    <Tabela>
                      <Table aria-label="Avenças do contrato">
                        <TableHeader><TableRow><TableHead>Mês</TableHead><TableHead className="text-right">Valor</TableHead><TableHead>Estado</TableHead></TableRow></TableHeader>
                        <TableBody>
                          {c.avencas.map((a) => (
                            <TableRow key={a.id}>
                              <TableCell>{mesAno(a.mes)}{a.meses > 1 ? ` (${a.meses} meses)` : ""}</TableCell>
                              <TableCell className="text-right tabular-nums">{fEur(a.valor)}</TableCell>
                              <TableCell><Selo tom={TOM_AVENCA[a.estado]}>{ROTULO_AVENCA[a.estado]}{a.fatura_numero ? ` · ${a.fatura_numero}` : ""}</Selo></TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </Tabela>
                  ) : <p className="text-sm text-muted-foreground">Ainda sem avenças geradas.</p>}
                </DocSection>

                <DocSection title="Histórico">
                  {c.eventos?.length ? (
                    <ol className="space-y-2">
                      {c.eventos.map((e, i) => (
                        <li key={`${e.em}-${i}`} className="rounded-xl border bg-card px-3 py-2 text-sm shadow-sm">
                          <span className="font-semibold">{ROTULO_EVENTO_CONTRATO[e.tipo] ?? e.tipo}</span>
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
      {c && acao ? <DialogoContrato acao={acao} c={c} aoFechar={() => setAcao(null)} /> : null}
      {c && editar ? <FormContrato contrato={c} aoFechar={() => setEditar(false)} /> : null}
      {anular ? <DialogoAnularAtualizacao a={anular} aoFechar={() => setAnular(null)} /> : null}
    </>
  );
}
