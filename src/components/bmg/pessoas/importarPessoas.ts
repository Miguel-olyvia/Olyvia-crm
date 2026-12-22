// BMG-Services (CRM → Pessoas, fatia D): as contas puras de «Importar contactos» — ler o CSV (UTF-8 ou ANSI/Windows-1252 do Excel
// PT) ou o Excel (xlsx, já no projeto), adivinhar as colunas pelos cabeçalhos em PT, montar as linhas para bmg_importar_pessoas
// (migração 20270169300000; até 1000 linhas, numa só chamada: o plano da pré-visualização é exato e as repetidas detetam-se no
// ficheiro inteiro), ligar o resultado à linha do ficheiro, e os CSV do modelo e das linhas com erro (sem fórmulas).
import * as XLSX from "xlsx";
import { normalizar } from "./pessoasBmg";

export type CampoImport = "nome" | "email" | "telefone" | "entidade" | "cargo" | "notas" | "edificio" | "papel";
export const CAMPOS_IMPORT: readonly { k: CampoImport; rotulo: string; aliases: readonly string[] }[] = [
  { k: "nome", rotulo: "Nome", aliases: ["nome", "nome completo", "pessoa", "name"] },
  { k: "email", rotulo: "Email", aliases: ["email", "e mail", "correio eletronico", "correio electronico", "mail"] },
  { k: "telefone", rotulo: "Telefone", aliases: ["telefone", "telemovel", "tlm", "tel", "movel", "contacto telefonico", "phone"] },
  { k: "entidade", rotulo: "Entidade", aliases: ["entidade", "empresa", "organizacao", "cliente", "condominio"] },
  { k: "cargo", rotulo: "Cargo", aliases: ["cargo", "funcao", "posicao"] },
  { k: "notas", rotulo: "Notas", aliases: ["notas", "observacoes", "obs", "comentarios", "nota"] },
  { k: "edificio", rotulo: "Edifício", aliases: ["edificio", "predio", "imovel"] },
  { k: "papel", rotulo: "Papel", aliases: ["papel", "papel no edificio", "tipo de contacto"] },
];

/** Cabeçalho comparável: sem acentos, minúsculas, sem pontuação. */
export const normalizarCabecalho = (v: unknown) => normalizar(String(v ?? "")).replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Para cada campo, a coluna cujo cabeçalho é um dos nomes conhecidos (-1 se nenhuma). Cada coluna só serve um campo. Primeiro as
 * correspondências exatas (todos os campos); depois, para o que faltar, por prefixo — só se houver UMA coluna candidata e o
 * cabeçalho não for «Nome do/da…» (ex.: «Nome do condomínio» não é o nome da pessoa).
 */
export function adivinharMapa(cabecalhos: readonly string[]): Record<CampoImport, number> {
  const norm = cabecalhos.map(normalizarCabecalho);
  const usadas = new Set<number>();
  const mapa = Object.fromEntries(CAMPOS_IMPORT.map((c) => [c.k, -1])) as Record<CampoImport, number>;
  for (const c of CAMPOS_IMPORT) {
    const i = norm.findIndex((h, j) => !usadas.has(j) && c.aliases.includes(h));
    if (i >= 0) { mapa[c.k] = i; usadas.add(i); }
  }
  for (const c of CAMPOS_IMPORT) {
    if (mapa[c.k] >= 0) continue;
    const cand = norm.flatMap((h, j) =>
      !usadas.has(j) && !/^nome d(o|a|os|as) /.test(h) && c.aliases.some((a) => a.length > 3 && h.startsWith(`${a} `)) ? [j] : []);
    if (cand.length === 1) { mapa[c.k] = cand[0]!; usadas.add(cand[0]!); }
  }
  return mapa;
}

/** O papel escrito no ficheiro (PT, com ou sem acentos/feminino) → a chave da base; desconhecido segue como veio (o servidor dá erro). */
export function papelDoTexto(t: string): string {
  const n = normalizar(t);
  if (!n) return "";
  if (/^decis/.test(n)) return "decisor";
  if (/^administr/.test(n)) return "administrador";
  if (/^gest/.test(n)) return "gestor";
  if (/^condomin/.test(n)) return "condomino";
  if (/^(porteir|portaria|concierge)/.test(n)) return "porteiro";
  if (/^contact/.test(n)) return "contacto";
  return n;
}

/* ------------------------------------------------------------------ ler o ficheiro ------------------------------------------------------------------ */

