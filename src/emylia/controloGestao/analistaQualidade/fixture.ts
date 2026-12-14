/* 14/12 · Caderno de qualidade do Analista: a empresa fictícia onde o caderno corre (camada determinística). Não é um teste.
   Dados inventados, sem nada de produção. Os valores esperados NUNCA se escrevem à mão a partir daqui: saem do próprio painel
   (o resultado da ferramenta e o separador do ecrã). Os únicos números escritos à mão são as SENTINELAS de privacidade
   (custo por pessoa, comercial ou ofício com menos de 3 pessoas): não podem aparecer em nada que vá ao modelo. */
import type { BaseCG, ExtraCG } from "../montarDados";

type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Dados de segunda, 14/12/2026 (o painel usa esta data como «hoje»). */
export const GERADO_EM = "2026-12-14T08:00:00Z";

/** Valores que nunca podem chegar ao modelo (ver anSemCustoPessoa e AN_MIN_PESSOAS na maquete). Formato do painel (vírgula decimal). */
export const SENTINELAS_PRIVADAS = {
  "€/h de uma pessoa (Lucas Andrade)": "19,37",
  "€/h do ofício Canalizador (só 1 pessoa no RH)": "17,35",
  "custo mensal da comercial Ana Silva": "2345,67",
  "custo mensal do comercial Rui Costa": "1987,65",
};

/** Nomes dos clientes da fixture: com «Ocultar nomes» nenhum pode ir ao modelo (nem partes, ex.: o apelido). */
export const CLIENTES = ["Carla Nunes", "Bruno Costa", "Dora Lima", "Eva Martins", "Filipe Teixeira"];

const PAR = { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null };
const calc = (pf: number, custo: number, mat: number, est = 0, horas = 40) => ({
  preco_linhas: pf, custo_linhas: custo, mao_obra: custo - mat - est, custo_materiais: mat, consumiveis: 0, equipamentos: 0, estrutura: est, ajuste: 0, horas, n_linhas: 6, n_congeladas: 6,
});
const orc = (id: string, pf: number, c: J, enviado: string, aceite: string | null, estado = "aceite") => ({
  id, numero: "ORC-" + id, versao: 1, estado, adenda: false, enviado, aceite, preco_final: pf, total_com_iva: Math.round(pf * 123) / 100, calc: c,
});
const fat = (numero: string, total: number, emitida: string, vencimento: string | null, pagamentos: J[] = []) => ({
  numero, estado: "emitida", emitida, vencimento, total, base_materiais: total / 1.23 / 2, base_mao_obra: total / 1.23 / 2, iva: total - total / 1.23, pagamentos,
});

