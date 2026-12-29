// As peças comuns da entrada e do login: a barra de cima, o cartão, os campos e os botões. Tudo redondo, com sombra e sem contornos.
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Check, Eye, EyeOff, Globe } from "lucide-react";
import olyviaLogo from "@/assets/olyvia-logo.png";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { poucoMovimento } from "./carregarCena";
import { palco } from "./palco";

const LINGUAS = [["pt", "Português"], ["en", "English"], ["es", "Español"], ["fr", "Français"], ["de", "Deutsch"]] as const;

export function BotaoEntrada({ suave, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { suave?: boolean }) {
  return <button type="button" className={cn("ent-botao", suave && "ent-botao-suave", className)} {...p} />;
}

/** A barra de cima: o logótipo, a língua e (na entrada) o botão de entrar. */
export function TopoEntrada({ comEntrar }: { comEntrar?: boolean }) {
  const { t } = useTranslation(), { language, setLanguage } = useLanguage();
  return (
    <header className="ent-topo">
      <a href="#conteudo" className="ent-saltar">{t("entrada.topo.saltar")}</a>
      <Link to="/" className="ent-pilula ent-logo" aria-label={t("entrada.topo.inicio")} onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}><img src={olyviaLogo} alt="" width={105} height={33} /></Link>
      <div className="ent-pilula">
        {!comEntrar && <Link to="/" className="ent-lingua" aria-label={t("entrada.login.voltar")}><ArrowLeft aria-hidden="true" /><span className="ent-so-largo">{t("entrada.login.voltar")}</span></Link>}
        <DropdownMenu>
          <DropdownMenuTrigger className="ent-lingua" aria-label={`${t("entrada.topo.lingua")}: ${LINGUAS.find(([c]) => c === language)?.[1] ?? language}`}><Globe aria-hidden="true" />{language.toUpperCase()}</DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={10} className="ent-menu">
            {LINGUAS.map(([c, nome]) => <DropdownMenuItem key={c} lang={c} onClick={() => setLanguage(c)} className="ent-menu-item">{nome}{language === c && <Check aria-hidden="true" />}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
        {comEntrar && <Link to="/auth" className="ent-botao ent-botao-topo">{t("entrada.topo.entrar")}</Link>}
      </div>
    </header>
  );
}

/** A página do login e da família dele: a barra e um cartão. O cartão abana sempre que `abana` muda (um erro). */
export function PaginaCasa({ titulo, texto, children, abana = 0, larga }: { titulo: string; texto?: ReactNode; children?: ReactNode; abana?: number; larga?: boolean }) {
  const id = useId(), miolo = useRef<HTMLDivElement>(null);
  useEffect(() => { if (abana && !poucoMovimento()) miolo.current?.animate?.({ transform: ["none", "translateX(-.6rem) rotate(-.6deg)", "translateX(.5rem) rotate(.5deg)", "translateX(-.35rem)", "translateX(.2rem)", "none"] }, { duration: 500, easing: "ease-in-out" }); }, [abana]);
  return (
    <>
      <TopoEntrada />
      <main id="conteudo" tabIndex={-1} className="ent-casa">
        <section className={cn("ent-cartao ent-cartao-casa", larga && "ent-larga")} data-solido aria-labelledby={id}>
          <div ref={miolo}>
            <h1 id={id}>{titulo}</h1>
            {texto && <p className="ent-texto">{texto}</p>}
            {children}
          </div>
        </section>
      </main>
    </>
  );
}

export function Campo({ rotulo, nota, id, ...p }: InputHTMLAttributes<HTMLInputElement> & { rotulo: string; nota?: ReactNode; id: string }) {
  return (
    <div className="ent-campo">
      <label htmlFor={id}>{rotulo}</label>
      <input id={id} aria-describedby={nota ? `${id}-nota` : undefined} {...p} />
      {nota && <p id={`${id}-nota`} className="ent-nota">{nota}</p>}
    </div>
  );
}

/** O campo da palavra-passe. Com o cursor lá dentro, a ovelha tapa os olhos com as orelhas; a mostrar, espreita. */
export function CampoPassword({ rotulo, nota, id, mostrar, aoMostrar, aoFocar, ...p }: InputHTMLAttributes<HTMLInputElement> & { rotulo: string; nota?: ReactNode; id: string; mostrar: boolean; aoMostrar?: (v: boolean) => void; aoFocar?: (dentro: boolean) => void }) {
  const { t } = useTranslation(), [dentro, setDentro] = useState(false), campo = useRef<HTMLInputElement>(null), foco = (v: boolean) => { setDentro(v); aoFocar?.(v); };
  return (
    <div className="ent-campo" onFocus={() => foco(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) foco(false); }}>
      <label htmlFor={id}>{rotulo}</label>
      <div className="ent-com-olho">
        <input ref={campo} id={id} type={mostrar ? "text" : "password"} aria-describedby={nota ? `${id}-nota` : undefined} {...p} onInput={() => palco.reagir("tecla")} />
        {aoMostrar && <button type="button" className="ent-olho" onMouseDown={(e) => { if (document.activeElement === campo.current) e.preventDefault(); }} onClick={() => aoMostrar(!mostrar)} aria-label={t(mostrar ? "entrada.login.esconder" : "entrada.login.mostrar")}>{mostrar ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}</button>}
      </div>
      {nota && <p id={`${id}-nota`} className="ent-nota">{nota}</p>}
      {aoMostrar && !nota && <p className="ent-nota ent-segredo" data-visivel={dentro || undefined} aria-hidden="true">{t(mostrar ? "entrada.login.espreita" : "entrada.login.tapa")}</p>}
    </div>
  );
}

/** Uma espera curta (a validar um link, a ver que acesso tem a conta). */
export function EsperaCasa({ texto }: { texto?: string }) {
  return (
    <main id="conteudo" className="ent-casa">
      <div className="ent-cartao ent-espera" data-solido role="status" aria-live="polite"><OlyviaLoader size={40} />{texto && <p>{texto}</p>}</div>
    </main>
  );
}

/** Uma escolha grande: a porta, o nome e o que está lá dentro. */
export function Porta({ icone, nome, texto, onClick }: { icone: ReactNode; nome: string; texto: string; onClick: () => void }) {
  return <button type="button" className="ent-porta" onClick={onClick}>{icone}<strong>{nome}</strong><span>{texto}</span></button>;
}
