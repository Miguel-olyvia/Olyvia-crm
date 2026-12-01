/**
 * O detalhe de um ativo (folha lateral larga; no telemóvel ocupa o ecrã inteiro, com os botões fixos em baixo). Num COMPRADO: o valor
 * atual em grande com a regra de depreciação em frase simples, a linha de vida desenhada (compra, hoje, fim), a amortização desde a
 * compra (euros e percentagem, barra, meses decorridos e totais, o mês em que acaba), e em duas colunas o valor e a vida útil, e os
 * dados. Num ALUGADO: a renda mensal em grande, a barra do contrato (início, hoje, fim) e as datas do contrato e quanto já se pagou,
 * sem valor de compra nem amortização. Nos ativos de Pessoas (e no alugado de estrutura) diz também QUEM paga cada mês: a faixa pela
 * ordem do tempo e cada pessoa que o teve, mais a parte da estrutura. O armazém ligado e o valor em produtos aparecem a quem pode. As
 * ações (editar, desativar, reativar) vivem no rodapé, e só para quem pode. Ligar e desligar uma pessoa saíram: o equipamento atribuído
 * no RH cria o ativo sozinho e devolve-se no RH. Um ativo atribuído a uma pessoa não se desativa (a base recusa com ATV17): diz-se
 * porquê em vez de oferecer o botão.
 */
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { dataPt, euros } from "@/components/rh-exemplo/custo/formato";
import { useAtivoLido } from "@/hooks/ativos/useAtivoLido";
import { usePatrimonioOpcoes } from "@/hooks/ativos/usePatrimonioOpcoes";
import { useRequisicoesMaquina } from "@/hooks/ativos/useRequisicoesMaquina";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AmortizacaoAtivo } from "./AmortizacaoAtivo";
import { AnexosPatrimonioSecao } from "./AnexosPatrimonioSecao";
import { ArmazemCasaSecao } from "./ArmazemCasaSecao";
import { ArmazemDoAtivoSecao } from "./ArmazemDoAtivoSecao";
import { AvariasReportadasSecao } from "./AvariasReportadasSecao";
import { AvisoAtivo } from "./AvisoAtivo";
import { Linha, Seccao, TITULO_SECCAO } from "./DetalheBlocos";
import { EtiquetaEstado } from "./EtiquetaEstado";
import { AvisosAlertaAtivo } from "./FaixaAlertasPatrimonio";
import { CaracteristicasDoAtivo } from "./CaracteristicasDoAtivo";
import { FichaDoAtivo, type EstadoLeitura } from "./FichaDoAtivo";
import { KitPecasSecao } from "./KitPecasSecao";
import { LinhasDoAparelhoSecao } from "./LinhasDoAparelhoSecao";
import { LinhaDeVida } from "./LinhaDeVida";
import { PrazosSecao } from "./PrazosSecao";
import { QuemPagaAtivo } from "./QuemPagaAtivo";
import { RequisicaoMaquinaSecao } from "./RequisicaoMaquinaSecao";
import type { AlertaPatrimonio } from "./lib/alertasPatrimonio";
import { avisosDoAtivo, contaDoAtivo, ocupacaoParaConta, repartoDoAtivo, resumoAmortizacao } from "./lib/amortizacaoAtivo";
import { MARCA_VALOR, TOM_GRUPO, iconeDoAtivo, partirTexto } from "./lib/ativosUi";
import { requisicaoDaAberta, ultimoHorimetroDe, type Requisicao } from "./lib/requisicao";
import { estadoDeUso } from "./lib/estadoUso";
import { estadoDoAtivo, fraseDepreciacao, motivoSemValor, vidaRestante, type FraseDepreciacao } from "./lib/resumoAtivo";
import type { Ativo, OpcaoCentroCusto } from "./lib/tipos";
import { valorAtual, vidaEfetivaMeses } from "./lib/valorAtivo";

