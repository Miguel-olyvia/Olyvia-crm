// BMG-Services (fase 1): o resumo ao vivo do formulário da ocorrência (à direita em ecrãs largos, em baixo nos estreitos). Só mostra
// o que está escrito no formulário: número (editar) ou «Nova», título, selos de tipo/prioridade/origem/empresa, onde, responsável e o
// SLA com o anel (criar: registo agora + horas; editar: o registo original + horas, como o servidor).
// 20270166300000: a categoria (selo com ícone), os selos do impacto e o número de fotografias (guardadas + por carregar).
import type { ReactNode } from "react";
import { Building2, CalendarClock, Camera, MapPin, Receipt, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  ROTULO_CATEGORIA, ROTULO_ORIGEM, ROTULO_TIPO_OCORRENCIA, type CategoriaOcorrencia, type EstadoOcorrencia, type OcorrenciaResumo, type OrigemOcorrencia, type Prioridade,
  type TipoOcorrencia,
} from "@/hooks/bmg/tipos";
import { Avatar, ChipEmpresa, SeloPrioridade, SeloSla, fEur } from "../../pecas";
import { AnelSla } from "../AnelSla";
import { SeloEstadoOc } from "../EstadoEmLinha";
import { ICONE_CATEGORIA, SelosImpacto, type Impacto } from "./CamposDetalhe";

export interface DadosResumo {
  numero: string | null;
  estado: EstadoOcorrencia | null;
  titulo: string;
  tipo: TipoOcorrencia;
  prioridade: Prioridade;
  origem: OrigemOcorrencia;
  empresa: string | null;
  edificio: string | null;
  espaco: string | null;
  equipamento: string | null;
  responsavel: string | null;
  cargo: string | null;
  sla: Pick<OcorrenciaResumo, "estado" | "sla_horas" | "sla_limite" | "criada_em" | "resolvida_em">;
  limiteTexto: string | null;
  foraContrato: boolean;
  extra: number | null;
  categoria?: CategoriaOcorrencia | null;
  impacto?: Impacto;
  /** Fotografias guardadas + por carregar. */
  fotos?: number;
}

function Linha({ icone: I, rotulo, children }: { icone: typeof MapPin; rotulo: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <I className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0">
        <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{rotulo}</dt>
        <dd className="m-0 text-[13.5px] font-medium leading-snug">{children}</dd>
      </div>
    </div>
  );
}

export function ResumoOcorrencia({ d, agora, className }: { d: DadosResumo; agora: number; className?: string }) {
  const onde = [d.espaco, d.equipamento].filter(Boolean).join(" · ");
  const IconeCat = d.categoria ? ICONE_CATEGORIA[d.categoria] : null;
  return (
    <aside aria-label="Resumo da ocorrência" className={cn("foc-resumo", className)}>
      <div className="foc-resumo-topo">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#4462ff] dark:text-[#b3beff]">{d.numero ?? "Nova"}</span>
          {d.estado ? <SeloEstadoOc e={d.estado} /> : <span className="bmg-chip sla-info">Por registar</span>}
        </div>
        <p className={cn("mt-2 line-clamp-3 break-words text-[17px] font-semibold leading-snug tracking-tight", !d.titulo.trim() && "text-muted-foreground")}>
          {d.titulo.trim() || "Sem título ainda"}
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <span className="bmg-chip e-outra">{ROTULO_TIPO_OCORRENCIA[d.tipo]}</span>
          <SeloPrioridade p={d.prioridade} />
          <span className="bmg-chip sla-sem">{ROTULO_ORIGEM[d.origem]}</span>
          {d.empresa ? <ChipEmpresa nome={d.empresa} /> : null}
          {d.categoria && IconeCat ? (
            <span className="bmg-chip e-outra inline-flex items-center gap-1" data-testid="oc-resumo-categoria">
              <IconeCat className="h-3 w-3" aria-hidden="true" />{ROTULO_CATEGORIA[d.categoria]}
            </span>
          ) : null}
        </div>
        {d.impacto ? <div className="mt-2" data-testid="oc-resumo-impacto"><SelosImpacto i={d.impacto} /></div> : null}
      </div>

      <div className="foc-resumo-sla">
        <AnelSla o={d.sla} tamanho={58} comTexto={false} agora={agora} />
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Prazo de resposta</p>
          <SeloSla o={d.sla} agora={agora} />
          <p className="text-xs text-muted-foreground">{d.limiteTexto ? `limite: ${d.limiteTexto}` : "Sem SLA."}</p>
        </div>
      </div>

      <dl className="grid gap-3 px-4 pb-4">
        <Linha icone={Building2} rotulo="Edifício">{d.edificio ?? <span className="text-muted-foreground">Por escolher</span>}</Linha>
        <Linha icone={MapPin} rotulo="Espaço e equipamento">{onde || <span className="text-muted-foreground">Sem espaço nem equipamento</span>}</Linha>
        <div className="flex items-center gap-2.5">
          {d.responsavel ? <Avatar nome={d.responsavel} empresa={d.empresa} tamanho={30} /> : (
            <span className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full border border-dashed border-muted-foreground/40 text-muted-foreground" aria-hidden="true">
              <Wrench className="h-3.5 w-3.5" />
            </span>
          )}
          <div className="min-w-0">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Responsável</dt>
            <dd className="m-0 truncate text-[13.5px] font-medium">
              {d.responsavel ?? "Por atribuir"}{d.cargo ? <span className="font-normal text-muted-foreground"> · {d.cargo}</span> : null}
            </dd>
          </div>
        </div>
        <Linha icone={d.foraContrato ? Receipt : CalendarClock} rotulo="Contrato">
          {d.foraContrato ? <>Fora do contrato{d.extra ? <> · extra de <strong>{fEur(d.extra)}</strong></> : null}</> : "Dentro do contrato"}
        </Linha>
        {d.fotos !== undefined ? (
          <Linha icone={Camera} rotulo="Fotografias">
            <span data-testid="oc-resumo-fotos">{d.fotos === 0 ? "Sem fotografias" : d.fotos === 1 ? "1 fotografia" : `${d.fotos} fotografias`}</span>
          </Linha>
        ) : null}
      </dl>
    </aside>
  );
}
