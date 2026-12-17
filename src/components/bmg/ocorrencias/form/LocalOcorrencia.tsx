// BMG-Services (fase 1): «Onde» no formulário da ocorrência. Só lê o que a ficha do edifício já traz (bmg_ler_edificio), sem leituras
// novas: o cartão do edifício (nome, morada, zona), o espaço agrupado por nível (os que não têm nível, pelo tipo), o equipamento da
// empresa responsável (com o estado, a marca, o técnico e a próxima revisão) e o aviso de ocorrências por resolver no mesmo espaço ou
// equipamento (das que a ficha traz).
import { forwardRef, type SelectHTMLAttributes } from "react";
import { Building2, ChevronDown, CircleAlert, Cog, Lock, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  ROTULO_ESTADO_EQUIPAMENTO, ROTULO_TIPO_EQUIPAMENTO, type DadosEdificio, type Equipamento, type EstadoEquipamento, type OcorrenciaResumo,
} from "@/hooks/bmg/tipos";
import { fData } from "../../pecas";
import type { GrupoOpcoes } from "./local";

/* ------------------------------------------------------------------ seletor nativo com grupos ------------------------------------------------------------------ */

/** O <select> nativo do tema (como o NativeSelect), mas com <optgroup>. */
export const SelectAgrupado = forwardRef<HTMLSelectElement, Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange"> & {
  grupos: GrupoOpcoes[];
  vazio: string;
  onValueChange: (v: string) => void;
}>(({ grupos, vazio, onValueChange, value, className, ...p }, ref) => (
  <div className="relative">
    <select
      ref={ref}
      value={value ?? ""}
      onChange={(e) => onValueChange(e.target.value)}
      className={cn(
        "flex h-11 w-full appearance-none rounded-xl border border-input bg-background px-3 pr-9 text-sm transition-colors hover:border-muted-foreground/40",
        "focus:border-[#4462ff] focus:outline-none focus:ring-2 focus:ring-[#4462ff]/30 disabled:cursor-not-allowed disabled:opacity-50",
        !value && "text-muted-foreground",
        className,
      )}
      {...p}
    >
      <option value="">{vazio}</option>
      {grupos.map((g, i) => g.rotulo
        ? <optgroup key={`${g.rotulo}-${i}`} label={g.rotulo}>{g.opcoes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</optgroup>
        : g.opcoes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>))}
    </select>
    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-50" aria-hidden="true" />
  </div>
));
SelectAgrupado.displayName = "SelectAgrupado";

/* ------------------------------------------------------------------ cartões ------------------------------------------------------------------ */

export function CartaoEdificio({ edificio, bloqueado, aCarregar }: { edificio: DadosEdificio | null; bloqueado?: string; aCarregar?: boolean }) {
  return (
    <div className="foc-edificio">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#4462ff] text-white shadow-[0_8px_20px_-8px_rgba(68,98,255,0.7)]" aria-hidden="true">
        <Building2 className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold leading-tight">{edificio?.nome ?? (aCarregar ? "A carregar o edifício…" : "Edifício")}</p>
        {edificio?.morada || edificio?.zona ? (
          <p className="mt-0.5 flex items-start gap-1 text-[12.5px] text-muted-foreground">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0">{[edificio.morada, edificio.zona].filter(Boolean).join(" · ")}</span>
          </p>
        ) : null}
      </div>
      {bloqueado ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border bg-background/70 px-2 py-0.5 text-[11.5px] font-medium text-muted-foreground" title={bloqueado}>
          <Lock className="h-3 w-3" aria-hidden="true" />{bloqueado}
        </span>
      ) : null}
    </div>
  );
}

const TOM_EQ: Record<EstadoEquipamento, string> = {
  operacional: "sla-bom", revisao_agendada: "sla-info", avariado: "sla-mau", fora_servico: "sla-medio",
};

export function CartaoEquipamento({ q, hoje }: { q: Equipamento; hoje: string }) {
  const atraso = !!q.proxima_revisao && q.proxima_revisao.slice(0, 10) < hoje;
  const itens: [string, string][] = [];
  if (q.tipo) itens.push(["Tipo", ROTULO_TIPO_EQUIPAMENTO[q.tipo] ?? q.tipo]);
  if (q.marca) itens.push(["Marca", q.marca]);
  if (q.espaco_nome) itens.push(["Espaço", q.espaco_nome]);
  if (q.tecnico_nome) itens.push(["Técnico", q.tecnico_nome]);
  if (q.ultima_revisao) itens.push(["Última revisão", fData(q.ultima_revisao)]);
  return (
    <div className="rounded-xl border bg-muted/30 p-3.5" data-testid="oc-cartao-equipamento">
      <div className="flex flex-wrap items-center gap-2">
        <Cog className="h-4 w-4 text-[#4462ff]" aria-hidden="true" />
        <span className="text-sm font-semibold">{q.nome}</span>
        {q.estado ? <span className={cn("bmg-chip", TOM_EQ[q.estado] ?? "sla-sem")}>{ROTULO_ESTADO_EQUIPAMENTO[q.estado] ?? q.estado}</span> : null}
        {q.proxima_revisao ? (
          <span className={cn("bmg-chip", atraso ? "sla-mau" : "sla-sem")}>
            Próxima revisão {fData(q.proxima_revisao)}{atraso ? " · em atraso" : ""}
          </span>
        ) : null}
      </div>
      {itens.length ? (
        <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12.5px] sm:grid-cols-3">
          {itens.map(([k, v]) => (
            <div key={k} className="min-w-0"><dt className="text-muted-foreground">{k}</dt><dd className="m-0 truncate font-medium">{v}</dd></div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}

/** O aviso informativo de ocorrências por resolver no espaço/equipamento (não impede nada). */
export function AvisoPorResolver({ onde, lista }: { onde: string; lista: readonly OcorrenciaResumo[] }) {
  if (!lista.length) return null;
  const n = lista.length;
  return (
    <div role="status" className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-[13px]">
      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-warning" aria-hidden="true" />
      <div className="min-w-0">
        <p className="font-semibold">{onde} já tem {n === 1 ? "1 ocorrência por resolver" : `${n} ocorrências por resolver`}.</p>
        <ul className="mt-1 space-y-0.5 text-muted-foreground">
          {lista.slice(0, 3).map((o) => <li key={o.id} className="truncate">{o.numero ? `${o.numero} · ` : ""}{o.titulo}</li>)}
          {n > 3 ? <li>e mais {n - 3}.</li> : null}
        </ul>
        <p className="mt-1 text-xs text-muted-foreground">Confirme que não é a mesma situação antes de registar outra.</p>
      </div>
    </div>
  );
}
