// BMG-Services (23/12): o Comando (/edificios/comando), o ecrã de quem gere: as decisões à espera, cada uma com a proposta feita, e a
// ligação ao módulo onde vive cada assunto. Nada se grava sem carregar em «Aprovar», e a última aprovação pode ser anulada.
// A caixa de texto percebe frases curtas (ensaio.ts): uma falta mostra logo quem cobre, uma ocorrência abre o formulário já preenchido.
// «E se…?» experimenta faltas e aprovações sem gravar nada; no fim deita-se fora ou fica a valer.
// Abre a quem distribui trabalho pelas equipas (bmg.equipas.editar); cada leitura e cada gravação respeita as permissões da pessoa.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, FlaskConical, RotateCcw, Sparkles, UserX, Wand2, X } from "lucide-react";
import { useAprovar, useComando, useDispensadas, useRascunho } from "@/hooks/bmg/useComando";
import { Carregando, EmPreparacao, ErroLeitura, PERM_BMG, useTemBmg } from "../pecas";
import { FormOcorrencia } from "../ocorrencias/FormOcorrencia";
import { FachadaEdificio } from "../FachadaEdificio";
import { KpiRico, hojeExtenso } from "../pecasVisuais";
import { BarraEnsaio } from "./BarraEnsaio";
import { comFaltas, numeros, perceber, sugestoes, type Pedido } from "./ensaio";
import { RegistarFalta } from "./RegistarFalta";
import { Feitos, FolhaSemana, ListaDecisoes, type Aprovar } from "./pecasComando";
import { LIMITE_CARGA, aplicar, cargaPct, contar, decisoes, primeiro, pronto, textoDia, trabalhoDeQuemFalta, type Escolhas, type FaltaDita } from "./regrasComando";

/** Quantos edifícios cabem na rua do topo (os com mais decisões primeiro). */
const NA_RUA = 9;

