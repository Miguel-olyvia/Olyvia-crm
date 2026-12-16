// BMG-Services (16/12): os 13 diapositivos da proposta (pela ordem do separador Proposta, DIAPOSITIVOS em regrasLeads), desenhados
// numa tela fixa de 1280×720 (16:9) que o palco escala. Tema BMG: Jost nos títulos, Mulish no texto, azul #4462ff e as cores das
// empresas (BMGest preto, BM24 azul, BMClean azul-claro, BMConcierge índigo #5B6CF0). Capa e fecho em fundo escuro (P7).
// Os textos passam por <T> (editáveis no modo edição); os números vêm do servidor e não se editam. No 11 só preços: nunca custos.
import type { ReactNode } from "react";
import { ArrowRight, Check, Quote } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CodigoServico } from "@/hooks/bmg/tiposF2";
import { FachadaEdificio } from "../FachadaEdificio";
import type { EstiloFachada } from "../maquete/geometria";
import { fEur } from "../pecas";
import { DIAPOSITIVOS } from "../leads/regrasLeads";
import { EMPRESAS, EQUIPA, FASES_ARRANQUE, KPIS, MODELO_FM, QUEM_SOMOS, CONDICOES } from "./textosBmg";
import { Falta, T, useProposta } from "./ajustes";

export const TOTAL = DIAPOSITIVOS.length;
const ESTILOS_FACHADA: readonly EstiloFachada[] = ["azulejo", "pombalino", "moderno", "vidro"];
const estiloFachada = (e: string): EstiloFachada => (ESTILOS_FACHADA as readonly string[]).includes(e) ? (e as EstiloFachada) : "moderno";
const n2 = (i: number) => String(i).padStart(2, "0");

/** A marca BMG-Services (texto: o logótipo oficial entra quando houver o ficheiro). */
export const Marca = ({ claro }: { claro?: boolean }) => (
  <span className={cn("bmg-prop-marca", claro && "claro")}>
    <i aria-hidden="true">B</i>BMG<span>-Services</span>
  </span>
);

const ChipEmp = ({ cod, className }: { cod: CodigoServico; className?: string }) => (
  <span className={cn("bmg-prop-emp", `t-${EMPRESAS[cod].tom}`, className)}>{EMPRESAS[cod].empresa}</span>
);

/** A moldura dos diapositivos claros: kicker com o número, título editável, corpo e rodapé (marca · cliente · n/13). */
function Moldura({ i, children, className }: { i: number; children: ReactNode; className?: string }) {
  const { p } = useProposta();
  return (
    <div className={cn("bmg-prop-diapo", className)}>
      <header className="bmg-prop-cab">
        <p className="bmg-prop-kicker"><b>{n2(i)}</b>{DIAPOSITIVOS[i - 1]}</p>
        <T k={`s${n2(i)}.titulo`} rotulo="Título" as="h2" className="bmg-prop-titulo" />
      </header>
      <div className="bmg-prop-corpo">{children}</div>
      <footer className="bmg-prop-rod">
        <Marca />
        <span>{[p.nome, `Proposta ${p.numero}`].filter(Boolean).join(" · ")}</span>
        <span className="bmg-prop-pag">{n2(i)} / {TOTAL}</span>
      </footer>
    </div>
  );
}

/* 01 ------------------------------------------------------------------------------------------------------------------------ */
function D01() {
  const { p } = useProposta();
  return (
    <div className="bmg-prop-diapo escuro bmg-prop-capa">
      <div className="bmg-prop-capa-txt">
        <Marca claro />
        <T k="s01.kicker" rotulo="Subtítulo" className="bmg-prop-capa-kicker" />
        <T k="s01.titulo" rotulo="Nome do edifício" as="h1" className="bmg-prop-capa-titulo" />
        <T k="s01.morada" rotulo="Morada" className="bmg-prop-capa-morada" />
        <div className="bmg-prop-capa-serv">{p.servicos.map((s) => <ChipEmp key={s} cod={s} className="grande" />)}</div>
        <div className="bmg-prop-capa-meta">
          <T k="s01.para" rotulo="Contacto do cliente" />
          <p>Proposta {p.numero}{p.versao > 1 ? ` · versão ${p.versao}` : ""} · {p.data} · válida {p.validade}</p>
        </div>
      </div>
      <div className="bmg-prop-capa-fach">
        <FachadaEdificio m={{ pisos: p.fachada.pisos, fracoes_por_piso: p.fachada.fracoes_por_piso, estilo: estiloFachada(p.fachada.estilo), cobertura: "plana" }}
          semente={p.leadId} nome={p.nome} />
      </div>
    </div>
  );
}

