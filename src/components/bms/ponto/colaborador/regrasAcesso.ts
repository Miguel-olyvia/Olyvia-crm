// Os acessos ao ponto (28/12/2026, migração 20270175000000): o link que se dá a um colaborador, o que ele diz, e os erros em português.
import { origemDoLink } from "@/emylia/equipa/acessosTecnicos";

export type EstadoAcesso = "sem" | "pendente" | "expirado" | "ativo";
export interface AcessoPonto { pessoa_id: string; email: string | null; telefone: string | null; estado: EstadoAcesso; expira_em: string | null; /** A conta só marca o ponto e foi dada aqui: pode-se tirar aqui. */ so_ponto: boolean }
export interface AcessosPonto { pode: boolean; pessoas: AcessoPonto[] }
export interface LinkCriado { codigo: string; expira_em: string }
export interface ConvitePonto { estado: "pendente" | "ativo" | "tirado" | "expirado" | "invalido"; email?: string; nome?: string | null; empresa?: string | null }

export const ESTADO_ACESSO: Record<EstadoAcesso, string> = {
  sem: "Ainda não tem conta para marcar o ponto",
  pendente: "Já tem o link, mas ainda não entrou",
  expirado: "O link passou do prazo sem ser usado",
  ativo: "Marca o ponto com a sua conta",
};

/** O código vai depois do «#»: nunca chega ao servidor das páginas. */
export const linkDoPonto = (codigo: string, origem = origemDoLink()): string => `${origem}/bmg/entrar#${codigo}`;
export const mensagemDoPonto = (nome: string, empresa: string, link: string): string =>
  `Olá ${nome.trim().split(/\s+/)[0] ?? ""}, a partir de agora marcas o ponto da ${empresa} no telemóvel. Abre este link, escolhe a tua password e carrega no botão quando entras e quando sais:\n${link}\n\nO link é só teu e dura 14 dias.`;
export const emailCerto = (v: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

/** O que correu mal a quem abriu o link. */
const ERROS: Record<string, string> = {
  link_invalido: "Este link já não vale. Pede um novo à empresa.",
  link_expirado: "Este link passou do prazo. Pede um novo à empresa.",
  email_diferente: "O email desta conta não é o do link, ou ainda está por confirmar.",
  conta_sem_perfil: "A conta ainda não está pronta. Tenta outra vez daqui a uns segundos.",
  quem_deu_ja_nao_pode: "Este link já não vale. Pede um novo à empresa.",
  conta_desligada: "Esta conta foi desligada da empresa. Fala com a empresa.",
  conta_ja_ligada_a_outra_pessoa: "Esta conta já marca o ponto de outra pessoa. Fala com a empresa.",
  pessoa_ja_tem_conta_activa: "Já tens outra conta ligada. Entra com essa.",
};
export function erroDoLink(e: unknown): string {
  const m = (e as { message?: string } | null)?.message ?? "", k = Object.keys(ERROS).find((c) => m.includes(c));
  return k ? ERROS[k]! : /fetch|network|load failed/i.test(m) ? "Sem ligação. Vê se tens rede e tenta outra vez." : "Não foi possível entrar. Tenta outra vez; se continuar, fala com a empresa.";
}
