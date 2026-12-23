// BMG-Services (23/12): a segunda fase do Comando, em regras puras.
//  - perceber(): lê uma frase curta («a Ana faltou amanhã», «fuga de água no Castilho», «planeia a semana») com regras simples, sem IA:
//    o texto não sai do navegador. Só devolve o que percebeu; quem age é o ecrã.
//  - comFaltas(): junta aos dados as faltas ditas no Comando, que ainda não estão no RH.
//  - numeros(): os números que se comparam antes e depois num ensaio («E se…?»).
import type { CategoriaOcorrencia, Prioridade } from "@/hooks/bmg/tipos";
import { ausente, cargaPct, diaSemana, entre, periodosDeFalta, primeiro, somar, trabalhoDeQuemFalta, type DadosComando, type EdificioComando, type FaltaDita } from "./regrasComando";

export type Pedido =
  | { tipo: "semana" }
  | ({ tipo: "falta" } & FaltaDita)
  | { tipo: "ocorrencia"; edificio_id: string; titulo: string; prioridade: Prioridade; categoria: CategoriaOcorrencia | null }
  | { tipo: "erro"; texto: string };

const simples = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const palavras = (s: string) => simples(s).split(/[^a-z0-9]+/).filter(Boolean);
const DIAS = ["segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo"];
const NUMEROS: Record<string, number> = { um: 1, dois: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
const VAZIAS = new Set(["edificio", "torre", "residencia", "condominio", "demo", "rua", "avenida", "praca", "largo", "dos", "das", "para"]);
const CATEGORIAS: readonly [CategoriaOcorrencia, RegExp][] = [
  ["elevador", /elevador|ascensor/], ["seguranca", /incendio|fumo|alarme|extintor|assalt/], ["canalizacao", /agua|fuga|inunda|\bcano|torneira|esgoto|entupi/], ["eletrica", /\bluz|lampada|quadro|eletric|curto|faisca/],
  ["avac", /ar condicionado|avac|caldeira/], ["serralharia", /porta\b|fechadura|portao|vidro/], ["limpeza", /\bsuj|derrame|lixo|limp|cheiro/],
];
const FALTA = /\bfalt(a|am|ou|aram|ar|arem)\b|doente|nao (vem|vai|pode) |nao vem$|nao esta\b|ausente|ferias|\bbaixa\b/;

/** Percebe a frase. `ensaio`: só faltas, porque uma ocorrência regista-se de verdade. */
export function perceber(d: DadosComando, texto: string, ensaio = false): Pedido {
  const s = simples(texto), pal = new Set(palavras(texto));
  const erro = (t: string): Pedido => ({ tipo: "erro", texto: t });
  const falta = FALTA.test(s);
  if (!falta && /plane(ia|ar|ie|amento)|organiza/.test(s)) return { tipo: "semana" };

  const pessoas = d.pessoas.map((p) => { const n = palavras(p.nome).filter((x) => !VAZIAS.has(x)); return { p, primeiro: !!n[0] && pal.has(n[0]), n: n.filter((x) => x.length > 2 && pal.has(x)).length }; })
    .filter((x) => x.primeiro).sort((a, b) => b.n - a.n);
  const melhores = pessoas.filter((x) => x.n === pessoas[0]!.n).filter((x, i, l) => l.findIndex((y) => y.p.pessoa_id === x.p.pessoa_id) === i);
  // o número da porta só desempata: sozinho não chega
  const eds = d.edificios.map((e) => { const n = palavras(e.nome).filter((x) => !VAZIAS.has(x) && pal.has(x)), nomes = n.filter((x) => x.length > 2 && !/^\d+$/.test(x)).length; return { e, n: nomes && nomes * 10 + n.length }; }).filter((x) => x.n).sort((a, b) => b.n - a.n);

  if (falta && (melhores.length || !eds.length)) {
    if (!melhores.length) return erro("Quem falta? Escreva o nome, por exemplo «a Ana faltou amanhã».");
    if (melhores.length > 1) return erro(`Há mais do que uma pessoa com esse nome: ${melhores.slice(0, 4).map((x) => x.p.nome).join(", ")}. Escreva também o apelido.`);
    return { tipo: "falta", pessoa_id: melhores[0]!.p.pessoa_id, ...datas(s, d.hoje) };
  }
  if (!eds.length) return erro(ensaio ? "No ensaio experimentam-se faltas, por exemplo «e se a Ana faltar 3 dias»." : "Não percebi. Diga quem faltou («a Ana faltou amanhã») ou o que se passa e onde («fuga de água» e o nome do edifício).");
  if (ensaio) return erro("No ensaio só se experimentam faltas. Saia do ensaio para registar uma ocorrência.");
  if (eds.length > 1 && eds[0]!.n === eds[1]!.n) return erro(`Em qual destes edifícios: ${eds.filter((x) => x.n === eds[0]!.n).slice(0, 4).map((x) => x.e.nome).join(", ")}?`);
  const t = texto.trim().replace(/\s+/g, " ").slice(0, 200);
  return { tipo: "ocorrencia", edificio_id: eds[0]!.e.id, titulo: t.charAt(0).toUpperCase() + t.slice(1), categoria: CATEGORIAS.find(([, r]) => r.test(s))?.[0] ?? null,
    prioridade: /fuga|inunda|pres[ao]s? (no|na|em)|parado|fumo|incendio|curto|faisca|urgente/.test(s) ? "alta" : "media" };
}

/** As datas ditas: hoje por omissão, «amanhã», «3 dias», «até sexta», «na quinta», «esta semana» (até domingo), «próxima semana». */
function datas(s: string, hoje: string): { de: string; ate: string } {
  const domingo = somar(hoje, 7 - diaSemana(hoje));
  if (/(proxima semana|semana que vem|para a semana)/.test(s)) return { de: somar(domingo, 1), ate: somar(domingo, 7) };
  const ate = s.match(new RegExp(`\\bate\\b[^.]*?\\b(${DIAS.join("|")})`))?.[1], resto = s.replace(/\bate\b.*$/, "");
  const alvo = (nome: string, desde: string) => somar(desde, (DIAS.indexOf(nome) + 1 - diaSemana(desde) + 7) % 7);
  const dia = resto.match(new RegExp(`\\b(${DIAS.join("|")})`))?.[1];
  const de = /depois de amanha/.test(resto) ? somar(hoje, 2) : /\bamanha\b/.test(resto) ? somar(hoje, 1) : dia ? alvo(dia, hoje) : hoje;
  if (ate) return { de, ate: alvo(ate, de) };
  const n = s.match(/\b(\d+|um|dois|tres|quatro|cinco|seis|sete|oito|nove|dez)\s+dias?\b/)?.[1];
  if (n) return { de, ate: somar(de, Math.max(1, Math.min(30, NUMEROS[n] ?? Number(n))) - 1) };
  return { de, ate: /semana/.test(s) && domingo > de ? domingo : de };
}

/** Junta as faltas ditas às do RH. Os dias que o RH já tem ficam como estão; uma falta que o RH já tenha toda deixa de ser «dita». */
export function comFaltas(d: DadosComando, ditas: readonly FaltaDita[]): DadosComando {
  if (!ditas.length) return d;
  const novas = ditas.flatMap((f) => Array.from({ length: Math.max(0, entre(f.de, f.ate)) + 1 }, (_, i) => ({ pessoa_id: f.pessoa_id, dia: somar(f.de, i), fraccao: 1 }))).filter((a) => a.dia >= d.hoje && !ausente(d, a.pessoa_id, a.dia));
  // os que já existem com meio dia dão lugar ao dia inteiro
  return { ...d, ditas: [...(d.ditas ?? []), ...ditas.filter((f) => novas.some((n) => n.pessoa_id === f.pessoa_id && n.dia >= f.de && n.dia <= f.ate))], ausencias: [...d.ausencias.filter((a) => !novas.some((n) => n.pessoa_id === a.pessoa_id && n.dia === a.dia)), ...novas] };
}

export interface Numeros { semNinguem: number; vagos: number; atraso: number; carga: number; km: number }
export function numeros(d: DadosComando): Numeros {
  const livres = d.servicos.filter((s) => !s.pessoa_id), ate = somar(d.hoje, 6), onde = new Map(d.edificios.map((e) => [e.id, e]));
  const porDia = new Map<string, Set<string>>();
  for (const b of d.blocos) if (b.pessoa_id && b.edificio_id && b.dia >= d.hoje && b.dia <= ate && !ausente(d, b.pessoa_id, b.dia)) { const k = `${b.pessoa_id}|${b.dia}`; porDia.set(k, (porDia.get(k) ?? new Set()).add(b.edificio_id)); }
  return {
    semNinguem: livres.filter((s) => s.tipo !== "turno").length + periodosDeFalta(d).reduce((a, f) => a + trabalhoDeQuemFalta(d, f), 0),
    vagos: livres.filter((s) => s.tipo === "turno").length, atraso: d.servicos.filter((s) => s.atraso).length,
    carga: Math.max(0, ...d.pessoas.map((p) => cargaPct(d, p.pessoa_id))), km: Math.round([...porDia.values()].reduce((a, l) => a + percurso([...l].flatMap((id) => onde.get(id) ?? [])), 0)),
  };
}
/** Quilómetros em linha reta a passar por todos, sempre pelo mais perto. */
function percurso(l: EdificioComando[]): number {
  const falta = l.filter((e) => e.lat != null && e.lng != null).sort((a, b) => a.id.localeCompare(b.id));
  let total = 0, a = falta.shift();
  while (a && falta.length) {
    const daqui = a, k = (e: EdificioComando) => { const r = Math.PI / 180, x = (e.lng! - daqui.lng!) * r * Math.cos(((e.lat! + daqui.lat!) / 2) * r), y = (e.lat! - daqui.lat!) * r; return Math.sqrt(x * x + y * y) * 6371; };
    falta.sort((x, y) => k(x) - k(y)); a = falta.shift()!; total += k(a);
  }
  return total;
}

/** Exemplos com nomes de verdade: quem tem mais trabalho hoje e o primeiro edifício. */
export function sugestoes(d: DadosComando, ensaio: boolean, podeOcorrencia: boolean): string[] {
  const conta = new Map<string, number>();
  for (const b of d.blocos) if (b.pessoa_id && b.dia >= d.hoje && !ausente(d, b.pessoa_id, b.dia)) conta.set(b.pessoa_id, (conta.get(b.pessoa_id) ?? 0) + 1);
  const nome = (id: string) => { const p = d.pessoas.find((x) => x.pessoa_id === id); if (!p) return null; const curto = primeiro(p.nome); return d.pessoas.filter((x) => primeiro(x.nome) === curto).length > 1 ? p.nome.replace(/\s*\[.*?\]/g, "") : curto; };
  const quem = [...conta].sort((a, b) => b[1] - a[1]).map(([id]) => nome(id)).filter((x): x is string => !!x);
  const r = ensaio ? [quem[0] && `E se ${quem[0]} faltar 3 dias?`, quem[1] && `E se ${quem[1]} faltar amanhã?`] : [quem[0] && `${quem[0]} faltou hoje`, podeOcorrencia && d.edificios[0] && `Fuga de água em ${d.edificios[0].nome}`, "Planeia a semana"];
  return r.filter((x): x is string => !!x);
}
