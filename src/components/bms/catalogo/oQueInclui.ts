// O que se faz em cada serviço, com a cadência certa (30/12/2026). Tirado do plano real de um condomínio com portaria 24 horas e reescrito para
// servir em qualquer cliente: ajuda a explicar o serviço na lead e a não esquecer nada quando se marcam as rotinas.
import type { Servico } from "@/lib/bms/tipos";

export interface TarefaPadrao { nome: string; quando: string }
export const O_QUE_INCLUI: Record<Servico, readonly TarefaPadrao[]> = {
  concierge: [
    { nome: "Passagem de turno com ronda", quando: "Em cada turno" },
    { nome: "Ronda de conservação", quando: "Todos os dias" },
    { nome: "Abrir e fechar os espaços comuns", quando: "Todos os dias" },
    { nome: "Relatório do dia", quando: "Todos os dias" },
    { nome: "Visitas, prestadores e matrículas", quando: "Sempre que chegam" },
    { nome: "Encomendas e correspondência", quando: "Sempre que chegam" },
    { nome: "Chaves entregues e devolvidas", quando: "Sempre que saem" },
    { nome: "Reservas de espaços", quando: "Todos os dias" },
    { nome: "Pedidos e reclamações", quando: "Sempre que há" },
    { nome: "Recolha do lixo", quando: "Duas vezes por dia" },
    { nome: "Ver a rede de incêndio", quando: "Uma vez por semana" },
    { nome: "Ver a luz exterior", quando: "Uma vez por mês" },
    { nome: "Auditoria ao posto", quando: "Uma vez por mês" },
  ],
  limpeza: [
    { nome: "Entradas, patamares e portaria", quando: "Todos os dias" },
    { nome: "Casas de banho e consumíveis", quando: "Todos os dias" },
    { nome: "Caixotes do lixo", quando: "Todos os dias" },
    { nome: "Um bloco a fundo", quando: "Uma vez por semana" },
    { nome: "Lixo de ruas, passeios e jardins", quando: "Uma vez por semana" },
    { nome: "Lavar os caixotes", quando: "Uma vez por semana" },
    { nome: "Vidros", quando: "De 15 em 15 dias" },
    { nome: "Ruas com máquina", quando: "De 15 em 15 dias" },
    { nome: "Garagem com máquina", quando: "De 6 em 6 meses" },
    { nome: "Visita da supervisão", quando: "Uma vez por semana" },
  ],
  manutencao: [],
};
