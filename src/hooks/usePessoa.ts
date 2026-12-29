/**
 * A ficha de uma pessoa: o nucleo mais os satelites que a permissao permitir.
 *
 * TOLERA FALTA DE PERMISSAO, NAO TOLERA FALHA
 * -------------------------------------------
 * Cada satelite tem a sua propria permissao de leitura (`hr.pessoas.pessoais.view`,
 * `hr.pessoas.morada.view`, `hr.pessoas.saude.view`, ...) e cada um e carregado
 * no seu proprio select, todos EM PARALELO. Se a base recusar um deles por
 * permissao, essa parte da ficha fica a `null` e o separador esconde o bloco --
 * isso e a resposta correcta e nao vai ao Sentry. Se falhar por outra razao
 * (rede, timeout, erro de sintaxe) e reportada, porque ai a ficha aparece
 * incompleta sem ninguem saber.
 *
 * A unica leitura fatal e a do nucleo: sem `pessoas` nao ha ficha para mostrar.
 *
 * O QUE NAO PASSA POR AQUI
 * ------------------------
 * O NISS em claro e o IBAN em claro. O NISS so vem da RPC `rpc_hr_revelar_niss`,
 * chamada pelo campo que o mostra, e nunca fica em estado desta ficha. O IBAN
 * nao tem RPC de leitura nenhuma nesta ronda: a aplicacao nunca o ve.
 */
import { useCallback, useEffect, useState } from "react";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getFriendlyErrorMessage } from "@/utils/friendlyError";
import { resolveCurrentBusinessUserId } from "@/lib/identity/resolveBusinessUserId";
import { exigirLinhasGravadas, hrFrom, hrRpc, isPermissionError } from "@/lib/hr/hrDb";
import { usePessoaConta } from "@/hooks/usePessoaConta";
import { dataDeHojeBase } from "@/lib/hr/dataBase";
import { eRecusaDasDatasDerivadas } from "@/lib/hr/datasDaPessoa";
import type {
  Pessoa,
  PessoaConta,
  PessoaContactoEmergencia,
  PessoaDadosBancarios,
  PessoaDadosPessoais,
  PessoaDadosSaude,
  PessoaFardamento,
  PessoaIdentificacao,
  PessoaMorada,
  PessoaRetribuicao,
  PessoaSindicalizacao,
  PessoaVinculo,
  HorarioPlaneado,
  HorarioRealizado,
} from "@/types/hr";
import {
  hojeIsoServidor,
  linhaPlaneadaDecorrida,
  linhaRecorrenteJaEmCurso,
  ontemIso,
  type LinhaPlaneadoParaGravar,
} from "@/lib/hr/horario";

const COLUNAS_PESSOA =
  "id, organization_id, numero_interno, primeiro_nome, apelido, nome_completo, " +
  "email_trabalho, email_pessoal, telefone_trabalho, cargo, cargo_id, local_trabalho, " +
  // Sem `departamento` nem `estrutura`: nao existem na base, e nao vao existir
  // como colunas de texto aqui. "Departamento" ja e um TIPO DE ORGANIZACAO no
  // produto (holding, empresa, filial, departamento, equipa, divisao,
  // projeto); a pessoa liga-se a organizacoes, e e dai que sai o organograma.
  // Um campo livre ao lado seria uma segunda verdade sobre a mesma coisa --
  // o mesmo erro de estado_contrato, que ja custou uma migration a desfazer.
  "local_id, " +
  "entidade_legal_org_id, reporta_a_pessoa_id, data_admissao, data_antiguidade, " +
  "data_saida, " +
  // `fotografia_anexo_id` (anexos da admissao): so o id; o ficheiro abre-se por
  // URL assinado de `hr-anexo-url`, nunca por caminho. Precisa da migration
  // dos anexos (20261210050000..080000) aplicada ANTES deste codigo.
  "fotografia_anexo_id, " +
  "estado_registo, notas, created_at, updated_at";

const COLUNAS_DADOS_PESSOAIS =
  "id, pessoa_id, organization_id, data_nascimento, ocultar_aniversario, genero, " +
  "nacionalidade, telefone_pessoal, estado_civil, dependentes, " +
  "irs_retencao_percentagem, " +
  // Admissao, 20261124030000.
  "naturalidade_freguesia, naturalidade_concelho, naturalidade_pais, " +
  "conjuge_situacao_profissional, dependentes_deficientes, " +
  "habilitacao_academica, habilitacao_data_conclusao";

// Sem `niss`: a coluna esta revogada a `authenticated` ao nivel da coluna.
// Pedi-la faz o PostgREST devolver 42501 e perder a linha inteira.
const COLUNAS_IDENTIFICACAO =
  "id, pessoa_id, organization_id, tipo_documento, numero_documento, validade_documento, " +
  "nif, niss_ultimos4, " +
  // Carta de conducao, 20261124040000.
  "carta_conducao_numero, carta_conducao_categorias, carta_conducao_validade";

const COLUNAS_MORADA =
  "id, pessoa_id, organization_id, tipo, linha1, linha2, codigo_postal, localidade, distrito, " +
  "pais, is_principal";

