// Os textos que o RH manda para fora (contabilidade, medicina do trabalho, seguradora, advogados e a própria pessoa), já escritos.
// Nunca seguem sozinhos: copiam-se ou abrem-se no email de quem trata. Sem NIF, NISS, IBAN nem salários de outras pessoas. Puro.
import { dataPorExtenso } from "./regrasAvisos";
import type { Iniciativa } from "./regrasSaida";

export type Contacto = "contabilidade" | "medicina" | "seguradora" | "advogados" | "cartao" | "relatorio";
export const CONTACTOS: readonly { id: Contacto; nome: string; ajuda: string }[] = [
  { id: "contabilidade", nome: "Contabilidade", ajuda: "Recebe as entradas, as mudanças, as saídas e o mapa do mês" },
  { id: "medicina", nome: "Medicina do trabalho", ajuda: "Recebe os pedidos de consulta" },
  { id: "seguradora", nome: "Seguradora de acidentes", ajuda: "Ou o mediador que trata das participações" },
  { id: "advogados", nome: "Advogados", ajuda: "Recebem os casos disciplinares" },
  { id: "cartao", nome: "Cartão refeição", ajuda: "Recebe os pedidos de cartão e os carregamentos" },
  { id: "relatorio", nome: "Relatório Único", ajuda: "Quem o entrega" },
];
/** A Interprev marca consultas por um email diferente em cada zona (contactos públicos, interprev.pt, 29/12/2026). */
export const ZONAS_MEDICINA: readonly { id: string; nome: string }[] = [
  { id: "geral@interprev.pt", nome: "Geral" }, { id: "lisboa@interprev.pt", nome: "Lisboa" }, { id: "alfragide@interprev.pt", nome: "Alfragide" },
  { id: "alverca@interprev.pt", nome: "Alverca" }, { id: "porto@interprev.pt", nome: "Porto" },
];
export interface TextoPronto { para: Contacto | "pessoa" | "responsavel"; assunto: string; corpo: string }

const dia = (iso: string | null | undefined): string => (iso ? dataPorExtenso(iso, true) : "por indicar");
const virgula = (n: number): string => String(n).replace(".", ",");
const linhas = (...l: (string | null | false | undefined)[]): string => l.filter((x): x is string => typeof x === "string").join("\n");

export interface QuemE { nome: string; empresa: string; cargo: string | null; local: string | null }
const quem = (p: QuemE) => linhas(`Nome: ${p.nome}`, `Empresa: ${p.empresa}`, p.cargo && `Função: ${p.cargo}`, p.local && `Local de trabalho: ${p.local}`);

