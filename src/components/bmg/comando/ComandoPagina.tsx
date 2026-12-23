// BMG-Services (23/12): o Comando (/edificios/comando), o ecrã de quem gere: as decisões à espera, cada uma com a proposta feita, e a
// ligação ao módulo onde vive cada assunto. Nada se grava sem carregar em «Aprovar», e a última aprovação pode ser anulada.
// Abre a quem distribui trabalho pelas equipas (bmg.equipas.editar); cada leitura e cada gravação respeita as permissões da pessoa.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, RotateCcw, Wand2 } from "lucide-react";
import { useAprovar, useComando, useDispensadas } from "@/hooks/bmg/useComando";
import { Carregando, EmPreparacao, ErroLeitura } from "../pecas";
import { FachadaEdificio } from "../FachadaEdificio";
import { KpiRico, hojeExtenso } from "../pecasVisuais";
import { Feitos, FolhaSemana, ListaDecisoes } from "./pecasComando";
import { LIMITE_CARGA, cargaPct, contar, decisoes, primeiro, pronto, type Escolhas } from "./regrasComando";

/** Quantos edifícios cabem na rua do topo (os com mais decisões primeiro). */
const NA_RUA = 9;

export function ComandoPagina() {
  const c = useComando(), d = c.dados, disp = useDispensadas(), ap = useAprovar();
  const [esc, setEsc] = useState<Escolhas>({}), [semana, setSemana] = useState(false);
  const rua = useRef<HTMLUListElement>(null);
  useEffect(() => { const antes = document.title; document.title = "Olyvia · Comando"; return () => { document.title = antes; }; }, []);

  const todas = useMemo(() => (d ? decisoes(d, esc) : []), [d, esc]);
  const ds = useMemo(() => todas.filter((x) => !disp.dispensadas.includes(x.id)), [todas, disp.dispensadas]);
  const deLado = todas.length - ds.length;
  const dispensados = useMemo(() => new Set(todas.filter((x) => disp.dispensadas.includes(x.id)).flatMap((x) => x.itens.map((i) => i.id))), [todas, disp.dispensadas]);
  const comProposta = ds.filter((x) => x.itens.length), ligacoes = ds.filter((x) => !x.itens.length);
  const prontas = comProposta.reduce((a, x) => a + x.itens.filter(pronto).length, 0);
  const edificios = useMemo(() => c.edificios.map((e) => { const l = ds.filter((x) => x.edificios.includes(e.id)); return { e, n: l.length, mau: l.some((x) => x.tom === "mau") }; })
    .sort((a, b) => Number(b.mau) - Number(a.mau) || b.n - a.n || a.e.nome.localeCompare(b.e.nome, "pt")).slice(0, NA_RUA), [c.edificios, ds]);

  // cada fachada ocupa a largura toda: recorta-se o SVG ao desenho
  useEffect(() => {
    rua.current?.querySelectorAll("svg").forEach((s) => {
      try { const b = s.getBBox(); if (b.width && b.height) { s.setAttribute("viewBox", `${b.x} ${b.y} ${b.width} ${b.height}`); s.setAttribute("preserveAspectRatio", "xMidYMax meet"); } } catch { /* sem medida */ }
    });
  }, [edificios]);

  if (c.emPreparacao) return <EmPreparacao texto="O Comando ainda não está ligado à base de dados." />;
  if (c.erro) return <ErroLeitura erro={c.erro} aoTentar={c.recarregar} />;
  if (!d) return <Carregando texto="A preparar as decisões…" />;

  const livres = d.servicos.filter((s) => !s.pessoa_id && s.tipo !== "turno").length;
  const vagos = d.servicos.filter((s) => !s.pessoa_id && s.tipo === "turno").length;
  const atraso = d.servicos.filter((s) => s.atraso).length;
  const topo = d.pessoas.map((p) => ({ p, n: cargaPct(d, p.pessoa_id) })).sort((a, b) => b.n - a.n)[0];
  return (
    <div className="cmd-pagina" data-testid="bmg-comando">
      <section className="cmd-heroi">
        <p>{hojeExtenso()}</p>
        <h1 tabIndex={-1}>
          {ds.length ? <>{contar(ds.length, "decisão", "decisões")} para tomar.<br /><span>{prontas ? contar(prontas, "proposta já pronta.", "propostas já prontas.") : "Estas precisam de si."}</span></>
            : <>Está tudo tratado.<br /><span>Não há nada à espera de decisão.</span></>}
        </h1>
        {edificios.length ? (
          <ul className="cmd-rua" ref={rua} aria-label="Edifícios">
            {edificios.map(({ e, n, mau }) => (
              <li key={e.id}><Link to={`/edificios/${encodeURIComponent(e.id)}`} title={`${e.nome}: ${n ? contar(n, "decisão", "decisões") : "tudo tratado"}`}>
                <em data-tom={n ? (mau ? "mau" : "aviso") : "ok"}>{n || "✓"}<span className="sr-only"> {n === 1 ? "decisão em" : n ? "decisões em" : "tudo tratado em"} </span></em>
                <span>{e.nome.replace(/^(Edifício|Residência|Torre) /, "")}</span>
                <FachadaEdificio m={e.maquete} semente={e.id} semRua decorativa />
              </Link></li>
            ))}
          </ul>
        ) : null}
      </section>

      {c.falhas.length ? <p className="cmd-falhas" role="status"><AlertTriangle className="h-4 w-4 flex-none" aria-hidden="true" />Não foi possível ler {c.falhas.join(", ")}. As propostas podem estar incompletas.</p> : null}

      <div className="cmd-kpis">
        <KpiRico rotulo="Serviços sem ninguém" valor={livres} tom={livres ? "alerta" : "ok"} />
        <KpiRico rotulo="Turnos vagos" valor={vagos} tom={vagos ? "alerta" : "ok"} />
        <KpiRico rotulo="Em atraso" valor={atraso} tom={atraso ? "alerta" : "ok"} />
        <KpiRico rotulo="Pessoa com mais carga" valor={`${topo?.n ?? 0}%`} sub={topo?.n ? primeiro(topo.p.nome) : undefined} tom={(topo?.n ?? 0) >= LIMITE_CARGA ? "alerta" : "ok"} />
      </div>

      {comProposta.length ? (
        <section aria-labelledby="cmd-decidir">
          <div className="cmd-cab"><h2 id="cmd-decidir">Para decidir</h2><button type="button" className="cmd-btn pri" onClick={() => setSemana(true)}><Wand2 className="h-4 w-4" aria-hidden="true" />Planear a semana</button></div>
          <div className="cmd-lista"><ListaDecisoes d={d} ds={comProposta} esc={esc} setEsc={setEsc} ap={ap} disp={disp} /></div>
        </section>
      ) : null}
      {ligacoes.length ? (
        <section aria-labelledby="cmd-modulos">
          <div className="cmd-cab"><h2 id="cmd-modulos">Noutros módulos</h2></div>
          <div className="cmd-lista"><ListaDecisoes d={d} ds={ligacoes} esc={esc} setEsc={setEsc} ap={ap} disp={disp} /></div>
        </section>
      ) : null}
      {deLado ? <p className="cmd-sub">{contar(deLado, "decisão posta", "decisões postas")} de lado. <button type="button" className="cmd-repor" onClick={disp.repor}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />Voltar a mostrar</button></p> : null}
      <Feitos ap={ap} />
      {semana ? <FolhaSemana d={d} esc={esc} setEsc={setEsc} ap={ap} dispensados={dispensados} aoFechar={() => setSemana(false)} /> : null}
    </div>
  );
}

export default ComandoPagina;