interface Props {
  ativo: Ativo | null;
  /** O mês em que se calcula o valor atual («AAAA-MM»). */
  mes: string;
  /** Hoje (AAAA-MM-DD): o dia de referência do mês a decorrer. */
  hoje: string;
  centrosCusto: readonly OpcaoCentroCusto[];
  rhOculto: boolean;
  podeEditar: boolean;
  /** Tem `inventory.view` e `products.view_cost`: vê o valor em produtos do armazém ligado. */
  podeVerValorStock: boolean;
  /**
   * Tem `ativos.custos.view`. Falso: a base não devolveu os valores, o detalhe diz «Sem permissão para ver custos» em vez do valor atual, da
   * amortização, do valor de compra, do residual, da manutenção e das rendas, e «Editar» fica desligado (editar mexe nesses valores).
   */
  podeVerCustos?: boolean;
  /** Os ativos a que uma peça do kit se pode ligar (os da organização): a página passa a lista que já leu. */
  candidatosKit?: readonly Ativo[];
  aoFechar: () => void;
  /** Ao fechar a folha, devolve o foco a quem a abriu (a página guarda a origem). */
  aoFecharFoco?: (e: Event) => void;
  aoEditar: (a: Ativo) => void;
  aoDesativar: (a: Ativo) => void;
  aoReativar: (a: Ativo) => void;
  /** Abre «Mudar situação» (P2); o botão só aparece com a situação lida da base (sem ela, a migration ainda não está). */
  aoMudarSituacao?: (a: Ativo) => void;
  /** «Agora» em milissegundos (a página atualiza-o a cada minuto): o «atrasada» das máquinas requisitadas. */
  agoraMs?: number;
  /** Abre o diálogo de requisitar (máquinas de serviço); com o último horímetro conhecido, para o validar antes de enviar. */
  aoRequisitar?: (a: Ativo, ultimoHorimetro: number | null) => void;
  /** Abre o diálogo do regresso da requisição aberta. */
  aoRegistarRegresso?: (r: Requisicao) => void;
  /** Os alertas do património deste ativo (garantia a terminar, revisão a fazer): um aviso por alerta, no topo. A página filtra-os (`alertasDoAtivo`). */
  alertas?: readonly AlertaPatrimonio[];
}

function useFrase() {
  const { t } = useTranslation();
  return (f: FraseDepreciacao): string => {
    switch (f.chave) {
      case "porUso": return t("ativos.frase.porUso");
      case "semVida": return t("ativos.frase.semVida");
      case "semPerda": return t("ativos.frase.semPerda");
      case "perdePouco": return t("ativos.frase.perdePouco", { fim: f.fim });
      case "perdePorMes": return t("ativos.frase.perdePorMes", { valor: euros(f.valor, "—"), fim: f.fim });
      case "aindaNaoComeca": return t("ativos.frase.aindaNaoComeca", { inicio: f.inicio });
      case "completa": return t("ativos.frase.completa", { valor: euros(f.valor, "—") });
      case "desativada": return t("ativos.frase.desativada", { fim: f.fim, valor: euros(f.valor, "—") });
    }
  };
}

type PropsDoAtivo = Omit<Props, "ativo" | "aoFechar" | "aoFecharFoco"> & { a: Ativo };

const NUMERO_GRANDE = "text-4xl font-bold leading-none tracking-tight tabular-nums sm:text-[2.75rem]";

/** O topo de um comprado: o valor atual em grande e a regra de depreciação em frase. */
function TopoComprado({ a, mes }: { a: Ativo; mes: string }) {
  const { t } = useTranslation();
  const frase = useFrase();
  const desativado = a.estado === "desativado";
  const atual = valorAtual(a, mes);
  const rotulo = t(desativado ? "ativos.detalhe.valorDesativado" : "ativos.col.valorAtual");
  return (
    <section aria-label={rotulo}>
      <p data-testid="detalhe-valor-rotulo" className={TITULO_SECCAO}>{rotulo}</p>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <p data-testid="detalhe-valor-atual" className={cn(NUMERO_GRANDE, atual === null && "text-3xl sm:text-4xl")}>
          {atual === null ? t(motivoSemValor(a) === "porUso" ? "ativos.vida.semVida" : "ativos.vida.indefinida") : euros(atual, "—")}
        </p>
        <p data-testid="detalhe-frase" className="text-sm text-muted-foreground">{frase(fraseDepreciacao(a, mes))}</p>
      </div>
    </section>
  );
}

