// 14/12 (Rúben: «ter um botão para gerar a planta e o 3d do studio a partir dos documentos (AI identifica o documento na obra que tenha a
// planta e a lista de produtos a partir dos materiais etc e ele monta o 3d)»). O lado da app da função obra-planta-docs:
//  · a lista de produtos da obra que vai com o pedido (as Necessidades, os materiais do orçamento e os da encomenda, com o id do Catálogo);
//  · a leitura passada a projeto do Estúdio, por divisão (as paredes fechadas, as peças encostadas às paredes, as portas e as janelas na
//    linha da parede, os produtos escolhidos e o que vai com eles); o antes fica com as paredes, as aberturas e o que já existe ou sai;
//  · a gravação como versão nova: o projeto e a planta que a divisão tinha ficam em `<prefixo>estudio_versoes` (as 3 últimas) e voltam
//    com «Repor a versão anterior». Nada se grava sem o gestor confirmar.
import { supabase } from "@/integrations/supabase/client";
import type { Negocio } from "../motor";
import { PASSO, PECAS, cantos, colarAParede, faltaFechar, fecharPlanta, gravarPlanta, type Parede, type PecaPlanta, type Planta, type Rumo, type TipoPeca } from "../planta";
import { chaveDaDivisao, comDivisao, divisoesDoNegocio, nomeDeArea, tipoDaArea, type DivisaoNegocio } from "../divisoesNegocio";
import { estiloDasRespostas } from "@/pages/prototipo-estudio/daVisita";
import type { Projeto } from "@/pages/prototipo-estudio/necessidadesEstudio";
import type { Categoria } from "@/pages/prototipo-estudio/catalogoFake";

/* ------------------------------------------------------------------ o que a função devolve */
export interface PecaLida {
  tipo: TipoPeca; x: number; y: number; w: number; h: number; estado: "novo" | "fica" | "sai"; nome: string;
  produto: string | null; produtoNome: string | null; acompanha: { categoria: "coluna_duche" | "resguardo" | "torneira"; produto: string }[]; confianca: number;
}
export interface DivisaoLida {
  nome: string; corresponde_a: string | null; tipo: "Casa de banho" | "Cozinha" | "Outra"; documento: number; pagina: number | null;
  paredes: { c: number; r: Rumo }[]; confianca_paredes: number; pe_direito_cm: number | null; pecas: PecaLida[];
  revestimento: string | null; pavimento: string | null; confianca_produtos: number; notas: string[];
}
export interface Leitura {
  motor: string;
  lidos: { indice: number; id: string; nome: string; tipo: "pdf" | "imagem" }[];
  fora: { nome: string; porque: string }[];
  planta_encontrada: boolean;
  documentos: { indice: number; tem_planta: boolean; o_que_tem: string }[];
  divisoes: DivisaoLida[];
  resumo: string;
  nao_percebido: string;
}
export interface ProdutoDaObra { id: string | null; n: string; q?: number; un?: string }

/* ------------------------------------------------------------------ a lista de produtos da obra */
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Os produtos e os materiais da obra, sem repetir (pelo id, senão pelo nome): as Necessidades (os produtos do Catálogo do contrato), a
 *  encomenda da obra e as linhas de materiais do orçamento. Só os que têm nome; no máximo 300. */
export function produtosDaObra(d: Pick<Negocio, "visita" | "orc" | "obra">): ProdutoDaObra[] {
  const out: ProdutoDaObra[] = [];
  const ids = new Set<string>(), nomes = new Set<string>();
  const juntar = (id: string | null | undefined, n: string | undefined, q?: number, un?: string) => {
    const nome = (n ?? "").trim();
    if (!nome || out.length >= 300) return;
    const okId = id && UUID.test(id) ? id : null;
    if ((okId && ids.has(okId)) || nomes.has(norm(nome))) return;
    if (okId) ids.add(okId);
    nomes.add(norm(nome));
    out.push({ id: okId, n: nome.slice(0, 200), ...(Number.isFinite(q) && q! > 0 ? { q: Math.round(q! * 100) / 100 } : {}), ...(un ? { un: un.slice(0, 20) } : {}) });
  };
  for (const p of d.visita.prod ?? []) juntar(p.id, p.n, p.q, p.un);
  for (const l of d.obra.ec?.linhas ?? []) juntar(l.id, l.n, l.q, l.un);
  for (const l of d.orc?.linhas ?? []) if (l.t === "mat") juntar(null, l.d, l.livre?.q ?? l.prod?.q, l.livre?.un);
  return out;
}

