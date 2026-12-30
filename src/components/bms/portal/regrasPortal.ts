// BMLar Beta: regras puras do portal do cliente BMG (especificação, secções 9 e 13). Sem React nem base de dados, para testar à parte.
// Regra de ouro (secção 13): o cliente só vê o que é seu e nenhum preço fora das propostas e do valor da sua própria avença.
import { eUnica, type EtapaCliente } from "../percurso/regrasPercurso";
import { PASSAGENS_PEDIDO, contratoNoPercurso, type Contrato, type EstadoPedido, type Pedido, type Rotina, type TipoPedido } from "@/lib/bms/tiposOperacao";
import { SERVICOS, TIPOS_ATIVO, type Ativo, type Cliente, type Edificio, type Servico } from "@/lib/bms/tipos";

// ---------------------------------------------------------------------------------------------------------------- separadores

export type SeparadorPortal = "proposta" | "edificios" | "alertas" | "documentos" | "avenca" | "pedidos" | "dados";
export const SEPARADORES_PORTAL: readonly { id: SeparadorPortal; nome: string }[] = [
  // só aparece quando há uma proposta para este cliente
  { id: "proposta", nome: "Proposta" },
  { id: "edificios", nome: "Edifícios" },
  { id: "alertas", nome: "Alertas" },
  { id: "pedidos", nome: "Pedidos" },
  { id: "documentos", nome: "Documentos" },
  { id: "avenca", nome: "Avença e rotinas" },
  { id: "dados", nome: "Os seus dados" },
];

/** O separador de `?sep=`; qualquer outro valor (ou nenhum) abre os edifícios. */
export function lerSeparador(v: string | null): SeparadorPortal {
  return SEPARADORES_PORTAL.some((s) => s.id === v) ? (v as SeparadorPortal) : "edificios";
}

// ---------------------------------------------------------------------------------------------------------------- o que o cliente lê
// Só estas colunas saem da base para o portal: nada de notas internas, custos, empresas responsáveis ou quem criou.

export const COLUNAS_CLIENTE = "id, nome, nif, morada_faturacao, contacto_nome, contacto_email, contacto_telefone, tem_avenca";
export type ClientePortal = Pick<Cliente, "id" | "nome" | "nif" | "morada_faturacao" | "contacto_nome" | "contacto_email" | "contacto_telefone" | "tem_avenca">;

// 21/12 (fase E): a longitude e a latitude do próprio edifício põem «a sua rua» na ordem do mapa (de oeste para este)
export const COLUNAS_EDIFICIO = "id, cliente_id, nome, sigla, morada, latitude, longitude";
export type EdificioPortal = Pick<Edificio, "id" | "cliente_id" | "nome" | "sigla" | "morada" | "latitude" | "longitude">;

// 21/12: as inspeções e a garantia entram para o cliente ver os prazos dos seus próprios equipamentos (fase D)
export const COLUNAS_ATIVO = "id, edificio_id, codigo, nome, tipo, categoria, piso, estado, incluido_contrato, marca, modelo, inspecao_obrigatoria, proxima_inspecao, fim_garantia";
export type AtivoPortal = Pick<
  Ativo,
  "id" | "edificio_id" | "codigo" | "nome" | "tipo" | "categoria" | "piso" | "estado" | "incluido_contrato" | "marca" | "modelo" | "inspecao_obrigatoria" | "proxima_inspecao" | "fim_garantia"
>;

export const COLUNAS_CONTRATO = "id, cliente_id, titulo, estado, data_inicio, data_fim, tem_avenca, valor_avenca, periodicidade_pagamento";
export type ContratoPortal = Pick<Contrato, "id" | "cliente_id" | "titulo" | "estado" | "data_inicio" | "data_fim" | "tem_avenca" | "valor_avenca" | "periodicidade_pagamento">;

export const COLUNAS_ROTINA = "id, contrato_id, edificio_id, ativo_id, servico, nome, frequencia, dias_semana, hora_inicio, duracao_min, ativa";
export type RotinaPortal = Pick<Rotina, "id" | "contrato_id" | "edificio_id" | "ativo_id" | "servico" | "nome" | "frequencia" | "dias_semana" | "hora_inicio" | "duracao_min" | "ativa">;

