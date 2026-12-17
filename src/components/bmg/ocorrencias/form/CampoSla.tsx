// BMG-Services (fase 1): o prazo de resposta (SLA) em horas: atalhos 4/8/24/48/72 h, «Sem SLA» e o campo livre (inteiro 1–720,
// vazio = sem SLA, validado no formulário), com a data limite ao lado. O limite conta desde o registo da ocorrência (criar: agora;
// editar: a data em que foi registada), como no servidor.
import { useId } from "react";
import { Hourglass, Timer } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { CampoForm, RotuloGrupo } from "./SecaoForm";
import { SeletorCartoes, type OpcaoCartao } from "./SeletorCartoes";
import { horasSlaValidas, limiteSla, textoLimite } from "./formatos";

const ATALHOS_SLA = [4, 8, 24, 48, 72] as const;
type ValorAtalho = `${(typeof ATALHOS_SLA)[number]}` | "sem";

const OPCOES: OpcaoCartao<ValorAtalho>[] = [
  ...ATALHOS_SLA.map((h) => ({ valor: `${h}` as ValorAtalho, rotulo: `${h} h`, icone: Timer })),
  { valor: "sem", rotulo: "Sem SLA", icone: Hourglass },
];

export function CampoSla({ valor, aoMudar, erro, desativado, inicio, agora, editar }: {
  valor: string;
  aoMudar: (v: string) => void;
  erro?: string;
  desativado: boolean;
  /** O início da contagem (ms): agora ao criar; o registo ao editar. */
  inicio: number;
  agora: number;
  editar: boolean;
}) {
  const idAtalhos = useId();
  const horas = horasSlaValidas(valor);
  const atalho: ValorAtalho | "" = !valor.trim() ? "sem" : (OPCOES.some((o) => o.valor === valor.trim()) ? (valor.trim() as ValorAtalho) : "");
  const limite = horas ? limiteSla(inicio, horas) : null;
  const passou = limite ? limite.getTime() < agora : false;

  return (
    <div className="space-y-3">
      <div>
        <RotuloGrupo id={idAtalhos}>Prazo de resposta (SLA)</RotuloGrupo>
        <SeletorCartoes variante="botao" rotuloId={idAtalhos} valor={atalho} opcoes={OPCOES} desativado={desativado}
          aoMudar={(v) => aoMudar(v === "sem" ? "" : v)} />
      </div>
      <div className="grid items-start gap-3 sm:grid-cols-[180px_1fr]">
        <CampoForm rotulo="SLA (horas)" erro={erro} ajuda="Entre 1 e 720 horas. Vazio = sem SLA.">
          {(p) => (
            <div className="relative">
              <Input {...p} type="number" min={1} max={720} step={1} inputMode="numeric" value={valor} disabled={desativado}
                onChange={(e) => aoMudar(e.target.value)} className="h-11 rounded-xl pr-10 tabular-nums" />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground" aria-hidden="true">h</span>
            </div>
          )}
        </CampoForm>
        <div
          aria-live="polite"
          className={cn(
            "flex min-h-[44px] items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm sm:mt-[22px]",
            limite ? (passou ? "border-[#c4224a]/30 bg-[#c4224a]/[0.06]" : "border-[#4462ff]/25 bg-[#4462ff]/[0.05]") : "border-dashed text-muted-foreground",
          )}
        >
          <Timer className={cn("h-4 w-4 shrink-0", limite ? (passou ? "text-[#c4224a]" : "text-[#4462ff]") : "")} aria-hidden="true" />
          {limite ? (
            <span>
              <span className="text-muted-foreground">Limite: </span>
              <strong className="font-semibold" data-testid="oc-limite-sla">{textoLimite(limite, agora)}</strong>
              <span className="block text-xs text-muted-foreground">
                {editar ? "Conta desde o registo da ocorrência." : "Conta desde o registo, ao gravar."}
                {passou ? " Este prazo já passou." : ""}
              </span>
            </span>
          ) : <span>Sem prazo de resposta.</span>}
        </div>
      </div>
    </div>
  );
}
