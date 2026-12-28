// O que cada fornecedor faz e quem se chama primeiro (28/12/2026, migração 20270171500000). Regras puras, com testes.
// Escreve-se o problema («bomba», «chave partida», «ratos») e aparece quem o resolve: cada área traz as palavras com que as pessoas a pedem.
import { normalizar } from "../tarefas/regrasTarefas";
import type { Fornecedor } from "./regrasFornecedores";

export interface AreaFornecedor { id: string; nome: string; palavras: string }
export const AREAS: readonly AreaFornecedor[] = [
  { id: "avac", nome: "Ar condicionado e frio", palavras: "avac climatizacao aquecimento calor ventilacao vrv chiller split filtros caldeira frigorifico" },
  { id: "eletricidade", nome: "Eletricidade", palavras: "eletricista electricidade luz luzes lampada iluminacao quadro disjuntor tomada curto-circuito cabos projetor" },
  { id: "canalizacao", nome: "Canalização", palavras: "canalizador agua fuga inundacao infiltracao cano torneira sanita autoclismo esgoto entupido entupimento desentupir ralo" },
  { id: "bombas", nome: "Bombas e geradores", palavras: "bomba gerador hidropressora pressao gasoleo autonomia grupo" },
  { id: "incendio", nome: "Segurança contra incêndio", palavras: "extintor extintores carretel fogo sadi sadco scie detetor boca sprinkler sinaletica" },
  { id: "gas", nome: "Gás", palavras: "cheiro inspecao caldeira" },
  { id: "portas", nome: "Portas e portões", palavras: "porta portao automatico automatismo motor garagem grade cais nivelador corta-fogo cancela" },
  { id: "chaves", nome: "Fechaduras e chaves", palavras: "chave fechadura chaveiro cofre trinco testa puxador cilindro" },
  { id: "obras", nome: "Obras e pinturas", palavras: "pintura pintor pedreiro parede teto pladur reparacao remodelacao construcao chao azulejo" },
  { id: "fachadas", nome: "Fachadas e coberturas", palavras: "fachada cobertura telhado impermeabilizacao humidade infiltracao altura caleira" },
  { id: "serralharia", nome: "Serralharia e vidros", palavras: "serralheiro ferro aluminio vidro janela caixilho estore corrimao" },
  { id: "cctv", nome: "Câmaras e alarmes", palavras: "cctv camara videovigilancia intercomunicador alarme campainha porteiro intrusao acessos" },
  { id: "vigilancia", nome: "Vigilância e portaria", palavras: "vigilante seguranca portaria rececao porteiro ronda" },
  { id: "limpeza", nome: "Limpeza", palavras: "limpar estofos cadeiras sofa alcatifa lixo contentor vidros" },
  { id: "higiene", nome: "Consumíveis de higiene", palavras: "papel sabonete detergente contentores higienicos toalhetes dispensador produtos" },
  { id: "maquinas", nome: "Máquinas de limpeza", palavras: "aspirador lavadora autolavadora rotativa" },
  { id: "pragas", nome: "Pragas", palavras: "rato ratos barata baratas desinfestacao desratizacao formiga pombo percevejo insetos" },
  { id: "verdes", nome: "Jardins e plantas", palavras: "jardim jardineiro relva rega planta arvore poda" },
  { id: "piscinas", nome: "Piscinas", palavras: "piscina cloro" },
  { id: "inspecoes", nome: "Inspeções e engenharia", palavras: "inspecao relatorio engenheiro patologia projeto caderno encargos vistoria" },
  { id: "materiais", nome: "Ferragens e ferramentas", palavras: "ferragem ferramenta parafuso cola bricolage bucha drogaria" },
  { id: "fardas", nome: "Fardas e brindes", palavras: "farda roupa polo tshirt colete epi botas brinde vestuario" },
  { id: "copa", nome: "Café e água", palavras: "cafe agua bebedouro garrafao copo copos copa maquina" },
  { id: "outro", nome: "Outros", palavras: "" },
];
export const nomeDaArea = (id: string): string => AREAS.find((a) => a.id === id)?.nome ?? id;
export const EMPRESAS_GRUPO = ["BMGest", "BM24", "BMClean", "BMConcierge"] as const;
/** As áreas e as empresas ficam sempre pela ordem do catálogo, para não mudarem de sítio ao gravar. */
export const porOrdem = (l: readonly string[], catalogo: readonly string[]): string[] => [...catalogo.filter((x) => l.includes(x)), ...l.filter((x) => !catalogo.includes(x))];
export const IDS_AREAS = AREAS.map((a) => a.id);

const VAZIAS = new Set("com para por que quem uma uns umas dos das nao preciso precisa chamo chamar meu minha esta foi tem ver nos nas".split(" "));
/** O singular, para «portões» encontrar «portão» e «extintores» encontrar «extintor». */
const radical = (p: string) => (p.length > 4 ? p.replace(/oes$/, "ao").replace(/ns$/, "m").replace(/([ae])is$/, "$1l").replace(/([rzl])es$/, "$1").replace(/s$/, "") : p);
const palavrasDe = (t: string) => normalizar(t).split(/[^a-z0-9]+/).filter(Boolean);
export const palavrasDaProcura = (t: string): string[] => [...new Set(palavrasDe(t).filter((p) => p.length >= 3 && !VAZIAS.has(p)).map(radical))];
const comeca = (palheiro: readonly string[], p: string) => palheiro.some((x) => x.startsWith(p));

