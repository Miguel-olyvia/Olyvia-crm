#!/usr/bin/env node
/**
 * Controlo de Gestão · gera o módulo da app a partir da maquete aprovada (congelada).
 *
 * Uso: node scripts/controlo-gestao/preparar-maquete.cjs <template.html> [sha256 esperado]
 *   template: C:\Olyvia\vault\gestao-geral\v2\maquetes\template-v2i-congelado.html
 *
 * Gera em src/emylia/controloGestao/maquete/:
 *   - maquete.css  — o CSS da maquete, todo dentro de `.cg-root` (não toca no resto da app)
 *   - maquete.js   — `MARKUP` + `arrancarMaquete(D, raiz, opts)`: o código da maquete, igual, dentro de uma função
 *
 * Só se fazem trocas mecânicas e listadas aqui (TROCAS). Cada troca tem de acontecer o número exato de vezes,
 * senão o script falha: assim, se o template mudar, ninguém fica com uma troca a meio.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const postcss = require("postcss");

const [, , tplPath, shaEsperado] = process.argv;
if (!tplPath) { console.error("uso: preparar-maquete.cjs <template.html> [sha256]"); process.exit(1); }
const tpl = fs.readFileSync(tplPath, "utf8").replace(/\r\n/g, "\n"); // o template no vault tem CRLF; o gerado fica com LF (como no repositório)
const sha = crypto.createHash("sha256").update(fs.readFileSync(tplPath)).digest("hex");
if (shaEsperado && sha !== shaEsperado) throw new Error(`template diferente do congelado: ${sha}`);

const OUT = path.join(__dirname, "../../src/emylia/controloGestao/maquete");
fs.mkdirSync(OUT, { recursive: true });

/* ------------------------------------------------------------- partes */
const i1 = tpl.indexOf("<style>"), i2 = tpl.indexOf("</style>");
const j1 = tpl.indexOf("<script>"), j2 = tpl.lastIndexOf("</script>");
if (i1 < 0 || i2 < 0 || j1 < 0 || j2 < 0 || !(i2 < j1)) throw new Error("estrutura do template inesperada");
const css = tpl.slice(i1 + 7, i2);
let markup = tpl.slice(i2 + 8, j1).trim();
let js = tpl.slice(j1 + 8, j2);

