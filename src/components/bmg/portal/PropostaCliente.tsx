// BMG-Services (F2d, 16/12): a proposta no portal do cliente (prospect). O cliente vê a proposta congelada na R2 como apresentação
// (os 13 diapositivos de proposta/Diapositivos.tsx, só leitura, montados de bmg_portal_ler_proposta().conteudo: nunca custos), a
// validade, escolhe um pacote (só os `aceitaveis`: os que estavam verdes) e:
//  - «Aceitar»: código SMS (Edge Function bmg-portal, enviar_codigo_proposta → verificar_codigo_proposta) e só depois
//    bmg_portal_aceitar_proposta (a RPC consome o código). Sem código válido não se chama a RPC. Aceitar é final;
//  - «Recusar» com motivo opcional (bmg_portal_recusar_proposta). Depois de recusar ainda pode aceitar enquanto for válida.
// O servidor decide (pode_aceitar, pode_recusar, estado): o ecrã mostra o que vem.
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { BadgeCheck, CalendarClock, Check, ChevronLeft, ChevronRight, Maximize2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  useAceitarProposta, useEnviarCodigoProposta, usePortalProposta, useRecusarProposta, useVerificarCodigoProposta,
} from "@/hooks/bmg/usePortalCliente";
import type { LeituraPropostaPortal, NivelPacoteProposta, PacoteCongelado, PropostaPortalEu } from "@/hooks/bmg/tiposF2d";
import { ROTULO_ESTADO_PUBLICACAO } from "@/hooks/bmg/tiposF2d";
import { Carregando, ErroLeitura, fData, fDataHora, fEur } from "../pecas";
import { DIAPOSITIVOS } from "../leads/regrasLeads";
import { ProvedorProposta } from "../proposta/ajustes";
import { Diapositivo, TOTAL } from "../proposta/Diapositivos";
import { Apresentacao, Tela } from "../proposta/Palco";
import { propostaDoConteudo } from "../proposta/conteudoCongelado";
import "../proposta/proposta.css";
import "../edificio/ficha.css";

const nada = () => undefined;

/** As propostas do prospect: uma escolha (se houver mais de uma) e a proposta escolhida. */
export function PropostasDoCliente({ propostas, topo }: { propostas: PropostaPortalEu[]; topo?: ReactNode }) {
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const id = escolhida && propostas.some((x) => x.publicacao_id === escolhida) ? escolhida : propostas[0]?.publicacao_id ?? null;
  return (
    <section className="space-y-4" aria-label="As suas propostas">
      {propostas.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Propostas">
          {propostas.map((x) => (
            <button key={x.publicacao_id} type="button" role="tab" aria-selected={x.publicacao_id === id}
              className={cn("rounded-xl border px-3 py-2 text-left text-sm", x.publicacao_id === id ? "border-[#4462ff] bg-[#4462ff]/10" : "hover:bg-muted")}
              onClick={() => setEscolhida(x.publicacao_id)}>
              <b className="block">{x.nome}</b>
              <span className="text-xs text-muted-foreground">{ROTULO_ESTADO_PUBLICACAO[x.estado] ?? x.estado}{x.valida_ate ? ` · válida até ${fData(x.valida_ate)}` : ""}</span>
            </button>
          ))}
        </div>
      ) : null}
      {id ? <PropostaCliente key={id} publicacao={id} topo={topo} /> : null}
    </section>
  );
}

export function PropostaCliente({ publicacao, topo }: { publicacao: string; topo?: ReactNode }) {
  const q = usePortalProposta(publicacao);
  if (q.isError) return <ErroLeitura erro={q.error} aoTentar={() => q.refetch()} />;
  if (q.isLoading || !q.data) return <Carregando texto="A abrir a sua proposta…" />;
  return <VistaPropostaCliente l={q.data} topo={topo} />;
}

