// BMG-Services (fase 1): as peças comuns dos ecrãs de Edifícios, no padrão da Frota (components/frota/pecas.tsx) e com as peças do
// Inventário real (InventoryStatusBadge, InventoryEmptyState). As peças visuais do «tema v2» (chips, selos, anéis, KPI rico, herói,
// vazio ilustrado, segmento, avatar) estão em pecasVisuais.tsx e a fachada em FachadaEdificio.tsx; reexportadas daqui.
import { useId, type ReactNode } from "react";
import { Construction, Loader2, Lock, RefreshCw, TriangleAlert, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/usePermissions";
import { InventoryEmptyState, InventoryStatusBadge, type InventoryTone } from "@/components/frota/inventarioUi";
import { DOC_TABLE_WRAP_CLASS } from "@/components/inventory/DocumentSheet";
import { cn } from "@/lib/utils";
import { mensagemBmg } from "@/hooks/bmg/rpcBmg";
import { ROTULO_ESTADO_OCORRENCIA, type EstadoOcorrencia } from "@/hooks/bmg/tipos";
import { VazioIlustrado } from "./pecasVisuais";

export {
  Anel, AnelPrioridade, Avatar, Barras, BandaHeroi, ChipEmpresa, ChipNivel, ChipServico, IlustracaoVazio, KpiRico, LinhaHoje, Pilha,
  Segmento, SeloPrioridade, SeloSla, TOM_SERVICO, VazioIlustrado, hojeExtenso, iniciais, tomEmpresa,
  type BandaHeroiProps, type ContagemPrioridade, type KpiRicoProps, type TomEmpresa,
} from "./pecasVisuais";
export { FachadaEdificio, type FachadaEdificioProps } from "./FachadaEdificio";

/** As permissões bmg.* (as mesmas de anew_permissions, migração 20270160010000). */
export const PERM_BMG = {
  edificiosVer: "bmg.edificios.ver",
  edificiosEditar: "bmg.edificios.editar",
  ocorrenciasVer: "bmg.ocorrencias.ver",
  ocorrenciasCriar: "bmg.ocorrencias.criar",
  ocorrenciasEditar: "bmg.ocorrencias.editar",
  aprovarEstimativa: "bmg.ocorrencias.aprovar_estimativa",
  verGrupoEdificio: "bmg.ocorrencias.ver_grupo_edificio",
  manutencaoVer: "bmg.manutencao.ver",
  manutencaoEditar: "bmg.manutencao.editar",
  custosVer: "bmg.custos.ver",
  // fase 3 e fase 4 (20270162000000, 20270164000000)
  contratosVer: "bmg.contratos.ver",
  faturacaoVerGrupo: "bmg.faturacao.ver_grupo",
  limpezaVer: "bmg.limpeza.ver",
  limpezaEditar: "bmg.limpeza.editar",
  limpezaRegistar: "bmg.limpeza.registar",
  conciergeVer: "bmg.concierge.ver",
  conciergeEditar: "bmg.concierge.editar",
  conciergeRegistar: "bmg.concierge.registar",
  fmVer: "bmg.fm.ver",
  fmEditar: "bmg.fm.editar",
  equipasVer: "bmg.equipas.ver",
  equipasEditar: "bmg.equipas.editar",
  // fase 5 (20270165000000…020000)
  relatorioVer: "bmg.relatorio.ver",
  relatorioPublicar: "bmg.relatorio.publicar",
  portalGerir: "bmg.portal.gerir",
  // 18/12: a área do técnico (/edificios/hoje) e o registo de revisões e inspeções feitas (bmg_registar_manutencao_feita)
  tecnicoArea: "bmg.tecnico.area",
  manutencaoRegistar: "bmg.manutencao.registar",
  // 18/12: validar (ou devolver para correção) o que os técnicos marcaram feito (/edificios/por-validar e as fichas)
  tarefasValidar: "bmg.tarefas.validar",
} as const;

/** Tem a permissão (falso enquanto as permissões carregam). */
export function useTemBmg() {
  const { hasPermission, loading } = usePermissions();
  return (p: string) => !loading && hasPermission(p);
}

/** O cabeçalho de cada ecrã: «Edifícios › Título», o título, o texto e as ações (como o da Frota). */
export function Cabecalho({ titulo, texto, acoes, migalha }: { titulo: ReactNode; texto?: ReactNode; acoes?: ReactNode; migalha?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <p className="mb-0.5 text-[12.5px] text-muted-foreground">{migalha ?? <>Edifícios › {titulo}</>}</p>
        <h1 tabIndex={-1} className="flex flex-wrap items-center gap-3 text-[22px] font-bold leading-tight focus:outline-none">{titulo}</h1>
        {texto ? <p className="mt-1 max-w-[760px] text-muted-foreground">{texto}</p> : null}
      </div>
      {acoes ? <div className="flex flex-wrap items-center gap-2">{acoes}</div> : null}
    </div>
  );
}

/** As RPC do módulo ainda não existem na base: estado vazio calmo (sem toast, sem erro). */
export function EmPreparacao({ texto }: { texto?: string }) {
  return (
    <InventoryEmptyState
      title="Módulo em preparação"
      description={texto ?? "O módulo Edifícios ainda não está ligado à base de dados desta empresa. Assim que estiver, os edifícios e as ocorrências aparecem aqui."}
      icon={Construction}
    />
  );
}

/** O estado vazio do módulo, com a ilustração do protótipo (prédio e lupa). `icone` fica por compatibilidade (já não se desenha). */
export const Vazio = ({ titulo, texto, children }: { titulo: string; texto?: string; icone?: LucideIcon; children?: ReactNode }) => (
  <VazioIlustrado titulo={titulo} texto={texto}>{children}</VazioIlustrado>
);

export const Carregando = ({ texto = "A carregar…" }: { texto?: string }) => (
  <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{texto}</p>
);

export function ErroLeitura({ erro, aoTentar }: { erro: unknown; aoTentar?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
      <span className="flex items-start gap-2"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />Não foi possível ler: {mensagemBmg(erro)}</span>
      {aoTentar ? <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={aoTentar}><RefreshCw className="h-4 w-4" aria-hidden="true" />Tentar outra vez</Button> : null}
    </div>
  );
}

export const Selo = ({ tom, children, className }: { tom: InventoryTone; children: ReactNode; className?: string }) => (
  <InventoryStatusBadge tone={tom} className={className}>{children}</InventoryStatusBadge>
);

const TOM_ESTADO: Record<EstadoOcorrencia, InventoryTone> = { aberta: "bad", em_curso: "info", resolvida: "ok" };
export const SeloEstadoOcorrencia = ({ e }: { e: EstadoOcorrencia }) => <Selo tom={TOM_ESTADO[e] ?? "neutral"}>{ROTULO_ESTADO_OCORRENCIA[e] ?? e}</Selo>;

/** O selo de só leitura (ocorrência/registo de outra empresa), com cadeado e texto. */
export const SeloSoLeitura = ({ empresa }: { empresa?: string | null }) => (
  <span className="inline-flex items-center gap-1 rounded-md border bg-muted px-1.5 py-0.5 text-[11.5px] font-medium text-muted-foreground" title={empresa ? `Registo da ${empresa}: só leitura` : "Só leitura"}>
    <Lock className="h-3 w-3" aria-hidden="true" />só leitura
  </span>
);

export const Tabela = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn(DOC_TABLE_WRAP_CLASS, "bmg-tabela", className)}>{children}</div>
);

export function Seccao({ titulo, texto, acoes, children, className }: { titulo: string; texto?: ReactNode; acoes?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("space-y-3", className)}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id={id} className="text-base font-semibold">{titulo}</h2>
          {texto ? <p className="text-sm text-muted-foreground">{texto}</p> : null}
        </div>
        {acoes ? <div className="flex flex-wrap items-center gap-2">{acoes}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** «15/12/2026» de YYYY-MM-DD ou ISO; «—» sem data. */
export function fData(v: string | null | undefined): string {
  if (!v) return "—";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00`) : new Date(v);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("pt-PT");
}
export function fDataHora(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
export const fEur = (v: number | null | undefined): string =>
  v == null || !Number.isFinite(Number(v)) ? "—" : Number(v).toLocaleString("pt-PT", { style: "currency", currency: "EUR" });