export const COLUNAS_PEDIDO =
  "id, cliente_id, edificio_id, ativo_id, tipo, servico, titulo, descricao, origem, estado, valor_proposto, destino, motivo_recusa, fotos, created_at";
export type PedidoPortal = Pick<
  Pedido,
  "id" | "cliente_id" | "edificio_id" | "ativo_id" | "tipo" | "servico" | "titulo" | "descricao" | "origem" | "estado" | "valor_proposto" | "destino" | "motivo_recusa" | "fotos" | "created_at"
>;

/** Só as linhas deste cliente (segunda barreira, depois do filtro da consulta). */
export function soDoCliente<T extends { cliente_id: string }>(linhas: readonly T[], clienteId: string): T[] {
  return linhas.filter((l) => l.cliente_id === clienteId);
}

/** Os contratos que o cliente vê: os que já valem (um rascunho ainda é trabalho interno da BMG Services). */
export function contratosVisiveis<T extends Pick<Contrato, "estado">>(contratos: readonly T[]): T[] {
  // os que estão por assinar ou por pagar aparecem na «Proposta», não aqui
  return contratos.filter((c) => c.estado !== "rascunho" && !contratoNoPercurso(c.estado));
}

/** As rotinas que o cliente vê: as ativas dos contratos que vê. */
export function rotinasVisiveis<T extends Pick<Rotina, "ativa" | "contrato_id">>(rotinas: readonly T[], contratoIds: readonly string[]): T[] {
  return rotinas.filter((r) => r.ativa && contratoIds.includes(r.contrato_id));
}

// ---------------------------------------------------------------------------------------------------------------- pedidos: o que o cliente vê

/** O valor proposto só aparece quando é uma proposta feita ao cliente (enviada, aceite, ou aceite e já marcada). */
export function valorVisivel(p: Pick<Pedido, "estado" | "valor_proposto" | "destino">): boolean {
  if (p.valor_proposto == null) return false;
  if (p.estado === "proposta_enviada" || p.estado === "aceite") return true;
  // marcado depois de uma proposta aceite (tem destino); um pedido incluído no contrato não tem proposta
  return p.estado === "tarefa_criada" && p.destino != null;
}

/** Tira do pedido o que o cliente não pode ver: o valor fora de uma proposta e o destino interno. */
export function pedidoParaCliente<T extends Pick<Pedido, "estado" | "valor_proposto" | "destino">>(p: T): T {
  return { ...p, valor_proposto: valorVisivel(p) ? p.valor_proposto : null, destino: null };
}

export interface EstadoParaCliente {
  rotulo: string;
  texto: string;
  tom: "neutro" | "azul" | "alerta" | "ok" | "aviso";
}

/** O estado em palavras simples, para o cliente. */
export const ESTADO_PARA_CLIENTE: Record<EstadoPedido, EstadoParaCliente> = {
  recebido: { rotulo: "Recebido", texto: "O pedido chegou à BMG Services.", tom: "neutro" },
  em_analise: { rotulo: "Em análise", texto: "A equipa está a ver o pedido.", tom: "aviso" },
  incluido: { rotulo: "Incluído no contrato", texto: "Está incluído no seu contrato. A equipa vai marcar a intervenção.", tom: "azul" },
  a_orcamentar: { rotulo: "A preparar proposta", texto: "A equipa está a preparar uma proposta.", tom: "aviso" },
  proposta_enviada: { rotulo: "Proposta para responder", texto: "Tem uma proposta à espera da sua resposta.", tom: "azul" },
  aceite: { rotulo: "Proposta aceite", texto: "Aceitou a proposta. A equipa vai marcar a intervenção.", tom: "ok" },
  recusado: { rotulo: "Não avança", texto: "Este pedido não vai avançar.", tom: "alerta" },
  tarefa_criada: { rotulo: "Marcado", texto: "A intervenção está marcada.", tom: "ok" },
};

export type AcaoCliente = "aceitar" | "recusar";

