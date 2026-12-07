// 7/12 (Rúben: «continua a melhorar especialmente a parte do técnico, o ecrã que ele vai ver»): o Hoje do técnico com a obra em curso de
// exemplo (estudioObra/exemploObra.ts), sem conta, para o ver e mostrar no telemóvel sem mexer em obras reais. Tudo fica em memória.
import { useMemo, useReducer, useState } from "react";
import { acoes } from "@/emylia/motor";
import type { Ctx } from "@/emylia/pecas";
import { HojeTecnico } from "@/emylia/HojeTecnico";
import { obraDeExemplo } from "@/emylia/estudioObra/exemploObra";
import { tecnicosComTrabalho } from "@/emylia/trabalhoObra";
import "@/emylia/prototipo.css";

export default function PrototipoTecnico() {
  const S = useMemo(() => {
    const { S } = obraDeExemplo();
    S.role = "tecnico";
    S.tec = tecnicosComTrabalho(S.deals)[0] ?? S.tec;
    return S;
  }, []);
  const [, redesenhar] = useReducer((x: number) => x + 1, 0);
  const [aviso, setAviso] = useState("");
  const run = (fn: () => void) => { fn(); redesenhar(); };
  const A = useMemo(() => acoes(S, (a) => setAviso(`${a.msg}${a.sub ? " · " + a.sub : ""}`), run), [S]); // eslint-disable-line react-hooks/exhaustive-deps
  const ctx = { S, A, run, go: (fn: () => void) => () => run(fn), q: "" } as unknown as Ctx;
  return (
    <main className="pn calma pg-root min-h-screen bg-background">
      <p className="mx-auto max-w-2xl px-4 pt-4 text-xs font-semibold uppercase tracking-[0.16em] text-primary sm:px-8">Protótipo · dados de exemplo</p>
      <HojeTecnico {...ctx} />
      <p role="status" className="sr-only">{aviso}</p>
    </main>
  );
}
