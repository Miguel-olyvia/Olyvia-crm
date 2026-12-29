import * as Sentry from "@sentry/react";

/**
 * Business flows that swallow errors on purpose (the user keeps going) but
 * whose silent failure is invisible in production. The tag groups them in
 * Sentry so an alert can fire per flow instead of drowning in generic noise.
 */
export type BusinessFlow =
  // Os processos do RH (entrada, saída, medicina, formação) e os ficheiros deles.
  | "rh-processos"
  | "rh-ficheiro-subir"
  // As condições do contrato de uma admissão e a pré-visualização (janela «Enviar contrato»).
  | "hr-contrato-admissao"
  | "proposal-workflow"
  // The proposal's stored value silently drifting out of date after a
  // rejection/reopen. Kept apart from `proposal-workflow` because the symptom
  // is wrong numbers on screen, not a stalled automation.
  | "proposal-value-recalculation"
  // Resolving the sender's `anew_users.id` before writing the interaction
  // record. On failure the interaction is still written, but with no author.
  | "email-sender-identity"
  | "proposal-bulk-send"
  | "proposal-bulk-pdf-export"
  | "contract-send-tracking"
  | "entity-interaction-tracking"
  | "lead-contact-update"
  | "lead-contact-results-load"
  // ---------------------------------------------------------------------
  // Flows added by the "caught errors that only lived in a toast" sweep.
  // Each tag marks a place where the system failed to do what it promised
  // (the record was not saved, the document was not produced, the automation
  // did not run) and where the user cannot fix it themselves. Sites where the
  // error IS the correct answer — validation, permissions, expired session,
  // integration not configured, offline — are deliberately NOT tagged, so the
  // Sentry alerts stay meaningful. See
  // vault/ficheiros/infraestrutura-seguranca/classificacao-erros-toast.md
  // for the site-by-site rationale.
  // ---------------------------------------------------------------------
  // Commercial records: create/update/delete/stage changes that lose the
  // user's work or leave the pipeline in a state nobody asked for.
  | "proposal-lifecycle"
  | "quote-lifecycle"
  | "deal-lifecycle"
  | "client-lifecycle"
  | "contact-lifecycle"
  | "lead-lifecycle"
  | "purchase-order-lifecycle"
  | "stock-lifecycle"
  // The quote was accepted but the automation that turns it into a proposal
  // did not run. Split out because the symptom is a missing follow-up
  // document, not a failed click.
  | "quote-acceptance-workflow"
  // Documents the system promised to produce or deliver.
  | "proposal-document-export"
  | "quote-document-export"
  | "purchase-order-document"
  | "entity-email-send"
  // Bulk data in and out: XLSX/CSV export and import.
  | "record-export-import"
  // What a client sees on the portal. A failure here is invisible to us and
  // the client has no other route.
  | "client-portal-proposal"
  | "client-portal-contract"
  | "client-portal-direct-sale"
  | "client-portal-access"
  // Writes that can land half-applied and leave wrong data behind, rather
  // than simply failing. Grouped by what ends up corrupted.
  | "pricing-partial-write"
  | "config-partial-write"
  | "org-structure-partial-write"
  | "bulk-record-action"
  | "soft-delete-restore"
  | "entity-conversion"
  // Inbound lead capture: if this breaks, leads are lost silently.
  | "form-submission-intake"
  | "campaign-lead-intake"
  // Loading a user's permission scopes: an empty result here can silently
  // wipe scopes on confirm, so a failed read is a security-relevant defect.
  | "permissions-scope-load"
  // Numbers of the Inventory "Today" screen and menu counters
  // (rpc_inventory_today). On failure every counter hides itself, so a
  // timeout/permission error would otherwise look like "nothing pending".
  | "inventory-today-load"
  // Suggested stock transfers for client orders (rpc_ec_transfer_suggestions).
  // On failure the section hides itself, which would look like "nothing to move".
  | "ec-transfer-suggestions-load"
  // Global search box in the top header (rpc_inventory_global_search). The box
  // shows an error line; this tells real failures (timeout, privileges) apart
  // from "no results".
  | "inventory-global-search"
  // Fleet screens (fleet_* tables, fleet_v_vehicles and the lists of other
  // modules used by the fleet forms). A failed read shows an error banner with
  // "try again", but RLS/timeouts must not look like "no vehicles".
  | "fleet-load"
  // Remaining one-offs.
  | "ai-assistant"
  | "account-deletion-request"
  | "media-asset-delete"
  | "onboarding-completion"
  // A raw database/PostgREST error reached the UI unfiltered and was hidden
  // by `sanitizeDbErrorForDisplay`. This tag is deliberately generic (it
  // covers every call site, not one flow): it exists so production tells us
  // which of the ~500 uninstrumented toast sites still leak technical text,
  // instead of someone having to guess or grep for it. See
  // vault/ficheiros/infraestrutura-seguranca/classificacao-erros-toast.md.
  | "db-error-leaked-to-ui"
  // Recursos Humanos, modulo 1 (Colaboradores). A ficha de RH e a unica copia
  // de dados que ninguem mais tem: se a leitura falhar por defeito (nao por
  // falta de permissao, que e resposta legitima e nao vem para aqui) a pessoa
  // aparece incompleta sem ninguem saber, e se a escrita falhar o utilizador
  // perde o que escreveu no formulario.
  | "hr-pessoas-load"
  | "hr-pessoa-write"
  // Eliminar pessoa (soft delete) e o estado do acesso (conta desativada em Utilizadores).
  | "hr-pessoa-eliminar"
  | "hr-pessoa-estado-acesso"
  // Convite de admissao: enviar (autenticado), e o preenchimento publico
  // (sem sessao) que le e submete pelo token. Uma recusa por permissao ou um
  // token invalido/expirado/usado sao respostas legitimas e nao vem para
  // aqui -- so falha de rede, timeout ou erro de sintaxe.
  | "hr-convite-admissao-criar"
  | "hr-convite-admissao-prolongar"
  | "hr-convite-admissao-cancelar"
  | "hr-convite-admissao-publico"
  | "hr-convite-admissao-rascunho"
  | "hr-convite-admissao-resumo"
  | "hr-convite-admissao-conflitos"
  | "hr-convite-admissao-reenviar"
  // Pipeline e revisao do RH (V3a): a lista, a leitura da revisao e a segunda leitura (NISS/IBAN). So defeitos; o
  // Error sintetico nunca leva corpo da base nem valores sensiveis.
  // Canal de denúncias (RPCs rpc_denuncia* e Edge denuncia-publica). O Error sintético leva só a operação e o código
  // («denuncias:<operacao>:<codigo>»): nunca texto do caso, identidade, código de acompanhamento, PIN nem sessão. Uma regra do
  // canal (HRDxx) ou uma recusa por permissão são respostas corretas e não vêm para aqui.
  | "hr-denuncias"
  | "hr-admissao-pipeline"
  | "hr-admissao-revisao"
  | "hr-admissao-revisao-sensivel"
  | "hr-admissao-posicoes-campos"
  | "hr-criar-acesso-pessoa"
  // Portal do colaborador, lado do RH: documentos, pedidos e o envio de um
  // ficheiro novo. Uma recusa por permissao nao vem para aqui.
  | "hr-portal-documentos-ler"
  | "hr-portal-pedido-ficheiros"
  | "hr-portal-anexar-enviar"
  // Locais de trabalho e papeis de acesso, lidos pelo assistente de criacao de
  // pessoa e pelo editor de horario. Uma recusa por permissao nao vem para
  // aqui; uma falha de rede vem, porque sem locais o horario perde o "onde".
  | "hr-locais-load"
  | "hr-locais-write"
  | "hr-papeis-load"
  // Contas de CRM ligaveis a uma ficha nova (assistente de criacao de
  // pessoa). Uma recusa por permissao nao vem para aqui -- o selector so
  // fica sem candidatos; uma falha de rede sim, porque o preenchimento por
  // conta desaparece em silencio sem esta instrumentacao.
  | "hr-contas-ligaveis-load"
  // Ausencias e ferias. A leitura falhada deixa o contador a zeros e o zero
  // e indistinguivel de "nao tem direito nenhum" -- por isso um defeito de
  // leitura tem de ser visto. A escrita falhada perde um pedido ou uma
  // decisao de aprovacao, que sao o registo de quem autorizou o que.
  | "hr-ausencias-load"
  | "hr-ausencias-write"
  // Afectacoes a centros (`pessoas_afectacoes`, 20261130060000). A leitura
  // falhada esconde onde a pessoa trabalha; a escrita falhada perde uma
  // alteracao ou uma correccao de historico -- as duas tem de se ver.
  | "hr-afectacoes-load"
  | "hr-afectacoes-write"
  // Colocacao no organograma (`pessoas_colocacao_organograma`, 20261130080000)
  // -- a filial/estrutura da PESSOA, independente das afectacoes a centros
  // acima. Mesma razao: a leitura falhada esconde a classificacao actual; a
  // escrita falhada perde uma alteracao ou uma correccao de historico.
  | "hr-colocacao-organograma-load"
  | "hr-colocacao-organograma-write"
  // Horas contratadas versionadas (`pessoas_vinculos_horas`, 20261130120000).
  // Mesma razao das afectacoes: a leitura falhada esconde as horas em vigor;
  // a escrita falhada perde uma alteracao ou uma correccao de historico.
  | "hr-vinculo-horas-load"
  | "hr-vinculo-horas-write"
  // Historico de alteracoes ao contrato (`pessoas_vinculos_alteracoes`): a
  // leitura falhada deixa o cartao vazio como se nada tivesse mudado.
  | "hr-vinculo-alteracoes-load"
  // Motor de fim de contrato (20261210320000..370000): regras da organizacao,
  // excepcao por contrato, renovar/terminar, indicacoes do responsavel e lista
  // "Contratos a terminar". A leitura falhada esconde um fim de contrato que
  // vem ai; a escrita falhada perde uma decisao do RH ou uma indicacao da chefia.
  | "hr-regras-fim-contrato-load"
  | "hr-regras-fim-contrato-write"
  | "hr-contrato-fim-load"
  | "hr-contrato-fim-write"
  // Retribuicao versionada (`pessoas_retribuicoes`, 20261120060000, ALTERAR/
  // CORRIGIR desde 20261201040000). Mesma razao das horas contratadas.
  | "hr-retribuicao-load"
  | "hr-retribuicao-write"
  // Cargo e salario (fluxo 2): o historico de cargos da pessoa (`pessoas_cargos`,
  // `rpc_hr_pessoa_mudar_cargo`) e a RPC que muda o salario de um cargo
  // (`rpc_hr_cargo_definir_salario`). As recusas de regra de negocio (HRC01..HRC12)
  // NAO se reportam: sao a resposta correcta da base.
  | "hr-pessoa-cargo-load"
  | "hr-pessoa-cargo-write"
  | "hr-cargo-definir-salario"
  | "hr-assiduidade-load"
  | "hr-assiduidade-write"
  | "hr-relatorio-assiduidade-mensal-load"
  | "hr-relatorio-assiduidade-mensal-write"
  // Falha a gerar/juntar o PDF do relatorio mensal (uma pessoa ou toda a
  // organizacao) -- o utilizador clicou em "Exportar" e nao recebeu ficheiro.
  | "hr-relatorio-assiduidade-mensal-pdf-export"
  | "hr-documentos-load"
  | "hr-documentos-modelos-load"
  | "hr-documentos-emitir"
  | "hr-documentos-ver-conteudo"
  | "hr-documentos-assinar"
  | "hr-documentos-anexar-ficheiro"
  | "hr-documentos-obter-url-ficheiro"
  | "hr-documentos-criar-por-upload"
  | "hr-documentos-assinatura-externa"
  | "hr-admissao-pendencias"
  | "hr-pessoa-duplicados-candidatos"
  // Anexos da admissao (cartao de cidadao, comprovativo de IBAN, fotografia).
  // So entram falhas inesperadas (rede, 5xx, resposta sem corpo, falha do PUT
  // para a quarentena): uma recusa de formato/tamanho/limite ou de permissao
  // e a resposta correcta e nao vem para aqui.
  // - `hr-convite-anexos`: o ecra publico do convite (sem sessao).
  // - `hr-pessoa-anexos-carregar`: a lista de anexos na ficha do RH.
  // - `hr-anexo-obter-url`: o URL assinado de um anexo (`hr-anexo-url`).
  // - `hr-anexo-rh`: o RH anexa, substitui ou remove um ficheiro (`hr-anexo-rh`).
  // - `hr-pessoa-fotografia`: o URL da fotografia do cabecalho da ficha.
  | "hr-convite-anexos"
  | "hr-pessoa-anexos-carregar"
  | "hr-anexo-obter-url"
  | "hr-anexo-rh"
  | "hr-pessoa-fotografia"
  // Periodo de processamento salarial (`hr_periodos_processamento`,
  // 20261201220000) -- ciclo de vida abrir/fechar. Mesma razao das outras
  // escritas versionadas de RH: a leitura falhada esconde se o periodo esta
  // aberto ou fechado; a escrita falhada perde uma abertura ou um fecho.
  | "hr-processamento-periodo-load"
  | "hr-processamento-periodo-write"
  // Lancamentos pontuais dentro de um periodo (`hr_processamento_
  // lancamentos`, 20261201230000) -- premios e outros valores pontuais.
  | "hr-processamento-lancamentos-load"
  | "hr-processamento-lancamentos-write"
  // Retribuicoes/horas de TODA a organizacao, para o resumo de "Processamento
  // Salarial" (`ProcessamentoVisaoGeralTab`) -- versao "toda a organizacao,
  // uma query" de `hr-retribuicao-load`/`hr-vinculo-horas-load`. So leitura:
  // este ecra nunca escreve retribuicao nem horas.
  | "hr-retribuicoes-vigentes-organizacao-load"
  | "hr-horas-vigentes-organizacao-load"
  // Horas extra (`rpc_hr_horas_extra_*`): so defeitos (rede, sem codigo legivel); as recusas de negocio nao se reportam.
  | "hr-horas-extra-listar"
  | "hr-horas-extra-saldo"
  | "hr-horas-extra-config-ler"
  | "hr-horas-extra-config-guardar"
  // Margem de tempo e desvios (rpc_hr_desvios_*, rpc_hr_desvio_validar).
  | "hr-desvios-config-ler"
  | "hr-desvios-config-guardar"
  | "hr-desvios-listar"
  | "hr-desvios-detetar"
  | "hr-desvios-validar"
  | "hr-desvios-assinaturas"
  | "hr-horas-extra-autorizacoes"
  | "hr-horas-extra-autorizar"
  | "hr-horas-extra-detetar"
  | "hr-hora-extra-decidir"
  | "hr-hora-extra-registar"
  // Funções neg_* da página Pessoas: só os erros inesperados (os códigos NG são esperados).
  | "pessoas-neg"
  // O registo de ativos (/ativos): ler a lista e as opções, e escrever (criar, alterar, desativar, ligar a uma pessoa).
  | "ativos-listar"
  | "ativos-escrever"
  // Documentos e fotos do património (patrimonio-anexo): só os erros inesperados (as recusas de negócio não são defeito).
  | "patrimonio-anexo";

