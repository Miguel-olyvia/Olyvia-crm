// BMLar Beta: lê os GLB de public/bmg-modelos (só o cabeçalho e o JSON do glTF, sem executar nada) e escreve
// src/components/bms/tresd/modelosGlb.gerado.ts com a caixa nativa, os triângulos e o peso de cada ficheiro.
// Correr: node scripts/bmg-modelos.mjs
//
// Miniaturas estáticas dos modelos de IA (public/bmg-modelos/miniaturas/<id>.webp, 128 px): desenham-se no browser, com o mesmo
// código das miniaturas do jogo (Miniatura.tsx, desenharMiniatura), porque o Node não tem WebGL.
//   1. abrir a bancada local dev-modelos.html?vista=exportar (src/dev-modelos.tsx) e esperar por «feitas: 20»;
//   2. na consola: copy(JSON.stringify(Object.fromEntries(Object.entries(__mini).map(([k, v]) => [k, v.split(",")[1]]))))
//      e colar num ficheiro .json ({ "ia_avac": "<base64>", ... });
//   3. node scripts/bmg-modelos.mjs --miniaturas <esse ficheiro.json>
// Refazer quando mudar um modelo de IA, a luz ou o ângulo das miniaturas.
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const PASTA = join(RAIZ, "public", "bmg-modelos");

// --miniaturas <json>: só escreve as miniaturas e sai
const iMini = process.argv.indexOf("--miniaturas");
if (iMini >= 0) {
  const origem = process.argv[iMini + 1];
  if (!origem) throw new Error("falta o ficheiro .json das miniaturas");
  let dados = JSON.parse(readFileSync(origem, "utf8"));
  if (typeof dados === "string") dados = JSON.parse(dados);
  const pasta = join(PASTA, "miniaturas");
  mkdirSync(pasta, { recursive: true });
  let n = 0;
  for (const [id, b64] of Object.entries(dados)) {
    // o id vira nome de ficheiro: só letras minúsculas, algarismos e _, e tem de ser um modelo de IA
    if (!/^ia_[a-z0-9_]+$/.test(id) || typeof b64 !== "string") throw new Error(`miniatura inválida: ${id}`);
    const buf = Buffer.from(b64, "base64");
    // um WebP começa por RIFF....WEBP
    if (buf.length < 16 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WEBP") throw new Error(`não é WebP: ${id}`);
    writeFileSync(join(pasta, `${id}.webp`), buf);
    n++;
  }
  console.log(`${n} miniaturas escritas em ${relative(RAIZ, pasta)}`);
  process.exit(0);
}
const SAIDA = join(RAIZ, "src", "components", "bms", "tresd", "modelosGlb.gerado.ts");

/** Lê o JSON de um GLB (versão 2). Lança erro se o ficheiro não for um GLB válido. */
function lerJsonGlb(buf) {
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) throw new Error("não é um GLB");
  if (buf.readUInt32LE(4) !== 2) throw new Error("versão de GLB não suportada");
  const total = buf.readUInt32LE(8);
  const tam = buf.readUInt32LE(12);
  const tipo = buf.readUInt32LE(16);
  if (tipo !== 0x4e4f534a || 20 + tam > Math.min(total, buf.length)) throw new Error("bloco JSON inválido");
  return JSON.parse(buf.subarray(20, 20 + tam).toString("utf8"));
}

