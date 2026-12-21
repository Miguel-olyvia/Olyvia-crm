// BMLar Beta (21/12/2026): as barras dos acabamentos do modo «Construir» (como no jogo): a da ferramenta Pintar (tintas e padrões
// das paredes, o chão das salas, a fachada toda) e a do telhado (a forma e a cor). Leve: não importa three.
import { Home, PaintBucket, Pipette } from "lucide-react";
import { cn } from "@/lib/utils";
import { ACABAMENTOS_PAREDE, CHAOS, FORMAS_TELHADO, TELHAS, type FormaTelhado, type IdAcab, type IdChao, type IdTelha, type TelhadoC } from "./regrasConstrucao";
import { botaoAcao, chip, rotulo } from "./construtorEstilos";
import { Amostras } from "./construtorPecas";

/** O desenho de cada padrão na amostra (para se perceber o que é antes de pintar). */
const FUNDO_PADRAO: Partial<Record<IdAcab, string>> = {
  tijolo: "repeating-linear-gradient(0deg, #E9DCCB 0 2px, transparent 2px 9px), repeating-linear-gradient(90deg, #E9DCCB 0 2px, transparent 2px 14px), #B7664A",
  pedra: "radial-gradient(circle at 30% 30%, #D6CEC0 0 28%, transparent 30%), radial-gradient(circle at 75% 70%, #CFC6B6 0 26%, transparent 28%), #9F9789",
  madeira: "repeating-linear-gradient(90deg, #8E6438 0 1px, transparent 1px 6px), #B88A5B",
  riscas: "repeating-linear-gradient(90deg, #C9D7EA 0 5px, #EEF3FA 5px 10px)",
  flores: "radial-gradient(circle, #D9A48F 0 18%, transparent 20%) 0 0 / 10px 10px, #F6E9E3",
  azulejo: "repeating-linear-gradient(0deg, #FFFFFF 0 1px, transparent 1px 8px), repeating-linear-gradient(90deg, #FFFFFF 0 1px, transparent 1px 8px), #BFDCE5",
  betao: "radial-gradient(circle at 25% 25%, #7F7E79 0 6%, transparent 7%), radial-gradient(circle at 75% 75%, #7F7E79 0 6%, transparent 7%), #B3B2AC",
  // da coleção (regrasColecao): fechadas até se ganharem
  azulejo_pt: "radial-gradient(circle, #2F5DA8 0 20%, transparent 22%) 0 0 / 12px 12px, radial-gradient(circle, #2F5DA8 0 14%, transparent 16%) 6px 6px / 12px 12px, #F7F9FC",
  marmore: "linear-gradient(135deg, transparent 44%, #A9A49C 46%, transparent 49%), linear-gradient(62deg, transparent 58%, #BDB8B0 60%, transparent 62%), #ECE9E3",
};
const OPCOES_PAREDE = ACABAMENTOS_PAREDE.map((a) => ({ ...a, fundo: FUNDO_PADRAO[a.id] }));

export type ModoPintar = "paredes" | "chao";

