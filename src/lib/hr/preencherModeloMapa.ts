/**
 * Preenche o ficheiro que a contabilidade manda («Mapa para processamento salarial.xlsx») sem lhe mexer na estrutura: só escreve
 * nas células das colunas conhecidas do separador «Variáveis do Mês». Menus, cores, larguras e os outros separadores ficam iguais
 * (por isso não se usa aqui o SheetJS, que ao gravar deita fora os menus e os estilos).
 *
 * Quem já tem o nome escrito no modelo fica na sua linha; os outros vão para as linhas vazias a seguir ao cabeçalho.
 */
import { COLUNAS_DO_MAPA, NOME_DO_SEPARADOR, type LinhaDoMapa } from "./mapaVariaveis";

export type FalhaDoModelo = "nao_abre" | "sem_separador" | "sem_cabecalho";

export class ErroDoModelo extends Error {
  constructor(readonly motivo: FalhaDoModelo) {
    super(motivo);
    this.name = "ErroDoModelo";
  }
}

const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
/** Quantas colunas têm de bater certo para se aceitar uma linha como cabeçalho. */
const COLUNAS_MINIMAS = 10;

const chave = (texto: string): string => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** Só a parte antes do parêntesis: «Isenção de Horário (Sim/Não)» e «Isenção de Horário» são a mesma coluna. */
const chaveCurta = (texto: string): string => chave(texto.replace(/\(.*?\)/g, ""));

const letra = (ref: string): string => ref.replace(/\d+/g, "");
function numeroDaColuna(ref: string): number {
  let n = 0;
  for (const c of letra(ref)) n = n * 26 + (c.charCodeAt(0) - 64);
  return n;
}

const filhos = (el: Element, nome: string): Element[] => Array.from(el.children).filter((c) => c.localName === nome);
const textoDe = (el: Element): string => Array.from(el.getElementsByTagNameNS(NS, "t")).map((t) => t.textContent ?? "").join("");

function textoDaCelula(c: Element, partilhados: readonly string[]): string {
  const tipo = c.getAttribute("t");
  if (tipo === "inlineStr") return textoDe(c);
  const v = filhos(c, "v")[0]?.textContent ?? "";
  return tipo === "s" ? (partilhados[Number(v)] ?? "") : v;
}

/** A que coluna do mapa corresponde cada texto do cabeçalho; as que se repetem sem parêntesis (Ajudas de Custo) decidem-se pelo texto inteiro. */
function colunaDoCabecalho(texto: string): number {
  const inteira = chave(texto);
  if (!inteira) return -1;
  const exata = COLUNAS_DO_MAPA.findIndex((c) => chave(c) === inteira);
  if (exata >= 0) return exata;
  const curta = chaveCurta(texto);
  const iguais = COLUNAS_DO_MAPA.map((c, i) => (chaveCurta(c) === curta ? i : -1)).filter((i) => i >= 0);
  return iguais.length === 1 ? iguais[0] : -1;
}

function escrever(doc: Document, c: Element, valor: string | number): void {
  // Uma fórmula do modelo nunca se substitui.
  if (filhos(c, "f").length > 0) return;
  while (c.firstChild) c.removeChild(c.firstChild);
  c.removeAttribute("t");
  if (typeof valor === "number") {
    const v = doc.createElementNS(NS, "v");
    v.textContent = String(valor);
    c.appendChild(v);
    return;
  }
  if (valor === "") return;
  c.setAttribute("t", "inlineStr");
  const is = doc.createElementNS(NS, "is");
  const t = doc.createElementNS(NS, "t");
  t.setAttribute("xml:space", "preserve");
  t.textContent = valor;
  is.appendChild(t);
  c.appendChild(is);
}

function celulaDa(doc: Document, linha: Element, coluna: string, estilo: string | null): Element {
  const ref = `${coluna}${linha.getAttribute("r")}`;
  const celulas = filhos(linha, "c");
  const existente = celulas.find((c) => c.getAttribute("r") === ref);
  if (existente) return existente;
  const nova = doc.createElementNS(NS, "c");
  nova.setAttribute("r", ref);
  if (estilo) nova.setAttribute("s", estilo);
  linha.insertBefore(nova, celulas.find((c) => numeroDaColuna(c.getAttribute("r") ?? "") > numeroDaColuna(ref)) ?? null);
  return nova;
}

export interface ModeloPreenchido {
  ficheiro: Uint8Array;
  pessoas: number;
  /** Colunas do mapa que o modelo não tem (foi alterado): ficam por preencher e diz-se ao RH. */
  colunasEmFalta: string[];
}

