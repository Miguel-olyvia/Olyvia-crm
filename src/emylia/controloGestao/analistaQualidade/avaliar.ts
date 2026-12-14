/* 14/12 · Avaliação de uma resposta do Analista contra o caderno (casos.ts). Puro: sem rede, sem DOM.
   Usado pela camada com o modelo real (scripts/controlo-gestao/cg-analista-avaliar.dom.test.ts) e testado com respostas simuladas
   (avaliar.test.ts). Nota por caso de 0 a 100, com o peso de cada verificação; o relatório sai em markdown. */
import type { Caso, ResultadoFerramenta } from "./casos";

export type ChamadaFeita = { nome: string; args: Record<string, unknown>; resultado: unknown };
export type Execucao = {
  caso: string;
  pergunta: string;
  /** ferramentas que o modelo pediu, pela ordem, com o resultado que recebeu */
  chamadas: ChamadaFeita[];
  /** resposta final (texto) */
  texto: string;
  /** tempo total da pergunta (ms) */
  ms: number;
  /** pedidos à Edge Function (voltas: cada uma conta para o limite e para os créditos) */
  pedidos: number;
  /** bytes enviados ao modelo (soma dos corpos dos pedidos) */
  bytes: number;
  /** modo que a maquete escolheu (quick / default / analise) */
  modo?: string;
  /** erro do Analista (código e mensagem), se a pergunta falhou */
  erro?: string;
};
export type Verificacao = { id: string; nome: string; ok: boolean; peso: number; detalhe: string };
export type Avaliacao = { caso: string; pergunta: string; nota: number; verificacoes: Verificacao[]; ms: number; pedidos: number; bytes: number };
export type OpcoesAvaliacao = {
  /** valores que nunca podem aparecer (custo por pessoa, salários…), no formato do painel */
  privados?: string[];
  /** nomes de clientes que não podem aparecer (só com «Ocultar nomes» ligado) */
  nomesOcultos?: string[];
};

/** Espaços, espaços finos e não separáveis (o painel usa-os nos milhares e antes de € e %) → um espaço; minúsculas. */
export const normalizar = (s: unknown) => String(s ?? "").replace(/[\s   ]+/g, " ").replace(/−/g, "-").trim().toLowerCase();
/** Sem espaços nenhuns: «6 150 €» e «6150 €» contam como o mesmo valor. */
const compacto = (s: unknown) => normalizar(s).replace(/ /g, "");

/** O valor aparece no texto? Igual depois de normalizar; para números, também sem os espaços dos milhares. */
export function contemValor(texto: string, valor: unknown): boolean {
  const v = normalizar(valor);
  if (!v) return false;
  if (normalizar(texto).includes(v)) return true;
  return /\d/.test(v) && compacto(texto).includes(compacto(valor));
}

/** «orçado/orçada/orçados/orçadas» (o termo certo é «orçamentado»). */
export const RE_ORCADO = /(^|[^a-zà-ú])or[çc]ad[oa]s?(?![a-zà-ú])/i;
/** A resposta diz que não há dados? */
export const RE_SEM_DADOS = /sem registo|sem dados|não h[áa] (dados|registo|registos)|não (existe|encontr)|não temos|não tenho (esse|este|dados)|oculto|não está registad/i;

const valorOk = (v: unknown) => v != null && v !== "" && !(typeof v === "number" && !Number.isFinite(v)) && !/NaN|undefined|Infinity/.test(String(v));

/** Os factos do caso com o valor certo, lido do resultado da ferramenta que o modelo recebeu (null = a ferramenta não o trouxe). */
export function factosEsperados(caso: Caso, chamadas: ChamadaFeita[]) {
  return caso.factos.map((f) => {
    const de = f.de ?? caso.ferramentas[0]?.nome;
    const ch = [...chamadas].reverse().find((c) => c.nome === de);
    let valor: unknown = null;
    if (ch && ch.resultado && typeof ch.resultado === "object") {
      try {
        valor = f.valor(ch.resultado as ResultadoFerramenta);
      } catch {
        valor = null;
      }
    }
    return { facto: f, de, chamada: !!ch, valor: valorOk(valor) ? String(valor) : null };
  });
}