const COLUNAS_EMERGENCIA =
  "id, pessoa_id, organization_id, nome, relacao, telefone, telefone_alternativo, email, ordem";

const COLUNAS_VINCULO =
  "id, pessoa_id, organization_id, tipo_contrato, regime, horas_periodo, data_inicio, " +
  "data_fim, motivo_termo, periodo_experimental_ate, entidade_legal_org_id, estado, " +
  // Camada de tempo de trabalho, 20261120140000.
  "tipo_trabalho, horas_frequencia, tempo_trabalho_pct, dias_uteis, politica_feriados, " +
  // Coluna GERADA (20261120190000): le-se, nunca se escreve.
  "horas_semanais_equivalentes, " +
  "horas_semanais_maximas, periodo_experimental_dias, " +
  // Documentos e periodo experimental sugerido, 20261123040000.
  "categoria_funcao, periodo_experimental_origem, " +
  // Admissao, 20261124080000.
  "categoria_profissional, renovavel, isencao_horario, formacao_inicio, formacao_fim, fim_decisao, " +
  // Regime contratual (individual | coletivo). A migration que cria a coluna
  // tem de entrar JUNTO com este codigo: pedir uma coluna que ainda nao existe
  // faz falhar TODAS as leituras de pessoas_vinculos.
  "regime_contratual, " +
  // Antiguidade do contrato, 20270114100000. A migration tem de estar aplicada ANTES deste codigo.
  "data_antiguidade";

const COLUNAS_RETRIBUICAO =
  "id, pessoa_id, organization_id, vinculo_id, valor_base, moeda, periodicidade, " +
  "subsidio_alimentacao_modo, valido_de, valido_ate, motivo, " +
  "duodecimos_pct";

const COLUNAS_FARDAMENTO =
  "id, pessoa_id, organization_id, tamanho_cima, tamanho_cima_detalhe, " +
  "tamanho_baixo, tamanho_baixo_detalhe, tamanho_calcado, tamanho_calcado_detalhe";

// Nunca `sindicalizado` a NULL por omissao no ecra: le-se o que a base tiver.
const COLUNAS_SINDICALIZACAO =
  "id, pessoa_id, organization_id, sindicalizado, sindicato, quota_percentagem";

const COLUNAS_HORARIO_PLANEADO =
  "id, pessoa_id, organization_id, vinculo_id, local_id, dia_semana, data, hora_inicio, " +
  "hora_fim, nao_trabalha, ordem, valido_de, valido_ate, notas, corrige_horario_id, " +
  "correccao_motivo, corrigido_por_anew_user_id, corrigido_por_pessoa_id";

const COLUNAS_HORARIO_REALIZADO =
  "id, pessoa_id, organization_id, vinculo_id, local_id, planeado_id, data, hora_inicio, " +
  "hora_fim, minutos, origem, estado, validado_por, validado_em, motivo_rejeicao, notas";

// Sem o numero da conta: na base nao existe coluna com ele em claro. Le-se o
// formato, a mascara e -- so no caso do IBAN -- o pais.
const COLUNAS_BANCARIOS =
  "id, pessoa_id, organization_id, formato_conta, titular, banco, agencia, conta_ultimos4, " +
  "conta_pais, swift, is_principal";

const COLUNAS_SAUDE =
  "id, pessoa_id, organization_id, incapacidade_percentagem, " +
  "incapacidade_comprovativo_valido_ate, necessidades_adaptacao, observacoes";

const COLUNAS_CONTA =
  "id, pessoa_id, organization_id, anew_user_id, entity_id, estado, ligada_em, revogada_em";

export interface PessoaFicha {
  pessoa: Pessoa | null;
  dadosPessoais: PessoaDadosPessoais | null;
  identificacao: PessoaIdentificacao | null;
  morada: PessoaMorada | null;
  emergencia: PessoaContactoEmergencia | null;
  vinculos: PessoaVinculo[];
  retribuicao: PessoaRetribuicao | null;
  horarioPlaneado: HorarioPlaneado[];
  horarioRealizado: HorarioRealizado[];
  bancarios: PessoaDadosBancarios | null;
  saude: PessoaDadosSaude | null;
  conta: PessoaConta | null;
  fardamento: PessoaFardamento | null;
  sindicalizacao: PessoaSindicalizacao | null;
}

const FICHA_VAZIA: PessoaFicha = {
  pessoa: null,
  dadosPessoais: null,
  identificacao: null,
  morada: null,
  emergencia: null,
  vinculos: [],
  retribuicao: null,
  horarioPlaneado: [],
  horarioRealizado: [],
  bancarios: null,
  saude: null,
  conta: null,
  fardamento: null,
  sindicalizacao: null,
};

/**
 * Um satelite 1:1. Devolve `null` tanto quando nao existe linha como quando a
 * base recusou por permissao -- que do ponto de vista do ecra e o mesmo:
 * nao ha nada para mostrar.
 */
async function carregarUm<T>(
  tabela: string,
  colunas: string,
  pessoaId: string,
  extra?: (query: any) => any,
): Promise<T | null> {
  return (await carregarUmComErro<T>(tabela, colunas, pessoaId, extra)).valor;
}

