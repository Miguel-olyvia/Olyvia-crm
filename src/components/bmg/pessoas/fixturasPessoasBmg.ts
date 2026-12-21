// Dados de teste do ecrã «Pessoas» BMG (só para os testes): duas leads, um edifício e três acessos ao portal.
import type { CartaoLead, DetalheLead } from "@/hooks/bmg/tiposF2";
import type { FichaEdificio } from "@/hooks/bmg/tipos";
import type { AcessoPortal, LeituraPortalAcessos, PedidoPortalGestao } from "@/hooks/bmg/tiposF5";
import type { PropostaNoPortal } from "@/hooks/bmg/tiposF2d";

export const AGORA = new Date("2026-12-21T10:00:00Z");

export const cartao = (x: Partial<CartaoLead>): CartaoLead => ({
  id: "l1", numero: "LD-2026-0001", nome: "Lead", organization_id: "o1", nicho: "Banca", direcao: "inbound", origem: "Site", contacto_nome: "Ana",
  decisor_cargo: null, zona: "Lisboa", localizacao: null, servicos: ["S1"], etapa: "entrada", etapa_idx: 0, coluna: "entrada",
  etapa_desde: "2026-12-01", classificacao: null, resultado: null, fechada_em: null, responsavel_pessoa_id: null, responsavel_nome: null,
  proxima_acao: null, gates: { icp: "por", sql: "por", ficha: false }, ficha_pct: 0, preco_mensal: null, proposta_apresentada_em: null,
  d_mais: null, valida_ate: null, alerta_d30: false, reativacoes: [], fecho_fase: null, fecho_concorrente: null, edificio_id: null, demo: false, ...x,
});

export const detalhe = (c: CartaoLead, lead: Partial<DetalheLead["lead"]>, extra: Partial<DetalheLead> = {}): DetalheLead => ({
  lead: {
    id: c.id, numero: c.numero, organization_id: "o1", nome: c.nome, contacto_nome: c.contacto_nome, contacto_funcao: null, telefone: null, email: null,
    origem: c.origem, direcao: "inbound", decisor_cargo: c.decisor_cargo, nicho: null, modelo: "corporate", localizacao: null, zona: null, lat: null, lng: null,
    pisos: 1, caves: 0, fracoes_por_piso: 1, estilo: "moderno", nivel: "Standard", servicos: [], etapa: c.etapa, etapa_idx: c.etapa_idx, etapa_desde: c.etapa_desde,
    coluna: c.coluna, classificacao: null, motivo_classificacao: null, resultado: c.resultado, responsavel_pessoa_id: c.responsavel_pessoa_id,
    responsavel_nome: c.responsavel_nome, proxima_acao: c.proxima_acao, r1_em: null, visita_em: null, notas: null, demo: false,
    created_at: "2026-11-01T09:00:00Z", updated_at: "2026-11-01T09:00:00Z", ...lead,
  },
  proposta: null,
  fecho: { resultado: c.resultado, fechada_em: c.fechada_em, motivo: null, fase: null, concorrente: null, edificio_id: c.edificio_id, edificio_nome: null, arranque_em: null, avaliacao_em: null, contratos: [] },
  historico: [],
  ...extra,
} as unknown as DetalheLead);

export const ficha = (e: Partial<FichaEdificio["edificio"]>, extra: Partial<FichaEdificio> = {}): FichaEdificio => ({
  edificio: {
    id: "e1", organization_id: "o1", dono_nome_curto: "BMGest", nome: "Edifício", morada: null, zona: null, lat: null, lng: null, tipo: null, nivel: null,
    modelo: null, estado: "ativo", concierge: false, admin_nome: null, contacto_nome: null, telefone: null, gestor_pessoa_id: null, gestor_nome: null,
    notas: null, foto_url: null, servicos: [], maquete: null, ...e,
  },
  empresas: [], espacos: [], equipamentos: [], inspecoes: [], ocorrencias: [], ocorrencias_total: 0,
  permissoes: {} as FichaEdificio["permissoes"],
  ...extra,
});

export const acesso = (x: Partial<AcessoPortal>): AcessoPortal => ({
  id: "u1", nome: "Cliente", email: "cliente@x.pt", telefone: null, entidade: null, cargo: null, pode_aprovar: false, estado: "ativo", tem_conta: true,
  convidado_em: null, conta_ligada_em: null, ultimo_acesso_em: null, privacidade_em: null, revogado_em: null, revogado_motivo: null, demo: false,
  edificios: [], pedidos_pendentes: 0, ...x,
});

export const pedido = (x: Partial<PedidoPortalGestao>): PedidoPortalGestao => ({
  id: "p1", edificio_id: "e1", edificio_nome: "Edifício", autor_nome: null, tipo: "avaria", titulo: "Avaria", descricao: null, espaco_nome: null, servico: null,
  urgente: false, estado: "pendente" as PedidoPortalGestao["estado"], resposta: null, criado_em: "2026-12-15T10:00:00Z", tratado_em: null, tratado_por_nome: null,
  ocorrencia_id: null, ocorrencia_numero: null, ...x,
});

