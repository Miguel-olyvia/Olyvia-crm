// BMLar Beta (18/12/2026, especificação 20.4 fase 4 e 20.5 A): o cartão do ativo escolhido no 3D do edifício. Diz o estado por
// palavras, mostra a barra «Em dia» (o valor, a cor com texto, o motivo, a última e a próxima vez) e traz a ação (no portal,
// «Reportar problema»). Leve: não importa three nem lê dados; recebe tudo por props (o ecrã é visorEdificio.tsx).
// A cor nunca vem sozinha: há sempre um ícone e um texto.
import { useId, type ReactNode } from "react";
import { CircleCheck, CircleDashed, Clock3, Hourglass, TriangleAlert, X } from "lucide-react";
import { NOME_TIPO, type EstadoAtivo, type TipoAtivo } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import type { BarraAtivo, CorBarra } from "../jogo/regrasSaude";
import { BotaoPrincipal, Etiqueta } from "../pecas";
import { dataCurta, estadoEmPalavras } from "./regrasVisor";

// o verde do tema não chega ao contraste de texto pequeno em fundo claro: o texto leva um verde mais escuro; os ícones e as barras ficam com o do tema
const TEXTO_COR: Record<CorBarra, string> = { verde: "text-[hsl(152_60%_26%)] dark:text-success", amarelo: "text-warning-text", vermelho: "text-destructive", cinza: "text-muted-foreground" };
const COR_ICONE: Record<CorBarra, string> = { ...TEXTO_COR, verde: "text-success" };
const FUNDO_COR: Record<CorBarra, string> = { verde: "bg-success", amarelo: "bg-warning", vermelho: "bg-destructive", cinza: "bg-muted-foreground/50" };
const ICONE_COR = { verde: CircleCheck, amarelo: Clock3, vermelho: TriangleAlert, cinza: CircleDashed } as const;

/** O ícone de cada estado (o mesmo no cartão e na legenda do 3D). */
export function IconeEstado({ cor, className }: { cor: CorBarra; className?: string }) {
  const Icone = ICONE_COR[cor];
  return <Icone className={cn("shrink-0", COR_ICONE[cor], className)} aria-hidden="true" />;
}

export interface CartaoAtivoProps {
  nome: string;
  codigo: string | null;
  tipo: TipoAtivo;
  estado: EstadoAtivo;
  /** A barra «Em dia» do ativo; null se a saúde ainda não se leu (ou falhou): o cartão não inventa estado. */
  barra: BarraAtivo | null;
  /** A saúde está a ser lida (em vez de «sem estado», diz que está a chegar). */
  aLerEstado?: boolean;
  /** O cliente pediu para tirar este equipamento e a BMG ainda não decidiu. */
  aEsperaDeSair?: boolean;
  /** Uma nota curta por baixo do nome (na equipa: «posição gravada»). */
  nota?: ReactNode;
  /** O botão grande do cartão (no portal: «Reportar problema»). */
  acao?: { rotulo: string; aoClicar: () => void } | null;
  aoFechar: () => void;
  className?: string;
}

export function CartaoAtivo({ nome, codigo, tipo, estado, barra, aLerEstado = false, aEsperaDeSair = false, nota, acao, aoFechar, className }: CartaoAtivoProps) {
  const idTitulo = useId(), idBarra = useId();
  const palavras = estadoEmPalavras(barra, estado);
  const valor = barra ? Math.round(Math.min(100, Math.max(0, barra.valor))) : 0;
  const ultima = dataCurta(barra?.ultima), proxima = dataCurta(barra?.proxima);
  return (
    <section aria-labelledby={idTitulo} className={cn("border border-foreground bg-background text-sm", className)}>
      <div className="flex items-start gap-2 pl-4">
        <div className="min-w-0 flex-1 space-y-0.5 py-3">
          <Etiqueta>{NOME_TIPO[tipo]}{codigo ? ` · ${codigo}` : ""}</Etiqueta>
          <h3 id={idTitulo} className="break-words text-lg font-semibold leading-snug">{nome}</h3>
          {nota ? <p className="text-xs text-muted-foreground">{nota}</p> : null}
        </div>
        <button
          type="button"
          aria-label="Fechar o cartão do ativo"
          onClick={aoFechar}
          className="grid h-11 w-11 shrink-0 place-items-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-3 border-t border-border px-4 py-3">
        {palavras ? (
          <p className={cn("flex items-center gap-2 font-semibold", TEXTO_COR[palavras.cor])}>
            <IconeEstado cor={palavras.cor} className="h-5 w-5" />
            {palavras.texto}
          </p>
        ) : (
          <p className="text-muted-foreground">{aLerEstado ? "A ler o estado…" : "O estado deste ativo não está disponível neste momento."}</p>
        )}

        {barra ? (
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span id={idBarra} className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Em dia</span>
              {barra.semRotina ? (
                <span className="text-xs text-muted-foreground">sem rotina</span>
              ) : (
                <span className={cn("text-sm font-semibold tabular-nums", TEXTO_COR[barra.cor])}>{valor}%</span>
              )}
            </div>
            {barra.semRotina ? (
              // sem rotina não há barra que desça: fica o carril vazio, tracejado
              <div aria-hidden="true" className="h-2.5 w-full border border-dashed border-muted-foreground/60" />
            ) : (
              <div role="meter" aria-labelledby={idBarra} aria-valuemin={0} aria-valuemax={100} aria-valuenow={valor} aria-valuetext={`${valor}%: ${palavras?.texto ?? ""}`} className="h-2.5 w-full border border-foreground/40 bg-border">
                <div className={cn("h-full motion-safe:transition-[width] motion-safe:duration-500 motion-safe:ease-out", FUNDO_COR[barra.cor])} style={{ width: `${valor}%` }} />
              </div>
            )}
            <p className="leading-snug">{barra.motivo}</p>
            {barra.semRotina ? null : (
              <dl className="grid grid-cols-2 gap-x-3 border-t border-border pt-2 text-xs">
                <div className="min-w-0">
                  <dt className="font-semibold uppercase tracking-[0.14em] text-muted-foreground">Última vez</dt>
                  <dd className="break-words text-sm">{ultima ?? "Ainda não houve"}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="font-semibold uppercase tracking-[0.14em] text-muted-foreground">Próxima</dt>
                  <dd className="break-words text-sm">{proxima ? `até ${proxima}` : "Sem data"}</dd>
                </div>
              </dl>
            )}
          </div>
        ) : null}

        {aEsperaDeSair ? (
          <p className="flex items-start gap-2 border border-warning/60 px-3 py-2 text-xs leading-snug">
            <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-warning-text" aria-hidden="true" />
            <span><b className="font-semibold">À espera da BMG.</b> Foi pedido para tirar este equipamento. Continua aqui até a BMG validar.</span>
          </p>
        ) : null}
      </div>

      {acao ? (
        <div className="border-t border-border p-3">
          <BotaoPrincipal type="button" className="h-12 w-full" onClick={acao.aoClicar}>{acao.rotulo}</BotaoPrincipal>
        </div>
      ) : null}
    </section>
  );
}
