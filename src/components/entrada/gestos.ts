// O login visto pela ovelha: o que se está a fazer no formulário passa a gesto (palco.ts).
import { useEffect } from "react";
import { gestoDoLogin, palco } from "./palco";

export type CampoComFoco = "email" | "password" | null;
export function useGestoDoLogin(o: { aEnviar: boolean; campo: CampoComFoco; aMostrar: boolean; recuperar: boolean }) {
  const gesto = gestoDoLogin(o);
  useEffect(() => { palco.definir({ gesto }); }, [gesto]);
  useEffect(() => () => palco.definir({ gesto: "livre", olhar: null }), []);
}

let regua: CanvasRenderingContext2D | null = null;
/** Onde acaba o que se escreveu, no ecrã: é para aí que a ovelha olha. */
export function fimDoTexto(el: HTMLInputElement): { x: number; y: number } {
  const r = el.getBoundingClientRect(), e = getComputedStyle(el);
  regua ??= document.createElement("canvas").getContext("2d");
  let largo = el.value.length * 8;
  if (regua) { regua.font = `${e.fontWeight} ${e.fontSize} ${e.fontFamily}`; largo = regua.measureText(el.value).width; }
  return { x: r.left + Math.min(r.width - 16, (parseFloat(e.paddingLeft) || 0) + largo), y: r.top + r.height / 2 };
}
/** Para pôr num campo de texto: a ovelha segue o que se escreve. */
export const olharParaOCampo = {
  onSelect: (e: React.SyntheticEvent<HTMLInputElement>) => palco.definir({ olhar: fimDoTexto(e.currentTarget) }),
  onInput: (e: React.FormEvent<HTMLInputElement>) => palco.definir({ olhar: fimDoTexto(e.currentTarget) }),
};
