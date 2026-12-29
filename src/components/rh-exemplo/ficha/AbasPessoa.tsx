// O conteúdo das três primeiras abas da ficha de RH (Visão geral, Detalhes laborais e Detalhes pessoais): os mesmos componentes
// de sempre; só o contentor mudou (painel lateral em vez de página).
import { Card, CardContent } from "@/components/ui/card";
import { PessoaOficiosObraCard } from "@/components/rh-exemplo/hooks/PessoaOficiosObraCardReal";
import { PessoaAgendaObraCard } from "@/components/rh-exemplo/hooks/PessoaAgendaObraCardReal";
import { CartaoAdmissaoDaFicha } from "@/components/rh-exemplo/hooks/CartaoAdmissaoDaFicha";
import type { ResumoConvite } from "@/components/rh-exemplo/hooks/useConviteAdmissaoResumo";
import { PessoaLaboraisTab } from "@/components/rh-exemplo/PessoaLaboraisTab";
import { PessoaOutrosDadosCard } from "@/components/rh-exemplo/hooks/PessoaOutrosDadosReal";
import { PessoaPessoaisTab } from "@/components/rh-exemplo/PessoaPessoaisTab";
import { PessoaVisaoGeralTab } from "@/components/rh-exemplo/PessoaVisaoGeralTab";
import type { usePessoa } from "@/components/rh-exemplo/hooks/usePessoa";
import type { Pessoa } from "@/components/rh-exemplo/tipos";
import { OFICIOS_EM_PILULA } from "@/components/rh-exemplo/visual/estilos";
import { useTextosDeServicos } from "@/contexts/TextosDeServicosContext";
import { useTranslation } from "@/hooks/useTranslation";
import type { ContextoFicha } from "./useContextoFicha";

export interface AbaProps {
  ficha: ReturnType<typeof usePessoa>;
  pessoa: Pessoa;
  ctx: ContextoFicha;
}

export function SemAcesso() {
  const { t } = useTranslation();
  return (
    <Card>
      <CardContent className="py-12 text-center text-sm text-muted-foreground">{t("hr.semAcesso")}</CardContent>
    </Card>
  );
}

export function AbaVisaoGeral({ ficha, pessoa, ctx, aoAbrirAba, resumoConvite }: AbaProps & { aoAbrirAba: (aba: string) => void; resumoConvite: ResumoConvite | null }) {
  return (
    <div className="space-y-4">
      <CartaoAdmissaoDaFicha
        pessoaId={pessoa.id} nome={pessoa.nome_completo} cargo={ctx.cargos.find((c) => c.id === pessoa.cargo_id)?.nome ?? pessoa.cargo ?? null}
        resumo={resumoConvite} aoAbrirFicha={() => aoAbrirAba("visaoGeral")}
      />
      {/* 14/12: o cartão do Portal do colaborador vive só em Documentos. */}
      <PessoaVisaoGeralTab
        pessoa={pessoa} reportaANome={ctx.reportaANome} entidadeLegalNome={ctx.entidadeLegalNome} vinculos={ficha.vinculos}
        horarioRealizado={ficha.horarioRealizado} retribuicao={ficha.retribuicao} podeVerRealizado={ctx.trabalho.podeVerRealizado}
        podeVerAusencias={ctx.podeVerAusenciasResumo} podeVerRetribuicao={ctx.trabalho.podeVerRetribuicao} onAbrirSeparador={aoAbrirAba}
      />
    </div>
  );
}