/* ------------------------------------------------------------------ pedir a leitura */
/** Pede à função obra-planta-docs a leitura dos documentos da obra. Os erros chegam com a mensagem que a função escreveu. */
export async function pedirLeitura(org: string, d: Pick<Negocio, "id" | "f" | "linha" | "visita" | "orc" | "obra">, documentos?: string[]): Promise<Leitura> {
  const corpo = {
    organization_id: org, numero: d.id,
    divisoes: divisoesDoNegocio(d.f, d.linha).map((x) => x.nome),
    produtos: produtosDaObra(d),
    ...(documentos?.length ? { documentos } : {}),
  };
  const { data, error } = await supabase.functions.invoke("obra-planta-docs", { body: corpo });
  if (error) {
    const ctx = (error as { context?: { status?: number; json?: () => Promise<{ error?: string; fora?: { nome: string; porque: string }[] }> } }).context;
    let corpo: { error?: string; fora?: { nome: string; porque: string }[] } | undefined;
    try { corpo = ctx?.json ? await ctx.json() : undefined; } catch (e) { console.warn("[obra-planta-docs] resposta sem JSON", ctx?.status, e); }
    // 422 sem documentos que se leiam: diz quais ficaram de fora e porquê
    const fora = corpo?.fora?.length ? ` ${corpo.fora.slice(0, 6).map((x) => `«${x.nome}»: ${x.porque}`).join(" ")}` : "";
    if (corpo?.error) throw new Error(corpo.error + fora);
    if (ctx?.status === 504 || ctx?.status === 546) throw new Error("A leitura demorou demais. Tente outra vez com menos documentos.");
    throw new Error(`Não foi possível ler os documentos${ctx?.status ? ` (erro ${ctx.status})` : ""}. Tente outra vez.`);
  }
  const r = data as Partial<Leitura> | null;
  if (!r || !Array.isArray(r.divisoes) || !Array.isArray(r.lidos)) throw new Error("A leitura veio num formato inesperado. Tente outra vez.");
  return r as Leitura;
}

/* ------------------------------------------------------------------ a leitura → projeto do Estúdio */
const HORIZ: Partial<Record<Rumo, 1 | -1>> = { E: 1, W: -1 };
const VERT: Partial<Record<Rumo, 1 | -1>> = { S: 1, N: -1 };
const dec = (n: number) => Math.round(n * 10) / 10;

/** As paredes lidas, fechadas: as seguidas na mesma direção juntam-se; uma diferença pequena (até 10 cm) acerta-se nas últimas paredes
 *  direitas de cada eixo; uma maior fecha-se com paredes novas e fica dito em `falta`. */
export function paredesFechadas(lidas: readonly { c: number; r: Rumo }[]): { paredes: Parede[]; falta: number } {
  const ps: Parede[] = [];
  for (const p of lidas) {
    if (!(p.c > 0)) continue;
    const u = ps[ps.length - 1];
    if (u && u.r === p.r) u.c = dec(u.c + p.c); else ps.push({ c: dec(p.c), r: p.r });
  }
  if (ps.length < 3) return { paredes: ps, falta: Infinity };
  const falta = faltaFechar(ps);
  if (falta === 0) return { paredes: ps, falta: 0 };
  if (falta <= 10) {
    const fim = cantos(ps)[ps.length];
    const acerta = (eixo: typeof HORIZ, g: number) => {
      for (let i = ps.length - 1; i >= 0 && Math.abs(g) > 0.05; i--) {
        const s = eixo[ps[i].r];
        if (!s) continue;
        const novo = dec(ps[i].c - s * g);
        if (novo > PASSO) { ps[i] = { ...ps[i], c: novo }; return; }
      }
    };
    acerta(HORIZ, fim.x);
    acerta(VERT, fim.y);
    if (faltaFechar(ps) <= 1) return { paredes: ps, falta: 0 };
  }
  return { paredes: fecharPlanta({ o: { x: 0, y: 0 }, paredes: ps }).paredes, falta };
}

