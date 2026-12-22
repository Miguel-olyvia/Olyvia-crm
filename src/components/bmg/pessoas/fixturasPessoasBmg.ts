// Dados de teste do ecrã «Pessoas» BMG (só para os testes): a resposta de bmg_ler_pessoas com duas leads da Torre Lumen, a lead ganha
// Castilho 39 que deu o edifício e1, e dois acessos ao portal. Os colaboradores já não vêm (a base tira-os).
import type { PropostaNoPortal } from "@/hooks/bmg/tiposF2d";
import type { EventoLido, LigacaoLida, PessoaLida, PessoasLidas, PortalLido } from "./pessoasBmg";

export const AGORA = new Date("2026-12-21T10:00:00Z");

export const ligLead = (x: Partial<LigacaoLida> & { id: string }): LigacaoLida => ({
  tipo: "lead", nome: "Lead", papel: "contacto", influencia: null, nota: null, origens: ["lead.contacto"], numero: "LD-2026-0001",
  etapa: "entrada", resultado: null, proxima_acao: null, proposta_apresentada_em: null, alerta_d30: false, manual: null, pode_editar: true,
  decisor_cargo: null, edificio_id: null, edificio_nome: null, ultimo_contacto: null, campo_ganha: null, ...x,
});
export const ligEdificio = (x: Partial<LigacaoLida> & { id: string }): LigacaoLida => ({
  tipo: "edificio", nome: "Edifício", papel: "contacto", influencia: null, nota: null, origens: ["edificio.contacto"], estado: "ativo",
  portal_desde: null, portal_ate: null, manual: null, campo_ganha: null, pode_editar: true, ...x,
});
export const portal = (x: Partial<PortalLido> = {}): PortalLido => ({
  utilizador_id: "u1", estado: "ativo", pode_aprovar: false, tem_conta: true, convidado_em: null, conta_ligada_em: null, ultimo_acesso_em: null,
  revogado_em: null, pedidos_pendentes: 0, ...x,
});
export const pessoa = (x: Partial<PessoaLida> & { id: string; nome: string }): PessoaLida => ({
  organization_id: "o1", email: null, telefone: null, entidade: null, entidades: [], cargo: null, notas: null, origem: "lead", demo: false, criado_em: "2026-11-01T09:00:00Z",
  papel: "contacto", ligacoes: [], ultimo_contacto: null, proxima_acao: null, portal: null, registos: [], n_registos: 0, eventos: [], pode_editar: true, ...x,
});
const ev = (em: string, tipo: string, texto: string, tom: EventoLido["tom"]): EventoLido => ({ em, tipo, texto, tom });

/* ---------- o cenário dos testes ---------- */

