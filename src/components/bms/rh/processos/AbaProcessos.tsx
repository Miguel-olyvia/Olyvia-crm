// O separador «Processos» da ficha: tudo o que se faz com uma pessoa fora do dia a dia, da entrada à saída (manual do RH).
import { useState } from "react";
import type { AbaProps } from "@/components/rh-exemplo/ficha/AbasPessoa";
import { useCompany } from "@/contexts/CompanyContext";
import { useTranslation } from "@/hooks/useTranslation";
import { Pastilhas } from "../../pecas";
import { useAcoesRh } from "../dadosRh";
import { AvisosDaPessoa } from "./AvisosDaPessoa";
import type { PessoaProcessos } from "./contexto";
import { Documentos } from "./Documentos";
import { Equipamento } from "./Equipamento";
import { Disciplina, Formacao } from "./FormacaoEDisciplina";
import { Listas } from "./Listas";
import { Saida } from "./Saida";
import { Saude } from "./Saude";

const PARTES = [{ id: "entrada", nome: "Entrada" }, { id: "saude", nome: "Saúde" }, { id: "formacao", nome: "Formação" }, { id: "disciplina", nome: "Disciplina" }, { id: "saida", nome: "Saída" }] as const;
type Parte = (typeof PARTES)[number]["id"];

export default function AbaProcessos({ ficha, pessoa, ctx, aoMudarAba, naSaida = false }: AbaProps & { aoMudarAba: (aba: string) => void; naSaida?: boolean }) {
  const { t } = useTranslation();
  const { activeCompany } = useCompany();
  const { refazer } = useAcoesRh();
  const vinculo = ficha.vinculos.find((v) => v.estado === "activo" || v.estado === "suspenso") ?? ficha.vinculos.find((v) => v.estado === "futuro") ?? null;
  const [parte, setParte] = useState<Parte>(naSaida || vinculo?.fim_decisao === "terminar" ? "saida" : "entrada");
  const nomeTipoContrato = vinculo ? t(`hr.tipoContrato.${vinculo.tipo_contrato}`) : "";
  const cargo = ctx.cargos.find((c) => c.id === pessoa.cargo_id)?.nome ?? pessoa.cargo;
  const p: PessoaProcessos = {
    id: pessoa.id, cargoId: pessoa.cargo_id, email: pessoa.email_pessoal ?? pessoa.email_trabalho,
    quem: { nome: pessoa.nome_completo, empresa: activeCompany?.name ?? "", cargo, local: ctx.locais.find((l) => l.id === pessoa.local_id)?.nome ?? pessoa.local_trabalho },
    vinculo, antiguidade: pessoa.data_antiguidade, tipoContrato: nomeTipoContrato,
    salarioMensal: ctx.trabalho.podeVerRetribuicao && ctx.salarioActual?.periodicidade === "mensal" ? Number(ctx.salarioActual.salarioBase) : null,
    pode: ctx.hasPermission, abrirAba: aoMudarAba,
    mudou: () => { void ficha.refresh(); void refazer(); },
  };
  return (
    <div className="space-y-4">
      <AvisosDaPessoa p={p} nomeTipoContrato={nomeTipoContrato} irParaSaida={() => setParte("saida")} />
      <Pastilhas rotulo="Partes dos processos" valor={parte} opcoes={PARTES} aoMudar={setParte} className="max-w-full" />
      {parte === "entrada" ? <><Listas p={p} quais={["admissao", "acolhimento"]} /><Documentos p={p} /><Equipamento p={p} /></> : null}
      {parte === "saude" ? <Saude p={p} /> : null}
      {parte === "formacao" ? <Formacao p={p} /> : null}
      {parte === "disciplina" ? <Disciplina p={p} /> : null}
      {parte === "saida" ? <><Saida p={p} nomeTipoContrato={nomeTipoContrato} /><Listas p={p} quais={["saida"]} /></> : null}
    </div>
  );
}