/** Encosta a peça à parede direita mais perto (até 15 cm), sem a rodar; dentro da caixa da planta. */
function encostar(pc: PecaPlanta, pts: readonly { x: number; y: number }[]): PecaPlanta {
  const PERTO = 15;
  let r = { ...pc };
  let melhorX: { d: number; x: number } | null = null, melhorY: { d: number; y: number } | null = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], z = pts[i + 1];
    if (a.x === z.x) {
      const y0 = Math.min(a.y, z.y), y1 = Math.max(a.y, z.y);
      if (r.y + r.h <= y0 || r.y >= y1) continue;
      for (const x of [a.x, a.x - r.w]) { const dd = Math.abs(r.x - x); if (dd <= PERTO && (!melhorX || dd < melhorX.d)) melhorX = { d: dd, x }; }
    } else if (a.y === z.y) {
      const x0 = Math.min(a.x, z.x), x1 = Math.max(a.x, z.x);
      if (r.x + r.w <= x0 || r.x >= x1) continue;
      for (const y of [a.y, a.y - r.h]) { const dd = Math.abs(r.y - y); if (dd <= PERTO && (!melhorY || dd < melhorY.d)) melhorY = { d: dd, y }; }
    }
  }
  if (melhorX) r = { ...r, x: Math.round(melhorX.x) };
  if (melhorY) r = { ...r, y: Math.round(melhorY.y) };
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
  r.x = Math.round(Math.min(Math.max(r.x, bx0), Math.max(bx0, bx1 - r.w)));
  r.y = Math.round(Math.min(Math.max(r.y, by0), Math.max(by0, by1 - r.h)));
  return r;
}

export interface Destino { nome: string; prefixo: string; nova: boolean }
export interface ProjetoLido {
  lida: DivisaoLida;
  projeto: Projeto;
  /** cm que faltavam para as paredes fecharem (0 = fechava) */
  falta: number;
  /** a confiança geral (a menor de paredes, peças e produtos) */
  confianca: number;
  /** false quando não há paredes que cheguem para uma planta (não se grava) */
  valida: boolean;
  avisos: string[];
}

/** Uma divisão lida → o projeto do Estúdio dessa divisão do negócio. */
export function projetoDaLeitura(v: DivisaoLida, d: Pick<Negocio, "id" | "nome" | "f">, dest: Destino, agora = Date.now()): ProjetoLido {
  const avisos: string[] = [];
  const { paredes, falta } = paredesFechadas(v.paredes);
  const valida = paredes.length >= 3 && Number.isFinite(falta);
  if (!valida) avisos.push("Não há paredes que cheguem para uma planta (são precisas pelo menos três). Esta divisão não se grava.");
  if (falta > 0 && Number.isFinite(falta)) avisos.push(`As paredes não fechavam: faltavam ${Math.round(falta)} cm. Fechou-se com uma parede; confirme as medidas.`);
  const planta0: Planta = { o: { x: 0, y: 0 }, paredes, pecas: [] };
  const pts = cantos(paredes);
  const contagem: Partial<Record<TipoPeca, number>> = {};
  const escolhas: Record<string, string> = {};
  const acompanha: Record<string, Partial<Record<Categoria, string>>> = {};
  const antes: PecaPlanta[] = [], depois: PecaPlanta[] = [];
  for (const x of v.pecas) {
    if (!(x.tipo in PECAS)) continue;
    const k = (contagem[x.tipo] = (contagem[x.tipo] ?? 0) + 1);
    const id = `doc-${x.tipo}${k > 1 ? `-${k}` : ""}`;
    const nome = (x.produtoNome || x.nome || PECAS[x.tipo].n).slice(0, 120);
    let pc: PecaPlanta = { id, tipo: x.tipo, x: x.x, y: x.y, w: x.w, h: x.h, nome };
    pc = PECAS[x.tipo].abertura ? colarAParede(pc, planta0) : encostar(pc, pts);
    if (x.produto && x.estado !== "sai") escolhas[id] = x.produto;
    const ac: Partial<Record<Categoria, string>> = {};
    for (const a of x.acompanha) ac[a.categoria] = a.produto;
    if (Object.keys(ac).length && x.estado !== "sai") acompanha[id] = ac;
    // as portas e as janelas estão antes e depois; o resto pelo estado
    if (PECAS[x.tipo].abertura || x.estado !== "novo") antes.push(pc);
    if (PECAS[x.tipo].abertura || x.estado !== "sai") depois.push(pc);
  }
  // ligada a um produto da obra sem ficha no Catálogo: o nome fica, o 3D é genérico
  const semFicha = v.pecas.filter((x) => x.estado !== "sai" && !x.produto && x.produtoNome).map((x) => x.produtoNome!);
  if (semFicha.length) avisos.push(`Sem ficha no Catálogo: ${[...new Set(semFicha)].join(", ")}. Ficam genéricas no 3D.`);
  const semProduto = v.pecas.filter((x) => x.tipo in PECAS && x.estado !== "sai" && !PECAS[x.tipo].abertura && !x.produto && !x.produtoNome).map((x) => PECAS[x.tipo].n.toLowerCase());
  if (semProduto.length) avisos.push(`Sem produto da obra: ${[...new Set(semProduto)].join(", ")}. Ficam genéricas no 3D.`);
  const peDoCampo = (() => { const m = (d.f.diag_pe_direito_m ?? "").replace(",", ".").match(/(\d+(?:\.\d+)?)/); return m ? Math.round(Number(m[1]) * 100) : null; })();
  const pe = v.pe_direito_cm ?? peDoCampo ?? 250;
  const cozinha = v.tipo === "Cozinha" || tipoDaArea(dest.nome) === "cozinha";
  const projeto: Projeto = {
    nome: `${d.nome} · ${dest.nome}`, negocio: d.id, origem: "documentos",
    antes: { o: { x: 0, y: 0 }, paredes: paredes.map((p) => ({ ...p })), pecas: antes },
    depois: { o: { x: 0, y: 0 }, paredes: paredes.map((p) => ({ ...p })), pecas: depois },
    escolhas, acompanha, ajustes: {},
    ...(v.revestimento ? { revestimento: v.revestimento } : {}),
    ...(v.pavimento ? { pavimento: v.pavimento } : {}),
    alturas: { peDireito: pe, tetoFalso: null },
    estilo: estiloDasRespostas(d.f as Record<string, string>),
    divisao: cozinha ? "Cozinha" : "Casa de banho",
    area: { nome: dest.nome, prefixo: dest.prefixo },
    // as peças do depois seguem as do antes (as mesmas ids no mesmo sítio)
    movidasNoDepois: [],
    gravadoEm: agora,
  };
  const confPecas = v.pecas.length ? Math.min(...v.pecas.map((p) => p.confianca)) : 1;
  const confianca = Math.round(Math.min(v.confianca_paredes, confPecas, v.confianca_produtos) * 100) / 100;
  return { lida: v, projeto, falta: Number.isFinite(falta) ? falta : 0, confianca, valida, avisos };
}

