// Codemod da regra dos cartões (14/12): troca o contorno neutro das secções por `cartao` (fundo + sombra leve).
// Uso: node cartoes-codemod.mjs <raiz-do-repo> [--dry] [ficheiros ou pastas...]
// Idempotente: pode correr outra vez depois de um rebase.
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const raiz = args[0];
const dry = args.includes("--dry");
const alvos = args.slice(1).filter((a) => a !== "--dry");

const ROUNDED = new Set(["rounded-lg", "rounded-xl", "rounded-2xl", "rounded-3xl"]);
const NEUTRO_BORDA = /^(dark:)?border-(border(\/\d+)?|muted(\/\d+)?|black\/\d+|white\/\d+|foreground\/\d+|(gray|slate|zinc|neutral|stone)-(50|100|200|300|700|800|900)(\/\d+)?)$/;
const NEUTRO_BG = /^(dark:)?bg-(card(\/\d+)?|white(\/\d+)?|background(\/\d+)?|(gray|slate|zinc|neutral)-(800|900|950)(\/\d+)?)$/;
const SOMBRA = /^(shadow|shadow-sm|shadow-none|shadow-\[var\(--shadow-sm\)\]|shadow-\[var\(--shadow-md\)\]|shadow-cartao)$/;
const INTERATIVO = /^(hover:|focus|active:|group-hover:|peer|cursor-|object-|placeholder:|file:|disabled:|enabled:|has-\[|aria-|data-\[|open:|checked:)/;
const PROIBIDO = new Set(["border-input", "border-dashed", "border-dotted", "border-2", "border-4", "border-[1.5px]", "border-[2px]", "bg-transparent", "sr-only", "inline-flex"]);
const COR_BORDA = /\bborder-(primary|accent|secondary|destructive|success|warning|info|red|rose|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|ring|sidebar)\b/;
const TAG_CONTROLO = /<(button|Button|input|textarea|select|Select\w*|a|Link|NavLink|label|summary|img|video|iframe|canvas|Toggle\w*|Radio\w*|Checkbox|Switch|Badge|Input|Textarea)\b/;

function transformaTokens(tokens, contexto) {
  if (!tokens.includes("border")) return null;
  if (!tokens.some((t) => ROUNDED.has(t))) return null;
  if (tokens.includes("cartao")) return null;
  for (const t of tokens) {
    if (PROIBIDO.has(t) || INTERATIVO.test(t)) return null;
    if (/^(dark:)?border-/.test(t) && !NEUTRO_BORDA.test(t) && !/^border-[tblrxy](-|$)/.test(t) && t !== "border-0") return null;
    if (/^(dark:)?bg-/.test(t) && !NEUTRO_BG.test(t) && !/^bg-(muted|secondary)(\/\d+|\/\[[\d.]+\])?$/.test(t)) return null;
    if (/^h-(8|9|10|11|12)$/.test(t) && tokens.some((x) => /^px-/.test(x)) && !tokens.some((x) => /^p-|^py-/.test(x))) return null; // aspeto de botão
  }
  if (COR_BORDA.test(contexto)) return null; // o contorno muda de cor por estado (escolhido, alerta): fica
  if (TAG_CONTROLO.test(contexto.linhaTag)) return null;
  const saida = [];
  for (const t of tokens) {
    if (t === "border") { saida.push("cartao"); continue; }
    if (NEUTRO_BORDA.test(t) || NEUTRO_BG.test(t) || SOMBRA.test(t)) continue;
    saida.push(t);
  }
  return saida;
}

function processaTexto(texto) {
  const linhas = texto.split("\n");
  let mudou = 0;
  const novas = linhas.map((linha, i) => {
    if (!/\bborder\b/.test(linha) || !/rounded-(lg|xl|2xl|3xl)/.test(linha)) return linha;
    const ant = (linhas[i - 1] ?? "").trim();
    const tagAnterior = /^<[A-Za-z][\w.]*$|^<[A-Za-z][\w.]*\s[^>]*$/.test(ant) ? ant : "";
    const ctxCor = [linhas[i - 1] ?? "", linha, linhas[i + 1] ?? "", linhas[i + 2] ?? "", linhas[i + 3] ?? ""].join(" "); // cn() em várias linhas: o estado vem logo a seguir
    // tag na própria linha, antes do primeiro className
    const antesClasse = linha.split(/className=|cn\(|clsx\(/)[0];
    return linha.replace(/(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g, (todo, aspa, corpo) => {
      if (aspa === "`" && corpo.includes("${")) {
        // só as partes fixas do template
        const partes = corpo.split(/(\$\{[^}]*\})/);
        const fixos = partes.filter((p) => !p.startsWith("${")).join(" ").split(/\s+/).filter(Boolean);
        const contexto = Object.assign(String(ctxCor.replace(todo, "")), { linhaTag: tagAnterior + " " + antesClasse });
        const r = transformaTokens(fixos, contexto);
        if (!r) return todo;
        const novo = partes.map((p) => {
          if (p.startsWith("${")) return p;
          return p.split(/(\s+)/).map((t) => {
            if (!t.trim()) return t;
            if (t === "border") return "cartao";
            if (NEUTRO_BORDA.test(t) || NEUTRO_BG.test(t) || SOMBRA.test(t)) return "";
            return t;
          }).join("").replace(/ {2,}/g, " ");
        }).join("");
        mudou++;
        return aspa + novo + aspa;
      }
      const tokens = corpo.split(/\s+/).filter(Boolean);
      const contexto = Object.assign(String(ctxCor.replace(todo, "")), { linhaTag: tagAnterior + " " + antesClasse });
      const r = transformaTokens(tokens, contexto);
      if (!r) return todo;
      mudou++;
      const lead = corpo.match(/^\s*/)[0], trail = corpo.match(/\s*$/)[0];
      return aspa + lead + r.join(" ") + trail + aspa;
    });
  });
  return { texto: novas.join("\n"), mudou };
}

const SALTA = /(\.test\.|\.spec\.|[\\/]ui[\\/](?!card\.tsx)|PDF|Pdf|html-baseline|[\\/]email|Email|Imprimir|imprimir|[\\/]print|__tests__)/;

function* ficheiros(p) {
  const st = fs.statSync(p);
  if (st.isDirectory()) {
    for (const n of fs.readdirSync(p)) yield* ficheiros(path.join(p, n));
  } else if (/\.(tsx|ts)$/.test(p) && !SALTA.test(p)) yield p;
}

let total = 0, nFich = 0;
const lista = alvos.length ? alvos : ["src"];
for (const a of lista) {
  for (const f of ficheiros(path.join(raiz, a))) {
    const orig = fs.readFileSync(f, "utf8");
    const { texto, mudou } = processaTexto(orig);
    if (mudou) {
      total += mudou; nFich++;
      if (!dry) fs.writeFileSync(f, texto, "utf8");
      console.log(`${mudou}\t${path.relative(raiz, f)}`);
    }
  }
}
console.log(`TOTAL ${total} em ${nFich} ficheiros${dry ? " (simulação)" : ""}`);
