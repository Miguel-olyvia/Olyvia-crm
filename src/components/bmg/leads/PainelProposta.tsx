// BMG-Services (fase 2): os separadores Proposta e Fecho (lProposta, lFecho do protótipo). Proposta: os 13 diapositivos, a R2,
// «Registar apresentação na R2» (congela o orçamento, validade de 30 dias, follow-up D+3/D+6/D+9; confirmação antes), a validade,
// o contador D+n e o follow-up. Nunca por email. Fecho: Ganha só na etapa Fecho (confirmação; cria edifício e contratos), Perdida
// e Reativável em qualquer etapa, reabrir uma reativável, as reativações aos 3, 6 e 12 meses.
// F2d (16/12): o cartão «Portal do cliente» (publicar depois da R2, estado, revogar) e, no Fecho, o «Ganha» pré-preenche o pacote
// (bmg_ler_proposta_portal.pacote_para_fecho: o aceite no portal, senão o congelado) e mostra o selo «Aceite pelo cliente no portal».
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BadgeCheck, Building2, Check, CircleDashed, Mail, RotateCcw, ThumbsDown, Trophy, Hourglass, FileText, Presentation, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fData, fDataHora, fEur } from "../pecas";
import { usePropostaPortal } from "@/hooks/bmg/usePropostaPortal";
import type { NivelPacote } from "@/hooks/bmg/tiposF2";
import { CartaoPortalProposta } from "./CartaoPortalProposta";
import { useApresentarProposta, useFecharLead, useMarcarFollowup, useMarcarReativacao, useReabrirLead } from "@/hooks/bmg/useLeads";
import { rpcProposta, useGravacao, useOtimista } from "./autoGravar";
import { TextoAuto } from "./camposAuto";
import { Anel } from "../pecas";
import { Bloco, Estado, Regra, txt, useConfirmarLead } from "./pecasLead";
import { DialogoFecho } from "./DialogosLead";
import { DIAPOSITIVOS, IDX_FECHO, IDX_PROPOSTA, NOME_SERVICO, ROTULO_RESULTADO, VALIDADE_PROPOSTA_DIAS, rotuloEtapa } from "./regrasLeads";
import type { PropsPainel } from "./PainelResumo";

