/**
 * Detalhes laborais: o que a organizacao sabe sobre o vinculo da pessoa
 * enquanto colaborador -- e nada sobre a pessoa enquanto pessoa.
 *
 * Tudo aqui vive no nucleo `pessoas` (permissao `hr.pessoas.laborais.view` /
 * `.edit`). Sem a permissao de edicao os campos ficam em leitura, e nao
 * escondidos: quem ve os detalhes laborais tem de os poder ler inteiros.
 *
 * A ENTIDADE LEGAL NAO SE ESCOLHE. E sempre a da organizacao activa e mostra-se
 * como texto: o selector que aqui existia deixava escolher uma organizacao
 * diferente daquela em que a ficha vive, e isso nao e uma escolha que se deva
 * poder fazer.
 *
 * O LOCAL DE TRABALHO DEIXOU DE SE EDITAR AQUI. Desde 20261130060000
 * `pessoas.local_id` e DERIVADO da afectacao em aberto mais recente
 * (`pessoas_afectacoes`) -- escreve-lo directamente e recusado pela base
 * (`pessoas_local_id_e_derivado`). Aqui mostra-se so em leitura; quem o quer
 * mudar usa a seccao "Afectacoes a centros", mais abaixo, que e o unico
 * caminho de escrita. `local_trabalho`, o texto livre da ronda 1, continua
 * visivel como legenda legada enquanto nao houver local escolhido -- nao se
 * apaga e nao se migra por iniciativa do ecra.
 *
 * "Reporta a" so oferece pessoas da MESMA organizacao. Isso e garantido pela
 * base (a chave estrangeira e composta, `(reporta_a_pessoa_id, organization_id)`),
 * e aqui a lista ja vem filtrada pela organizacao activa -- as duas coisas de
 * acordo, nao uma a confiar na outra.
 *
 * O CARGO DO CATALOGO JA NAO SE ESCOLHE NEM SE GRAVA AQUI (fluxo 2)
 * -----------------------------------------------------------------
 * Toda a pessoa tem cargo (`cargo_id`, `hr_cargos`), e e do cargo que vem o
 * salario base. `pessoas.cargo_id` e DERIVADO do historico `pessoas_cargos`:
 * escreve-lo pelo patch deste separador seria recusado (HRC10). O cargo muda-se
 * em `PessoaCargoCard` ("Atribuir cargo" / "Mudar cargo"), que avisa antes de
 * confirmar e guarda o historico. O texto livre `cargo` continua editavel mas
 * e so legenda -- sem efeito no salario.
 *
 * O E-MAIL PESSOAL SAIU DAQUI. Vive agora em Detalhes pessoais
 * (`PessoaPessoaisTab.tsx`, bloco 1), a pedido do utilizador -- "se e detalhes
 * laborais o email pessoal n deve ser aqui". Nao voltar a propor este campo
 * neste separador.
 *
 * A CONTRATACAO, A ANTIGUIDADE E A SAIDA SO SE LEEM AQUI. Sao CALCULADAS pelo servidor a partir dos contratos
 * (20270114100000: `pessoas.data_admissao`, `data_antiguidade` e `data_saida` derivam de `pessoas_vinculos`; uma escrita directa
 * e recusada, 23514). Editam-se no separador Contratos, e daqui ha uma ligacao «editar em Contratos». Por isso as tres saem do
 * rascunho e do patch de gravacao: nunca se envia nenhuma das tres colunas, nem como null (`datasDaPessoa` e a regra).
 *
 * O ESTADO DO CONTRATO SAIU DAQUI TAMBEM, mas so-leitura: e derivado do
 * vinculo (`lib/hr/estadoContrato.ts`) e o controlo real vive no separador
 * Contratos, sobre o `estado` do vinculo activo. Mudar aqui nao mudava nada
 * de verdade -- era um enum solto a competir com a fonte real.
 */
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CampoTelefone } from "@/components/rh-exemplo/form/CampoTelefone";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Briefcase, Loader2 } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import { toast } from "@/lib/toast";
import { PessoaAfectacoesSeccao } from "@/components/rh-exemplo/PessoaAfectacoesSeccao";
import { PessoaCargoCard } from "@/components/rh-exemplo/PessoaCargoCard";
import { PessoaColocacaoOrganogramaSeccao } from "@/components/rh-exemplo/PessoaColocacaoOrganogramaSeccao";
import type { EstadoContratoDerivado } from "@/components/rh-exemplo/lib/estadoContrato";
import { dataCurta } from "@/components/rh-exemplo/fluxosC/formatosC";
import { type LocalTrabalho, type Pessoa } from "@/components/rh-exemplo/tipos";
import type { HrCargo } from "@/components/rh-exemplo/hooks/useCargos";
import type { HrCargoPeriodo, ValorDoSalario } from "@/components/rh-exemplo/lib/cargosPeriodos";

