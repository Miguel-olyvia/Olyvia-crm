/**
 * A lista de pessoas de RH da organizacao activa, e os tres numeros do topo.
 *
 * AMBITO
 * ------
 * Le sempre com `organization_id = organizacao activa`. A RLS ja garante o
 * isolamento (as politicas usam `has_anew_permission_in_org`, nunca
 * `get_user_visible_org_ids`), mas o filtro explicito diz na aplicacao o que
 * a base tambem diz -- e evita trazer fichas de outra organizacao se alguem
 * alargar uma politica por descuido.
 *
 * OS TRES CARTOES
 * ---------------
 * Total de activos, entradas nos ultimos 90 dias e saidas nos ultimos 90 dias
 * sao calculados EM MEMORIA sobre a lista ja carregada. Nao ha contagens
 * separadas na base nesta ronda: sao numeros pequenos e uma contagem `head`
 * por cartao triplicava os pedidos sem ganho nenhum. Quando a lista passar a
 * ser paginada, os cartoes deixam de poder ser derivados e passam a contagens
 * proprias -- fica dito aqui para nao passar em silencio.
 *
 * `activos` conta SO `estado_registo === "activo"` -- o registo da ficha, nao
 * o contrato. Misturar os dois fazia o cartao herdar qualquer defeito do
 * estado do contrato; quem quer contratos em curso tem a coluna da lista.
 *
 * ESTADO DO ACESSO
 * ----------------
 * Nao e uma coluna de `pessoas`: vem de `pessoas_contas`, num segundo select
 * juntado em memoria. Se esse select for recusado por falta de permissao, a
 * coluna mostra "sem conta" para todos em vez de partir a lista. Uma conta
 * desactivada em Utilizadores (ligacao ainda activa) passa a "inativo" pela
 * `rpc_hr_pessoas_estado_acesso`.
 *
 * ESTADO DO CONTRATO
 * ------------------
 * Tambem nao e uma coluna: `estado_contrato_derivado` vem de uma TERCEIRA
 * consulta agregada a `pessoas_vinculos` (uma so, para a organizacao inteira,
 * nunca uma por pessoa), reduzida por `lib/hr/estadoContrato.ts`. Recusada ou
 * a falhar, fica `null` para todos -- "nao sabemos", nunca "sem contrato".
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useCompany } from "@/contexts/CompanyContext";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getFriendlyErrorMessage } from "@/utils/friendlyError";
import { resolveCurrentBusinessUserId } from "@/lib/identity/resolveBusinessUserId";
import { hrFrom, hrRpc, isPermissionError } from "@/lib/hr/hrDb";
import { lerTodasAsPaginas } from "@/lib/hr/lerTodasAsPaginas";
import { mensagemDeErroCargo } from "@/lib/hr/errosCargo";
import { dataDeHoje, type NovaPessoaPayload } from "@/lib/hr/novaPessoa";
import { dataDaPrimeiraRetribuicao } from "@/lib/hr/novaPessoaCargo";
import { derivarEstadoContrato } from "@/lib/hr/estadoContrato";
import type { EstadoAcesso, EstadoVinculo, Pessoa, PessoaListItem } from "@/types/hr";

/**
 * Uma seccao do assistente que NAO ficou gravada.
 *
 * A pessoa nao se pode apagar (o DELETE de `pessoas` esta bloqueado por
 * politica restritiva), por isso uma falha a meio nao se desfaz: a ficha fica
 * criada e diz-se, por escrito, o que lhe falta. E isto que evita a
 * meia-pessoa silenciosa.
 */
