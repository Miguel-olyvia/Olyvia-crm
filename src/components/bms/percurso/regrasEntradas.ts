// As leads que entram sozinhas (22/12/2026, migração 20270169900000): os endereços da página de contacto, o que se envia dela, e o que
// o Pipeline diz de quem está à espera. Sem ecrã nem rede.
import type { Canal, Negocio, Servico, TipoEdificio } from "@/lib/bms/tipos";
import { telefoneLimpo } from "./regrasPercurso";

export type Quando = "manha" | "almoco" | "tarde";
export const QUANDO: readonly { id: Quando; nome: string }[] = [{ id: "manha", nome: "Manhã" }, { id: "almoco", nome: "Hora de almoço" }, { id: "tarde", nome: "Tarde" }];

export interface Entrada {
  id: string;
  negocio_id: string | null;
  origem: "pagina" | "olyvia";
  incompleta: boolean;
  canal: Canal;
  campanha: string | null;
  vinda_de: string | null;
  nome: string | null;
  empresa: string | null;
  email: string | null;
  telefone: string | null;
  tipo_edificio: TipoEdificio | null;
  servicos: Servico[];
  quando: Quando | null;
  mensagem: string | null;
  repetida: boolean;
  por_juntar: "robo" | "sem_contacto" | "erro" | null;
  created_at: string;
}
export interface Formulario { id: string; codigo: string; ativo: boolean; ligado_em: string | null; /** Quando se leram os formulários pela última vez. */ verificado_em: string | null; privacidade_url: string | null }

export const PORQUE: Record<NonNullable<Entrada["por_juntar"]>, string> = { robo: "Parece um robô", sem_contacto: "Não deixou contacto", erro: "Não se conseguiu ler. As respostas estão nos Formulários" };

// ------------------------------------------------------------------------------------------------------------------ os endereços
/** O endereço da página. O código é público (só serve para deixar um pedido), por isso pode ir à vista. */
export const enderecoDoContacto = (origem: string, codigo: string, canal: "site" | "redes"): string => `${origem}/bmg/contacto?f=${codigo}${canal === "redes" ? "&canal=redes" : ""}`;
/** O que se cola no site para a página aparecer dentro dele. */
export const paraColarNoSite = (origem: string, codigo: string): string =>
  `<iframe src="${enderecoDoContacto(origem, codigo, "site").replace(/&/g, "&amp;")}" title="Pedir contacto à BMG Services" width="100%" height="760" style="border:0;border-radius:28px" loading="lazy"></iframe>`;

export interface Chegada { codigo: string | null; canal: "site" | "redes" | null; utm_source: string | null; campanha: string | null; vinda_de: string | null }
/** O que o endereço conta de onde a pessoa vem. Do site que a trouxe só se guarda o nome, nunca a página nem o que ela procurou. */
export function lerChegada(procura: string, referencia: string, aqui: string): Chegada {
  const p = new URLSearchParams(procura), c = (p.get("f") ?? "").trim().toLowerCase(), canal = p.get("canal");
  const curto = (v: string | null) => v?.trim().slice(0, 200) || null;
  let vinda: string | null = null;
  try { vinda = referencia ? new URL(referencia).hostname : null; } catch { /* endereço que não se lê: fica sem ele */ }
  return { codigo: /^[0-9a-f]{16}$/.test(c) ? c : null, canal: canal === "redes" || canal === "site" ? canal : null, utm_source: curto(p.get("utm_source")), campanha: curto(p.get("utm_campaign")), vinda_de: vinda && vinda !== aqui ? vinda : null };
}

// ------------------------------------------------------------------------------------------------------------------ a página
export interface PedidoContacto { tipo_edificio: TipoEdificio | null; servicos: Servico[]; nome: string; empresa: string; telefone: string; email: string; quando: Quando | null; mensagem: string }
export const PEDIDO_VAZIO: PedidoContacto = { tipo_edificio: null, servicos: [], nome: "", empresa: "", telefone: "", email: "", quando: null, mensagem: "" };

/** O que falta corrigir, e em que campo. As mesmas regras estão na base, que é quem manda. */
export function problemaDoPedido(p: PedidoContacto): { campo: "nome" | "telefone" | "email"; texto: string } | null {
  if (!p.nome.trim()) return { campo: "nome", texto: "Diga-nos o seu nome." };
  if (!p.telefone.trim()) return { campo: "telefone", texto: "Deixe um número para lhe ligarmos." };
  if (!telefoneLimpo(p.telefone)) return { campo: "telefone", texto: "O número de telefone não parece completo." };
  if (p.email.trim() && !/^[^@\s?&<>",;:()/\\%]+@[^@\s?&<>",;:()/\\%]+\.[^@\s?&<>",;:()/\\%.]+$/.test(p.email.trim())) return { campo: "email", texto: "O email não parece completo." };
  return null;
}

// ------------------------------------------------------------------------------------------------------------------ o Pipeline
/** «agora mesmo», «há 12 min», «há 3 h», «há 2 dias». */
export function haQuanto(desde: string, agora: number): string {
  const min = Math.max(0, Math.floor((agora - Date.parse(desde)) / 60_000));
  if (min < 2) return "agora mesmo";
  if (min < 60) return `há ${min} min`;
  if (min < 48 * 60) return `há ${Math.floor(min / 60)} h`;
  return `há ${Math.floor(min / 1440)} dias`;
}

/** A pessoa pediu contacto e ainda ninguém lhe ligou desde aí. Vale em qualquer passo: quem tem uma proposta na mão também pode pedir. */
export const esperaChamada = (n: Pick<Negocio, "fase" | "entrada_em" | "ultima_chamada_em">): boolean =>
  n.fase !== "em_servico" && n.fase !== "perdido" && !!n.entrada_em && (!n.ultima_chamada_em || Date.parse(n.entrada_em) > Date.parse(n.ultima_chamada_em));

export function avisoDaEntrada(n: Pick<Negocio, "fase" | "entrada_em" | "entradas" | "ultima_chamada_em">, agora: number): { texto: string; tom: "azul"; urgente: true } | null {
  if (!esperaChamada(n)) return null;
  return { texto: `${(n.entradas ?? 0) > 1 ? "Voltou a pedir contacto" : "Pediu contacto"} ${haQuanto(n.entrada_em!, agora)}`, tom: "azul", urgente: true };
}

/** Há quanto tempo não se leem os formulários da Olyvia, se for demais (a leitura é de 2 em 2 minutos). `lidoEm` é a hora a que se leu `f`: um ecrã aberto há horas não é uma leitura parada. */
export function leituraParada(f: Pick<Formulario, "ativo" | "ligado_em" | "verificado_em">, lidoEm: number): string | null {
  const ultima = Math.max(Date.parse(f.ligado_em ?? "") || 0, Date.parse(f.verificado_em ?? "") || 0);
  return f.ativo && ultima && lidoEm - ultima > 15 * 60_000 ? haQuanto(new Date(ultima).toISOString(), lidoEm) : null;
}

/** Quem pediu contacto vem antes de tudo o resto, do pedido mais recente para o mais antigo: é quando a pessoa ainda está a pensar nisso. */
export function primeiroQuemEspera<T extends Pick<Negocio, "fase" | "entrada_em" | "ultima_chamada_em">>(itens: readonly T[]): T[] {
  const espera = itens.filter(esperaChamada).sort((a, b) => Date.parse(b.entrada_em!) - Date.parse(a.entrada_em!));
  return [...espera, ...itens.filter((n) => !esperaChamada(n))];
}