/** Para onde vai cada divisão lida: a do negócio que a IA disse; senão a do negócio com o mesmo nome; senão a primeira do negócio do
 *  mesmo tipo ainda livre (a «WC Social» lida vai para a «Casa de banho» do negócio); senão uma nova, com o nome lido («WC Suite» →
 *  «Casa de banho suite»). Duas lidas não vão para a mesma. */
export function destinosDasDivisoes(lidas: readonly DivisaoLida[], d: Pick<Negocio, "f" | "linha">): Destino[] {
  const divs = divisoesDoNegocio(d.f, d.linha);
  const usadas = new Set<string>();
  const livre = (x: DivisaoNegocio) => !usadas.has(norm(x.nome));
  const porNome = (n: string | null) => (n ? divs.find((x) => norm(x.nome) === norm(n) && livre(x)) : undefined);
  const tipoLido = (v: DivisaoLida) => (v.tipo === "Cozinha" ? "cozinha" : v.tipo === "Casa de banho" ? "casa_banho" : tipoDaArea(v.nome));
  const out: (Destino | null)[] = lidas.map((v) => {
    const certa = porNome(v.corresponde_a) ?? porNome(nomeNovo(v));
    if (!certa) return null;
    usadas.add(norm(certa.nome));
    return { nome: certa.nome, prefixo: certa.prefixo, nova: false };
  });
  return out.map((o, i) => {
    if (o) return o;
    const v = lidas[i];
    // «A divisão» é o nome de um negócio sem nenhuma escolhida: serve qualquer tipo
    const mesma = divs.find((x) => livre(x) && (tipoDaArea(x.nome) === tipoLido(v) || x.nome === "A divisão"));
    if (mesma) { usadas.add(norm(mesma.nome)); return { nome: mesma.nome, prefixo: mesma.prefixo, nova: false }; }
    let nome = nomeNovo(v), k = 2;
    while (usadas.has(norm(nome)) || divs.some((x) => norm(x.nome) === norm(nome))) nome = `${nomeNovo(v)} ${k++}`;
    usadas.add(norm(nome));
    return { nome, prefixo: "", nova: true };
  });
}
/** O nome de uma divisão nova: «WC Social» → «Casa de banho social», «WC Suite» → «Casa de banho suite»; o resto como veio. */
export function nomeNovo(v: Pick<DivisaoLida, "nome" | "tipo">): string {
  const n = nomeDeArea(v.nome);
  const m = /^(wc|i\.?\s?s\.?|instala[cç][aã]o sanit[aá]ria|casa de banho)\s*(.*)$/i.exec(n);
  if (m) return nomeDeArea(`Casa de banho ${m[2].toLowerCase()}`) || "Casa de banho";
  return n || (v.tipo === "Cozinha" ? "Cozinha" : "Casa de banho");
}

