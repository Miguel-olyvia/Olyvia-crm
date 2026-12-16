// BMG-Services (F2d): uma proposta congelada simulada, como a devolve bmg_portal_ler_proposta (conteúdo formato 1, SEM custos),
// para os testes da página da proposta (pré-visualização) e do portal do prospect.
import type { ConteudoProposta, LeituraPropostaPortal, PacoteCongelado } from "@/hooks/bmg/tiposF2d";

const pacotes: PacoteCongelado[] = [
  { nivel: "Good", nome: "Good", descricao: null, servicos: ["S1", "S3"], preco_mensal: 2950.5, preco_anual: 35406, desconto_pct: 0, recomendado: false, pode_aceitar: false },
  { nivel: "Better", nome: "Better", descricao: "FM, limpeza e manutenção", servicos: ["S1", "S2", "S3"], preco_mensal: 3120.25, preco_anual: 37443, desconto_pct: 2, recomendado: true, pode_aceitar: true },
  { nivel: "Best", nome: "Best", descricao: null, servicos: ["S1", "S2", "S3"], preco_mensal: 3399, preco_anual: 40788, desconto_pct: 2, recomendado: false, pode_aceitar: true },
];

export function conteudoCongelado(): ConteudoProposta {
  return {
    formato: 1, marca: "BMG-Services", congelado_em: "2026-12-18T10:00:00Z",
    resumo: {
      numero: "LD-2026-0002", nome: "Armazém Sacavém", morada: "Rua do Porto 3, Sacavém", contacto_nome: "Rita Sousa", contacto_funcao: "Facility Manager",
      servicos: ["S1", "S2", "S3"], recomendado: "Better", preco_recomendado: 3120.25, pacotes, proposta_versao: 1, r2_em: "2026-12-18",
      apresentada_em: "2026-12-18", valida_ate: "2027-01-17", responsavel_nome: "Miguel Costa",
    },
    aceitaveis: ["Better", "Best"],
    condicoes: { validade_dias: 30, duracao_meses: 12 },
    textos: { "s01.para": "Preparada para quem decide" },
    gerados: null,
    detalhe: {
      lead: {
        id: "l1", numero: "LD-2026-0002", nome: "Armazém Sacavém", contacto_nome: "Rita Sousa", contacto_funcao: "Facility Manager", decisor_cargo: "COO",
        modelo: "corporate", localizacao: "Rua do Porto 3, Sacavém", zona: null, pisos: 3, caves: 1, fracoes_por_piso: 2, estilo: "moderno", nivel: "Standard",
        servicos: ["S2", "S3"], notas: "Temos sete fornecedores e ninguém responde por nada.\nQueixas constantes na receção", responsavel_nome: "Miguel Costa", resultado: null,
      },
      qualificacao: { sql: [{ chave: "decisao", resposta: "sim" }] },
      levantamento: {
        oper: { utilizadores: 180, dias: 5 }, conc: { postos: null }, fm_reporting: "Relatório mensal ao COO",
        zonas: [{ zona: "Escritórios", area_m2: 850, vezes_semana: 5 }], fm_tarefas: [],
        sistemas: [{ sistema: "avac", rotulo: "AVAC", existe: "sim", unidades: 6, executa: "bm24" }],
      },
      diagnostico: { problemas: "Sete fornecedores sem responsável", solucao: "Gestor de FM dedicado", resultado: "Um só contacto" },
      orcamento: {
        pacote_escolhido: "Better", congelado: true,
        calculo: {
          disponivel: true, pacotes: pacotes as never,
          contratos_previstos: [
            { servico_codigo: "S1", servico_nome: "Facility Management", empresa: "BMGest", sla_urgente_h: 4, sla_normal_h: 48 },
            { servico_codigo: "S3", servico_nome: "Limpeza", empresa: "BMClean", sla_urgente_h: 8, sla_normal_h: 72 },
          ] as never,
        },
      },
      proposta: { id: "p1", versao: 1, estado: "apresentada", r2_em: "2026-12-18", apresentada_em: "2026-12-18", valida_ate: "2027-01-17" },
    },
  };
}

export function leituraCongelada(x: Partial<LeituraPropostaPortal> = {}): LeituraPropostaPortal {
  return {
    modo: "gestao", pre_visualizacao: true, marca: "BMG-Services", publicacao_id: "pub1", estado: "publicada", publicada_em: "2026-12-19T10:00:00Z",
    valida_ate: "2027-01-17", decidida_em: null, pacote_aceite: null, motivo_recusa: null, aceitaveis: ["Better", "Best"], pode_aceitar: false, pode_recusar: false,
    telefone_mascarado: "*****0000", conteudo: conteudoCongelado(), ...x,
  };
}