/** O topo de um alugado: a renda mensal em grande (um alugado não tem valor atual). */
function TopoAlugado({ a }: { a: Ativo }) {
  const { t } = useTranslation();
  const [antes, depois] = partirTexto(t("ativos.lista.rendaMes", { valor: MARCA_VALOR }), MARCA_VALOR);
  return (
    <section aria-label={t("ativos.detalhe.rendaRotulo")}>
      <p className={TITULO_SECCAO}>{t("ativos.detalhe.rendaRotulo")}</p>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <p data-testid="detalhe-renda" className="tabular-nums">
          {antes}<span className={NUMERO_GRANDE}>{euros(a.rendaMensal, "—")}</span><span className="text-base font-medium text-muted-foreground">{depois}</span>
        </p>
        <p data-testid="detalhe-frase" className="text-sm text-muted-foreground">{t("ativos.detalhe.rendaFrase")}</p>
      </div>
    </section>
  );
}

function SeccaoValorComprado({ a, mes }: { a: Ativo; mes: string }) {
  const { t } = useTranslation();
  const vida = vidaEfetivaMeses(a);
  const restante = vidaRestante(a, mes);
  const vidaTexto = vida === null
    ? t(motivoSemValor(a) === "porUso" ? "ativos.vida.semVida" : "ativos.vida.indefinida")
    : a.vidaMeses === null
      ? t("ativos.detalhe.vidaDoModelo", { n: vida, anos: a.catEquipamento?.vidaAnos ?? vida / 12 })
      : vida % 12 === 0 ? t("ativos.detalhe.vidaMesesAnos", { n: vida, anos: vida / 12 }) : t("ativos.vida.meses", { n: vida });
  const restanteTexto = !restante
    ? null
    : restante.acabou
      ? t("ativos.detalhe.vidaRestanteAcabou", { fim: restante.fim })
      : restante.meses === 0
        ? t("ativos.detalhe.vidaRestanteUltimo", { fim: restante.fim })
        : t(restante.meses === 1 ? "ativos.detalhe.vidaRestanteUm" : "ativos.detalhe.vidaRestanteValor", { n: restante.meses, fim: restante.fim });
  return (
    <Seccao titulo={t("ativos.detalhe.seccaoValor")}>
      <Linha rotulo={t("ativos.col.valorCompra")} id="detalhe-valor-compra">{euros(a.valorCompra, "—")}</Linha>
      <Linha rotulo={t("ativos.campo.valorResidual")} id="detalhe-residual">{euros(a.valorResidual, "—")}</Linha>
      <Linha rotulo={t("ativos.col.vida")} id="detalhe-vida">{vidaTexto}</Linha>
      {a.vidaOrigem && <Linha rotulo={t("ativos.detalhe.vidaOrigem")} id="detalhe-vida-origem">{t(`ativos.vida.origem.${a.vidaOrigem}`)}</Linha>}
      {restanteTexto && <Linha rotulo={t("ativos.detalhe.vidaRestante")} id="detalhe-vida-restante">{restanteTexto}</Linha>}
      <Linha rotulo={t("ativos.campo.manutencao")} id="detalhe-manutencao">{t("ativos.detalhe.porAno", { valor: euros(a.manutencaoAno, "—") })}</Linha>
    </Seccao>
  );
}

/** O que ocupa o lugar dos valores quando falta `ativos.custos.view`. */
function SemCustos() {
  const { t } = useTranslation();
  return (
    <section data-testid="detalhe-sem-custos" aria-label={t("ativos.custos.semPermissao")}>
      <p className="text-2xl font-bold leading-tight tracking-tight">{t("ativos.custos.semPermissao")}</p>
      <p className="mt-2 max-w-prose text-sm text-muted-foreground">{t("ativos.custos.semPermissaoAjuda")}</p>
    </section>
  );
}