/* ------------------------------------------------------------- CSS dentro de .cg-root */
const R = ".cg-root";
const escopo = (sel) => {
  const s = sel.trim();
  if (s.startsWith(":root")) return R + s.slice(5);
  const m = s.match(/^(html|body)(?=$|[\s.:[>#~+])/);
  if (m) return R + s.slice(m[1].length);
  if (s.startsWith("[data-theme")) return R + s;
  return `${R} ${s}`;
};
const scoped = postcss([{
  postcssPlugin: "cg-escopo",
  Rule(rule) {
    if (rule.parent && rule.parent.type === "atrule" && /keyframes$/i.test(rule.parent.name)) return;
    if (rule.__cg) return;
    rule.selectors = rule.selectors.map(escopo);
    rule.__cg = true;
  },
}]).process(css, { from: undefined }).css;

// Ajustes de encaixe na app (o menu e a empresa ativa já são os da app; o tema vem da app).
const ENCAIXE = `
/* ---- encaixe na app (gerado por preparar-maquete.cjs) ---- */
.cg-root .rail, .cg-root .mlogo, .cg-root .top .org, .cg-root #themeBtn { display: none !important; }
.cg-root .top, .cg-root .main { margin-left: 0 !important; }
/* a barra de cima do artefacto (pesquisa, nomes ocultos, sino, avatar) sai: a app já tem a sua */
.cg-root .top { display: none !important; }
.cg-root .lg-lw .lg-pn { top: 16px !important; }
`;
fs.writeFileSync(path.join(OUT, "maquete.css"), `/* GERADO por scripts/controlo-gestao/preparar-maquete.cjs a partir do template ${sha.slice(0, 12)} — não editar à mão. */\n${scoped}\n${ENCAIXE}`);

/* ------------------------------------------------------------- PROC_CONTA: sai para o topo do módulo (exportado para os testes)
   As regras do processo são puras (só leem D): o bloco marcado sai de dentro de arrancarMaquete e fica no topo de maquete.js,
   exportado; o código da maquete continua a vê-lo pelo mesmo nome. */
const P0 = "/* PROC_CONTA:inicio */", P1 = "/* PROC_CONTA:fim */";
if (js.split(P0).length !== 2 || js.split(P1).length !== 2) throw new Error("esperava um só bloco PROC_CONTA no template");
const procConta = js.slice(js.indexOf(P0), js.indexOf(P1) + P1.length);
if (!/^\/\* PROC_CONTA:inicio \*\/\s*const PROC_CONTA = \(\(\) => \{/.test(procConta)) throw new Error("bloco PROC_CONTA inesperado");
js = js.replace(procConta, "/* PROC_CONTA: no topo do módulo (exportado) */");

/* ------------------------------------------------------------- JS: trocas exatas */
const TROCAS = [
  // os dados passam a ser o argumento D
  ["const D = /*__DATA__*/null;", "/* D vem do argumento (RPCs cg_*) */", 1],
  // tudo o que a maquete procura fica dentro da raiz do módulo
  ["const $ = s => document.querySelector(s);", "const $ = s => raiz.querySelector(s);", 1],
  // o tema é o da app, aplicado à raiz
  [/document\.documentElement\.dataset\.theme/g, "raiz.dataset.theme", 3],
  [/document\.body\.classList/g, "raiz.classList", null],
  // «cliente da equipa interna» = email do cliente igual ao de uma conta da organização (decisão 27/11)
  ['const EQUIPA_INTERNA = ["Rafael Gromicho", "Rúben Macho"];', "const EQUIPA_INTERNA = []; /* app: cliente_colaborador */", 1],
  ["if (EQUIPA_INTERNA.includes(n.cliente)) return", "if (n.cliente_colaborador) return", 1],
  // nome da organização: o da empresa aberta
  [/faturas da Mudelar com/g, "faturas da ${esc(D.meta.org)} com", 2],
  ["o processamento salarial da Mudelar está vazio", "o processamento salarial da ${esc(D.meta.org)} está vazio", 1],
  // o Analista (IA) na app: Gemini, pela Edge Function controlo-gestao-ai (analista/motorApp.ts passa-o em opts.claude)
  ["Analista de Gestão (IA): só com a maquete aberta no claude.ai. O ⌘K continua a responder.", "Analista de Gestão (IA, Gemini): indisponível neste momento. O ⌘K continua a responder.", 1],
  ["const C = window.claude;", "const C = opts.claude || window.claude;", 1],
  // os erros do motor da app já vêm com a mensagem em pt-PT (as da maquete falam do Claude); o detalhe técnico é o do servidor
  ['const msg = { cancelled: "Parado.",', 'const msg = (e && e.analistaApp && e.message) || { cancelled: "Parado.",', 1],
  ['String(code) + ": " + String(e.message).slice(0, 600)', 'String(code) + ": " + String(e.detalhe || e.message).slice(0, 600)', 1],
  // o registo do motor da app só dura a sessão (nada no servidor): o «Aprendeu» di-lo
  ['AN.dbOk = true; AN.dbNota = "";', 'AN.dbOk = true; AN.dbNota = (opts.claude && opts.claude.notaRegisto) || "";', 1],
  // as ações continuam simuladas nesta fase (as reais vêm no lote seguinte)
  ["simulada na maquete. Na app, ${naApp}, através da Olyvia.`", "simulada: ainda não muda nada na app (na versão real, ${naApp}).`", 1],
  ["Nada foi feito. Confirma para registar.", "Nada foi feito. Confirma para registar (simulada: ainda não muda nada na app).", 1],
  ["Ações feitas (simuladas na maquete)", "Ações feitas (simuladas: ainda não mudam nada na app)", 1],
  ["Na app, cada ação confirmada seria feita através da Olyvia (tarefa, aviso, lembrete, revisão de margem ou reunião). Aqui só fica registada, na tua área privada.",
    "Nesta fase as ações são simuladas: ainda não mudam nada na app. Quando forem reais, cada ação confirmada será feita através da Olyvia (tarefa, aviso, lembrete, revisão de margem ou reunião). Por agora só fica registada, nesta sessão.", 1],
  // PPTX: a CSP da app não deixa carregar o pptxgenjs do jsDelivr; a página passa opts.pptx() (import dinâmico do pacote)
  ["if (window.PptxGenJS) return Promise.resolve(window.PptxGenJS); if (anPptxP) return anPptxP;",
    'if (anPptxP) return anPptxP; if (opts.pptx) return (anPptxP = Promise.resolve().then(() => opts.pptx()).then(PG => { if (typeof PG !== "function") throw new Error("biblioteca vazia"); return PG; }).catch(e => { anPptxP = null; throw e; })); if (window.PptxGenJS) return Promise.resolve(window.PptxGenJS);', 1],
  // ligação de cada gaveta ao ecrã do módulo na app (negócio, obra, pessoa do RH)
  ['+ r.s; $("#dB").innerHTML = r.h; $("#dB").scrollTop = 0; gxCentrar($("#dB"));', '+ r.s + __linkApp(type, id); $("#dB").innerHTML = r.h; $("#dB").scrollTop = 0; gxCentrar($("#dB"));', 1],
  // os problemas descritos nas Ligações são os da auditoria de 27/11 (a linhagem da app não traz números desse dia)
  ['<h2 id="lgPT">Problemas encontrados</h2>', '<h2 id="lgPT">Problemas encontrados na auditoria de 27/11</h2>', 1],
  // na app os números são lidos em direto; a linhagem só guarda o caminho (os valores de 27/11 não vêm)
  // (v2i: o «Hoje» de cada ponto já é calculado em direto no template; na app diz-se de onde vêm as leituras e os estados)
  ['LIG_RT = "Os valores de «Hoje» são calculados agora, com as mesmas contas do ecrã; as fontes mostram os registos e a última alteração de cada tabela, e o processo quantos negócios ou obras estão em cada etapa"',
    'LIG_RT = "Os valores de «Hoje» são calculados agora, com as mesmas contas do ecrã, sobre as leituras em direto cg_ler_* (as fontes por cg_ler_fontes: registos e última alteração de cada tabela); o processo diz quantos negócios ou obras estão em cada etapa. Os estados que não são OK vêm da Saúde em direto ou da auditoria de 27/11"', 1],
  // atualização ao vivo (de 20 em 20 s, como as Operações): ao redesenhar, os números não voltam a contar desde 0
  // (só a contagem; as partículas e o resto do movimento continuam — 30/11: o REDUZ geral parava as Ligações)
  ['if (REDUZ() || a === b', 'if (REDUZ() || __semContagem || a === b', 1],
  // 30/11 (Rafael): o separador Cérebro sai do Controlo de Gestão — já existe o módulo Cérebro (/cerebro); as ligações vão para lá
  ['{ k: "cerebro", n: "Cérebro", rail: "spark", c: () => XD.cerebro.decisoes_a_espera_total, sub: "A memória da Olyvia: a constelação das notas, os 6 agentes e o que decidiram. Última escrita às " + hhmm(XD.cerebro.ultima_escrita) + " (os agentes reescrevem-no de 15 em 15 minutos; o painel lê em direto).", view: vCerebro },', "/* separador Cérebro: no módulo /cerebro */", 1],
  ['<a class="lnk" href="#/cerebro">Abrir o separador Cérebro</a>', '<a class="lnk" href="/cerebro" data-app="/cerebro">Abrir o Cérebro ↗</a>', 1],
  ['all: { href: "#/cerebro", l: "Abrir o separador Cérebro" }', 'all: { href: "/cerebro", l: "Abrir o Cérebro" }', 1],
  ['anLk("Cérebro", "#/cerebro")', 'anLk("Cérebro", "/cerebro")', 1],
  // ouvintes globais registados para se removerem ao sair da página
  [/document\.addEventListener\(/g, "__on(document, ", null],
  [/window\.addEventListener\(/g, "__on(window, ", null],
  [/(^|[^.\w])addEventListener\(/gm, "$1__on(window, ", null],
];
for (const [de, para, n] of TROCAS) {
  const re = typeof de === "string" ? new RegExp(de.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g") : de;
  const k = (js.match(re) || []).length;
  if (n != null && k !== n) throw new Error(`troca «${de}» encontrada ${k} vezes (esperado ${n})`);
  if (k === 0) throw new Error(`troca «${de}» não encontrada`);
  js = js.replace(re, para);
}
if (/window\.claude/.test(js) === false) throw new Error("esperava o arranque do Analista (window.claude)");

/* ------------------------------------------------------------- markup: trocas exatas (mesmas regras) */
const TROCAS_MARKUP = [
  // nota do painel do Analista: na app responde o Gemini; as ações ainda são simuladas
  ["<span>Na app, este agente usa o Gemini. Aqui, na maquete, responde o Claude.</span>", "<span>Analista de Gestão (IA, Gemini). As ações propostas são simuladas: ainda não mudam nada na app.</span>", 1],
];
for (const [de, para, n] of TROCAS_MARKUP) {
  const k = markup.split(de).length - 1;
  if (k !== n) throw new Error(`troca no markup «${de}» encontrada ${k} vezes (esperado ${n})`);
  markup = markup.split(de).join(para);
}

const out = `/* GERADO por scripts/controlo-gestao/preparar-maquete.cjs a partir do template ${sha.slice(0, 12)} — não editar à mão.
 * O código abaixo é o da maquete aprovada do Controlo de Gestão, sem alterações de lógica (ver TROCAS no script).
 * O Analista usa opts.claude (analista/motorApp.ts: Gemini pela Edge Function controlo-gestao-ai); sem ele fica escondido. */
/* eslint-disable */
export const MARKUP = ${JSON.stringify(markup)};

/** Quantos negócios/obras estão hoje em cada etapa do processo (separador Ligações): regras puras sobre D. */
export ${procConta.replace(P0, "").replace(P1, "").trim()}

/**
 * @param {any} D dados montados por montarDados.ts
 * @param {HTMLElement} raiz elemento .cg-root já com MARKUP
 * @param {{ ir?: (rota: string) => void, semAnimacao?: boolean, claude?: any, pptx?: () => Promise<any> }} [opts]
 * @returns {() => void} desliga a maquete (ouvintes, ciclos de animação)
 */
export function arrancarMaquete(D, raiz, opts = {}) {
  const __ouvintes = [];
  let __vivo = true;
  const __on = (alvo, ev, fn, o) => { alvo.addEventListener(ev, fn, o); __ouvintes.push([alvo, ev, fn, o]); };
  const requestAnimationFrame = (f) => (__vivo ? window.requestAnimationFrame(f) : 0);
  // redesenho ao vivo: os números aparecem logo no valor final durante o arranque; depois tudo anima como antes
  let __semContagem = !!opts.semAnimacao;
  if (__semContagem) window.setTimeout(() => { __semContagem = false; }, 1500);
  // ligações para os módulos da app: qualquer [data-app] dentro da maquete navega na app
  __on(document, "click", (e) => {
    const a = e.target && e.target.closest ? (e.target.closest("[data-app]") || e.target.closest('a[href^="/"]')) : null;
    if (!a || !raiz.contains(a) || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    if (opts.ir) opts.ir(a.dataset.app || a.getAttribute("href"));
  }, true);
  // rotas reais da app (ver ligacoesApp.ts): o negócio e a obra abrem pelo número do negócio; a pessoa pela ficha do RH
  const __linkApp = (type, id) => {
    let to = null, txt = "";
    if (type === "neg") { to = "/negocios?negocio=" + encodeURIComponent(id); txt = "Abrir o negócio"; }
    else if (type === "obra") { const o = D.obras.find((x) => x.codigo === id || x.id === id); if (o && o.numero != null) { to = "/negocios?vista=operacoes&obra=" + encodeURIComponent(o.numero); txt = "Abrir a obra no Estúdio"; } }
    else if (type === "pessoa") { to = "/rh-exemplo/pessoas/" + encodeURIComponent(id); txt = "Abrir a ficha no RH"; }
    return to ? ' <a class="lnk" href="' + to + '" data-app="' + to + '">' + txt + ' ↗</a>' : "";
  };
${js}
  return () => {
    __vivo = false;
    for (const [alvo, ev, fn, o] of __ouvintes) alvo.removeEventListener(ev, fn, o);
    __ouvintes.length = 0;
    raiz.classList.remove("an-on", "an-print");
    document.body.style.overflow = "";
  };
}
`;
fs.writeFileSync(path.join(OUT, "maquete.js"), out);
console.log("ok", sha, "css", (scoped.length / 1024).toFixed(0) + "KB", "js", (out.length / 1024).toFixed(0) + "KB");
