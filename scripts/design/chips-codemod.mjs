// Chips sem contorno (Rúben aprovou a 14/12/2026): um chip neutro (redondo, com hover, contorno neutro)
// passa a fundo suave sem contorno. Os estados com cor (escolhido, aviso) ficam como estão.
// Uso: node scripts/design/chips-codemod.mjs [--seco] <raiz> <ficheiros|pastas>...
// Idempotente. Ver DESIGN.md.
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const seco = args[0] === "--seco";
if (seco) args.shift();
const [raiz, ...alvos] = args;

const NEUTRO = /(?<![\w:-])border-(input|border|gray-200|gray-300|slate-200|slate-300|zinc-200|zinc-300)(?![\w/-])/;
const CAMPO = /<(input|textarea|Input|Textarea|select|SelectTrigger)\b|placeholder=/;
const STR = /"[^"\n]*"|`[^`\n]*`|'[^'\n]*'/g;

function trocar(s) {
  const q = s[0];
  let c = s.slice(1, -1);
  if (!NEUTRO.test(c) || !/(^|\s)hover:/.test(c)) return s;
  c = c.replace(new RegExp(NEUTRO.source, "g"), "border-transparent");
  c = c.replace(/(?<![\w:-])hover:border-[^\s]+/g, "");
  c = c.replace(/(?<![\w:-])hover:bg-(muted|accent|card|background|secondary)(\/[\d.]+)?(?![\w-])/g, "hover:bg-botao-suave-hover");
  c = c.replace(/(?<![\w:-])hover:bg-primary\/(5|\[0\.0[3-6]\])(?![\w-])/g, "hover:bg-botao-suave-hover");
  c = c.replace(/(?<![\w:-])bg-(card|background|white)(?![\w/-])/g, "bg-botao-suave");
  if (!/(?<![\w:-])bg-botao-suave(?![\w-])/.test(c) && !/(?<![\w:-])bg-[a-z]/.test(c)) c += " bg-botao-suave";
  if (!/hover:bg-botao-suave-hover/.test(c) && !/(?<![\w-])hover:bg-/.test(c)) c += " hover:bg-botao-suave-hover";
  c = c.replace(/\s{2,}/g, " ").replace(/^\s+|\s+$/g, (m) => (m.includes("\n") ? m : ""));
  return q + c + q;
}

function ficheiros(p) {
  const st = fs.statSync(p);
  if (st.isDirectory()) return fs.readdirSync(p).flatMap((f) => (f === "node_modules" ? [] : ficheiros(path.join(p, f))));
  return /\.tsx$/.test(p) && !/\.test\./.test(p) ? [p] : [];
}

let total = 0, nf = 0;
for (const alvo of alvos) for (const f of ficheiros(path.resolve(raiz, alvo))) {
  const L = fs.readFileSync(f, "utf8").split("\n");
  let n = 0;
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    if (CAMPO.test(l)) continue;
    const perto = L.slice(Math.max(0, i - 3), i + 1).join("\n");
    if (!/rounded-full/.test(perto)) continue;
    const novo = l.replace(STR, (s) => trocar(s));
    if (novo !== l) {
      n++;
      if (seco) console.log(`${path.relative(raiz, f)}:${i + 1}\n  - ${l.trim().slice(0, 200)}\n  + ${novo.trim().slice(0, 200)}`);
      L[i] = novo;
    }
  }
  if (n) { total += n; nf++; if (!seco) fs.writeFileSync(f, L.join("\n")); }
}
console.log(`TOTAL ${total} em ${nf} ficheiros${seco ? " (seco)" : ""}`);
