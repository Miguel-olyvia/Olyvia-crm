// BMG-Services (16/12): Contratos (avenças) (/edificios/contratos), com a estrutura do protótipo (vContratos): cabeçalho, os 4 KPI
// (contratos ativos, valor mensal, renovações em 60 dias, valor anual), o filtro de estado e a tabela. As tabelas dos contratos
// chegam na fase 3: até lá, KPI a «—» e a tabela só com os cabeçalhos e o estado vazio. Nada de dados de exemplo.
// Decisão: um contrato por serviço e por edifício. «Novo contrato» só na empresa gestora (BMGest, tipo_negocio gestao_fm), como
// «Novo edifício» na Carteira: a BM24 e a BMClean veem os contratos só para leitura (bmg.contratos.editar nunca lhes chega, V4).
import { useEffect, useState, type CSSProperties } from "react";
import { CalendarClock, Euro, FileSignature, Plus, Wallet } from "lucide-react";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { Cabecalho, KpiRico, SeloSoLeitura } from "../pecas";
import { BotaoFase, FASE, TabelaVazia } from "./pecasSemDados";

export const ESTADOS_CONTRATO = ["Ativo", "Em renovação", "Proposta", "Terminado"] as const;
export const COLUNAS_CONTRATOS = [
  "Edifício", "Empresa", "Serviço", "Valor mensal", "Periodicidade", "SLA (urgente / normal)", "Início", "Renovação", "Atualização", "Estado",
] as const;

export function ContratosPagina() {
  const { activeCompany } = useCompany();
  const { tipoNegocio } = useOrgContextoAtivo();
  const gestora = tipoNegocio === "gestao_fm";
  const [estado, setEstado] = useState("");

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Contratos (avenças)"; return () => { document.title = antes; }; }, []);

  return (
    <div className="space-y-6" data-testid="bmg-contratos">
      <Cabecalho
        migalha={gestora ? "Todas as empresas" : activeCompany?.name ?? "Edifícios"}
        titulo={<>Contratos (avenças){gestora ? null : <SeloSoLeitura />}</>}
        texto="Um contrato por serviço e por edifício, com valor mensal, SLA de resposta e atualização anual."
        acoes={gestora ? <BotaoFase fase={FASE.contratos} icone={Plus}>Novo contrato</BotaoFase> : null}
      />

      <div className="bmg-kpis">
        <KpiRico rotulo="Contratos ativos" valor="—" icone={FileSignature} sub="ativos e em renovação" style={{ "--i": 0 } as CSSProperties} />
        <KpiRico rotulo="Valor mensal" valor="—" icone={Euro} sub="soma das avenças ativas" style={{ "--i": 1 } as CSSProperties} />
        <KpiRico rotulo="Renovações em 60 dias" valor="—" icone={CalendarClock} sub="a tratar antes da data" style={{ "--i": 2 } as CSSProperties} />
        <KpiRico rotulo="Valor anual" valor="—" icone={Wallet} sub="valor mensal × 12" style={{ "--i": 3 } as CSSProperties} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-w-[220px] flex-col gap-1 text-sm">
          <span className="sr-only">Estado</span>
          <select className="h-10 rounded-lg border border-input bg-background px-3 text-sm" value={estado} onChange={(e) => setEstado(e.target.value)}>
            <option value="">Todos os estados</option>
            {ESTADOS_CONTRATO.map((e) => <option key={e} value={e}>{e}</option>)}
          </select>
        </label>
      </div>

      <TabelaVazia
        rotulo="Contratos (avenças)"
        colunas={COLUNAS_CONTRATOS}
        titulo="Ainda sem contratos registados."
        texto={`Os contratos chegam na fase ${FASE.contratos}: um por serviço e por edifício, com valor mensal, SLA e renovação.`}
      />
    </div>
  );
}

export default ContratosPagina;
