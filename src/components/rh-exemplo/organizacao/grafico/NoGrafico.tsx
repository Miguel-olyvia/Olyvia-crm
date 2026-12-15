/**
 * O cartão de um nó no organograma em gráfico: nós da estrutura (ícone, nome, tipo e contador, e o custo do mês nos centros
 * quando «Custo por equipa» está ligado), «Sem centro atribuído» e pessoas (iniciais, nome, cargo, chip «Chefia»).
 * O cartão É o `treeitem` (foco e teclado vivem nele); o chevron é só para o rato, como na lista. Um nó que não se pode
 * fechar (no caminho até um resultado da pesquisa) não tem chevron.
 */
import type { KeyboardEvent } from "react";
import { ArrowRightLeft, ChevronDown, UserRoundX } from "lucide-react";
import { ChipChefia } from "@/components/rh-exemplo/organizacao/Chips";
import { TOM_MOSAICO_TIPO } from "@/components/rh-exemplo/organizacao/estilosArvore";
import { ICONE_TIPO } from "@/components/rh-exemplo/organizacao/iconesTipo";
import type { NoPosicionado } from "@/components/rh-exemplo/organizacao/grafico/layout";
import { iniciaisDoNome } from "@/components/rh-exemplo/lib/anexosAdmissao";
import { AvatarRh } from "@/components/rh-exemplo/visual/AvatarRh";
import { FOCO_RH } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import type { NoOrg } from "@/components/rh-exemplo/organizacao/tipos";

/** O identificador do texto que dá o nome acessível ao nó (diferente do da lista). */
const idRotuloGrafico = (id: string): string => `rhOrgG-no-${id}`;

export interface CustoNoCentro {
  /** O valor já formatado («1 234,56 € / mês») ou o aviso «a calcular». */
  texto: string;
}

interface Props {
  pos: NoPosicionado;
  aberto: boolean;
  seleccionado: boolean;
  achado: boolean;
  focavel: boolean;
  /** Tem chevron para abrir/fechar (falso no caminho da pesquisa, que fica sempre aberto). */
  alternavel: boolean;
  custo: CustoNoCentro | null;
  aoClicar: () => void;
  aoAlternar: () => void;
  aoFocar: () => void;
  aoTeclar: (e: KeyboardEvent<HTMLDivElement>) => void;
  setsize: number;
  posinset: number;
}

const CARTAO = "absolute flex cursor-pointer items-center gap-2.5 border bg-card text-left text-card-foreground shadow-[0_1px_2px_hsl(var(--primary)/0.06)] transition-[box-shadow,border-color] duration-150 hover:border-primary/40 hover:shadow-[0_8px_24px_hsl(var(--primary)/0.12)] motion-reduce:transition-none";
const ACHADO = "ring-[3px] ring-accent shadow-[0_10px_24px_hsl(var(--accent)/0.3)]";

function Chevron({ aberto, escuro, aoAlternar }: { aberto: boolean; escuro: boolean; aoAlternar: () => void }) {
  return (
    <span
      aria-hidden="true" data-chevron=""
      onClick={(e) => { e.stopPropagation(); aoAlternar(); }}
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors motion-reduce:transition-none",
        escuro ? "text-white/85 hover:bg-white/15" : "text-muted-foreground hover:bg-primary/[0.08] hover:text-violet-700 dark:hover:text-violet-300",
      )}
    >
      <ChevronDown className={cn("h-4 w-4 transition-transform motion-reduce:transition-none", !aberto && "-rotate-90")} />
    </span>
  );
}

function subtituloDe(no: NoOrg, t: (k: string, p?: Record<string, string | number>) => string): string {
  const n = no.locais ?? no.legais;
  const chave = no.locais !== null ? "rhOrg.aqui" : "rhOrg.pessoas";
  return `${t(`rhOrg.tipo.${no.tipo}`)} · ${t(n === 1 ? `${chave}.um` : `${chave}.n`, { n })}`;
}

