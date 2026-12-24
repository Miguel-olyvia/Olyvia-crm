// «Como correu?»: um cartão no portal quando um serviço acaba, um de cada vez. Um toque numa estrela chega; as palavras são à escolha.
// Não abre janelas, não conta como coisa por fazer e «Agora não» fica guardado neste aparelho.
import { useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { mensagemErroAvaliacao, useAvaliarTarefa } from "@/hooks/bms/useSaudeBms";
import { useServicosPorAvaliar } from "@/hooks/bms/usePortalBms";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { EstrelasServico } from "../jogo/EstrelasServico";
import { BotaoLigeiro, BotaoPrincipal, CARTAO } from "../pecas";
import { diaLisboa, hojeLisboa, tituloDia } from "../tarefas/regrasTarefas";
import type { EdificioPortal } from "./regrasPortal";
import { porAvaliar, type ServicoPorAvaliar } from "./regrasAvaliar";

const GUARDADO = "bmg-agora-nao";
function lerDeixados(): string[] {
  try { const l: unknown = JSON.parse(localStorage.getItem(GUARDADO) ?? "[]"); return Array.isArray(l) ? l.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
}

export function ComoCorreu({ clienteId, edificios }: { clienteId: string; edificios: readonly Pick<EdificioPortal, "id" | "nome">[] }) {
  const q = useServicosPorAvaliar(clienteId, edificios.map((e) => e.id)), avaliar = useAvaliarTarefa();
  const [deixados, setDeixados] = useState<ReadonlySet<string>>(() => new Set(lerDeixados()));
  /** Já tem estrelas, mas o cartão fica até a pessoa o fechar: pode querer dizer porquê. */
  const [dado, setDado] = useState<{ servico: ServicoPorAvaliar; estrelas: number } | null>(null);
  /** Aquele em que se tocou: fica à vista enquanto grava, mesmo que a lista já tenha outro à frente. */
  const [preso, setPreso] = useState<ServicoPorAvaliar | null>(null);
  const [texto, setTexto] = useState(""), [erro, setErro] = useState<string | null>(null);
  const s = dado?.servico ?? preso ?? porAvaliar(q.data ?? [], deixados, Date.now())[0];
  // não conseguir perguntar não é um problema do cliente: o resto do portal continua
  if (!s) return null;
  const onde = edificios.length > 1 ? edificios.find((e) => e.id === s.edificio_id)?.nome : null;

  function agoraNao() {
    const l = new Set([...deixados, s!.id]);
    setPreso(null);
    setDeixados(l);
    try { localStorage.setItem(GUARDADO, JSON.stringify([...l].slice(-200))); } catch { /* sem onde guardar: só vale até sair da página */ }
  }
  // o que já tem estrelas não volta a ser perguntado, mesmo que a leitura ainda não o traga
  const fechar = () => { if (dado) setDeixados((l) => new Set([...l, dado.servico.id])); setDado(null); setPreso(null); setTexto(""); setErro(null); };
  function enviar() {
    if (!dado || !texto.trim()) return fechar();
    setErro(null);
    avaliar.mutate({ tarefaId: dado.servico.id, estrelas: dado.estrelas, comentario: texto }, { onSuccess: fechar, onError: (e) => setErro(mensagemErroAvaliacao(e)) });
  }

  return (
    <section aria-label="Como correu o serviço" className={cn(CARTAO, "bms-entra p-5")}>
      <div className="flex items-center gap-4">
        <Predio semente={s.edificio_id} humor={dado && dado.estrelas <= 2 ? "triste" : dado && dado.estrelas === 3 ? "assim" : "feliz"} className="h-16 shrink-0" />
        <div className="min-w-0">
          <h2 className="text-xl font-semibold leading-tight">{dado ? "Estrelas entregues" : "Como correu?"}</h2>
          <p className="break-words font-medium">{s.titulo}</p>
          <p className="text-sm text-muted-foreground">{[tituloDia(diaLisboa(s.checkout_em), hojeLisboa()), onde].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <EstrelasServico key={s.id} grande tarefaId={s.id} edificioId={s.edificio_id} aoTocar={() => setPreso(s)} aoDar={(n) => setDado({ servico: s, estrelas: n })} />
        {dado ? null : <BotaoLigeiro type="button" onClick={agoraNao}>Agora não</BotaoLigeiro>}
      </div>
      {dado ? (
        <div className="bms-entra mt-2 space-y-3">
          <label htmlFor="cc-texto" className="block pl-1 text-sm font-semibold">{dado.estrelas <= 3 ? "O que podíamos ter feito melhor?" : "Quer deixar uma palavra à equipa?"}</label>
          <Textarea id="cc-texto" value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={500} rows={3} placeholder="Se quiser" />
          {erro ? <p role="alert" className="text-sm text-destructive">{erro}</p> : null}
          <div className="flex justify-end gap-2">
            {texto.trim() ? <BotaoLigeiro type="button" onClick={fechar}>Não enviar</BotaoLigeiro> : null}
            <BotaoPrincipal type="button" onClick={enviar} disabled={avaliar.isPending}>{avaliar.isPending ? "A enviar…" : texto.trim() ? "Enviar" : "Fechar"}</BotaoPrincipal>
          </div>
        </div>
      ) : null}
    </section>
  );
}