/** Como `carregarUm`, mas diz se falhou: "nao ha linha" e "nao consegui ler" nao sao o mesmo. */
async function carregarUmComErro<T>(
  tabela: string,
  colunas: string,
  pessoaId: string,
  extra?: (query: any) => any,
): Promise<{ valor: T | null; falhou: boolean }> {
  let query = hrFrom(tabela).select(colunas).eq("pessoa_id", pessoaId);
  if (extra) query = extra(query);
  const { data, error } = await query.limit(1).maybeSingle();
  if (error) {
    if (!isPermissionError(error)) captureFlowError(error, "hr-pessoas-load");
    return { valor: null, falhou: true };
  }
  return { valor: (data ?? null) as T | null, falhou: false };
}

/**
 * A retribuicao que a ficha mostra como `retribuicao`: a VERSAO EM VIGOR HOJE
 * (a mais recente que ja comecou). Desde o fluxo 2 pode haver uma versao FUTURA
 * (subida agendada do cargo, ou admissao futura) com data de inicio posterior,
 * e "a mais recente por `valido_de`" passaria a mostra-la como se fosse a
 * actual. So se nenhuma tiver comecado (admissao futura) cai-se na mais recente.
 *
 * Se a PRIMEIRA consulta falhar, devolve `null`: cair na mais recente seria
 * mostrar como actual, sem aviso, uma versao que pode ser futura. "Hoje" e o
 * da base (UTC): ver `lib/hr/dataBase.ts`.
 */
export async function carregarRetribuicaoActual(
  pessoaId: string,
): Promise<PessoaRetribuicao | null> {
  const emVigor = await carregarUmComErro<PessoaRetribuicao>(
    "pessoas_retribuicoes",
    COLUNAS_RETRIBUICAO,
    pessoaId,
    (q) =>
      q
        .is("deleted_at", null)
        .lte("valido_de", dataDeHojeBase())
        .order("valido_de", { ascending: false }),
  );
  if (emVigor.falhou) return null;
  if (emVigor.valor) return emVigor.valor;
  return carregarUm<PessoaRetribuicao>("pessoas_retribuicoes", COLUNAS_RETRIBUICAO, pessoaId, (q) =>
    q.is("deleted_at", null).order("valido_de", { ascending: false }),
  );
}

async function carregarMuitos<T>(
  tabela: string,
  colunas: string,
  pessoaId: string,
  extra?: (query: any) => any,
): Promise<T[]> {
  let query = hrFrom(tabela).select(colunas).eq("pessoa_id", pessoaId);
  if (extra) query = extra(query);
  const { data, error } = await query;
  if (error) {
    if (!isPermissionError(error)) captureFlowError(error, "hr-pessoas-load");
    return [];
  }
  return (data ?? []) as T[];
}

