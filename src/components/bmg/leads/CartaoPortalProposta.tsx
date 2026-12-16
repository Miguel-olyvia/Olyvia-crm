// BMG-Services (F2d, 16/12): a proposta da lead no portal do cliente (separador Proposta). Depois da R2 o comercial publica a
// proposta congelada (Edge Function bmg-portal, publicar_proposta): o contacto da lead recebe um acesso de prospect e vê-a 30 dias.
// O botão só fica ativo com a R2 registada e um telemóvel válido (o cliente aceita com código SMS); senão mostra o motivo que a base
// devolve (bmg_ler_proposta_portal.motivo_nao_publicar). O cartão de estado mostra publicada, vista, aceite/recusada (pacote, data,
// motivo) e a validade; «Revogar acesso» pede confirmação; depois de revogada pode «Republicar»; já publicada, «Reenviar convite».
import { CheckCircle2, Globe, Send, ShieldOff, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDespublicarProposta, usePropostaPortal, usePublicarProposta } from "@/hooks/bmg/usePropostaPortal";
import { MOTIVO_NAO_PUBLICAR, ROTULO_ESTADO_PUBLICACAO, type EstadoPublicacao, type MotivoNaoPublicar } from "@/hooks/bmg/tiposF2d";
import type { DetalheLead } from "@/hooks/bmg/tiposF2";
import { fData, fDataHora, fEur } from "../pecas";
import { Bloco, Estado, useConfirmarLead } from "./pecasLead";
import type { TomEstado } from "./regrasLeads";

const TOM: Record<EstadoPublicacao, TomEstado> = {
  publicada: "info", aceite: "bom", recusada: "mau", expirada: "medio", revogada: "sem", encerrada: "sem", substituida: "sem",
};

/** O motivo calculado no ecrã quando a base ainda não respondeu (ou não tem a F2d): R2 e telemóvel. */
function motivoLocal(d: DetalheLead): MotivoNaoPublicar | null {
  if (d.lead.resultado) return "lead_fechada";
  if (d.proposta?.estado !== "apresentada") return "sem_r2";
  if (!d.lead.email?.trim()) return "sem_email";
  if ((d.lead.telefone ?? "").replace(/\D/g, "").length < 9) return "sem_telemovel";
  return null;
}

