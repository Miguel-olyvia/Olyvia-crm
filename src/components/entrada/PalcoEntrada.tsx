// O mundo da entrada: um só fundo 3D por trás da página inicial, do login, da nova palavra-passe e da escolha do acesso. Vive por cima
// das rotas (App.tsx), por isso passar da entrada para o login é a câmara a viajar no mesmo planeta, sem recarregar nada.
// Sem 3D (sem WebGL, falha a carregar, poupança de dados) fica o céu em CSS e uma imagem da mesma cena.
import { Suspense, useEffect, useRef, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import "@fontsource-variable/bricolage-grotesque";
import "./entrada.css";
import { criarMotor, modoDaCena, quandoLivre } from "./carregarCena";
import type { Motor } from "./motor/motor";
import { palco } from "./palco";

export default function PalcoEntrada() {
  const { pathname } = useLocation(), lugar = pathname === "/" ? "entrada" : "casa";
  const casa = useRef<HTMLDivElement>(null), [cena, setCena] = useState<"espera" | "viva" | "sem">("espera");

  useEffect(() => { palco.definir({ lugar, gesto: "livre", olhar: null }); if (lugar === "casa") window.scrollTo(0, 0); }, [lugar]);

  useEffect(() => {
    let motor: Motor | null = null, saiu = false, desligar = () => {};
    const semCena = (e?: unknown) => { if (e) console.warn("Entrada: sem a cena 3D.", e); motor?.largar(); motor = null; desligar(); if (!saiu) setCena("sem"); };
    const cancelar = quandoLivre(() => {
      const modo = modoDaCena(); if (modo === "sem") { semCena(); return; }
      criarMotor(casa.current!, { calmo: modo === "parada", fraco: modo !== "cheia", aoPronto: () => { if (!saiu) setCena("viva"); }, aoErro: () => semCena("o contexto WebGL perdeu-se") }).then((m) => {
        if (saiu) { m.largar(); return; }
        motor = m; m.definir(palco.ler());
        const parar = palco.ouvir((e) => m.definir(e), (r) => m.reagir(r));
        const rato = (e: PointerEvent) => m.ponteiro(e.clientX, e.clientY);
        // um toque fora dos botões, dos campos e dos cartões é com a cena: na ovelha ou no chão
        const toque = (e: MouseEvent) => { if (e.target instanceof Element && !e.target.closest("a,button,input,label,select,[role=menu],[data-solido]")) m.tocar(e.clientX, e.clientY); };
        window.addEventListener("pointermove", rato, { passive: true }); window.addEventListener("pointerdown", rato, { passive: true }); window.addEventListener("click", toque);
        desligar = () => { parar(); window.removeEventListener("pointermove", rato); window.removeEventListener("pointerdown", rato); window.removeEventListener("click", toque); };
      }).catch(semCena);
    });
    return () => { saiu = true; cancelar(); desligar(); motor?.largar(); motor = null; palco.repor(); };
  }, []);

  return (
    <div className="entrada" data-lugar={lugar} data-cena={cena}>
      <div className="ent-ceu" aria-hidden="true" />
      <div ref={casa} className="ent-cena" aria-hidden="true" />
      <Suspense fallback={null}><Outlet /></Suspense>
    </div>
  );
}