export const textoEntrada = (p: QuemE, c: { inicio: string; tipo: string; fim: string | null; horas: number | null }): TextoPronto => ({
  para: "contabilidade", assunto: `${p.empresa}: entrada de ${p.nome}`,
  corpo: linhas("Bom dia,", "", "Vai entrar uma pessoa nova. Peço a admissão na Segurança Social antes do primeiro dia.", "", quem(p), `Contrato: ${c.tipo}`, `Início: ${dia(c.inicio)}`, c.fim && `Fim: ${dia(c.fim)}`, c.horas !== null && `Horas por semana: ${c.horas}`, "", "A ficha de cadastro segue em anexo.", "", "Cumprimentos,"),
});
export const textoMudanca = (p: QuemE, desde: string, dia20: number): TextoPronto => ({
  para: "contabilidade", assunto: `${p.empresa}: alteração de ${p.nome}`,
  corpo: linhas("Bom dia,", "", `Houve uma mudança no salário ou na categoria. Vale a partir de ${dia(desde)}.`, "", quem(p), "Novo valor: ", "", `Envio antes do dia ${dia20}, para entrar neste mês.`, "", "Cumprimentos,"),
});
export const textoSaidaContabilidade = (p: QuemE, s: { nota: string; ultimoDia: string; ferias: number | null; feriasDesde: string | null }): TextoPronto => ({
  para: "contabilidade", assunto: `${p.empresa}: saída de ${p.nome}`,
  corpo: linhas("Bom dia,", "", "Peço que tratem da saída desta pessoa.", "", quem(p), `Último dia: ${dia(s.ultimoDia)}`, `Motivo: ${s.nota}`, s.ferias === null ? null : s.ferias === 0 ? "Férias: não ficam dias por gozar." : s.feriasDesde ? `Férias: ${virgula(s.ferias)} dias, marcados a partir de ${dia(s.feriasDesde)}, para acabarem no último dia.` : `Férias por gozar no último dia: ${virgula(s.ferias)} dias. Digam-me por favor o valor a pagar, com o subsídio.`, "", "Cumprimentos,"),
});
export const TIPO_CONSULTA = { admissao: "Admissão", periodica: "Periódica", ocasional: "Ocasional" } as const;
export const textoConsulta = (p: QuemE, tipo: keyof typeof TIPO_CONSULTA, ate: string | null): TextoPronto => ({
  para: "medicina", assunto: `${p.empresa}: marcação de consulta de medicina do trabalho`,
  corpo: linhas("Bom dia,", "", "Peço a marcação de uma consulta de medicina do trabalho.", "", quem(p), `Tipo de exame: ${TIPO_CONSULTA[tipo]}`, ate && `Data limite: ${dia(ate)}`, "", "Agradeço a data, a hora e o local.", "", "Cumprimentos,"),
});
export interface DadosAcidente { data: string; hora: string | null; local: string | null; descricao: string; parte_corpo: string | null; assistencia: string | null; testemunhas: string | null }
export const textoAcidente = (p: QuemE, a: DadosAcidente): TextoPronto => ({
  para: "seguradora", assunto: `${p.empresa}: participação de acidente de trabalho`,
  corpo: linhas("Bom dia,", "", "Peço a participação deste acidente de trabalho.", "", quem(p), "", `Data: ${dia(a.data)}`, a.hora && `Hora: ${a.hora.slice(0, 5)}`, a.local && `Local: ${a.local}`, `O que aconteceu: ${a.descricao}`, a.parte_corpo && `Parte do corpo atingida: ${a.parte_corpo}`, a.assistencia && `Assistência: ${a.assistencia}`, a.testemunhas && `Testemunhas: ${a.testemunhas}`, "", "Seguem em anexo a cópia do documento de identificação e os documentos médicos.", "Indico à parte a morada, o telefone e a retribuição.", "Peço que me enviem depois a cópia da participação.", "", "Cumprimentos,"),
});
export const textoDisciplinar = (p: QuemE, o: { data: string; motivo: string; descricao: string }, anteriores: readonly { data: string; tipo: string; motivo: string }[]): TextoPronto => ({
  para: "advogados", assunto: `${p.empresa}: pedido de apoio em processo disciplinar`,
  corpo: linhas("Bom dia,", "", "Peço o vosso apoio neste caso.", "", quem(p), "", `Data: ${dia(o.data)}`, `Assunto: ${o.motivo}`, `O que aconteceu: ${o.descricao}`, "", anteriores.length ? "Antecedentes:" : "Sem antecedentes registados.", ...anteriores.map((a) => `- ${dia(a.data)}: ${a.tipo.toLowerCase()}, ${a.motivo}`), "", "Vou juntar o contrato e as adendas, os horários e o registo de ponto, e as comunicações trocadas.", "Indico também se a pessoa é sindicalizada.", "", "Cumprimentos,"),
});
export const textoSaidaPessoa = (p: QuemE, s: { iniciativa: Iniciativa; ultimoDia: string; feriasDesde: string | null; ferias: number | null; devolver: readonly string[] }): TextoPronto => ({
  para: "pessoa", assunto: "O fim do seu contrato",
  corpo: linhas(`Olá ${p.nome.split(" ")[0]},`, "", s.iniciativa === "pessoa" ? "Confirmamos que recebemos o seu pedido de saída." : "Escrevemos para confirmar o fim do seu contrato.", "", `O seu último dia de contrato é ${dia(s.ultimoDia)}.`,
    s.ferias !== null && s.ferias > 0 && s.feriasDesde ? `Tem ${s.ferias} dias de férias por gozar. Ficam marcados a partir de ${dia(s.feriasDesde)}.` : s.ferias === 0 ? "Não tem férias por gozar." : null,
    s.devolver.length > 0 && "", s.devolver.length > 0 && "Até ao último dia de trabalho, entregue por favor:", ...s.devolver.map((d) => `- ${d}`), "", "Se tiver dúvidas, responda a este email.", "", "Cumprimentos,", p.empresa),
});
export const textoResponsavel = (p: QuemE, inicio: string | null): TextoPronto => ({
  para: "responsavel", assunto: `${p.nome} já tem acesso à Olyvia`,
  corpo: linhas("Bom dia,", "", `${p.nome} já pode picar o ponto na Olyvia.`, "", quem(p), inicio && `Começa a: ${dia(inicio)}`, "", "Os dados de entrada seguiram só para o email da pessoa. No primeiro dia, confirme que consegue entrar e picar.", "", "Cumprimentos,"),
});
export const textoCartao = (p: QuemE): TextoPronto => ({
  para: "cartao", assunto: `${p.empresa}: pedido de cartão refeição`, corpo: linhas("Bom dia,", "", "Peço um cartão refeição para esta pessoa.", "", quem(p), "", "Cumprimentos,"),
});

/** A ligação que abre o email já escrito. */
export const ligacaoEmail = (t: TextoPronto, para: string): string => `mailto:${encodeURIComponent(para).replace(/%40/g, "@")}?subject=${encodeURIComponent(t.assunto)}&body=${encodeURIComponent(t.corpo.replace(/\n/g, "\r\n"))}`;