const SEPARADORES = [";", ",", "\t"] as const;
/** O separador do CSV pela primeira linha (fora de aspas): «;» do Excel PT, «,» ou tabulação. */
export function separadorCsv(texto: string): string {
  const conta: Record<string, number> = { ";": 0, ",": 0, "\t": 0 };
  let aspas = false;
  for (const ch of texto) {
    if (ch === '"') { aspas = !aspas; continue; }
    if (aspas) continue;
    if (ch === "\n") break;
    if (ch in conta) conta[ch] += 1;
  }
  return SEPARADORES.reduce((m, s) => (conta[s]! > conta[m]! ? s : m), ";" as string);
}

/**
 * O cabeçalho e as linhas com algum valor, cada uma com o número da linha NO FICHEIRO (`numeros[i]` é a de `linhas[i]`): no Excel,
 * a linha da folha (conta com o início de !ref e com as linhas vazias); no CSV, a linha física onde o registo começa (conta com
 * as quebras de linha dentro de aspas).
 */
export interface Matriz { cabecalhos: string[]; linhas: string[][]; numeros: number[] }

const vazia = (l: readonly string[]) => l.every((v) => v === "");
function montar(registos: readonly { n: number; v: string[] }[]): Matriz {
  const i0 = registos.findIndex((r) => !vazia(r.v));
  if (i0 < 0) return { cabecalhos: [], linhas: [], numeros: [] };
  const dados = registos.slice(i0 + 1).filter((r) => !vazia(r.v));
  return { cabecalhos: registos[i0]!.v, linhas: dados.map((r) => r.v), numeros: dados.map((r) => r.n) };
}

/** A 1.ª folha do Excel. Números como o valor (String(v)), não o texto formatado — senão 351912345678 chegava como «3,51912E+11». */
export function matrizDeFolha(wb: XLSX.WorkBook): Matriz {
  const folha = wb.Sheets[wb.SheetNames[0] ?? ""];
  if (!folha?.["!ref"]) return { cabecalhos: [], linhas: [], numeros: [] };
  const g = XLSX.utils.decode_range(folha["!ref"]);
  const registos: { n: number; v: string[] }[] = [];
  for (let r = g.s.r; r <= g.e.r; r += 1) {
    const v: string[] = [];
    for (let c = g.s.c; c <= g.e.c; c += 1) {
      const cel = folha[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
      let t = "";
      if (cel && cel.v != null) {
        const data = cel.t === "d" || (cel.t === "n" && typeof cel.z === "string" && XLSX.SSF.is_date(cel.z));
        t = cel.t === "n" && !data ? String(cel.v) : String(cel.w ?? cel.v);
      }
      v.push(t.trim());
    }
    registos.push({ n: r + 1, v });
  }
  return montar(registos);
}

/** Lê o texto de um CSV (tudo texto: telefones com zeros à frente não se perdem). Aspas com o separador ou quebras lá dentro. */
export function lerCsv(texto: string): Matriz {
  const src = texto.replace(/^\uFEFF/, "");
  const sep = separadorCsv(src);
  const registos: { n: number; v: string[] }[] = [];
  let linha = 1, inicio = 1, campo = "", campos: string[] = [], aspas = false;
  const fecharRegisto = () => { campos.push(campo.trim()); registos.push({ n: inicio, v: campos }); campos = []; campo = ""; };
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i]!;
    if (aspas) {
      if (ch === '"') {
        if (src[i + 1] === '"') { campo += '"'; i += 1; } else aspas = false;
      } else {
        if (ch === "\n") linha += 1;
        campo += ch;
      }
      continue;
    }
    if (ch === '"') aspas = true;
    else if (ch === sep) { campos.push(campo.trim()); campo = ""; }
    else if (ch === "\r") { /* CRLF: o \n trata */ }
    else if (ch === "\n") { fecharRegisto(); linha += 1; inicio = linha; }
    else campo += ch;
  }
  if (campo !== "" || campos.length) fecharRegisto();
  return montar(registos);
}

/** Os bytes de um CSV → texto: UTF-8 (estrito); se não for UTF-8 válido, Windows-1252 (o «CSV» do Excel em PT grava ANSI). */
export function decodificarCsv(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const lerBytes = (f: File): Promise<ArrayBuffer> =>
  new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as ArrayBuffer);
    r.onerror = () => falha(r.error ?? new Error("Não foi possível ler o ficheiro."));
    r.readAsArrayBuffer(f);
  });

/** CSV ou Excel (.xlsx/.xls) → a matriz da primeira folha. */
export async function lerFicheiro(f: File): Promise<Matriz> {
  if (/\.(csv|txt)$/i.test(f.name) || f.type === "text/csv") return lerCsv(decodificarCsv(await lerBytes(f)));
  if (/\.xlsx?$/i.test(f.name)) return matrizDeFolha(XLSX.read(await lerBytes(f), { type: "array" }));
  throw new Error("Escolha um ficheiro CSV ou Excel (.xlsx).");
}