export function CartaoPortalProposta({ d }: { d: DetalheLead }) {
  const l = d.lead;
  const portal = usePropostaPortal(l.id);
  const publicar = usePublicarProposta();
  const despublicar = useDespublicarProposta();
  const { confirmar, dialogo } = useConfirmarLead();
  const x = portal.dados;
  const pb = x?.publicacao ?? null;
  const ativa = !!pb && pb.estado !== "revogada";
  const motivo: MotivoNaoPublicar | null = x ? x.motivo_nao_publicar : motivoLocal(d);
  // sem resposta da base (F2d por aplicar), o botão segue a regra local; a Edge Function é que decide
  const podePublicar = x ? x.pode_publicar : d.permissoes.pode_editar && !motivo;
  const reenviar = !!x && motivo === "ja_publicada" && x.pode_despublicar && pb?.estado === "publicada";
  const ocupado = publicar.isPending || despublicar.isPending;
  const rotuloPublicar = pb && pb.estado === "revogada" ? "Republicar no portal" : "Publicar no portal";

  const pedirPublicar = () => confirmar({
    titulo: pb?.estado === "revogada" ? "Republicar a proposta no portal?" : "Publicar a proposta no portal do cliente?",
    texto: (
      <>
        <p>O contacto da lead ({l.contacto_nome || "—"}, {l.email || "sem email"}) recebe por email o acesso ao portal e vê a proposta
          tal como foi apresentada na R2, válida até {fData(x?.valida_ate ?? d.proposta?.valida_ate)}.</p>
        <p>Pode escolher um dos pacotes verdes e aceitá-lo com um código SMS ({l.telefone || "sem telemóvel"}), ou recusar. Aceitar não ganha a lead: confirma-se no Fecho.</p>
      </>
    ),
    acao: pb?.estado === "revogada" ? "Republicar" : "Publicar",
    aoConfirmar: () => publicar.mutate({ id: l.id }),
  });
  const pedirRevogar = () => confirmar({
    titulo: "Revogar o acesso à proposta?",
    texto: (
      <>
        <p>A proposta deixa de aparecer no portal de imediato. Se o acesso só existir como prospect, a conta deixa de entrar no portal.</p>
        <p>Pode voltar a publicar enquanto a proposta for válida.</p>
      </>
    ),
    acao: "Revogar acesso",
    perigo: true,
    aoConfirmar: () => despublicar.mutate({ id: l.id }),
  });

  if (portal.emPreparacao) {
    return (
      <Bloco titulo="Portal do cliente" texto="A publicação da proposta no portal ainda não está ligada nesta base de dados." />
    );
  }

  return (
    <Bloco titulo="Portal do cliente"
      texto="Depois da R2 a proposta pode ficar no portal do cliente durante a validade: o cliente escolhe o pacote e aceita com código SMS, ou recusa."
      acoes={d.permissoes.pode_editar ? (
        <>
          {reenviar ? (
            <Button type="button" variant="outline" size="sm" className="gap-1.5" disabled={ocupado} onClick={() => publicar.mutate({ id: l.id })}>
              <Send className="h-4 w-4" aria-hidden="true" />Reenviar convite
            </Button>
          ) : motivo === "ja_publicada" ? null : (
            <Button type="button" size="sm" className="bmg-btn-pri gap-1.5" disabled={!podePublicar || ocupado} aria-describedby={motivo ? "bmg-portal-motivo" : undefined}
              onClick={pedirPublicar} data-testid="bmg-publicar-portal">
              <Globe className="h-4 w-4" aria-hidden="true" />{publicar.isPending ? "A publicar…" : rotuloPublicar}
            </Button>
          )}
          {x?.pode_despublicar ? (
            <Button type="button" variant="outline" size="sm" className="gap-1.5 border-destructive/50 text-destructive hover:bg-destructive/10" disabled={ocupado} onClick={pedirRevogar}>
              <ShieldOff className="h-4 w-4" aria-hidden="true" />Revogar acesso
            </Button>
          ) : null}
        </>
      ) : null}>
      {motivo && motivo !== "ja_publicada" ? <p id="bmg-portal-motivo" className="text-sm text-muted-foreground">{MOTIVO_NAO_PUBLICAR[motivo]}</p> : null}
      {portal.carregando ? <p className="text-sm text-muted-foreground">A ler o estado no portal…</p> : null}
      {pb ? (
        <div className="space-y-3 rounded-xl border p-4 text-sm" data-testid="bmg-portal-estado">
          <p className="flex flex-wrap items-center gap-2">
            <Estado tom={TOM[pb.estado] ?? "sem"}>{ROTULO_ESTADO_PUBLICACAO[pb.estado] ?? pb.estado}</Estado>
            {!pb.proposta_atual ? <span className="text-muted-foreground">(versão anterior da proposta)</span> : null}
          </p>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-xs text-muted-foreground">Publicada</dt><dd>{fDataHora(pb.publicada_em)}{pb.publicada_por_nome ? ` · ${pb.publicada_por_nome}` : ""}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Vista pelo cliente</dt><dd>{pb.vista_em ? `${fDataHora(pb.vista_em)}${pb.vistas > 1 ? ` · ${pb.vistas} vezes` : ""}` : "Ainda não"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Válida até</dt><dd>{fData(pb.expira_em)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Acesso</dt><dd>{x?.acesso ? `${x.acesso.email}${x.acesso.tem_conta ? "" : " (sem conta)"}` : "—"}</dd></div>
          </dl>
          {pb.estado === "aceite" ? (
            <p className="flex items-start gap-2 rounded-lg bg-emerald-600/10 px-3 py-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              <span>Aceite pelo cliente a {fDataHora(pb.decidida_em)}: pacote <b>{pb.pacote_aceite}</b>{pb.preco_aceite != null ? `, ${fEur(pb.preco_aceite)}/mês` : ""}
                {pb.prova === "OTP_SMS_VERIFIED" ? " · confirmado por código SMS" : ""}. Confirme o ganho no Fecho.</span>
            </p>
          ) : null}
          {pb.estado === "recusada" ? (
            <p className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
              <span>Recusada pelo cliente a {fDataHora(pb.decidida_em)}{pb.motivo_recusa ? `: «${pb.motivo_recusa}»` : " (sem motivo)"}. Enquanto for válida, ainda a pode aceitar.</span>
            </p>
          ) : null}
          {pb.estado === "revogada" ? (
            <p className="text-muted-foreground">Acesso revogado a {fDataHora(pb.revogada_em)}{pb.revogada_motivo ? ` (${pb.revogada_motivo})` : ""}.</p>
          ) : null}
        </div>
      ) : !portal.carregando && !ativa ? <p className="text-sm text-muted-foreground">Ainda não publicada no portal.</p> : null}
      {dialogo}
    </Bloco>
  );
}