/* 02 ------------------------------------------------------------------------------------------------------------------------ */
function D02() {
  return (
    <Moldura i={2}>
      <div className="bmg-prop-g2">
        <div className="bmg-prop-col">
          <T k="s02.texto" rotulo="Quem somos" className="bmg-prop-lead" />
          <T k="s02.resumo" rotulo="Resumo" className="bmg-prop-p" />
          <figure className="bmg-prop-cit">
            <Quote className="h-6 w-6" aria-hidden="true" />
            <T k="s02.citacao" rotulo="Citação" as="blockquote" />
            <figcaption>{QUEM_SOMOS.autor}</figcaption>
          </figure>
        </div>
        <div className="bmg-prop-col">
          <div className="bmg-prop-g2x2 compacto">
            {QUEM_SOMOS.argumentos.map((a, k) => (
              <div key={a.titulo} className="bmg-prop-cartao">
                <p className="bmg-prop-mini">{a.titulo}</p>
                <h3>{a.sub}</h3>
                <T k={`s02.arg${k + 1}`} rotulo={a.titulo} className="bmg-prop-p" />
              </div>
            ))}
          </div>
          <div className="bmg-prop-empresas">
            {(["S1", "S2", "S3", "S4"] as const).map((s) => (
              <div key={s}><ChipEmp cod={s} /><span>{EMPRESAS[s].servico}</span></div>
            ))}
          </div>
        </div>
      </div>
    </Moldura>
  );
}

/* 03 ------------------------------------------------------------------------------------------------------------------------ */
function D03() {
  const { p } = useProposta();
  return (
    <Moldura i={3}>
      <div className="bmg-prop-g2 l">
        <div className="bmg-prop-col">
          <figure className="bmg-prop-cit grande">
            <Quote className="h-8 w-8" aria-hidden="true" />
            <T k="s03.citacao" rotulo="A frase do cliente na R1" as="blockquote" />
          </figure>
          <T k="s03.ouvimos" rotulo="O que ouvimos" lista className="bmg-prop-lista-check" />
        </div>
        <div className="bmg-prop-col">
          <p className="bmg-prop-mini">O edifício em números</p>
          {p.factos.length ? (
            <div className="bmg-prop-factos">
              {p.factos.map((f) => (
                <div key={f.rotulo}><b>{f.valor}</b><span>{f.rotulo}</span>{f.sub ? <small>{f.sub}</small> : null}</div>
              ))}
            </div>
          ) : <Falta rotulo="dados da ficha de levantamento" />}
        </div>
      </div>
    </Moldura>
  );
}

/* 04 ------------------------------------------------------------------------------------------------------------------------ */
function D04() {
  const { p } = useProposta();
  return (
    <Moldura i={4}>
      <div className="bmg-prop-psr">
        <div className="bmg-prop-psr-cab"><span>Problema</span><span>Solução BMG</span><span>Resultado</span></div>
        {Array.from({ length: p.linhas04 }, (_, k) => (
          <div key={k} className="bmg-prop-psr-l">
            <T k={`s04.p${k + 1}`} rotulo="Problema do diagnóstico" className="c-p" />
            <ArrowRight className="seta" aria-hidden="true" />
            <T k={`s04.s${k + 1}`} rotulo="Solução" className="c-s" />
            <ArrowRight className="seta" aria-hidden="true" />
            <T k={`s04.r${k + 1}`} rotulo="Resultado esperado" className="c-r" />
          </div>
        ))}
      </div>
    </Moldura>
  );
}

/* 05 ------------------------------------------------------------------------------------------------------------------------ */
function D05() {
  const { p } = useProposta();
  return (
    <Moldura i={5}>
      <div className="bmg-prop-servs" style={{ gridTemplateColumns: `repeat(${p.servicos.length}, minmax(0, 1fr))` }}>
        {p.servicos.map((s) => (
          <div key={s} className={cn("bmg-prop-serv", `t-${EMPRESAS[s].tom}`)}>
            <ChipEmp cod={s} />
            <h3>{EMPRESAS[s].servico}</h3>
            <p className="bmg-prop-p">{EMPRESAS[s].frase}</p>
            <T k={`s05.${s}`} rotulo={`Âmbito de ${EMPRESAS[s].servico}`} lista className="bmg-prop-lista-check" />
          </div>
        ))}
      </div>
      <T k="s05.exclui" rotulo="O que não está incluído" className="bmg-prop-exclui" />
    </Moldura>
  );
}