/** O que o cliente pode fazer num pedido: só responder a uma proposta enviada (e só pelas passagens permitidas). */
export function acoesDoCliente(estado: EstadoPedido): AcaoCliente[] {
  if (estado !== "proposta_enviada") return [];
  const pode = PASSAGENS_PEDIDO[estado];
  const acoes: AcaoCliente[] = [];
  if (pode.includes("aceite")) acoes.push("aceitar");
  if (pode.includes("recusado")) acoes.push("recusar");
  return acoes;
}

/** O estado para onde a resposta do cliente leva o pedido. */
export const ESTADO_DA_ACAO: Record<AcaoCliente, EstadoPedido> = { aceitar: "aceite", recusar: "recusado" };

/**
 * Ao aceitar (secção 9.1, passo 6): uma rotina nova entra na avença se o cliente tiver um contrato ativo com avença;
 * o resto fatura-se.
 */
export function destinoAoAceitar(tipo: TipoPedido, contratos: readonly Pick<Contrato, "estado" | "tem_avenca" | "periodicidade_pagamento">[]): "avenca" | "fatura" {
  const temAvenca = contratos.some((c) => c.estado === "ativo" && c.tem_avenca && !eUnica(c.periodicidade_pagamento));
  return tipo === "rotina_nova" && temAvenca ? "avenca" : "fatura";
}

export const pedidosAbertos = <T extends Pick<Pedido, "estado">>(ps: readonly T[]): T[] => ps.filter((p) => p.estado !== "recusado" && p.estado !== "tarefa_criada");
export const pedidosFechados = <T extends Pick<Pedido, "estado">>(ps: readonly T[]): T[] => ps.filter((p) => p.estado === "recusado" || p.estado === "tarefa_criada");

// ---------------------------------------------------------------------------------------------------------------- formulários

export const MAX_TITULO = 200;
export const MAX_DESCRICAO = 4000;
export const MAX_MOTIVO = 1000;
export const MAX_FOTOS_AVARIA = 6;

export type TipoPedidoPortal = Extract<TipoPedido, "rotina_nova" | "servico_pontual">;
export const TIPOS_PEDIDO_PORTAL: readonly { id: TipoPedidoPortal; nome: string; ajuda: string }[] = [
  { id: "rotina_nova", nome: "Uma rotina nova", ajuda: "Um serviço que se repete. Por exemplo, limpar a sala nova todas as semanas." },
  { id: "servico_pontual", nome: "Um serviço de uma só vez", ajuda: "Por exemplo, uma limpeza depois de obras." },
];

/** Os serviços com nomes simples para o cliente. */
export const SERVICOS_PORTAL: readonly { id: Servico; nome: string }[] = SERVICOS.map((s) => ({ id: s.id, nome: s.id === "concierge" ? "Receção e portaria" : s.nome }));
export const nomeServicoPortal = (s: Servico | null | undefined): string => SERVICOS_PORTAL.find((x) => x.id === s)?.nome ?? "";

export interface FormPedidoPortal {
  tipo: TipoPedidoPortal | "";
  edificio_id: string;
  servico: Servico | "";
  titulo: string;
  descricao: string;
}

/** A mensagem do primeiro problema, ou `null` se o pedido pode seguir. */
export function validarPedidoPortal(f: FormPedidoPortal, edificioIdsDoCliente: readonly string[]): string | null {
  if (!f.tipo) return "Escolha se é uma rotina nova ou um serviço de uma só vez.";
  if (!f.edificio_id) return "Escolha o edifício.";
  if (!edificioIdsDoCliente.includes(f.edificio_id)) return "Esse edifício não é deste cliente.";
  if (!f.servico) return "Escolha o tipo de serviço.";
  const t = f.titulo.trim();
  if (!t) return "Escreva, em poucas palavras, o que precisa.";
  if (t.length > MAX_TITULO) return `O que precisa tem de caber em ${MAX_TITULO} caracteres.`;
  if (f.descricao.length > MAX_DESCRICAO) return `A descrição tem de caber em ${MAX_DESCRICAO} caracteres.`;
  return null;
}

export interface FormAvaria {
  edificio_id: string;
  ativo_id: string;
  descricao: string;
  fotos: number;
}