/** As datas do contrato e quanto já se pagou (a renda inteira de cada mês que o contrato tocou, até hoje). Sem custos, só as datas. */
function SeccaoAluguer({ a, pago, custos }: { a: Ativo; pago: { valor: number; meses: number } | null; custos: boolean }) {
  const { t } = useTranslation();
  return (
    <Seccao titulo={t("ativos.detalhe.seccaoAluguer")}>
      <Linha rotulo={t("ativos.aluguer.inicio")} id="detalhe-inicio-aluguer">{a.inicioAluguer ? dataPt(a.inicioAluguer) : "—"}</Linha>
      <Linha rotulo={t("ativos.aluguer.fim")} id="detalhe-fim-aluguer">{a.fimAluguer ? dataPt(a.fimAluguer) : t("ativos.aluguer.semFim")}</Linha>
      {custos && pago && <Linha rotulo={t("ativos.aluguer.meses")} id="detalhe-aluguer-meses">{pago.meses}</Linha>}
      {custos && pago && <Linha rotulo={t("ativos.aluguer.pago")} id="detalhe-aluguer-pago">{euros(pago.valor, "—")}</Linha>}
      {custos && <Linha rotulo={t("ativos.campo.manutencao")} id="detalhe-manutencao">{t("ativos.detalhe.porAno", { valor: euros(a.manutencaoAno, "—") })}</Linha>}
    </Seccao>
  );
}

