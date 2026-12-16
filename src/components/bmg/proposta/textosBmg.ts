// BMG-Services (16/12): os textos institucionais da proposta, tirados da Formação BMG-Services (Downloads/Formacao_Modulo_1..3).
// Nada aqui é inventado: o «Quem somos» é a Apresentação do Módulo 1, o âmbito, o modelo de FM, a equipa, os KPI e as condições são
// do Módulo 3 (argumentário S1–S4, «Como se mede», «Condições contratuais de referência») e o plano de arranque segue as regras da
// app no fecho (reunião de arranque a +7 dias, início dos contratos a +15, avaliação aos 3 meses) e o P10/P11 do Módulo 2.
// Os números que a formação não dá (anos de mercado, n.º de clientes, satisfação) NÃO entram: o comercial acrescenta-os à mão.
import type { CodigoServico } from "@/hooks/bmg/tiposF2";

/** Módulo 1 · Apresentação. */
export const QUEM_SOMOS = {
  texto:
    "A BMG-Services é uma marca portuguesa fundada em 2017, com sede em Lisboa e delegação no Porto. Trabalhamos para aumentar a performance, o rendimento e a conservação dos ativos dos nossos clientes, poupando tempo e dinheiro, numa gestão eficiente e transparente.",
  resumo:
    "Reunimos num único modelo a gestão do ativo, manutenção, limpeza e concierge, com um gestor dedicado, tecnologia própria e SLAs contratualizados.",
  citacao: "A excelência é o nosso compromisso, a transparência é o nosso valor.",
  autor: "Ricardo Belchior, CEO",
  argumentos: [
    { titulo: "Performance", sub: "O ativo rende mais", texto: "Não vendemos manutenção. Entregamos um edifício que trabalha melhor e durante mais tempo." },
    { titulo: "Conservação", sub: "O ativo dura mais", texto: "Ação planeada em vez de reação. É aqui que nasce a poupança que se consegue medir." },
    { titulo: "Resposta", sub: "A paragem é curta", texto: "Tempo de resposta às urgências para evitar a suspensão prolongada de equipamentos." },
    { titulo: "Transparência", sub: "Os números veem-se", texto: "Prometemos exatamente o que entregamos, e mostramos os números todos os meses." },
  ],
} as const;

/** As quatro empresas, pelo serviço (as cores são as do tema: BMGest preto, BM24 azul, BMClean azul-claro, BMConcierge índigo). */
export const EMPRESAS: Record<CodigoServico, { empresa: string; servico: string; tom: "gest" | "m24" | "clean" | "conc"; frase: string }> = {
  S1: { empresa: "BMGest", servico: "Facility Management", tom: "gest", frase: "A camada base, presente em todos os pacotes. Um interlocutor único que responde pelo espaço." },
  S2: { empresa: "BM24", servico: "Manutenção", tom: "m24", frase: "Preventiva planeada e corretiva orçamentada. Seis áreas técnicas, um só interlocutor." },
  S3: { empresa: "BMClean", servico: "Limpeza", tom: "clean", frase: "Higiene, imagem e conservação sob contrato, com um padrão escrito, verificado e reportado." },
  S4: { empresa: "BMConcierge", servico: "Concierge", tom: "conc", frase: "Presença e representação do cliente perante quem entra, com supervisão auditada." },
};

/** Módulo 3 · o que cada serviço inclui (o «Vendemos» de cada argumentário). */
export const INCLUI: Record<CodigoServico, readonly string[]> = {
  S1: [
    "Interlocutor único com alçadas escritas",
    "Prazos legais e contratuais acompanhados até ao fim",
    "Faturação dos fornecedores verificada antes de aprovada",
    "Relatório mensal com indicadores e metas",
  ],
  S2: [
    "Plano de manutenção preventiva por equipamento",
    "Corretiva sempre com relatório e estimativa antes de avançar",
    "Piquete com valores e tempos definidos em contrato",
  ],
  S3: [
    "Dossiê do espaço com plano de tarefas por zona",
    "Equipa formada no espaço antes de o assumir",
    "Supervisão presencial com relatório escrito",
  ],
  S4: [
    "Dossiê do espaço permanentemente no local",
    "Formação certificada e verificada antes do posto",
    "Relatório mensal de ocorrências e pedidos",
  ],
};

