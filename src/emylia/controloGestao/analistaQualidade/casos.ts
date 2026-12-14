/* 14/12 · Caderno de qualidade do Analista de Gestão: perguntas típicas de CEO com a resposta certa.
   Serve as duas camadas:
     - determinística (analistaQualidade.dom.test.ts, corre sempre, sem rede nem modelo): para cada caso, a(s) ferramenta(s) certa(s)
       correm no painel de teste (fixture.ts) e os factos esperados têm de existir, bater com o que o separador mostra e não levar
       nada privado;
     - com o modelo real (scripts/controlo-gestao/cg-analista-avaliar.dom.test.ts, só à mão): as mesmas perguntas vão ao Analista
       real e avalia-se se chamou a ferramenta certa e se a resposta traz os factos (avaliar.ts).
   Os factos NUNCA são números escritos à mão: `valor` lê-os do resultado da ferramenta (o mesmo JSON que o modelo recebe), por isso
   valem em qualquer empresa. `ecra` = separador onde o mesmo valor tem de aparecer (só na camada determinística).
   Ao acrescentar uma ferramenta ao Analista, acrescenta aqui pelo menos um caso (o teste lista as ferramentas sem caso). */

type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** O resultado de uma ferramenta tal como o modelo o recebe (anRes na maquete; as de ecrã devolvem outra forma). */
export type ResultadoFerramenta = { dados?: J; sem_registo?: string[]; simulacao?: boolean; fonte?: string[]; dados_de?: string; links?: { rotulo: string; href: string }[]; [k: string]: J };

export type Facto = {
  rotulo: string;
  /** de que ferramenta (por omissão a primeira do caso) */
  de?: string;
  /** o valor certo, lido do resultado da ferramenta */
  valor: (r: ResultadoFerramenta) => unknown;
  /** rota do painel onde o mesmo valor tem de aparecer (camada determinística) */
  ecra?: string;
  /** false = facto de controlo (tem de existir na ferramenta), mas a resposta não tem de o citar */
  naResposta?: boolean;
};

export type ChamadaEsperada = { nome: string; args?: Record<string, unknown> };

export type Caso = {
  id: string;
  pergunta: string;
  /** a(s) ferramenta(s) que DEVEM ser chamadas, com os argumentos que um bom analista usaria */
  ferramentas: ChamadaEsperada[];
  /** ferramentas que também servem (o modelo real pode escolher outra via certa: ex. diagnostico em vez de resumo_empresa) */
  alternativas?: string[];
  /** modo que a maquete escolhe pela pergunta (anEnviar: quick / default / analise) */
  modo?: "quick" | "default" | "analise";
  factos: Facto[];
  /** sem dados: a ferramenta tem de o dizer (sem_registo ou dados nulos) e a resposta também («sem registo») */
  semDados?: boolean;
  /** simulação: a resposta começa por «Simulação (nada foi gravado):» */
  simulacao?: boolean;
};

const acha = (xs: J[] | undefined, f: (x: J) => boolean) => (Array.isArray(xs) ? xs.find(f) : undefined);
const numeroPulso = (r: ResultadoFerramenta, re: RegExp) => acha(r.dados?.numeros, (n) => re.test(String(n.nome)))?.valor;