/* ------------------------------------------------------------------ linhas e lotes ------------------------------------------------------------------ */

export type LinhaImport = Partial<Record<CampoImport, string>>;
/** Uma linha a enviar, com o número dela no ficheiro (Matriz.numeros). */
export interface LinhaFicheiro { noFicheiro: number; dados: LinhaImport }

export function linhasDaMatriz(m: Matriz, mapa: Record<CampoImport, number>): LinhaFicheiro[] {
  return m.linhas.map((l, i) => {
    const dados: LinhaImport = {};
    for (const c of CAMPOS_IMPORT) {
      const j = mapa[c.k];
      const v = j >= 0 ? (l[j] ?? "").trim() : "";
      if (v) dados[c.k] = c.k === "papel" ? papelDoTexto(v) : v;
    }
    return { noFicheiro: m.numeros[i] ?? i + 2, dados };
  });
}

/** Linhas por ficheiro: o máximo que bmg_importar_pessoas aceita numa chamada (uma só chamada → uma só transação). */
export const MAX_LINHAS = 1000;
/** O motivo sem o código «BMGnnn: » à frente (como mensagemBmg). */
export const semCodigo = (t: string | undefined) => (t ? t.replace(/^BMG\d{3}:\s*/, "") : t);

export type AcaoImport = "criar" | "juntar" | "ignorar" | "erro";
export interface LinhaResultado { linha: number; acao: AcaoImport; contacto_id?: string; edificio_id?: string; motivo?: string; aviso?: string }
export interface ResultadoImport {
  simulado: boolean;
  total: number;
  criar: number;
  juntar: number;
  ignorar: number;
  erros: number;
  avisos: number;
  linhas: LinhaResultado[];
}
/** Uma linha do resultado já com a linha do ficheiro e os dados enviados. */
export interface LinhaPlano extends LinhaResultado { noFicheiro: number; dados: LinhaImport }
export interface Plano { total: number; criar: number; juntar: number; ignorar: number; erros: number; avisos: number; linhas: LinhaPlano[] }

/** Liga o resultado (linha 1-based do que se enviou) às linhas do ficheiro. */
export function planoDe(linhas: readonly LinhaFicheiro[], r: ResultadoImport): Plano {
  return {
    total: r.total, criar: r.criar, juntar: r.juntar, ignorar: r.ignorar, erros: r.erros, avisos: r.avisos,
    linhas: (r.linhas ?? []).map((l) => {
      const orig = linhas[l.linha - 1];
      return { ...l, motivo: semCodigo(l.motivo), noFicheiro: orig?.noFicheiro ?? l.linha, dados: orig?.dados ?? {} };
    }),
  };
}

/* ------------------------------------------------------------------ CSV para descarregar ------------------------------------------------------------------ */

const celula = (v: string) => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** Sem injeção de fórmulas: o que começa por = + - @ tabulação ou CR fica com «'» à frente (o Excel mostra-o como texto). */
export const semFormula = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const linhaCsv = (vs: readonly string[]) => vs.map(celula).join(";");

/** O modelo: os cabeçalhos que o importador reconhece e um exemplo. «;» e BOM para o Excel em PT abrir bem. */
export function csvModelo(): string {
  return `\uFEFF${[
    linhaCsv(CAMPOS_IMPORT.map((c) => c.rotulo)),
    linhaCsv(["Ana Silva", "ana.silva@exemplo.pt", "912 345 678", "Condomínio Castilho 39", "Administradora", "Prefere email", "Edifício Castilho 39", "Administrador"]),
  ].join("\r\n")}\r\n`;
}

/** As linhas com erro, com os dados como foram lidos e o motivo (para corrigir e voltar a importar). */
export function csvErros(linhas: readonly LinhaPlano[]): string {
  const erros = linhas.filter((l) => l.acao === "erro");
  return `\uFEFF${[
    linhaCsv(["Linha", ...CAMPOS_IMPORT.map((c) => c.rotulo), "Motivo"]),
    ...erros.map((l) => linhaCsv([String(l.noFicheiro), ...[...CAMPOS_IMPORT.map((c) => l.dados[c.k] ?? ""), l.motivo ?? ""].map(semFormula)])),
  ].join("\r\n")}\r\n`;
}

/** Descarrega um texto como ficheiro (CSV). */
export function descarregar(nome: string, texto: string) {
  const url = URL.createObjectURL(new Blob([texto], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
