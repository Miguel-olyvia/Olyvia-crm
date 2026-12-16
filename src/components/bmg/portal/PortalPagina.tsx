// BMG-Services (16/12): Portal do cliente (/edificios/portal), com a estrutura do protótipo (vPortal): a pré-visualização do que o
// cliente de um edifício vê («Ver como o cliente de»), com a marca BMG-Services, o herói do edifício (fachada, administração,
// nome, morada e o gestor de FM), o formulário «Comunicar uma avaria ou pedido», os pedidos e ocorrências, os serviços contratados
// e as faturas. O que já existe (fase 1) vem do servidor só para leitura: os edifícios (bmg_ler_carteira) e a ficha do escolhido
// (bmg_ler_edificio: gestor, espaços, ocorrências). O portal a sério (acessos e pedidos do cliente) chega na fase 5: o
// formulário fica desativado com a dica; contratos e faturas chegam na fase 3 (estado vazio).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { FileText, Send } from "lucide-react";
import { espacosOrdenados } from "@/hooks/bmg/useEspacos";
import { useCarteira, useEdificio } from "@/hooks/bmg/useEdificios";
import type { EstadoOcorrencia, OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { Cabecalho, Carregando, EmPreparacao, ErroLeitura, FachadaEdificio, Seccao, VazioIlustrado, fDataHora, tomEmpresa, type TomEmpresa } from "../pecas";
import { BotaoFase, FASE, TabelaVazia, dicaFase } from "../contratos/pecasSemDados";

/** O estado como o cliente o lê. */
export const ESTADO_CLIENTE: Record<EstadoOcorrencia, string> = { aberta: "Recebida", em_curso: "Em tratamento", resolvida: "Resolvida" };
const TOM_ESTADO: Record<EstadoOcorrencia, string> = { aberta: "bmg-chip p-alta", em_curso: "bmg-chip p-media", resolvida: "bmg-chip e-outra" };
/** O serviço como o cliente o lê (tudo o que o cliente vê diz só BMG-Services). */
export const SERVICO_CLIENTE: Record<TomEmpresa, string> = { gest: "Facility Management", m24: "Manutenção", clean: "Limpeza", conc: "Concierge", outra: "" };

function LinhaOcorrencia({ o }: { o: OcorrenciaResumo }) {
  const partes = [SERVICO_CLIENTE[tomEmpresa(o.empresa)], o.espaco_nome, `comunicada ${fDataHora(o.criada_em)}`];
  if (o.sla_limite && o.estado !== "resolvida") partes.push(`resposta até ${fDataHora(o.sla_limite)}`);
  return (
    <li className="flex items-start gap-3 border-b py-2.5 last:border-b-0">
      <span className={TOM_ESTADO[o.estado]}>{ESTADO_CLIENTE[o.estado] ?? o.estado}</span>
      <span className="min-w-0"><strong className="block">{o.titulo}</strong><span className="text-sm text-muted-foreground">{partes.filter(Boolean).join(" · ")}</span></span>
    </li>
  );
}

function Campo({ id, rotulo, children, largo }: { id: string; rotulo: ReactNode; children: ReactNode; largo?: boolean }) {
  return <div className={largo ? "flex flex-col gap-1 sm:col-span-2" : "flex flex-col gap-1"}><label htmlFor={id} className="text-sm font-medium">{rotulo}</label>{children}</div>;
}

const CAMPO = "h-10 rounded-lg border border-input bg-background px-3 text-sm disabled:cursor-not-allowed disabled:opacity-60";

export function PortalPagina() {
  const { edificios, carregando, emPreparacao, erro, recarregar } = useCarteira();
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const id = escolhido && edificios.some((b) => b.id === escolhido) ? escolhido : edificios[0]?.id ?? null;
  const b = edificios.find((x) => x.id === id) ?? null;
  const { ficha, carregando: aCarregarFicha } = useEdificio(id);

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Portal do cliente"; return () => { document.title = antes; }; }, []);

  const espacos = useMemo(() => espacosOrdenados(ficha?.espacos ?? []), [ficha]);
  const ocorrencias = useMemo(() => [...(ficha?.ocorrencias ?? [])].slice(0, 10), [ficha]);
  const emTratamento = (ficha?.ocorrencias ?? []).filter((o) => o.estado !== "resolvida").length;
  const dados = ficha?.edificio;

  return (
    <div className="space-y-6" data-testid="bmg-portal">
      <Cabecalho
        migalha="Pré-visualização do portal do cliente"
        titulo="Portal do cliente"
        texto="Pré-visualização do que o cliente vê. Tudo o que o cliente vê diz só BMG-Services."
        acoes={edificios.length ? (
          <label className="flex min-w-[260px] flex-col gap-1 text-sm">
            <span className="font-semibold">Ver como o cliente de</span>
            <select className={CAMPO} value={id ?? ""} onChange={(e) => setEscolhido(e.target.value)}>
              {edificios.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
            </select>
          </label>
        ) : null}
      />

      {emPreparacao ? <EmPreparacao /> : erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} /> : carregando ? <Carregando /> : !b ? (
        <VazioIlustrado titulo="Sem edifícios para pré-visualizar." texto="O portal mostra um edifício da carteira como o cliente o vê." />
      ) : (
        <div className="bmg-painel overflow-hidden">
          <div className="flex items-center justify-between border-b px-5 py-3">
            <span className="text-lg font-bold tracking-tight">BMG-Services</span>
            <span className="text-sm text-muted-foreground">Área de cliente</span>
          </div>
          <div className="flex flex-wrap items-center gap-5 border-b px-5 py-5">
            <span className="h-[120px] w-[96px] shrink-0"><FachadaEdificio m={b.maquete} semente={b.id} decorativa semRua /></span>
            <div className="grid flex-[1_1_240px] gap-1">
              {dados?.admin_nome ? <span className="text-sm text-muted-foreground">{dados.admin_nome}</span> : null}
              <h2 className="text-xl font-bold">{b.nome}</h2>
              <span className="text-muted-foreground">{b.morada ?? "—"}</span>
            </div>
            <div className="bmg-vidro grid gap-1 rounded-xl px-4 py-3 text-sm">
              <span className="text-muted-foreground">O seu gestor de Facility Management</span>
              <b>{aCarregarFicha ? "…" : dados?.gestor_nome ?? "BMG-Services"}</b>
              <BotaoFase fase={FASE.portal} icone={FileText} variante="outline" tamanho="sm" className="mt-1 justify-self-start">Relatório mensal</BotaoFase>
            </div>
          </div>

          <div className="space-y-8 px-5 py-6">
            <Seccao titulo="Comunicar uma avaria ou pedido" texto="Chega logo à equipa responsável; acompanhe o estado nesta página">
              <form className="grid gap-3 sm:grid-cols-2" noValidate onSubmit={(e) => e.preventDefault()} aria-describedby="portal-form-fase">
                <fieldset disabled className="contents">
                  <Campo id="pt-titulo" rotulo={<>O que se passa? <span className="text-muted-foreground">(obrigatório)</span></>} largo>
                    <input id="pt-titulo" type="text" className={CAMPO} placeholder="Ex.: luz do patamar do 3.º andar fundida" />
                  </Campo>
                  <Campo id="pt-esp" rotulo="Onde?">
                    <select id="pt-esp" className={CAMPO}>{espacos.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</select>
                  </Campo>
                  <Campo id="pt-urg" rotulo="Urgência">
                    <select id="pt-urg" className={CAMPO}><option>Normal</option><option>Urgente (risco ou bloqueio)</option></select>
                  </Campo>
                  <Campo id="pt-desc" rotulo="Detalhes" largo>
                    <textarea id="pt-desc" rows={3} className="rounded-lg border border-input bg-background px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-60" />
                  </Campo>
                </fieldset>
                <p id="portal-form-fase" className="text-sm text-muted-foreground sm:col-span-2">{dicaFase(FASE.portal)}: o cliente comunica avarias e pedidos pelo portal.</p>
                <div className="sm:col-span-2"><BotaoFase fase={FASE.portal} icone={Send}>Enviar pedido</BotaoFase></div>
              </form>
            </Seccao>

            <Seccao titulo="Pedidos e ocorrências" texto={aCarregarFicha ? undefined : `${emTratamento} em tratamento`}>
              {aCarregarFicha ? <Carregando /> : ocorrencias.length ? (
                <ul>{ocorrencias.map((o) => <LinhaOcorrencia key={o.id} o={o} />)}</ul>
              ) : <p className="text-sm text-muted-foreground">Sem ocorrências.</p>}
            </Seccao>

            <Seccao titulo="Serviços contratados" texto="12 meses com renovação automática · SLA definido em cada contrato">
              <TabelaVazia rotulo="Serviços contratados" colunas={["Serviço", "Valor mensal", "Prazo de resposta", "Renovação"]}
                titulo="Ainda sem contratos registados." texto={`Os contratos chegam na fase ${FASE.contratos}.`} />
            </Seccao>

            <Seccao titulo="Faturas" texto="Emitidas até ao 8.º dia útil · pagamento até ao dia 20">
              <TabelaVazia rotulo="Faturas" colunas={["Número", "Referente a", "Valor", "Estado"]}
                titulo="Ainda sem faturas registadas." texto={`As faturas chegam na fase ${FASE.faturacao}.`} />
            </Seccao>
          </div>
        </div>
      )}
    </div>
  );
}

export default PortalPagina;
