// 29/12/2026: o separador «Contabilidade» do processamento salarial. O mapa mensal que o escritório de contabilidade recebe até ao
// dia 5 (as 16 colunas do modelo deles) e a lista do cartão refeição, tirados do mesmo cálculo do «Cálculo do mês».
import { useMemo, useRef, useState } from "react";
import { AlertTriangle, CalendarClock, CheckCircle2, CreditCard, FileDown, FileSpreadsheet, FileUp, Receipt } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { useCompany } from "@/contexts/CompanyContext";
import { usePermissions } from "@/hooks/usePermissions";
import { direitosDaPessoa } from "@/hooks/useDireitosSalariaisDaOrganizacao";
import { SeletorPeriodoFolha } from "@/components/hr/processamento/SeletorPeriodoFolha";
import { usePeriodoFolhaEscolhido } from "@/hooks/usePeriodoFolhaEscolhido";
import { hojeEmLisboa } from "@/lib/hr/periodoFolha";
import { COLUNAS_DO_MAPA, NOME_DO_SEPARADOR, linhaDoMapa, linhasDoCartao, prazoDoMapa } from "@/lib/hr/mapaVariaveis";
import { ErroDoModelo, preencherModeloDoMapa } from "@/lib/hr/preencherModeloMapa";
import { downloadStandardXlsx } from "@/lib/exports/xlsxExport";
import { cn } from "@/lib/utils";
import { SemAcessoCard } from "@/components/rh-exemplo/SemAcessoCard";
import { useProcessamentoResultados } from "@/components/rh-exemplo/hooks/useProcessamentoResultados";
import { RecolhaDeAssiduidade, useCalculoRealDoMes } from "@/components/rh-exemplo/processamento/useCalculoReal";
import { CabecalhoCartaoRh, CartaoRh } from "@/components/rh-exemplo/visual/CartaoRh";
import { PilulaRh } from "@/components/rh-exemplo/visual/PilulaRh";
import { BOTAO_GRADIENTE } from "@/components/rh-exemplo/visual/estilos";
import { comContratoNoPeriodo, passaRecibosVerdes, pessoaDoMapa } from "./mapaDoCalculo";
import { useNotasDeSaida } from "./useNotasDeSaida";
import { HorasPorCliente, RegistoDePresencas, TicketInfancia, useTicketsInfancia } from "./avisos/MesDaFolha";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const euros = (n: number) => n.toLocaleString("pt-PT", { style: "currency", currency: "EUR" });
const numero = (n: number) => n.toLocaleString("pt-PT", { maximumFractionDigits: 2 });
const dataLonga = (iso: string) => `${Number(iso.slice(8, 10))} de ${MESES[Number(iso.slice(5, 7)) - 1]}`;

const FALHA: Record<ErroDoModelo["motivo"], string> = {
  nao_abre: "Não consegui abrir esse ficheiro. Escolha o Excel (.xlsx) que a contabilidade enviou.",
  sem_separador: `Esse ficheiro não tem o separador «${NOME_DO_SEPARADOR}». Confirme que é o modelo da contabilidade.`,
  sem_cabecalho: `Não encontrei a linha dos títulos no separador «${NOME_DO_SEPARADOR}». Confirme que é o modelo da contabilidade.`,
};

