// BMG-Services (fase 2): o orçamento da lead (lOrc do protótipo), calculado pelo servidor (bmg_op_calcular): só depois da visita;
// com o Método em vigor (rascunho = «valores de exemplo», a proposta não sai); congelado quando a proposta é apresentada na R2.
// Pacotes Good/Better/Best com semáforo, margem aplicada, margem efetiva e escala piso/alvo (só a quem vê custos), autorização da
// Direção (bmg.comercial.autorizar_margem), «Escolher este pacote», «Ajustar pacotes desta proposta» e os contratos previstos.
// F2g (16/12): o nível de serviço único da lead (editável aqui) e os indicadores de controlo por serviço (só aviso; ControloOrcamento).
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarCheck, Check, Lock, Pencil, RotateCcw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ChipEmpresa, Tabela, fData, fDataHora, fEur, useTemBmg } from "../pecas";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAutorizarMargem, useGuardarOrcamentoLead } from "@/hooks/bmg/useLeads";
import type { NivelPacote, PacoteCalculo, ServicoPedido } from "@/hooks/bmg/tiposF2";
import { Bloco, Estado, Regra, num } from "./pecasLead";
import { rpcOrcamento, useCampoAuto, useGravacao } from "./autoGravar";
import { Stepper, useNumeroAnimado } from "./camposAuto";
import { DialogoAjustarPacotes } from "./DialogosLead";
import { EMPRESA_SERVICO, NOME_SERVICO, PACOTES, SEMAFORO, fPct } from "./regrasLeads";
import type { PropsPainel } from "./PainelResumo";
import { ALVO_INDICADORES, CampoNivelLead, IndicadoresServico, NotaIntervalosReferencia, ResumoControlo } from "./ControloOrcamento";

/** A escala da margem (0–50 %): onde está a margem efetiva face ao piso e ao alvo. Decorativa: os números estão escritos ao lado. */
function EscalaMargem({ ef, piso, alvo, cor }: { ef: number; piso: number; alvo: number; cor: string }) {
  const p = (x: number) => `${Math.max(0, Math.min(100, (x / 50) * 100))}%`;
  return (
    <div className="relative h-2.5 rounded-full bg-muted" aria-hidden="true">
      <i className={cn("absolute inset-y-0 left-0 rounded-full", cor === "verde" ? "bg-emerald-600" : cor === "amarelo" ? "bg-amber-500" : "bg-rose-600")} style={{ width: p(ef * 100) }} />
      <b className="absolute -top-1 w-0.5 bg-foreground/70" style={{ left: p(piso), height: 18 }} title={`Piso ${piso} %`} />
      <b className="absolute -top-1 w-0.5 bg-emerald-700" style={{ left: p(alvo), height: 18 }} title={`Alvo ${alvo} %`} />
    </div>
  );
}

/** A margem aplicada em stepper (0–80 %), com gravação automática (bmg_guardar_orcamento_lead, só esta margem). */
function CampoMargem({ id, nivel, atual, pode, alvo }: { id: string; nivel: NivelPacote; atual: number; pode: boolean; alvo?: string }) {
  const g = useGravacao();
  const rotulo = `Margem aplicada no pacote ${nivel} (%)`;
  const c = useCampoAuto<string>({
    servidor: String(atual).replace(".", ","),
    valido: (v) => { const n = num(v); return n != null && n >= 0 && n <= 80; },
    gravar: (novo, ant) => g.executar({
      rotulo: `Pacote ${nivel}: margem`,
      chamar: () => rpcOrcamento(id, { margens: { [nivel]: num(novo)! } }),
      desfazer: () => rpcOrcamento(id, { margens: { [nivel]: num(ant)! } }),
    }),
  });
  if (!pode) return <p className="text-sm">Margem aplicada <b className="bmg-num">{fPct(atual)}</b></p>;
  return (
    <div className="bmg-fl-campo">
      <span className="bmg-fl-rot" aria-hidden="true">Margem aplicada (%)</span>
      <Stepper rotulo={rotulo} valor={c.valor} aoMudar={(v) => c.mudar(v)} aoSair={c.sair} min={0} max={80} passo={0.5} sufixo="%" alvo={alvo} invalido={c.invalido} />
      {c.invalido ? <span className="text-xs text-destructive">Entre 0 e 80.</span> : null}
    </div>
  );
}