/* 06 ------------------------------------------------------------------------------------------------------------------------ */
function D06() {
  const { p } = useProposta();
  return (
    <Moldura i={6}>
      <div className="bmg-prop-g2 l">
        <div className="bmg-prop-col">
          <T k="s06.texto" rotulo="Modelo de FM" className="bmg-prop-lead" />
          <div className="bmg-prop-g2x2 compacto">
            {MODELO_FM.pilares.map((x, k) => (
              <div key={x.titulo} className="bmg-prop-cartao"><h3>{x.titulo}</h3><T k={`s06.pilar${k + 1}`} rotulo={x.titulo} className="bmg-prop-p" /></div>
            ))}
          </div>
        </div>
        <div className="bmg-prop-hub" aria-label="Modelo de interlocutor único">
          <div className="no cliente">{p.nome || "O cliente"}</div>
          <div className="liga" aria-hidden="true" />
          <div className="no gestor"><ChipEmp cod="S1" /><b>Gestor de FM dedicado</b><span>Interlocutor único</span></div>
          <div className="liga" aria-hidden="true" />
          <div className="ramos">
            {p.servicos.filter((s) => s !== "S1").map((s) => (
              <div key={s} className={cn("no", `t-${EMPRESAS[s].tom}`)}><ChipEmp cod={s} /><span>{EMPRESAS[s].servico}</span></div>
            ))}
            <div className="no sub"><b>Parceiros</b><span>homologados</span></div>
          </div>
        </div>
      </div>
    </Moldura>
  );
}

/* 07 ------------------------------------------------------------------------------------------------------------------------ */
function D07() {
  const { p } = useProposta();
  return (
    <Moldura i={7}>
      <div className="bmg-prop-org">
        <div className="nivel topo">
          <div className="pessoa"><p className="bmg-prop-mini">Direção</p><h3>{EQUIPA.direcao}</h3><T k="s07.direcao" rotulo="Diretor de Operações" className="bmg-prop-p" /></div>
          <ArrowRight className="seta" aria-hidden="true" />
          <div className="pessoa destaque"><p className="bmg-prop-mini">O seu interlocutor</p><h3>{EQUIPA.gestor}</h3><T k="s07.gestor" rotulo="Gestor de FM" className="bmg-prop-p" /></div>
        </div>
        <div className="nivel equipas" style={{ gridTemplateColumns: `repeat(${p.servicos.length}, minmax(0, 1fr))` }}>
          {p.servicos.map((s) => (
            <div key={s} className={cn("pessoa", `t-${EMPRESAS[s].tom}`)}><ChipEmp cod={s} /><h3>{EMPRESAS[s].servico}</h3><T k={`s07.${s}`} rotulo={`Equipa de ${EMPRESAS[s].servico}`} className="bmg-prop-p" /></div>
          ))}
        </div>
      </div>
      <div className="bmg-prop-org-rod">
        <T k="s07.nota" rotulo="Nota" className="bmg-prop-p" />
        <T k="s07.comercial" rotulo="Responsável comercial" className="bmg-prop-comercial" />
      </div>
    </Moldura>
  );
}

/* 08 ------------------------------------------------------------------------------------------------------------------------ */
const horas = (h: number | null) => (h == null ? null : h < 24 ? `${h} h` : h % 24 === 0 ? `${h / 24} ${h === 24 ? "dia" : "dias"}` : `${h} h`);
function D08() {
  const { p } = useProposta();
  return (
    <Moldura i={8}>
      <div className="bmg-prop-g2 r">
        <div className="bmg-prop-col">
          <T k="s08.texto" rotulo="Níveis de serviço" className="bmg-prop-lead" />
          <T k="s08.piquete" rotulo="Piquete e urgências" className="bmg-prop-nota" />
        </div>
        <div className="bmg-prop-sla">
          <div className="cab"><span>Serviço</span><span>Urgente</span><span>Normal</span></div>
          {p.sla.length ? p.sla.map((x) => (
            <div key={x.codigo} className="lin">
              <span><ChipEmp cod={x.codigo} /> {x.servico}</span>
              <b>{horas(x.urgente_h) ?? <Falta rotulo="tempo" />}</b>
              <b>{horas(x.normal_h) ?? <Falta rotulo="tempo" />}</b>
            </div>
          )) : <div className="lin"><Falta rotulo="SLA do orçamento (calcule o orçamento)" /></div>}
          <p className="rodape">Tempo máximo de resposta, escrito no contrato de cada serviço.</p>
        </div>
      </div>
    </Moldura>
  );
}

/* 09 ------------------------------------------------------------------------------------------------------------------------ */
function D09() {
  return (
    <Moldura i={9}>
      <ol className="bmg-prop-tempo">
        {FASES_ARRANQUE.map((f, k) => (
          <li key={f.dia}>
            <span className="dia">{f.dia}</span>
            <i aria-hidden="true" />
            <h3>{f.titulo}</h3>
            <T k={`s09.f${k + 1}`} rotulo={f.titulo} className="bmg-prop-p" />
          </li>
        ))}
      </ol>
      <T k="s09.nota" rotulo="Compromisso" className="bmg-prop-faixa" />
    </Moldura>
  );
}

