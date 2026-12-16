// BMG-Services (fase 3): Faturação (/edificios/faturacao), com a estrutura do protótipo (vFaturacao) e os dados da fase 3
// (bmg_ler_faturacao + bmg_ler_faturas): cabeçalho, os 4 KPI (A faturar no mês, Por faturar, Extras por faturar, Em atraso), as
// avenças do mês («Gerar avenças do mês (n)», «Marcar como faturado», anular/repor), os extras fora de contrato (faturado ou por
// faturar, com «Faturar extra»), a cobrança por condomínio e as faturas registadas (com a ficha: pagamentos e anulações).
// Decisão: a faturação é SÓ controlo interno — a fatura é emitida no software certificado; aqui regista-se o n.º, a data e o total
// com IVA (nunca «Emitir fatura», nem numeração fiscal). As escritas só aparecem com `pode_editar` do servidor
// (bmg.faturacao.editar na BMGest, dona do edifício: Direção e Financeiro).
import { useEffect, useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlarmClock, CalendarDays, CheckCheck, ChevronLeft, ChevronRight, Info, ReceiptText, RotateCcw, Sparkles, Undo2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { FATURAS_POR_PAGINA, useAnularAvenca, useFaturacao, useFaturas, useGerarAvencas } from "@/hooks/bmg/useFaturacao";
import type { AvencaMes, EstadoCobranca, ExtraFaturacao } from "@/hooks/bmg/tiposF3";
import {
  Cabecalho, Carregando, ChipEmpresa, EmPreparacao, ErroLeitura, KpiRico, PERM_BMG, Seccao, Segmento, Selo, Tabela, VazioIlustrado, fData, fEur, useTemBmg,
} from "../pecas";
import { NotaApoio } from "../contratos/pecasSemDados";
import { DialogoAcao } from "../contratos/DialogoAcao";
import { ROTULO_PERIODICIDADE } from "../contratos/regrasContratos";
import { DialogoRegistarFatura, type PedidoFatura } from "./DialogoRegistarFatura";
import { DialogoAnular, FichaFatura } from "./FichaFatura";
import { TabelaExtras } from "./TabelaExtras";
import {
  ROTULO_AVENCA, ROTULO_COBRANCA, ROTULO_COBRANCA_CONDOMINIO, ROTULO_TIPO_FATURA, TOM_AVENCA, TOM_COBRANCA, fMesCurto, inicioMes, nomeMes, somarMes,
} from "./regrasFaturacao";

/** «dezembro» e «dezembro de 2026» do mês corrente. */
export function mesCorrente(d: Date = new Date()): { curto: string; longo: string } {
  return nomeMes(inicioMes(d));
}

type FiltroFaturas = "todas" | EstadoCobranca;
const FILTROS_FATURAS: readonly { valor: FiltroFaturas; rotulo: string }[] = [
  { valor: "todas", rotulo: "Todas" }, { valor: "por_vencer", rotulo: "Por vencer" }, { valor: "parcial", rotulo: "Parcial" },
  { valor: "em_atraso", rotulo: "Em atraso" }, { valor: "pago", rotulo: "Pagas" }, { valor: "anulada", rotulo: "Anuladas" },
];

const ligacao = "font-medium text-primary underline-offset-2 hover:underline";

function TabelaAvencas({ avencas, aoFaturar, aoAnular, aoRepor }: {
  avencas: readonly AvencaMes[];
  aoFaturar: (a: AvencaMes) => void;
  aoAnular: (a: AvencaMes) => void;
  aoRepor: (a: AvencaMes) => void;
}) {
  const comAcoes = avencas.some((a) => a.pode_editar && a.estado !== "faturada");
  return (
    <Tabela>
      <Table aria-label="Avenças do mês">
        <TableHeader>
          <TableRow>
            {["Edifício", "Empresa", "Serviço", "Periodicidade", "Valor", "Fatura"].map((c) => <TableHead key={c} className={c === "Valor" ? "text-right" : undefined}>{c}</TableHead>)}
            {comAcoes ? <TableHead><span className="sr-only">Ações</span></TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {avencas.map((a, i) => (
            <TableRow key={a.id} data-testid="bmg-linha-avenca" className="bmg-cascata" style={{ "--i": Math.min(i, 12) } as CSSProperties}>
              <TableCell><Link to={`/edificios/${a.edificio_id}`} className={ligacao}>{a.edificio_nome ?? "—"}</Link></TableCell>
              <TableCell><ChipEmpresa nome={a.empresa} /></TableCell>
              <TableCell>{a.servico_nome}<span className="block font-mono text-xs text-muted-foreground">{a.contrato_numero}</span></TableCell>
              <TableCell>{ROTULO_PERIODICIDADE[a.periodicidade] ?? a.periodicidade}{a.meses > 1 ? ` (${a.meses} meses)` : ""}</TableCell>
              <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">{fEur(a.valor)}</TableCell>
              <TableCell className="whitespace-nowrap">
                <Selo tom={TOM_AVENCA[a.estado]}>{a.estado === "faturada" && a.fatura_numero ? `Faturada · ${a.fatura_numero}` : ROTULO_AVENCA[a.estado]}</Selo>
                {a.estado === "faturada" && a.fatura_data ? <span className="block text-xs text-muted-foreground">{fData(a.fatura_data)}</span> : null}
                {a.estado === "anulada" && a.anulada_motivo ? <span className="block text-xs text-muted-foreground">{a.anulada_motivo}</span> : null}
              </TableCell>
              {comAcoes ? (
                <TableCell className="whitespace-nowrap text-right">
                  {a.pode_editar && a.estado === "por_faturar" ? (
                    <>
                      <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => aoFaturar(a)} aria-label={`Marcar como faturado: ${a.edificio_nome ?? ""} · ${a.servico_nome}`}>
                        <CheckCheck className="h-4 w-4" aria-hidden="true" />Marcar como faturado
                      </Button>
                      <Button type="button" size="sm" variant="ghost" className="gap-1.5" onClick={() => aoAnular(a)} aria-label={`Anular a avença: ${a.edificio_nome ?? ""} · ${a.servico_nome}`}>
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />Anular
                      </Button>
                    </>
                  ) : a.pode_editar && a.estado === "anulada" ? (
                    <Button type="button" size="sm" variant="ghost" className="gap-1.5" onClick={() => aoRepor(a)} aria-label={`Repor a avença: ${a.edificio_nome ?? ""} · ${a.servico_nome}`}>
                      <Undo2 className="h-4 w-4" aria-hidden="true" />Repor
                    </Button>
                  ) : null}
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Tabela>
  );
}

export function FaturacaoPagina() {
  const tem = useTemBmg();
  const { activeCompany } = useCompany();
  const { tipoNegocio } = useOrgContextoAtivo();
  const grupo = tipoNegocio === "gestao_fm";
  const verOcorrencias = tem(PERM_BMG.ocorrenciasVer);
  const atual = inicioMes();
  const [mes, setMes] = useState(atual);
  const nome = nomeMes(mes);
  const fat = useFaturacao(mes);
  const d = fat.dados;
  const k = d?.kpis ?? null;

  const [filtro, setFiltro] = useState<FiltroFaturas>("todas");
  const [pagina, setPagina] = useState(0);
  const faturas = useFaturas(filtro === "todas" ? {} : { cobranca: filtro }, pagina);
  const [params, setParams] = useSearchParams();
  const aberta = params.get("fatura");
  const abrir = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set("fatura", id); else n.delete("fatura"); return n; });

  const [pedido, setPedido] = useState<PedidoFatura | null>(null);
  const [gerar, setGerar] = useState(false);
  const [anularAv, setAnularAv] = useState<AvencaMes | null>(null);
  const [reporAv, setReporAv] = useState<AvencaMes | null>(null);
  const gerarAv = useGerarAvencas();
  const anularAvenca = useAnularAvenca();

  const podeEditar = d?.pode_editar === true;
  const porGerar = k?.avencas_por_gerar ?? 0;
  const verFaturas = (f: FiltroFaturas) => { setFiltro(f); setPagina(0); };

  const faturarAvenca = (a: AvencaMes) => setPedido({
    edificio_id: a.edificio_id, organization_id: a.organization_id, edificio_nome: a.edificio_nome, empresa: a.empresa, avencas: [a.id], ocorrencias: [],
  });
  const faturarExtra = (x: ExtraFaturacao) => setPedido({
    edificio_id: x.edificio_id, organization_id: x.organization_id, edificio_nome: x.edificio_nome, empresa: x.empresa, avencas: [], ocorrencias: [x.ocorrencia_id],
  });

  const ligOcorrencias = verOcorrencias
    ? <Link to="/edificios/ocorrencias" className="font-medium underline underline-offset-2">Ocorrências</Link>
    : "Ocorrências";

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Faturação"; return () => { document.title = antes; }; }, []);

  return (
    <div className="space-y-6" data-testid="bmg-faturacao">
      <Cabecalho
        migalha={grupo ? "Todas as empresas" : activeCompany?.name ?? "Edifícios"}
        titulo="Faturação"
        texto="Corrida mensal das avenças por empresa, extras fora de contrato e cobrança por condomínio."
        acoes={(
          <div className="flex items-center gap-1" role="group" aria-label="Mês">
            <Button type="button" size="icon" variant="outline" aria-label="Mês anterior" onClick={() => setMes((m) => somarMes(m, -1))}
              disabled={mes <= somarMes(atual, -24)}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></Button>
            <span className="min-w-[150px] text-center text-sm font-semibold first-letter:uppercase">{nome.longo}</span>
            <Button type="button" size="icon" variant="outline" aria-label="Mês seguinte" onClick={() => setMes((m) => somarMes(m, 1))}
              disabled={mes >= somarMes(atual, 1)}><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
            {mes !== atual ? <Button type="button" size="sm" variant="ghost" onClick={() => setMes(atual)}>Este mês</Button> : null}
          </div>
        )}
      />
      <NotaApoio icone={Info}>
        Controlo interno: a fatura é emitida no software de faturação certificado. Aqui regista-se o que já foi faturado e o que está por cobrar.
      </NotaApoio>

      {fat.emPreparacao ? <EmPreparacao texto="A faturação ainda não está ligada à base de dados desta empresa." /> : (
        <>
          <div className="bmg-kpis">
            <KpiRico rotulo={`A faturar em ${nome.curto}`} valor={k ? fEur(k.a_faturar) : "—"} icone={Wallet} sub="avenças do mês" style={{ "--i": 0 } as CSSProperties} />
            <KpiRico rotulo="Por faturar" valor={k ? k.avencas_por_faturar : "—"} icone={CalendarDays} tom={k?.avencas_por_faturar ? "alerta" : undefined}
              sub={porGerar ? `${porGerar} ${porGerar === 1 ? "avença" : "avenças"} por gerar` : "avenças do mês por marcar"} subQuente={porGerar > 0}
              style={{ "--i": 1 } as CSSProperties} />
            <KpiRico rotulo="Extras por faturar" valor={k ? k.extras_por_faturar : "—"} icone={ReceiptText} tom={k?.extras_por_faturar ? "alerta" : undefined}
              sub={k ? `${fEur(k.extras_por_faturar_valor)} fora do contrato` : "fora do contrato, com valor"} style={{ "--i": 2 } as CSSProperties} />
            <KpiRico rotulo="Em atraso" valor={k ? fEur(k.em_atraso) : "—"} icone={AlarmClock} tom={k?.em_atraso ? "alerta" : undefined} sub="cobrança vencida"
              aoClicar={k ? () => verFaturas(filtro === "em_atraso" ? "todas" : "em_atraso") : undefined} ativo={filtro === "em_atraso"}
              rotuloAcao="Mostrar só as faturas em atraso" style={{ "--i": 3 } as CSSProperties} />
          </div>

          {fat.erro ? <ErroLeitura erro={fat.erro} aoTentar={() => void fat.recarregar()} /> : null}

          <Seccao titulo={`Avenças de ${nome.longo}`}
            texto={d ? `${d.avencas.length} ${d.avencas.length === 1 ? "avença" : "avenças"} · ${k?.avencas_por_faturar ?? 0} por faturar${d.limite_faturacao ? ` · faturar até ${fData(d.limite_faturacao)} (8.º dia útil)` : ""}` : "Contratos a faturar este mês"}
            acoes={podeEditar && porGerar > 0 ? (
              <Button type="button" className="gap-1.5" onClick={() => setGerar(true)}><Sparkles className="h-4 w-4" aria-hidden="true" />Gerar avenças do mês ({porGerar})</Button>
            ) : null}>
            {fat.carregando ? <Carregando texto="A ler a faturação…" />
              : d?.avencas.length ? <TabelaAvencas avencas={d.avencas} aoFaturar={faturarAvenca} aoAnular={setAnularAv} aoRepor={setReporAv} />
              : (
                <VazioIlustrado titulo="Sem avenças a faturar este mês."
                  texto={porGerar ? (podeEditar ? "Há contratos devidos sem avença: use «Gerar avenças do mês»." : "Há contratos devidos sem avença: a Direção ou o Financeiro geram-nas.") : "As avenças vêm dos contratos ativos."} />
              )}
          </Seccao>

          <Seccao titulo="Extras fora de contrato" texto="Ocorrências marcadas como fora da avença, com orçamento (por faturar e faturadas nos últimos 90 dias)">
            {fat.carregando ? <Carregando texto="A ler os extras…" /> : (
              <TabelaExtras extras={d?.extras ?? []} verOcorrencias={verOcorrencias} aoFaturar={podeEditar ? faturarExtra : undefined}
                vazio={{ titulo: "Sem extras por faturar.", texto: <>Os extras são as ocorrências fora do contrato com orçamento, nas {ligOcorrencias}.</> }} />
            )}
          </Seccao>

          <Seccao titulo="Cobrança por condomínio" texto="Faturado, cobrado e em atraso, por edifício">
            {d?.cobranca.length ? (
              <Tabela>
                <Table aria-label="Cobrança por condomínio">
                  <TableHeader><TableRow>{["Condomínio", "Faturado", "Cobrado", "Em atraso", "Estado"].map((c) => <TableHead key={c} className={c === "Condomínio" || c === "Estado" ? undefined : "text-right"}>{c}</TableHead>)}</TableRow></TableHeader>
                  <TableBody>
                    {d.cobranca.map((c) => (
                      <TableRow key={c.edificio_id} data-testid="bmg-linha-condominio">
                        <TableCell><Link to={`/edificios/${c.edificio_id}`} className={ligacao}>{c.edificio_nome ?? "—"}</Link></TableCell>
                        <TableCell className="text-right tabular-nums">{fEur(c.faturado)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fEur(c.cobrado)}</TableCell>
                        <TableCell className="text-right tabular-nums">{Number(c.em_atraso) > 0 ? <span className="font-semibold text-destructive">{fEur(c.em_atraso)}</span> : "—"}</TableCell>
                        <TableCell><Selo tom={c.estado === "em_atraso" ? "bad" : c.estado === "pago" ? "ok" : "info"}>{ROTULO_COBRANCA_CONDOMINIO[c.estado] ?? c.estado}</Selo></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Tabela>
            ) : <VazioIlustrado titulo="Ainda sem faturas registadas." texto="A cobrança aparece por edifício quando houver faturas registadas." />}
          </Seccao>

          <Seccao titulo="Faturas registadas" texto="O número da fatura emitida no software certificado"
            acoes={<Segmento rotulo="Filtrar faturas por cobrança" valor={filtro} aoMudar={verFaturas} opcoes={FILTROS_FATURAS} />}>
            {faturas.emPreparacao ? null : faturas.erro ? <ErroLeitura erro={faturas.erro} aoTentar={() => void faturas.recarregar()} />
              : faturas.carregando ? <Carregando texto="A ler as faturas…" />
              : faturas.faturas.length ? (
                <>
                  <Tabela>
                    <Table aria-label="Faturas registadas">
                      <TableHeader>
                        <TableRow>
                          {["Número", "Edifício", "Empresa", "Tipo", "Mês", "Vencimento", "Total", "Em dívida", "Cobrança"].map((c) => (
                            <TableHead key={c} className={c === "Total" || c === "Em dívida" ? "text-right" : undefined}>{c}</TableHead>
                          ))}
                          <TableHead><span className="sr-only">Ações</span></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {faturas.faturas.map((f) => (
                          <TableRow key={f.id} data-testid="bmg-linha-fatura">
                            <TableCell className="font-mono text-sm">{f.numero}<span className="block font-sans text-xs text-muted-foreground">{fData(f.data_emissao)}</span></TableCell>
                            <TableCell><Link to={`/edificios/${f.edificio_id}`} className={ligacao}>{f.edificio_nome ?? "—"}</Link></TableCell>
                            <TableCell><ChipEmpresa nome={f.empresa} /></TableCell>
                            <TableCell>{ROTULO_TIPO_FATURA[f.tipo] ?? f.tipo}</TableCell>
                            <TableCell>{f.meses?.length ? f.meses.map(fMesCurto).join(", ") : "—"}</TableCell>
                            <TableCell className="whitespace-nowrap">{fData(f.data_vencimento)}</TableCell>
                            <TableCell className="whitespace-nowrap text-right tabular-nums">{fEur(f.valor_total)}</TableCell>
                            <TableCell className="whitespace-nowrap text-right tabular-nums">{f.estado === "anulada" ? "—" : fEur(f.em_divida)}</TableCell>
                            <TableCell><Selo tom={TOM_COBRANCA[f.estado_cobranca] ?? "neutral"}>{ROTULO_COBRANCA[f.estado_cobranca] ?? f.estado_cobranca}</Selo></TableCell>
                            <TableCell className="text-right">
                              <Button type="button" size="sm" variant="ghost" className="gap-1" onClick={() => abrir(f.id)} aria-label={`Abrir a fatura ${f.numero}`}>
                                Abrir<ChevronRight className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Tabela>
                  {faturas.total > FATURAS_POR_PAGINA ? (
                    <div className="flex items-center justify-end gap-2 text-sm">
                      <span className="text-muted-foreground">{pagina * FATURAS_POR_PAGINA + 1}–{Math.min((pagina + 1) * FATURAS_POR_PAGINA, faturas.total)} de {faturas.total}</span>
                      <Button type="button" size="sm" variant="outline" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)}>Anteriores</Button>
                      <Button type="button" size="sm" variant="outline" disabled={(pagina + 1) * FATURAS_POR_PAGINA >= faturas.total} onClick={() => setPagina((p) => p + 1)}>Seguintes</Button>
                    </div>
                  ) : null}
                </>
              ) : (
                <VazioIlustrado titulo={filtro === "todas" ? "Ainda sem faturas registadas." : "Nenhuma fatura neste filtro."}
                  texto={filtro === "todas" ? "Registe-as com «Marcar como faturado» nas avenças ou «Faturar extra» nos extras." : undefined} />
              )}
          </Seccao>
        </>
      )}

      {pedido && d ? <DialogoRegistarFatura pedido={pedido} avencas={d.avencas} extras={d.extras} aoFechar={() => setPedido(null)} /> : null}
      {aberta ? <FichaFatura id={aberta} verOcorrencias={verOcorrencias} aoFechar={() => abrir(null)} /> : null}
      {gerar ? (
        <DialogoAcao titulo={`Gerar as avenças de ${nome.longo}?`} acao={`Gerar ${porGerar} ${porGerar === 1 ? "avença" : "avenças"}`} ocupado={gerarAv.isPending}
          aoFechar={() => setGerar(false)} aoConfirmar={() => gerarAv.mutateAsync({ mes })}
          descricao={<><p>Cria a linha a faturar de cada contrato devido neste mês, com o valor em vigor no dia 1. Gerar outra vez não duplica nada.</p><p>Antes, os contratos que já passaram a data de renovação renovam (ou terminam) sozinhos.</p></>} />
      ) : null}
      {anularAv ? (
        <DialogoAnular titulo="Anular a avença?" acao="Anular avença" ocupado={anularAvenca.isPending} aoFechar={() => setAnularAv(null)}
          texto={`${anularAv.edificio_nome ?? ""} · ${anularAv.servico_nome} · ${fEur(anularAv.valor)}. Deixa de contar para faturar (ex.: mês oferecido). Pode repor-se depois.`}
          aoAnular={(motivo) => anularAvenca.mutateAsync({ id: anularAv.id, motivo })} />
      ) : null}
      {reporAv ? (
        <DialogoAcao titulo="Repor a avença?" acao="Repor avença" ocupado={anularAvenca.isPending} aoFechar={() => setReporAv(null)}
          aoConfirmar={() => anularAvenca.mutateAsync({ id: reporAv.id, motivo: null, repor: true })}
          descricao={<p>{reporAv.edificio_nome ?? ""} · {reporAv.servico_nome} · {fEur(reporAv.valor)} volta a estar por faturar.</p>} />
      ) : null}
    </div>
  );
}

export default FaturacaoPagina;
