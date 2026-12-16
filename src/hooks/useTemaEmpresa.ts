// BMG-Services (fase 0): o tema da empresa ativa. Com tema='bmg' põe a classe `tema-bmg` no <html> (styles/tema-bmg.css), a cor
// de acento da empresa (--bmg-acento em hex e --bmg-acento-hsl em triplo HSL) e carrega as letras Jost + Mulish. Sem tema (a Mudelar,
// ou o contexto vazio) não toca em nada. Ao mudar de empresa (ou sair do Layout) tira a classe e as variáveis.
import { useEffect } from "react";
import type { OrgContexto } from "@/hooks/useOrgContexto";

export const CLASSE_TEMA_BMG = "tema-bmg";
/** BMLar Beta (16/12): a estética do site oficial da BMG (especificação, secção 19), só com o módulo bmg_estetica ligado. */
export const CLASSE_TEMA_BMG_SITE = "tema-bmg-site";
const ID_LETRAS = "bmg-letras";
// O @fontsource-variable/jost e o /mulish não estão instalados: as letras vêm do Google Fonts (a CSP de vercel.json já permite
// fonts.googleapis.com e fonts.gstatic.com), só quando uma empresa BMG está ativa.
const URL_LETRAS = "https://fonts.googleapis.com/css2?family=Jost:wght@400..700&family=Mulish:wght@400..800&display=swap";

/** #RRGGBB → "H S% L%" (o formato das variáveis de index.css). null se a cor não for válida. */
export function hexParaHsl(hex: string): string | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return null;
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((x) => parseInt(x, 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d > 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return `${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

function carregarLetras(): void {
  if (document.getElementById(ID_LETRAS)) return;
  const link = document.createElement("link");
  link.id = ID_LETRAS;
  link.rel = "stylesheet";
  link.href = URL_LETRAS;
  document.head.appendChild(link);
}

// 16/12: o Layout pode estar montado duas vezes (o ProtectedRoute mostra um Layout por dentro enquanto lê as permissões). Quando o de
// dentro saía, tirava o tema à página toda e o de fora não o voltava a pôr (as dependências não mudavam): o RH e o Overview ficavam
// roxos. Agora cada instância conta: a classe só sai quando a última instância com tema BMG sai.
let instanciasBmg = 0;
let instanciasSite = 0;

export function useTemaEmpresa(contexto: Pick<OrgContexto, "tema" | "corAcento"> & { modulos?: OrgContexto["modulos"] }): void {
  const { tema, corAcento } = contexto;
  const site = contexto.modulos?.bmg_estetica === true;
  useEffect(() => {
    if (tema !== "bmg") return;
    const raiz = document.documentElement;
    instanciasBmg += 1;
    raiz.classList.add(CLASSE_TEMA_BMG);
    if (site) {
      instanciasSite += 1;
      raiz.classList.add(CLASSE_TEMA_BMG_SITE);
    }
    const hsl = corAcento ? hexParaHsl(corAcento) : null;
    if (corAcento && hsl) {
      raiz.style.setProperty("--bmg-acento", corAcento);
      raiz.style.setProperty("--bmg-acento-hsl", hsl);
    }
    carregarLetras();
    return () => {
      instanciasBmg = Math.max(0, instanciasBmg - 1);
      if (site) instanciasSite = Math.max(0, instanciasSite - 1);
      if (instanciasSite === 0) raiz.classList.remove(CLASSE_TEMA_BMG_SITE);
      if (instanciasBmg === 0) {
        raiz.classList.remove(CLASSE_TEMA_BMG);
        raiz.style.removeProperty("--bmg-acento");
        raiz.style.removeProperty("--bmg-acento-hsl");
      }
    };
  }, [tema, corAcento, site]);
}
