/**
 * Separador «Cálculo do mês»: o total bruto ESTIMADO de cada pessoa activa, passo a passo, e o fecho do periodo.
 * Tudo vem do processamento salarial real: assiduidade, retribuicoes vigentes, codigos activos e valores pontuais
 * (`hr_processamento_lancamentos`) pelo mesmo calculo da «Visao geral» (`useCalculoRealDoMes`). O periodo
 * (`hr_periodos_processamento`) abre-se e fecha-se por RPC; nao ha reabertura nem recibo guardado (ver FecharReabrirMes).
 */
import { useMemo, useRef, useState } from "react";
import { Eye, Lock, Plus, TriangleAlert } from "lucide-react";
import type { ResultadoProcessamentoPessoa } from "@/components/rh-exemplo/lib/processamentoTotais";
import {
  construirResultadosDoFecho,
  motivoDeBloqueioDoFecho,
  resultadoDeLinhaGravada,
  usePessoasObrigatoriasDoFecho,
  useProcessamentoResultados,
  type ArgsBloqueioDoFecho,
} from "@/components/rh-exemplo/hooks/useProcessamentoResultados";
import { conferirFaltasDoFecho } from "@/components/rh-exemplo/hooks/faltasReal";
import { BannerFechoGravado } from "@/components/rh-exemplo/hooks/BannerFechoGravado";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { SemAcessoCard } from "@/components/rh-exemplo/SemAcessoCard";
import { usePermissions } from "@/components/rh-exemplo/hooks/usePermissions";
import { minutosDoCalculo, totalDoMes } from "@/components/rh-exemplo/processamento/calculoReal";
import { SeletorPeriodoFolha, usePeriodoFolhaEscolhido } from "@/components/rh-exemplo/hooks/periodoFolha";
import { RecolhaDeAssiduidade, useCalculoRealDoMes } from "@/components/rh-exemplo/processamento/useCalculoReal";
import { AvisosDeDesvios } from "@/components/rh-exemplo/processamento/AvisosDeDesvios";
import { AvisoSubsidiosPorLer } from "@/components/rh-exemplo/processamento/AvisoSubsidiosPorLer";
import { AvisoFeriadosEmFalta } from "@/components/rh-exemplo/processamento/AvisoFeriadosEmFalta";
import { AvisosDeHorasExtra } from "@/components/rh-exemplo/processamento/AvisosDeHorasExtra";
import { prepararFechoComDesvios, prepararFechoComHorasExtra } from "@/components/rh-exemplo/hooks/horasExtraReal";
import { argsDoFechoDeHorasExtra, assinaturaDeHorasExtraDoCalculo } from "@/components/rh-exemplo/hooks/horasExtraFechoReal";
import type { HrProcessamentoLancamento } from "@/components/rh-exemplo/tipos";
import { useTranslation } from "@/hooks/useTranslation";
import { euros, dataCurta, nomeDoMes } from "./formatosC";
import { KmAjudasDialog } from "./KmAjudasDialog";
import { AnularLancamentoDialog, PontualDialog } from "./PontualDialog";
import { direitosDaPessoa } from "@/components/rh-exemplo/hooks/useDireitosSalariaisDaOrganizacao";
import { ProcessamentoDetalheDialog } from "./ProcessamentoDetalheDialog";
import { FechoGuiado } from "./fecho/FechoGuiado";

const COLUNAS_NUMERICAS = ["base", "codigos", "faltas", "subsidios", "regras", "pontuais", "total"] as const;
const CHAVE_COLUNA: Record<(typeof COLUNAS_NUMERICAS)[number], string> = {
  base: "rhFluxosC.proc.coluna.base",
  codigos: "rhProcReal.coluna.codigos",
  faltas: "rhProcReal.coluna.faltas",
  subsidios: "rhFluxosC.proc.coluna.subsidios",
  regras: "rhFluxosC.proc.coluna.regras",
  pontuais: "rhFluxosC.proc.coluna.pontuais",
  total: "rhFluxosC.proc.coluna.total",
};