export function PainelProposta({ d, irPara }: PropsPainel) {
  const l = d.lead;
  const pr = d.proposta;
  const c = d.orcamento.calculo;
  const apresentada = pr?.estado === "apresentada";
  const pode = d.permissoes.pode_editar && !l.resultado;
  const podeMudar = pode && !apresentada;
  const g = useGravacao();
  const [slides, aplicarSlides] = useOtimista<boolean[]>((pr?.slides ?? Array<boolean>(13).fill(false)).map(Boolean));
  const apresentar = useApresentarProposta();
  const followup = useMarcarFollowup();
  const { confirmar, dialogo } = useConfirmarLead();
  const alternarSlide = (k: number) => {
    const ant = slides;
    const novo = slides.map((x, i) => (i === k ? !x : x));
    aplicarSlides(novo, () => g.executar({
      rotulo: `Diapositivo ${String(k + 1).padStart(2, "0")}`,
      chamar: () => rpcProposta(l.id, { slides: novo }),
      desfazer: () => rpcProposta(l.id, { slides: ant }),
    }));
  };
  const verde = !!c?.controlo_verde;
  const prontos = slides.filter(Boolean).length;
  const pk = c?.pacotes?.find((p) => p.nivel === d.orcamento.pacote_escolhido);

  const motivoNao = l.etapa_idx < IDX_PROPOSTA ? `A lead tem de estar em «Proposta» (está em «${rotuloEtapa(l.etapa)}»).`
    : !pr?.r2_em ? "Agende primeiro a R2."
      : !c?.disponivel ? "O orçamento ainda não está calculado."
        : c.aviso_valores_exemplo ? "O Método BMG ainda não foi validado pela Direção."
          : !verde ? "Feche primeiro a folha CONTROLO (pacote escolhido em verde ou autorizado)." : null;

  const pedirApresentar = () => confirmar({
    titulo: "Registar a apresentação da proposta na R2?",
    texto: (
      <>
        <p>O orçamento fica congelado ({pk ? `${pk.nome}, ${fEur(pk.preco_mensal)}/mês` : "pacote escolhido"}), começa a validade de {VALIDADE_PROPOSTA_DIAS} dias e criam-se os follow-ups D+3, D+6 e D+9.</p>
        <p>A ficha e o orçamento ficam bloqueados até a lead recuar para «Proposta».</p>
      </>
    ),
    acao: "Registar apresentação",
    aoConfirmar: () => apresentar.mutate({ id: l.id }),
  });

  return (
    <div className="space-y-4">
      <Bloco titulo="Proposta em 13 diapositivos"
        texto={<>{prontos} de 13 prontos · pacote {d.orcamento.pacote_escolhido} {verde ? <Estado tom="bom">CONTROLO verde</Estado> : <Estado tom="mau">CONTROLO por fechar</Estado>}{pr && pr.versao > 1 ? ` · versão ${pr.versao}` : ""}</>}
        acoes={<>
          {/* 16/12: a proposta gerada (components/bmg/proposta) */}
          <Link to={`/edificios/leads/${l.id}/proposta`} className="inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium hover:bg-muted">
            <FileText className="h-4 w-4" aria-hidden="true" />Abrir proposta</Link>
          <Link to={`/edificios/leads/${l.id}/proposta?apresentar=1`} className="bmg-btn-pri inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium">
            <Presentation className="h-4 w-4" aria-hidden="true" />Apresentar</Link>
          <button type="button" disabled title="Regra do manual" className="inline-flex h-9 cursor-not-allowed items-center gap-1.5 rounded-md border px-3 text-sm opacity-55">
          <Mail className="h-4 w-4" aria-hidden="true" />Enviar por email</button></>}>
        <Regra>Nunca se envia uma proposta por email: apresenta-se na R2.</Regra>
        <div className="flex items-center gap-3">
          <Anel pct={Math.round((prontos / 13) * 100)} tamanho={48} espessura={5} texto={prontos} />
          <div className="bmg-fl-prog flex-1" aria-hidden="true"><i className={cn(prontos === 13 && "ok")} style={{ width: `${(prontos / 13) * 100}%` }} /></div>
        </div>
        <ol className="grid gap-2 sm:grid-cols-2">
          {DIAPOSITIVOS.map((s, k) => {
            const on = !!slides[k];
            const corpo = (
              <>
                <span className="bmg-num w-6 font-semibold text-muted-foreground">{String(k + 1).padStart(2, "0")}</span>
                <span className="min-w-0 flex-1 text-left">
                  <b>{s}</b>
                  {k === 3 ? <span className="block text-xs text-muted-foreground">{d.diagnostico.problemas || "Por preencher no diagnóstico"} → {d.diagnostico.solucao || "—"} → {d.diagnostico.resultado || "—"}</span> : null}
                  {k === 10 && c?.pacotes ? <span className="block text-xs text-muted-foreground">{c.pacotes.map((p) => `${p.nivel} ${fEur(p.preco_mensal)}/mês`).join(" · ")}</span> : null}
                  {k === 11 ? <span className="block text-xs text-muted-foreground">12 meses, renovação automática, denúncia por escrito com 60 dias.</span> : null}
                </span>
                <span className={cn("bmg-fl-slide-m", on && "on")} aria-hidden="true">{on ? <Check className="h-3.5 w-3.5" /> : <CircleDashed className="h-3.5 w-3.5" />}</span>
              </>
            );
            return (
              <li key={s} className="flex gap-1.5">
                {podeMudar ? (
                  <button type="button" className={cn("bmg-fl-slide", on && "on")} aria-pressed={on} onClick={() => alternarSlide(k)}>
                    {corpo}<span className="sr-only">: pronto</span>
                  </button>
                ) : <div className={cn("bmg-fl-slide", on && "on")}>{corpo}<span className="sr-only">{on ? ": pronto" : ": por preparar"}</span></div>}
                <Link to={`/edificios/leads/${l.id}/proposta?d=${k + 1}`} title={`Abrir o diapositivo ${k + 1} na proposta`}
                  className="grid w-9 flex-none place-items-center rounded-[14px] border text-muted-foreground hover:border-[#4462ff] hover:text-foreground">
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" /><span className="sr-only">Abrir o diapositivo {k + 1} ({s}) na proposta</span></Link>
              </li>
            );
          })}
        </ol>
      </Bloco>
      <Bloco titulo="R2, validade e follow-up">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <TextoAuto rotulo="R2 agendada para" tipo="data" alvo="r2" pode={podeMudar} servidor={txt(pr?.r2_em)}
            gravar={(novo, ant) => g.executar({ rotulo: "R2", chamar: () => rpcProposta(l.id, { r2_em: novo || null }), desfazer: () => rpcProposta(l.id, { r2_em: ant || null }) })} />
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">Proposta apresentada</span>
            {apresentada ? <span className="text-sm">Apresentada na R2 a {fData(pr?.apresentada_em)}</span> : pode ? (
              <>
                <Button type="button" size="sm" data-alvo="apresentada" disabled={!!motivoNao || apresentar.isPending} onClick={pedirApresentar}>Registar apresentação na R2</Button>
                {motivoNao ? <span className="text-xs text-muted-foreground">{motivoNao}{!verde && c?.disponivel ? <> <button type="button" className="underline" onClick={() => irPara("orcamento", "controlo")}>Abrir o orçamento</button></> : null}</span> : null}
              </>
            ) : <span className="text-sm text-muted-foreground">Por apresentar</span>}
          </div>
        </div>
        {apresentada && pr ? (
          <>
            <div className={cn("grid gap-3 rounded-xl border p-4 sm:grid-cols-3", pr.alerta_d30 && "border-destructive/60 bg-destructive/5")}>
              <div><p className="text-xs text-muted-foreground">Validade 30 dias até</p><p className="font-semibold">{fData(pr.valida_ate)}</p></div>
              <div><p className="text-xs text-muted-foreground">Contador</p><p className="bmg-num font-semibold">D+{pr.d_mais ?? 0}</p></div>
              <div><p className="text-xs text-muted-foreground">Valor do pacote ({pr.pacote})</p><p className="bmg-num font-semibold">{fEur(pr.preco_mensal)}/mês</p></div>
            </div>
            <h4 className="text-sm font-semibold">Cadência de follow-up</h4>
            <ul className="space-y-2">
              {pr.followups.map((f) => (
                <li key={f.id} className={cn("flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2 text-sm", f.feito_em && "border-emerald-600/40 bg-emerald-600/5")}>
                  <label className="flex min-h-11 items-center gap-2">
                    <input type="checkbox" className="h-5 w-5 accent-[#4462ff]" checked={!!f.feito_em} disabled={!pode || followup.isPending}
                      onChange={() => followup.mutate({ id: f.id, feito: !f.feito_em })} />
                    <b className="bmg-num">D+{f.dia}</b> · {f.canal}
                  </label>
                  <span className="text-muted-foreground">{fData(f.previsto)}{f.feito_em ? ` · feito a ${fData(f.feito_em)}` : ""}</span>
                  {f.atrasado ? <Estado tom="mau">Atrasado</Estado> : null}
                </li>
              ))}
            </ul>
          </>
        ) : <p className="text-sm text-muted-foreground">A validade de 30 dias e a cadência D+3, D+6 e D+9 começam quando a proposta é apresentada.</p>}
      </Bloco>
      <CartaoPortalProposta d={d} />
      {dialogo}
    </div>
  );
}