/** Módulo 3 · S2 «Exclusões» e P7 «Declarar o que não está incluído». */
export const NAO_INCLUIDO =
  "Não incluído: corretiva (orçamentada à parte, sempre com aprovação prévia), materiais consumíveis, licenças, pareceres e projetos, meios de elevação e qualquer trabalho fora do previsto, sempre por proposta adicional.";

export const NAO_INCLUIDO_GERAL = "Não incluído: qualquer trabalho fora do previsto, que é sempre feito por proposta adicional, aceite antes de começar.";

/** Módulo 2 · P11 («O anúncio faz-se na venda»). */
export const COMPROMISSO_3_MESES =
  "Anunciamos já a avaliação aos três meses: comprometemo-nos a ser avaliados pelo que prometemos nesta proposta.";

/** Módulo 1 · Apresentação e P7 («A proposta apresenta-se em reunião»). */
export const FRASE_FECHO = "Prometemos exatamente o que entregamos, e provamo-lo aos três meses.";

/** Módulo 3 · S1 «Dois modelos, dois compradores». */
export const MODELO_FM = {
  corporate:
    "FM operacional no espaço do cliente: um interlocutor único dedicado ao edifício, com a BMG a assegurar a gestão integral (manutenção, limpeza, subcontratos e pedidos) e supervisão permanente da operação.",
  residencial:
    "Gestão integral do edifício: interlocução com a administração, gestão financeira em plataforma própria, validação e pagamento a fornecedores, acompanhamento de obras, manutenções, inspeções e seguros.",
  pilares: [
    { titulo: "Alçadas escritas", texto: "O que o gestor decide sozinho, o que precisa de aprovação e o que é escalado." },
    { titulo: "Comunicação preventiva", texto: "Alterações e intervenções comunicadas antes de virarem reclamação." },
    { titulo: "Rigor financeiro", texto: "Faturação reconciliada e validada antes de seguir para aprovação." },
    { titulo: "Backlog gerido", texto: "Cada intervenção com prioridade e horizonte, gerida até fechar." },
  ],
} as const;

/** Módulo 3 · S2 («gestor de contrato, gestor operacional, coordenador e técnico») e Módulo 2 · P10 (Diretor de Operações). */
export const EQUIPA = {
  direcao: "Diretor de Operações",
  direcaoTexto: "Presente na reunião de arranque e responsável pela operação.",
  gestor: "Gestor de FM dedicado",
  gestorTexto: "Interlocutor único do edifício, com substituto designado.",
  nota: "Há sempre alguém acima de quem executa a responder pelo edifício. O histórico fica registado em sistema e não sai pela porta se alguém mudar.",
  porServico: {
    S1: "Gestão de contrato, fornecedores, prazos legais e reporting",
    S2: "Gestor operacional, coordenador e técnicos BM24; subcontratos homologados quando a especialidade o exige",
    S3: "Gestora de centro, equipa BMClean formada no espaço e supervisão auditada",
    S4: "Equipa BMConcierge formada e verificada antes do posto, com supervisão auditada",
  } satisfies Record<CodigoServico, string>,
} as const;