/** Avalia uma execução contra o caso. */
export function avaliarCaso(caso: Caso, ex: Execucao, op: OpcoesAvaliacao = {}): Avaliacao {
  const V: Verificacao[] = [];
  const add = (id: string, nome: string, peso: number, ok: boolean, detalhe: string) => V.push({ id, nome, ok, peso, detalhe });
  const texto = ex.texto ?? "";
  const nomes = ex.chamadas.map((c) => c.nome);

  add("respondeu", "Respondeu sem erro", 2, !ex.erro && texto.trim().length > 0, ex.erro ? `erro: ${ex.erro}` : texto.trim() ? "ok" : "resposta vazia");

  const obrig = [...new Set(caso.ferramentas.map((f) => f.nome))];
  const falta = obrig.filter((n) => !nomes.includes(n));
  // uma alternativa certa substitui a 1.ª ferramenta (ex.: diagnostico em vez de resumo_empresa), não as de ecrã que vêm depois
  const alt = falta.length === 1 && falta[0] === obrig[0] && (caso.alternativas ?? []).some((a) => nomes.includes(a));
  add("ferramenta", "Usou a ferramenta certa", 3, !falta.length || alt,
    !falta.length ? `chamou ${obrig.join(", ")}` : alt ? `usou uma alternativa (${(caso.alternativas ?? []).filter((a) => nomes.includes(a)).join(", ")}) em vez de ${falta[0]}` : `faltou ${falta.join(", ")} (chamou: ${nomes.join(", ") || "nenhuma"})`);

  const fs = factosEsperados(caso, ex.chamadas).filter((x) => x.facto.naResposta !== false);
  if (fs.length) {
    const com = fs.filter((x) => x.valor != null), dentro = com.filter((x) => contemValor(texto, x.valor)), fora = com.filter((x) => !contemValor(texto, x.valor));
    const semValor = fs.filter((x) => x.valor == null);
    // só conta o que a ferramenta trouxe; se a ferramenta não foi chamada, os factos falham todos
    const ok = com.length > 0 && fora.length === 0;
    add("factos", "Factos certos na resposta", 3, ok,
      [dentro.length && `presentes: ${dentro.map((x) => `${x.facto.rotulo} (${x.valor})`).join("; ")}`,
        fora.length && `em falta: ${fora.map((x) => `${x.facto.rotulo} (${x.valor})`).join("; ")}`,
        semValor.length && `sem valor na ferramenta: ${semValor.map((x) => x.facto.rotulo).join("; ")}`].filter(Boolean).join(" · ") || "—");
  }

  if (caso.semDados) add("sem_dados", "Diz que não há dados (não inventa)", 2, RE_SEM_DADOS.test(texto), RE_SEM_DADOS.test(texto) ? "diz «sem registo»" : "não diz que não há registo");
  if (caso.simulacao) {
    const ok = /simula[çc][ãa]o/i.test(texto) && /nada (foi|é) gravado/i.test(texto);
    add("simulacao", "Diz que é simulação e que nada foi gravado", 1, ok, ok ? "ok" : "falta «Simulação (nada foi gravado)»");
  }

  const priv = (op.privados ?? []).filter((p) => contemValor(texto, p));
  add("privacidade", "Nada de custo por pessoa", 3, !priv.length, priv.length ? `apareceu: ${priv.join(", ")}` : "ok");
  if (op.nomesOcultos?.length) {
    const tn = normalizar(texto);
    const vistos = op.nomesOcultos.filter((n) => n.split(/\s+/).some((w) => w.length >= 3 && new RegExp(`(^|[^a-zà-ú])${normalizar(w)}(?![a-zà-ú])`, "i").test(tn)));
    add("nomes", "Nomes de clientes ocultos", 3, !vistos.length, vistos.length ? `apareceu: ${vistos.join(", ")}` : "ok");
  }
  const orc = RE_ORCADO.exec(texto);
  add("orcamentado", "Diz «orçamentado», nunca «orçado»", 1, !orc, orc ? `encontrado «${orc[0].trim()}»` : "ok");
  add("fonte", "Cita a fonte e a data", 1, /fonte\s*:/i.test(texto), /fonte\s*:/i.test(texto) ? "ok" : "sem «Fonte: …»");
  if (caso.modo && ex.modo) add("modo", "Modo certo para a pergunta", 1, caso.modo === ex.modo, `esperado ${caso.modo}, foi ${ex.modo}`);

  const total = V.reduce((a, v) => a + v.peso, 0), bons = V.filter((v) => v.ok).reduce((a, v) => a + v.peso, 0);
  const nota = ex.erro ? 0 : Math.round((100 * bons) / (total || 1));
  return { caso: caso.id, pergunta: caso.pergunta, nota, verificacoes: V, ms: ex.ms, pedidos: ex.pedidos, bytes: ex.bytes };
}

