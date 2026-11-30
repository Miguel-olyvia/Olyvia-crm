#!/usr/bin/env node
/**
 * Controlo de Gestão · gera a linhagem da app (separador «Ligações») a partir da linhagem auditada da maquete.
 *
 * Uso: node scripts/controlo-gestao/preparar-linhagem.cjs <linhagem.json> <snapshot.json da maquete>
 *   linhagem: C:\Olyvia\vault\gestao-geral\v2\linhagem\linhagem.json
 *   snapshot: C:\Olyvia\vault\gestao-geral\v2\dados\snapshot.json (só para garantir que nenhum nome de cliente entra)
 *
 * O que muda em relação à maquete:
 *   - a camada «extração» deixa de ser o retrato (snapshot.json, extra/*.json) e passa a ser o campo da RPC que a app lê em direto
 *     (cg_ler_base, cg_ler_funil, cg_ler_operacao, cg_ler_compras, cg_ler_agentes);
 *   - «Mudelar» nos filtros passa a «organização aberta»;
 *   - os valores «no painel» e «hoje» eram números de 27/11: na app ficam vazios (os números certos são os do ecrã, em direto);
 *   - os estados que não são «ok» vêm da auditoria de 27/11 e ficam marcados como tal na nota.
 * Fontes (tabelas/colunas/funções), derivados, indicadores, ecrãs e arestas ficam iguais.
 */
const fs = require("fs");
const path = require("path");
const [, , linPath, snapPath] = process.argv;
if (!linPath || !snapPath) { console.error("uso: preparar-linhagem.cjs <linhagem.json> <snapshot.json>"); process.exit(1); }
const L = JSON.parse(fs.readFileSync(linPath, "utf8"));
const snap = JSON.parse(fs.readFileSync(snapPath, "utf8"));

const RPC_EXTRA = { "01": "cg_ler_funil", "02": "cg_ler_funil", "03": "cg_ler_funil", "04": "cg_ler_operacao", "05": "cg_ler_operacao", "06": "cg_ler_compras",
  "07": "cg_ler_operacao", "08": "cg_ler_operacao", "09": "cg_ler_operacao", "10": "cg_ler_agentes", "11": "cg_ler_agentes", "12": "cg_ler_operacao" };

const TROCA = [
  // mesmas limpezas do build.cjs da maquete
  [/\(valor_base — SENSÍVEL, não sai\)/g, "(retribuição base — protegida, não sai)"], [/build retira salario_base/g, "build retira a retribuição base"],
  [/fn_cat_custo_hora_salario/g, "fn_cat_custo_hora_* (Catálogo)"], [/\bOrdenado \+ comissões/g, "Vencimento + comissões"], [/\) ordenado; top/g, ") por ordem; top"], [/ ordenados por /g, " por ordem de "],
  // da maquete para a app
  [/extra\/(\d\d)_[a-z_]+\.json/g, (_, k) => `${RPC_EXTRA[k]} → ${k}`],
  [/dados\/extra\/\*\.json/g, "cg_ler_funil / cg_ler_operacao / cg_ler_compras / cg_ler_agentes"],
  [/\bsnapshot\.json\b/g, "cg_ler_base"], [/\bsnapshot\./g, "cg_ler_base → "], [/\bsnapshot\b/g, "cg_ler_base"],
  [/\bgantt\.json\b/g, "cg_ler_base → gantt"], [/\bcomerciais\.json\b/g, "cg_ler_base → q3 (comerciais, montarComerciais)"],
  [/\bbuild\.cjs\b/g, "montarDados.ts"], [/\bbuild:/g, "montarDados:"],
  [/organization_id = Mudelar/g, "organization_id = organização aberta"], [/\bda Mudelar\b/g, "da organização"], [/\bna Mudelar\b/g, "na organização"], [/\bMudelar\b/g, "organização"],
];
const limpa = (v) => (v == null ? null : TROCA.reduce((s, [re, by]) => s.replace(re, by), String(v)));
const CLI = [...new Set(snap.negocios.map((n) => n.cliente).filter((c) => c && c.length > 3))];
const semCli = (v, onde) => { if (v == null) return null; const t = String(v); if (CLI.some((c) => t.includes(c))) { console.warn("linhagem: campo com nome de cliente fica de fora:", onde); return null; } return t; };

const F = ["nome", "modulo", "descricao", "filtros", "formula", "nota"];
const nos = L.nos.map((n) => {
  const o = { id: n.id, camada: n.camada, tipo: n.tipo, ...Object.fromEntries(F.map((k) => [k, semCli(limpa(n[k]), n.id + "." + k)])), valor_painel: null, valor_hoje: null, estado: n.estado,
    sql_verificacao: n.sql_verificacao ? path.basename(n.sql_verificacao) : null };
  if (n.camada === "extracao") o.tipo = "rpc";
  if (n.estado !== "ok") o.nota = `Auditoria de 27/11 (a confirmar em direto): ${o.nota || "sem nota"}`;
  return o;
});
const arestas = L.arestas.map((a) => [a.de, a.para, semCli(limpa(a.como), a.de + "→" + a.para)]);
const txt = JSON.stringify({ nos, arestas });
if (/snapshot|Mudelar|salario|valor_base|SENSIVEL/i.test(txt)) {
  const m = txt.match(/.{0,60}(snapshot|Mudelar|salario|valor_base|SENSIVEL).{0,60}/i);
  throw new Error("linhagem ainda com texto da maquete ou sensível: " + (m && m[0]));
}
const OUT = path.join(__dirname, "../../src/emylia/controloGestao/linhagem.app.json");
fs.writeFileSync(OUT, JSON.stringify({ gerado_de: "vault/gestao-geral/v2/linhagem/linhagem.json (27/11)", nos, arestas }));
console.log("ok", nos.length, "nós", arestas.length, "arestas");