/** Valor do Select quando nao ha escolha. O Radix nao aceita `value=""`. */
const SEM_ESCOLHA = "__sem_escolha__";

interface PessoaLaboraisTabProps {
  pessoa: Pessoa;
  /** Pessoas da organizacao activa, para o selector de chefia. */
  colegas: Array<{ id: string; nome_completo: string }>;
  /** Locais de trabalho da organizacao activa -- para a legenda do local
   *  actual e para a seccao de afectacoes. */
  locais: LocalTrabalho[];
  locaisALoad: boolean;
  /** Cargos do catalogo da organizacao activa (`hr_cargos`) e os periodos do
   *  seu salario -- para `PessoaCargoCard` (mudar o cargo e avisar do salario). */
  cargos: HrCargo[];
  periodosDosCargos: HrCargoPeriodo[];
  /** Os cargos ou os seus periodos ainda a carregar. */
  periodosLoading?: boolean;
  /** Falhou a leitura dos cargos ou dos periodos. */
  periodosError?: boolean;
  /** `hr.pessoas.retribuicao.corrigir`: mudar o cargo com data passada pode reescrever uma versao em vigor. */
  podeCorrigirRetribuicao?: boolean;
  /** `hr.pessoas.retribuicao.view`: a coluna do salario do historico de cargos. */
  podeVerRetribuicao: boolean;
  /** `hr.pessoas.retribuicao.edit`: exigida para mudar o cargo de quem ja tem retribuicao. */
  podeEditarRetribuicao: boolean;
  /** A pessoa ja tem alguma versao de retribuicao. */
  temRetribuicao: boolean;
  /** O salario base de hoje, para o aviso quando a ficha ainda nao tem cargo. */
  salarioActual: ValorDoSalario | null;
  /** O cargo mudou: o pai recarrega a ficha, a retribuicao e as pendencias. */
  onCargoMudou: () => void;
  /** Nome da organizacao activa: a entidade legal, mostrada e nao escolhida. */
  entidadeLegalNome: string | null;
  /** So-leitura aqui -- ver o comentario de topo. `null` quando quem olha nao
   *  tem `hr.pessoas.vinculos.view`. */
  estadoContratoDerivado: EstadoContratoDerivado | null;
  podeEditar: boolean;
  /** A pessoa ainda nao tem contrato: a contratacao que se mostra e provisoria. */
  semContrato?: boolean;
  /** Os contratos ainda a carregar: nao se sabe se falta contrato, por isso nao se avisa (nao pisca). */
  contratosACarregar?: boolean;
  /** Abre o separador Contratos, onde se editam as datas. Sem ele (sem acesso aos contratos) nao ha ligacao. */
  onAbrirContratos?: () => void;
  saving: boolean;
  onGuardar: (patch: Partial<Pessoa>) => Promise<string | null>;
  /** Afectacoes a centros -- ver `PessoaAfectacoesSeccao`. Tres permissoes
   *  distintas: ver, alterar (`.edit`) e corrigir historico (`.corrigir`). */
  vinculoActivoId: string | null;
  podeVerAfectacoes: boolean;
  podeEditarAfectacoes: boolean;
  podeCorrigirAfectacoes: boolean;
  /** hr.pessoas.horario.edit: decide se a secção de afectações pode propor aparar o horário ao fechar. */
  podeEditarHorario?: boolean;
  /** Colocacao no organograma -- ver `PessoaColocacaoOrganogramaSeccao`.
   *  Classificacao INDEPENDENTE das afectacoes a centros, acima: tres
   *  permissoes proprias, tambem ver/alterar/corrigir. */
  podeVerColocacao: boolean;
  podeEditarColocacao: boolean;
  podeCorrigirColocacao: boolean;
}

type Rascunho = {
  email_trabalho: string;
  telefone_trabalho: string;
  numero_interno: string;
  cargo: string;
  reporta_a_pessoa_id: string;
};

function rascunhoDe(pessoa: Pessoa): Rascunho {
  return {
    email_trabalho: pessoa.email_trabalho ?? "",
    telefone_trabalho: pessoa.telefone_trabalho ?? "",
    numero_interno: pessoa.numero_interno ?? "",
    cargo: pessoa.cargo ?? "",
    reporta_a_pessoa_id: pessoa.reporta_a_pessoa_id ?? SEM_ESCOLHA,
  };
}

