// BMG-Services (fase 1): a banda de herói da ficha do edifício (hero-ed do protótipo): «tipo · zona · construído em …», nome e
// morada; chips de nível, modelo, empresa gestora e serviços; «Ver na rua (Street View)» e «Ver no mapa» (em cima, à direita) só com
// coordenadas;
// a linha «Hoje: …» (ocorrências, revisões, limpezas em atraso e encomendas na portaria, estas só a quem vê a área) e os números em vidro (Pisos, Caves, Frações, Cliente, Gestor FM); a fachada SVG à direita.
// «Material debitado» fica de fora: a ficha (bmg_ler_edificio) ainda não traz a soma do custo do material.
import { Footprints, MapPinned } from "lucide-react";
import { ROTULO_ESTADO_EDIFICIO, type FichaEdificio } from "@/hooks/bmg/tipos";
import { ChipEmpresa, ChipNivel, ChipServico, FachadaEdificio, LinhaHoje, Selo } from "../pecas";
import { enderecosMapa, textoHoje, type HojeOperacao } from "./regrasFicha";
import "./ficha.css";

const inteiro = (v: unknown): number => { const n = parseInt(String(v ?? ""), 10); return Number.isFinite(n) ? n : 0; };

/** Os números do herói (puro, para testar). */
export function numerosHeroi(f: FichaEdificio): { rotulo: string; valor: string }[] {
  const b = f.edificio;
  const m = b.maquete;
  const pisos = Math.max(0, inteiro(m?.pisos));
  const fpp = Math.max(1, inteiro(m?.fracoes_por_piso) || 1);
  return [
    { rotulo: "Pisos", valor: m ? `${pisos} + r/c` : "—" },
    { rotulo: "Caves", valor: m ? String(Math.max(0, inteiro(m.caves))) : "—" },
    { rotulo: "Frações", valor: m ? String(pisos * fpp) : "—" },
    { rotulo: "Cliente", valor: b.admin_nome || "—" },
    { rotulo: "Gestor FM", valor: b.gestor_nome || "—" },
  ];
}

export function HeroiEdificio({ ficha, hojeOperacao }: { ficha: FichaEdificio; hojeOperacao?: HojeOperacao }) {
  const b = ficha.edificio;
  const ano = b.maquete?.ano;
  const sobre = [b.tipo, b.zona || "Lisboa"].filter(Boolean).join(" · ") + (ano ? ` · construído em ${ano}` : "");
  const gestora = b.dono_nome_curto ?? (ficha.empresas ?? []).find((e) => e.papel === "gestor")?.nome_curto ?? null;
  const mapa = enderecosMapa(b.lat, b.lng);
  const hoje = textoHoje(ficha, undefined, hojeOperacao);
  return (
    <section className="bmg-heroi bmg-heroi-ed bmg-entra" aria-labelledby="bmg-ed-titulo">
      <div className="bmg-heroi-malha" aria-hidden="true" />
      {mapa ? (
        <div className="bmg-heroi-mapa">
          <a className="bmg-btn-vidro" href={mapa.rua} target="_blank" rel="noopener noreferrer"><Footprints className="h-4 w-4" aria-hidden="true" />Ver na rua (Street View)<span className="sr-only"> (abre noutro separador)</span></a>
          <a className="bmg-btn-vidro" href={mapa.mapa} target="_blank" rel="noopener noreferrer"><MapPinned className="h-4 w-4" aria-hidden="true" />Ver no mapa<span className="sr-only"> (abre noutro separador)</span></a>
        </div>
      ) : null}
      <span className="bmg-heroi-fach" aria-hidden="true">
        <FachadaEdificio m={b.maquete} semente={b.id} decorativa semRua />
      </span>
      <div className="bmg-heroi-txt">
        <p className="bmg-heroi-sobre">{sobre}</p>
        <h1 id="bmg-ed-titulo" tabIndex={-1} className="focus:outline-none">{b.nome}</h1>
        {b.morada ? <p className="bmg-heroi-texto">{b.morada}</p> : null}
        <div className="bmg-heroi-chips">
          <ChipNivel nivel={b.nivel} />
          {b.modelo ? <span className="bmg-chip e-gest">{b.modelo === "residencial" ? "Residencial" : b.modelo === "corporate" ? "Corporate" : b.modelo}</span> : null}
          {gestora ? <ChipEmpresa nome={gestora} /> : null}
          {(b.servicos ?? []).map((s) => <ChipServico key={s} s={s} />)}
          {b.estado && b.estado !== "ativo" ? <Selo tom={b.estado === "em_arranque" ? "info" : "neutral"}>{ROTULO_ESTADO_EDIFICIO[b.estado]}</Selo> : null}
        </div>
        <LinhaHoje quente={hoje.quente}>Hoje: {hoje.texto}</LinhaHoje>
        <dl className="bmg-fstats">
          {numerosHeroi(ficha).map((n) => <div key={n.rotulo}><dt>{n.rotulo}</dt><dd className="bmg-num">{n.valor}</dd></div>)}
        </dl>
      </div>
    </section>
  );
}