export function AbaLaborais({ ficha, pessoa, ctx, aoMudarCargo, aoAbrirContratos }: AbaProps & { aoMudarCargo: () => void; aoAbrirContratos?: () => void }) {
  const w = ctx.trabalho;
  const deServicos = useTextosDeServicos();
  if (!w.podeVerLaborais) return <SemAcesso />;
  return (
    <div className="space-y-4">
    <PessoaLaboraisTab
      pessoa={pessoa} colegas={ctx.colegas.map((c) => ({ id: c.id, nome_completo: c.nome_completo }))}
      locais={ctx.locais} locaisALoad={ctx.locaisALoad} cargos={ctx.cargos} periodosDosCargos={ctx.periodosDosCargos}
      periodosLoading={ctx.cargosPorChegar} periodosError={ctx.periodosError} podeCorrigirRetribuicao={w.podeCorrigirRetribuicao}
      podeVerRetribuicao={w.podeVerRetribuicao} podeEditarRetribuicao={w.podeEditarRetribuicao}
      temRetribuicao={ficha.retribuicao !== null} salarioActual={ctx.salarioActual} onCargoMudou={aoMudarCargo}
      entidadeLegalNome={ctx.entidadeLegalNome} estadoContratoDerivado={ctx.estadoContratoDerivado} podeEditar={w.podeEditarLaborais}
      semContrato={w.podeVerVinculos === true && (ficha.vinculos ?? []).length === 0}
      contratosACarregar={ficha.loading === true}
      onAbrirContratos={w.podeVerVinculos === true ? aoAbrirContratos : undefined}
      saving={ficha.saving} onGuardar={ficha.savePessoa} vinculoActivoId={ctx.vinculoActivoId}
      podeVerAfectacoes={ctx.podeVerAfectacoesEfectivo} podeEditarAfectacoes={w.podeEditarAfectacoes}
      podeCorrigirAfectacoes={w.podeCorrigirAfectacoes} podeEditarHorario={w.podeEditarHorario} podeVerColocacao={w.podeVerColocacao}
      podeEditarColocacao={w.podeEditarColocacao} podeCorrigirColocacao={w.podeCorrigirColocacao}
    />
    {/* 28/10: os ofícios de obra da pessoa (o mesmo cartão do /rh): é daqui que o Catálogo e o orçamento tiram os técnicos.
        A chave com o cargo relê o cartão quando o cargo muda (os ofícios herdados e se é técnica vêm do cargo, 20261231998000). */}
    {/* Aspeto novo (lote 2): cada ofício em pílula, só por classes herdadas (o cartão do RH real fica igual no /rh). */}
    <div className={`empty:hidden ${OFICIOS_EM_PILULA}`}>
      <PessoaOficiosObraCard
        key={`${pessoa.id}:${pessoa.cargo_id ?? ""}`}
        pessoaId={pessoa.id} organizationId={pessoa.organization_id} podeEditar={w.podeEditarLaborais}
      />
    </div>
    {/* 28/10 (20261231999000): as tarefas de obra da pessoa, do plano da obra de cada negócio. As empresas BMG não têm plano de
        obra: os serviços delas estão na Agenda e em Técnicos, e este cartão diria sempre que não há nada. */}
    {!deServicos && <PessoaAgendaObraCard pessoaId={pessoa.id} organizationId={pessoa.organization_id} />}
    </div>
  );
}

export function AbaPessoais({ ficha, pessoa, ctx }: AbaProps) {
  return (
    <div className="space-y-4">
    <PessoaPessoaisTab
      pessoaId={pessoa.id} organizationId={pessoa.organization_id} dadosPessoais={ficha.dadosPessoais}
      identificacao={ficha.identificacao} morada={ficha.morada} emergencia={ficha.emergencia} bancarios={ficha.bancarios}
      saude={ficha.saude} fardamento={ficha.fardamento} emailPessoal={pessoa.email_pessoal} permissoes={ctx.permissoes}
      saving={ficha.saving} onGuardarDadosPessoais={ficha.saveDadosPessoais} onGuardarPessoa={ficha.savePessoa}
      onGuardarIdentificacao={ficha.saveIdentificacao} onGuardarMorada={ficha.saveMorada}
      onGuardarEmergencia={ficha.saveEmergencia} onGuardarSaude={ficha.saveSaude} onGuardarFardamento={ficha.saveFardamento}
      onRevelarNiss={ficha.revelarNiss} onDefinirNiss={ficha.definirNiss} onDefinirConta={ficha.definirConta}
      onDefinirBic={ficha.definirBic}
    />
    {ctx.permissoes.sindicalizacaoView && <PessoaOutrosDadosCard sindicalizacao={ficha.sindicalizacao} />}
    </div>
  );
}