/**
 * A Supabase/PostgREST error: a plain object carrying a `message` (and usually
 * `code`/`details`/`hint`) but NOT an `Error` instance. `Sentry.captureException`
 * cannot pull a title out of such an object, so it falls back to the useless
 * "Object captured as exception with keys: code, details, hint, message" —
 * hiding the real cause (e.g. 42501 RLS on schedule_resources, 57014 timeout).
 */
interface SupabaseLikeError {
  message: string;
  code?: unknown;
  details?: unknown;
  hint?: unknown;
}

function isSupabaseLikeError(error: unknown): error is SupabaseLikeError {
  return (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof (error as { message: unknown }).message === "string"
  );
}

/**
 * Reports an error that the calling code deliberately swallows.
 *
 * Purely additive: callers keep their own `console.error` for local debugging
 * and keep whatever recovery behaviour they already had. This never throws —
 * observability must not become the thing that breaks the flow.
 */
export function captureFlowError(error: unknown, flow: BusinessFlow): void {
  try {
    // A real `Error` already reports with its message as the title. A plain
    // Supabase-shaped object does not — so wrap it in a real `Error` that
    // carries the readable `message`, and stash the structured fields in a
    // dedicated context. Both the Error message and the `supabase` context
    // still pass through Sentry's `beforeSend` scrubber (see lib/sentry/scrub),
    // so any PII in `message`/`details`/`hint` is redacted there, not here.
    if (!(error instanceof Error) && isSupabaseLikeError(error)) {
      const realError = new Error(error.message);
      realError.name = "SupabaseError";
      Sentry.captureException(realError, {
        tags: { flow },
        contexts: {
          supabase: {
            code: error.code,
            details: error.details,
            hint: error.hint,
          },
        },
      });
      return;
    }
    Sentry.captureException(error, { tags: { flow } });
  } catch {
    // Sentry not initialised (tests, local dev without DSN) or transport
    // failure. Nothing useful to do — the console.error at the call site
    // remains the local signal.
  }
}