export async function preencherModeloDoMapa(modelo: ArrayBuffer | Uint8Array, linhas: readonly LinhaDoMapa[]): Promise<ModeloPreenchido> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(modelo).catch(() => {
    throw new ErroDoModelo("nao_abre");
  });
  const ler = async (caminho: string): Promise<Document | null> => {
    const texto = await zip.file(caminho)?.async("string");
    return texto === undefined ? null : new DOMParser().parseFromString(texto, "application/xml");
  };

  const livro = await ler("xl/workbook.xml");
  const relacoes = await ler("xl/_rels/workbook.xml.rels");
  if (!livro || !relacoes) throw new ErroDoModelo("nao_abre");
  const separador = Array.from(livro.getElementsByTagNameNS(NS, "sheet")).find((s) => chave(s.getAttribute("name") ?? "") === chave(NOME_DO_SEPARADOR));
  if (!separador) throw new ErroDoModelo("sem_separador");
  const idRel = separador.getAttribute("r:id") ?? separador.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
  const alvo = Array.from(relacoes.getElementsByTagName("Relationship")).find((r) => r.getAttribute("Id") === idRel)?.getAttribute("Target");
  if (!alvo) throw new ErroDoModelo("sem_separador");
  const caminho = alvo.startsWith("/") ? alvo.slice(1) : `xl/${alvo.replace(/^\.\//, "")}`;
  const folha = await ler(caminho);
  const dados = folha?.getElementsByTagNameNS(NS, "sheetData")[0];
  if (!folha || !dados) throw new ErroDoModelo("sem_separador");
  const partilhadosDoc = await ler("xl/sharedStrings.xml");
  const partilhados = partilhadosDoc ? Array.from(partilhadosDoc.getElementsByTagNameNS(NS, "si")).map(textoDe) : [];

  // O cabeçalho: a linha em que mais colunas batem certo.
  let cabecalho: { linha: number; colunas: Map<number, string> } | null = null;
  for (const linha of filhos(dados, "row")) {
    const colunas = new Map<number, string>();
    for (const c of filhos(linha, "c")) {
      const i = colunaDoCabecalho(textoDaCelula(c, partilhados));
      if (i >= 0 && !colunas.has(i)) colunas.set(i, letra(c.getAttribute("r") ?? ""));
    }
    if (colunas.size >= COLUNAS_MINIMAS && colunas.size > (cabecalho?.colunas.size ?? 0)) cabecalho = { linha: Number(linha.getAttribute("r")), colunas };
  }
  const colunaNome = cabecalho?.colunas.get(0);
  if (!cabecalho || !colunaNome) throw new ErroDoModelo("sem_cabecalho");
  const { linha: linhaCabecalho, colunas } = cabecalho;

  const abaixo = filhos(dados, "row").filter((r) => Number(r.getAttribute("r")) > linhaCabecalho);
  const nomeNa = (linha: Element): string => {
    const c = filhos(linha, "c").find((x) => letra(x.getAttribute("r") ?? "") === colunaNome);
    return c ? textoDaCelula(c, partilhados).trim() : "";
  };
  const estilos = new Map<string, string | null>();
  for (const coluna of colunas.values()) {
    const modeloDaColuna = abaixo.flatMap((r) => filhos(r, "c")).find((c) => letra(c.getAttribute("r") ?? "") === coluna && c.hasAttribute("s"));
    estilos.set(coluna, modeloDaColuna?.getAttribute("s") ?? null);
  }

  const porNome = new Map<string, Element>();
  const vazias: Element[] = [];
  for (const linha of abaixo) {
    const nome = nomeNa(linha);
    if (nome) porNome.set(chave(nome), linha);
    else vazias.push(linha);
  }
  let ultima = Math.max(linhaCabecalho, ...abaixo.map((r) => Number(r.getAttribute("r"))));
  const criarLinha = (): Element => {
    const nova = folha.createElementNS(NS, "row");
    ultima += 1;
    nova.setAttribute("r", String(ultima));
    dados.appendChild(nova);
    return nova;
  };

  for (const { valores } of linhas) {
    const linha = porNome.get(chave(String(valores[0]))) ?? vazias.shift() ?? criarLinha();
    for (const [i, coluna] of colunas) escrever(folha, celulaDa(folha, linha, coluna, estilos.get(coluna) ?? null), valores[i]);
  }

  const dimensao = folha.getElementsByTagNameNS(NS, "dimension")[0];
  const intervalo = dimensao?.getAttribute("ref")?.match(/^([A-Z]+\d+):([A-Z]+)(\d+)$/);
  if (dimensao && intervalo && Number(intervalo[3]) < ultima) dimensao.setAttribute("ref", `${intervalo[1]}:${intervalo[2]}${ultima}`);

  let xml = new XMLSerializer().serializeToString(folha);
  if (!xml.startsWith("<?xml")) xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${xml}`;
  zip.file(caminho, xml);
  return {
    ficheiro: await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }),
    pessoas: linhas.length,
    colunasEmFalta: COLUNAS_DO_MAPA.filter((_, i) => !colunas.has(i)),
  };
}
