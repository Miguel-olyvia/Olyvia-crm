// A entrada pública da Olyvia: um planeta pequeno onde a ovelha anda. O scroll faz o planeta rolar e o dia passar; cada ecrã é uma
// paragem (clientes, obras, edifícios, pessoas) e o último é a casa dela, à noite. A cena é do PalcoEntrada; aqui está o texto e o scroll.
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowDown } from "lucide-react";
import { BotaoEntrada, TopoEntrada } from "@/components/entrada/Pecas";
import { palco } from "@/components/entrada/palco";
import { progressoDoScroll } from "@/components/entrada/progresso";
import { useTranslation } from "@/hooks/useTranslation";

const PARAGENS = ["clientes", "obras", "edificios", "pessoas"] as const;

const Landing = () => {
  const { t } = useTranslation(), navigate = useNavigate(), caixa = useRef<HTMLElement>(null);

  useEffect(() => {
    let pedido = 0;
    const ler = () => { pedido = 0; const s = [...(caixa.current?.children ?? [])] as HTMLElement[]; palco.definir({ progresso: progressoDoScroll(window.scrollY, s.map((x) => x.offsetTop)) }); };
    const aoRolar = () => { pedido ||= requestAnimationFrame(ler); };
    ler(); window.addEventListener("scroll", aoRolar, { passive: true }); window.addEventListener("resize", aoRolar);
    return () => { cancelAnimationFrame(pedido); window.removeEventListener("scroll", aoRolar); window.removeEventListener("resize", aoRolar); };
  }, []);

  const darAVolta = () => (caixa.current?.children[1] as HTMLElement | undefined)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

  return (
    <>
      <TopoEntrada comEntrar />
      <main id="conteudo" tabIndex={-1} ref={caixa}>
        <section className="ent-paragem ent-paragem-heroi">
          <div className="ent-heroi">
            <h1>{t("entrada.hero.titulo")}</h1>
            <p>{t("entrada.hero.texto")}</p>
            <div className="ent-acoes">
              <BotaoEntrada onClick={() => navigate("/auth")}>{t("entrada.topo.entrar")}</BotaoEntrada>
              <BotaoEntrada suave onClick={darAVolta}>{t("entrada.hero.volta")}<ArrowDown aria-hidden="true" /></BotaoEntrada>
            </div>
            <p className="ent-dica">{t("entrada.hero.dica")}</p>
          </div>
        </section>
        {PARAGENS.map((p) => (
          <section key={p} className="ent-paragem">
            <div className="ent-cartao ent-cartao-paragem" data-solido>
              <h2>{t(`entrada.${p}.titulo`)}</h2>
              <p className="ent-texto">{t(`entrada.${p}.texto`)}</p>
            </div>
          </section>
        ))}
        <section className="ent-paragem ent-ultima">
          <div className="ent-cartao ent-cartao-paragem" data-solido>
            <h2>{t("entrada.casa.titulo")}</h2>
            <p className="ent-texto">{t("entrada.casa.texto")}</p>
            <BotaoEntrada onClick={() => navigate("/auth")}>{t("entrada.topo.entrar")}</BotaoEntrada>
          </div>
        </section>
      </main>
      <footer className="ent-rodape">{t("entrada.rodape", { ano: new Date().getFullYear() })}</footer>
    </>
  );
};

export default Landing;
