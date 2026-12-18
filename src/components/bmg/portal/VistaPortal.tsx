// BMG-Services (fase 5): a página do portal de um edifício tal como o cliente a vê (vPortal do protótipo): marca BMG-Services, herói
// do edifício (fachada, administração, nome, morada, gestor FM e «Relatório mensal»), «Comunicar uma avaria ou pedido», pedidos e
// ocorrências (com a estimativa a decidir, se houver), serviços contratados, faturas e relatórios enviados. Só mostra o que vem de
// bmg_portal_ler (o servidor não manda custos internos, responsáveis, notas nem outras empresas). Na pré-visualização da gestão
// (`pre_visualizacao`) o formulário fica desativado: o servidor recusa pedidos fora da conta do cliente (BMG075).
import { useState, type FormEvent, type ReactNode } from "react";
import { FileText, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DadosFachada } from "../FachadaEdificio";
import { FachadaEdificio, fData, fDataHora, fEur } from "../pecas";
import { nomeMes } from "@/hooks/bmg/useRelatorio";
import {
  ROTULO_SERVICO_PORTAL, type DadosPedidoPortal, type EstimativaPortal, type LeituraPortal, type OcorrenciaPortal, type PedidoPortalCliente,
  type ServicoPortal,
} from "@/hooks/bmg/tiposF5";
import { MarcaBmg } from "../relatorio/DocumentoRelatorio";
import "../documento.css";

const TOM_OC: Record<OcorrenciaPortal["estado"], string> = { aberta: "mau", em_curso: "medio", em_verificacao: "info", resolvida: "bom" };
/** O texto do estado para o cliente: «Em verificação» na resolvida ainda por validar (18/12); senão o do servidor. */
export const textoEstadoPortal = (o: Pick<OcorrenciaPortal, "estado" | "estado_cliente">): string =>
  o.estado === "em_verificacao" ? "Em verificação" : o.estado_cliente;
const COBRANCA: Record<string, [string, string]> = {
  pago: ["Paga", "bom"], em_atraso: ["Por pagar (vencida)", "mau"], parcial: ["Paga em parte", "medio"], por_vencer: ["Por pagar", "info"],
};
const ESTADO_PEDIDO: Record<PedidoPortalCliente["estado"], [string, string]> = {
  pendente: ["Pendente", "medio"], convertido: ["Em tratamento", "info"], respondido: ["Respondido", "bom"], recusado: ["Recusado", ""],
};

function referente(r: string | null): string {
  if (!r) return "—";
  return r.split(",").map((x) => nomeMes(`${x.trim()}-01`)).join(", ");
}

function Seccao({ titulo, texto, children }: { titulo: string; texto?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-3">
      <div><h2>{titulo}</h2>{texto ? <p className="doc-sub text-sm">{texto}</p> : null}</div>
      {children}
    </section>
  );
}

function LinhaEstimativa({ x, aoDecidir }: { x: EstimativaPortal; aoDecidir?: (x: EstimativaPortal, aprovar: boolean) => void }) {
  const est = x.estado === "aprovada" ? ["Aprovada", "bom"] : x.estado === "recusada" ? ["Recusada", ""] : ["Aguarda a sua decisão", "medio"];
  return (
    <div className="pc-estimativa">
      <span className="flex flex-wrap items-center gap-2 text-sm">
        <b>Estimativa de custo{x.versao > 1 ? ` (versão ${x.versao})` : ""}: {fEur(x.valor)}</b>
        <span className={`pc-est ${est[1]}`}>{est[0]}</span>
        {x.decidida_em ? <span className="doc-sub">decidida a {fData(x.decidida_em)}</span> : null}
      </span>
      {x.descricao ? <span className="doc-sub text-sm">{x.descricao}</span> : null}
      {x.pode_decidir && aoDecidir ? (
        <span className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => aoDecidir(x, true)}>Aprovar</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => aoDecidir(x, false)}>Recusar</Button>
        </span>
      ) : null}
    </div>
  );
}