/** O preço que anima até ao valor novo e mostra a diferença durante uns segundos. */
function PrecoVivo({ valor }: { valor: number }) {
  const v = useNumeroAnimado(valor);
  const ant = useRef(valor);
  const [delta, setDelta] = useState<number | null>(null);
  useEffect(() => {
    if (ant.current === valor) return;
    setDelta(valor - ant.current);
    ant.current = valor;
    const t = setTimeout(() => setDelta(null), 3500);
    return () => clearTimeout(t);
  }, [valor]);
  return (
    <p className="flex flex-wrap items-baseline gap-2">
      <span className="text-2xl font-bold bmg-num">{fEur(Math.round(v * 100) / 100)}<small className="text-sm font-normal text-muted-foreground">/mês</small></span>
      {delta ? <span className={cn("bmg-fl-delta", delta > 0 ? "sobe" : "desce")}>{delta > 0 ? "▲" : "▼"} {fEur(Math.abs(delta))}</span> : null}
    </p>
  );
}

export function PainelOrcamento({ d, irPara }: PropsPainel) {
  const l = d.lead;
  const o = d.orcamento;
  const c = o.calculo;
  const perm = d.permissoes;
  const pode = perm.pode_editar && !perm.orcamento_bloqueado;
  const tem = useTemBmg();
  const guardar = useGuardarOrcamentoLead();
  const autorizar = useAutorizarMargem();
  const [ajustar, setAjustar] = useState(false);

  if (!c?.disponivel) {
    return (
      <div className="space-y-4 focus:outline-none" data-testid="bmg-lead-orcamento" data-alvo="orcamento" tabIndex={-1}>
        <div className="bmg-cartao p-5" data-testid="bmg-orc-nivel"><CampoNivelLead d={d} /></div>
        {c?.motivo === "sem_visita" || !c ? (
          <div className="bmg-painel flex flex-wrap items-center gap-4 p-5" role="status" data-testid="bmg-lead-orcamento-antes-visita">
            <CalendarCheck className="h-8 w-8 shrink-0 text-[color:var(--bmg-a-t)]" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">O orçamento só se calcula depois da visita de levantamento</p>
              <p className="text-sm text-muted-foreground">
                {l.visita_em ? `A visita está marcada para ${fData(l.visita_em)}: o orçamento calcula-se a partir desse dia.`
                  : "Os pacotes e a folha CONTROLO partem da ficha de levantamento. Agende primeiro a visita, que só se marca com a lead em SQL."}
              </p>
            </div>
            <Button type="button" variant="outline" className="gap-1.5" onClick={() => irPara("qualificacao", "visita")}>
              <CalendarCheck className="h-4 w-4" aria-hidden="true" />{l.visita_em ? "Ver a visita" : "Agendar a visita de levantamento"}
            </Button>
          </div>
        ) : (
          <Regra tom="erro">
            {c.motivo === "sem_metodo" ? "Ainda não há parâmetros do Método BMG: o orçamento não se calcula." : "Os parâmetros do Método BMG estão incompletos: o orçamento não se calcula."}
            {tem("bmg.metodo.ver") ? <> <Link className="font-semibold underline" to="/edificios/parametros">Abrir os Parâmetros</Link></> : null}
          </Regra>
        )}
      </div>
    );
  }

  const par = c.parametros ?? {};
  const pacotes = c.pacotes ?? [];
  const veCustos = perm.ve_custos && !c.custos_ocultos;
  const atuais = Object.fromEntries(PACOTES.map((n) => [n, (pacotes.find((p) => p.nivel === n)?.servicos ?? []).filter((s) => s !== "S1")])) as Record<NivelPacote, ServicoPedido[]>;
  const todosSemPreco = pacotes.every((p) => !(p.preco_mensal > 0));
  // F2g: os indicadores de controlo (ausentes nos orçamentos congelados antes de 16/12). O custo/m² só vem a quem vê custos.
  const ctl = c.controlo && Array.isArray(c.controlo.servicos) ? c.controlo : null;
  const ctlDe = (codigo: string) => ctl?.servicos.find((s) => s.codigo === codigo);

  const cartao = (p: PacoteCalculo) => {
    const esc = o.pacote_escolhido === p.nivel;
    const sem = SEMAFORO[p.verde && p.autorizado ? "verde" : p.cor];
    return (
      <article key={p.nivel} data-pacote={p.nivel} data-cor={p.cor} className={cn("bmg-fl-pacote space-y-3 rounded-xl border p-4", `cor-${p.verde && p.autorizado ? "verde" : p.cor}`, esc && "escolhido")}>
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-semibold">{p.nome}{p.nome !== p.nivel ? <span className="text-sm font-normal text-muted-foreground"> ({p.nivel})</span> : null}</h4>
          <Estado tom={sem.tom}>{p.autorizado ? "Autorizado" : sem.texto}</Estado>
        </header>
        {p.descricao ? <p className="text-sm text-muted-foreground">{p.descricao}</p> : null}
        <div className="flex flex-wrap gap-1">{p.servicos.map((s) => <ChipEmpresa key={s} nome={EMPRESA_SERVICO[s]} />)}</div>
        {p.ajustado ? <p className="text-xs text-muted-foreground">Composição ajustada nesta lead.</p> : null}
        {p.preco_mensal > 0 ? (
          <>
            <PrecoVivo valor={p.preco_mensal} />
            <p className="text-sm text-muted-foreground">{fEur(p.preco_anual)} por ano{p.desconto_pct ? ` · desconto de integração ${fPct(p.desconto_pct, 0)}` : ""}</p>
          </>
        ) : <p className="text-sm text-muted-foreground">Os serviços deste pacote ainda não têm dados na ficha de levantamento.</p>}
        <CampoMargem id={l.id} nivel={p.nivel} atual={p.margem_pct} pode={pode} alvo={esc ? "controlo" : undefined} />
        {veCustos && p.margem_efetiva != null ? (
          <div className="space-y-1.5">
            <p className="text-sm">Margem efetiva <b className="bmg-num">{fPct(p.margem_efetiva * 100)}</b></p>
            {par.piso != null && par.margemAlvo != null ? <EscalaMargem ef={p.margem_efetiva} piso={par.piso} alvo={par.margemAlvo} cor={p.verde && p.autorizado ? "verde" : p.cor} /> : null}
          </div>
        ) : null}
        {p.cor === "amarelo" || p.cor === "vermelho" ? (
          <div className="space-y-2 rounded-lg bg-muted/50 p-3 text-sm">
            {p.abaixo_piso ? <p className="font-semibold text-destructive">Abaixo do piso{par.piso != null ? ` de ${fPct(par.piso)}` : ""}: autorização da Direção obrigatória.</p>
              : <p className="text-muted-foreground">Abaixo da margem-alvo: suba a margem ou registe a autorização da Direção.</p>}
            {p.autorizacao ? <p><Estado tom="bom">Autorizado por {p.autorizacao.por_nome}</Estado> <span className="text-xs text-muted-foreground">{fDataHora(p.autorizacao.em)} · margem {fPct(p.autorizacao.margem_pct)}</span></p> : null}
            {perm.pode_autorizar && !perm.orcamento_bloqueado ? (
              p.autorizado
                ? <Button type="button" size="sm" variant="outline" disabled={autorizar.isPending} onClick={() => autorizar.mutate({ id: l.id, nivel: p.nivel, autorizar: false })}>Retirar autorização</Button>
                : <Button type="button" size="sm" className="gap-1.5" disabled={autorizar.isPending} onClick={() => autorizar.mutate({ id: l.id, nivel: p.nivel, autorizar: true })}>
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />Autorizar esta margem (Direção)
                </Button>
            ) : !p.autorizado ? <p className="text-xs text-muted-foreground">Só a Direção autoriza.</p> : null}
          </div>
        ) : null}
        <Button type="button" variant={esc ? "default" : "outline"} className="w-full gap-1.5" aria-pressed={esc} disabled={!pode || esc || guardar.isPending}
          onClick={() => guardar.mutate({ id: l.id, dados: { pacote_escolhido: p.nivel } })}>
          {esc ? <><Check className="h-4 w-4" aria-hidden="true" />Pacote escolhido</> : "Escolher este pacote"}
        </Button>
      </article>
    );
  };

  return (
    <div className="space-y-4 focus:outline-none" data-testid="bmg-lead-orcamento" data-alvo="orcamento" tabIndex={-1}>
      {c.aviso_valores_exemplo ? (
        <Regra tom="erro"><b>Valores de exemplo.</b> O Método BMG (versão {c.metodo?.versao}) ainda não foi validado pela Direção: a proposta não pode sair.</Regra>
      ) : null}
      {o.congelado ? (
        <Regra><Lock className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />Orçamento congelado na apresentação da proposta{o.congelado_em ? ` (${fDataHora(o.congelado_em)})` : ""}. Para o mudar, recue a lead para «Proposta».</Regra>
      ) : null}
      {ctl ? <ResumoControlo c={ctl} /> : null}
      {d.levantamento.completude.pct < 100 ? <Regra>A ficha de levantamento está a {d.levantamento.completude.pct} %. O orçamento usa o que lá está; se faltar um elemento, é preferível voltar do que estimar.</Regra> : null}

      <Bloco titulo="Método BMG"
        texto={veCustos && par.margemAlvo != null
          ? `Preço = custos próprios ÷ (1 − margem) + subcontratos ÷ (1 − ${fPct(par.margemSub)}). Margem-alvo ${fPct(par.margemAlvo)}, piso ${fPct(par.piso)}. Nível ${c.nivel}: +${fPct(c.uplift_pct, 0)} nos salários. Versão ${c.metodo?.versao} do Método.`
          : `Preço = custos próprios ÷ (1 − margem) + subcontratos ÷ (1 − margem de subcontratos). Nível ${c.nivel}. Versão ${c.metodo?.versao} do Método.`}
        acoes={tem("bmg.metodo.ver") ? <Link to="/edificios/parametros" className="inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-muted">Parâmetros do Método BMG</Link> : null}>
        <CampoNivelLead d={d} />
        <div data-alvo={ALVO_INDICADORES} tabIndex={-1} className="rounded-xl focus:outline-none">
        <Tabela>
          <Table aria-label="Custos por serviço">
            <TableHeader><TableRow><TableHead>Serviço</TableHead><TableHead>Base de cálculo</TableHead>{veCustos ? <><TableHead>Custo próprio / mês</TableHead><TableHead>Subcontratos / mês</TableHead></> : null}{ctl ? <TableHead>Indicadores de controlo</TableHead> : null}</TableRow></TableHeader>
            <TableBody>
              {(c.servicos ?? []).map((s) => (
                <TableRow key={s.codigo}>
                  <TableCell className="font-semibold">{s.codigo} {s.nome}</TableCell>
                  <TableCell>{s.base}</TableCell>
                  {veCustos ? <><TableCell className="bmg-num">{fEur(s.custo_proprio)}</TableCell><TableCell className="bmg-num">{s.subcontratos ? fEur(s.subcontratos) : "—"}</TableCell></> : null}
                  {ctl ? <TableCell className="min-w-[240px] align-top" data-controlo={s.codigo}><IndicadoresServico s={ctlDe(s.codigo)} /></TableCell> : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Tabela>
        </div>
        {ctl ? <p className="text-xs text-muted-foreground">Os indicadores de controlo são só um aviso: não mudam o preço, as cores dos pacotes nem o avanço da lead.</p> : null}
        {ctl ? <NotaIntervalosReferencia c={ctl} veMetodo={tem("bmg.metodo.ver")} /> : null}
        {!veCustos ? <p className="text-xs text-muted-foreground">Os custos e a margem efetiva só se veem com a permissão de custos.</p> : null}
      </Bloco>

      <Bloco titulo="Pacotes e folha CONTROLO"
        acoes={pode ? (
          <>
            <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setAjustar(true)}><Pencil className="h-4 w-4" aria-hidden="true" />Ajustar pacotes desta proposta</Button>
            {o.pacotes_ajuste ? (
              <Button type="button" size="sm" variant="outline" className="gap-1.5" disabled={guardar.isPending} onClick={() => guardar.mutate({ id: l.id, dados: { pacotes_ajuste: null } })}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />Repor a composição dos Parâmetros
              </Button>
            ) : null}
          </>
        ) : null}>
        {todosSemPreco ? (
          <p className="rounded-xl border border-dashed p-4 text-sm"><b>Sem dados: preencha a ficha de levantamento ({d.levantamento.completude.pct} % completa).</b> A folha CONTROLO fica neutra até lá.</p>
        ) : null}
        <div className="grid gap-3 md:grid-cols-3" aria-live="polite">{pacotes.map(cartao)}</div>
        <p className="text-sm text-muted-foreground">
          {veCustos && par.margemAlvo != null
            ? `Verde ≥ ${fPct(par.margemAlvo)} · amarelo ${fPct(par.piso)}–${fPct(par.margemAlvo)} · vermelho < ${fPct(par.piso)}.`
            : "Verde ≥ margem-alvo · amarelo entre o piso e a margem-alvo · vermelho abaixo do piso."}{" "}
          A proposta só avança com o pacote escolhido em verde (ou autorizado).{" "}
          {c.controlo_verde ? <Estado tom="bom">CONTROLO verde</Estado> : <Estado tom="mau">CONTROLO por fechar</Estado>}
        </p>
      </Bloco>

      <Bloco titulo="Contratos que vão ser criados"
        texto="Ao marcar a lead como Ganha, cria-se um contrato por serviço do pacote escolhido: ativo, início a +15 dias, 12 meses, renovação automática, denúncia por escrito com 60 dias. O valor é o preço do pacote repartido pelo peso do custo de cada serviço.">
        {c.contratos_previstos?.length ? (
          <Tabela>
            <Table aria-label="Contratos previstos">
              <TableHeader><TableRow><TableHead>Serviço</TableHead><TableHead>Empresa</TableHead><TableHead>Valor mensal</TableHead><TableHead>SLA urgente / normal</TableHead></TableRow></TableHeader>
              <TableBody>
                {c.contratos_previstos.map((k) => (
                  <TableRow key={k.servico_codigo}>
                    <TableCell className="font-semibold">{k.servico_codigo} {NOME_SERVICO[k.servico_codigo]}</TableCell>
                    <TableCell><ChipEmpresa nome={k.empresa ?? EMPRESA_SERVICO[k.servico_codigo]} /></TableCell>
                    <TableCell className="bmg-num">{fEur(k.valor_mensal)}</TableCell>
                    <TableCell className="bmg-num">{k.sla_urgente_h} h / {k.sla_normal_h} h</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Tabela>
        ) : <p className="text-sm text-muted-foreground">Sem valores ainda: preencha a ficha de levantamento e escolha um pacote com preço.</p>}
      </Bloco>
      {ajustar ? <DialogoAjustarPacotes id={l.id} atuais={atuais} aoFechar={() => setAjustar(false)} /> : null}
    </div>
  );
}
