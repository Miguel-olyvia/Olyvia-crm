// BMG-Services (fase 3): a ficha de uma fatura registada (bmg_ler_fatura): número do software certificado, datas, valores, o que
// cobre (avenças e extras) e os pagamentos. Com `pode_editar`: «Registar pagamento» (nunca acima do valor em dívida), anular um
// pagamento (anulam-se, nunca se apagam) e anular o registo da fatura (só sem pagamentos; os itens voltam a «por faturar»).
import { useState } from "react";
import { Link } from "react-router-dom";
import { Ban, HandCoins, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/frota/campos";
import { DocInfoGrid, DocSection, DocumentSheetContent } from "@/components/inventory/DocumentSheet";
import { useAnularCobranca, useAnularFatura, useFatura, useRegistarCobranca } from "@/hooks/bmg/useFaturacao";
import type { CobrancaFatura, DetalheFatura, MeioPagamento } from "@/hooks/bmg/tiposF3";
import { Carregando, ChipEmpresa, EmPreparacao, ErroLeitura, Selo, SeloSoLeitura, Tabela, fData, fEur } from "../pecas";
import { DialogoAcao } from "../contratos/DialogoAcao";
import { hojeIso } from "../contratos/regrasContratos";
import { ROTULO_COBRANCA, ROTULO_MEIO, ROTULO_TIPO_FATURA, TOM_COBRANCA, fMesCurto } from "./regrasFaturacao";

function DialogoPagamento({ f, aoFechar }: { f: DetalheFatura; aoFechar: () => void }) {
  const registar = useRegistarCobranca();
  const [data, setData] = useState(hojeIso());
  const [valor, setValor] = useState(String(f.em_divida));
  const [meio, setMeio] = useState<MeioPagamento>("transferencia");
  const [ref, setRef] = useState("");
  const [notas, setNotas] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  return (
    <DialogoAcao titulo="Registar pagamento" acao="Registar pagamento" ocupado={registar.isPending} aoFechar={aoFechar}
      descricao={<p>{f.numero} · {f.edificio_nome}. Em dívida: <strong>{fEur(f.em_divida)}</strong>.</p>}
      aoConfirmar={() => {
        const e: Record<string, string> = {};
        const v = Number(valor.replace(",", "."));
        if (!Number.isFinite(v) || v <= 0) e.valor = "O valor tem de ser positivo.";
        else if (v > Number(f.em_divida) + 0.001) e.valor = `Não pode passar do valor em dívida (${fEur(f.em_divida)}).`;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || data > hojeIso()) e.data = "A data não pode ser futura.";
        setErros(e);
        if (Object.keys(e).length) throw new Error("validação");
        return registar.mutateAsync({ fatura_id: f.id, data, valor: Math.round(v * 100) / 100, meio, referencia: ref.trim() || null, notas: notas.trim() || null });
      }}>
      <Campo rotulo="Data do recebimento" erro={erros.data}>{(p) => <Input {...p} type="date" max={hojeIso()} value={data} onChange={(e) => setData(e.target.value)} />}</Campo>
      <Campo rotulo="Valor (€)" erro={erros.valor}>{(p) => <Input {...p} type="number" inputMode="decimal" min={0} step="0.01" value={valor} onChange={(e) => setValor(e.target.value)} />}</Campo>
      <Campo rotulo="Meio">
        {(p) => <NativeSelect {...p} value={meio} onValueChange={(v) => setMeio(v as MeioPagamento)}
          options={(Object.keys(ROTULO_MEIO) as MeioPagamento[]).map((k) => ({ value: k, label: ROTULO_MEIO[k] }))} />}
      </Campo>
      <Campo rotulo="Referência (opcional)">{(p) => <Input {...p} maxLength={120} value={ref} onChange={(e) => setRef(e.target.value)} />}</Campo>
      <Campo rotulo="Notas (opcional)" largo>{(p) => <Textarea {...p} rows={2} maxLength={2000} value={notas} onChange={(e) => setNotas(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

/** Pede o motivo e confirma uma anulação (fatura ou pagamento). */
export function DialogoAnular({ titulo, texto, acao, ocupado, aoFechar, aoAnular }: {
  titulo: string; texto: string; acao: string; ocupado: boolean; aoFechar: () => void; aoAnular: (motivo: string) => Promise<unknown>;
}) {
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string>();
  return (
    <DialogoAcao destrutiva titulo={titulo} acao={acao} ocupado={ocupado} aoFechar={aoFechar} descricao={<p>{texto}</p>}
      aoConfirmar={() => {
        if (!motivo.trim()) { setErro("O motivo é obrigatório."); throw new Error("validação"); }
        return aoAnular(motivo.trim());
      }}>
      <Campo rotulo="Motivo" erro={erro} largo>{(p) => <Textarea {...p} rows={2} maxLength={2000} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}</Campo>
    </DialogoAcao>
  );
}

export function FichaFatura({ id, aoFechar, verOcorrencias }: { id: string; aoFechar: () => void; verOcorrencias: boolean }) {
  const { detalhe: f, carregando, emPreparacao, erro } = useFatura(id);
  const [pagar, setPagar] = useState(false);
  const [anularFatura, setAnularFatura] = useState(false);
  const [anularCob, setAnularCob] = useState<CobrancaFatura | null>(null);
  const anularF = useAnularFatura();
  const anularC = useAnularCobranca();
  const registada = f?.estado === "registada";
  const ativas = f?.cobrancas?.filter((c) => !c.anulada_em) ?? [];

  return (
    <>
      <Sheet open onOpenChange={(a) => { if (!a) aoFechar(); }}>
        <DocumentSheetContent
          crumbs={f ? <>Faturação › {f.edificio_nome}</> : "Faturação"}
          title={f ? `Fatura ${f.numero}` : "Fatura"}
          badges={f ? (
            <>
              <Selo tom={TOM_COBRANCA[f.estado_cobranca] ?? "neutral"}>{ROTULO_COBRANCA[f.estado_cobranca] ?? f.estado_cobranca}</Selo>
              <ChipEmpresa nome={f.empresa} />
              {!f.pode_editar ? <SeloSoLeitura empresa={f.empresa} /> : null}
            </>
          ) : null}
          onClose={aoFechar}
          footer={f && f.pode_editar && registada ? {
            left: (
              <Button type="button" size="sm" variant="destructive" className="gap-1.5" onClick={() => setAnularFatura(true)}
                disabled={ativas.length > 0} title={ativas.length ? "Anule primeiro os pagamentos registados." : undefined}>
                <Ban className="h-4 w-4" aria-hidden="true" />Anular registo
              </Button>
            ),
            right: Number(f.em_divida) > 0 ? (
              <Button type="button" size="sm" className="gap-1.5" onClick={() => setPagar(true)}><HandCoins className="h-4 w-4" aria-hidden="true" />Registar pagamento</Button>
            ) : null,
          } : null}
        >
          {emPreparacao ? <EmPreparacao texto="A faturação ainda não está ligada à base de dados desta empresa." />
            : erro ? <ErroLeitura erro={erro} />
            : carregando || !f ? <Carregando texto="A carregar a fatura…" />
            : (
              <>
                {f.pode_editar && registada && ativas.length ? (
                  <p className="text-xs text-muted-foreground">Para anular o registo da fatura, anule primeiro os pagamentos.</p>
                ) : null}
                <DocInfoGrid className="my-0" items={[
                  { label: "Edifício", value: <Link to={`/edificios/${f.edificio_id}`} className="text-primary underline-offset-2 hover:underline">{f.edificio_nome}</Link> },
                  { label: "Tipo", value: ROTULO_TIPO_FATURA[f.tipo] ?? f.tipo },
                  f.meses?.length ? { label: "Mês", value: f.meses.map(fMesCurto).join(", ") } : null,
                  { label: "Emissão", value: fData(f.data_emissao) },
                  { label: "Vencimento", value: fData(f.data_vencimento) },
                  { label: "Sem IVA (itens)", value: fEur(f.valor_sem_iva) },
                  { label: "Total com IVA", value: <strong>{fEur(f.valor_total)}</strong> },
                  { label: "Cobrado", value: fEur(f.cobrado) },
                  { label: "Em dívida", value: fEur(f.em_divida) },
                  f.created_by_nome ? { label: "Registada por", value: f.created_by_nome } : null,
                  f.anulada_em ? { label: "Anulada", value: `${fData(f.anulada_em)}${f.anulada_motivo ? ` · ${f.anulada_motivo}` : ""}`, wide: true } : null,
                  f.notas ? { label: "Notas", value: <span className="whitespace-pre-line">{f.notas}</span>, wide: true } : null,
                ]} />

                <DocSection title="O que inclui">
                  {f.avencas?.length || f.extras?.length ? (
                    <ul className="space-y-1 text-sm">
                      {f.avencas.map((a) => (
                        <li key={a.id} className="flex justify-between gap-3"><span>Avença {fMesCurto(a.mes)}{a.meses > 1 ? ` (${a.meses} meses)` : ""} · {a.servico_nome} · {a.contrato_numero}</span><span className="tabular-nums">{fEur(a.valor)}</span></li>
                      ))}
                      {f.extras.map((x) => (
                        <li key={x.id} className={x.estado === "anulado" ? "flex justify-between gap-3 text-muted-foreground line-through" : "flex justify-between gap-3"}>
                          <span>Extra {verOcorrencias
                            ? <Link to={`/edificios/ocorrencias?ocorrencia=${encodeURIComponent(x.ocorrencia_id)}`} className="text-primary underline-offset-2 hover:underline">{x.numero ?? x.titulo}</Link>
                            : x.numero ?? ""} · {x.titulo}</span>
                          <span className="tabular-nums">{fEur(x.valor)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="text-sm text-muted-foreground">Sem itens.</p>}
                </DocSection>

                <DocSection title="Pagamentos">
                  {f.cobrancas?.length ? (
                    <Tabela>
                      <Table aria-label="Pagamentos">
                        <TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Meio</TableHead><TableHead className="text-right">Valor</TableHead><TableHead /></TableRow></TableHeader>
                        <TableBody>
                          {f.cobrancas.map((c) => (
                            <TableRow key={c.id} data-testid="bmg-linha-cobranca" className={c.anulada_em ? "text-muted-foreground" : undefined}>
                              <TableCell>{fData(c.data)}{c.referencia ? <span className="block text-xs text-muted-foreground">{c.referencia}</span> : null}</TableCell>
                              <TableCell>{ROTULO_MEIO[c.meio] ?? c.meio}</TableCell>
                              <TableCell className={c.anulada_em ? "text-right tabular-nums line-through" : "text-right tabular-nums"}>{fEur(c.valor)}</TableCell>
                              <TableCell className="text-right">
                                {c.anulada_em ? <span className="text-xs" title={c.anulada_motivo ?? undefined}>Anulado</span>
                                  : f.pode_editar ? (
                                    <Button type="button" size="sm" variant="ghost" className="gap-1.5" onClick={() => setAnularCob(c)} aria-label={`Anular o pagamento de ${fData(c.data)}`}>
                                      <RotateCcw className="h-4 w-4" aria-hidden="true" />Anular
                                    </Button>
                                  ) : null}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </Tabela>
                  ) : <p className="text-sm text-muted-foreground">Ainda sem pagamentos.</p>}
                </DocSection>
              </>
            )}
        </DocumentSheetContent>
      </Sheet>
      {f && pagar ? <DialogoPagamento f={f} aoFechar={() => setPagar(false)} /> : null}
      {f && anularFatura ? (
        <DialogoAnular titulo="Anular o registo da fatura?" acao="Anular registo" ocupado={anularF.isPending} aoFechar={() => setAnularFatura(false)}
          texto={`${f.numero} · ${fEur(f.valor_total)}. As avenças e os extras que cobre voltam a «por faturar». Use se o número estiver errado ou se foi emitida uma nota de crédito no software.`}
          aoAnular={(motivo) => anularF.mutateAsync({ id: f.id, motivo })} />
      ) : null}
      {anularCob ? (
        <DialogoAnular titulo="Anular o pagamento?" acao="Anular pagamento" ocupado={anularC.isPending} aoFechar={() => setAnularCob(null)}
          texto={`${fData(anularCob.data)} · ${fEur(anularCob.valor)}. O pagamento fica anulado (não se apaga) e o valor volta a estar em dívida.`}
          aoAnular={(motivo) => anularC.mutateAsync({ id: anularCob.id, motivo })} />
      ) : null}
    </>
  );
}
