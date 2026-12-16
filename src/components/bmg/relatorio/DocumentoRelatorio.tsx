// BMG-Services (fase 5): o documento do relatório mensal tal como o cliente o recebe (vRelatorio do protótipo): marca BMG-Services,
// herói do edifício, resumo do mês (o automático + o que o gestor escreveu), indicadores, estado dos espaços, ocorrências, riscos,
// decisões pendentes, próximo mês e o rodapé do gestor FM. Só mostra o que o servidor pôs no documento (nunca custos internos:
// o material é só uma contagem). Usado na ficha (rascunho ao vivo ou enviado), na pré-visualização da gestão e no portal do cliente.
import type { DadosFachada } from "../FachadaEdificio";
import { Anel, FachadaEdificio, fData } from "../pecas";
import { nomeMes } from "@/hooks/bmg/useRelatorio";
import type { DocumentoRelatorio as Doc, LinhaDocumento } from "@/hooks/bmg/tiposF5";
import "../documento.css";

const ESTADO_ESPACO = { conforme: ["Conforme", "v"], acompanhamento: ["Em acompanhamento", "a"], atencao: ["Atenção", "r"] } as const;

export const MarcaBmg = () => (
  <span className="rel-marca"><span className="bmg-logo" aria-hidden="true">BMG</span><span>BMG-Services</span></span>
);

const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const fEur = (v: number) => v.toLocaleString("pt-PT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

function valorKpi(v: number | null, unidade: string): string {
  if (v == null) return "Sem dados";
  if (unidade === "/10") return Number(v).toLocaleString("pt-PT", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${Math.round(Number(v))} ${unidade}`.trim();
}

function detalheLinha(x: LinhaDocumento): string {
  const partes = [x.detalhe ?? ""];
  if (x.valor != null && Number.isFinite(Number(x.valor)) && Number(x.valor) > 0) partes.push(fEur(Number(x.valor)));
  if (x.data && !x.detalhe?.includes(fData(x.data))) partes.push(fData(x.data));
  return partes.filter(Boolean).join(" · ");
}

export function DocumentoRelatorio({ doc, versao, enviadoEm, retificacao, rascunho }: {
  doc: Doc;
  versao?: number | null;
  enviadoEm?: string | null;
  retificacao?: string | null;
  /** Rascunho ao vivo: o selo diz que os números ainda mudam. */
  rascunho?: boolean;
}) {
  const e = doc.edificio;
  const mes = maiuscula(nomeMes(doc.mes));
  const resumo = [doc.resumo_auto, doc.resumo_gestor].filter(Boolean).join(" ");
  return (
    <article className="bmg-doc relatorio" aria-label={`Relatório mensal de ${nomeMes(doc.mes)} · ${e.nome}`} data-testid="bmg-documento-relatorio">
      <header className="rel-cab">
        <MarcaBmg />
        <div className="rel-meta">
          <span>Relatório mensal de Facility Management</span>
          <b>{mes}</b>
          {rascunho ? <span>Rascunho · os números são calculados ao vivo</span>
            : versao ? <span>Versão {versao}{enviadoEm ? ` · enviado a ${fData(enviadoEm)}` : ""}</span> : null}
        </div>
      </header>
      {retificacao ? <p className="rel-retif"><b>Retificação:</b> {retificacao}</p> : null}
      <section className="rel-hero">
        <div>
          {e.cliente ? <p className="rel-sob">{e.cliente}</p> : null}
          <h1>{e.nome}</h1>
          <p>{e.morada ?? ""}</p>
        </div>
        <div className="rel-fach"><FachadaEdificio m={e.maquete as Partial<DadosFachada> | null} semente={e.id} decorativa semRua /></div>
      </section>

      <section className="rel-sec">
        <h2>Resumo do mês</h2>
        <p className="rel-res">{resumo || "—"}</p>
        {doc.destaques?.length ? (
          <ul className="mt-3">{doc.destaques.map((x, i) => <li key={x.id ?? i}><b>{x.texto ?? x.titulo}</b>{x.detalhe ? ` · ${x.detalhe}` : ""}</li>)}</ul>
        ) : null}
      </section>

      <section className="rel-sec">
        <h2>Indicadores</h2>
        <div className="rel-kpis">
          {(doc.kpis ?? []).map((k) => {
            const pc = k.valor == null ? 0 : k.unidade === "/10" ? Number(k.valor) * 10 : Number(k.valor);
            const cls = k.cumprido == null ? "" : k.cumprido ? "ok" : "mal";
            return (
              <div key={k.chave} className={cls}>
                <Anel pct={pc} tamanho={46} espessura={5} />
                <span>{k.titulo}</span>
                <b>{valorKpi(k.valor, k.unidade)}</b>
                <small>{k.alvo}</small>
                <i>{k.cumprido == null ? "Sem dados" : k.cumprido ? "Cumprido" : "A melhorar"}</i>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rel-sec">
        <h2>Estado dos espaços</h2>
        {doc.espacos?.length ? (
          <div className="rel-esp">
            {doc.espacos.map((s) => {
              const [t, c] = ESTADO_ESPACO[s.estado] ?? ESTADO_ESPACO.conforme;
              return <div key={s.id} className={`e-${c}`}><b>{s.nome}</b><span>{t}</span></div>;
            })}
          </div>
        ) : <p>Sem espaços registados.</p>}
      </section>

      <section className="rel-sec">
        <h2>Ocorrências</h2>
        {doc.ocorrencias?.length ? (
          <div className="overflow-x-auto">
            <table className="rel-tab">
              <thead><tr><th>Ocorrência</th><th>Serviço</th><th>Espaço</th><th>Registo</th><th>Estado</th></tr></thead>
              <tbody>
                {doc.ocorrencias.map((o) => (
                  <tr key={o.id}><td>{o.titulo}</td><td>{o.servico}</td><td>{o.espaco ?? "Edifício"}</td><td>{fData(o.criada_em)}</td><td>{o.estado}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p>Sem ocorrências no mês.</p>}
      </section>

      <div className="rel-2">
        <section className="rel-sec">
          <h2>Riscos</h2>
          {doc.riscos?.length ? <ul>{doc.riscos.map((x, i) => <li key={x.id ?? i}>{x.texto ?? x.titulo}{x.detalhe ? ` · ${x.detalhe}` : ""}</li>)}</ul> : <p>Sem riscos relevantes.</p>}
        </section>
        <section className="rel-sec">
          <h2>Decisões pendentes</h2>
          {doc.decisoes?.length ? (
            <ul>{doc.decisoes.map((x, i) => { const d = detalheLinha(x); return <li key={x.id ?? i}><b>{x.titulo ?? x.texto}</b>{d ? <><br />{d}</> : null}</li>; })}</ul>
          ) : <p>Sem decisões pendentes.</p>}
        </section>
      </div>

      <section className="rel-sec">
        <h2>Próximo mês</h2>
        {doc.proximo_mes?.length ? (
          <ul>{doc.proximo_mes.map((x, i) => { const d = detalheLinha(x); return <li key={x.id ?? i}><b>{x.titulo ?? x.texto}</b>{d ? ` · ${d}` : ""}</li>; })}</ul>
        ) : <p>Sem intervenções planeadas.</p>}
      </section>

      <footer className="rel-rod">
        <div><b>{doc.gestor?.nome ?? "Gestor FM"}</b><span>Gestor de Facility Management · interlocutor único</span>{doc.gestor?.telefone ? <span>{doc.gestor.telefone}</span> : null}</div>
        <div><b>BMG-Services</b><span>Lisboa · Porto</span></div>
      </footer>
    </article>
  );
}