export function NoGrafico({ pos, aberto, seleccionado, achado, focavel, alternavel, custo, aoClicar, aoAlternar, aoFocar, aoTeclar, setsize, posinset }: Props) {
  const { t } = useTranslation();
  const { no } = pos;
  const temFilhos = no.filhos.length > 0;
  const comChevron = temFilhos && alternavel;
  const comum = {
    role: "treeitem",
    "aria-level": pos.nivel,
    "aria-setsize": setsize,
    "aria-posinset": posinset,
    "aria-labelledby": idRotuloGrafico(no.id),
    "aria-expanded": temFilhos ? aberto : undefined,
    "aria-selected": seleccionado,
    "data-no": no.id,
    "data-achado": achado ? "true" : undefined,
    tabIndex: focavel ? 0 : -1,
    onClick: aoClicar,
    onFocus: aoFocar,
    onKeyDown: aoTeclar,
    style: { left: pos.x, top: pos.y, width: pos.largura, height: pos.altura },
  } as const;
  const sr = achado ? <span className="sr-only">{t("rhOrg.grafico.correspondeSr")}</span> : null;

  if (no.tipo === "pessoa") {
    return (
      <div {...comum} className={cn(CARTAO, "rounded-[14px] px-2.5", no.chefia && "border-primary/40 bg-primary/[0.04] dark:bg-primary/10", FOCO_RH, achado && ACHADO)}>
        <AvatarRh id={no.pessoaId} iniciais={iniciaisDoNome(no.nome)} className="size-9 rounded-full text-xs" />
        <span id={idRotuloGrafico(no.id)} className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[13px] font-bold leading-tight">{no.nome}</span>
          <span className="truncate text-xs text-muted-foreground">{no.cargo ?? "—"}</span>
          {no.vinculo && <span className="sr-only">{t("rhOrg.vinculoDe", { filial: no.vinculo })}</span>}
          {sr}
        </span>
        {no.vinculo && (
          <span title={t("rhOrg.vinculoDe", { filial: no.vinculo })} className="shrink-0 text-amber-700 dark:text-amber-300">
            <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        )}
        {comChevron && <Chevron aberto={aberto} escuro={false} aoAlternar={aoAlternar} />}
        {no.chefia && <span className="pointer-events-none absolute -top-2.5 right-2 origin-right scale-90"><ChipChefia /></span>}
      </div>
    );
  }

  if (no.tipo === "semCentro") {
    return (
      <div {...comum} className={cn(CARTAO, "rounded-2xl border-dashed bg-card/80 px-3 shadow-none", FOCO_RH, achado && ACHADO)}>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted">
          <UserRoundX className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        </span>
        <span id={idRotuloGrafico(no.id)} className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-semibold">{t("rhOrg.semCentro")}</span>
          <span className="truncate text-xs text-muted-foreground">{t(no.total === 1 ? "rhOrg.pessoas.um" : "rhOrg.pessoas.n", { n: no.total })}</span>
        </span>
        {comChevron && <Chevron aberto={aberto} escuro={false} aoAlternar={aoAlternar} />}
      </div>
    );
  }

  const Icone = ICONE_TIPO[no.tipo];
  const escuro = no.tipo === "grupo" || no.tipo === "empresa";
  return (
    <div
      {...comum}
      className={cn(
        CARTAO, "rounded-2xl px-3",
        escuro && "border-0 bg-[image:var(--gradient-primary)] text-white shadow-[0_6px_18px_hsl(var(--primary)/0.25)]",
        no.tipo === "filial" && "border-primary/35",
        seleccionado && "ring-2 ring-primary/40 dark:ring-primary/60",
        FOCO_RH, achado && ACHADO,
      )}
    >
      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", escuro ? "bg-white/20 text-white" : TOM_MOSAICO_TIPO[no.tipo])}>
        <Icone className="h-[18px] w-[18px]" aria-hidden="true" />
      </span>
      <span id={idRotuloGrafico(no.id)} className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-bold leading-tight">{no.nome}</span>
        <span className={cn("truncate text-xs", escuro ? "text-white/85" : "text-muted-foreground")}>{subtituloDe(no, t)}</span>
        {custo && <span className="truncate text-xs font-bold tabular-nums text-violet-700 dark:text-violet-300" data-testid={`rhorg-custo-${no.id}`}>{custo.texto}</span>}
        {sr}
      </span>
      {comChevron && <Chevron aberto={aberto} escuro={escuro} aoAlternar={aoAlternar} />}
    </div>
  );
}
