// 4/12/2026 (Rúben: «nada de overlays, usamos páginas separadas por motivos de performance; ao abrir o Estúdio da obra, ele é um overlay
// que por trás tem a lista toda»). Os Estúdios do negócio (?estudio=obra | plano | medidas) abrem no lugar do negócio: o negócio por trás
// deixa de estar montado (nem se desenha nem corre). Os cartões que os abrem (AbrirEstudio*) continuam no passo; quando a página faz isto
// (EstudioEmPagina = o id do negócio aberto), eles não desenham o Estúdio por cima. Fechar volta ao negócio (o «voltar» do browser também).
import type { ReactNode } from "react";
import { usePainelUrl } from "@/lib/paramUrl";
import type { Ctx } from "./pecas";
import type { Negocio } from "./motor";
import { EstudioObra } from "./estudioObra/EstudioObra";
import { EstudioPlano } from "./estudioPlano/EstudioPlano";
import { EstudioMedidas } from "./estudioPlano/EstudioMedidas";
import { EstudioEmPagina } from "./estudioEmPaginaCtx";


/** O negócio, ou o Estúdio aberto dele no seu lugar. */
export function NegocioOuEstudio({ ctx, d, children }: { ctx: Ctx; d: Negocio; children: ReactNode }) {
  const [obra, setObra] = usePainelUrl("estudio", "obra");
  const [plano, setPlano] = usePainelUrl("estudio", "plano");
  const [medidas, setMedidas] = usePainelUrl("estudio", "medidas");
  const p = d.obra.plano;
  let estudio: ReactNode = null;
  if (obra && p && p.estado !== "por aprovar") estudio = <EstudioObra ctx={ctx} d={d} fechar={(mexeu) => setObra(false, mexeu ? { substituir: true } : undefined)} />;
  else if (plano && p) estudio = <EstudioPlano ctx={ctx} d={d} fechar={() => setPlano(false)} />;
  else if (medidas) estudio = <EstudioMedidas ctx={ctx} d={d} fechar={() => setMedidas(false)} />;
  return <EstudioEmPagina.Provider value={d.id}>{estudio ?? children}</EstudioEmPagina.Provider>;
}