export const baseQualidade = (): BaseCG => ({
  versao: 1, gerado_em: GERADO_EM, org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa Exemplo" }, parametros: { ...PAR },
    margem_linha: [],
    estrutura: [
      { nome: "Renda do armazém", mensal: 1500, ativo: true, categoria: "Renda", origem: "ativos" },
      { nome: "Viaturas", mensal: 900, ativo: true, categoria: "Frota", origem: "frota" },
      { nome: "Software", mensal: 250, ativo: true, categoria: "Licenças", origem: "licencas" },
    ],
    cargos: [],
    oficios: [
      { id: "of1", nome: "Pedreiro", fonte: "rh", n: 3, nomes: ["A", "B", "C"], custo_hora: 16, ativo: true },
      { id: "of2", nome: "Canalizador", fonte: "rh", n: 1, nomes: ["Lucas Andrade"], custo_hora: 17.35, ativo: true },
      { id: "of3", nome: "Eletricista", fonte: "referencia", n: 0, nomes: [], custo_hora: 14, ativo: true },
    ],
    pessoas: [
      { id: "p1", nome: "Lucas Andrade", cargo: "Oficial", oficios: ["Canalizador"], tecnica: true, custo_hora: 19.37, custo_hora_origem: "retribuicao", estado: "ativo" },
      { id: "p2", nome: "Tiago Reis", cargo: "Oficial", oficios: ["Pedreiro"], tecnica: true, custo_hora: 15, custo_hora_origem: "retribuicao", estado: "ativo" },
      { id: "p3", nome: "Marta Sousa", cargo: "Ajudante", oficios: ["Pedreiro"], tecnica: true, custo_hora: null, custo_hora_origem: null, estado: "ativo" },
    ],
    equipamentos: [
      { id: "e1", nome: "Betoneira", ativo: true, eur_hora: 3.5, warehouse_id: null },
      { id: "e2", nome: "Martelo demolidor", ativo: true, eur_hora: 2.2, warehouse_id: "w1", armazem: "Armazém Central" },
    ],
    warehouses: [{ id: "w1", code: "A1", nome: "Armazém Central", cidade: "Lisboa", stock_linhas: 3 }],
    servicos_catalogo: { total: 12 }, ativos: 2, frota: 1,
  },
  sB: [
    // em obra, com horas acima do previsto e materiais acima do orçamentado: a margem cai
    { id: "n1", numero: 1001, titulo: "Remodelação casa de banho", cliente: "Carla Nunes", cliente_colaborador: false, linha: "wc", comercial: "Ana Silva", comercial_id: "u1",
      obra_ids: ["ob1"], estado: "ganho", fase: 6, criado: "2026-10-01", ganho_em: "2026-10-12T10:00:00Z",
      orcamentos: [orc("q1", 10000, calc(10000, 6500, 2000, 500, 60), "2026-10-05T10:00:00Z", "2026-10-10T10:00:00Z")],
      contratos: [{ id: "c1", numero: "CT-1001", estado: "signed", assinado: "2026-10-11", ec: "EC-1001", ec_emitida_em: "2026-10-12", total: 12300, total_sem_iva: 10000, adenda: false,
        pos: [{ numero: "PO-1", data: "2026-10-20", estado: "received", fornecedor: "Fornecedor A", total: 2600, recebido_valor: 2600 }] }],
      faturas: [fat("FT 2026/101", 6150, "2026-10-15", "2026-11-15", [{ valor: 3000, validado: "2026-11-10T09:00:00Z" }]), fat("FT 2026/TESTE-9", 500, "2026-10-15", null)] },
    // aceite sem contrato, abaixo do mínimo da empresa (22,5 % < 25 %)
    { id: "n2", numero: 1002, titulo: "Cozinha completa", cliente: "Bruno Costa", cliente_colaborador: false, linha: "coz", comercial: "Rui Costa", comercial_id: "u2",
      obra_ids: [], estado: "aberto", fase: 4, criado: "2026-11-20",
      orcamentos: [orc("q2", 20000, calc(20000, 15500, 6000, 1000, 120), "2026-11-25T10:00:00Z", "2026-12-02T10:00:00Z")], contratos: [], faturas: [] },
    // proposta enviada, por aceitar
    { id: "n3", numero: 1003, titulo: "Pintura geral", cliente: "Dora Lima", cliente_colaborador: false, linha: "geral", comercial: "Ana Silva", comercial_id: "u1",
      obra_ids: [], estado: "aberto", fase: 3, criado: "2026-11-28",
      orcamentos: [orc("q3", 4000, calc(4000, 2600, 800, 200, 30), "2026-12-01T10:00:00Z", null, "enviado")], contratos: [], faturas: [] },
    // obra planeada, fatura a vencer este mês e um recebimento em dezembro
    { id: "n4", numero: 1004, titulo: "Casa de banho suite", cliente: "Eva Martins", cliente_colaborador: false, linha: "wc", comercial: "Rui Costa", comercial_id: "u2",
      obra_ids: ["ob4"], estado: "ganho", fase: 5, criado: "2026-11-01", ganho_em: "2026-11-12T10:00:00Z",
      orcamentos: [orc("q4", 8000, calc(8000, 4800, 1500, 300, 50), "2026-11-05T10:00:00Z", "2026-11-10T10:00:00Z")],
      contratos: [{ id: "c4", numero: "CT-1004", estado: "signed", assinado: "2026-11-11", ec: "EC-1004", ec_emitida_em: "2026-11-12", total: 9840, total_sem_iva: 8000, adenda: false, pos: [] }],
      faturas: [fat("FT 2026/120", 4920, "2026-12-03", "2026-12-28"), fat("FR 2026/5", 1230, "2026-12-01", "2026-12-01", [{ valor: 1230, validado: "2026-12-04T09:00:00Z" }])] },
    // negócio de teste: fora dos totais
    { id: "n5", numero: 1005, titulo: "TESTE remodelação", cliente: "Filipe Teixeira", cliente_colaborador: false, linha: "geral", comercial: "Ana Silva", comercial_id: "u1",
      obra_ids: [], estado: "aberto", fase: 3, criado: "2026-12-01",
      orcamentos: [orc("q5", 3000, calc(3000, 1500, 500, 0, 10), "2026-12-02T10:00:00Z", "2026-12-03T10:00:00Z")], contratos: [], faturas: [] },
  ],
  sC: [
    { id: "ob1", codigo: "OB-1001", estado: "em_curso", titulo: "Remodelação casa de banho", negocio_id: "n1", negocio_numero: 1001, iniciada_em: "2026-10-20T08:00:00Z", fases: [],
      emylia: { plano_estado: "aprovado", tarefas: [
        { nome: "Demolição", fase: 1, h_prev: 20, h_real: 32, exec_estado: "feita", oficio: "Pedreiro", tecnico: "Lucas Andrade", envios: null },
        { nome: "Canalização", fase: 2, h_prev: 15, h_real: 18, exec_estado: "validada", oficio: "Canalizador", tecnico: "Lucas Andrade", envios: null },
        { nome: "Revestimentos", fase: 3, h_prev: 25, h_real: 6, exec_estado: "em_curso", oficio: "Pedreiro", tecnico: "Tiago Reis", envios: null },
      ] } },
    { id: "ob4", codigo: "OB-1004", estado: "planeada", titulo: "Casa de banho suite", negocio_id: "n4", negocio_numero: 1004, iniciada_em: null, fases: [],
      emylia: { plano_estado: "aprovado", tarefas: [{ nome: "Preparação", fase: 1, h_prev: 50, h_real: null, exec_estado: null, oficio: "Pedreiro", tecnico: null, envios: null }] } },
  ],
  gantt: [],
  q3: {
    neg: [{ numero: 1001, assigned_to: "u1" }, { numero: 1002, assigned_to: "u2" }, { numero: 1003, assigned_to: "u1" }, { numero: 1004, assigned_to: "u2" }, { numero: 1005, assigned_to: "u1" }],
    users: [],
    comerciais_org: [
      { anew_user: "u1", pessoa: "pc1", nome: "Ana Silva", cargo: "Comercial", custo_visivel: true, custo_mes: 2345.67 },
      { anew_user: "u2", pessoa: "pc2", nome: "Rui Costa", cargo: "Comercial", custo_visivel: true, custo_mes: 1987.65 },
    ],
  },
} as unknown as BaseCG);