export function PessoaLaboraisTab({
  pessoa,
  colegas,
  locais,
  locaisALoad,
  cargos,
  periodosDosCargos,
  periodosLoading,
  periodosError,
  podeCorrigirRetribuicao,
  podeVerRetribuicao,
  podeEditarRetribuicao,
  temRetribuicao,
  salarioActual,
  onCargoMudou,
  entidadeLegalNome,
  estadoContratoDerivado,
  podeEditar,
  semContrato = false,
  contratosACarregar = false,
  onAbrirContratos,
  saving,
  onGuardar,
  vinculoActivoId,
  podeVerAfectacoes,
  podeEditarAfectacoes,
  podeCorrigirAfectacoes,
  podeEditarHorario,
  podeVerColocacao,
  podeEditarColocacao,
  podeCorrigirColocacao,
}: PessoaLaboraisTabProps) {
  const { t } = useTranslation();
  const [rascunho, setRascunho] = useState<Rascunho>(() => rascunhoDe(pessoa));

  useEffect(() => {
    setRascunho(rascunhoDe(pessoa));
  }, [pessoa]);

  const original = useMemo(() => rascunhoDe(pessoa), [pessoa]);
  const alterado = useMemo(
    () => (Object.keys(original) as Array<keyof Rascunho>).some((k) => original[k] !== rascunho[k]),
    [original, rascunho],
  );

  const definir = <K extends keyof Rascunho>(campo: K, valor: Rascunho[K]) =>
    setRascunho((anterior) => ({ ...anterior, [campo]: valor }));

  const vazioParaNull = (valor: string) => (valor.trim() === "" ? null : valor.trim());

  const gravar = async () => {
    const erro = await onGuardar({
      email_trabalho: vazioParaNull(rascunho.email_trabalho),
      telefone_trabalho: vazioParaNull(rascunho.telefone_trabalho),
      numero_interno: vazioParaNull(rascunho.numero_interno),
      cargo: vazioParaNull(rascunho.cargo),
      reporta_a_pessoa_id:
        rascunho.reporta_a_pessoa_id === SEM_ESCOLHA ? null : rascunho.reporta_a_pessoa_id,
    });
    if (erro) {
      toast.error(erro);
      return;
    }
    toast.success(t("hr.sucesso.guardado"));
  };

  const campos: Array<{
    id: keyof Rascunho;
    labelKey: string;
    tipo?: "email" | "text";
    ajudaKey?: string;
  }> = [
    { id: "numero_interno", labelKey: "hr.laborais.numeroInterno" },
    { id: "cargo", labelKey: "hr.columns.cargo", ajudaKey: "hr.laborais.cargoTextoLegadoAjuda" },
    { id: "email_trabalho", labelKey: "hr.laborais.emailTrabalho", tipo: "email" },
    { id: "telefone_trabalho", labelKey: "hr.laborais.telefoneTrabalho" },
  ];

  /** As tres datas calculadas pelos contratos: so se leem. */
  const datasDosContratos: Array<{ id: "data_admissao" | "data_antiguidade" | "data_saida"; labelKey: string }> = [
    { id: "data_admissao", labelKey: "hr.columns.contratacao" },
    { id: "data_antiguidade", labelKey: "hr.laborais.dataAntiguidade" },
    { id: "data_saida", labelKey: "hr.laborais.dataSaida" },
  ];

  return (
    <div className="space-y-4">
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Briefcase className="h-4 w-4 text-muted-foreground" />
          {t("hr.pessoa.tabs.laborais")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {campos.map(({ id, labelKey, tipo, ajudaKey }) => id === "telefone_trabalho" ? (
            <CampoTelefone
              key={id}
              id={`hr-laborais-${id}`}
              label={t(labelKey)}
              rotuloIndicativo={t("rhNova.f.indicativo")}
              valor={rascunho.telefone_trabalho}
              disabled={!podeEditar}
              onChange={(v) => definir("telefone_trabalho", v)}
            />
          ) : (
            <div key={id} className="space-y-1.5">
              <Label htmlFor={`hr-laborais-${id}`}>{t(labelKey)}</Label>
              <Input
                id={`hr-laborais-${id}`}
                type={tipo ?? "text"}
                value={rascunho[id] as string}
                disabled={!podeEditar}
                onChange={(e) => definir(id, e.target.value as Rascunho[typeof id])}
              />
              {ajudaKey && <p className="text-xs text-muted-foreground">{t(ajudaKey)}</p>}
            </div>
          ))}

          <div className="space-y-1.5">
            <Label htmlFor="hr-laborais-reporta-a">{t("hr.detalhes.reportaA")}</Label>
            <Select
              value={rascunho.reporta_a_pessoa_id}
              disabled={!podeEditar}
              onValueChange={(v) => definir("reporta_a_pessoa_id", v)}
            >
              <SelectTrigger id="hr-laborais-reporta-a">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SEM_ESCOLHA}>{t("employees.form.noSupervisor")}</SelectItem>
                {colegas
                  .filter((colega) => colega.id !== pessoa.id)
                  .map((colega) => (
                    <SelectItem key={colega.id} value={colega.id}>
                      {colega.nome_completo}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          {/* So-leitura: calculadas pelos contratos (`datasDaPessoa` no servidor); editam-se no separador Contratos. */}
          {datasDosContratos.map(({ id, labelKey }) => (
            <div key={id} className="space-y-1.5">
              <Label htmlFor={`hr-laborais-${id}`}>{t(labelKey)}</Label>
              <Input
                id={`hr-laborais-${id}`}
                value={pessoa[id] ? dataCurta(pessoa[id] as string) : t("hr.campos.semValor")}
                readOnly
                aria-describedby="hr-laborais-datas-ajuda"
              />
              {id === "data_admissao" && semContrato && !contratosACarregar && pessoa.data_admissao && (
                <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
                  {t("hr.laborais.contratacaoProvisoria")}
                </p>
              )}
            </div>
          ))}
          <div className="space-y-1 self-start sm:col-span-2 lg:col-span-3 2xl:col-span-4">
            <p id="hr-laborais-datas-ajuda" className="text-xs text-muted-foreground">{t("hr.laborais.datasDosContratos")}</p>
            {onAbrirContratos && (
              <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={onAbrirContratos}>
                {t("hr.laborais.editarEmContratos")}
              </Button>
            )}
          </div>

          {/* So-leitura: `local_id` e DERIVADO da afectacao em aberto mais
              recente (`pessoas_afectacoes`, 20261130060000) e ja nao se
              escreve aqui. Quem o quer mudar usa a seccao de afectacoes,
              mais abaixo -- e o unico caminho de escrita. */}
          <div className="space-y-1.5">
            <Label htmlFor="hr-laborais-local">{t("hr.laborais.local")}</Label>
            <Input
              id="hr-laborais-local"
              value={
                pessoa.local_id
                  ? (locais.find((local) => local.id === pessoa.local_id)?.nome ??
                    t("hr.campos.semValor"))
                  : t("hr.campos.semValor")
              }
              readOnly
              disabled
            />
            <p className="text-xs text-muted-foreground">{t("hr.laborais.localAjudaDerivado")}</p>
            {!pessoa.local_id && pessoa.local_trabalho && (
              <p className="text-xs text-muted-foreground">
                {t("hr.laborais.localLegado")}: {pessoa.local_trabalho}
              </p>
            )}
          </div>

          {/* A entidade legal e a da organizacao activa. Texto, nao selector. */}
          <div className="space-y-1.5">
            <Label htmlFor="hr-laborais-entidade-legal">{t("hr.detalhes.entidadeLegal")}</Label>
            <Input
              id="hr-laborais-entidade-legal"
              value={entidadeLegalNome ?? t("hr.campos.semValor")}
              readOnly
              disabled
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="hr-laborais-estado-contrato">{t("hr.columns.estadoContrato")}</Label>
            <Input
              id="hr-laborais-estado-contrato"
              value={
                estadoContratoDerivado
                  ? t(`hr.estadoContrato.${estadoContratoDerivado}`)
                  : t("hr.campos.semValor")
              }
              readOnly
              disabled
            />
            <p className="text-xs text-muted-foreground">
              {t("hr.detalhes.estadoContratoAjuda")}
            </p>
          </div>
        </div>

        {podeEditar && alterado && (
          <div className="flex gap-2">
            <Button size="sm" onClick={gravar} disabled={saving}>
              {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              {t("employees.form.update")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setRascunho(rascunhoDe(pessoa))}
              disabled={saving}
            >
              {t("employees.form.cancel")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>

    <PessoaCargoCard
      pessoaId={pessoa.id}
      organizationId={pessoa.organization_id}
      cargos={cargos}
      periodos={periodosDosCargos}
      podeEditar={podeEditar}
      podeVerRetribuicao={podeVerRetribuicao}
      podeEditarRetribuicao={podeEditarRetribuicao}
      podeCorrigirRetribuicao={podeCorrigirRetribuicao}
      periodosLoading={periodosLoading}
      periodosError={periodosError}
      temRetribuicao={temRetribuicao}
      salarioActual={salarioActual}
      onMudou={onCargoMudou}
    />

    <PessoaAfectacoesSeccao
      pessoaId={pessoa.id}
      organizationId={pessoa.organization_id}
      vinculoActivoId={vinculoActivoId}
      locais={locais}
      locaisALoad={locaisALoad}
      podeVer={podeVerAfectacoes}
      podeEditar={podeEditarAfectacoes}
      podeCorrigir={podeCorrigirAfectacoes}
      podeEditarHorario={podeEditarHorario}
    />

    <PessoaColocacaoOrganogramaSeccao
      pessoaId={pessoa.id}
      organizationId={pessoa.organization_id}
      podeVer={podeVerColocacao}
      podeEditar={podeEditarColocacao}
      podeCorrigir={podeCorrigirColocacao}
    />
    </div>
  );
}
