/**
 * Assistente do RH · as instruções do ecrã (campo `sistema`). Puro.
 *
 * As regras, a persona, o formato das respostas («O que fazer», «Onde»), o mapa da app e o formato do resumo de abertura
 * estão no prompt FIXO da Edge (`supabase/functions/rh-assistente-ai/prompt.ts`), que este texto não pode anular. Aqui vai
 * só o que o ecrã sabe: com quem fala, que ferramentas há e como as usar.
 */

/** A pergunta escondida que pede o resumo de abertura (o ecrã mostra «Resumo do dia»). */
export const PERGUNTA_RESUMO =
  "Faz o resumo de abertura do RH de hoje (os 4 blocos: Fora hoje; À espera de decisão; Contratos a terminar até 30 e de 31 a 60 dias; Variações do mês) e termina com «Por onde começar». Usa a ferramenta resumo_do_dia.";

export function instrucoesDoEcra({ nome, hoje, ferramentas }: { nome: string | null; hoje: string; ferramentas: readonly string[] }): string {
  return [
    `Ecrã: Recursos Humanos (/rh-exemplo). Hoje é ${hoje} (Europe/Lisbon).`,
    nome ? `Quem pergunta chama-se ${nome} (trata-o pelo primeiro nome, sem exageros).` : "Não sabes o nome de quem pergunta.",
    `Ferramentas disponíveis para este perfil: ${ferramentas.length ? ferramentas.join(", ") : "nenhuma"}. Uma ferramenta que não está nesta lista é falta de permissão: diz isso, nunca «0».`,
    "Datas nas ferramentas em ISO (AAAA-MM-DD, meses AAAA-MM). «Próxima semana» = segunda a domingo da semana seguinte; «este trimestre» = até ao fim do trimestre civil (calcula os dias a partir de hoje).",
    "Para a ficha de uma pessoa usa SÓ o campo `link` que a ferramenta devolveu (traz o id); acrescenta ?aba=… se precisares de outra aba.",
    "Quando a ferramenta trouxer `lista_cortada`, diz que há mais e liga para o ecrã onde se vê a lista inteira.",
    "Um resultado com `erro` ou `sem_permissao` diz-se tal e qual (não sabes; não é «nada»).",
  ].join("\n");
}