/** Base vazia (empresa sem nada registado): para ver se as ferramentas dizem «sem registo» em vez de zeros. */
export const baseVazia = (): BaseCG => ({
  ...baseQualidade(),
  sB: [], sC: [], gantt: [], q3: { neg: [], users: [], comerciais_org: [] },
  sA: { ...baseQualidade().sA, oficios: [], pessoas: [], equipamentos: [], warehouses: [], estrutura: [] },
} as unknown as BaseCG);

const G = GERADO_EM;
/** Fontes novas (01 a 12), com a forma de cg_ler_funil/operacao/compras/agentes. */
export const extraQualidade = (): ExtraCG => ({
  "01": { gerado_em: G, total: 5, datas: { de: "2026-10-01", ate: "2026-12-14" }, por_qualidade: { real: 4, teste: 1 }, motivos_perda: [],
    por_fase: [{ fase: 5, nome: "Obra", reais: 2, total: 2, estado: "aberto" }, { fase: 3, nome: "Proposta", reais: 1, total: 2, estado: "aberto" }],
    por_origem: [{ origem: "Site", total: 3, reais: 3, aceites: 2 }, { origem: "Recomendação", total: 2, reais: 1, aceites: 1 }],
    conversao_reais: { negocios: 4, com_contacto: 4, com_visita_marcada: 4, com_visita_feita: 4, com_orcamento_enviado: 4, com_orcamento_aceite: 3, com_contrato_assinado: 2, com_ec_emitida: 2, ganhos: 2, perdidos: 0 } },
  "02": { gerado_em: G, agenda_total: 6, agenda_confirmadas: 5, agenda_ligada_a_negocio: 4, agenda_por_semana: [{ semana: "2026-11-30", n: 3, passadas: 3 }],
    recursos_agenda: [{ resource_type: "user", n: 2, ativos: 2 }], visita_no_negocio: { estado: { Feita: 4 }, por_dia: { "2026-11-20": 2, "2026-12-02": 2 }, fotos_visita: 8, negocios_com_medidas: 3, medidas_fechadas: 2 } },
  "03": { gerado_em: G, por_estado: [{ estado: "aceite", qual: "real", adenda: false, n: 3, preco_final_s_iva: 38000, total_c_iva: 46740 }],
    em_aberto_enviadas_nao_aceites: { n: 1, negocios: [1003], valor_s_iva: 4000 }, taxa_aceitacao: { regra: "-", aceites: 3, enviadas: 4, recusadas: 0 },
    desconto: { max: 0.05, com_desconto: 1, media_fracao_todas: 0.0125, media_fracao_quando_ha: 0.05, valor_descontado_s_iva: 1000 }, aprovacao_margem: [{ aprovacao: "aprovada", n: 1, com_justificacao: 0 }],
    adendas: [], envios_proposta: [{ canal: "email", status: "sent", n: 4, abertas: 4, aberturas: 6 }], envios_contrato: [{ canal: "email", status: "sent", n: 2, abertas: 2 }],
    contratos: [{ status: "signed", adenda: false, metodo: "otp", n: 2, assinados: 2, ec_emitidas: 2, valor_s_iva: 18000 }], motivos_recusa: [] },
  "04": { gerado_em: G, contas_portal: [{ estado: "signed", n: 2, com_login: 2, primeiro_login: 2, mudou_pass: 1 }], documentos_publicados: [{ tipo: "contract", n: 2, visiveis: 2 }],
    aceitacao_otp: { propostas_otp: 3, propostas_aceites: 3, contratos_otp: 2, contratos_assinados: 2, contratos_por_metodo: { otp: 2 } },
    avisos_ao_cliente: [{ tipo: "fatura", estado: "enviado", n: 1, max_tentativas: 1 }], avisos_falhados: 0, mensagens: [{ autor_tipo: "cliente", n: 2, lidas: 2 }] },
  "05": { gerado_em: G, armazens: [{ code: "A1", name: "Armazém Central", ativo: true, viatura: false, serve_clientes: true, linhas_stock: 3, unidades: 40, valor_custo_medio: 0, linhas_sem_custo: 3 }],
    ruturas: { abaixo_do_minimo: 0, no_ponto_de_encomenda: 0, negativos: 0, com_minimo_definido: 0 }, movimentos: [{ tipo: "entrada", n: 3, qtd: 40, com_custo: 0, de: "2026-10-20", ate: "2026-11-02" }],
    transferencias: 0, reservas_ec: { linhas: 2, contratos: 2, produtos: 2, qtd_precisa: 10, qtd_servida: 6, qtd_encomendada: 4, qtd_recebida: 4, qtd_reservada: 6, qtd_em_falta: 0, linhas_com_falta: 0, contratos_com_falta: 0 } },
  "06": { gerado_em: G, pos_por_estado: [{ status: "received", origem: "manual", n: 1, valor: 2600, valor_por_receber: 0 }],
    por_receber: { pos: 0, valor: 0, sem_data_prevista: 0, atrasadas_vs_data_prevista: 0, dias_atraso_medio: null },
    sla_contrato: { recebidas: 1, com_sla: 0, dentro: 0, fora: 0, prazo_medio_dias: null, atraso_medio_fora: null },
    portal_fornecedor: { publicacoes: [], contas_ligadas: [], contratos: [], eventos_contrato: {} }, fornecedores: { total: 1, ativos: 1, com_pos: 1, com_sla: 0, com_contrato: 0 },
    top_fornecedores_valor: [{ fornecedor: "Fornecedor A", pos: 1, valor: 2600 }], guias_fornecedor: [], rececoes: { linhas: 1, revertidas: 0, para_stock: 1, por_tipo: {}, de: null, ate: null },
    alteracoes_preco: { n: 0, subidas: 0, descidas: 0, variacao_media_pct: null, de: null, ate: null } },
  "07": { gerado_em: G, pessoas_registo: 3, ativas: 3, com_vinculo_em_vigor: 3, por_tipo_contrato: [{ tipo_contrato: "sem_termo", regime: "-", n: 3 }], tecnicos_obra: 3, sem_data_admissao: 0,
    saidas_por_mes: [], contratos_a_terminar: { ate_30_dias: 0, ate_90_dias: 0, sem_data_fim: 3, termo_certo_sem_data_fim: 0 }, acessos_dados_sensiveis: { n: 0, por_campo: null },
    ausencias_pedidos_mudelar: 0, ausencias_tipos_configurados: 0, por_cargo: [{ cargo: "Oficial", tecnico_obra: true, n: 2 }, { cargo: "Ajudante", tecnico_obra: true, n: 1 }] },
  "08": { gerado_em: G, obras_por_estado: [{ estado: "em_curso", qual: "real", n: 1 }, { estado: "planeada", qual: "real", n: 1 }], autos_rececao: [],
    garantia_contratada: { "2 anos": 2 }, satisfacao: { respostas: 0, media: null, distribuicao: {} },
    imprevistos: { total: 1, obras: 1, por_gravidade: { media: 1 }, por_estado: { aberto: 1 }, por_pedido: null, dias_atraso_total: 2 },
    problemas_cliente_assistencia: 0, alteracoes_plano_em_curso: 1, mudancas_plano: 1 },
  "09": { gerado_em: G, notificacoes: { total: 9, por_ler: 4, por_tratar: 3, de: "2026-11-01", ate: "2026-12-14" },
    notificacoes_por_tipo: [{ tipo: "client_signed_contract", entidade: "contract", prioridade: "urgent", n: 2, por_ler: 1 }, { tipo: "proposal_accepted", entidade: "proposal", prioridade: "normal", n: 3, por_ler: 2 }],
    correio_enviado: [{ status: "sent", n: 7, de: "2026-11-01", ate: "2026-12-12" }], correio_agendado: [], historico_negocio_por_dia: [] },
  "10": { gerado_em: G, notas_por_tipo: [{ tipo: "obra", n: 4, de: G, ate: G }], ultima_escrita: G,
    resumo_do_dia: { obras: 2, volta: G, origem: "agentes", atualizado_em: G, decisoes_a_espera: 2, feitos_hoje_pelos_agentes: 1 },
    obras: [{ numero: 1001, qual: "real", estado: "em_curso", pedem_decisao: 2, so_observam: 0, feitos_hoje: 1 }],
    propostas_por_agente: [{ agente: "plano", total: 2, pedem: 2 }], decisoes_a_espera_total: 2, decisoes_a_espera_obras_reais: 2,
    feitos_historico: { total: 5, desfeitos: 0, sozinhos: 3, aprovados_por_pessoa: 2, por_agente: { plano: 3 }, por_dia: [{ dia: "2026-12-10", n: 2 }, { dia: "2026-11-20", n: 3 }] },
    recusadas: 1, propostas_vistas: 4, degraus_mudados_a_mao: [], degraus_de_origem: { plano: 2, equipa: 2, materiais: 1, cliente: 1, margem: 1, aprendizagem: 0 }, avisos_sino_agentes: { n: 1, por_ler: 1 } },
  "11": { gerado_em: G, resumo: { nos: 0, arestas: 0, grau_medio: 0, nos_isolados: 0, nos_por_tipo: {}, arestas_ativas: 0, arestas_por_tipo: {} }, nos: [], arestas: [] },
  "12": { gerado_em: G, modulos: [{ tabela: "fleet_vehicles", area: "Frota", mudelar: 0, outras_orgs_ref: null }], clientes: { entidades: 5, com_negocio: 5, com_portal: 2 } },
});