/** O que a tabela e o detalhe mostram de uma pessoa: o calculo de agora (periodo aberto) ou o resultado gravado (fechado). */
interface LinhaMostrada {
  resultado: ResultadoProcessamentoPessoa;
  valorBase: number | null;
  periodicidade: string | null;
  mudouAMeioDoMes: boolean;
  /** So existe no calculo de agora; o resultado gravado nao guarda os totais da assiduidade. */
  totais?: { planeadoMinutos: number };
}

export function ProcessamentoFluxoTab() {
  const { t } = useTranslation();
  const { hasPermission } = usePermissions();
  // A folha (periodo) e nao o mes de calendario: a mesma escolha da «Visao geral». mesNum e o mes do FECHO, 1-12.
  const { ano, mes: mesNum, escolher } = usePeriodoFolhaEscolhido();
  const mes = `${ano}-${String(mesNum).padStart(2, "0")}`;
  const calculo = useCalculoRealDoMes(ano, mesNum);
  const [detalhe, setDetalhe] = useState<{ id: string; nome: string } | null>(null);
  const [pontual, setPontual] = useState<{ id: string; nome: string } | null>(null);
  const [kmAjudas, setKmAjudas] = useState<{ id: string; nome: string } | null>(null);
  const [paraAnular, setParaAnular] = useState<HrProcessamentoLancamento | null>(null);
  const estadoDoMesRef = useRef<HTMLParagraphElement>(null);

  const podeVerPeriodo = hasPermission("hr.processamento.periodo.view");
  const podeGerirPeriodo = hasPermission("hr.processamento.periodo.gerir");
  const podeGerirLancamentos = hasPermission("hr.processamento.lancamentos.gerir");

  const { periodoHook, lancamentosHook, retribuicoesHook, resultados, pessoasActivas } = calculo;
  const { periodo } = periodoHook;
  const fechado = periodo?.estado === "fechado";
  // Um periodo fechado LE o que ficou gravado e nao recalcula (nem pede a assiduidade).
  const leitura = useProcessamentoResultados(periodo?.id, fechado);
  const semRetribuicoes = fechado ? leitura.estado === "recusado" : retribuicoesHook.recusado;
  // Os valores gravados sao definitivos: os direitos de agora nao os tornam provisorios.
  const direitosLidos = fechado || calculo.direitosLidos;
  const idAvisoDireitos = "proc-aviso-direitos";
  const idsActivas = useMemo(() => pessoasActivas.map((p) => p.id), [pessoasActivas]);
  const { obrigatorias, estado: estadoVinculos } = usePessoasObrigatoriasDoFecho(idsActivas, calculo.intervalo.de, calculo.intervalo.ate);

  const gravados = useMemo(() => {
    const mapa = new Map<string, LinhaMostrada>();
    for (const [id, linha] of leitura.porPessoa) {
      mapa.set(id, { resultado: resultadoDeLinhaGravada(linha), valorBase: null, periodicidade: null, mudouAMeioDoMes: false });
    }
    return mapa;
  }, [leitura.porPessoa]);
  const resultadosMostrados: ReadonlyMap<string, LinhaMostrada> = fechado ? gravados : resultados;
  const total = useMemo(() => totalDoMes(resultadosMostrados.values()), [resultadosMostrados]);
  const pendentes = fechado ? 0 : calculo.pendentes;
  // Mês aberto: quem ainda não tem cálculo (na tabela, o mesmo «a carregar» da linha); fechado não há cálculo a correr.
  const aCalcularIds = useMemo(
    () => (fechado ? new Set<string>() : new Set(pessoasActivas.filter((p) => !resultados.has(p.id)).map((p) => p.id))),
    [fechado, pessoasActivas, resultados],
  );
  const incompletas = fechado ? 0 : calculo.incompletas;
  const semValoresGravados = fechado && (leitura.estado !== "ok" || leitura.antesDoRegisto);
  const pessoasDaTabela = useMemo(() => {
    if (!fechado) return pessoasActivas.map((p) => ({ id: p.id, nome_completo: p.nome_completo }));
    const nomes = new Map((calculo.todasAsPessoas ?? pessoasActivas).map((p) => [p.id, p.nome_completo]));
    return [...gravados.keys()]
      .map((id) => ({ id, nome_completo: nomes.get(id) ?? t("rhProcReal.pessoaRemovida") }))
      .sort((a, b) => a.nome_completo.localeCompare(b.nome_completo));
  }, [fechado, pessoasActivas, calculo.todasAsPessoas, gravados, t]);

  // Os mesmos argumentos seguem para o «Fecho do mês guiado», que so os mostra passo a passo (nao decide nada).
  const argsBloqueio: ArgsBloqueioDoFecho = {
    direitosLidos: calculo.direitosLidos,
    // O fecho grava para sempre: so avanca com as retribuicoes, os codigos e a assiduidade lidos por inteiro.
    retribuicoes: retribuicoesHook.estado,
    codigos: calculo.codigosEstado,
    regras: calculo.regrasHook.isLoading ? "a_carregar" : calculo.regrasHook.estado,
    vinculos: estadoVinculos,
    // A configuracao dos subsidios de ferias e de Natal (e os vinculos, no periodo que os paga): sem ela o periodo ficaria gravado sem eles.
    subsidios: calculo.subsidiosLeitura,
    pessoasObrigatorias: obrigatorias,
    comCalculo: (id) => resultados.has(id),
    assiduidadeIncompleta: calculo.assiduidadeIncompleta,
    // Sem a margem ou os desvios o calculo estaria errado: bloqueia com motivo escrito, nunca calcula em silencio.
    desviosNaoLidos: calculo.desviosNaoLidos,
    // Horas extra aprovadas: por ler, ou pendentes por decidir (so em dias com o interruptor ligado): o mesmo bloqueio com motivo escrito.
    horasExtraNaoLidas: (id) => calculo.horasExtraNaoLidas?.(id) === true,
    horasExtraPendentes: (id) => calculo.horasExtraPendentes?.(id) ?? 0,
  };
  const motivoBloqueio = motivoDeBloqueioDoFecho(argsBloqueio);
  // Durante a releitura dos subsidios (depois de um fecho recusado) os dados antigos ainda parecem lidos: espera-se, senao um segundo clique reenviava a assinatura velha.
  const textoBloqueio = motivoBloqueio
    ? t(`rhProcReal.fecho.bloqueio.${motivoBloqueio.codigo}`, "n" in motivoBloqueio ? { n: motivoBloqueio.n } : undefined)
    : calculo.subsidiosAReler
      ? t("rhProcReal.fecho.bloqueio.subsidiosAReler")
      : null;
  // Fecha e GRAVA o resultado de cada pessoa obrigatoria, tal como o ecra o mostra agora.
  const fecharComResultados = async (): Promise<string | null> => {
    // Mesma porta do botao: o botao so e `aria-disabled`, por isso o clique nunca fecha com o motivo por resolver.
    if (textoBloqueio) return textoBloqueio;
    // ANTES de gravar: detetar os desvios do periodo (a base recusa se ficarem dias por validar) e ler as assinaturas. Se a
    // deteccao mudou dias, o calculo do ecra ja nao e o de agora: relê-se tudo e fecha-se de novo.
    if (!calculo.organizationId || !periodo) return t("rhProcReal.fecho.erroAssinaturas");
    const preparacao = await prepararFechoComDesvios({
      organizationId: calculo.organizationId,
      periodoId: periodo.id,
      de: calculo.intervalo.de,
      ate: calculo.intervalo.ate,
      // Os desvios que o CALCULO usou, por pessoa: se a base tiver outros (decisao, deteccao), recalcula-se antes de fechar.
      calculadas: new Map(obrigatorias.map((id) => [id, calculo.chaveDeDesviosUsada?.(id) ?? ""])),
    });
    if (!preparacao.ok) {
      if (preparacao.motivo === "erro") return preparacao.texto;
      calculo.recalcular();
      return t("rhProcReal.fecho.desviosMudaram", { n: String(preparacao.mudou) });
    }
    // As faltas marcadas, anuladas ou justificadas depois do calculo mudam o desconto: nunca se fecha com um calculo mais antigo.
    const faltas = await conferirFaltasDoFecho({
      organizationId: calculo.organizationId,
      de: calculo.intervalo.de,
      ate: calculo.intervalo.ate,
      calculadas: new Map(obrigatorias.map((id) => [id, calculo.chaveDeFaltasUsada?.(id) ?? ""])),
    });
    if (!faltas.ok) {
      if (faltas.motivo === "erro") return t("rhProcReal.fecho.erroFaltas");
      calculo.recalcular();
      return t("rhProcReal.fecho.faltasMudaram", { n: String(faltas.mudou) });
    }
    // Horas extra aprovadas: a assinatura de cada pessoa, lida imediatamente antes de montar os resultados. Se mudaram desde o
    // calculo (decisao, deteccao), o calculo do ecra e mais antigo: relê-se tudo e fecha-se de novo.
    // Confere TODAS as pessoas (bruto incluido) e o interruptor; o que segue no resultado e a chave do CALCULO, nunca a de agora.
    const horasExtra = await prepararFechoComHorasExtra(
      argsDoFechoDeHorasExtra({
        organizationId: calculo.organizationId,
        periodoId: periodo.id,
        de: calculo.intervalo.de,
        ate: calculo.intervalo.ate,
        obrigatorias,
        totaisDe: (id) => calculo.totaisDe?.(id),
      }),
    );
    if (!horasExtra.ok) {
      if (horasExtra.motivo === "erro") return horasExtra.texto;
      calculo.recalcular();
      return horasExtra.motivo === "sem_confirmadas"
        ? t("rhProcReal.fecho.horasExtraSemConfirmadas")
        : t("rhProcReal.fecho.horasExtraMudaram", { n: String(horasExtra.mudou) });
    }
    const { resultados: paraGravar, semCalculo } = construirResultadosDoFecho({
      assinaturaDeDesviosDe: (id) => preparacao.assinaturas.get(id) ?? null,
      assinaturaDeHorasExtraDe: (id) => assinaturaDeHorasExtraDoCalculo(calculo.totaisDe?.(id)),
      // A assinatura dos subsidios com que o calculo foi feito (a da leitura que decidiu o que o periodo paga), nunca lida de novo ao fechar.
      assinaturaDeSubsidios: calculo.subsidiosAssinatura,
      pessoasObrigatorias: obrigatorias,
      resultadoDe: (id) => resultados.get(id)?.resultado,
      minutosDe: (id) => minutosDoCalculo(resultados.get(id)),
      versoesDe: (id) => retribuicoesHook.porPessoa.get(id) ?? [],
      lancamentosDe: (id) => calculo.lancamentosPorPessoa.get(id) ?? [],
      dataFim: calculo.intervalo.ate,
      regraSalarialId: calculo.regra?.id ?? null,
    });
    if (semCalculo.length > 0) return t("rhProcReal.fecho.bloqueio.calculo", { n: semCalculo.length });
    const erro = await periodoHook.fechar(paraGravar);
    // A configuracao dos subsidios pode ter mudado depois do calculo: volta a ler, e o calculo refaz-se com a assinatura nova.
    if (erro) void calculo.relerSubsidios?.();
    return erro;
  };

  if (!podeVerPeriodo) return <SemAcessoCard className="m-0" />;

  // `periodoHook.loading` so e true no primeiro carregamento de um mes: abrir/fechar relê em silencio, por isso a
  // tabela, a recolha de assiduidade e o botao nao desmontam (nem repetem pedidos) a cada mudanca de estado.
  const aCarregar = periodoHook.loading || calculo.pessoasACarregar;
  // O botao que se clicou pode desaparecer (fechado nao tem botao): o foco passa para a mensagem de estado do mes.
  const depoisDeGravar = (accao: () => Promise<string | null>) => async (): Promise<string | null> => {
    const erro = await accao();
    if (!erro) requestAnimationFrame(() => estadoDoMesRef.current?.focus());
    return erro;
  };
  const celula = (valor: number | null | undefined, ligado: boolean): string =>
    !ligado || valor === null || valor === undefined ? "—" : euros(valor);
  const anular = (l: HrProcessamentoLancamento) => {
    setDetalhe(null);
    setParaAnular(l);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SeletorPeriodoFolha ano={ano} mes={mesNum} de={calculo.intervalo.de} ate={calculo.intervalo.ate} onMudar={escolher} />
      </div>

      {calculo.pessoasErro && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 p-3 text-sm text-destructive">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {t("rhProcReal.erro.pessoas", { erro: calculo.pessoasErro })}
        </p>
      )}
      {periodoHook.recusado && <p role="status" className="text-sm text-amber-800 dark:text-amber-300">{t("rhProcReal.aviso.periodoRecusado")}</p>}
      {semRetribuicoes && <p role="status" className="text-sm text-amber-800 dark:text-amber-300">{t("rhProcReal.aviso.retribuicaoRecusada")}</p>}
      {lancamentosHook.recusado && <p role="status" className="text-sm text-amber-800 dark:text-amber-300">{t("rhProcReal.aviso.lancamentosRecusados")}</p>}
      {!direitosLidos && (
        <p id={idAvisoDireitos} role={calculo.direitosHook.estado === "erro" ? "alert" : "status"} className="flex items-start gap-2 text-sm text-amber-800 dark:text-amber-300">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {t("hr.vencimento.visaoGeral.avisoDireitosIndisponiveis")}
        </p>
      )}
      {!fechado && <AvisoSubsidiosPorLer estado={calculo.subsidiosLeitura} />}
      {!fechado && <AvisoFeriadosEmFalta de={calculo.intervalo.de} ate={calculo.intervalo.ate} />}
      {incompletas > 0 && (
        <p role="status" className="text-sm text-amber-800 dark:text-amber-300">{t("rhProcReal.aviso.assiduidadeIncompleta", { n: incompletas })}</p>
      )}
      {!fechado && <AvisosDeDesvios diasPorValidar={calculo.diasPorValidar ?? 0} pessoasSemDesvios={calculo.semDesvios ?? 0} />}
      {!fechado && (
        <AvisosDeHorasExtra
          horasExtraPendentes={calculo.totalHorasExtraPendentes ?? 0}
          excessoPorDetetar={calculo.totalExcessoPorDetetar ?? 0}
          pessoasSemHorasExtra={calculo.semHorasExtra ?? 0}
          pessoasSemPermissaoHorasExtra={calculo.semPermissaoHorasExtra ?? 0}
          horasExtraNaoContadasMin={calculo.totalHorasExtraNaoContadas ?? 0}
          de={calculo.intervalo.de}
          ate={calculo.intervalo.ate}
          aoDetetar={calculo.recalcular}
        />
      )}

      {/* O fecho guiado: o botao de abrir/fechar e o FecharReabrirMes de sempre, com as mesmas props (barra de accao fixa do cartao, visivel em todos os passos). */}
      {!aCarregar && (
        <FechoGuiado
          key={mes}
          fecho={{
            mes, periodo, podeGerir: podeGerirPeriodo, aGravar: periodoHook.saving,
            aoAbrir: depoisDeGravar(periodoHook.abrir), aoFechar: depoisDeGravar(fecharComResultados),
            motivoBloqueio: textoBloqueio, intervalo: { de: calculo.intervalo.de, ate: calculo.intervalo.ate },
          }}
          entrada={{
            argsBloqueio,
            periodo,
            subsidiosAReler: calculo.subsidiosAReler === true,
            avisos: {
              diasPorValidar: calculo.diasPorValidar ?? 0,
              assiduidadeIncompleta: incompletas,
              excessoPorDetetar: calculo.totalExcessoPorDetetar ?? 0,
              horasExtraSemPermissao: calculo.semPermissaoHorasExtra ?? 0,
              horasExtraEmAusenciaMin: calculo.totalHorasExtraNaoContadas ?? 0,
              pessoasSemValor: !semRetribuicoes && pendentes === 0 ? total.semValor : 0,
            },
          }}
          ano={ano}
          mes={mesNum}
          periodoId={periodo?.id ?? null}
          resultadosMostrados={resultadosMostrados}
          semRetribuicoes={semRetribuicoes}
          semValoresGravados={semValoresGravados}
          pendentes={pendentes}
          aCalcularIds={aCalcularIds}
          pessoas={calculo.todasAsPessoas ?? pessoasActivas}
          aoTentarDeNovo={calculo.recalcular}
        />
      )}

      {aCarregar ? (
        <div className="flex justify-center py-12"><OlyviaLoader /></div>
      ) : !periodo ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            <p>{t("hr.vencimento.visaoGeral.semPeriodo")}</p>
            {!podeGerirPeriodo && <p className="mt-2">{t("hr.vencimento.visaoGeral.semPermissaoAbrir")}</p>}
          </CardContent>
        </Card>
      ) : (
        <>
          {!fechado && <RecolhaDeAssiduidade calculo={calculo} ano={ano} mes={mesNum} />}

          {fechado ? (
            <p ref={estadoDoMesRef} tabIndex={-1} role="status" className="flex items-start gap-2 rounded-md border bg-muted/50 p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {t("rhProcReal.periodoFechado", { mes: nomeDoMes(mes), data: periodo.fechado_em ? dataCurta(periodo.fechado_em.slice(0, 10)) : "—" })}
              {" "}{t("rhProcReal.semReabrir")}
            </p>
          ) : (
            <p ref={estadoDoMesRef} tabIndex={-1} className="text-sm text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t("rhProcReal.periodoAberto", { mes: nomeDoMes(mes) })}</p>
          )}
          {fechado && (
            <BannerFechoGravado estado={leitura.estado} fechadoEm={leitura.fechadoEm} fechadoPorNome={leitura.fechadoPorNome} antesDoRegisto={leitura.antesDoRegisto} aoTentarDeNovo={leitura.recarregar} />
          )}
          {pendentes > 0 && <p role="status" className="text-sm text-muted-foreground">{t("rhProcReal.aCalcular", { n: pendentes })}</p>}

          {!semValoresGravados && (<>
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm">
                <caption className="sr-only">{t("rhFluxosC.proc.tabela")}</caption>
                <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2">{t("rhFluxosC.proc.coluna.pessoa")}</th>
                    {COLUNAS_NUMERICAS.map((c) => (
                      <th key={c} scope="col" className="px-4 py-2 text-right">{t(CHAVE_COLUNA[c])}</th>
                    ))}
                    <th scope="col" className="px-4 py-2 text-right">{t("rhFluxosC.he.coluna.acoes")}</th>
                  </tr>
                </thead>
                <tbody>
                  {pessoasDaTabela.map((pessoa) => {
                    const r = resultadosMostrados.get(pessoa.id);
                    const res = r?.resultado;
                    const semValor = !semRetribuicoes && res?.totalBrutoEstimado === null;
                    return (
                      <tr key={pessoa.id} className="border-b align-top last:border-b-0">
                        <th scope="row" className="px-4 py-3 text-left font-medium">
                          {pessoa.nome_completo}
                          {res && res.avisos.length + (res.avisosSubsidios?.length ?? 0) > 0 && (
                            <span className="mt-0.5 flex items-center gap-1 text-xs font-normal text-amber-800 dark:text-amber-300">
                              <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
                              {t("rhFluxosC.proc.nAvisos", { n: res.avisos.length + (res.avisosSubsidios?.length ?? 0) })}
                            </span>
                          )}
                        </th>
                        {!r || !res ? (
                          <td colSpan={COLUNAS_NUMERICAS.length} className="px-4 py-3 text-right"><OlyviaLoader size={16} /></td>
                        ) : (
                          <>
                            <td className="px-4 py-3 text-right tabular-nums">{celula(res.baseMes, !semRetribuicoes)}</td>
                            <td className="px-4 py-3 text-right tabular-nums">{celula(res.totalCodigosAutomaticos, !semRetribuicoes)}</td>
                            <td className="px-4 py-3 text-right tabular-nums">{celula(res.descontoFaltas > 0 ? -res.descontoFaltas : 0, !semRetribuicoes)}</td>
                            <td className="px-4 py-3 text-right tabular-nums">{celula(res.subsidioAlimentacao + (res.subsidioFerias ?? 0) + (res.subsidioNatal ?? 0), !semRetribuicoes)}</td>
                            <td className="px-4 py-3 text-right tabular-nums">{celula(res.totalRegras, !semRetribuicoes)}</td>
                            <td className="px-4 py-3 text-right tabular-nums">{euros(res.lancamentosPontuais)}</td>
                            <td className="px-4 py-3 text-right font-semibold tabular-nums">
                              {semValor ? t("rhFluxosC.proc.semValor") : celula(res.totalBrutoEstimado, !semRetribuicoes)}
                              {!direitosLidos && !semValor && !semRetribuicoes && (
                                <span className="block text-xs font-normal text-amber-800 dark:text-amber-300">{t("hr.vencimento.visaoGeral.totalProvisorio")}</span>
                              )}
                            </td>
                          </>
                        )}
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-2">
                            <Button type="button" size="sm" variant="ghost" className="min-h-11" onClick={() => setDetalhe({ id: pessoa.id, nome: pessoa.nome_completo })}>
                              <Eye className="mr-1 h-4 w-4" aria-hidden="true" />{t("rhFluxosC.proc.comoChegamos")}
                              <span className="sr-only"> {pessoa.nome_completo}</span>
                            </Button>
                            {podeGerirLancamentos && !fechado && (!direitosLidos || direitosDaPessoa(calculo.direitosHook.porPessoa, pessoa.id).km || direitosDaPessoa(calculo.direitosHook.porPessoa, pessoa.id).ajudas) && (
                              <Button
                                type="button" size="sm" variant="outline" className="min-h-11"
                                disabled={!direitosLidos}
                                aria-describedby={!direitosLidos ? idAvisoDireitos : undefined}
                                title={!direitosLidos ? t("hr.vencimento.visaoGeral.avisoDireitosIndisponiveis") : undefined}
                                onClick={() => setKmAjudas({ id: pessoa.id, nome: pessoa.nome_completo })}
                              >
                                <Plus className="mr-1 h-4 w-4" aria-hidden="true" />{t("rhFluxosC.lanc.abrir")}
                                <span className="sr-only"> {pessoa.nome_completo}</span>
                              </Button>
                            )}
                            {podeGerirLancamentos && !fechado && (
                              <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={() => setPontual({ id: pessoa.id, nome: pessoa.nome_completo })}>
                                <Plus className="mr-1 h-4 w-4" aria-hidden="true" />{t("rhFluxosC.proc.pontual.abrir")}
                                <span className="sr-only"> {pessoa.nome_completo}</span>
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t bg-muted/30">
                    <th scope="row" colSpan={COLUNAS_NUMERICAS.length} className="px-4 py-3 text-left text-sm">{t("rhFluxosC.proc.totalMes")}</th>
                    <td className="px-4 py-3 text-right font-bold tabular-nums">
                      {semRetribuicoes || pendentes > 0 ? "—" : euros(total.total)}
                      {!direitosLidos && !semRetribuicoes && pendentes === 0 && (
                        <span className="block text-xs font-normal text-amber-800 dark:text-amber-300">{t("hr.vencimento.visaoGeral.totalProvisorio")}</span>
                      )}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </CardContent>
          </Card>
          {!semRetribuicoes && pendentes === 0 && total.semValor > 0 && (
            <p className="text-xs text-muted-foreground">{t("rhProcReal.totalSemValor", { n: total.semValor })}</p>
          )}
          </>)}
        </>
      )}

      <ProcessamentoDetalheDialog
        pessoa={detalhe}
        calculo={detalhe ? resultadosMostrados.get(detalhe.id) ?? null : null}
        lancamentos={detalhe ? calculo.lancamentosPorPessoa.get(detalhe.id) ?? [] : []}
        retribuicaoRecusada={semRetribuicoes}
        podeAnular={podeGerirLancamentos && !fechado}
        aoAnular={anular}
        aoFechar={() => setDetalhe(null)}
      />
      <PontualDialog
        pessoa={pontual}
        codigosActivos={calculo.codigosActivos}
        aGravar={lancamentosHook.saving}
        aoGuardar={lancamentosHook.criar}
        aoFechar={() => setPontual(null)}
      />
      <KmAjudasDialog
        pessoa={kmAjudas}
        direitos={kmAjudas ? direitosDaPessoa(calculo.direitosHook.porPessoa, kmAjudas.id) : { km: false, ajudas: false }}
        regra={calculo.regra}
        aGravar={lancamentosHook.saving}
        aoGuardar={lancamentosHook.criarPorQuantidade}
        aoFechar={() => setKmAjudas(null)}
      />
      <AnularLancamentoDialog
        lancamento={paraAnular}
        aGravar={lancamentosHook.saving}
        aoAnular={lancamentosHook.anular}
        aoFechar={() => setParaAnular(null)}
      />
    </div>
  );
}
