// 14/12: a parte pura da área de monitorização (/monitorizacao): os períodos, o tempo em palavras e o nome legível de cada página.
import { menuSections, topLevelItems } from "@/components/sidebar/menuConfig";

export const PERIODOS = ["hoje", "7d", "30d", "90d"] as const;
export type Periodo = (typeof PERIODOS)[number];
export const ROTULO_PERIODO: Record<Periodo, string> = { hoje: "Hoje", "7d": "7 dias", "30d": "30 dias", "90d": "90 dias" };

export const VISTAS = ["entradas", "pessoas", "paginas"] as const;
export type Vista = (typeof VISTAS)[number];

/** O intervalo [desde, até) de um período, na hora local. */
export function intervalo(p: Periodo, agora = new Date()): { desde: Date; ate: Date } {
  const ate = new Date(agora.getTime() + 60_000);
  if (p === "hoje") { const d = new Date(agora); d.setHours(0, 0, 0, 0); return { desde: d, ate }; }
  const dias = p === "7d" ? 7 : p === "30d" ? 30 : 90;
  return { desde: new Date(agora.getTime() - dias * 86_400_000), ate };
}

/** «45 s», «12 min», «1 h 05». */
export function tempo(seg: number | null | undefined): string {
  const s = Math.max(0, Math.round(Number(seg) || 0));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${String(m % 60).padStart(2, "0")}`;
}

// ------------------------------------------------------------------ o nome legível da página

interface Entrada { to: string; labelKey: string }

function entradasDoMenu(): Entrada[] {
  const l: Entrada[] = topLevelItems.map((i) => ({ to: i.to, labelKey: i.labelKey }));
  for (const s of menuSections) {
    for (const i of s.items) l.push({ to: i.to, labelKey: i.labelKey });
    for (const sub of s.subSections ?? []) for (const i of sub.items) l.push({ to: i.to, labelKey: i.labelKey });
  }
  return l;
}

/** Ecrãs que não estão no menu, ou que estão por um parâmetro. */
const EXTRA: Record<string, string> = {
  "/": "Início",
  "/home": "Hoje",
  "/negocios?vista=operacoes": "Operações",
  "/monitorizacao": "Monitorização",
  "/auth": "Entrada",
};

let cache: Entrada[] | null = null;

/** O nome da página como no menu (t traduz a chave), com «· detalhe» quando é a ficha de um registo. */
export function nomeDaPagina(pagina: string, t: (k: string) => string): string {
  if (EXTRA[pagina]) return EXTRA[pagina];
  cache ??= entradasDoMenu();
  const [caminho, query = ""] = pagina.split("?");
  const exata = cache.find((e) => e.to === pagina) ?? (query ? undefined : cache.find((e) => e.to === caminho));
  if (exata) return t(exata.labelKey);
  // a entrada do menu mais comprida que é o início deste caminho
  const mae = cache.filter((e) => !e.to.includes("?") && e.to !== "/" && (caminho === e.to || caminho.startsWith(e.to + "/")))
    .sort((a, b) => b.to.length - a.to.length)[0];
  if (mae) {
    const resto = caminho.slice(mae.to.length).split("/").filter(Boolean).filter((x) => x !== ":id");
    const base = EXTRA[mae.to] ?? t(mae.labelKey);
    const sufixo = resto.length ? ` · ${resto.join(" · ").replace(/-/g, " ")}` : caminho.includes(":id") ? " · ficha" : "";
    return `${base}${sufixo}${query && !exata ? ` (${query.replace(/^[a-z]+=/, "").replace(/-/g, " ")})` : ""}`;
  }
  if (EXTRA[caminho]) return `${EXTRA[caminho]}${query ? ` (${query.replace(/^[a-z]+=/, "").replace(/-/g, " ")})` : ""}`;
  // sem menu: o caminho em palavras
  const palavras = caminho.split("/").filter(Boolean).map((x) => (x === ":id" ? "ficha" : x.replace(/-/g, " "))).join(" · ");
  return palavras ? palavras.charAt(0).toUpperCase() + palavras.slice(1) : pagina;
}