/* 10 ------------------------------------------------------------------------------------------------------------------------ */
function D10() {
  const { p } = useProposta();
  return (
    <Moldura i={10}>
      <div className="bmg-prop-kpi-topo">
        <T k="s10.texto" rotulo="Reporting" className="bmg-prop-lead" />
        <T k="s10.reporting" rotulo="Requisitos de reporting do cliente" className="bmg-prop-nota" />
      </div>
      <div className="bmg-prop-kpis" style={{ gridTemplateColumns: p.servicos.map((s) => (s === "S1" ? "1.35fr" : "1fr")).join(" ") }}>
        {p.servicos.map((s) => (
          <div key={s} className={cn("grupo", `t-${EMPRESAS[s].tom}`)}>
            <p className="cab"><ChipEmp cod={s} /><span>{EMPRESAS[s].servico}</span></p>
            <ul>
              {KPIS[s].map((x) => (
                <li key={x.indicador}><span>{x.indicador}</span><b>{x.meta}</b><small>{x.freq}</small></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Moldura>
  );
}

/* 11 ------------------------------------------------------------------------------------------------------------------------ */
function D11() {
  const { p } = useProposta();
  return (
    <Moldura i={11}>
      {p.pacotes ? (
        <div className="bmg-prop-pacotes" data-testid="bmg-prop-pacotes">
          {p.pacotes.map((k) => (
            <div key={k.nivel} className={cn("bmg-prop-pacote", k.recomendado && "rec")} data-nivel={k.nivel}>
              {k.recomendado ? <span className="selo">Recomendado</span> : null}
              {k.nome !== k.nivel ? <p className="bmg-prop-mini">{k.nivel}</p> : <p className="bmg-prop-mini">Pacote</p>}
              <h3>{k.nome}</h3>
              {k.descricao ? <p className="bmg-prop-p">{k.descricao}</p> : null}
              <p className="preco"><b>{fEur(k.preco_mensal)}</b><span>/mês</span></p>
              <p className="anual">{fEur(k.preco_anual)} por ano</p>
              <ul>
                {(["S1", "S2", "S3", "S4"] as const).filter((s) => k.servicos.includes(s)).map((s) => (
                  <li key={s}><Check className="h-4 w-4" aria-hidden="true" />{EMPRESAS[s].servico}<ChipEmp cod={s} /></li>
                ))}
              </ul>
              {k.desconto_pct > 0 ? <p className="desc">Inclui desconto de integração de {k.desconto_pct.toLocaleString("pt-PT")} %</p> : null}
            </div>
          ))}
        </div>
      ) : <Falta rotulo="os três pacotes (o orçamento ainda não está calculado)" className="grande" />}
      <div className="bmg-prop-inv-rod">
        <T k="s11.recomendacao" rotulo="Recomendação" className="bmg-prop-p forte" />
        <T k="s11.nota" rotulo="Nota" className="bmg-prop-p" />
      </div>
    </Moldura>
  );
}

/* 12 ------------------------------------------------------------------------------------------------------------------------ */
function D12() {
  const { p } = useProposta();
  return (
    <Moldura i={12}>
      <div className="bmg-prop-conds">
        {CONDICOES.map((c, k) => (
          <div key={c.titulo}><h3>{c.titulo}</h3><T k={`s12.c${k + 1}`} rotulo={c.titulo} className="bmg-prop-p" /></div>
        ))}
      </div>
      <div className="bmg-prop-validade"><b>Validade da proposta</b><span>{p.validade}</span></div>
    </Moldura>
  );
}

/* 13 ------------------------------------------------------------------------------------------------------------------------ */
function D13() {
  const { p } = useProposta();
  return (
    <div className="bmg-prop-diapo escuro bmg-prop-fecho">
      <p className="bmg-prop-kicker"><b>13</b>{DIAPOSITIVOS[12]}</p>
      <T k="s13.titulo" rotulo="Título" as="h2" className="bmg-prop-titulo" />
      <T k="s13.passos" rotulo="Próximos passos" lista className="bmg-prop-passos" />
      <T k="s13.frase" rotulo="Frase de fecho" className="bmg-prop-fecho-frase" />
      <div className="bmg-prop-fecho-rod">
        <div>
          <p className="bmg-prop-mini">O seu contacto</p>
          <T k="s13.contacto" rotulo="Nome do responsável" className="bmg-prop-contacto" />
          <T k="s13.contactoDados" rotulo="telefone e email" className="bmg-prop-p" />
        </div>
        <div className="dir">
          <Marca claro />
          <p>{[p.nome, `Proposta ${p.numero}`].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
    </div>
  );
}

export const COMPONENTES = [D01, D02, D03, D04, D05, D06, D07, D08, D09, D10, D11, D12, D13] as const;

/** Um diapositivo pelo índice (0–12). */
export function Diapositivo({ i }: { i: number }) {
  const C = COMPONENTES[Math.max(0, Math.min(TOTAL - 1, i))]!;
  return <C />;
}