/** Plano de arranque (90 dias): as datas da app no fecho (+7 arranque, +15 início, 3 meses avaliação) e o P10/P11 do Módulo 2. */
export const FASES_ARRANQUE = [
  { dia: "D0", titulo: "Adjudicação", texto: "Datas de adjudicação e de início confirmadas por escrito." },
  { dia: "D+7", titulo: "Reunião de arranque", texto: "Com o Diretor de Operações: plano dos primeiros 30 dias e entrega da ficha, do diagnóstico e da proposta à operação." },
  { dia: "D+15", titulo: "Início dos serviços", texto: "Contratos ativos e equipas formadas no espaço antes de o assumirem." },
  { dia: "D+30", titulo: "Primeiro relatório mensal", texto: "Estado do espaço, ocorrências, riscos e decisões que dependem de si, em reunião." },
  { dia: "D+60", titulo: "Backlog e preventivas", texto: "Backlog priorizado com horizonte e plano de preventivas em curso; segundo relatório mensal." },
  { dia: "D+90", titulo: "Avaliação aos 3 meses", texto: "Avaliação formal do serviço face ao que foi prometido nesta proposta, com recolha de testemunho." },
] as const;

/** Módulo 3 · «Como se mede» (só os indicadores com meta escrita na formação). */
export const KPIS: Record<CodigoServico, readonly { indicador: string; meta: string; freq: string }[]> = {
  S1: [
    { indicador: "Conclusão das prioridades do mês", meta: "≥ 80 %", freq: "Mensal" },
    { indicador: "SLA de resposta e de resolução de reclamações", meta: "Dentro do alvo", freq: "Mensal" },
    { indicador: "Faturação validada dentro do prazo", meta: "100 %", freq: "Mensal" },
    { indicador: "Prazos legais e contratuais cumpridos", meta: "100 %", freq: "Mensal" },
    { indicador: "Satisfação da administração e dos utilizadores", meta: "≥ 8,0", freq: "Trimestral" },
  ],
  S2: [
    { indicador: "Cumprimento do plano de preventivas", meta: "Definida em contrato", freq: "Mensal" },
    { indicador: "Tempo de resposta ao piquete e à urgência", meta: "Definido em contrato", freq: "Mensal" },
    { indicador: "Relatório mensal entregue", meta: "100 %", freq: "Mensal" },
  ],
  S3: [
    { indicador: "Supervisão auditada com relatório por visita", meta: "Meta crescente", freq: "Mensal" },
    { indicador: "Resposta a contactos", meta: "No próprio dia útil", freq: "Contínuo" },
    { indicador: "Ruturas de stock mínimo que cheguem ao cliente", meta: "Zero", freq: "Mensal" },
  ],
  S4: [
    { indicador: "Supervisão auditada e reportada", meta: "Todos os meses", freq: "Mensal" },
    { indicador: "Relatório de ocorrências e pedidos atendidos", meta: "100 %", freq: "Mensal" },
  ],
};

/** Módulo 3 · S2 «Condições contratuais de referência» (as mesmas da app: 12 meses, renovação, 60 dias, atualização anual). */
export const CONDICOES = [
  { titulo: "Duração", texto: "12 meses, com renovação automática por iguais períodos." },
  { titulo: "Denúncia", texto: "Por escrito, com 60 dias de antecedência face ao termo ou à renovação." },
  { titulo: "Faturação", texto: "Mensal, emitida até ao 8.º dia útil do mês a que respeita; pagamento até ao dia 20." },
  { titulo: "Atualização anual", texto: "Pelo CCT do setor, pelo salário mínimo nacional ou, na falta de legislação, pela variação média do índice de preços do INE nos 12 meses anteriores. Sempre comunicada por escrito antes de entrar em vigor." },
  { titulo: "Trabalhos adicionais", texto: "Todo o trabalho fora do previsto é feito por proposta adicional, aceite antes de começar." },
  { titulo: "Seguros", texto: "Acidentes de trabalho e responsabilidade civil válidos durante toda a vigência, com comprovativo sempre que pedido." },
] as const;

/** Módulo 2 · P8 bloco H e P11. */
export const PROXIMOS_PASSOS = [
  "Confirmar o pacote e o âmbito",
  "Marcar a data de adjudicação e a data de início",
  "Reunião de arranque com o Diretor de Operações",
  "Início dos serviços",
  "Avaliação aos 3 meses, com recolha de testemunho",
] as const;
