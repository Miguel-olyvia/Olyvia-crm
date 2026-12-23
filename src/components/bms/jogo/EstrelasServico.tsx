// BMLar Beta (18/12/2026): as estrelas do serviço (especificação, secção 20.5 G). Junto de uma tarefa concluída, o cliente PODE dar
// 1 a 5 estrelas com um toque: sem janelas, sem confirmação, sem avisos por cima. Mostra a que já foi dada; tocar noutra muda-a.
// Sem a tabela na base (migração 20270168300000 por correr) não aparece nada. 23/12/2026: o portal passou a perguntar «Como correu?»
// num cartão (portal/ComoCorreu.tsx) e a BMG Services vê a média de cada técnico; o cliente nunca vê nomes.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Star } from "lucide-react";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { mensagemErroAvaliacao, useAvaliacoes, useAvaliarTarefa } from "@/hooks/bms/useSaudeBms";
import { cn } from "@/lib/utils";
import { EstrelasFixas } from "./saudePecas";

const NOMES = ["Mau", "Fraco", "Razoável", "Bom", "Excelente"] as const;

export function EstrelasServico({ tarefaId, edificioId, leitura = false, grande = false, aoTocar, aoDar }: { tarefaId: string; edificioId: string; leitura?: boolean; grande?: boolean; /** No toque, antes de guardar. */ aoTocar?: () => void; /** Depois de ficarem guardadas. */ aoDar?: (n: number) => void }): JSX.Element | null {
  const { ehMae } = useEscopoBms();
  const { porTarefa, semTabela, isLoading, error } = useAvaliacoes(edificioId);
  const avaliar = useAvaliarTarefa();
  const dada = porTarefa[tarefaId]?.estrelas ?? null;
  // o toque mostra-se logo (antes de a base responder); se falhar, volta ao que estava
  const [escolhida, setEscolhida] = useState<number | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);
  const [estado, setEstado] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const grupo = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (escolhida != null && dada === escolhida) setEscolhida(null);
  }, [dada, escolhida]);
  useEffect(() => {
    if (estado?.tipo !== "ok") return;
    const id = window.setTimeout(() => setEstado(null), 4000);
    return () => window.clearTimeout(id);
  }, [estado]);

  if (!ehMae || semTabela || isLoading) return null;
  // sem saber se já há estrelas, não se deixa avaliar por cima às cegas
  if (error) return leitura ? null : <p className="text-xs text-muted-foreground">Não foi possível ler a avaliação.</p>;
  const valor = escolhida ?? dada;

  if (leitura) return valor ? <EstrelasFixas n={valor} /> : null;

  const dar = (n: number) => {
    if (avaliar.isPending || n === valor) return;
    aoTocar?.();
    setEscolhida(n);
    setEstado(null);
    avaliar.mutate(
      // o comentário que já lá estava segue junto: no portal, sem ele, apagava-se
      { tarefaId, estrelas: n, comentario: porTarefa[tarefaId]?.comentario ?? undefined },
      {
        onSuccess: () => { setEstado({ tipo: "ok", texto: "Obrigado." }); aoDar?.(n); },
        onError: (e) => {
          setEscolhida(null);
          setEstado({ tipo: "erro", texto: mensagemErroAvaliacao(e) });
        },
      },
    );
  };
  const mostrar = sobre ?? valor ?? 0;
  // As setas só passam o foco de estrela em estrela (não avaliam: cada avaliação grava-se logo); Enter ou Espaço dá as estrelas.
  const aoTeclar = (e: KeyboardEvent<HTMLButtonElement>, n: number) => {
    const para = e.key === "ArrowRight" || e.key === "ArrowDown" ? (n % 5) + 1
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? ((n + 3) % 5) + 1
        : e.key === "Home" ? 1 : e.key === "End" ? 5 : null;
    if (para == null) return;
    e.preventDefault();
    grupo.current?.querySelector<HTMLButtonElement>(`[data-estrela="${para}"]`)?.focus();
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2">
      <div
        ref={grupo}
        role="radiogroup"
        aria-label={valor ? `A sua avaliação: ${valor} de 5. Toque para mudar.` : "Avaliar este serviço (opcional)"}
        className={cn("flex", !grande && "-ml-2.5")}
        onPointerLeave={() => setSobre(null)}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={valor === n}
            // enquanto grava, o botão não se desliga (o foco ficava perdido): só não aceita outro toque
            aria-disabled={avaliar.isPending || undefined}
            tabIndex={(valor ?? 1) === n ? 0 : -1}
            data-estrela={n}
            aria-label={`${n} ${n === 1 ? "estrela" : "estrelas"}: ${NOMES[n - 1]}`}
            onClick={() => dar(n)}
            onKeyDown={(e) => aoTeclar(e, n)}
            onPointerEnter={(e) => { if (e.pointerType === "mouse") setSobre(n); }}
            onFocus={() => setSobre(n)}
            onBlur={() => setSobre(null)}
            className={cn("inline-flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", grande ? "h-12 w-12 sm:h-14 sm:w-14" : "h-11 w-11", avaliar.isPending && "cursor-wait")}
          >
            <Star
              aria-hidden="true"
              className={cn(
                "motion-safe:transition-transform", grande ? "h-8 w-8 sm:h-9 sm:w-9" : "h-5 w-5",
                n <= mostrar ? "fill-primary text-primary" : "fill-transparent text-muted-foreground",
                sobre === n && "motion-safe:scale-110",
              )}
            />
          </button>
        ))}
      </div>
      <span aria-live="polite" className={cn("text-xs", estado?.tipo === "erro" ? "text-destructive" : "text-muted-foreground")}>
        {estado?.texto ?? (avaliar.isPending ? "A guardar…" : "")}
      </span>
    </div>
  );
}