export function validarAvaria(f: FormAvaria, ativos: readonly Pick<AtivoPortal, "id" | "edificio_id">[]): string | null {
  if (!f.edificio_id) return "Escolha o edifício.";
  if (!f.ativo_id) return "Escolha o equipamento com o problema.";
  const ativo = ativos.find((a) => a.id === f.ativo_id);
  if (!ativo || ativo.edificio_id !== f.edificio_id) return "Esse equipamento não é deste edifício.";
  const d = f.descricao.trim();
  if (d.length < 5) return "Descreva o problema.";
  if (d.length > MAX_DESCRICAO) return `A descrição tem de caber em ${MAX_DESCRICAO} caracteres.`;
  if (f.fotos > MAX_FOTOS_AVARIA) return `Pode juntar até ${MAX_FOTOS_AVARIA} fotos.`;
  return null;
}

export function validarMotivoCliente(motivo: string): string | null {
  const m = motivo.trim();
  if (m.length < 3) return "Diga-nos porque recusa.";
  if (m.length > MAX_MOTIVO) return `O motivo tem de caber em ${MAX_MOTIVO} caracteres.`;
  return null;
}

/** O título de uma avaria: «Avaria: Ar condicionado sala 2 (AC-02)», cortado ao máximo da base. */
export function tituloAvaria(a: Pick<AtivoPortal, "nome" | "codigo">): string {
  const t = `Avaria: ${a.nome}${a.codigo ? ` (${a.codigo})` : ""}`;
  return t.length > MAX_TITULO ? `${t.slice(0, MAX_TITULO - 1)}…` : t;
}

/** O serviço de uma avaria, pelo tipo do ativo (equipamento → manutenção, espaço → limpeza, posto → receção). */
export function servicoDoAtivo(a: Pick<AtivoPortal, "tipo">): Servico {
  return TIPOS_ATIVO.find((t) => t.id === a.tipo)?.servico ?? "manutencao";
}

/** Sem maiúsculas nem acentos, para pesquisar. */
const simples = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** Pesquisa por nome, código, categoria, piso, marca ou modelo. */
export function filtrarAtivos<T extends Pick<AtivoPortal, "nome" | "codigo" | "categoria" | "piso" | "marca" | "modelo">>(ativos: readonly T[], pesquisa: string): T[] {
  const p = simples(pesquisa);
  if (!p) return [...ativos];
  return ativos.filter((a) => [a.nome, a.codigo, a.categoria, a.piso, a.marca, a.modelo].some((v) => v && simples(v).includes(p)));
}

// ---------------------------------------------------------------------------------------------------------------- dados

/** As linhas «rótulo: valor» sem as vazias (nunca se mostra «—» para um valor vazio). */
export function linhasComValor(linhas: readonly { rotulo: string; valor: string | null | undefined }[]): { rotulo: string; valor: string }[] {
  return linhas.filter((l): l is { rotulo: string; valor: string } => !!l.valor && l.valor.trim() !== "").map((l) => ({ rotulo: l.rotulo, valor: l.valor.trim() }));
}

// ---------------------------------------------------------------------------------------------------------------- a venda e o 3D

/** O convite do cartão de uma venda, conforme o que falta ao cliente fazer. */
export const CONVITE_VENDA: Partial<Record<EtapaCliente, string>> = { responder: "Tem uma proposta nova", a_ajustar: "Estamos a ajustar a proposta", a_preparar: "Estamos a preparar o seu contrato", assinar: "Falta assinar o contrato", falta_bmg: "Falta a nossa assinatura no contrato", pagar: "Falta o primeiro pagamento", a_confirmar: "Estamos a confirmar o pagamento", fora_de_prazo: "A proposta passou do prazo" };

/** O pedido já preenchido de quem tocou num equipamento do 3D que ainda não é um ativo. */
export function pedidoDeAjuda(edificioId: string, o: { nome: string; sala: string | null; piso: string }): FormPedidoPortal {
  return { tipo: "servico_pontual", edificio_id: edificioId, servico: "manutencao", titulo: `Ajuda com: ${o.nome}`.slice(0, MAX_TITULO), descricao: `Onde está: ${[o.sala, o.piso].filter(Boolean).join(", ")}.` };
}
