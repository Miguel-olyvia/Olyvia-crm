// BMLar Beta (21/12/2026): as variantes do modo «Construir», como nos jogos de construção: cada objeto (feito de peças) pode ter
// outra cor, e cada porta ou janela o seu estilo. Puro: não importa three nem React, nem valores de regrasConstrucao (que lê isto).
import { modeloPorId, type ModeloC, type PecaModelo } from "./catalogo";

// ---------------------------------------------------------------------------------------------------------------- cores dos objetos

/** Uma cor qualquer: «#C49A63». */
export type Hex = `#${string}`;
export const eHex = (v: unknown): v is Hex => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

/** As cores da casa, ou outra qualquer. */
export type IdCorObjeto = Hex | "grafite" | "branco" | "carvalho" | "nogueira" | "azul" | "verde" | "mostarda" | "coral" | "rosa" | "lilas";
export const CORES_OBJETO: readonly { id: IdCorObjeto; nome: string; cor: string }[] = [
  { id: "grafite", nome: "Grafite", cor: "#3E434C" },
  { id: "branco", nome: "Branco", cor: "#F1EEE7" },
  { id: "carvalho", nome: "Carvalho", cor: "#C49A63" },
  { id: "nogueira", nome: "Nogueira", cor: "#6E4C33" },
  { id: "azul", nome: "Azul", cor: "#4C6FA8" },
  { id: "verde", nome: "Verde", cor: "#6F9B7B" },
  { id: "mostarda", nome: "Mostarda", cor: "#D6A23A" },
  { id: "coral", nome: "Coral", cor: "#DE7A62" },
  { id: "rosa", nome: "Rosa", cor: "#E6A9B6" },
  { id: "lilas", nome: "Lilás", cor: "#A795C8" },
];
export const eCorObjeto = (v: unknown): v is IdCorObjeto => typeof v === "string" && (eHex(v) || CORES_OBJETO.some((c) => c.id === v));
export const corDaVariante = (id: IdCorObjeto | null | undefined): string | undefined => (eHex(id) ? id : id ? CORES_OBJETO.find((c) => c.id === id)?.cor : undefined);

/**
 * A cor principal de um modelo de peças: a das peças mate que ocupam mais volume (o tampo, o estofo, o corpo do armário). É essa que
 * muda numa variante; o metal, o vidro e as luzes ficam. null: o modelo vem de ficheiro (glb) ou não tem peças mate.
 */
const PRINCIPAL = new Map<string, string | null>();
export function corPrincipal(m: ModeloC): string | null {
  if (PRINCIPAL.has(m.id)) return PRINCIPAL.get(m.id)!;
  let melhor: string | null = null;
  if (!m.glb && m.pecas?.length) {
    const vol = new Map<string, number>();
    for (const p of m.pecas) {
      if (p.mat && p.mat !== "mate") continue;
      const c = p.cor.toLowerCase();
      vol.set(c, (vol.get(c) ?? 0) + Math.max(p.l * p.a * p.p, 1e-5));
    }
    let max = 0;
    vol.forEach((v, c) => { if (v > max) { max = v; melhor = c; } });
  }
  PRINCIPAL.set(m.id, melhor);
  return melhor;
}

/** Se o objeto tem cores para escolher: os de peças com uma cor principal e os de ficheiro (pinta-se o material principal). */
export const temCores = (modelo: string): boolean => { const m = modeloPorId(modelo); return !!m && (!!m.glb || corPrincipal(m) != null); };
/** A amostra «Original» de um modelo: a cor principal, ou um tom neutro nos de ficheiro (a cor vem do ficheiro). */
export const corOriginal = (m: ModeloC): string => (m.glb ? "#D9D3C7" : corPrincipal(m) ?? "#D9D3C7");

/** As peças de um modelo com a cor principal trocada (as outras ficam). Sem cor (ou desconhecida), as do modelo. */
export function pecasComCor(m: ModeloC, cor: IdCorObjeto | null | undefined): readonly PecaModelo[] {
  const nova = corDaVariante(cor);
  const principal = corPrincipal(m);
  if (!nova || !principal) return m.pecas ?? [];
  return (m.pecas ?? []).map((p) => ((!p.mat || p.mat === "mate") && p.cor.toLowerCase() === principal ? { ...p, cor: nova } : p));
}

// ---------------------------------------------------------------------------------------------------------------- portas e janelas

export type EstiloPorta = "madeira" | "branca" | "vidro" | "metal" | "aberta";
export type EstiloJanela = "branca" | "preta" | "madeira" | "quadricula";
export const ESTILOS_PORTA: readonly { id: EstiloPorta; nome: string; cor: string }[] = [
  { id: "madeira", nome: "Madeira", cor: "#D2A671" },
  { id: "branca", nome: "Branca", cor: "#F4F1EA" },
  { id: "vidro", nome: "Vidro", cor: "#A8D4F2" },
  { id: "metal", nome: "Corta-fogo", cor: "#8E969F" },
  { id: "aberta", nome: "Passagem", cor: "#EFE8DA" },
];
export const ESTILOS_JANELA: readonly { id: EstiloJanela; nome: string; cor: string }[] = [
  { id: "branca", nome: "Caixilho branco", cor: "#FBF9F4" },
  { id: "preta", nome: "Caixilho preto", cor: "#2E3238" },
  { id: "madeira", nome: "Madeira", cor: "#A9794A" },
  { id: "quadricula", nome: "Quadrícula", cor: "#E9E4DA" },
];
export const ESTILO_PORTA_POR_OMISSAO: EstiloPorta = "madeira";
export const ESTILO_JANELA_POR_OMISSAO: EstiloJanela = "branca";

/** O estilo lido de uma abertura guardada (um valor estranho ou o de omissão não se guarda). */
export function estiloLido(tipo: "porta" | "janela", v: unknown): EstiloPorta | EstiloJanela | null {
  if (tipo === "porta") return ESTILOS_PORTA.some((e) => e.id === v) && v !== ESTILO_PORTA_POR_OMISSAO ? (v as EstiloPorta) : null;
  return ESTILOS_JANELA.some((e) => e.id === v) && v !== ESTILO_JANELA_POR_OMISSAO ? (v as EstiloJanela) : null;
}
export const nomeDoEstilo = (tipo: "porta" | "janela", id: string | null | undefined): string =>
  (tipo === "porta" ? ESTILOS_PORTA : ESTILOS_JANELA).find((e) => e.id === (id ?? (tipo === "porta" ? ESTILO_PORTA_POR_OMISSAO : ESTILO_JANELA_POR_OMISSAO)))?.nome ?? "";