/** Torre Lumen: o contacto é o decisor (CEO); proposta apresentada há 41 dias, com o alerta do dia 30. */
export const PAULO = pessoa({
  id: "c-paulo", nome: "Paulo Matias", email: "p.matias@lumen.pt", telefone: "934 111 222", entidade: "Torre Lumen", entidades: ["Torre Lumen"],
  cargo: "CEO", papel: "decisor",
  ligacoes: [ligLead({ id: "la", nome: "Torre Lumen", papel: "decisor", etapa: "followup_r3", proposta_apresentada_em: "2026-11-10", alerta_d30: true,
    proxima_acao: "2027-01-05", decisor_cargo: "CEO", ultimo_contacto: "2026-11-10T00:00:00+00:00" })],
  eventos: [
    ev("2026-11-10", "Proposta", "Proposta apresentada na R2", "contacto"),
    ev("2026-11-03T10:00:00+00:00", "Etapa", "Lead «Torre Lumen» em «R1»", "marco"),
    ev("2026-11-02", "Reunião", "R1", "contacto"),
    ev("2026-11-01T09:00:00+00:00", "Entrada", "Lead «Torre Lumen» criada (Site)", "marco"),
  ],
  ultimo_contacto: "2026-11-10T00:00:00+00:00", proxima_acao: "2027-01-05",
});
/** A segunda pessoa da Torre Lumen (outra lead), convidada para o portal, sem nenhuma data de contacto. */
export const ANA = pessoa({
  id: "c-ana", nome: "Ana Sobral", email: "ana.sobral@lumen.pt", telefone: "934555010", entidade: "Torre Lumen", entidades: ["Torre Lumen"],
  cargo: "Procurement", origem: "portal",
  ligacoes: [ligLead({ id: "lc", nome: "Torre Lumen", etapa: "proposta", decisor_cargo: "CEO" })],
  eventos: [ev("2026-11-01T09:00:00+00:00", "Entrada", "Lead «Torre Lumen» criada (Site)", "marco")],
  portal: portal({ utilizador_id: "u2", estado: "convidado", tem_conta: false }),
});
/** Castilho 39: a lead ganha (e1); a administradora do condomínio, com portal (pode aprovar) e um pedido por tratar. */
export const TERESA = pessoa({
  id: "c-teresa", nome: "Teresa Almeida", email: "teresa@gestaocastilho.pt", entidade: "Castilho 39", entidades: ["Castilho 39", "Edifício Castilho 39"],
  cargo: "Administradora", papel: "administrador", origem: "portal",
  ligacoes: [
    ligLead({ id: "lb", nome: "Castilho 39", papel: "administrador", etapa: "fecho", resultado: "ganha", edificio_id: "e1", edificio_nome: "Edifício Castilho 39" }),
    ligEdificio({ id: "e1", nome: "Edifício Castilho 39", papel: "administrador", origens: ["edificio.admin", "lead.ganha", "portal"], portal_desde: "2026-09-03" }),
  ],
  ultimo_contacto: "2026-12-18T10:00:00+00:00",
  portal: portal({ utilizador_id: "u1", pode_aprovar: true, conta_ligada_em: "2026-09-04T10:00:00Z", pedidos_pendentes: 1 }),
  registos: [{ id: "r1", canal: "telefone", em: "2026-12-18T10:00:00Z", resumo: "Confirmou a limpeza de vidros em janeiro", proximo_passo: null,
    proximo_em: null, por_nome: "Rui Comercial", oportunidade_id: null, edificio_id: "e1" }],
  n_registos: 1,
  eventos: [
    ev("2026-12-18T10:00:00+00:00", "Telefone", "Confirmou a limpeza de vidros em janeiro", "contacto"),
    ev("2026-12-15T10:00:00+00:00", "Avaria", "Lâmpadas fundidas no hall (Edifício Castilho 39)", "ocorrencia"),
    ev("2026-09-04T10:00:00+00:00", "Portal", "Ativou o acesso ao portal", "portal"),
    ev("2026-09-03", "Fecho", "Lead ganha", "marco"),
    ev("2026-08-01T09:00:00+00:00", "Entrada", "Lead «Castilho 39» criada (Site)", "marco"),
  ],
});
/** O contacto da ficha do edifício: só telefone. */
export const MANUEL = pessoa({
  id: "c-manuel", nome: "Manuel Rocha", telefone: "210 000 111", entidade: "Edifício Castilho 39", entidades: ["Edifício Castilho 39"], origem: "edificio",
  ligacoes: [ligEdificio({ id: "e1", nome: "Edifício Castilho 39" })],
});

/** Com todas as permissões (pela ordem do nome normalizado, como a base devolve). */
export const LIDAS: PessoasLidas = {
  pessoas: [ANA, MANUEL, PAULO, TERESA], total: 4, permissoes: { leads: true, edificios: true, portal: true, editar: true },
};
/** Só com bmg.comercial.ver: as ligações a leads, sem edifícios nem portal. */
export const LIDAS_SO_LEADS: PessoasLidas = {
  pessoas: [ANA, PAULO, TERESA].map((p) => ({
    ...p, portal: null, ligacoes: p.ligacoes.filter((l) => l.tipo === "lead"),
    eventos: p.eventos.filter((e) => e.tom !== "portal" && e.tom !== "ocorrencia"), entidades: p.entidades.filter((e) => !e.startsWith("Edifício")),
  })),
  total: 3, permissoes: { leads: true, edificios: false, portal: false, editar: false },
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
