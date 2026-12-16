// BMG-Services (16/12): Faturação (/edificios/faturacao), com a estrutura do protótipo (vFaturacao): cabeçalho, os 4 KPI, as avenças
// do mês, os extras fora de contrato, a cobrança por condomínio e as faturas registadas. Decisão: a faturação é SÓ controlo interno
// — a fatura é emitida no software certificado; aqui marca-se o que já foi faturado (nunca «Emitir fatura»). As tabelas chegam na
// fase 3: até lá, KPI a «—» e as tabelas com os cabeçalhos e o estado vazio. Exceção: «Extras por faturar» e a tabela «Extras fora
// de contrato» já vêm do servidor (bmg_ler_ocorrencias, uma só leitura: o KPI e as linhas com a mesma regra), só para quem vê as
// ocorrências; «Faturado» fica «Por faturar» até ao registo da fase 3.
import { useEffect, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { AlarmClock, CalendarDays, CheckCheck, Info, ReceiptText, Wallet } from "lucide-react";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { Cabecalho, Carregando, EmPreparacao, ErroLeitura, KpiRico, PERM_BMG, Seccao, useTemBmg } from "../pecas";
import { BotaoFase, FASE, NotaApoio, TabelaVazia } from "../contratos/pecasSemDados";
import { COLUNAS_EXTRAS, TabelaExtras } from "./TabelaExtras";
import { useExtrasFaturacao } from "./useExtrasFaturacao";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** «dezembro» e «dezembro de 2026» do mês corrente. */
export function mesCorrente(d: Date = new Date()): { curto: string; longo: string } {
  const m = MESES[d.getMonth()] ?? "";
  return { curto: m, longo: `${m} de ${d.getFullYear()}` };
}

const KPI_EXTRAS = { rotulo: "Extras por faturar", icone: ReceiptText, sub: "fora do contrato, com valor", style: { "--i": 2 } as CSSProperties };


export function FaturacaoPagina() {
  const tem = useTemBmg();
  const { activeCompany } = useCompany();
  const { tipoNegocio } = useOrgContextoAtivo();
  const grupo = tipoNegocio === "gestao_fm";
  const verOcorrencias = tem(PERM_BMG.ocorrenciasVer);
  const mes = mesCorrente();
  const extras = useExtrasFaturacao(verOcorrencias);
  const nExtras = verOcorrencias ? extras.kpi : null;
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
      />
      <NotaApoio icone={Info}>
        Controlo interno: a fatura é emitida no software de faturação certificado. Aqui regista-se o que já foi faturado e o que está por cobrar.
      </NotaApoio>

      <div className="bmg-kpis">
        <KpiRico rotulo={`A faturar em ${mes.curto}`} valor="—" icone={Wallet} sub="avenças do mês" style={{ "--i": 0 } as CSSProperties} />
        <KpiRico rotulo="Por faturar" valor="—" icone={CalendarDays} sub="avenças do mês por marcar" style={{ "--i": 1 } as CSSProperties} />
        <KpiRico {...KPI_EXTRAS} valor={nExtras ?? "—"} tom={nExtras ? "alerta" : undefined} />
        <KpiRico rotulo="Em atraso" valor="—" icone={AlarmClock} sub="cobrança vencida" style={{ "--i": 3 } as CSSProperties} />
      </div>

      <Seccao titulo={`Avenças de ${mes.longo}`} texto="Contratos a faturar este mês"
        acoes={<BotaoFase fase={FASE.faturacao} icone={CheckCheck} tamanho="default">Marcar como faturado</BotaoFase>}>
        <TabelaVazia rotulo={`Avenças de ${mes.longo}`} colunas={["Edifício", "Empresa", "Serviço", "Periodicidade", "Valor", "Fatura"]}
          titulo="Sem avenças a faturar este mês."
          texto={`As avenças vêm dos contratos, que chegam na fase ${FASE.faturacao}.`} />
      </Seccao>

      <Seccao titulo="Extras fora de contrato" texto="Ocorrências marcadas como fora da avença, com orçamento">
        {!verOcorrencias ? (
          <TabelaVazia rotulo="Extras fora de contrato" colunas={COLUNAS_EXTRAS}
            titulo="Sem acesso às ocorrências."
            texto="Os extras fora de contrato são ocorrências: aparecem aqui a quem as pode ver." />
        ) : extras.emPreparacao ? <EmPreparacao />
          : extras.erro ? <ErroLeitura erro={extras.erro} aoTentar={() => void extras.recarregar()} />
          : extras.carregando ? <Carregando texto="A ler os extras…" />
          : (
            <>
              <TabelaExtras extras={extras.extras}
                vazio={{ titulo: "Sem extras por faturar.", texto: <>Os extras são as ocorrências fora do contrato com orçamento, nas {ligOcorrencias}.</> }} />
              {extras.incompleta ? (
                <p className="text-xs text-muted-foreground">Há demasiadas ocorrências para ler de uma vez: a lista pode não ter todos os extras do indicador.</p>
              ) : null}
              <p className="text-xs text-muted-foreground">Marcar um extra como faturado chega na fase {FASE.faturacao}.</p>
            </>
          )}
      </Seccao>

      <Seccao titulo="Cobrança por condomínio" texto="Pago ou em atraso, por edifício">
        <TabelaVazia rotulo="Cobrança por condomínio" colunas={["Condomínio", "Faturado", "Em atraso", "Estado"]}
          titulo="Ainda sem faturas registadas."
          texto={`A cobrança por condomínio chega na fase ${FASE.faturacao}.`} />
      </Seccao>

      <Seccao titulo="Faturas registadas" texto="O número da fatura emitida no software certificado">
        <TabelaVazia rotulo="Faturas registadas" colunas={["Número", "Edifício", "Empresa", "Tipo", "Mês", "Valor", "Cobrança"]}
          titulo="Ainda sem faturas registadas."
          texto={`O registo das faturas chega na fase ${FASE.faturacao}.`} />
      </Seccao>
    </div>
  );
}

export default FaturacaoPagina;
