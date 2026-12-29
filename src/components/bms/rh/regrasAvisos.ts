// Os avisos com prazo do RH: a base cria e fecha (hr_avisos); aqui decide-se só como se mostram. Puro.
import { diasEntre } from "./regrasSaida";

export interface AvisoRh {
  id: string;
  pessoa_id: string | null;
  tipo: string;
  data_limite: string | null;
  titulo: string;
  mensagem: string;
  link: string | null;
  prioridade: "low" | "medium" | "high";
  estado: "aberto" | "tratado" | "resolvido";
  nota: string | null;
  tratado_em: string | null;
  email_em: string | null;
  email_erro: string | null;
  created_at?: string;
}

export const TIPOS_AVISO: readonly { id: string; nome: string; texto: string }[] = [
  { id: "pedido", nome: "Pedidos por decidir", texto: "Férias, ausências e horas extra" },
  { id: "decisao", nome: "Resposta aos pedidos", texto: "Avisa a pessoa quando se aprova ou recusa" },
  { id: "contrato", nome: "Contratos", texto: "Fim do contrato, renovação e motivo do termo" },
  { id: "experimental", nome: "Período experimental", texto: "A meio e antes do fim" },
  { id: "contabilidade", nome: "Contabilidade", texto: "Entradas, saídas, salários e o mapa do mês" },
  { id: "documento", nome: "Documentos", texto: "Em falta e a acabar" },
  { id: "residencia", nome: "Autorização de residência", texto: "90 dias antes de acabar" },
  { id: "medicina", nome: "Medicina do trabalho", texto: "Admissão, periódica e regresso" },
  { id: "baixa", nome: "Baixas", texto: "Certificados por juntar" },
  { id: "acidente", nome: "Acidentes", texto: "Comunicar à seguradora" },
  { id: "lista", nome: "Listas de passos", texto: "Passos em atraso na entrada e na saída" },
  { id: "saida", nome: "Saídas", texto: "Farda e equipamento por devolver" },
  { id: "anual", nome: "Todos os anos", texto: "Férias, formação, salários e Relatório Único" },
];
export const nomeDoTipo = (tipo: string): string => TIPOS_AVISO.find((t) => t.id === tipo)?.nome ?? "Outros";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const dataPorExtenso = (iso: string, comAno = false): string => `${Number(iso.slice(8, 10))} de ${MESES[Number(iso.slice(5, 7)) - 1]}${comAno ? ` de ${iso.slice(0, 4)}` : ""}`;

export type Urgencia = "atrasado" | "semana" | "depois" | "sem_prazo";
export const GRUPOS: readonly { id: Urgencia; nome: string }[] = [
  { id: "atrasado", nome: "Já passou o prazo" },
  { id: "semana", nome: "Nos próximos 7 dias" },
  { id: "depois", nome: "Mais tarde" },
  { id: "sem_prazo", nome: "Sem prazo" },
];

export function urgenciaDe(limite: string | null, hoje: string): Urgencia {
  if (!limite) return "sem_prazo";
  const faltam = diasEntre(hoje, limite);
  return faltam < 0 ? "atrasado" : faltam <= 7 ? "semana" : "depois";
}

export function prazoEmPalavras(limite: string | null, hoje: string): string {
  if (!limite) return "Sem prazo";
  const faltam = diasEntre(hoje, limite);
  if (faltam === 0) return "É hoje";
  if (faltam === 1) return "É amanhã";
  if (faltam === -1) return "Era ontem";
  const comAno = limite.slice(0, 4) !== hoje.slice(0, 4);
  if (faltam < 0) return `Era até ${dataPorExtenso(limite, comAno)}`;
  return faltam <= 30 ? `Até ${dataPorExtenso(limite, comAno)}, faltam ${faltam} dias` : `Até ${dataPorExtenso(limite, comAno)}`;
}

const PESO = { high: 0, medium: 1, low: 2 } as const;
/** Por urgência e, dentro de cada grupo, pela data e pela importância. Só os grupos com avisos. */
export function agrupar(avisos: readonly AvisoRh[], hoje: string): { id: Urgencia; nome: string; avisos: AvisoRh[] }[] {
  const ordenados = [...avisos].sort((a, b) => (a.data_limite ?? "9999").localeCompare(b.data_limite ?? "9999") || PESO[a.prioridade] - PESO[b.prioridade] || a.titulo.localeCompare(b.titulo, "pt"));
  return GRUPOS.map((g) => ({ ...g, avisos: ordenados.filter((a) => urgenciaDe(a.data_limite, hoje) === g.id) })).filter((g) => g.avisos.length > 0);
}

/** Os tipos com avisos abertos, com a conta, pela ordem fixa. */
export function contarTipos(avisos: readonly AvisoRh[]): { id: string; nome: string; n: number }[] {
  const conta = new Map<string, number>();
  avisos.forEach((a) => conta.set(a.tipo, (conta.get(a.tipo) ?? 0) + 1));
  return TIPOS_AVISO.filter((t) => conta.has(t.id)).map((t) => ({ id: t.id, nome: t.nome, n: conta.get(t.id)! }));
}

/** A próxima consulta: 2 anos depois, ou 1 a partir dos 50 anos (manual, página 21). */
export function proximaConsulta(realizada: string, nascimento: string | null): string {
  const maisAnos = (iso: string, n: number) => {
    const d = `${Number(iso.slice(0, 4)) + n}${iso.slice(4, 10)}`;
    return d.endsWith("-02-29") && new Date(`${d}T00:00:00Z`).getUTCDate() !== 29 ? `${d.slice(0, 8)}28` : d;
  };
  return maisAnos(realizada, nascimento && maisAnos(nascimento, 50) <= realizada ? 1 : 2);
}