/* ------------------------------------------------------------------ gravar como versão nova, e repor */
export interface VersaoEstudio { em: number; origem: string; estudio: string; planta: string }
const CHAVE_VERSOES = "estudio_versoes";
const MAX_VERSOES = 3;
/** As versões guardadas não passam de ~150 KB por divisão (a base está saturada: um negócio pesado atrasa tudo); as mais velhas saem. */
const MAX_BYTES_VERSOES = 150_000;
const gravarVersoes = (vs: VersaoEstudio[]): string => {
  let r = vs.slice(0, MAX_VERSOES);
  while (r.length > 1 && JSON.stringify(r).length > MAX_BYTES_VERSOES) r = r.slice(0, -1);
  return JSON.stringify(r);
};
export const chaveVersoes = (prefixo: string) => prefixo + CHAVE_VERSOES;
export function lerVersoes(f: Record<string, string | undefined>, prefixo: string): VersaoEstudio[] {
  if (!f[chaveVersoes(prefixo)]) return [];
  try {
    const v = JSON.parse(f[chaveVersoes(prefixo)] || "[]") as VersaoEstudio[];
    return Array.isArray(v) ? v.filter((x) => x && typeof x.em === "number" && typeof x.estudio === "string" && typeof x.planta === "string") : [];
  } catch (e) {
    console.error("[planta pelos documentos] versões guardadas ilegíveis em", chaveVersoes(prefixo), e);
    return [];
  }
}

/** As escritas (chave → valor) que gravam as divisões confirmadas: as divisões novas no negócio, e por divisão a versão anterior guardada,
 *  o projeto e a planta (a do antes). Puro: a página passa-as a ctx.A.campo dentro de um ctx.run. */
export function escritasDaGravacao(d: Pick<Negocio, "f" | "linha">, lidos: readonly { destino: Destino; projeto: Projeto }[], agora = Date.now()): { escritas: [string, string][]; gravadas: string[]; falhadas: string[] } {
  const out: [string, string][] = [];
  const gravadas: string[] = [], falhadas: string[] = [];
  let f: Record<string, string> = { ...d.f };
  for (const x of lidos) {
    if (!x.destino.nova) continue;
    const v = comDivisao(f, x.destino.nome, d.linha);
    if (v !== f.diag_tipo_area) { f = { ...f, diag_tipo_area: v }; out.push(["diag_tipo_area", v]); }
  }
  const divs = divisoesDoNegocio(f, d.linha);
  for (const x of lidos) {
    const div: DivisaoNegocio | undefined = divs.find((y) => norm(y.nome) === norm(x.destino.nome));
    if (!div) { falhadas.push(x.destino.nome); continue; }
    gravadas.push(div.nome);
    const kE = chaveDaDivisao(div, "estudio"), kP = chaveDaDivisao(div, "planta");
    const anteriores = lerVersoes(f, div.prefixo);
    if (f[kE] || f[kP]) {
      const nova: VersaoEstudio = { em: agora, origem: "antes da leitura dos documentos", estudio: f[kE] ?? "", planta: f[kP] ?? "" };
      out.push([chaveVersoes(div.prefixo), gravarVersoes([nova, ...anteriores])]);
    }
    const projeto: Projeto = { ...x.projeto, area: { nome: div.nome, prefixo: div.prefixo }, gravadoEm: agora };
    out.push([kE, JSON.stringify(projeto)]);
    out.push([kP, gravarPlanta(projeto.antes)]);
  }
  return { escritas: out, gravadas, falhadas };
}

/** As escritas que repõem a última versão guardada de uma divisão; a atual passa a ser a guardada (dá para voltar). Null sem versões. */
export function escritasDeRepor(f: Record<string, string | undefined>, div: DivisaoNegocio, agora = Date.now()): [string, string][] | null {
  const vs = lerVersoes(f, div.prefixo);
  if (!vs.length) return null;
  const [repor, ...resto] = vs;
  const kE = chaveDaDivisao(div, "estudio"), kP = chaveDaDivisao(div, "planta");
  const atual: VersaoEstudio = { em: agora, origem: "antes de repor", estudio: f[kE] ?? "", planta: f[kP] ?? "" };
  return [[chaveVersoes(div.prefixo), gravarVersoes([atual, ...resto])], [kE, repor.estudio], [kP, repor.planta]];
}

/** As peças de uma planta, contadas por nome, para a pré-visualização («Base de duche, Sanita, 2 Portas»). */
export function resumoDasPecas(p: Planta): string {
  const n = new Map<string, number>();
  for (const x of p.pecas) n.set(PECAS[x.tipo].n, (n.get(PECAS[x.tipo].n) ?? 0) + 1);
  return [...n].map(([k, q]) => (q > 1 ? `${q} × ${k}` : k)).join(", ");
}