function guardar(dados: Uint8Array, nome: string) {
  const url = URL.createObjectURL(new Blob([dados as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function ContabilidadeTab() {
  const { activeCompany } = useCompany();
  const { hasPermission } = usePermissions();
  const { ano, mes, escolher } = usePeriodoFolhaEscolhido();
  const calculo = useCalculoRealDoMes(ano, mes);
  const { de, ate } = calculo.intervalo;
  const { periodo } = calculo.periodoHook;
  const fechado = periodo?.estado === "fechado";
  const gravados = useProcessamentoResultados(periodo?.id, fechado);
  const { notas: notasDeSaida, falhou: semNotasDeSaida } = useNotasDeSaida(activeCompany?.id);
  const mesDaFolha = `${ano}-${String(mes).padStart(2, "0")}-01`;
  const tickets = useTicketsInfancia(mesDaFolha);
  const ficheiro = useRef<HTMLInputElement>(null);
  const [aPreencher, setAPreencher] = useState(false);

  const podeVer = hasPermission("hr.processamento.periodo.view");
  const semSalarios = calculo.retribuicoesHook.recusado;

  const { linhas, recibosVerdes, cartao, diferentes } = useMemo(() => {
    const infancia = new Map(tickets.dados.map((x) => [x.pessoa_id, Number(x.valor)]));
    const nomes = new Map(calculo.codigosActivos.map((c) => [c.id, c.nome]));
    const linhasDoMes: ReturnType<typeof linhaDoMapa>[] = [];
    const verdes: { id: string; nome: string; valor: number | null }[] = [];
    const refeicao: Parameters<typeof linhasDoCartao>[0][number][] = [];
    const mudaram: string[] = [];
    for (const pessoa of [...calculo.pessoasActivas].sort((a, b) => (a.nome_completo ?? "").localeCompare(b.nome_completo ?? "", "pt"))) {
      const r = calculo.resultados.get(pessoa.id);
      const dias = calculo.diasDe(pessoa.id);
      if (!r || !dias) continue;
      const vinculos = calculo.vinculosDaPessoa(pessoa.id);
      const nome = pessoa.nome_completo ?? "";
      if (!comContratoNoPeriodo(vinculos, de, ate)) continue;
      const gravado = gravados.porPessoa.get(pessoa.id);
      if (fechado && gravado && Math.abs(Number(gravado.total_bruto ?? 0) - (r.resultado.totalBrutoEstimado ?? 0)) >= 0.01) mudaram.push(nome);
      if (passaRecibosVerdes(vinculos, de, ate)) {
        verdes.push({ id: pessoa.id, nome, valor: r.resultado.totalBrutoEstimado });
        continue;
      }
      const versoes = calculo.retribuicoesHook.porPessoa.get(pessoa.id) ?? [];
      const versao = [...versoes].sort((a, b) => b.valido_de.localeCompare(a.valido_de)).find((v) => v.valido_de <= ate);
      const regra = calculo.regra;
      linhasDoMes.push(linhaDoMapa(pessoaDoMapa({
        id: pessoa.id,
        nome,
        resultado: r.resultado,
        totais: r.totais,
        dias,
        vinculos,
        isencaoHorario: direitosDaPessoa(calculo.direitosHook.porPessoa, pessoa.id).iht,
        duodecimosPct: (versao?.duodecimos_pct ?? null) as 0 | 50 | 100 | null,
        lancamentos: calculo.lancamentosPorPessoa.get(pessoa.id) ?? [],
        nomeDoCodigo: (id) => nomes.get(id) ?? null,
        percentagens: { base: regra?.he_pct_dia_util ?? null, seguintes: regra?.he_pct_dia_util_seguintes ?? regra?.he_pct_dia_util ?? null, feriado: regra?.he_pct_feriado ?? null },
        mudouDeSalario: r.mudouAMeioDoMes,
        notaDaSaida: notasDeSaida.get(pessoa.id) ?? null,
        ticketInfancia: infancia.get(pessoa.id) ?? null,
      }, { de, ate })));
      const detalhe = r.resultado.subsidioDetalhe;
      refeicao.push({
        id: pessoa.id,
        nome,
        emCartao: versao?.subsidio_alimentacao_modo === "cartao",
        dias: (detalhe?.diasPeloDia.length ?? 0) + (detalhe && detalhe.totalPelaHora > 0 ? detalhe.diasPelaHora.length : 0),
        valor: r.resultado.subsidioAlimentacao ?? 0,
      });
    }
    return { linhas: linhasDoMes, recibosVerdes: verdes, cartao: linhasDoCartao(refeicao), diferentes: mudaram };
  }, [calculo, de, ate, fechado, gravados.porPessoa, notasDeSaida, tickets.dados]);

  if (!podeVer) return <SemAcessoCard className="m-0" />;

  const aCarregar = calculo.aCarregar || calculo.pessoasACarregar || calculo.pendentes > 0 || tickets.estado === "a_carregar";
  const problemas = calculo.incompletas + calculo.semDesvios + calculo.semHorasExtra;
  const pronto = !aCarregar && !semSalarios && problemas === 0 && linhas.length > 0;
  const prazo = prazoDoMapa(ano, mes);
  const hoje = hojeEmLisboa();
  const nomeBase = `Mapa salarial ${activeCompany?.name ?? ""} ${ano}-${String(mes).padStart(2, "0")}`.replace(/[\\/:*?"<>|]/g, " ");

  const descarregar = () =>
    downloadStandardXlsx({
      sheetName: NOME_DO_SEPARADOR,
      columns: COLUNAS_DO_MAPA.map((header, i) => ({ key: String(i), header, type: i === 0 || i === 4 || i === 5 || i === 15 ? "text" as const : "number" as const })),
      rows: linhas.map((l) => Object.fromEntries(l.valores.map((v, i) => [String(i), v]))),
    }, `${nomeBase}.xlsx`);

  const preencher = async (escolhido: File) => {
    setAPreencher(true);
    try {
      const feito = await preencherModeloDoMapa(await escolhido.arrayBuffer(), linhas);
      guardar(feito.ficheiro, `${nomeBase} (preenchido).xlsx`);
      if (feito.colunasEmFalta.length > 0) {
        toast.warning(`Ficheiro preenchido, mas o modelo não tem estas colunas: ${feito.colunasEmFalta.join(", ")}.`);
      } else toast.success(`Ficheiro preenchido com ${feito.pessoas} ${feito.pessoas === 1 ? "pessoa" : "pessoas"}.`);
    } catch (e) {
      toast.error(e instanceof ErroDoModelo ? FALHA[e.motivo] : "Não consegui preencher o ficheiro. Tente outra vez.");
    } finally {
      setAPreencher(false);
      if (ficheiro.current) ficheiro.current.value = "";
    }
  };

  const descarregarCartao = () =>
    downloadStandardXlsx({
      sheetName: "Cartão refeição",
      columns: [{ key: "nome", header: "Nome" }, { key: "dias", header: "Dias", type: "number" }, { key: "valor", header: "Valor a carregar (€)", type: "number" }],
      rows: cartao.map((l) => ({ nome: l.nome, dias: l.dias, valor: l.valor })),
    }, `Cartão refeição ${activeCompany?.name ?? ""} ${ano}-${String(mes).padStart(2, "0")}.xlsx`.replace(/[\\/:*?"<>|]/g, " "));

  return (
    <div className="space-y-5">
      <RecolhaDeAssiduidade calculo={calculo} ano={ano} mes={mes} />
      <CartaoRh>
        <CabecalhoCartaoRh acoes={<SeletorPeriodoFolha ano={ano} mes={mes} de={de} ate={ate} onMudar={escolher} />}>
          <h2 className="text-lg font-bold">Mapa para a contabilidade</h2>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            Enviar até {dataLonga(prazo)}
            {!fechado && hoje > ate && <PilulaRh tom={hoje > prazo ? "perigo" : "aviso"}>{hoje > prazo ? "Prazo passado" : "O mês ainda está aberto"}</PilulaRh>}
            {fechado && <PilulaRh tom="sucesso">Mês fechado</PilulaRh>}
          </p>
        </CabecalhoCartaoRh>

        <div className="space-y-4 p-5 sm:p-6">
          {semSalarios ? (
            <Nota>Não tem acesso aos salários. Peça a quem gere os acessos para ver este mapa.</Nota>
          ) : aCarregar ? (
            <OlyviaLoader />
          ) : (
            <>
              {problemas > 0 && <Nota>Parte da assiduidade não se conseguiu ler. O mapa só se descarrega quando estiver completo: volte a abrir esta página.</Nota>}
              {tickets.estado === "erro" && <Nota>Não consegui ler o Ticket Infância. Confirme as observações antes de enviar.</Nota>}
              {semNotasDeSaida && <Nota>Não consegui ler o motivo das saídas. Confirme as observações de quem saiu.</Nota>}
              {diferentes.length > 0 && <Nota>Este mês já está fechado e houve alterações depois do fecho em: {diferentes.join(", ")}. Confirme antes de enviar.</Nota>}
              {!fechado && linhas.length > 0 && <p className="text-sm text-muted-foreground">O mês ainda não está fechado: os números podem mudar até lá.</p>}
              {linhas.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">Ninguém com contrato neste mês.</p>
              ) : (
                <div className="overflow-x-auto rounded-2xl bg-muted/40" tabIndex={0} role="region" aria-label="Mapa para a contabilidade">
                  <table className="w-full min-w-[1500px] text-sm">
                    <thead>
                      <tr>
                        {COLUNAS_DO_MAPA.map((c, i) => (
                          <th key={c} scope="col" className={cn("px-3 py-3 align-bottom text-xs font-semibold text-muted-foreground", i === 0 ? "sticky left-0 z-10 bg-card text-left" : i === 15 ? "min-w-[280px] text-left" : "text-right")}>{c}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {linhas.map((l) => (
                        <tr key={l.pessoaId} className="border-t border-border/50">
                          {l.valores.map((v, i) =>
                            i === 0 ? (
                              <th key={i} scope="row" className="sticky left-0 z-10 max-w-[180px] bg-card px-3 py-3 text-left font-semibold">{v}</th>
                            ) : (
                              <td key={i} className={cn("px-3 py-3", i === 15 ? "text-left" : "text-right tabular-nums", v === 0 && "text-muted-foreground/60")}>{typeof v === "number" ? numero(v) : v}</td>
                            ),
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <Button className={cn("min-h-11 rounded-full", BOTAO_GRADIENTE)} disabled={!pronto || aPreencher} onClick={() => ficheiro.current?.click()}>
                  <FileUp className="mr-2 h-4 w-4" aria-hidden="true" />
                  {aPreencher ? "A preencher…" : "Preencher o ficheiro da contabilidade"}
                </Button>
                <Button variant="secondary" className="min-h-11 rounded-full" disabled={!pronto} onClick={descarregar}>
                  <FileDown className="mr-2 h-4 w-4" aria-hidden="true" />
                  Descarregar só o mapa
                </Button>
                <input
                  ref={ficheiro}
                  type="file"
                  accept=".xlsx"
                  className="hidden"
                  aria-label="O modelo da contabilidade"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void preencher(f); }}
                />
              </div>
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                Escolha o Excel que a contabilidade enviou. Só se escreve no separador «{NOME_DO_SEPARADOR}»; o resto fica igual.
              </p>
            </>
          )}
        </div>
      </CartaoRh>

      {!semSalarios && !aCarregar && (
        <div className="grid gap-5 lg:grid-cols-2">
          <CartaoRh>
            <CabecalhoCartaoRh>
              <h2 className="flex items-center gap-2 text-lg font-bold"><CreditCard className="h-5 w-5 text-primary" aria-hidden="true" />Cartão refeição</h2>
              <p className="text-sm text-muted-foreground">Quem recebe em cartão e quanto carregar.</p>
            </CabecalhoCartaoRh>
            <div className="space-y-3 p-5 sm:p-6">
              {cartao.length === 0 ? (
                <p className="text-sm text-muted-foreground">Ninguém recebe em cartão neste mês. Escolhe-se na ficha, em Custo.</p>
              ) : (
                <>
                  <ul className="divide-y divide-border/50">
                    {cartao.map((l) => (
                      <li key={l.pessoaId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                        <span className="min-w-0 truncate font-medium">{l.nome}</span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">{l.dias} {l.dias === 1 ? "dia" : "dias"} · <strong className="text-foreground">{euros(l.valor)}</strong></span>
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm font-semibold">Total {euros(cartao.reduce((s, l) => s + l.valor, 0))}</p>
                    <Button variant="secondary" className="min-h-11 rounded-full" disabled={!pronto} onClick={descarregarCartao}><FileDown className="mr-2 h-4 w-4" aria-hidden="true" />Descarregar</Button>
                  </div>
                </>
              )}
            </div>
          </CartaoRh>
          <CartaoRh>
            <CabecalhoCartaoRh>
              <h2 className="flex items-center gap-2 text-lg font-bold"><Receipt className="h-5 w-5 text-primary" aria-hidden="true" />Recibos verdes</h2>
              <p className="text-sm text-muted-foreground">Não entram no mapa. Peça o recibo a cada pessoa.</p>
            </CabecalhoCartaoRh>
            <div className="p-5 sm:p-6">
              {recibosVerdes.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Ninguém passa recibos verdes neste mês.</p>
              ) : (
                <ul className="divide-y divide-border/50">
                  {recibosVerdes.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <span className="min-w-0 truncate font-medium">{p.nome}</span>
                      <span className="shrink-0 tabular-nums font-semibold">{p.valor === null ? "Sem valor" : euros(p.valor)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CartaoRh>
        </div>
      )}
      <HorasPorCliente de={de} ate={ate} />
      <RegistoDePresencas de={de} ate={ate} />
      <TicketInfancia mes={mesDaFolha} />
    </div>
  );
}

function Nota({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