export function PainelFecho({ d, irPara }: PropsPainel) {
  const l = d.lead;
  const f = d.fecho;
  const pode = d.permissoes.pode_editar;
  const fechar = useFecharLead();
  const reabrir = useReabrirLead();
  const reat = useMarcarReativacao();
  const { confirmar, dialogo } = useConfirmarLead();
  const [dlg, setDlg] = useState<"perdida" | "reativavel" | null>(null);
  const noFecho = l.etapa_idx === IDX_FECHO;
  const aberta = !l.resultado;
  const previstos = d.orcamento.calculo?.contratos_previstos ?? [];
  // F2d: o pacote do ganho (pré-preenchido com o aceite no portal, senão o congelado). Um pacote diferente do congelado tem de
  // estar verde (ou autorizado) no orçamento congelado: a base confirma.
  const portal = usePropostaPortal(aberta ? l.id : null);
  const pbAceite = portal.dados?.publicacao?.estado === "aceite" ? portal.dados.publicacao : null;
  const sugerido: NivelPacote = portal.dados?.pacote_para_fecho ?? d.orcamento.pacote_escolhido;
  const [pacote, setPacote] = useState<NivelPacote>(sugerido);
  const [tocado, setTocado] = useState(false);
  useEffect(() => { if (!tocado) setPacote(sugerido); }, [sugerido, tocado]);
  const pacotesFecho = (d.orcamento.calculo?.pacotes ?? []).filter((p) => p.verde || p.autorizado || p.nivel === d.orcamento.pacote_escolhido || p.nivel === sugerido);
  const pkFecho = d.orcamento.calculo?.pacotes?.find((p) => p.nivel === pacote);

  const pedirGanha = () => confirmar({
    titulo: `Marcar «${l.nome}» como ganha?`,
    texto: (
      <>
        <p>Pacote <b>{pacote}</b>{pkFecho ? ` (${fEur(pkFecho.preco_mensal)}/mês)` : ""}{pbAceite && pbAceite.pacote_aceite === pacote ? ", aceite pelo cliente no portal" : ""}.</p>
        <p>Numa só operação cria-se o edifício (BMGest, em arranque), os espaços base, os equipamentos do levantamento e um contrato por serviço, ativo com início a +15 dias e 12 meses:</p>
        {pacote === d.orcamento.pacote_escolhido && previstos.length
          ? <ul className="list-disc pl-5">{previstos.map((k) => <li key={k.servico_codigo}>{k.servico_codigo} {NOME_SERVICO[k.servico_codigo]} · {k.empresa ?? "—"} · {fEur(k.valor_mensal)}/mês</li>)}</ul>
          : <p>Os contratos repartem o preço do pacote {pacote} pelos seus serviços.</p>}
        <p>Fica marcada a reunião de arranque (+7 dias) e a avaliação aos 3 meses. Uma lead ganha não se reabre nem se apaga.</p>
      </>
    ),
    acao: "Marcar como ganha",
    aoConfirmar: () => fechar.mutate({ id: l.id, resultado: "ganha", dados: { pacote } }),
  });

  return (
    <div className="space-y-4">
      <Bloco titulo="Fecho"
        texto="Ganha cria o edifício, um contrato por serviço, a reunião de arranque e a avaliação aos 3 meses. Perdida exige motivo real, fase e concorrente. Reativável agenda reativações aos 3, 6 e 12 meses.">
        {f.resultado ? (
          <div className="space-y-2 rounded-xl border p-4 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <Estado tom={f.resultado === "ganha" ? "bom" : f.resultado === "perdida" ? "mau" : "info"}>{ROTULO_RESULTADO[f.resultado]}</Estado>
              <span>em {fData(f.fechada_em)}</span>
            </p>
            {f.motivo ? <p><b>Motivo:</b> {f.motivo}</p> : null}
            {f.resultado === "perdida" ? <p><b>Fase:</b> {rotuloEtapa(f.fase)} · <b>Concorrente:</b> {f.concorrente ?? "—"}</p> : null}
            {f.resultado === "ganha" ? (
              <>
                <p>Reunião de arranque a {fData(f.arranque_em)} · avaliação aos 3 meses a {fData(f.avaliacao_em)}</p>
                {f.contratos.length ? (
                  <ul className="list-disc pl-5">
                    {f.contratos.map((k) => <li key={k.id}><span className="bmg-num">{k.numero}</span> · {k.servico_codigo} {k.servico_nome} · {k.empresa ?? "—"} · {fEur(k.valor_mensal_inicial)}/mês</li>)}
                  </ul>
                ) : null}
                {f.edificio_id ? (
                  <Link to={`/edificios/${f.edificio_id}`} className="inline-flex h-9 items-center gap-1.5 rounded-md border px-3 font-medium hover:bg-muted">
                    <Building2 className="h-4 w-4" aria-hidden="true" />Abrir edifício{f.edificio_nome ? ` ${f.edificio_nome}` : ""}
                  </Link>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}
        {pode && (aberta || l.resultado === "reativavel") ? (
          <div className="grid gap-3 sm:grid-cols-3" data-alvo="fecho" tabIndex={-1}>
            {aberta ? (
              <div className={cn("bmg-fl-fecho ganha min-w-0", !noFecho && "parado")}>
                <Trophy className="h-6 w-6" aria-hidden="true" />
                <p className="text-sm text-muted-foreground" id="bmg-ganha-dica">
                  {noFecho ? "Precisa da proposta apresentada, CONTROLO verde e a morada." : `Só se ganha na etapa Fecho (a lead está em «${rotuloEtapa(l.etapa)}»).`}
                </p>
                {pbAceite ? (
                  <p className="bmg-chip sla-bom flex w-fit max-w-full items-start gap-1 !whitespace-normal !rounded-xl" data-testid="bmg-selo-aceite-portal">
                    <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />Aceite pelo cliente no portal a {fDataHora(pbAceite.decidida_em)}
                  </p>
                ) : null}
                {pacotesFecho.length ? (
                  <label className="flex w-full min-w-0 flex-col gap-1 text-sm">
                    <span className="font-medium">Pacote do contrato</span>
                    <select className="h-10 w-full max-w-full rounded-lg border border-input bg-background px-3 text-sm" value={pacote} disabled={!noFecho || fechar.isPending}
                      onChange={(e) => { setTocado(true); setPacote(e.target.value as NivelPacote); }}>
                      {pacotesFecho.map((p) => (
                        <option key={p.nivel} value={p.nivel}>
                          {p.nome !== p.nivel ? `${p.nivel} · ${p.nome}` : p.nivel} · {fEur(p.preco_mensal)}/mês{pbAceite?.pacote_aceite === p.nivel ? " (aceite pelo cliente)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <Button type="button" className="bmg-btn-pri w-full gap-1.5" disabled={!noFecho || fechar.isPending} aria-describedby="bmg-ganha-dica" onClick={pedirGanha}>
                  <Check className="h-4 w-4" aria-hidden="true" />Ganha
                </Button>
              </div>
            ) : null}
            <div className="bmg-fl-fecho perdida">
              <ThumbsDown className="h-6 w-6" aria-hidden="true" />
              <p className="text-sm text-muted-foreground">Motivo real, fase e concorrente.</p>
              <Button type="button" variant="outline" className="w-full border-destructive/50 text-destructive hover:bg-destructive/10" onClick={() => setDlg("perdida")}>Perdida</Button>
            </div>
            {aberta ? (
              <div className="bmg-fl-fecho reativavel">
                <Hourglass className="h-6 w-6" aria-hidden="true" />
                <p className="text-sm text-muted-foreground">Reativações aos 3, 6 e 12 meses.</p>
                <Button type="button" variant="outline" className="w-full" onClick={() => setDlg("reativavel")}>Reativável</Button>
              </div>
            ) : null}
            {l.resultado === "reativavel" ? (
              <div className="bmg-fl-fecho">
                <RotateCcw className="h-6 w-6" aria-hidden="true" />
                <p className="text-sm text-muted-foreground">Volta à jornada na etapa em que estava.</p>
                <Button type="button" variant="outline" className="w-full gap-1.5" disabled={reabrir.isPending} onClick={() => reabrir.mutate({ id: l.id })}>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />Reabrir lead em «{rotuloEtapa(l.etapa)}»
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
        {aberta && !noFecho ? (
          <p className="text-sm text-muted-foreground">A jornada avança passo a passo: leve a lead até «Fecho» para a poder ganhar. <button type="button" className="underline" onClick={() => irPara("resumo")}>Ver a ficha</button></p>
        ) : null}
      </Bloco>
      {d.reativacoes.length ? (
        <Bloco titulo="Reativações" texto="Aos 3, 6 e 12 meses depois de a lead ficar reativável.">
          <ul className="grid gap-2 sm:grid-cols-3">
            {d.reativacoes.map((r) => (
              <li key={r.id} className="rounded-xl border px-3 py-2 text-sm">
                <label className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" className="h-5 w-5 accent-[#4462ff]" checked={!!r.feita_em} disabled={!pode || reat.isPending}
                    onChange={() => reat.mutate({ id: r.id, feita: !r.feita_em })} />
                  Aos <b className="bmg-num">{r.meses}</b> meses · {fData(r.data)}
                </label>
                {r.resultado ? <p className="mt-1 text-xs text-muted-foreground">{r.resultado}</p> : null}
              </li>
            ))}
          </ul>
        </Bloco>
      ) : null}
      {dlg ? <DialogoFecho id={l.id} resultado={dlg} etapa={l.etapa} aoFechar={() => setDlg(null)} /> : null}
      {dialogo}
    </div>
  );
}
