// BMG-Services (16/12): Faturação (/edificios/faturacao), com a estrutura do protótipo (vFaturacao): cabeçalho, os 4 KPI, as avenças
// do mês, os extras fora de contrato, a cobrança por condomínio e as faturas registadas. Decisão: a faturação é SÓ controlo interno
// — a fatura é emitida no software certificado; aqui marca-se o que já foi faturado (nunca «Emitir fatura»). As tabelas chegam na
// fase 3: até lá, KPI a «—» e as tabelas com os cabeçalhos e o estado vazio. Única exceção: «Extras por faturar» já vem do servidor
// (os KPI das ocorrências, bmg_ler_ocorrencias), só para quem vê as ocorrências.
import { useEffect, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { AlarmClock, CalendarDays, CheckCheck, Info, ReceiptText, Wallet } from "lucide-react";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { useOcorrencias } from "@/hooks/bmg/useOcorrencias";
import { Cabecalho, KpiRico, PERM_BMG, Seccao, useTemBmg } from "../pecas";
import { BotaoFase, FASE, NotaApoio, TabelaVazia } from "../contratos/pecasSemDados";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** «dezembro» e «dezembro de 2026» do mês corrente. */
export function mesCorrente(d: Date = new Date()): { curto: string; longo: string } {
  const m = MESES[d.getMonth()] ?? "";
  return { curto: m, longo: `${m} de ${d.getFullYear()}` };
}

const KPI_EXTRAS = { rotulo: "Extras por faturar", icone: ReceiptText, sub: "fora do contrato, com valor", style: { "--i": 2 } as CSSProperties };

/** «Extras por faturar» dos KPI das ocorrências (o mesmo pedido da página Ocorrências). Só se monta para quem vê as ocorrências. */
function KpiExtrasLido() {
  const { kpis } = useOcorrencias({ estado: "abertas" }, 0);
  const n = kpis ? kpis.extras_por_faturar ?? 0 : null;
  return <KpiRico {...KPI_EXTRAS} valor={n ?? "—"} tom={n ? "alerta" : undefined} />;
}

export function FaturacaoPagina() {
  const tem = useTemBmg();
  const { activeCompany } = useCompany();
  const { tipoNegocio } = useOrgContextoAtivo();
  const grupo = tipoNegocio === "gestao_fm";
  const verOcorrencias = tem(PERM_BMG.ocorrenciasVer);
  const mes = mesCorrente();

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
        {verOcorrencias ? <KpiExtrasLido /> : <KpiRico {...KPI_EXTRAS} valor="—" />}
        <KpiRico rotulo="Em atraso" valor="—" icone={AlarmClock} sub="cobrança vencida" style={{ "--i": 3 } as CSSProperties} />
      </div>

      <Seccao titulo={`Avenças de ${mes.longo}`} texto="Contratos a faturar este mês"
        acoes={<BotaoFase fase={FASE.faturacao} icone={CheckCheck} tamanho="default">Marcar como faturado</BotaoFase>}>
        <TabelaVazia rotulo={`Avenças de ${mes.longo}`} colunas={["Edifício", "Empresa", "Serviço", "Periodicidade", "Valor", "Fatura"]}
          titulo="Sem avenças a faturar este mês."
          texto={`As avenças vêm dos contratos, que chegam na fase ${FASE.faturacao}.`} />
      </Seccao>

      <Seccao titulo="Extras fora de contrato" texto="Ocorrências marcadas como fora da avença, com orçamento">
        <TabelaVazia rotulo="Extras fora de contrato" colunas={["Ocorrência", "Edifício", "Empresa", "Estado", "Orçamento", "Faturado"]}
          titulo="Ainda sem registo de extras faturados."
          texto={<>Marcar um extra como faturado chega na fase {FASE.faturacao}. Os extras fora de contrato já estão nas{" "}
            {verOcorrencias ? <Link to="/edificios/ocorrencias" className="font-medium underline underline-offset-2">Ocorrências</Link> : "Ocorrências"}.</>} />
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