export function ComandoPagina() {
  const c = useComando(), vivo = c.dados, disp = useDispensadas(), apVivo = useAprovar(), { ditas, ensaio, mudar } = useRascunho(), tem = useTemBmg();
  const d = useMemo(() => (vivo && ensaio ? [...ensaio.lotes].reverse().flatMap((l) => l.itens).reduce(aplicar, comFaltas(vivo, ensaio.faltas)) : vivo), [vivo, ensaio]);
  /** No ensaio, aprovar e anular só mexem no ensaio. */
  const ap: Aprovar = ensaio ? {
    ocupado: apVivo.ocupado, feitos: ensaio.lotes.map((l) => ({ titulo: l.titulo, em: l.em, n: l.itens.length, desfazer: [] })),
    aprovar: async (titulo, itens) => { mudar((r) => (r.ensaio ? { ...r, ensaio: { ...r.ensaio, lotes: [{ titulo, em: Date.now(), itens: [...itens] }, ...r.ensaio.lotes] } } : r)); return itens.length; },
    anular: async () => mudar((r) => (r.ensaio ? { ...r, ensaio: { ...r.ensaio, lotes: r.ensaio.lotes.slice(1) } } : r)),
  } : apVivo;
  const [frase, setFrase] = useState(""), [aviso, setAviso] = useState(""), [foco, setFoco] = useState<string | null>(null);
  const [nova, setNova] = useState<Extract<Pedido, { tipo: "ocorrencia" }> | null>(null);
  const [aRegistar, setARegistar] = useState<FaltaDita | null>(null);
  const [esc, setEsc] = useState<Escolhas>({}), [semana, setSemana] = useState(false);
  const rua = useRef<HTMLUListElement>(null);
  useEffect(() => { const antes = document.title; document.title = "Olyvia · Comando"; return () => { document.title = antes; }; }, []);

  const todas = useMemo(() => (d ? decisoes(d, esc) : []), [d, esc]);
  const ds = useMemo(() => todas.filter((x) => (ensaio && x.itens.length) || !disp.dispensadas.includes(x.id)), [todas, disp.dispensadas, ensaio]);
  const deLado = todas.length - ds.length;
  const dispensados = useMemo(() => new Set(todas.filter((x) => !ds.includes(x) && disp.dispensadas.includes(x.id)).flatMap((x) => x.itens.map((i) => i.id))), [todas, ds, disp.dispensadas]);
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

  // a falta acabada de dizer: o cartão dela abre e vem para a vista
  useEffect(() => { if (foco) document.querySelector(`[data-pessoa="${CSS.escape(foco)}"]`)?.scrollIntoView?.({ behavior: "smooth", block: "start" }); }, [foco, ditas, ensaio]);

  if (c.emPreparacao) return <EmPreparacao texto="O Comando ainda não está ligado à base de dados." />;
  if (c.erro) return <ErroLeitura erro={c.erro} aoTentar={c.recarregar} />;
  if (!d || !vivo) return <Carregando texto="A preparar as decisões…" />;

  const nome = (id: string) => primeiro(d.pessoas.find((p) => p.pessoa_id === id)?.nome);
  const quando = (f: FaltaDita) => (f.de === f.ate ? textoDia(f.de, d.hoje) : `de ${textoDia(f.de, d.hoje)} até ${textoDia(f.ate, d.hoje)}`);
  const podeFalta = tem("hr.assiduidade.faltas.edit"), pessoaAFaltar = aRegistar && vivo.pessoas.find((p) => p.pessoa_id === aRegistar.pessoa_id);
  const tirarDita = (f: FaltaDita) => mudar((r) => ({ ...r, ditas: r.ditas.filter((x) => !(x.pessoa_id === f.pessoa_id && x.de === f.de && x.ate === f.ate)) }));
  const podeOcorrencia = tem(PERM_BMG.ocorrenciasCriar) && tem(PERM_BMG.edificiosVer);
  const pedir = (texto: string) => {
    const r = perceber(d, texto, !!ensaio);
    setAviso("");
    if (r.tipo === "erro") return setAviso(r.texto);
    if (r.tipo === "ocorrencia" && !podeOcorrencia) return setAviso("Não tem permissão para registar ocorrências.");
    setFrase("");
    if (r.tipo === "semana") return setSemana(true);
    if (r.tipo === "ocorrencia") return setNova(r);
    const f = { pessoa_id: r.pessoa_id, de: r.de, ate: r.ate }, igual = (x: FaltaDita) => x.pessoa_id === f.pessoa_id && x.de === f.de && x.ate === f.ate;
    if (!trabalhoDeQuemFalta(comFaltas(d, [f]), f)) {
      setAviso(`${nome(f.pessoa_id)} não tem trabalho que possa passar a outra pessoa ${quando(f)}: não é preciso mudar nada.`);
      // sem trabalho a cobrir, a falta só interessa a quem a pode registar no RH
      if (ensaio || !podeFalta) return;
    }
    mudar((x) => (x.ensaio ? { ...x, ensaio: { ...x.ensaio, faltas: [...x.ensaio.faltas.filter((k) => !igual(k)), f] } } : { ...x, ditas: [...x.ditas.filter((k) => !igual(k)), f] }));
    setFoco(f.pessoa_id);
  };
  const ficar = async () => {
    if (!ensaio) return;
    const itens = [...ensaio.lotes].reverse().flatMap((l) => l.itens);
    if (!(await apVivo.aprovar("Ensaio passado a valer", itens))) return;
    // as faltas experimentadas passam a faltas ditas: continuam por registar no RH
    mudar((r) => ({ ditas: [...r.ditas, ...ensaio.faltas], ensaio: null }));
  };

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
        <form className="cmd-frase" onSubmit={(e) => { e.preventDefault(); if (frase.trim()) pedir(frase); }}>
          <Sparkles className="h-5 w-5" aria-hidden="true" />
          <input value={frase} maxLength={200} onChange={(e) => { setFrase(e.target.value); setAviso(""); }} aria-label={ensaio ? "O que quer experimentar" : "Diga o que aconteceu"} placeholder={ensaio ? "E se alguém faltar 3 dias?" : "Diga o que aconteceu: quem faltou, ou o que avariou e onde"} />
          <button type="submit" className="cmd-btn pri" disabled={!frase.trim()}>{ensaio ? "Experimentar" : "Resolver"}</button>
        </form>
        <p className="cmd-aviso-frase" role="alert">{aviso}</p>
        <div className="cmd-sugestoes">
          {sugestoes(d, !!ensaio, podeOcorrencia).map((s) => <button key={s} type="button" onClick={() => pedir(s)}>{s}</button>)}
          {ensaio ? null : <button type="button" onClick={() => { setAviso(""); setFrase(""); mudar((r) => ({ ...r, ensaio: { faltas: [], lotes: [] } })); }}><FlaskConical className="h-4 w-4" aria-hidden="true" />E se…?</button>}
        </div>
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

      {ensaio ? <BarraEnsaio antes={numeros(vivo)} depois={numeros(d)} faltas={ensaio.faltas.map((f) => `${nome(f.pessoa_id)} falta ${quando(f)}`)} mudancas={ensaio.lotes.reduce((a, l) => a + l.itens.length, 0)} ocupado={apVivo.ocupado}
        aoTirarFalta={(k) => mudar((r) => (r.ensaio ? { ...r, ensaio: { lotes: [], faltas: r.ensaio.faltas.filter((_, i) => i !== k) } } : r))}
        aoDeitarFora={() => { setAviso(""); mudar((r) => ({ ...r, ensaio: null })); }} aoFicar={() => void ficar()} /> : null}
      {!ensaio && vivo.ditas?.length ? (
        <ul className="cmd-ditas" aria-label="Faltas por registar no RH">
          {vivo.ditas.map((f) => (
            <li key={`${f.pessoa_id}${f.de}${f.ate}`}><UserX className="h-4 w-4 flex-none" aria-hidden="true" /><span><b>{nome(f.pessoa_id)}</b> falta {quando(f)}. Ainda não está no RH.</span>
              {podeFalta ? <button type="button" className="cmd-btn" onClick={() => setARegistar(f)}>Registar no RH</button> : d.pode.verAusencias ? <Link to="/rh-exemplo/assiduidade-e-ausencias?dominio=ausencias" className="cmd-repor">Registar no RH</Link> : null}
              <button type="button" className="cmd-btn so" aria-label={`Retirar a falta de ${nome(f.pessoa_id)}`} onClick={() => tirarDita(f)}><X className="h-4 w-4" aria-hidden="true" /></button></li>
          ))}
        </ul>
      ) : null}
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
          <div className="cmd-lista"><ListaDecisoes d={d} ds={comProposta} esc={esc} setEsc={setEsc} ap={ap} disp={ensaio ? undefined : disp} foco={foco} /></div>
        </section>
      ) : null}
      {ligacoes.length ? (
        <section aria-labelledby="cmd-modulos">
          <div className="cmd-cab"><h2 id="cmd-modulos">Noutros módulos</h2></div>
          <div className="cmd-lista"><ListaDecisoes d={d} ds={ligacoes} esc={esc} setEsc={setEsc} ap={ap} disp={disp} /></div>
        </section>
      ) : null}
      {deLado ? <p className="cmd-sub">{contar(deLado, "decisão posta", "decisões postas")} de lado. <button type="button" className="cmd-repor" onClick={disp.repor}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />Voltar a mostrar</button></p> : null}
      <Feitos ap={ap} titulo={ensaio ? "O que mudou no ensaio" : undefined} />
      {aRegistar && pessoaAFaltar ? <RegistarFalta pessoa={pessoaAFaltar} falta={aRegistar} rh={c.ausenciasRh} hoje={d.hoje} aoFechar={() => setARegistar(null)} aoRegistar={() => { tirarDita(aRegistar); setARegistar(null); }} /> : null}
      {nova ? <FormOcorrencia edificioId={nova.edificio_id} inicial={nova} aoFechar={() => setNova(null)} /> : null}
      {semana ? <FolhaSemana d={d} esc={esc} setEsc={setEsc} ap={ap} dispensados={dispensados} aoFechar={() => setSemana(false)} /> : null}
    </div>
  );
}

export default ComandoPagina;