export function usePessoa(pessoaId: string | undefined) {
  const [ficha, setFicha] = useState<PessoaFicha>({ ...FICHA_VAZIA });
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!pessoaId) {
      setFicha({ ...FICHA_VAZIA });
      setNotFound(true);
      setLoading(false);
      return;
    }

    setLoading(true);
    setNotFound(false);
    setError(null);

    try {
      const { data: nucleo, error: erroNucleo } = await hrFrom("pessoas")
        .select(COLUNAS_PESSOA)
        .eq("id", pessoaId)
        .is("deleted_at", null)
        .maybeSingle();

      if (erroNucleo) throw erroNucleo;
      if (!nucleo) {
        setFicha({ ...FICHA_VAZIA });
        setNotFound(true);
        return;
      }

      const [
        dadosPessoais,
        identificacao,
        morada,
        emergencia,
        vinculos,
        retribuicao,
        horarioPlaneado,
        horarioRealizado,
        bancarios,
        saude,
        conta,
        fardamento,
        sindicalizacao,
      ] = await Promise.all([
          carregarUm<PessoaDadosPessoais>("pessoas_dados_pessoais", COLUNAS_DADOS_PESSOAIS, pessoaId),
          carregarUm<PessoaIdentificacao>("pessoas_identificacao", COLUNAS_IDENTIFICACAO, pessoaId),
          carregarUm<PessoaMorada>("pessoas_moradas", COLUNAS_MORADA, pessoaId, (q) =>
            q.order("is_principal", { ascending: false }),
          ),
          carregarUm<PessoaContactoEmergencia>(
            "pessoas_contactos_emergencia",
            COLUNAS_EMERGENCIA,
            pessoaId,
            (q) => q.order("ordem", { ascending: true }),
          ),
          carregarMuitos<PessoaVinculo>("pessoas_vinculos", COLUNAS_VINCULO, pessoaId, (q) =>
            q.is("deleted_at", null).order("data_inicio", { ascending: false }),
          ),
          carregarRetribuicaoActual(pessoaId),
          carregarMuitos<HorarioPlaneado>(
            "pessoas_horario_planeado",
            COLUNAS_HORARIO_PLANEADO,
            pessoaId,
            (q) =>
              q
                .is("deleted_at", null)
                .order("data", { ascending: true })
                .order("ordem", { ascending: true }),
          ),
          carregarMuitos<HorarioRealizado>(
            "pessoas_horario_realizado",
            COLUNAS_HORARIO_REALIZADO,
            pessoaId,
            (q) => q.is("deleted_at", null).order("data", { ascending: false }).limit(200),
          ),
          carregarUm<PessoaDadosBancarios>(
            "pessoas_dados_bancarios",
            COLUNAS_BANCARIOS,
            pessoaId,
          ),
          carregarUm<PessoaDadosSaude>("pessoas_dados_saude", COLUNAS_SAUDE, pessoaId),
          carregarUm<PessoaConta>("pessoas_contas", COLUNAS_CONTA, pessoaId, (q) =>
            q.eq("estado", "activa"),
          ),
          carregarUm<PessoaFardamento>("pessoas_fardamento", COLUNAS_FARDAMENTO, pessoaId),
          carregarUm<PessoaSindicalizacao>(
            "pessoas_sindicalizacao",
            COLUNAS_SINDICALIZACAO,
            pessoaId,
          ),
        ]);

      setFicha({
        pessoa: nucleo as Pessoa,
        dadosPessoais,
        identificacao,
        morada,
        emergencia,
        vinculos,
        retribuicao,
        horarioPlaneado,
        horarioRealizado,
        bancarios,
        saude,
        conta,
        fardamento,
        sindicalizacao,
      });
    } catch (e) {
      captureFlowError(e, "hr-pessoas-load");
      setFicha({ ...FICHA_VAZIA });
      setError(await getFriendlyErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [pessoaId]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * Grava e devolve `null` em caso de sucesso, ou a mensagem de erro amigavel.
   * Quem chama decide o que fazer com ela (toast, texto no formulario); o erro
   * NUNCA fica so no console.
   */
  const guardar = useCallback(
    async (executar: (autorId: string | null) => Promise<{ error: unknown }>): Promise<string | null> => {
      setSaving(true);
      try {
        const autorId = await resolveCurrentBusinessUserId();
        const { error: erro } = await executar(autorId);
        if (erro) throw erro;
        await load();
        return null;
      } catch (e) {
        // Uma recusa por permissao e resposta legitima: o utilizador ve a
        // mensagem e nao ha nada a corrigir do nosso lado.
        // O mesmo vale para a recusa das datas derivadas (23514): um formulario aberto antes de um recalculo.
        if (!isPermissionError(e) && !eRecusaDasDatasDerivadas(e)) captureFlowError(e, "hr-pessoa-write");
        return await getFriendlyErrorMessage(e);
      } finally {
        setSaving(false);
      }
    },
    [load],
  );

  const savePessoa = useCallback(
    (patch: Partial<Pessoa>) =>
      guardar(async (autorId) =>
        // A RLS de `pessoas` filtra o UPDATE sem erro: 0 linhas nao e sucesso.
        exigirLinhasGravadas(
          await hrFrom("pessoas")
            .update({ ...patch, updated_by: autorId }, { count: "exact" })
            .eq("id", pessoaId),
        ),
      ),
    [guardar, pessoaId],
  );

  /** Satelite 1:1 com unique em `pessoa_id`: um upsert resolve criar e editar. */
  const upsertSatelite = useCallback(
    (tabela: string, patch: Record<string, unknown>) =>
      guardar(async (autorId) => {
        const orgId = ficha.pessoa?.organization_id;
        if (!orgId || !pessoaId) return { error: new Error("Ficha sem organizacao resolvida") };
        return hrFrom(tabela).upsert(
          {
            ...patch,
            pessoa_id: pessoaId,
            organization_id: orgId,
            created_by: autorId,
            updated_by: autorId,
          },
          { onConflict: "pessoa_id" },
        );
      }),
    [guardar, ficha.pessoa?.organization_id, pessoaId],
  );

  const saveDadosPessoais = useCallback(
    (patch: Partial<PessoaDadosPessoais>) => upsertSatelite("pessoas_dados_pessoais", patch),
    [upsertSatelite],
  );

  const saveIdentificacao = useCallback(
    (patch: Partial<PessoaIdentificacao>) => upsertSatelite("pessoas_identificacao", patch),
    [upsertSatelite],
  );

  const saveSaude = useCallback(
    (patch: Partial<PessoaDadosSaude>) => upsertSatelite("pessoas_dados_saude", patch),
    [upsertSatelite],
  );

  const saveFardamento = useCallback(
    (patch: Partial<PessoaFardamento>) => upsertSatelite("pessoas_fardamento", patch),
    [upsertSatelite],
  );

  /**
   * `pessoas_sindicalizacao` -- ver o comentario do tipo em `types/hr.ts`.
   * Mesmo caminho de escrita que qualquer outro satelite 1:1; a garantia de
   * quem pode gravar vive so na politica de RLS (`hr.pessoas.sindicalizacao.edit`,
   * `is_dangerous`), nao aqui.
   */
  const saveSindicalizacao = useCallback(
    (patch: Partial<PessoaSindicalizacao>) => upsertSatelite("pessoas_sindicalizacao", patch),
    [upsertSatelite],
  );

  /**
   * Moradas e contactos de emergencia sao N:1 e NAO tem unique em `pessoa_id`,
   * por isso nao ha upsert: ou se actualiza a linha que ja existe, ou se
   * insere a primeira. Nesta ronda a ficha trata uma morada (a principal) e um
   * contacto (ordem 1) -- as listas completas ficam para quando o ecra as
   * mostrar.
   */
  const saveLinhaUnica = useCallback(
    (
      tabela: string,
      existenteId: string | undefined,
      patch: Record<string, unknown>,
      defaults: Record<string, unknown>,
    ) =>
      guardar(async (autorId) => {
        const orgId = ficha.pessoa?.organization_id;
        if (!orgId || !pessoaId) return { error: new Error("Ficha sem organizacao resolvida") };
        if (existenteId) {
          return hrFrom(tabela)
            .update({ ...patch, updated_by: autorId })
            .eq("id", existenteId);
        }
        return hrFrom(tabela).insert({
          ...defaults,
          ...patch,
          pessoa_id: pessoaId,
          organization_id: orgId,
          created_by: autorId,
          updated_by: autorId,
        });
      }),
    [guardar, ficha.pessoa?.organization_id, pessoaId],
  );

  const saveMorada = useCallback(
    (patch: Partial<PessoaMorada>) =>
      saveLinhaUnica("pessoas_moradas", ficha.morada?.id, patch, {
        tipo: "residencia",
        pais: "PT",
        is_principal: true,
      }),
    [saveLinhaUnica, ficha.morada?.id],
  );

  const saveEmergencia = useCallback(
    (patch: Partial<PessoaContactoEmergencia>) =>
      saveLinhaUnica("pessoas_contactos_emergencia", ficha.emergencia?.id, patch, { ordem: 1 }),
    [saveLinhaUnica, ficha.emergencia?.id],
  );

  /**
   * Grava o contrato: actualiza o vinculo activo, ou cria o primeiro.
   *
   * NAO ha caminho para apagar: o DELETE de `pessoas_vinculos` esta bloqueado
   * por politica restritiva, e e assim que se quer -- o historico de contratos
   * nao se apaga. Terminar um contrato e por-lhe `estado = terminado` e abrir
   * outro, nao apagar a linha.
   *
   * EDITAR um vinculo existente: `horas_periodo`/`horas_frequencia` NUNCA vao
   * no UPDATE (20261130120000) -- sao derivados por trigger a partir da
   * versao em aberto de `pessoas_vinculos_horas`, e um UPDATE directo a essas
   * colunas e recusado pela base (`pessoas_vinculos_horas_e_derivado`).
   * Tiram-se do patch nesse ramo, e nao so no ecra que o compoe, para nenhum
   * chamador futuro poder ressuscitar o caminho antigo por engano. Quem quer
   * ALTERAR ou CORRIGIR as horas de um contrato ja existente usa
   * `usePessoaVinculoHoras`, o unico caminho de escrita para essa situacao.
   *
   * CRIAR o primeiro vinculo e diferente: nao ha ainda versao em vigor para o
   * cartao "Horas contratadas" alterar, por isso um contrato novo nascia sem
   * horas nenhumas se ninguem as gravasse aqui. Por isso, so quando
   * `vinculoId` for `null`, o INSERT do vinculo (sem as duas colunas
   * derivadas, como sempre) e seguido do INSERT da PRIMEIRA versao em
   * `pessoas_vinculos_horas`, com `valido_de` = a data de inicio do contrato.
   *
   * "CRIAR" NAO QUER DIZER "PESSOA SEM HISTORICO"
   * ----------------------------------------------
   * `criandoContrato` (o unico vinculo em vigor e `null`) tambem e verdade
   * numa READMISSAO ou RENOVACAO: a pessoa ja teve um vinculo, esse terminou,
   * e este e o proximo. `idx_pessoas_vinculos_horas_aberta` e o trigger
   * `hr_vinculos_horas_sem_sobreposicao` (20261130180000) sao POR PESSOA, nao
   * por vinculo. Desde 20270109300000 terminar um vinculo FECHA a versao de
   * horas desse vinculo em data_fim + 1 (gatilho
   * `trg_pessoas_vinculos_fecha_horas_ao_terminar`), por isso na readmissao
   * normal ja nao ha versao aberta e o fecho abaixo nao corre -- o que
   * importa, porque fechar uma versao numa data passada exige
   * `hr.pessoas.vinculos.horas.corrigir` (20270108410000). Antes disso
   * (ou com dados antigos) a versao ficava aberta, e o proprio trigger `hr_pessoas_vinculos_sincronizar_ao_entrar_
   * em_vigor` ja copiou os valores dessa versao antiga para o vinculo novo
   * assim que ele entrou em vigor. Um INSERT cego de uma segunda versao aberta
   * era sempre rejeitado (23505 ou `horas_contratadas_sobrepostas`) -- e,
   * antes de o ser, o utilizador ja via as horas ERRADAS (as do contrato
   * anterior) no vinculo novo, copiadas por esse trigger. Por isso, antes do
   * INSERT, fecha-se PRIMEIRO qualquer versao ainda aberta desta pessoa (
   * `valido_ate` = a data de inicio do novo contrato) -- o mesmo gesto de
   * `usePessoaVinculoHoras.alterar`, aqui repetido porque e outra tabela, sem
   * o `aberta` desse hook em estado.
   *
   * O par (vinculo + primeira versao de horas) e o mesmo que
   * `usePessoas.criarPessoa` grava no assistente de nova pessoa -- essa
   * chamada e que so e segura sem o fecho acima, porque uma pessoa nova nunca
   * tem versao em aberto.
   *
   * FALHAR NAO E SILENCIOSO
   * ------------------------
   * Mesma doutrina de satelites de `usePessoas`/`SeccaoFalhada`: se o fecho da
   * versao anterior ou o INSERT da nova falhar, o vinculo ja criado NAO se
   * desfaz -- fica corrigivel depois no cartao "Horas contratadas". Mas ao
   * contrario do assistente (que tem uma lista de falhas por seccao), aqui so
   * ha um erro para devolver: por isso, ao contrario do resto desta funcao, o
   * erro DAS HORAS tambem se devolve a quem chamou (mesmo os de permissao,
   * que nao vao a `captureFlowError` mas continuam a chegar ao utilizador) --
   * nunca so ao Sentry. Sem isto, `gravar()` via `null` = sucesso e o
   * utilizador ficava a pensar que o contrato tinha as horas certas quando na
   * verdade nao tinha nenhumas, ou tinha as do contrato anterior.
   */
  const saveVinculo = useCallback(
    (vinculoId: string | null, patch: Partial<PessoaVinculo>) =>
      guardar(async (autorId) => {
        const orgId = ficha.pessoa?.organization_id;
        if (!orgId || !pessoaId) return { error: new Error("Ficha sem organizacao resolvida") };
        const { horas_periodo: horasPeriodo, horas_frequencia: horasFrequencia, ...patchSemHoras } =
          patch;
        if (vinculoId) {
          return hrFrom("pessoas_vinculos")
            .update({ ...patchSemHoras, updated_by: autorId })
            .eq("id", vinculoId);
        }
        const { data: novoVinculo, error: erroVinculo } = await hrFrom("pessoas_vinculos")
          .insert({
            ...patchSemHoras,
            pessoa_id: pessoaId,
            organization_id: orgId,
            estado: patch.estado ?? "activo",
            created_by: autorId,
            updated_by: autorId,
          })
          .select("id")
          .single();
        if (erroVinculo) return { error: erroVinculo };
        const novoVinculoId = (novoVinculo as { id: string }).id;
        // Satelite: falhar isto NAO desfaz o vinculo, mas o erro chega ao
        // utilizador -- ver o cabecalho.
        if (horasPeriodo != null && horasFrequencia) {
          const dataEfeito = patch.data_inicio ?? dataDeHojeBase();
          // Fecha PRIMEIRO qualquer versao ainda aberta desta pessoa (de um
          // vinculo anterior, ja terminado) -- ver o cabecalho: sem isto, uma
          // readmissao/renovacao e sempre rejeitada pela base, e entretanto o
          // trigger de sincronizacao ja tinha copiado as horas ERRADAS para o
          // vinculo novo.
          const { data: abertaAnterior, error: erroAberta } = await hrFrom(
            "pessoas_vinculos_horas",
          )
            .select("id")
            .eq("pessoa_id", pessoaId)
            .is("valido_ate", null)
            .is("deleted_at", null)
            .maybeSingle();
          if (erroAberta) {
            if (!isPermissionError(erroAberta)) captureFlowError(erroAberta, "hr-pessoa-write");
            return { error: erroAberta };
          }
          if (abertaAnterior) {
            const { error: erroFecho } = await hrFrom("pessoas_vinculos_horas")
              .update({ valido_ate: dataEfeito, updated_by: autorId })
              .eq("id", (abertaAnterior as { id: string }).id);
            if (erroFecho) {
              if (!isPermissionError(erroFecho)) captureFlowError(erroFecho, "hr-pessoa-write");
              return { error: erroFecho };
            }
          }
          const { error: erroHoras } = await hrFrom("pessoas_vinculos_horas").insert({
            pessoa_id: pessoaId,
            organization_id: orgId,
            vinculo_id: novoVinculoId,
            horas_periodo: horasPeriodo,
            horas_frequencia: horasFrequencia,
            valido_de: dataEfeito,
            valido_ate: null,
            created_by: autorId,
            updated_by: autorId,
          });
          if (erroHoras) {
            if (!isPermissionError(erroHoras)) captureFlowError(erroHoras, "hr-pessoa-write");
            return { error: erroHoras };
          }
        }
        return { error: null };
      }),
    [guardar, ficha.pessoa?.organization_id, pessoaId],
  );

  /**
   * ALTERAR o horario PLANEADO: "daqui para a frente passa a ser assim".
   *
   * FECHA A JANELA EM VIGOR, ABRE OUTRA -- NUNCA APAGA O PASSADO
   * --------------------------------------------------------------
   * Ate 20261130190000 esta funcao marcava TODAS as linhas vivas como
   * apagadas e inseria as novas -- o horario deixava de ter historico
   * verdadeiro: editar hoje fazia o passado da pessoa parecer ter sido
   * sempre o horario novo, e como as horas por centro se calculam do
   * horario, o historico de horas por centro desaparecia com ele.
   *
   * Agora, por linha ja existente (`ficha.horarioPlaneado`):
   *   - JA DECORRIDA (`linhaPlaneadaDecorrida`) -- intocada. So se corrige,
   *     com rasto, por `corrigirPlaneado`.
   *   - excepcao por data ainda por vir, OU regra recorrente que ainda nao
   *     comecou -- soft-delete livre: nao ha cobertura passada a perder.
   *   - regra recorrente JA EM CURSO (`linhaRecorrenteJaEmCurso`: sem
   *     `valido_de`, ou `valido_de` no passado/hoje) -- FECHA-SE com
   *     `valido_ate` = ontem, nunca se apaga.
   * As linhas novas entram por INSERT; uma regra recorrente nova comeca
   * `valido_de` = hoje (a metade "abre outra" do ALTERAR). A base
   * (20261130190000) impoe isto de qualquer forma -- esta funcao existe para
   * o utilizador nunca ver o erro de servidor por tentar o caminho errado.
   *
   * Retirar uma linha faz-se por `rpc_hr_planeado_retirar`, nunca por UPDATE directo: a politica de SELECT so mostra
   * linhas com `deleted_at IS NULL`, e a base recusa um UPDATE que deixe a linha fora dessa vista.
   */
  const savePlaneado = useCallback(
    (todas: LinhaPlaneadoParaGravar[], desde?: string, opcoes?: { soExcecoes?: boolean }) =>
      guardar(async (autorId) => {
        // Mexer so num dia nao toca nas versoes do horario: nem fecha a que esta em vigor, nem apaga a que ja esta marcada.
        const soExcecoes = opcoes?.soExcecoes === true;
        const linhas = soExcecoes ? todas.filter((linha) => linha.data !== null) : todas;
        const orgId = ficha.pessoa?.organization_id;
        if (!orgId || !pessoaId) return { error: new Error("Ficha sem organizacao resolvida") };
        // hojeIsoServidor(), nao hojeIso(): este valor viaja para o trigger de
        // imutabilidade, que compara com CURRENT_DATE no servidor (UTC). O dia
        // local do browser diverge do dia em UTC perto da meia-noite, e um
        // ALTERAR normal ao fim da tarde num fuso atras de UTC apanhava
        // horario_planeado_fecha_no_passado por essa divergencia.
        const hoje = hojeIsoServidor();
        // O dia em que o horario novo comeca: hoje, ou a data escolhida. Uma data passada so se aceita na base a quem
        // ainda nao tem horario nenhum para tras (hr_horario_planeado_janela_imutavel).
        const inicio = desde ?? hoje;
        const vespera = ontemIso(inicio);

        // O que ja foi alterado nesta gravacao, para repor se o resto falhar. A sequencia (alterar as antigas,
        // inserir as novas) nao e transacional: sem isto, um insert falhado deixava a pessoa SEM horario.
        const alteradas: Array<{ id: string; reposicao: Record<string, unknown> | "repor" }> = [];

        // CONTAR: com `count: "exact"` a base diz quantas linhas alterou. Uma RLS que filtre a linha dava 0 linhas e `error: null` -- e o ecra dizia
        // "versao gravada" com o horario antigo ainda aberto por baixo do novo.
        const alterarLinha = async (
          id: string,
          patch: Record<string, unknown>,
          reposicao: Record<string, unknown>,
        ): Promise<unknown> => {
          const { error, count } = await hrFrom("pessoas_horario_planeado")
            .update({ ...patch, updated_by: autorId }, { count: "exact" })
            .eq("id", id);
          if (error) return error;
          if (count !== 1) {
            return new Error(
              "Nao foi possivel alterar uma linha do horario anterior (a base nao a alterou). O horario nao foi gravado.",
            );
          }
          alteradas.push({ id, reposicao });
          return null;
        };

        const retirarLinha = async (id: string): Promise<unknown> => {
          const { error } = await hrRpc("rpc_hr_planeado_retirar", { _id: id });
          if (error) return error;
          alteradas.push({ id, reposicao: "repor" });
          return null;
        };

        // Repoe, da mais recente para a mais antiga, o que ja foi alterado. Devolve true se alguma reposicao falhou.
        const reporAlteradas = async (): Promise<boolean> => {
          let falhou = false;
          for (const alterada of [...alteradas].reverse()) {
            const { error } = alterada.reposicao === "repor"
              ? await hrRpc("rpc_hr_planeado_retirar", { _id: alterada.id, _repor: true })
              : await hrFrom("pessoas_horario_planeado").update({ ...alterada.reposicao, updated_by: autorId }).eq("id", alterada.id);
            if (error) falhou = true;
          }
          return falhou;
        };

        const falhar = async (erro: unknown) => {
          const reposicaoFalhou = await reporAlteradas();
          // Esta falha sai por `guardar` sem reler a ficha: reler aqui para o ecra nao mostrar o estado antigo.
          await load();
          if (reposicaoFalhou) {
            return {
              error: new Error(
                "A gravacao do horario falhou e nao foi possivel repor por completo o horario anterior: o horario desta pessoa pode estar incompleto. Confirma-o antes de continuar.",
              ),
            };
          }
          return { error: erro };
        };

        for (const linha of ficha.horarioPlaneado) {
          if (linhaPlaneadaDecorrida(linha, hoje) || (soExcecoes && linha.data === null)) continue;

          if (linha.data !== null || !linhaRecorrenteJaEmCurso(linha, inicio)) {
            const erro = await retirarLinha(linha.id);
            if (erro) return falhar(erro);
            continue;
          }

          // Ja acaba antes do inicio do novo: nao se estica nem se encurta.
          if (linha.valido_ate !== null && linha.valido_ate <= vespera) continue;

          const erro = await alterarLinha(linha.id, { valido_ate: vespera }, { valido_ate: linha.valido_ate });
          if (erro) return falhar(erro);
        }

        if (linhas.length === 0) return { error: null };

        // Em vigor = activo OU suspenso. So `activo` deixava o horario
        // planeado sem `vinculo_id` no dia em que o contrato fosse suspenso,
        // e sem erro nenhum a dizer porque.
        const vinculoActivo = ficha.vinculos.find(
          (vinculo) => vinculo.estado === "activo" || vinculo.estado === "suspenso",
        );
        const { error: erroInsert } = await hrFrom("pessoas_horario_planeado").insert(
          linhas.map((linha) => ({
            ...linha,
            pessoa_id: pessoaId,
            organization_id: orgId,
            vinculo_id: vinculoActivo?.id ?? null,
            // Uma regra recorrente NOVA comeca hoje, ou na data escolhida: e o
            // "abre outra" do ALTERAR. Uma excepcao por data leva a sua propria data e nunca
            // `valido_de` -- o CHECK da base impede-o.
            valido_de: linha.dia_semana !== null ? inicio : null,
            created_by: autorId,
            updated_by: autorId,
          })),
        );
        if (erroInsert) return falhar(erroInsert);
        return { error: null };
      }),
    [guardar, load, ficha.pessoa?.organization_id, ficha.vinculos, ficha.horarioPlaneado, pessoaId],
  );

  /**
   * CORRIGIR um intervalo de horario PLANEADO cuja janela ja decorreu: um
   * LANCAMENTO NOVO que aponta para o errado (`rpc_hr_planeado_corrigir`),
   * nunca uma reescrita -- a linha antiga fica visivel no historico. Exige
   * `hr.pessoas.horario.corrigir` (perigosa) e motivo escrito; a RPC recusa
   * corrigir uma linha que ainda esta em vigor ou no futuro (isso e
   * `savePlaneado`/ALTERAR) e uma linha que ja tem correccao viva. Mesmo
   * desenho de `definirNiss`/`revelarNiss`: RPC directa por dentro de
   * `guardar`.
   */
  const corrigirPlaneado = useCallback(
    (args: {
      horarioId: string;
      horaInicio: string | null;
      horaFim: string | null;
      localId: string | null;
      naoTrabalha: boolean;
      motivo: string;
    }) =>
      guardar(async () =>
        hrRpc("rpc_hr_planeado_corrigir", {
          _horario_id: args.horarioId,
          _hora_inicio: args.naoTrabalha ? null : args.horaInicio,
          _hora_fim: args.naoTrabalha ? null : args.horaFim,
          _local_id: args.localId,
          _nao_trabalha: args.naoTrabalha,
          _motivo: args.motivo,
        }),
      ),
    [guardar],
  );

  /**
   * O NISS em claro, uma vez, por RPC auditada. Devolve o valor ou lanca --
   * quem chama mostra a mensagem. NUNCA guardar o retorno em estado que
   * sobreviva ao ecra.
   */
  const revelarNiss = useCallback(async (): Promise<string | null> => {
    if (!pessoaId) return null;
    const { data, error: erro } = await hrRpc("rpc_hr_revelar_niss", { p_pessoa_id: pessoaId });
    if (erro) {
      if (!isPermissionError(erro)) captureFlowError(erro, "hr-pessoa-write");
      throw erro;
    }
    return (data ?? null) as string | null;
  }, [pessoaId]);

  const definirNiss = useCallback(
    (niss: string) =>
      guardar(async () => hrRpc("rpc_hr_definir_niss", { p_pessoa_id: pessoaId, p_niss: niss })),
    [guardar, pessoaId],
  );

  const { definirConta, definirBic, ligarConta, revogarConta } = usePessoaConta(pessoaId, guardar);

  return {
    ...ficha,
    loading,
    saving,
    notFound,
    error,
    refresh: load,
    savePessoa,
    saveDadosPessoais,
    saveIdentificacao,
    saveMorada,
    saveEmergencia,
    saveSaude,
    saveFardamento,
    saveSindicalizacao,
    saveVinculo,
    savePlaneado,
    corrigirPlaneado,
    revelarNiss,
    definirNiss,
    definirConta,
    definirBic,
    ligarConta,
    revogarConta,
  };
}