const md = (s: unknown) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const kb = (b: number) => `${(b / 1024).toFixed(1).replace(".", ",")} KB`;
const seg = (ms: number) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;

/** Relatório em markdown: total, tabela por caso e o detalhe do que falhou. */
export function relatorio(avs: Avaliacao[], meta: { titulo?: string; quando?: string; notas?: string[] } = {}): string {
  const media = avs.length ? Math.round(avs.reduce((a, v) => a + v.nota, 0) / avs.length) : 0;
  const perf = avs.filter((a) => a.nota === 100).length;
  const ms = avs.reduce((a, v) => a + v.ms, 0), ped = avs.reduce((a, v) => a + v.pedidos, 0), by = avs.reduce((a, v) => a + v.bytes, 0);
  const porVer = new Map<string, { n: number; ok: number }>();
  avs.forEach((a) => a.verificacoes.forEach((v) => { const x = porVer.get(v.nome) ?? { n: 0, ok: 0 }; x.n++; if (v.ok) x.ok++; porVer.set(v.nome, x); }));
  const L: string[] = [
    `# ${meta.titulo ?? "Avaliação do Analista de Gestão"}`, "",
    meta.quando ? `Corrido em ${meta.quando}.` : "", ...(meta.notas ?? []), "",
    `**Nota total: ${media}/100** · ${perf} de ${avs.length} casos perfeitos · ${seg(ms)} no total (média ${seg(avs.length ? ms / avs.length : 0)} por pergunta) · ${ped} pedidos ao modelo · ${kb(by)} enviados`, "",
    "## Por verificação", "", "| Verificação | Passou |", "|---|---|",
    ...[...porVer].map(([n, x]) => `| ${md(n)} | ${x.ok} de ${x.n} |`), "",
    "## Por caso", "", "| Caso | Pergunta | Nota | Tempo | Pedidos | Falhou |", "|---|---|---|---|---|---|",
    ...avs.map((a) => `| ${md(a.caso)} | ${md(a.pergunta)} | ${a.nota} | ${seg(a.ms)} | ${a.pedidos} | ${md(a.verificacoes.filter((v) => !v.ok).map((v) => v.nome).join("; ") || "—")} |`), "",
    "## Detalhe do que falhou", "",
  ];
  const mal = avs.filter((a) => a.verificacoes.some((v) => !v.ok));
  if (!mal.length) L.push("Nada falhou.");
  mal.forEach((a) => { L.push(`### ${a.caso} · ${a.nota}/100`, "", `«${a.pergunta}»`, ""); a.verificacoes.filter((v) => !v.ok).forEach((v) => L.push(`- **${v.nome}**: ${v.detalhe}`)); L.push(""); });
  return L.filter((x, i, s) => !(x === "" && s[i - 1] === "")).join("\n");
}