/** A barra da ferramenta Pintar: o que se pinta (paredes ou chão) e com quê; e a fachada toda de uma vez. */
export function BarraPintar({ modo, aoModo, acab, aoAcab, chao, aoChao, aoFachada, contaGotas, aoContaGotas, naDoca = false, fechadas, aoFechada }: {
  /** As peças da coleção ainda por ganhar (id → como se ganha). */
  fechadas?: ReadonlyMap<string, string>;
  aoFechada?: (nome: string, comoGanhar: string) => void;
  /** No painel de construção de baixo (em colunas, sem moldura por cima da cena). */
  naDoca?: boolean;
  modo: ModoPintar; aoModo: (m: ModoPintar) => void;
  acab: IdAcab; aoAcab: (a: IdAcab) => void;
  chao: IdChao; aoChao: (c: IdChao) => void;
  aoFachada: () => void;
  /** O conta-gotas: o próximo toque copia a tinta (ou o chão) em vez de pintar. */
  contaGotas: boolean; aoContaGotas: () => void;
}) {
  return (
    <div role="group" aria-label="Pintar" className={naDoca ? "flex h-full gap-4 overflow-x-auto p-2.5" : "absolute inset-x-0 bottom-0 z-30 max-h-[45%] overflow-y-auto overscroll-contain border-t border-border bg-card p-2 sm:inset-x-auto sm:bottom-auto sm:right-16 sm:top-2 sm:max-h-[calc(100%-1rem)] sm:w-80 sm:border sm:p-3"}>
      <div className={naDoca ? "flex w-56 shrink-0 flex-col gap-1.5" : undefined}>
      <div className="flex items-center gap-1.5" role="group" aria-label="O que se pinta">
        {(["paredes", "chao"] as const).map((m) => (
          <button key={m} type="button" aria-pressed={modo === m} className={cn(chip(modo === m), "flex-1")} onClick={() => aoModo(m)}>{m === "paredes" ? "Paredes" : "Chão"}</button>
        ))}
        <button type="button" aria-pressed={contaGotas} aria-label="Conta-gotas: copiar uma tinta ou um chão" title="Conta-gotas" className={cn(chip(contaGotas), "inline-flex min-w-11 items-center justify-center px-2")} onClick={aoContaGotas}>
          <Pipette className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {naDoca ? null : (
        <div className="mt-2">
          {modo === "paredes"
            ? <Amostras nome="Tinta ou papel" opcoes={OPCOES_PAREDE} valor={acab} aoEscolher={aoAcab} fechadas={fechadas} aoFechada={aoFechada} />
            : <Amostras nome="Chão" opcoes={CHAOS} valor={chao} aoEscolher={aoChao} />}
        </div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        {contaGotas
          ? (modo === "paredes" ? "Conta-gotas: toque numa parede para copiar a tinta dela." : "Conta-gotas: toque no chão de uma sala para copiar o chão.")
          : modo === "paredes" ? "Passe por uma parede para ver como fica. Toque: pinta esse lado. Toque no chão de uma sala: pinta a sala toda por dentro." : "Toque no chão de uma sala para lhe pôr este chão."}
      </p>
      {modo === "paredes" ? (
        <button type="button" className={cn(botaoAcao(), "mt-2 w-full")} onClick={aoFachada}>
          <PaintBucket className="h-4 w-4" aria-hidden="true" />Pintar a fachada toda
        </button>
      ) : null}
      </div>
      {naDoca ? (
        <div className="min-w-0 flex-1 border-l border-border pl-4">
          {modo === "paredes"
            ? <Amostras nome="Tinta ou papel" opcoes={OPCOES_PAREDE} valor={acab} aoEscolher={aoAcab} fechadas={fechadas} aoFechada={aoFechada} />
            : <Amostras nome="Chão" opcoes={CHAOS} valor={chao} aoEscolher={aoChao} />}
        </div>
      ) : null}
    </div>
  );
}

/** A barra do telhado (equipa, com o telhado à vista): a forma e a cor. */
export function BarraTelhado({ telhado, aoMudar, naDoca = false, fechadas, aoFechada }: {
  telhado: TelhadoC; aoMudar: (t: TelhadoC) => void; naDoca?: boolean;
  fechadas?: ReadonlyMap<string, string>; aoFechada?: (nome: string, comoGanhar: string) => void;
}) {
  return (
    <div role="group" aria-label="Telhado" className={naDoca ? "h-full overflow-y-auto p-2.5" : "absolute inset-x-0 bottom-0 z-30 max-h-[45%] overflow-y-auto overscroll-contain border-t border-border bg-card p-2 sm:inset-x-auto sm:bottom-auto sm:right-16 sm:top-2 sm:max-h-[calc(100%-1rem)] sm:w-80 sm:border sm:p-3"}>
      <p className={cn(rotulo, "flex items-center gap-1.5")}><Home className="h-3.5 w-3.5" aria-hidden="true" />Telhado</p>
      <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="Forma do telhado">
        {FORMAS_TELHADO.map((f) => (
          <button key={f.id} type="button" aria-pressed={telhado.forma === f.id} className={cn(chip(telhado.forma === f.id), "px-2.5 normal-case tracking-normal")} onClick={() => aoMudar({ ...telhado, forma: f.id as FormaTelhado })}>{f.nome}</button>
        ))}
      </div>
      <div className="mt-2">
        <Amostras nome="Cor" opcoes={TELHAS} valor={telhado.cor} aoEscolher={(cor: IdTelha) => aoMudar({ ...telhado, cor })} fechadas={fechadas} aoFechada={aoFechada} />
      </div>
    </div>
  );
}