export interface SeccaoFalhada {
  seccao:
    | "pessoais"
    | "identificacao"
    | "niss"
    | "morada"
    | "bancarios"
    // Os tamanhos de farda (`pessoas_fardamento`): satelite proprio, com a sua
    // permissao (`hr.pessoas.laborais.edit`). Falhar isto NAO desfaz a ficha.
    | "fardamento"
    | "emergencia"
    // Os dados de saude (`pessoas_dados_saude`) e a filiacao sindical
    // (`pessoas_sindicalizacao`): satelites proprios, art. 9.o do RGPD, cada um
    // com a sua permissao de escrita. Falhar um NAO desfaz a ficha nem o outro.
    | "saude"
    | "sindicalizacao"
    | "vinculo"
    // A versao inicial de horas contratadas (`pessoas_vinculos_horas`),
    // 20261130180000. Falhar isto NAO desfaz o vinculo nem a ficha: a pessoa
    // fica com o vinculo criado e horas_periodo/horas_frequencia NULL (o
    // mesmo estado, legitimo, de quem nao tem horas fixas) ate se corrigir na
    // propria ficha.
    | "horas"
    | "retribuicao"
    | "horario"
    // A afectacao ao centro escolhido no passo 3 (`pessoas_afectacoes`).
    // Falhar isto NAO desfaz a ficha; so fica sem local atribuido -- corrige-se
    // depois na propria ficha, na seccao de afectacoes.
    | "afectacao"
    | "acesso"
    // A ligacao a uma conta de CRM (`rpc_hr_ligar_conta`), escolhida no passo
    // 1 do assistente. Falhar isto NAO desfaz a ficha -- ela ja existe, e a
    // pessoa fica editavel e ligavel a partir do proprio ecra de detalhe
    // (`usePessoa.ligarConta`), que tenta a MESMA RPC outra vez.
    | "conta";
  mensagem: string;
}

export interface ResultadoCriacao {
  id: string;
  falhas: SeccaoFalhada[];
}

/** Colunas do nucleo que a lista precisa. Nunca `select("*")`. */
const COLUNAS_LISTA = [
  "id",
  "organization_id",
  "numero_interno",
  "primeiro_nome",
  "apelido",
  "nome_completo",
  "email_trabalho",
  "email_pessoal",
  "telefone_trabalho",
  "cargo",
  "cargo_id",
  "local_trabalho",
  "local_id",
  "entidade_legal_org_id",
  "reporta_a_pessoa_id",
  "data_admissao",
  "data_antiguidade",
  "data_saida",
  "estado_registo",
  "notas",
].join(", ");

export interface PessoasStats {
  activos: number;
  entradas90d: number;
  saidas90d: number;
}

const DIAS_JANELA = 90;

function dentroDaJanela(data: string | null, hoje: Date): boolean {
  if (!data) return false;
  const valor = new Date(`${data}T00:00:00`);
  if (Number.isNaN(valor.getTime())) return false;
  const diff = hoje.getTime() - valor.getTime();
  return diff >= 0 && diff <= DIAS_JANELA * 24 * 60 * 60 * 1000;
}