export function FormPedido({ p, aoPedir, ocupado }: { p: LeituraPortal; aoPedir?: (d: DadosPedidoPortal) => Promise<unknown>; ocupado?: boolean }) {
  const pode = !!p.permissoes?.pedir && !!aoPedir;
  const [titulo, setTitulo] = useState("");
  const [tipo, setTipo] = useState<"avaria" | "pedido">("avaria");
  const [espaco, setEspaco] = useState("");
  const [urgente, setUrgente] = useState(false);
  const [servico, setServico] = useState<ServicoPortal | "">("");
  const [descricao, setDescricao] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const submeter = async (e: FormEvent) => {
    e.preventDefault();
    if (!pode) return;
    if (!titulo.trim()) { setErro("Descreva o que se passa."); return; }
    setErro(null);
    try {
      await aoPedir!({ tipo, titulo: titulo.trim(), descricao: descricao.trim() || null, espaco_id: espaco || null, urgente, servico: servico || null });
      setTitulo(""); setDescricao(""); setUrgente(false);
    } catch { /* o toast já mostrou o erro do servidor */ }
  };
  return (
    <form className="grid gap-3 sm:grid-cols-2" noValidate onSubmit={submeter} aria-describedby={pode ? undefined : "pt-dica"}>
      <fieldset disabled={!pode || ocupado} className="contents">
        <div className="grid gap-1 sm:col-span-2">
          <label htmlFor="pt-titulo" className="text-sm font-semibold">O que se passa? <span className="doc-sub font-normal">(obrigatório)</span></label>
          <input id="pt-titulo" className="pc-campo" maxLength={200} placeholder="Ex.: luz do patamar do 3.º andar fundida" value={titulo}
            aria-invalid={!!erro} aria-describedby={erro ? "pt-erro" : undefined} onChange={(e) => setTitulo(e.target.value)} />
        </div>
        <div className="grid gap-1">
          <label htmlFor="pt-tipo" className="text-sm font-semibold">É uma…</label>
          <select id="pt-tipo" className="pc-campo" value={tipo} onChange={(e) => setTipo(e.target.value as "avaria" | "pedido")}>
            <option value="avaria">Avaria (segue logo para a equipa)</option>
            <option value="pedido">Pedido (o gestor responde)</option>
          </select>
        </div>
        <div className="grid gap-1">
          <label htmlFor="pt-esp" className="text-sm font-semibold">Onde?</label>
          <select id="pt-esp" className="pc-campo" value={espaco} onChange={(e) => setEspaco(e.target.value)}>
            <option value="">Edifício (geral)</option>
            {(p.espacos ?? []).map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
          </select>
        </div>
        <div className="grid gap-1">
          <label htmlFor="pt-urg" className="text-sm font-semibold">Urgência</label>
          <select id="pt-urg" className="pc-campo" value={urgente ? "s" : "n"} onChange={(e) => setUrgente(e.target.value === "s")}>
            <option value="n">Normal</option>
            <option value="s">Urgente (risco ou bloqueio)</option>
          </select>
        </div>
        {p.servicos?.length ? (
          <div className="grid gap-1">
            <label htmlFor="pt-serv" className="text-sm font-semibold">Serviço</label>
            <select id="pt-serv" className="pc-campo" value={servico} onChange={(e) => setServico(e.target.value as ServicoPortal | "")}>
              <option value="">Não sei</option>
              {p.servicos.map((s) => <option key={s} value={s}>{ROTULO_SERVICO_PORTAL[s] ?? s}</option>)}
            </select>
          </div>
        ) : null}
        <div className="grid gap-1 sm:col-span-2">
          <label htmlFor="pt-desc" className="text-sm font-semibold">Detalhes</label>
          <textarea id="pt-desc" rows={3} maxLength={4000} className="pc-campo" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
        </div>
      </fieldset>
      {erro ? <p id="pt-erro" role="alert" className="text-sm font-semibold text-[#a12a22] sm:col-span-2">{erro}</p> : null}
      {!pode ? <p id="pt-dica" className="doc-sub text-sm sm:col-span-2">Na pré-visualização não se fazem pedidos: só o cliente pede pelo portal.</p> : null}
      <div className="sm:col-span-2">
        <Button type="submit" size="lg" className="gap-1.5" disabled={!pode || ocupado}><Send className="h-4 w-4" aria-hidden="true" />{ocupado ? "A enviar…" : "Enviar pedido"}</Button>
      </div>
    </form>
  );
}

export function VistaPortal({ p, aoPedir, pedindo, aoDecidir, aoAbrirRelatorio, topo }: {
  p: LeituraPortal;
  aoPedir?: (d: DadosPedidoPortal) => Promise<unknown>;
  pedindo?: boolean;
  aoDecidir?: (x: EstimativaPortal, aprovar: boolean) => void;
  aoAbrirRelatorio: (mes: string | null) => void;
  /** O que vai à direita da barra de topo (ex.: o nome e «Sair», no portal do cliente). */
  topo?: ReactNode;
}) {
  const e = p.edificio;
  const pedidosAbertos = (p.pedidos ?? []).filter((x) => x.estado === "pendente" || x.estado === "respondido" || x.estado === "recusado");
  return (
    <div className="bmg-doc portal-c" data-testid="bmg-vista-portal">
      <div className="pc-topo"><MarcaBmg />{topo ?? <span>Área de cliente</span>}</div>
      <div className="pc-hero">
        <span className="pc-fach"><FachadaEdificio m={e.maquete as Partial<DadosFachada> | null} semente={e.id} decorativa semRua /></span>
        <div className="grid flex-[1_1_240px] gap-1">
          {e.cliente ? <span className="pc-sob">{e.cliente}</span> : null}
          <h2>{e.nome}</h2>
          <span>{e.morada ?? ""}</span>
        </div>
        <div className="pc-gestor">
          <span>O seu gestor de Facility Management</span>
          <b>{p.gestor?.nome ?? "BMG-Services"}</b>
          {p.gestor?.telefone ? <a className="underline underline-offset-2" href={`tel:${p.gestor.telefone.replace(/\s+/g, "")}`}>{p.gestor.telefone}</a> : null}
          <Button type="button" size="sm" variant="secondary" className="mt-2 justify-self-start gap-1.5" disabled={!p.relatorios?.length}
            title={p.relatorios?.length ? undefined : "Ainda sem relatório enviado"} onClick={() => aoAbrirRelatorio(null)}>
            <FileText className="h-4 w-4" aria-hidden="true" />Relatório mensal
          </Button>
        </div>
      </div>
      <div className="pc-corpo">
        <Seccao titulo="Comunicar uma avaria ou pedido" texto="Chega logo à equipa responsável; acompanhe o estado nesta página">
          <FormPedido p={p} aoPedir={aoPedir} ocupado={pedindo} />
        </Seccao>

        <Seccao titulo="Pedidos e ocorrências" texto={`${p.em_tratamento ?? 0} em tratamento`}>
          {pedidosAbertos.length || p.ocorrencias?.length ? (
            <ul className="pc-lista">
              {pedidosAbertos.map((x) => {
                const [t, c] = ESTADO_PEDIDO[x.estado] ?? [x.estado, ""];
                return (
                  <li key={`p-${x.id}`} className="pc-it">
                    <span className={`pc-est ${c}`}>{t}</span>
                    <span className="min-w-0">
                      <strong className="block">{x.titulo}</strong>
                      <span className="doc-sub text-sm">{x.tipo === "avaria" ? "Avaria" : "Pedido"} · comunicado {fDataHora(x.criado_em)}{x.urgente ? " · urgente" : ""}</span>
                      {x.resposta ? <span className="mt-1 block text-sm"><b>Resposta:</b> {x.resposta}</span> : null}
                    </span>
                  </li>
                );
              })}
              {(p.ocorrencias ?? []).map((o) => (
                <li key={o.id} className="pc-it">
                  <span className={`pc-est ${TOM_OC[o.estado] ?? ""}`}>{textoEstadoPortal(o)}</span>
                  <span className="min-w-0 flex-1">
                    <strong className="block">{o.titulo}</strong>
                    <span className="doc-sub text-sm">
                      {[o.servico, o.espaco, `comunicada ${fDataHora(o.criada_em)}`, o.resposta_ate ? `resposta até ${fDataHora(o.resposta_ate)}` : null, o.numero].filter(Boolean).join(" · ")}
                    </span>
                    {o.estimativa ? <LinhaEstimativa x={o.estimativa} aoDecidir={aoDecidir} /> : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : <p className="doc-sub">Sem pedidos nem ocorrências.</p>}
        </Seccao>

        <Seccao titulo="Serviços contratados" texto="SLA definido em cada contrato">
          {p.contratos?.length ? (
            <div className="overflow-x-auto">
              <table className="pc-tab">
                <thead><tr><th>Serviço</th><th>Valor mensal</th><th>Prazo de resposta</th><th>Renovação</th></tr></thead>
                <tbody>
                  {p.contratos.map((c) => (
                    <tr key={c.id}>
                      <td>{c.servico_nome || c.servico}</td>
                      <td>{fEur(c.valor_mensal)}</td>
                      <td>{c.sla_urgente_h != null || c.sla_normal_h != null ? `Urgente ${c.sla_urgente_h ?? "—"} h · normal ${c.sla_normal_h ?? "—"} h` : "—"}</td>
                      <td>{c.estado === "denunciado" ? `Termina a ${fData(c.fim_em)}` : `${fData(c.renovacao)}${c.renovacao_automatica ? " (automática)" : ""}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="doc-sub">Sem contratos.</p>}
        </Seccao>

        <Seccao titulo="Faturas" texto="Emitidas até ao 8.º dia útil · pagamento até ao dia 20">
          {p.faturas?.length ? (
            <div className="overflow-x-auto">
              <table className="pc-tab">
                <thead><tr><th>Número</th><th>Referente a</th><th>Valor</th><th>Estado</th></tr></thead>
                <tbody>
                  {p.faturas.map((f) => {
                    const [t, c] = COBRANCA[f.estado] ?? [f.estado, ""];
                    return (
                      <tr key={f.id}>
                        <td>{f.numero}<span className="doc-sub block text-xs">{f.servico} · {fData(f.data_emissao)}</span></td>
                        <td>{referente(f.referente)}{f.extras ? ` · ${f.extras} ${f.extras === 1 ? "extra" : "extras"}` : ""}</td>
                        <td>{fEur(f.valor)}</td>
                        <td><span className={`pc-est ${c}`}>{t}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <p className="doc-sub">Sem faturas.</p>}
        </Seccao>

        <Seccao titulo="Relatórios mensais" texto="Os relatórios que o seu gestor enviou">
          {p.relatorios?.length ? (
            <ul className="pc-lista">
              {p.relatorios.map((r) => (
                <li key={r.mes} className="pc-it items-center">
                  <FileText className="h-5 w-5 text-[#0f2b4c]" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <strong className="block capitalize">{nomeMes(r.mes)}</strong>
                    <span className="doc-sub text-sm">Enviado a {fData(r.enviado_em)}{r.retificado ? ` · retificado (versão ${r.versao})` : ""}</span>
                  </span>
                  <Button type="button" size="sm" variant="outline" aria-label={`Abrir o relatório de ${nomeMes(r.mes)}`} onClick={() => aoAbrirRelatorio(r.mes)}>Abrir</Button>
                </li>
              ))}
            </ul>
          ) : <p className="doc-sub">Ainda sem relatórios enviados.</p>}
        </Seccao>
      </div>
    </div>
  );
}
