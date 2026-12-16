// BMG-Services (fase 2): os diálogos das Leads de edifícios: «Nova lead» (empresa/edifício e contacto, depois abre a ficha), o fecho
// como Perdida (motivo real, fase e concorrente) ou Reativável (motivo opcional), «Ajustar pacotes desta proposta» (serviços além do
// FM por pacote) e o mover UM passo (avançar/recuar), com confirmação quando recuar substitui a proposta já apresentada e quando se
// avança com condições em falta («Avançar mesmo assim», 16/12: o que falta é um aviso, não um bloqueio).
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAvancarLead, useFecharLead, useGuardarLead, useGuardarOrcamentoLead, useRecuarLead } from "@/hooks/bmg/useLeads";
import type { EtapaLead, NivelPacote, ServicoPedido } from "@/hooks/bmg/tiposF2";
import { Campo, Regra, useConfirmarLead } from "./pecasLead";
import { CHAVES_ETAPAS, IDX_R2, NOME_SERVICO, PACOTES, motivoSoPreco, rotuloEtapa } from "./regrasLeads";

export function DialogoNovaLead({ org, aoFechar }: { org: string; aoFechar: () => void }) {
  const [nome, setNome] = useState("");
  const [contacto, setContacto] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const guardar = useGuardarLead();
  const navegar = useNavigate();

  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!nome.trim() || !contacto.trim()) { setErro("Preencha a empresa ou edifício e o nome do contacto."); return; }
    setErro(null);
    try {
      const id = await guardar.mutateAsync({ organization_id: org, nome: nome.trim(), contacto_nome: contacto.trim() });
      aoFechar();
      if (id) navegar(`/edificios/leads/${id}`);
    } catch { /* toast com a mensagem do servidor */ }
  };

  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submeter} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Nova lead</DialogTitle>
            <DialogDescription>A lead entra em «Entrada». O resto (origem, perfil, filtro ICP) preenche-se na ficha.</DialogDescription>
          </DialogHeader>
          <Campo rotulo="Empresa ou edifício" obrigatorio valor={nome} aoMudar={setNome} />
          <Campo rotulo="Contacto: nome" obrigatorio valor={contacto} aoMudar={setContacto} />
          {erro ? <p role="alert" className="text-sm font-medium text-destructive">{erro}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
            <Button type="submit" disabled={guardar.isPending}>Criar lead</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Perdida (motivo real, fase, concorrente) ou Reativável (motivo opcional). A ação é irreversível no ecrã: o botão diz o que faz. */
export function DialogoFecho({ id, resultado, etapa, aoFechar }: {
  id: string; resultado: "perdida" | "reativavel"; etapa: EtapaLead; aoFechar: () => void;
}) {
  const [motivo, setMotivo] = useState("");
  const [fase, setFase] = useState<string>(etapa);
  const [concorrente, setConcorrente] = useState("");
  const [data, setData] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const fechar = useFecharLead();
  const perdida = resultado === "perdida";

  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    if (perdida) {
      if (!motivo.trim() || motivoSoPreco(motivo)) { setErro("Indique o motivo real da perda (não basta «preço»)."); return; }
      if (!concorrente.trim()) { setErro("Indique o concorrente."); return; }
    }
    setErro(null);
    try {
      const r = await fechar.mutateAsync({
        id, resultado, dados: { motivo: motivo.trim() || null, fase: perdida ? fase : null, concorrente: perdida ? concorrente.trim() : null, data: data || null },
      });
      if (r?.ok) aoFechar();
    } catch { /* toast */ }
  };

  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submeter} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{perdida ? "Marcar a lead como perdida" : "Marcar a lead como reativável"}</DialogTitle>
            <DialogDescription>
              {perdida
                ? "A perda fica registada com o motivo real, a fase em que se perdeu e o concorrente. Só se desfaz reabrindo uma lead reativável."
                : "Criam-se as reativações aos 3, 6 e 12 meses. Uma lead reativável pode ser reaberta mais tarde."}
            </DialogDescription>
          </DialogHeader>
          <Campo rotulo={perdida ? "Motivo real da perda" : "Motivo (opcional)"} tipo="area" obrigatorio={perdida} valor={motivo} aoMudar={setMotivo}
            ajuda={perdida ? "«Preço» sozinho não chega: diga o que pesou de facto." : undefined} />
          {perdida ? (
            <>
              <Campo rotulo="Fase em que se perdeu" tipo="lista" vazio={null} valor={fase} aoMudar={setFase}
                opcoes={CHAVES_ETAPAS.map((k) => ({ v: k, l: rotuloEtapa(k) }))} />
              <Campo rotulo="Concorrente" obrigatorio valor={concorrente} aoMudar={setConcorrente} />
            </>
          ) : null}
          <Campo rotulo="Data (vazio = hoje)" tipo="data" valor={data} aoMudar={setData} />
          {erro ? <p role="alert" className="text-sm font-medium text-destructive">{erro}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
            <Button type="submit" variant={perdida ? "destructive" : "default"} disabled={fechar.isPending}>
              {perdida ? "Marcar como perdida" : "Marcar como reativável"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const SERV_PACOTE: readonly ServicoPedido[] = ["S3", "S2", "S4"];

/** «Ajustar pacotes desta proposta»: os serviços além do FM (sempre incluído) em cada pacote, só para esta lead. */
export function DialogoAjustarPacotes({ id, atuais, aoFechar }: {
  id: string; atuais: Record<NivelPacote, ServicoPedido[]>; aoFechar: () => void;
}) {
  const [sel, setSel] = useState<Record<NivelPacote, ServicoPedido[]>>(atuais);
  const guardar = useGuardarOrcamentoLead();
  const alternar = (n: NivelPacote, s: ServicoPedido) =>
    setSel((x) => ({ ...x, [n]: x[n].includes(s) ? x[n].filter((y) => y !== s) : [...x[n], s] }));

  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    try {
      await guardar.mutateAsync({ id, dados: { pacotes_ajuste: sel } });
      aoFechar();
    } catch { /* toast */ }
  };

  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submeter} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Ajustar pacotes desta proposta</DialogTitle>
            <DialogDescription>O Facility Management entra sempre. Escolha os serviços além do FM em cada pacote; só muda esta lead.</DialogDescription>
          </DialogHeader>
          {PACOTES.map((n) => (
            <fieldset key={n} className="rounded-xl border p-3">
              <legend className="px-1 text-sm font-semibold">{n} · serviços além do FM</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                {SERV_PACOTE.map((s) => (
                  <label key={s} className="flex min-h-6 items-center gap-2">
                    <input type="checkbox" className="h-4 w-4" checked={sel[n].includes(s)} onChange={() => alternar(n, s)} />
                    {s} {NOME_SERVICO[s]}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
            <Button type="submit" disabled={guardar.isPending}>Guardar pacotes desta proposta</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Avançar e recuar UM passo. Avançar com condições em falta pede confirmação com a lista. Recuar para antes da R2 com a proposta apresentada pede confirmação (a proposta passa a substituída). */
export function useMoverLead() {
  const avancar = useAvancarLead(rotuloEtapa);
  const recuar = useRecuarLead(rotuloEtapa);
  const { confirmar, dialogo } = useConfirmarLead();
  const mover = (l: { id: string; nome: string; etapa_idx: number }, dir: 1 | -1, propostaApresentada: boolean, falta: readonly { titulo: string; texto: string | null }[] = []) => {
    if (dir === 1) {
      if (!falta.length) { avancar.mutate({ id: l.id }); return; }
      // O que falta é um aviso: confirma-se com a lista e avança-se mesmo assim (fica no histórico).
      confirmar({
        titulo: `Avançar «${l.nome}» para ${rotuloEtapa(CHAVES_ETAPAS[l.etapa_idx + 1])} com ${falta.length} ${falta.length === 1 ? "condição" : "condições"} em falta?`,
        texto: (
          <>
            <ul className="space-y-1" data-testid="bmg-lead-avancar-falta">
              {falta.map((f) => <li key={f.titulo} className="flex gap-2"><span aria-hidden="true">·</span><span><b className="font-semibold text-foreground">{f.titulo}</b>{f.texto ? ` — ${f.texto}` : ""}</span></li>)}
            </ul>
            <p>Pode preencher mais tarde. O avanço com condições em falta fica registado no histórico da lead.</p>
          </>
        ),
        acao: "Avançar mesmo assim",
        aoConfirmar: () => avancar.mutate({ id: l.id, mesmoAssim: true }),
      });
      return;
    }
    const alvo = CHAVES_ETAPAS[l.etapa_idx - 1];
    if (propostaApresentada && l.etapa_idx - 1 < IDX_R2) {
      confirmar({
        titulo: `Recuar «${l.nome}» para ${rotuloEtapa(alvo)}?`,
        texto: <Regra>A proposta apresentada passa a substituída e nasce uma versão nova em preparação. A ficha e o orçamento voltam a poder mudar.</Regra>,
        acao: "Recuar e substituir a proposta",
        perigo: true,
        aoConfirmar: () => recuar.mutate({ id: l.id }),
      });
      return;
    }
    recuar.mutate({ id: l.id });
  };
  return { mover, ocupado: avancar.isPending || recuar.isPending, dialogo };
}
