// BMG-Services (fase 2): os separadores Proposta e Fecho (lProposta, lFecho do protótipo). Proposta: os 13 diapositivos, a R2,
// «Registar apresentação na R2» (congela o orçamento, validade de 30 dias, follow-up D+3/D+6/D+9; confirmação antes), a validade,
// o contador D+n e o follow-up. Nunca por email. Fecho: Ganha só na etapa Fecho (confirmação; cria edifício e contratos), Perdida
// e Reativável em qualquer etapa, reabrir uma reativável, as reativações aos 3, 6 e 12 meses.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Building2, Check, Mail, RotateCcw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fData, fEur } from "../pecas";
import { useApresentarProposta, useFecharLead, useGuardarProposta, useMarcarFollowup, useMarcarReativacao, useReabrirLead } from "@/hooks/bmg/useLeads";
import { Bloco, Campo, Estado, Regra, txt, useConfirmarLead } from "./pecasLead";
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
  const slides = pr?.slides ?? Array<boolean>(13).fill(false);
  const guardar = useGuardarProposta();
  const apresentar = useApresentarProposta();
  const followup = useMarcarFollowup();
  const { confirmar, dialogo } = useConfirmarLead();
  const [r2, setR2] = useState(txt(pr?.r2_em));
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
        acoes={<button type="button" disabled title="Regra do manual" className="inline-flex h-9 cursor-not-allowed items-center gap-1.5 rounded-md border px-3 text-sm opacity-55">
          <Mail className="h-4 w-4" aria-hidden="true" />Enviar por email</button>}>
        <Regra>Nunca se envia uma proposta por email: apresenta-se na R2.</Regra>
        <ol className="grid gap-2 sm:grid-cols-2">
          {DIAPOSITIVOS.map((s, k) => (
            <li key={s} className={cn("flex items-start gap-3 rounded-xl border px-3 py-2 text-sm", slides[k] && "border-emerald-600/40 bg-emerald-600/5")}>
              <span className="bmg-num w-6 font-semibold text-muted-foreground">{String(k + 1).padStart(2, "0")}</span>
              <div className="min-w-0 flex-1">
                <b>{s}</b>
                {k === 3 ? <p className="text-xs text-muted-foreground">{d.diagnostico.problemas || "Por preencher no diagnóstico"} → {d.diagnostico.solucao || "—"} → {d.diagnostico.resultado || "—"}</p> : null}
                {k === 10 && c?.pacotes ? <p className="text-xs text-muted-foreground">{c.pacotes.map((p) => `${p.nivel} ${fEur(p.preco_mensal)}/mês`).join(" · ")}</p> : null}
                {k === 11 ? <p className="text-xs text-muted-foreground">12 meses, renovação automática, denúncia por escrito com 60 dias.</p> : null}
              </div>
              <label className="flex min-h-6 items-center gap-1.5 text-xs">
                <input type="checkbox" className="h-4 w-4" checked={!!slides[k]} disabled={!podeMudar || guardar.isPending}
                  onChange={() => guardar.mutate({ id: l.id, dados: { slides: slides.map((x, i) => (i === k ? !x : !!x)) } })} />
                Pronto<span className="sr-only">: {s}</span>
              </label>
            </li>
          ))}
        </ol>
      </Bloco>
      <Bloco titulo="R2, validade e follow-up">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Campo rotulo="R2 agendada para" tipo="data" valor={r2} aoMudar={setR2} desativado={!podeMudar} />
          {podeMudar ? (
            <div className="flex items-end">
              <Button type="button" variant="outline" className="gap-1.5" disabled={r2 === txt(pr?.r2_em) || guardar.isPending}
                onClick={() => guardar.mutate({ id: l.id, dados: { r2_em: r2 || null } })}><Save className="h-4 w-4" aria-hidden="true" />Guardar R2</Button>
            </div>
          ) : null}
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">Proposta apresentada</span>
            {apresentada ? <span className="text-sm">Apresentada na R2 a {fData(pr?.apresentada_em)}</span> : pode ? (
              <>
                <Button type="button" size="sm" disabled={!!motivoNao || apresentar.isPending} onClick={pedirApresentar}>Registar apresentação na R2</Button>
                {motivoNao ? <span className="text-xs text-muted-foreground">{motivoNao}{!verde && c?.disponivel ? <> <button type="button" className="underline" onClick={() => irPara("orcamento")}>Abrir o orçamento</button></> : null}</span> : null}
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
                <li key={f.id} className="flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2 text-sm">
                  <label className="flex min-h-6 items-center gap-2">
                    <input type="checkbox" className="h-4 w-4" checked={!!f.feito_em} disabled={!pode || followup.isPending}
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

  const pedirGanha = () => confirmar({
    titulo: `Marcar «${l.nome}» como ganha?`,
    texto: (
      <>
        <p>Numa só operação cria-se o edifício (BMGest, em arranque), os espaços base, os equipamentos do levantamento e um contrato por serviço, ativo com início a +15 dias e 12 meses:</p>
        {previstos.length ? <ul className="list-disc pl-5">{previstos.map((k) => <li key={k.servico_codigo}>{k.servico_codigo} {NOME_SERVICO[k.servico_codigo]} · {k.empresa ?? "—"} · {fEur(k.valor_mensal)}/mês</li>)}</ul> : null}
        <p>Fica marcada a reunião de arranque (+7 dias) e a avaliação aos 3 meses. Uma lead ganha não se reabre nem se apaga.</p>
      </>
    ),
    acao: "Marcar como ganha",
    aoConfirmar: () => fechar.mutate({ id: l.id, resultado: "ganha" }),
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
          <div className="flex flex-wrap items-start gap-2">
            {aberta ? (
              <div className="flex flex-col gap-1">
                <Button type="button" className="gap-1.5" disabled={!noFecho || fechar.isPending} aria-describedby="bmg-ganha-dica" onClick={pedirGanha}>
                  <Check className="h-4 w-4" aria-hidden="true" />Ganha
                </Button>
                <span id="bmg-ganha-dica" className="max-w-[260px] text-xs text-muted-foreground">
                  {noFecho ? "Precisa da proposta apresentada, CONTROLO verde e a morada." : `Só se ganha na etapa Fecho (a lead está em «${rotuloEtapa(l.etapa)}»).`}
                </span>
              </div>
            ) : null}
            <Button type="button" variant="outline" className="border-destructive/50 text-destructive hover:bg-destructive/10" onClick={() => setDlg("perdida")}>Perdida</Button>
            {aberta ? <Button type="button" variant="outline" onClick={() => setDlg("reativavel")}>Reativável</Button> : null}
            {l.resultado === "reativavel" ? (
              <Button type="button" variant="outline" className="gap-1.5" disabled={reabrir.isPending} onClick={() => reabrir.mutate({ id: l.id })}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />Reabrir lead em «{rotuloEtapa(l.etapa)}»
              </Button>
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
                <label className="flex min-h-6 items-center gap-2">
                  <input type="checkbox" className="h-4 w-4" checked={!!r.feita_em} disabled={!pode || reat.isPending}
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
