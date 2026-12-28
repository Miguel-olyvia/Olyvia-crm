// Os fornecedores e subcontratados da BMG Services (23/12/2026, migração 20270170800000). Regras puras, com testes. Servem ao ecrã da
// equipa (/bmg/fornecedores) e ao portal que o fornecedor abre com a sua ligação (/bmg/parceiro).
import { SERVICOS, euros, type Servico } from "@/lib/bms/tipos";
import type { EstadoTarefa } from "@/lib/bms/tiposOperacao";
import type { Tom } from "../pecas";
import type { ProdutoFornecedor } from "../produtos/regrasProdutos";
import { diaLisboa } from "../tarefas/regrasTarefas";

export type TipoFornecedor = "fornecedor" | "subcontratado";
export type Unidade = "hora" | "m2" | "visita" | "mes";
export const UNIDADES: readonly { id: Unidade; nome: string; por: string }[] = [
  { id: "hora", nome: "Por hora", por: "por hora" }, { id: "m2", nome: "Por m²", por: "por m²" }, { id: "visita", nome: "Por visita", por: "por visita" }, { id: "mes", nome: "Por mês", por: "por mês" },
];
export type EstadoServico = "proposto" | "aceite" | "recusado";
export type EstadoTecnico = "por_aprovar" | "aprovado" | "recusado" | "fora";

export interface Fornecedor {
  id: string; organization_id: string; nome: string; tipo: TipoFornecedor; nif: string | null; contacto_nome: string | null; email: string | null; telefone: string | null;
  zona: string | null; /** Só a BMG Services as lê. */ notas: string | null; created_at: string;
  /** O que faz, numa frase. Daqui para baixo só a BMG Services lê (migração 20270171500000). */
  descricao: string | null; areas: string[]; /** As áreas em que é o primeiro a chamar. */ primeira_escolha: string[]; /** As empresas do grupo que o usam. */ empresas: string[];
  ultimo_movimento_em: string | null; /** Documentos por ano, sem valores. */ movimentos: Record<string, number>;
  /** O que fornece (migração 20270176000000). Pode ser as duas coisas; `tipo` segue o faz_servicos. */ vende_produtos: boolean; faz_servicos: boolean;
}
export interface ServicoFornecedor { id: string; fornecedor_id?: string; servico: Servico; nome: string; preco: number | null; unidade: Unidade; estado: EstadoServico; motivo: string | null; /** Só para a equipa: decide-se a versão que se viu. */ updated_at?: string }
export interface TecnicoFornecedor {
  id: string; fornecedor_id?: string; pessoa_id: string | null; nome: string; telefone: string | null; email: string | null; servico: Servico; oficios: string[]; zona: string | null;
  estado: EstadoTecnico; motivo: string | null; /** A ligação viva deste técnico. */ ligacao?: { created_at: string; ultima_visita_em: string | null } | null;
}
export interface LigacaoFornecedor { id: string; fornecedor_id: string; tecnico_id: string | null; ate: string; ultima_visita_em: string | null; created_at: string }

/** O que o fornecedor vê de cada serviço marcado: sem preços e sem o nome do cliente. */
export interface TarefaParceiro {
  id: string; titulo: string; servico: Servico; inicio_previsto: string; duracao_min: number; estado: EstadoTarefa; pessoa_id: string; tecnico_nome: string | null;
  checkin_em: string | null; checkout_em: string | null; notas_fecho: string | null; edificio: string; morada: string | null;
}
export interface VistaFornecedor {
  quem: "fornecedor"; org: string; ate: string; fornecedor: Pick<Fornecedor, "id" | "nome" | "tipo" | "contacto_nome" | "email" | "telefone" | "zona"> & Partial<Pick<Fornecedor, "vende_produtos" | "faz_servicos">>;
  servicos: ServicoFornecedor[]; tecnicos: TecnicoFornecedor[]; tarefas: TarefaParceiro[]; /** Falta enquanto a base não tiver o «BMG 42». */ produtos?: ProdutoFornecedor[];
}

/** O que cada um fornece. Sem o «BMG 42» só há o tipo antigo. O que já lá está mostra-se sempre, mesmo que se tenha desligado. */
export function oQueFornece(f: Pick<Fornecedor, "tipo"> & Partial<Pick<Fornecedor, "vende_produtos" | "faz_servicos">>, tem: { produtos?: number; servicos?: number; tecnicos?: number } = {}): { produtos: boolean; servicos: boolean } {
  return { produtos: (f.vende_produtos ?? f.tipo === "fornecedor") || !!tem.produtos, servicos: (f.faz_servicos ?? f.tipo === "subcontratado") || !!tem.servicos || !!tem.tecnicos };
}
export const nomeDoQueFornece = (x: { produtos: boolean; servicos: boolean }): string => (x.produtos && x.servicos ? "Produtos e serviços" : x.produtos ? "Vende produtos" : "Faz serviços");

export const nomeDoServico = (s: Servico): string => SERVICOS.find((x) => x.id === s)?.nome ?? s;
export const precoTexto = (s: Pick<ServicoFornecedor, "preco" | "unidade">): string => (s.preco === null ? "Preço a combinar" : `${euros(Number(s.preco))} ${UNIDADES.find((u) => u.id === s.unidade)?.por ?? ""}`.trim());

export const ASPETO_TECNICO: Record<EstadoTecnico, { nome: string; tom: Tom }> = {
  por_aprovar: { nome: "À espera da BMG", tom: "aviso" }, aprovado: { nome: "Ativo", tom: "ok" }, recusado: { nome: "Não aceite", tom: "alerta" }, fora: { nome: "Já não trabalha", tom: "neutro" },
};
export const ASPETO_SERVICO_FORNECEDOR: Record<EstadoServico, { nome: string; tom: Tom }> = {
  proposto: { nome: "À espera da BMG", tom: "aviso" }, aceite: { nome: "Aceite", tom: "ok" }, recusado: { nome: "Não aceite", tom: "alerta" },
};