const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
// Matrizes em coluna (como o glTF): m[col * 4 + linha].
function mult(a, b) {
  const r = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let l = 0; l < 4; l++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + l] * b[c * 4 + k]; r[c * 4 + l] = s; }
  return r;
}
function matrizDoNo(no) {
  if (Array.isArray(no.matrix) && no.matrix.length === 16) return no.matrix.map(Number);
  const [tx, ty, tz] = no.translation ?? [0, 0, 0];
  const [qx, qy, qz, qw] = no.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = no.scale ?? [1, 1, 1];
  const xx = qx * qx, yy = qy * qy, zz = qz * qz, xy = qx * qy, xz = qx * qz, yz = qy * qz, wx = qw * qx, wy = qw * qy, wz = qw * qz;
  return [
    (1 - 2 * (yy + zz)) * sx, 2 * (xy + wz) * sx, 2 * (xz - wy) * sx, 0,
    2 * (xy - wz) * sy, (1 - 2 * (xx + zz)) * sy, 2 * (yz + wx) * sy, 0,
    2 * (xz + wy) * sz, 2 * (yz - wx) * sz, (1 - 2 * (xx + yy)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
const aplicar = (m, [x, y, z]) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];

function analisar(gltf) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let triangulos = 0;
  const nos = gltf.nodes ?? [];
  const cena = (gltf.scenes ?? [])[gltf.scene ?? 0];
  const raizes = cena?.nodes ?? nos.map((_, i) => i);
  const visitados = new Set();
  const visitar = (i, pai) => {
    if (visitados.has(i) || !nos[i]) return; // nada de ciclos
    visitados.add(i);
    const no = nos[i];
    const m = mult(pai, matrizDoNo(no));
    const malha = no.mesh != null ? gltf.meshes?.[no.mesh] : null;
    for (const p of malha?.primitives ?? []) {
      const acc = gltf.accessors?.[p.attributes?.POSITION];
      if (!acc || !acc.min || !acc.max) continue;
      const modo = p.mode ?? 4;
      const n = p.indices != null ? gltf.accessors?.[p.indices]?.count ?? 0 : acc.count;
      if (modo === 4) triangulos += Math.floor(n / 3); else if (modo === 5 || modo === 6) triangulos += Math.max(0, n - 2);
      for (const cx of [acc.min[0], acc.max[0]]) for (const cy of [acc.min[1], acc.max[1]]) for (const cz of [acc.min[2], acc.max[2]]) {
        const v = aplicar(m, [cx, cy, cz]);
        for (let k = 0; k < 3; k++) { if (v[k] < min[k]) min[k] = v[k]; if (v[k] > max[k]) max[k] = v[k]; }
      }
    }
    for (const f of no.children ?? []) visitar(f, m);
  };
  for (const r of raizes) visitar(r, ident());
  if (!Number.isFinite(min[0])) throw new Error("sem geometria");
  const r4 = (v) => Math.round(v * 10000) / 10000;
  return { min: min.map(r4), max: max.map(r4), triangulos };
}

const linhas = [];
for (const sub of readdirSync(PASTA).sort()) {
  const dir = join(PASTA, sub);
  if (!statSync(dir).isDirectory()) continue;
  for (const f of readdirSync(dir).filter((n) => n.toLowerCase().endsWith(".glb")).sort()) {
    const caminho = join(dir, f);
    const buf = readFileSync(caminho);
    try {
      const r = analisar(lerJsonGlb(buf));
      const url = "/" + relative(join(RAIZ, "public"), caminho).split("\\").join("/");
      linhas.push(`  ${JSON.stringify(url)}: { min: [${r.min.join(", ")}], max: [${r.max.join(", ")}], triangulos: ${r.triangulos}, bytes: ${buf.length} },`);
    } catch (e) {
      console.error(`${sub}/${f}: ${e.message}`);
      process.exitCode = 1;
    }
  }
}

const texto = `// GERADO por scripts/bmg-modelos.mjs: não editar à mão. Correr de novo depois de mudar os ficheiros de public/bmg-modelos.
// Por ficheiro: a caixa nativa (já com as transformações dos nós, nas unidades do ficheiro), os triângulos e o peso em bytes.

export interface CaixaGlb { min: readonly [number, number, number]; max: readonly [number, number, number]; triangulos: number; bytes: number }

export const CAIXAS_GLB: Readonly<Record<string, CaixaGlb>> = {
${linhas.join("\n")}
};
`;
writeFileSync(SAIDA, texto);
console.log(`${linhas.length} modelos escritos em ${relative(RAIZ, SAIDA)}`);