export function usePessoas() {
  const { activeCompany } = useCompany();
  const [pessoas, setPessoas] = useState<PessoaListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!activeCompany?.id) {
      setPessoas([]);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // PAGINADA: o PostgREST corta nas 1000 linhas em silencio, e uma lista de pessoas truncada faria o fecho da folha
      // (que grava para sempre) deixar gente de fora sem nenhum aviso. `id` desempata a ordem para as paginas nao
      // repetirem nem saltarem linhas. Uma falha a meio da paginacao falha a lista inteira (nunca uma lista parcial).
      const PAGINA_PESSOAS = 1000;
      const linhas: Pessoa[] = [];
      for (let inicio = 0; ; inicio += PAGINA_PESSOAS) {
        const { data: paginaPessoas, error: erroPessoas } = await hrFrom("pessoas")
          .select(COLUNAS_LISTA)
          .eq("organization_id", activeCompany.id)
          .is("deleted_at", null)
          .order("nome_completo", { ascending: true })
          .order("id", { ascending: true })
          .range(inicio, inicio + PAGINA_PESSOAS - 1);

        if (erroPessoas) throw erroPessoas;

        const daPagina = (paginaPessoas ?? []) as Pessoa[];
        linhas.push(...daPagina);
        if (daPagina.length < PAGINA_PESSOAS) break;
      }

      // Contas ligadas. Uma recusa aqui nao e um defeito: quem nao pode ler
      // `pessoas_contas` fica sem a coluna de estado do acesso, com a lista
      // toda de pe.
      // PAGINADA como as pessoas (uma ligacao activa por pessoa): cortada nas 1000, quem ficasse de fora aparecia
      // "sem conta". Uma falha em qualquer pagina e a falha de antes (mapa vazio), nunca um mapa parcial.
      const contasPorPessoa = new Map<string, EstadoAcesso>();
      const { data: contas, error: erroContas } = await lerTodasAsPaginas<{ pessoa_id: string }>((de, ate) =>
        hrFrom("pessoas_contas")
          .select("pessoa_id, estado")
          .eq("organization_id", activeCompany.id)
          .eq("estado", "activa")
          .order("pessoa_id", { ascending: true })
          .order("id", { ascending: true })
          .range(de, ate),
      );

      if (erroContas && !isPermissionError(erroContas)) {
        captureFlowError(erroContas, "hr-pessoas-load");
      }
      for (const conta of (contas ?? []) as Array<{ pessoa_id: string }>) {
        contasPorPessoa.set(conta.pessoa_id, "ativo");
      }
      // A ligacao fica "activa" quando a conta e desactivada em Utilizadores (rpc_delete_user so mexe em anew_users), e
      // quem le a lista do RH nao le anew_users: o estado da conta vem de `rpc_hr_pessoas_estado_acesso` (so pessoa_id +
      // ativo/inativo). Recusada, ausente (antes da migracao) ou a falhar, fica o que `pessoas_contas` ja disse.
      if (!erroContas && contasPorPessoa.size > 0) {
        try {
          const { data: estados, error: erroEstados } = await hrRpc("rpc_hr_pessoas_estado_acesso", {
            p_organization_id: activeCompany.id,
          });
          if (erroEstados) {
            if (!isPermissionError(erroEstados) && (erroEstados as { code?: string }).code !== "PGRST202") {
              captureFlowError(erroEstados, "hr-pessoas-load");
            }
          } else {
            for (const linha of (estados ?? []) as Array<{ pessoa_id: string; estado: string }>) {
              if (linha.estado === "inativo" && contasPorPessoa.has(linha.pessoa_id)) {
                contasPorPessoa.set(linha.pessoa_id, "inativo");
              }
            }
          }
        } catch (e) {
          // Nunca parte a lista: fica o que `pessoas_contas` ja disse.
          captureFlowError(e, "hr-pessoas-load");
        }
      }

      // Estado do contrato, derivado dos vinculos vivos -- UMA consulta
      // agregada para a organizacao inteira, nunca uma por pessoa. Tolerante
      // a falha exactamente como `pessoas_contas`: se recusada (falta de
      // `hr.pessoas.vinculos.view`, ou a janela de deploy antes da migracao
      // aplicada), a coluna fica `null` para todos e a lista continua de pe.
      const vinculosPorPessoa = new Map<string, EstadoVinculo[]>();

      // PAGINADA, e nao uma consulta so. O PostgREST devolve no maximo 1000
      // linhas por pedido, em silencio -- e os vinculos sao HISTORICO, varios
      // por pessoa. Uma organizacao com 250 pessoas e quatro contratos cada ja
      // passa o limite, e as pessoas cortadas apareciam como "Sem contrato":
      // seria o proprio defeito que esta mudanca existe para corrigir, agora
      // por outra via e mais dificil de ver.
      const PAGINA = 1000;
      let erroVinculos: unknown = null;
      for (let inicio = 0; ; inicio += PAGINA) {
        const { data: pagina, error } = await hrFrom("pessoas_vinculos")
          .select("pessoa_id, estado")
          .eq("organization_id", activeCompany.id)
          .is("deleted_at", null)
          .order("pessoa_id", { ascending: true })
          // `id` desempata: so `pessoa_id` nao e unico (varios vinculos por pessoa) e as paginas podiam repetir ou saltar linhas.
          .order("id", { ascending: true })
          .range(inicio, inicio + PAGINA - 1);

        if (error) {
          erroVinculos = error;
          break;
        }

        const linhasPagina = (pagina ?? []) as Array<{
          pessoa_id: string;
          estado: EstadoVinculo;
        }>;
        for (const vinculo of linhasPagina) {
          const lista = vinculosPorPessoa.get(vinculo.pessoa_id) ?? [];
          lista.push(vinculo.estado);
          vinculosPorPessoa.set(vinculo.pessoa_id, lista);
        }

        if (linhasPagina.length < PAGINA) break;
      }

      if (erroVinculos && !isPermissionError(erroVinculos)) {
        captureFlowError(erroVinculos, "hr-pessoas-load");
      }
      // Uma falha a meio da paginacao invalida o mapa inteiro: as paginas ja
      // lidas dariam "Sem contrato" a quem ficou de fora, que e pior do que
      // nao mostrar estado nenhum.
      if (erroVinculos) vinculosPorPessoa.clear();

      setPessoas(
        linhas.map((pessoa) => ({
          ...pessoa,
          estadoAcesso: contasPorPessoa.get(pessoa.id) ?? "semConta",
          estado_contrato_derivado: erroVinculos
            ? null
            : derivarEstadoContrato(
                (vinculosPorPessoa.get(pessoa.id) ?? []).map((estado) => ({ estado })),
              ),
        })),
      );
    } catch (e) {
      captureFlowError(e, "hr-pessoas-load");
      setPessoas([]);
      setError(await getFriendlyErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [activeCompany?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo<PessoasStats>(() => {
    const hoje = new Date();
    return {
      activos: pessoas.filter((p) => p.estado_registo === "activo").length,
      entradas90d: pessoas.filter((p) => dentroDaJanela(p.data_admissao, hoje)).length,
      saidas90d: pessoas.filter((p) => dentroDaJanela(p.data_saida, hoje)).length,
    };
  }, [pessoas]);

  /**
   * Cria a ficha completa a partir das cinco seccoes do assistente.
   *
   * ORDEM E FALHA PARCIAL -- a decisao que evita a meia-pessoa silenciosa
   * ------------------------------------------------------------------
   * Primeiro `pessoas`. Se esse insert falhar, nao ha ficha e lanca-se. Depois
   * cada satelite, um a um: se UM falhar, os outros continuam e a falha e
   * DEVOLVIDA a quem chama, com o nome da seccao. Nao se apaga a pessoa --
   * nem se poderia, o DELETE esta bloqueado por politica -- e nao se engole o
   * erro: a ficha abre e diz o que lhe falta.
   *
   * `organization_id` vem SEMPRE da organizacao activa e nunca do formulario:
   * a base recusaria de qualquer forma (a politica de INSERT exige
   * `hr.pessoas.create` naquela organizacao), mas nao se manda ao servidor uma
   * escolha que o utilizador nao devia poder fazer. E por isso que a "entidade
   * legal" deixou de ser um campo.
   *
   * O NISS vai por `rpc_hr_definir_niss`: a coluna esta revogada ao
   * `authenticated` no INSERT (20261120040000) e nao ha outro caminho. Falhar
   * o NISS nao pode fazer perder o resto -- e a falha mais provavel de todas.
   */
  const criarPessoa = useCallback(
    async (payload: NovaPessoaPayload): Promise<ResultadoCriacao> => {
      if (!activeCompany?.id) throw new Error("Sem organizacao activa");
      const organizationId = activeCompany.id;
      const autorId = await resolveCurrentBusinessUserId();
      const falhas: SeccaoFalhada[] = [];

      // `local_id` NAO vai neste insert: desde 20261130060000 e DERIVADO da
      // afectacao em aberto (`pessoas_afectacoes`) por um trigger AFTER, e
      // escreve-lo aqui deixaria a pessoa com um local sem nenhuma afectacao
      // por tras -- exactamente a segunda verdade que a migracao veio evitar.
      // Ver mais abaixo, depois do vinculo: e onde se insere a afectacao.
      const { local_id: localIdEscolhido, ...nucleoSemLocal } = payload.nucleo;

      const { data, error: erro } = await hrFrom("pessoas")
        .insert({
          organization_id: organizationId,
          ...nucleoSemLocal,
          created_by: autorId,
          updated_by: autorId,
        })
        .select("id")
        .single();
      if (erro) {
        // Recusas de regra de negocio do cargo (HRC08/09/02, igualdade salarial)
        // e de permissao nao sao defeitos: voltam traduzidas e nao vao para o
        // Sentry. So o inesperado e reportado (dentro de `mensagemDeErroCargo`).
        throw new Error(await mensagemDeErroCargo(erro, "hr-pessoa-write"));
      }
      const pessoaId = (data as { id: string }).id;

      // A ligacao a conta vai LOGO A SEGUIR ao nucleo, antes de qualquer
      // satelite: e a chamada mais barata, e a unica cujo falhanco muda o que
      // quem usa o assistente tem de fazer a seguir (ir ao ecra de detalhe
      // tentar de novo). Nunca apaga a ficha se falhar -- o DELETE esta
      // bloqueado por politica, e apagar seria pior: perdia-se o resto do
      // formulario por causa de uma ligacao que se repete num clique.
      if (payload.contaALigar) {
        const { error: erroLigacao } = await hrRpc("rpc_hr_ligar_conta", {
          p_pessoa_id: pessoaId,
          p_anew_user_id: payload.contaALigar,
        });
        if (erroLigacao) {
          falhas.push({
            seccao: "conta",
            mensagem: await mensagemDeErroCargo(erroLigacao, "hr-pessoa-write"),
          });
        }
      }

      const base = {
        pessoa_id: pessoaId,
        organization_id: organizationId,
        created_by: autorId,
        updated_by: autorId,
      };

      const gravar = async (
        seccao: SeccaoFalhada["seccao"],
        executar: () => Promise<{ error: unknown }>,
      ) => {
        const { error: falha } = await executar();
        if (!falha) return;
        falhas.push({ seccao, mensagem: await mensagemDeErroCargo(falha, "hr-pessoa-write") });
      };

      if (payload.dadosPessoais) {
        await gravar("pessoais", () =>
          hrFrom("pessoas_dados_pessoais").insert({ ...base, ...payload.dadosPessoais }),
        );
      }
      if (payload.identificacao) {
        await gravar("identificacao", () =>
          hrFrom("pessoas_identificacao").insert({ ...base, ...payload.identificacao }),
        );
      }
      if (payload.niss) {
        await gravar("niss", async () =>
          hrRpc("rpc_hr_definir_niss", { p_pessoa_id: pessoaId, p_niss: payload.niss }),
        );
      }
      if (payload.morada) {
        await gravar("morada", () =>
          hrFrom("pessoas_moradas").insert({ ...base, ...payload.morada }),
        );
      }
      // A conta bancaria NAO pode ir num insert: `pessoas_dados_bancarios` tem
      // a escrita revogada a `authenticated` e tres politicas restritivas a
      // false (20261120070000). O unico caminho e a RPC, depois de a pessoa
      // existir -- e como o NISS, pode falhar sozinha sem levar a ficha atras.
      const conta = payload.conta;
      if (conta) {
        await gravar("bancarios", async () =>
          hrRpc("rpc_hr_definir_conta", {
            p_pessoa_id: pessoaId,
            p_formato: conta.formato,
            p_conta: conta.numero,
            // So seguem com conta: a RPC exige o numero e e ela que grava
            // titular e banco (a agencia nao se pede neste formulario).
            p_titular: conta.titular,
            p_banco: conta.banco,
            // A agencia tem argumento proprio na RPC (7 argumentos); so segue
            // quando foi escrita, para a chamada de sempre ficar igual.
            ...(conta.agencia ? { p_agencia: conta.agencia } : {}),
            p_swift: conta.swift,
          }),
        );
      }
      // So o BIC, sem conta: `rpc_hr_definir_conta` exige o numero, por isso
      // o BIC tem a sua RPC pequena.
      if (payload.bicSozinho) {
        await gravar("bancarios", async () =>
          hrRpc("rpc_hr_definir_bic", {
            p_pessoa_id: pessoaId,
            p_bic: payload.bicSozinho,
          }),
        );
      }
      // Os tamanhos de farda tem satelite proprio (gate `hr.pessoas.laborais.edit`,
      // nao `pessoais.edit`). So se escreve havendo algum tamanho; uma falha
      // (por exemplo, sem essa permissao) nao desfaz a ficha nem os outros satelites.
      if (payload.fardamento) {
        await gravar("fardamento", () =>
          hrFrom("pessoas_fardamento").insert({ ...base, ...payload.fardamento }),
        );
      }
      if (payload.emergencia) {
        await gravar("emergencia", () =>
          hrFrom("pessoas_contactos_emergencia").insert({ ...base, ...payload.emergencia }),
        );
      }
      // Saude e sindicalizacao: opcionais, so seguem se o formulario as pediu
      // (e ele so as pede a quem pode escreve-las). A RLS repete a decisao.
      if (payload.saude) {
        await gravar("saude", () =>
          hrFrom("pessoas_dados_saude").insert({ ...base, ...payload.saude }),
        );
      }
      if (payload.sindicalizacao) {
        await gravar("sindicalizacao", () =>
          hrFrom("pessoas_sindicalizacao").insert({ ...base, ...payload.sindicalizacao }),
        );
      }

      // O vinculo precisa de existir ANTES da retribuicao e do horario: as
      // duas penduram nele por chave estrangeira composta.
      let vinculoId: string | null = null;
      if (payload.vinculo) {
        const { data: linha, error: falha } = await hrFrom("pessoas_vinculos")
          // `vinculoExtra`: categoria, categoria profissional, renovavel e isencao
          // (colunas de `pessoas_vinculos` que o assistente de cinco passos nao pede).
          .insert({ ...base, ...payload.vinculo, ...payload.vinculoExtra })
          .select("id")
          .single();
        if (falha) {
          falhas.push({
            seccao: "vinculo",
            mensagem: await mensagemDeErroCargo(falha, "hr-pessoa-write"),
          });
        } else {
          vinculoId = (linha as { id: string }).id;
        }
      }

      // Versao inicial de horas contratadas, no MESMO padrao da retribuicao
      // logo abaixo: satelite dependente de `vinculoId`, mesmo molde de
      // `pessoas_retribuicoes` (20261130180000, "quarto caminho de escrita").
      // `pessoas_vinculos.horas_periodo`/`horas_frequencia` deixaram de se
      // poder escrever directamente no INSERT acima (sao DERIVADOS por
      // trigger); esta e a via -- o trigger `hr_vinculos_horas_manter_valor_
      // em_vigor` repoe o valor em vigor no vinculo a seguir a este INSERT.
      // Falhar isto NAO desfaz o vinculo nem a ficha (doutrina dos satelites,
      // ver `SeccaoFalhada.afectacao`, acima): a pessoa fica so sem horas
      // contratadas registadas, corrigivel depois na propria ficha.
      if (payload.horasVinculo) {
        await gravar("horas", () =>
          hrFrom("pessoas_vinculos_horas").insert({
            ...base,
            ...payload.horasVinculo,
            vinculo_id: vinculoId,
          }),
        );
      }

      // So a parte DA PESSOA (os duodecimos): o valor base vem do cargo (fluxo 2) e
      // o subsidio de almoco da regra salarial da organizacao, sem opcao por
      // pessoa. A base recusa o INSERT directo em `pessoas_retribuicoes`; vai pela
      // RPC, DEPOIS do vinculo (que ela procura sozinha). A falha nao desfaz a
      // ficha (doutrina dos satelites): fica a pendencia e corrige-se na ficha.
      if (payload.retribuicao) {
        await gravar("retribuicao", () =>
          hrRpc("rpc_hr_retribuicao_definir_pessoal", {
            p_pessoa_id: pessoaId,
            // O cargo abre na admissao (ou hoje, da base); a primeira retribuicao
            // nao pode comecar antes, senao a base recusa com HRC11.
            p_desde: dataDaPrimeiraRetribuicao(
              payload.vinculo?.data_inicio as string | undefined,
              payload.nucleo.data_admissao,
              dataDeHoje(),
            ),
            // Sem p_subsidio: o valor vem da regra salarial; a RPC herda-o no servidor.
            p_subsidio_modo: null,
            p_duodecimos_pct: payload.retribuicao!.duodecimosPct,
            p_motivo: null,
          }),
        );
      }

      if (payload.horario && payload.horario.length > 0) {
        await gravar("horario", () =>
          hrFrom("pessoas_horario_planeado").insert(
            payload.horario!.map((linha) => ({ ...base, ...linha, vinculo_id: vinculoId })),
          ),
        );
      }

      // O local escolhido no assistente vira uma afectacao `declarada`, em
      // aberto -- NUNCA `pessoas.local_id` directamente (ver acima). O
      // trigger AFTER de `pessoas_afectacoes` e que acaba por o escrever.
      if (localIdEscolhido) {
        await gravar("afectacao", () =>
          hrFrom("pessoas_afectacoes").insert({
            ...base,
            local_id: localIdEscolhido,
            vinculo_id: vinculoId,
            valido_de: payload.nucleo.data_admissao ?? dataDeHoje(),
            valido_ate: null,
            origem: "declarada",
          }),
        );
      }

      // O CONVITE DE ACESSO NAO SE ENVIA NESTA RONDA. Nao ha caminho de
      // criacao de conta a partir do modulo de RH: o acesso continua a ser o
      // `membership` mais o papel, criado no ecra de Utilizadores. Em vez de um
      // interruptor que nao faz nada em silencio, a intencao e devolvida como
      // pendencia e o ecra diz onde se conclui.
      if (payload.acesso.enviar_convite || payload.acesso.role_id) {
        falhas.push({ seccao: "acesso", mensagem: "" });
      }

      await load();
      return { id: pessoaId, falhas };
    },
    [activeCompany?.id, load],
  );

  return { pessoas, stats, loading, error, refresh: load, criarPessoa };
}