export function VistaPropostaCliente({ l, topo }: { l: LeituraPropostaPortal; topo?: ReactNode }) {
  const conteudo = l.conteudo;
  const montada = useMemo(() => (conteudo ? propostaDoConteudo(conteudo) : null), [conteudo]);
  const [i, setI] = useState(0);
  const [apres, setApres] = useState(false);
  const pacotes: PacoteCongelado[] = conteudo?.resumo.pacotes ?? [];
  const aceitaveis = new Set<string>(l.aceitaveis ?? conteudo?.aceitaveis ?? []);
  const recomendado = conteudo?.resumo.recomendado ?? null;
  const [pacote, setPacote] = useState<NivelPacoteProposta | null>(() =>
    (recomendado && aceitaveis.has(recomendado) ? recomendado : (pacotes.find((p) => aceitaveis.has(p.nivel))?.nivel ?? null)));
  const [dlg, setDlg] = useState<"aceitar" | "recusar" | null>(null);

  const ver = useCallback((n: ReactNode) => (
    montada ? <ProvedorProposta p={montada.p} ajustes={montada.ajustes} editavel={false} definir={nada}>{n}</ProvedorProposta> : null
  ), [montada]);
  const sairApres = useCallback((k: number) => { setI(k); setApres(false); }, []);

  const nome = conteudo?.resumo.nome ?? "Proposta";
  const decidida = l.estado === "aceite" || l.estado === "recusada";

  return (
    <div className="space-y-4" data-testid="bmg-portal-proposta">
      <div className="bmg-prop-topo">
        <div className="min-w-0">
          <p className="bmg-prop-topo-k">Proposta {conteudo?.resumo.numero ?? ""} · BMG-Services</p>
          <h2 className="bmg-prop-topo-t">{nome}</h2>
          <p className="bmg-prop-topo-s">
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            {l.valida_ate ? `Válida até ${fData(l.valida_ate)}` : "Validade de 30 dias"}
            {conteudo?.resumo.morada ? <span>· {conteudo.resumo.morada}</span> : null}
          </p>
        </div>
        {topo ? <div className="flex flex-wrap items-center gap-2">{topo}</div> : null}
      </div>

      {l.pre_visualizacao ? <p className="bmg-prop-aviso info">Pré-visualização da gestão: só leitura, não conta como vista pelo cliente.</p> : null}

      {l.estado === "aceite" ? (
        <p className="flex items-start gap-2 rounded-xl border border-emerald-600/40 bg-emerald-600/10 px-4 py-3 text-sm" role="status">
          <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <span>Aceitou o pacote <b>{l.pacote_aceite}</b> a {fDataHora(l.decidida_em)}. O seu comercial entra em contacto para confirmar o contrato e o arranque.</span>
        </p>
      ) : l.estado === "recusada" ? (
        <p className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm" role="status">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
          <span>Recusou esta proposta a {fDataHora(l.decidida_em)}{l.motivo_recusa ? ` («${l.motivo_recusa}»)` : ""}.
            {l.pode_aceitar ? ` Se mudar de ideias, ainda a pode aceitar até ${fData(l.valida_ate)}.` : ""}</span>
        </p>
      ) : l.estado !== "publicada" ? (
        <p className="rounded-xl border px-4 py-3 text-sm" role="status">Esta proposta já não está disponível ({(ROTULO_ESTADO_PUBLICACAO[l.estado] ?? l.estado).toLowerCase()}). Fale com o seu comercial.</p>
      ) : null}

      {montada ? (
        <section className="bmg-prop-principal" aria-label={`Diapositivo ${i + 1}: ${DIAPOSITIVOS[i]}`}>
          <div className="bmg-prop-palco" data-testid="bmg-prop-palco">
            <Tela>{ver(<Diapositivo i={i} />)}</Tela>
          </div>
          <div className="bmg-prop-nav">
            <Button type="button" variant="outline" size="sm" onClick={() => setI((x) => Math.max(0, x - 1))} disabled={i === 0} aria-label="Diapositivo anterior">
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <span className="bmg-prop-nav-t"><b>{String(i + 1).padStart(2, "0")}</b> / {TOTAL} · {DIAPOSITIVOS[i]}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => setI((x) => Math.min(TOTAL - 1, x + 1))} disabled={i === TOTAL - 1} aria-label="Diapositivo seguinte">
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
            <span className="flex-1" />
            <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setApres(true)}>
              <Maximize2 className="h-4 w-4" aria-hidden="true" />Ver em ecrã inteiro
            </Button>
          </div>
        </section>
      ) : <p className="text-sm text-muted-foreground">O conteúdo desta proposta não está disponível. Fale com o seu comercial.</p>}

      {pacotes.length ? (
        <section className="bmg-cartao space-y-3 p-5" aria-labelledby="bmg-pc-pacotes">
          <h3 id="bmg-pc-pacotes" className="text-base font-semibold">{decidida && l.estado === "aceite" ? "Pacote aceite" : "Escolha o pacote"}</h3>
          <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Pacotes">
            {pacotes.map((p) => {
              const pode = aceitaveis.has(p.nivel) && l.pode_aceitar;
              const sel = l.estado === "aceite" ? l.pacote_aceite === p.nivel : pacote === p.nivel;
              return (
                <button key={p.nivel} type="button" role="radio" aria-checked={sel} disabled={!pode}
                  className={cn("flex flex-col items-start gap-1 rounded-xl border p-4 text-left transition-colors",
                    sel ? "border-[#4462ff] bg-[#4462ff]/10 ring-2 ring-[#4462ff]/40" : "hover:bg-muted", !pode && "cursor-default opacity-80")}
                  onClick={() => setPacote(p.nivel)} data-nivel={p.nivel}>
                  <span className="flex w-full items-center justify-between gap-2">
                    <b className="text-base">{p.nome}</b>
                    {p.recomendado ? <span className="bmg-chip sla-info">Recomendado</span> : null}
                  </span>
                  <span className="text-xl font-semibold">{fEur(p.preco_mensal)}<span className="text-sm font-normal text-muted-foreground">/mês</span></span>
                  <span className="text-xs text-muted-foreground">{fEur(p.preco_anual)} por ano · valores sem IVA</span>
                  {!aceitaveis.has(p.nivel) && l.estado !== "aceite" ? <span className="text-xs text-muted-foreground">Para este pacote, fale com o seu comercial.</span> : null}
                  {sel ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#2f4be0]"><Check className="h-3.5 w-3.5" aria-hidden="true" />{l.estado === "aceite" ? "Aceite" : "Escolhido"}</span> : null}
                </button>
              );
            })}
          </div>
          {l.pode_aceitar || l.pode_recusar ? (
            <div className="flex flex-wrap gap-2">
              {l.pode_aceitar ? (
                <Button type="button" className="bmg-btn-pri gap-1.5" disabled={!pacote || !aceitaveis.has(pacote)} onClick={() => setDlg("aceitar")}>
                  <Check className="h-4 w-4" aria-hidden="true" />Aceitar{pacote ? ` o pacote ${pacotes.find((p) => p.nivel === pacote)?.nome ?? pacote}` : ""}
                </Button>
              ) : null}
              {l.pode_recusar ? <Button type="button" variant="outline" onClick={() => setDlg("recusar")}>Recusar</Button> : null}
            </div>
          ) : null}
          {l.pode_aceitar ? <p className="text-xs text-muted-foreground">Para aceitar enviamos um código por SMS para {l.telefone_mascarado ?? "o seu telemóvel"}. Aceitar não tem custos nesta fase: o seu comercial confirma depois o contrato consigo.</p> : null}
        </section>
      ) : null}

      {apres && montada ? <Apresentacao inicio={i} aoSair={sairApres} envolver={ver} /> : null}
      {dlg === "aceitar" && pacote ? (
        <DialogoAceitarProposta publicacao={l.publicacao_id} pacote={pacote} rotulo={pacotes.find((p) => p.nivel === pacote)?.nome ?? pacote}
          preco={pacotes.find((p) => p.nivel === pacote)?.preco_mensal ?? null} telefone={l.telefone_mascarado} aoFechar={() => setDlg(null)} />
      ) : null}
      {dlg === "recusar" ? <DialogoRecusarProposta publicacao={l.publicacao_id} validaAte={l.valida_ate} aoFechar={() => setDlg(null)} /> : null}
    </div>
  );
}