/* ---------- o cenário dos testes ---------- */

/** Torre Lumen: o contacto é o decisor (só o cargo CEO); proposta apresentada há 41 dias; responsável interno «Rui Comercial». */
export const LUMEN = cartao({
  id: "la", nome: "Torre Lumen", contacto_nome: "Paulo Matias", decisor_cargo: "CEO", etapa: "followup_r3", etapa_idx: 9, coluna: "followup_r3",
  proposta_apresentada_em: "2026-11-10", alerta_d30: true, proxima_acao: "Ligar antes da reunião do conselho", responsavel_nome: "Rui Comercial",
});
/** Castilho 39: ganha, deu o edifício e1; a contacta é a administradora do condomínio. */
export const CASTILHO = cartao({
  id: "lb", nome: "Castilho 39", contacto_nome: "Teresa Almeida", etapa: "fecho", etapa_idx: 10, coluna: "ganha", resultado: "ganha",
  fechada_em: "2026-09-03", edificio_id: "e1",
});
/** Uma segunda pessoa da Torre Lumen: só telefone (com indicativo), sem email. */
export const LUMEN_PROC = cartao({ id: "lc", nome: "Torre Lumen", contacto_nome: "Ana Sobral", etapa: "proposta", etapa_idx: 7, coluna: "proposta" });

export const DETALHES: Record<string, DetalheLead> = {
  la: detalhe(LUMEN, { email: "p.matias@lumen.pt", telefone: "934 111 222", r1_em: "2026-11-02T10:00:00Z" }, {
    historico: [{ tipo: "etapa", texto: "Lead em «r1»", etapa_de: "mql", etapa_para: "r1", em: "2026-11-03T10:00:00Z", por_nome: "Rui Comercial" }],
  }),
  lb: detalhe(CASTILHO, { email: " Teresa@GestaoCastilho.pt ", contacto_funcao: "Administradora de condomínio", created_at: "2026-08-01T09:00:00Z" }),
  lc: detalhe(LUMEN_PROC, { telefone: "+351 934 555 010", contacto_funcao: "Procurement" }),
};

export const CASTILHO_ED = ficha(
  { id: "e1", nome: "Edifício Castilho 39", admin_nome: "Teresa Almeida", contacto_nome: "Manuel Rocha", telefone: "210 000 111", gestor_nome: "Rui Comercial" },
  { equipamentos: [{ tecnico_nome: "Tiago Técnico" } as FichaEdificio["equipamentos"][number]] },
);

export const PORTAL: LeituraPortalAcessos = {
  utilizadores: [
    acesso({ id: "u1", nome: "Teresa Almeida", email: "teresa@gestaocastilho.pt", cargo: "Administradora", pode_aprovar: true,
      edificios: [{ edificio_id: "e1", nome: "Edifício Castilho 39", desde: "2026-09-03", ate: null }], conta_ligada_em: "2026-09-04T10:00:00Z", pedidos_pendentes: 1 }),
    acesso({ id: "u2", nome: "Ana Sobral", email: "ana.sobral@lumen.pt", telefone: "934555010", entidade: "Torre Lumen", cargo: "Procurement", estado: "convidado" }),
    // Um interno com acesso ao portal (o gestor): nunca aparece.
    acesso({ id: "u3", nome: "Rui Comercial", email: "rui@bmg.pt" }),
  ],
  pedidos: [pedido({ autor_nome: "Teresa Almeida", titulo: "Lâmpadas fundidas no hall", edificio_nome: "Edifício Castilho 39", tratado_por_nome: "Rui Comercial" })],
  por_atribuir: [],
  permissoes: { gerir: true },
};

export const PUBLICACAO_LUMEN: PropostaNoPortal = {
  pode_publicar: false, motivo_nao_publicar: "ja_publicada", pode_despublicar: true, congelado: true, valida_ate: null, pacote_para_fecho: null,
  publicacao: {
    id: "pb1", proposta_id: "pr1", proposta_atual: true, estado: "publicada", estado_gravado: "publicada", publicada_em: "2026-11-12T10:00:00Z", publicada_por_nome: "Rui Comercial",
    vista_em: "2026-11-13T10:00:00Z", ultima_vista_em: "2026-12-16T10:00:00Z", vistas: 3, expira_em: null, decidida_em: null, decidida_por_nome: null, pacote_aceite: null,
    preco_aceite: null, motivo_recusa: null, prova: null, otp_id: null, revogada_em: null, revogada_motivo: null,
  },
  acesso: null, pode_passar_a_cliente: false, anteriores: 0,
};