/** A ordem de quem se mostra: quem espera uma resposta primeiro, quem já saiu no fim. */
const ORDEM_TECNICO: Record<EstadoTecnico, number> = { por_aprovar: 0, aprovado: 1, recusado: 2, fora: 3 };
export const ordenarTecnicos = <T extends Pick<TecnicoFornecedor, "estado" | "nome">>(l: readonly T[]): T[] =>
  [...l].sort((a, b) => ORDEM_TECNICO[a.estado] - ORDEM_TECNICO[b.estado] || a.nome.localeCompare(b.nome, "pt"));

// ---------------------------------------------------------------------------------------------------------------- formulários
export interface FormServico { servico: Servico; nome: string; preco: string; unidade: Unidade }
export const formServico = (s?: ServicoFornecedor | null): FormServico => ({ servico: s?.servico ?? "manutencao", nome: s?.nome ?? "", preco: s?.preco != null ? String(s.preco).replace(".", ",") : "", unidade: s?.unidade ?? "hora" });

/** «1.250,50», «25,5» e «25.5» são números; vazio é «a combinar»; `undefined` não se percebe. */
export function lerPreco(v: string): number | null | undefined {
  const t = v.replace(/[€\s]/g, "");
  if (!t) return null;
  const limpo = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
  return /^\d{1,7}(\.\d{1,2})?$/.test(limpo) ? Number(limpo) : undefined;
}
export function erroServico(f: FormServico): string | null {
  if (!f.nome.trim()) return "Falta o nome do serviço.";
  if (lerPreco(f.preco) === undefined) return "O preço não está bem escrito. Por exemplo: 25,50.";
  return null;
}

export interface FormTecnico { nome: string; telefone: string; email: string; servico: Servico; oficios: string; zona: string }
export const formTecnico = (t?: TecnicoFornecedor | null): FormTecnico => ({ nome: t?.nome ?? "", telefone: t?.telefone ?? "", email: t?.email ?? "", servico: t?.servico ?? "manutencao", oficios: (t?.oficios ?? []).join(", "), zona: t?.zona ?? "" });
export function erroTecnico(f: FormTecnico): string | null {
  if (!/\S\s+\S/.test(f.nome.trim())) return "Falta o nome e o apelido.";
  if (f.telefone.replace(/\D/g, "").length < 9) return "Falta o telefone, com 9 algarismos.";
  if (f.email.trim() && !/^[^@\s?&]+@[^@\s?&]+\.[^@\s?&]+$/.test(f.email.trim())) return "O email não está bem escrito.";
  return null;
}
/** «Eletricista, AVAC» → ["Eletricista", "AVAC"], sem repetidos. */
export function lerOficios(v: string): string[] {
  const m = new Map<string, string>();
  for (const x of v.split(/[,;\n]/)) { const t = x.trim().replace(/\s+/g, " "); if (t && !m.has(t.toLocaleLowerCase("pt"))) m.set(t.toLocaleLowerCase("pt"), t); }
  return [...m.values()].slice(0, 10);
}

// ---------------------------------------------------------------------------------------------------------------- a ligação e a agenda
export const ligacaoDoParceiro = (origem: string, codigo: string): string => `${origem}/bmg/parceiro#${codigo}`;
const primeiro = (n: string | null) => { const x = (n ?? "").trim().split(/\s+/)[0]; return x ? ` ${x}` : ""; };
export const textoParaFornecedor = (contacto: string | null, url: string, x: { produtos: boolean; servicos: boolean } = { produtos: false, servicos: true }): string =>
  `Olá${primeiro(contacto)}, este é o vosso portal da BMG Services. ${x.produtos && x.servicos ? "Podem pôr os produtos que vendem e os serviços que fazem, juntar a vossa equipa e ver os serviços marcados" : x.produtos ? "Podem pôr os produtos que vendem e manter os preços em dia" : "Podem indicar os serviços que fazem, juntar a vossa equipa e ver os serviços marcados"}: ${url}`;
export const textoParaTecnico = (nome: string, url: string): string =>
  `Olá${primeiro(nome)}, esta é a sua agenda da BMG Services. Tem os serviços marcados, a morada e o botão para começar quando chegar: ${url}`;

export function agendaDoParceiro(tarefas: readonly TarefaParceiro[], agora: Date): { dias: { dia: string; tarefas: TarefaParceiro[] }[]; feitas: TarefaParceiro[] } {
  const hoje = diaLisboa(agora), m = new Map<string, TarefaParceiro[]>(), feitas: TarefaParceiro[] = [];
  for (const t of [...tarefas].sort((a, b) => Date.parse(a.inicio_previsto) - Date.parse(b.inicio_previsto))) {
    if (t.estado === "concluida") { feitas.unshift(t); continue; }
    if (t.estado !== "atribuida" && t.estado !== "em_curso") continue;
    // o que ficou de dias anteriores por fazer continua a ser de hoje
    const d = diaLisboa(t.inicio_previsto), dia = d < hoje ? hoje : d;
    m.set(dia, [...(m.get(dia) ?? []), t]);
  }
  return { dias: [...m].map(([dia, l]) => ({ dia, tarefas: l })), feitas };
}
/** Para quem se pode passar um serviço: os técnicos aceites que fazem esse serviço, menos quem já o tem. */
export const quemPodeIr = (t: TarefaParceiro, tecnicos: readonly TecnicoFornecedor[]): TecnicoFornecedor[] =>
  tecnicos.filter((x) => x.estado === "aprovado" && x.servico === t.servico && x.pessoa_id !== t.pessoa_id);