/** As áreas de que se está a falar: «a bomba não arranca» → bombas. */
export const areasDaProcura = (t: string): string[] => {
  const ps = palavrasDaProcura(t);
  return AREAS.filter((a) => { const h = palavrasDe(`${a.nome} ${a.palavras}`); return ps.some((p) => comeca(h, p)); }).map((a) => a.id);
};

/** Quem responde à procura. Uma palavra que não diz nada a ninguém («avariada») não esconde os outros; se nenhuma disser, não há ninguém. */
export function procurarFornecedores<T extends Fornecedor>(l: readonly T[], texto: string, mais: (f: T) => string = () => ""): T[] {
  const ps = palavrasDaProcura(texto);
  if (!ps.length) return palavrasDe(texto).some((p) => p.length >= 3) ? [] : [...l];
  const palheiros = l.map((f) => palavrasDe([f.nome, f.zona, f.descricao, f.contacto_nome, f.nif, mais(f), ...f.areas.map((a) => { const x = AREAS.find((y) => y.id === a); return x ? `${x.nome} ${x.palavras}` : a; })].filter(Boolean).join(" ")));
  const uteis = ps.filter((p) => palheiros.some((h) => comeca(h, p)));
  return uteis.length ? l.filter((_f, i) => uteis.every((p) => comeca(palheiros[i]!, p))) : [];
}

const UM_ANO = 366 * 864e5;
/** Trabalha connosco: teve movimento no último ano. Os outros estão na lista para quando for preciso. */
export const trabalhaConnosco = (f: Pick<Fornecedor, "ultimo_movimento_em">, agora = new Date()): boolean => !!f.ultimo_movimento_em && agora.getTime() - Date.parse(`${f.ultimo_movimento_em}T12:00:00Z`) <= UM_ANO;

/** Quem se chama primeiro nestas áreas: a 1.ª escolha, depois quem faz o serviço, quem tem trabalhado connosco e quem tem contacto. */
export function ordenarParaChamar<T extends Fornecedor>(l: readonly T[], areas: readonly string[], agora = new Date()): T[] {
  const v = (f: T) => [ePrimeiro(f, areas) ? 0 : 1, f.tipo === "subcontratado" ? 0 : 1, trabalhaConnosco(f, agora) ? 0 : 1, f.telefone || f.email ? 0 : 1];
  return [...l].sort((a, b) => { const x = v(a), y = v(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!; return (b.ultimo_movimento_em ?? "").localeCompare(a.ultimo_movimento_em ?? "") || a.nome.localeCompare(b.nome, "pt"); });
}
export const ePrimeiro = (f: Pick<Fornecedor, "primeira_escolha">, areas: readonly string[]): boolean => areas.some((a) => f.primeira_escolha.includes(a));

/** Se este não puder ir: outros da mesma área, que se possam contactar. */
export const alternativas = <T extends Fornecedor>(f: T, l: readonly T[], agora = new Date()): T[] =>
  ordenarParaChamar(l.filter((x) => x.id !== f.id && x.tipo === f.tipo && (x.telefone || x.email) && x.areas.some((a) => a !== "outro" && f.areas.includes(a))), f.areas, agora).slice(0, 3);

/** O que muda ao escolher (ou deixar de escolher) quem se chama primeiro numa área: só há um por área. */
export function mudarPrimeiro(l: readonly Pick<Fornecedor, "id" | "primeira_escolha">[], id: string, area: string, sim: boolean): { id: string; primeira_escolha: string[] }[] {
  return l.flatMap((f) => {
    const tem = f.primeira_escolha.includes(area), quer = f.id === id && sim;
    if (tem === quer) return [];
    return [{ id: f.id, primeira_escolha: quer ? porOrdem([...f.primeira_escolha, area], IDS_AREAS) : f.primeira_escolha.filter((a) => a !== area) }];
  }).sort((a) => (a.id === id ? -1 : 1));
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const mesEAno = (d: string): string => `${MESES[Number(d.slice(5, 7)) - 1] ?? ""} de ${d.slice(0, 4)}`;
/** Os documentos de cada ano, sem saltar anos, até ao ano de hoje (no máximo cinco). */
export function anosDeMovimento(m: Record<string, number>, ano: number): { ano: number; n: number }[] {
  const anos = Object.keys(m).map(Number).filter((a) => a > 2000 && a <= ano && (m[String(a)] ?? 0) > 0);
  if (!anos.length) return [];
  const de = Math.max(Math.min(...anos), ano - 4);
  return Array.from({ length: ano - de + 1 }, (_x, i) => ({ ano: de + i, n: Number(m[String(de + i)] ?? 0) }));
}