/** Aceitar: 1) enviar código SMS; 2) o cliente escreve o código → verificar → só então a RPC de aceitar. */
export function DialogoAceitarProposta({ publicacao, pacote, rotulo, preco, telefone, aoFechar }: {
  publicacao: string; pacote: NivelPacoteProposta; rotulo: string; preco: number | null; telefone: string | null; aoFechar: () => void;
}) {
  const enviar = useEnviarCodigoProposta();
  const verificar = useVerificarCodigoProposta();
  const aceitar = useAceitarProposta();
  const [passo, setPasso] = useState<"pedir" | "codigo">("pedir");
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const ocupado = enviar.isPending || verificar.isPending || aceitar.isPending;

  const pedirCodigo = async () => {
    try { await enviar.mutateAsync(publicacao); setPasso("codigo"); } catch { /* toast */ }
  };
  const confirmar = async () => {
    if (!/^\d{6}$/.test(codigo.trim())) { setErro("O código tem 6 algarismos."); return; }
    setErro(null);
    try {
      await verificar.mutateAsync({ publicacao, codigo: codigo.trim() });
    } catch { return; /* toast; sem código verificado não se aceita */ }
    try {
      await aceitar.mutateAsync({ publicacao, pacote });
      aoFechar();
    } catch { /* toast; fica aberto */ }
  };

  return (
    <Dialog open onOpenChange={(a) => { if (!a && !ocupado) aoFechar(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Aceitar a proposta</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-1">
              <p>Pacote <b>{rotulo}</b>{preco != null ? ` · ${fEur(preco)}/mês` : ""}.</p>
              <p>Para confirmar, enviamos um código por SMS para {telefone ?? "o seu telemóvel"}. Depois de aceite, a decisão não se desfaz.</p>
            </div>
          </DialogDescription>
        </DialogHeader>
        {passo === "codigo" ? (
          <label className="grid gap-1 text-sm" htmlFor="prop-codigo">
            <span className="font-medium">Código recebido por SMS</span>
            <Input id="prop-codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo} disabled={ocupado}
              aria-invalid={!!erro} aria-describedby={erro ? "prop-codigo-erro" : undefined} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))} />
            {erro ? <span id="prop-codigo-erro" role="alert" className="text-destructive">{erro}</span> : null}
            <button type="button" className="justify-self-start text-sm underline underline-offset-2" disabled={ocupado} onClick={pedirCodigo}>Enviar outro código</button>
          </label>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={ocupado} onClick={aoFechar}>Cancelar</Button>
          {passo === "pedir" ? (
            <Button type="button" disabled={ocupado} onClick={pedirCodigo}>{enviar.isPending ? "A enviar…" : "Enviar código por SMS"}</Button>
          ) : (
            <Button type="button" disabled={ocupado} onClick={confirmar}>{ocupado ? "A confirmar…" : "Confirmar aceitação"}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Recusar com motivo opcional. Não é final: enquanto a proposta for válida ainda se pode aceitar. */
export function DialogoRecusarProposta({ publicacao, validaAte, aoFechar }: { publicacao: string; validaAte: string | null; aoFechar: () => void }) {
  const recusar = useRecusarProposta();
  const [motivo, setMotivo] = useState("");
  return (
    <Dialog open onOpenChange={(a) => { if (!a && !recusar.isPending) aoFechar(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Recusar a proposta</DialogTitle>
          <DialogDescription>O seu comercial fica a saber. Se mudar de ideias, ainda a pode aceitar{validaAte ? ` até ${fData(validaAte)}` : " enquanto for válida"}.</DialogDescription>
        </DialogHeader>
        <label className="grid gap-1 text-sm" htmlFor="prop-motivo">
          <span className="font-medium">Motivo (opcional)</span>
          <Textarea id="prop-motivo" rows={3} maxLength={2000} value={motivo} disabled={recusar.isPending} onChange={(e) => setMotivo(e.target.value)} />
        </label>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={recusar.isPending} onClick={aoFechar}>Cancelar</Button>
          <Button type="button" variant="destructive" disabled={recusar.isPending}
            onClick={async () => { try { await recusar.mutateAsync({ publicacao, motivo: motivo.trim() || null }); aoFechar(); } catch { /* toast */ } }}>
            {recusar.isPending ? "A registar…" : "Recusar a proposta"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