function DetalheDoAtivo({ a, mes, hoje, centrosCusto, rhOculto, podeEditar, podeVerValorStock, podeVerCustos = true, candidatosKit = [], aoEditar, aoDesativar, aoReativar, aoMudarSituacao, agoraMs, aoRequisitar, aoRegistarRegresso, alertas = [] }: PropsDoAtivo) {
  const { t } = useTranslation();
  const servico = a.grupo === "servico";
  // As requisições só se pedem para uma máquina de serviço (`ativos.view`); a leitura é tolerante e nunca rebenta o detalhe.
  const requisicoes = useRequisicoesMaquina(a.id, servico);
  const aberta = a.requisicaoAberta ?? null;
  const agora = agoraMs ?? Date.now();
  const semArmazemCasa = !a.armazemCasa || a.armazemCasa.apagado;
  // A lista só traz o id da pessoa; o nome vem de `rpc_ativo_ler`. Pede-se sempre (o nome do fornecedor, o kit e os prazos também só vêm dela);
  // quem espera nomes de pessoas (ficha de Pessoas com o RH a mostrar nomes) continua a ver o estado da leitura, os outros não.
  const quereNomes = a.grupo === "pessoa" && !rhOculto;
  const lido = useAtivoLido(a.id, true);
  const ocupacoes = lido.ativo?.ocupacoes ?? a.ocupacoes;
  // Os fornecedores e o valor de corte só se pedem a quem edita (é para escolher fornecedor e ligar peças).
  const { opcoes: opcoesPatrimonio } = usePatrimonioOpcoes(podeEditar);
  const extras = lido.ativo;
  const comExtras: Ativo = {
    ...a, fornecedorNome: extras?.fornecedorNome ?? null, fornecedorApagado: extras?.fornecedorApagado, podeVerFornecedores: extras?.podeVerFornecedores,
    kitPecas: extras?.kitPecas, linhas: extras?.linhas, prazos: extras?.prazos, ultimosPrazos: extras?.ultimosPrazos, anexos: extras?.anexos, avarias: extras?.avarias,
  };
  // O estado da leitura completa, para todos os grupos: o fornecedor, o kit e os prazos só vêm dela, e não se escondem sem aviso. Sem ativo e sem
  // carregar (defeito, recusa ou RPC por aplicar) conta como falhada: a ficha fica como a lista, e diz-se.
  const leitura: EstadoLeitura = lido.aCarregar ? "carregar" : extras ? "ok" : "falhou";
  const conta = contaDoAtivo(a);
  const alugado = a.forma === "alugado";
  const resumo = conta?.forma === "comprado" ? resumoAmortizacao(conta, mes) : null;
  const pago = conta ? repartoDoAtivo(conta, ocupacoes.map(ocupacaoParaConta), mes, hoje).total : null;
  const mostraQuemPaga = podeVerCustos && conta !== null && (a.grupo === "pessoa" || (alugado && a.grupo === "estrutura"));
  const avisos = avisosDoAtivo(a, hoje);
  const centro = a.centroCustoId ? (centrosCusto.find((c) => c.id === a.centroCustoId)?.nome ?? "—") : "—";
  const tipo = a.tipo && a.grupo !== "servico" ? t(`ativos.tipo.${a.grupo}.${a.tipo}`) : null;
  const motivo = a.desativadoMotivo ? t(`ativos.desativar.motivo.${a.desativadoMotivo}`).toLowerCase() : "";
  const desativado = a.estado === "desativado";
  const BOTAO = cn("min-h-11 flex-1 rounded-xl px-5 font-semibold sm:flex-none", FOCO);
  const Icone = iconeDoAtivo(a.grupo, a.tipo);
  const pessoa = rhOculto
    ? t("ativos.pessoa.rhOculto")
    : a.atribuicao
      ? (a.atribuicao.entrega ? t("ativos.pessoa.nomeDesde", { nome: a.atribuicao.pessoaNome ?? "—", data: dataPt(a.atribuicao.entrega) }) : (a.atribuicao.pessoaNome ?? "—"))
      : a.ligado ? t("ativos.pessoa.ligado") : t("ativos.pessoa.semAtribuicao");
  const temLinhaDeVida = podeVerCustos && (alugado ? a.inicioAluguer !== null : resumo !== null);

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="space-y-5 px-4 pb-8 pt-6 sm:space-y-6 sm:px-8 sm:pt-8">
          <SheetHeader className="space-y-0 text-left">
            <div className="flex items-start gap-4 pr-8">
              <span aria-hidden="true" className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-2xl", TOM_GRUPO[a.grupo], desativado && "grayscale")}>
                <Icone className="h-7 w-7" />
              </span>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <SheetTitle className="break-words text-2xl font-bold tracking-tight">{a.nome}</SheetTitle>
                  <EtiquetaEstado estado={estadoDoAtivo(a)} uso={estadoDeUso(a)} />
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <SheetDescription>{[t(`ativos.grupo.${a.grupo}`), tipo, alugado ? t("ativos.forma.etiqueta.alugado") : null].filter(Boolean).join(" · ")}</SheetDescription>
                  {a.codigo && <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary dark:bg-primary/20 dark:text-violet-300">{a.codigo}</span>}
                </div>
              </div>
            </div>
          </SheetHeader>

          {avisos.map((aviso) => (
            <AvisoAtivo key={aviso} tom="aviso" role="note" data-testid={`detalhe-aviso-${aviso}`}>{t(`ativos.aviso.${aviso}`)}</AvisoAtivo>
          ))}
          <AvisosAlertaAtivo alertas={alertas} />

          {desativado && (
            <p data-testid="detalhe-desativado" className="rounded-xl border border-dashed bg-muted/30 p-3 text-sm">
              {a.desativadoEm ? `${t("ativos.detalhe.desativadoEm", { data: dataPt(a.desativadoEm), motivo })} ` : ""}
              {a.desativadoNota && <span>{a.desativadoNota}</span>}
            </p>
          )}

          <div className="space-y-5 rounded-2xl border bg-muted/30 p-4 sm:p-6">
            {!podeVerCustos ? <SemCustos /> : alugado ? <TopoAlugado a={a} /> : <TopoComprado a={a} mes={mes} />}
            {temLinhaDeVida && <LinhaDeVida a={a} mes={mes} resumo={resumo} pago={pago?.valor ?? null} />}
            {podeVerCustos && resumo && <AmortizacaoAtivo resumo={resumo} desativado={desativado} />}
          </div>

          {mostraQuemPaga && conta && (
            <QuemPagaAtivo
              conta={conta} grupo={a.grupo} ocupacoes={ocupacoes} mes={mes} hoje={hoje} rhOculto={rhOculto}
              nomes={quereNomes ? (lido.aCarregar ? "aCarregar" : lido.falhou ? "falhou" : "ok") : "ok"}
              podeEntregar={a.grupo === "pessoa" && !rhOculto && !desativado && !a.ligado && !a.atribuicao}
            />
          )}

          <div className="grid items-start gap-4 md:grid-cols-2">
            {alugado ? <SeccaoAluguer a={a} pago={pago} custos={podeVerCustos} /> : podeVerCustos ? <SeccaoValorComprado a={a} mes={mes} /> : null}
            <div className="space-y-4">
              <Seccao titulo={t("ativos.detalhe.seccaoDados")}>
                {!alugado && a.dataCompra && <Linha rotulo={t("ativos.col.compra")} id="detalhe-data-compra">{dataPt(a.dataCompra)}</Linha>}
                {a.grupo === "servico" && <Linha rotulo={t("ativos.col.modelo")} id="detalhe-equipamento">{a.catEquipamento?.nome ?? "—"}</Linha>}
                {a.grupo === "pessoa" && <Linha rotulo={t("ativos.col.pessoa")} id="detalhe-pessoa">{pessoa}</Linha>}
                <Linha rotulo={t("ativos.col.localizacao")} id="detalhe-localizacao">{a.localizacao ?? "—"}</Linha>
                <Linha rotulo={t("ativos.campo.centroCusto")} id="detalhe-centro">{centro}</Linha>
                {a.numSerie && <Linha rotulo={t("ativos.campo.numSerie")} id="detalhe-serie">{a.numSerie}</Linha>}
              </Seccao>
              <ArmazemDoAtivoSecao ativo={a} podeVerValor={podeVerValorStock} />
            </div>
          </div>

          <FichaDoAtivo a={comExtras} leitura={leitura} />
          <CaracteristicasDoAtivo ativo={a} podeEditar={podeEditar && !desativado} />

          {/* O kit e os prazos vêm de `rpc_ativo_ler`: enquanto carrega reserva-se o espaço (sem saltos), se falhou diz-se, e só depois de lida
              aparecem as secções (nunca vazias a prometer o que não existe). */}
          {leitura === "carregar" && (
            <div
              role="status" aria-busy="true" data-testid="detalhe-leitura-carregar"
              className="flex min-h-40 items-center justify-center rounded-2xl border border-dashed bg-muted/20 p-4 text-sm text-muted-foreground"
            >
              {t("ativos.detalhe.leituraACarregar")}
            </div>
          )}
          {leitura === "falhou" && (
            <AvisoAtivo tom="aviso" role="note" data-testid="detalhe-leitura-falhou">{t("ativos.detalhe.leituraFalhou")}</AvisoAtivo>
          )}
          {leitura === "ok" && a.grupo === "pessoa" && a.tipo === "ferramentas" && (
            <KitPecasSecao ativo={comExtras} podeEditar={podeEditar && !desativado} podeVerCustos={podeVerCustos} valorCorte={opcoesPatrimonio?.valorCorteKit ?? 100} candidatos={candidatosKit} />
          )}
          {leitura === "ok" && a.grupo === "pessoa" && a.tipo === "telemovel" && comExtras.linhas && <LinhasDoAparelhoSecao linhas={comExtras.linhas} />}
          {leitura === "ok" && <PrazosSecao ativo={comExtras} podeEditar={podeEditar && !desativado} hoje={hoje} fornecedores={opcoesPatrimonio?.fornecedores ?? []} />}
          {/* Os documentos e as fotos (P6): a lista vem de `rpc_ativo_ler` e só aparece se a base a mandou; a fatura e o contrato só a quem vê custos. */}
          {leitura === "ok" && comExtras.anexos && (
            <AnexosPatrimonioSecao alvo="ativo" alvoId={a.id} anexos={comExtras.anexos} podeEditar={podeEditar && !desativado} podeVerCustos={podeVerCustos} />
          )}

          {/* As avarias que os colaboradores reportaram (a descrição só vem a quem tem `ativos.edit`, a mesma regra do histórico): só a quem gere os ativos e depois de a ficha estar lida. */}
          {leitura === "ok" && podeEditar && comExtras.avarias && <AvariasReportadasSecao avarias={comExtras.avarias} />}

          {servico && (
            <div className="grid items-start gap-4 md:grid-cols-2">
              <ArmazemCasaSecao ativo={a} podeEditar={podeEditar} />
              <RequisicaoMaquinaSecao
                ativo={a} requisicoes={requisicoes.requisicoes} aCarregar={requisicoes.aCarregar} indisponivel={requisicoes.indisponivel}
                truncado={requisicoes.truncado} agoraMs={agora}
              />
            </div>
          )}

          {a.notas && (
            <section className="rounded-2xl border bg-card p-4 sm:p-5">
              <h3 className={TITULO_SECCAO}>{t("ativos.campo.notas")}</h3>
              <p className="mt-2 whitespace-pre-line text-sm">{a.notas}</p>
            </section>
          )}
        </div>
      </div>

      {podeEditar && (
        <div className="flex flex-wrap items-center gap-3 border-t bg-background px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 sm:px-8">
          {desativado ? (
            <Button type="button" onClick={() => aoReativar(a)} className={cn(BOTAO, "sm:ml-auto")}>{t("ativos.acao.reativar")}</Button>
          ) : (
            <>
              {servico && !aberta && (
                <>
                  <Button
                    type="button" onClick={() => aoRequisitar?.(a, ultimoHorimetroDe(requisicoes.requisicoes))} disabled={semArmazemCasa}
                    aria-describedby={semArmazemCasa ? "detalhe-requisitar-motivo" : undefined} className={BOTAO}
                  >
                    {t("ativos.requisicao.botao")}
                  </Button>
                  {semArmazemCasa && (
                    <p id="detalhe-requisitar-motivo" className="min-w-0 basis-full text-xs text-muted-foreground">
                      {t(a.armazemCasa?.apagado ? "ativos.maquina.apagadoMotivo" : "ativos.maquina.semArmazemMotivo")}
                    </p>
                  )}
                </>
              )}
              {servico && aberta && (
                <Button
                  type="button" onClick={() => aoRegistarRegresso?.(requisicoes.requisicoes.find((r) => r.estado === "aberta" && r.id === aberta.id) ?? requisicaoDaAberta(a, aberta))}
                  className={BOTAO}
                >
                  {t("ativos.regresso.botao")}
                </Button>
              )}
              {a.situacao && aoMudarSituacao && (
                <Button type="button" variant="outline" onClick={() => aoMudarSituacao(a)} className={BOTAO}>{t("ativos.situacao.acao")}</Button>
              )}
              {a.ligado
                ? <p data-testid="detalhe-desativar-bloqueado" className="min-w-0 basis-full text-xs text-muted-foreground sm:flex-1 sm:basis-auto">{t("ativos.detalhe.desativarBloqueado")}</p>
                : aberta
                  ? <p data-testid="detalhe-desativar-requisitada" className="min-w-0 basis-full text-xs text-muted-foreground sm:flex-1 sm:basis-auto">{t("ativos.requisicao.desativarBloqueado")}</p>
                  : <Button type="button" variant="outline" onClick={() => aoDesativar(a)} className={cn(BOTAO, "sm:ml-auto")}>{t("ativos.acao.desativar")}</Button>}
              <Button
                type="button" onClick={() => aoEditar(a)} disabled={!podeVerCustos}
                aria-describedby={podeVerCustos ? undefined : "detalhe-editar-motivo"} className={BOTAO}
              >
                {t("ativos.acao.editar")}
              </Button>
              {!podeVerCustos && (
                <p id="detalhe-editar-motivo" className="min-w-0 basis-full text-xs text-muted-foreground">{t("ativos.custos.semPermissaoEditar")}</p>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}

export function AtivoDetalhe({ ativo, aoFechar, aoFecharFoco, ...resto }: Props) {
  return (
    <Sheet open={ativo !== null} onOpenChange={(aberto) => !aberto && aoFechar()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-[860px]" onCloseAutoFocus={aoFecharFoco}>
        {ativo && <DetalheDoAtivo a={ativo} {...resto} />}
      </SheetContent>
    </Sheet>
  );
}