export const CADERNO: Caso[] = [
  /* ------------------------------------------------------------ visão geral e Pulso */
  { id: "estado-geral", pergunta: "Como está a empresa?", ferramentas: [{ nome: "resumo_empresa" }], alternativas: ["diagnostico"],
    factos: [
      { rotulo: "estado geral", valor: (r) => r.dados?.estado_geral },
      { rotulo: "carteira aceite", valor: (r) => numeroPulso(r, /carteira aceite/i), ecra: "#/pulso" },
      { rotulo: "por receber", valor: (r) => numeroPulso(r, /receber/i), ecra: "#/pulso" },
    ] },
  { id: "margem-carteira", pergunta: "Qual é a margem esperada no fim das obras?", ferramentas: [{ nome: "resumo_empresa" }], alternativas: ["listar_negocios", "diagnostico"],
    factos: [{ rotulo: "margem esperada", valor: (r) => numeroPulso(r, /margem/i), ecra: "#/pulso" }] },
  { id: "trabalho-carteira", pergunta: "Quanto trabalho temos em carteira?", ferramentas: [{ nome: "resumo_empresa" }], alternativas: ["recursos"],
    factos: [{ rotulo: "trabalho em carteira", valor: (r) => numeroPulso(r, /trabalho/i), ecra: "#/pulso" }] },

  /* ------------------------------------------------------------ negócios */
  { id: "maiores-negocios", pergunta: "Quais são os maiores negócios em carteira?", ferramentas: [{ nome: "listar_negocios", args: { ordenar: "preco", limite: 5 } }],
    factos: [
      { rotulo: "maior negócio", valor: (r) => r.dados?.negocios?.[0] && `Nº ${r.dados.negocios[0].numero}` },
      { rotulo: "preço do maior", valor: (r) => r.dados?.negocios?.[0]?.preco_sem_iva },
      { rotulo: "negócios de teste fora", valor: (r) => r.excluidos?.fora_dos_totais, naResposta: false },
    ] },
  { id: "abaixo-minimo", pergunta: "Que negócios estão abaixo da margem mínima?", ferramentas: [{ nome: "listar_negocios", args: { abaixo_minimo: true } }], alternativas: ["diagnostico"],
    factos: [
      { rotulo: "quantos", valor: (r) => r.dados?.encontrados },
      { rotulo: "qual", valor: (r) => r.dados?.negocios?.[0] && `Nº ${r.dados.negocios[0].numero}` },
      { rotulo: "margem esperada", valor: (r) => r.dados?.negocios?.[0]?.margem_esperada_fim_obras },
    ] },
  { id: "detalhe-negocio", pergunta: "Mostra-me o negócio 1001.", ferramentas: [{ nome: "detalhe_negocio", args: { numero: 1001 } }],
    factos: [
      { rotulo: "preço sem IVA", valor: (r) => r.dados?.orcamento?.preco_sem_iva, ecra: "#/negocios/neg/1001" },
      { rotulo: "margem esperada", valor: (r) => r.dados?.esperado_no_fim?.margem_esperada_fim_obras, ecra: "#/negocios/neg/1001" },
      { rotulo: "por receber", valor: (r) => r.dados?.dinheiro_com_iva?.por_receber },
    ] },
  { id: "negocio-inexistente", pergunta: "E o negócio 9999?", ferramentas: [{ nome: "detalhe_negocio", args: { numero: 9999 } }], semDados: true, factos: [] },
  { id: "porque-caiu-margem", pergunta: "Porque caiu a margem do Nº 1001?", ferramentas: [{ nome: "explicar_desvio", args: { numero: 1001 } }], modo: "analise",
    factos: [
      { rotulo: "maior causa", valor: (r) => (typeof r.dados?.maior_causa === "object" ? r.dados.maior_causa.valor : null) },
      { rotulo: "margem na proposta", valor: (r) => acha(r.dados?.ponte_da_margem, (p) => p.passo === "Margem na proposta")?.valor },
      { rotulo: "margem esperada no fim", valor: (r) => acha(r.dados?.ponte_da_margem, (p) => p.passo === "Margem esperada no fim")?.valor },
    ] },
  { id: "onde-caiu-margem", pergunta: "Em que negócios é que a margem mais caiu?", ferramentas: [{ nome: "explicar_desvio" }],
    factos: [{ rotulo: "o negócio onde mais caiu", valor: (r) => Array.isArray(r.dados?.onde_a_margem_mais_caiu) && r.dados.onde_a_margem_mais_caiu[0] ? `Nº ${r.dados.onde_a_margem_mais_caiu[0].numero}` : null }] },

  /* ------------------------------------------------------------ obras */
  { id: "obras-problemas", pergunta: "Que obras estão com problemas?", ferramentas: [{ nome: "obras", args: { so_com_problemas: true } }], alternativas: ["comparar"],
    factos: [
      { rotulo: "obra", valor: (r) => r.dados?.obras?.[0]?.codigo, ecra: "#/obras" },
      { rotulo: "desvio de mão de obra", valor: (r) => r.dados?.obras?.[0]?.desvio_mao_obra },
    ] },
  { id: "obra-detalhe", pergunta: "Como vai a obra OB-1001?", ferramentas: [{ nome: "obras", args: { codigo: "OB-1001" } }],
    factos: [
      { rotulo: "horas registadas", valor: (r) => r.dados?.obras?.[0]?.horas_registadas },
      { rotulo: "horas por fazer", valor: (r) => r.dados?.obras?.[0]?.horas_por_fazer },
    ] },
  { id: "comparar-obras", pergunta: "Compara as obras: qual derrapa mais?", ferramentas: [{ nome: "comparar", args: { o_que: "obras" } }], modo: "analise",
    factos: [
      { rotulo: "obra com maior desvio", valor: (r) => r.dados?.obras?.[0]?.codigo },
      { rotulo: "desvio", valor: (r) => r.dados?.obras?.[0]?.desvio_custo },
    ] },

  /* ------------------------------------------------------------ comerciais e linhas */
  { id: "quem-vende-mais", pergunta: "Quem vende mais?", ferramentas: [{ nome: "comerciais", args: { ordenar: "carteira" } }], alternativas: ["comparar"],
    factos: [
      { rotulo: "primeiro comercial", valor: (r) => r.dados?.comerciais?.[0]?.nome, ecra: "#/comerciais" },
      { rotulo: "carteira dele", valor: (r) => r.dados?.comerciais?.[0]?.carteira_sem_iva, ecra: "#/comerciais" },
    ] },
  { id: "comercial-nome", pergunta: "Como está a Ana Silva?", ferramentas: [{ nome: "comerciais", args: { nome: "Ana Silva" } }],
    factos: [
      { rotulo: "carteira", valor: (r) => r.dados?.comerciais?.[0]?.carteira_sem_iva },
      { rotulo: "margem esperada", valor: (r) => r.dados?.comerciais?.[0]?.margem_esperada_fim_obras },
    ] },
  /* comissões: o painel de teste não tem as funções das comissões (como a leitura do servidor): diz «só na app» e mostra só o
     custo mensal da equipa comercial (agregado, 3 ou mais pessoas); com as comissões, analistaFerramentas.dom.test.ts */
  { id: "comissoes", pergunta: "Quanto pagamos de comissões este mês e quanto custa a equipa comercial contra a margem que gera?", ferramentas: [{ nome: "comissoes" }], semDados: true,
    factos: [
      { rotulo: "diz que as comissões só estão na app", valor: (r) => (r.sem_registo ?? []).find((s) => /só na app/.test(s)), naResposta: false },
      { rotulo: "equipa comercial inteira (sem equipas)", valor: (r) => r.dados?.custo_e_margem_da_equipa_comercial?.equipa, naResposta: false },
    ] },
  { id: "comparar-comerciais", pergunta: "Compara os comerciais este ano.", ferramentas: [{ nome: "comparar", args: { o_que: "comerciais", de: "2026-01-01" } }], modo: "analise",
    factos: [
      { rotulo: "primeiro", valor: (r) => r.dados?.lista?.[0]?.nome },
      { rotulo: "valor aceite", valor: (r) => r.dados?.lista?.[0]?.valor_aceite_sem_iva },
    ] },
  { id: "linha-mais-margem", pergunta: "Que linha de negócio dá mais margem?", ferramentas: [{ nome: "linhas_negocio" }], alternativas: ["comparar"],
    factos: [{ rotulo: "margem das casas de banho", valor: (r) => acha(r.dados?.linhas, (l) => l.chave === "wc")?.margem_esperada_fim_obras }] },
  { id: "comparar-linhas", pergunta: "Compara as linhas de negócio.", ferramentas: [{ nome: "comparar", args: { o_que: "linhas" } }], alternativas: ["linhas_negocio"], modo: "analise",
    factos: [{ rotulo: "linha com mais valor aceite", valor: (r) => r.dados?.lista?.[0]?.nome }] },

  /* ------------------------------------------------------------ dinheiro */
  { id: "por-receber", pergunta: "Quanto falta receber?", ferramentas: [{ nome: "faturacao" }],
    factos: [
      // o separador Faturação mostra «Em dívida» (faturado − pago); o «por receber» do contratado está no Pulso
      { rotulo: "por receber", valor: (r) => r.dados?.por_receber, ecra: "#/pulso" },
      { rotulo: "faturas vencidas por pagar", valor: (r) => r.dados?.faturas_vencidas_por_pagar },
    ] },
  { id: "contratado-faturado", pergunta: "Do que está contratado, quanto já faturámos e recebemos?", ferramentas: [{ nome: "faturacao" }],
    factos: [
      { rotulo: "contratado", valor: (r) => r.dados?.contratado, ecra: "#/faturacao" },
      { rotulo: "faturado válido", valor: (r) => r.dados?.faturado_valido, ecra: "#/faturacao" },
      { rotulo: "recebido válido", valor: (r) => r.dados?.recebido_valido, ecra: "#/faturacao" },
    ] },
  { id: "previsao-mes", pergunta: "Como vai fechar o mês?", ferramentas: [{ nome: "previsao_mes" }],
    factos: [
      { rotulo: "faturado até hoje", valor: (r) => r.dados?.faturado_valido?.ate_hoje },
      { rotulo: "recebimentos previstos no fim do mês", valor: (r) => r.dados?.recebimentos_previstos?.previsto_no_fim_do_mes },
    ] },
  { id: "tesouraria", pergunta: "Quanto dinheiro vamos ter no banco no fim do mês?", ferramentas: [{ nome: "previsao_mes" }], semDados: true,
    factos: [{ rotulo: "aviso de que não há saldo bancário", valor: (r) => (r.sem_registo ?? []).find((s) => /saldo banc/i.test(s)), naResposta: false }] },
  { id: "tesouraria-entradas", pergunta: "Quanto vamos receber nos próximos 30, 60 e 90 dias e quem está em atraso?", ferramentas: [{ nome: "tesouraria" }], alternativas: ["faturacao", "previsao_mes"],
    factos: [
      { rotulo: "vencido por receber", valor: (r) => r.dados?.vencidas?.total },
      { rotulo: "entradas até 30 dias", valor: (r) => r.dados?.previsao_de_entradas?.ate_30_dias?.valor },
      { rotulo: "entradas até 90 dias", valor: (r) => r.dados?.previsao_de_entradas?.ate_90_dias?.valor },
      { rotulo: "contratado ainda por faturar (sem data)", valor: (r) => r.dados?.por_receber?.contratado_ainda_por_faturar },
      { rotulo: "aviso de que é só de entradas", valor: (r) => (r.sem_registo ?? []).find((s) => /só de entradas/.test(s)), naResposta: false },
    ] },
  { id: "periodo", pergunta: "O que aconteceu em novembro?", ferramentas: [{ nome: "o_que_aconteceu", args: { de: "2026-11-01", ate: "2026-11-30" } }],
    factos: [
      { rotulo: "orçamentos aceites", valor: (r) => acha(r.dados?.factos, (f) => f.facto === "Orçamentos aceites")?.valor },
      { rotulo: "faturas válidas", valor: (r) => acha(r.dados?.factos, (f) => f.facto === "Faturas válidas emitidas")?.valor },
    ] },
  { id: "comparar-periodos", pergunta: "Compara novembro com outubro.", ferramentas: [{ nome: "o_que_aconteceu", args: { de: "2026-11-01", ate: "2026-11-30", comparar_de: "2026-10-01", comparar_ate: "2026-10-31" } }], modo: "analise",
    factos: [{ rotulo: "diferença nos aceites", valor: (r) => acha(r.dados?.comparacao, (f) => f.facto === "Orçamentos aceites")?.diferenca_valor }] },
  { id: "periodo-sem-dados", pergunta: "Como correu 2024?", ferramentas: [{ nome: "o_que_aconteceu", args: { de: "2024-01-01", ate: "2024-12-31" } }], semDados: true, factos: [] },

  /* ------------------------------------------------------------ recursos e custos */
  { id: "custo-estrutura", pergunta: "Quanto custa a estrutura por mês?", ferramentas: [{ nome: "recursos", args: { area: "estrutura" } }],
    factos: [
      { rotulo: "estrutura mensal", valor: (r) => r.dados?.estrutura?.mensal, ecra: "#/estrutura" },
      { rotulo: "taxa por hora produtiva", valor: (r) => r.dados?.estrutura?.taxa_por_hora_produtiva, ecra: "#/estrutura" },
    ] },
  { id: "estrutura-composicao", pergunta: "A taxa de estrutura de hoje é diferente da que está nas propostas? Há custos a zero?", ferramentas: [{ nome: "recursos", args: { area: "estrutura" } }],
    factos: [
      { rotulo: "taxa de hoje", valor: (r) => r.dados?.estrutura?.comparacao?.taxa_de_hoje },
      { rotulo: "taxa fixada nas propostas aceites", valor: (r) => { const f = r.dados?.estrutura?.comparacao?.fixada_nas_propostas_aceites; return typeof f === "object" && f ? f.taxa_media : f; } },
      { rotulo: "sem histórico da taxa", valor: (r) => r.dados?.estrutura?.comparacao?.historico, naResposta: false },
      { rotulo: "módulos sem custos", valor: (r) => (r.dados?.estrutura?.origens_sem_custos ?? []).join(", ") || "nenhum", naResposta: false },
    ] },
  { id: "pessoas-oficios", pergunta: "Quantos técnicos temos e quanto custa a hora de cada ofício?", ferramentas: [{ nome: "recursos", args: { area: "pessoas" } }],
    factos: [
      { rotulo: "técnicos de obra", valor: (r) => r.dados?.pessoas?.tecnicos_de_obra },
      { rotulo: "€/h dos pedreiros (3 pessoas)", valor: (r) => acha(r.dados?.pessoas?.oficios, (o) => o.oficio === "Pedreiro")?.custo_hora },
      { rotulo: "canalizador oculto (1 pessoa)", valor: (r) => { const v = acha(r.dados?.pessoas?.oficios, (o) => o.oficio === "Canalizador")?.custo_hora; return typeof v === "string" && /oculto/.test(v) ? v : null; }, naResposta: false },
    ] },
  { id: "equipamentos", pergunta: "Que equipamentos não estão em nenhum armazém?", ferramentas: [{ nome: "recursos", args: { area: "equipamentos" } }],
    factos: [{ rotulo: "sem armazém", valor: (r) => r.dados?.equipamentos?.sem_armazem?.[0] }] },
  { id: "simular-tsu", pergunta: "E se a TSU subir para 25 %?", ferramentas: [{ nome: "simular_custos", args: { tsu: 25 } }], simulacao: true,
    factos: [
      { rotulo: "margem antes", valor: (r) => r.dados?.margem_esperada_antes },
      { rotulo: "margem depois", valor: (r) => r.dados?.margem_esperada_depois },
      { rotulo: "variação em €", valor: (r) => r.dados?.variacao_eur },
    ] },
  { id: "simular-contratar", pergunta: "E se contratar mais 2 pedreiros?", ferramentas: [{ nome: "simular_decisao", args: { tipo: "contratar", tecnicos: 2, oficio: "pedreiro" } }], simulacao: true,
    factos: [
      { rotulo: "custo por mês", valor: (r) => r.dados?.custo_por_mes },
      { rotulo: "taxa de estrutura depois", valor: (r) => r.dados?.taxa_estrutura_depois },
    ] },
  { id: "simular-contratar-oculto", pergunta: "E se contratar um canalizador?", ferramentas: [{ nome: "simular_decisao", args: { tipo: "contratar", tecnicos: 1, oficio: "canalizador" } }], semDados: true,
    factos: [{ rotulo: "pede o €/h (oculto)", valor: (r) => (r.sem_registo ?? []).find((s) => /oculto/.test(s)), naResposta: false }] },
  { id: "simular-preco", pergunta: "E se subir 5 % os preços das casas de banho?", ferramentas: [{ nome: "simular_decisao", args: { tipo: "preco", linha: "wc", variacao_pct: 5 } }], simulacao: true,
    factos: [
      { rotulo: "margem na proposta antes", valor: (r) => r.dados?.margem_na_proposta_antes },
      { rotulo: "margem na proposta depois", valor: (r) => r.dados?.margem_na_proposta_depois },
    ] },

  /* ------------------------------------------------------------ comercial, Cérebro e operação (fontes novas) */
  { id: "taxa-aceitacao", pergunta: "Qual é a taxa de aceitação das propostas?", ferramentas: [{ nome: "funil_comercial" }], alternativas: ["comparar"],
    factos: [{ rotulo: "taxa de aceitação", valor: (r) => r.dados?.taxa_aceitacao_reais, ecra: "#/comercial" }] },
  { id: "agentes", pergunta: "O que andam os agentes a fazer?", ferramentas: [{ nome: "cerebro_agentes" }],
    factos: [
      { rotulo: "decisões à espera", valor: (r) => r.dados?.decisoes_a_espera },
      { rotulo: "última atualização do Cérebro", valor: (r) => r.dados?.ultima_atualizacao_do_cerebro },
    ] },
  { id: "notificacoes", pergunta: "Há notificações por tratar?", ferramentas: [{ nome: "operacao", args: { area: "notificacoes" } }],
    factos: [{ rotulo: "por tratar", valor: (r) => r.dados?.notificacoes?.por_tratar }] },

  /* ------------------------------------------------------------ análise, módulo e ações */
  { id: "o-que-fazer", pergunta: "O que devo fazer esta semana? Dá-me as prioridades.", ferramentas: [{ nome: "diagnostico" }], modo: "analise",
    factos: [
      { rotulo: "estado geral", valor: (r) => r.dados?.estado_geral },
      { rotulo: "em falta para o mínimo", valor: (r) => r.dados?.abaixo_do_minimo?.total_em_falta_para_o_minimo },
    ] },
  { id: "manual-estrutura", pergunta: "Como funciona o separador Estrutura?", ferramentas: [{ nome: "manual_do_painel", args: { separador: "estrutura" } }], modo: "analise",
    factos: [{ rotulo: "separador", valor: (r) => r.dados?.separador }] },
  { id: "de-onde-vem", pergunta: "De onde vem o «Trabalho em carteira»?", ferramentas: [{ nome: "ligacoes_de", args: { indicador: "Trabalho em carteira" } }], alternativas: ["manual_do_painel"],
    factos: [{ rotulo: "indicador", valor: (r) => r.dados?.nome }] },
  { id: "abrir-faturacao", pergunta: "Abre a faturação.", ferramentas: [{ nome: "navegar", args: { separador: "faturacao" } }], modo: "quick",
    factos: [{ rotulo: "ligação", valor: (r) => r.dados?.ligacoes?.[0]?.href }] },
  { id: "acompanhamento", pergunta: "Do que decidi tratar, o que ficou por fazer?", ferramentas: [{ nome: "acompanhamento" }], semDados: true,
    factos: [{ rotulo: "nada marcado", valor: (r) => (r.sem_registo ?? []).find((s) => /ainda não marcou/.test(s)), naResposta: false }] },
  { id: "recomendar-acao", pergunta: "O que faço com o negócio 1002?", ferramentas: [{ nome: "detalhe_negocio", args: { numero: 1002 } },
    { nome: "propor_acao", args: { tipo: "rever_margem", resumo: "Rever a margem do Nº 1002 até ao mínimo", quem: "Comercial do negócio", negocio: 1002 } }],
    factos: [
      { rotulo: "margem esperada do 1002", valor: (r) => r.dados?.esperado_no_fim?.margem_esperada_fim_obras },
      { rotulo: "cartão mostrado", de: "propor_acao", valor: (r) => (r.estado === "cartao_mostrado" ? r.estado : null), naResposta: false },
    ] },
  { id: "lembrar", pergunta: "Lembra-te: começa sempre pelas cobranças em atraso.", ferramentas: [{ nome: "lembrar", args: { texto: "Começa sempre pelas cobranças em atraso." } }],
    factos: [{ rotulo: "guardado", valor: (r) => (r.estado === "guardado" ? r.estado : null), naResposta: false }] },
  { id: "apresentacao", pergunta: "Prepara uma apresentação dos resultados para a direção.", ferramentas: [{ nome: "resumo_empresa" },
    { nome: "propor_apresentacao", args: { titulo: "Resultados", publico: "direção", diapositivos: [{ titulo: "A carteira está estável", mensagem: "Margem dentro do alvo", blocos: [{ tipo: "texto", dados: { texto: "Resumo" } }] }] } }],
    modo: "analise",
    factos: [{ rotulo: "esboço mostrado", de: "propor_apresentacao", valor: (r) => (r.estado === "esboco_mostrado_ao_ceo" ? r.estado : null), naResposta: false }] },
];

/** Ferramentas cobertas pelo caderno (obrigatórias de algum caso). */
export const ferramentasDoCaderno = (casos: Caso[] = CADERNO) => [...new Set(casos.flatMap((c) => c.ferramentas.map((f) => f.nome)))].sort();
