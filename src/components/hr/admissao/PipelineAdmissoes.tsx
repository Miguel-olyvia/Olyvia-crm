/**
 * O separador «Pipeline de admissoes» da lista de Pessoas (P4 da V3a): quem esta em admissao, do convite a ativacao, ligado
 * a `rpc_hr_admissao_listar` por `useAdmissoesPipeline`. Uma linha por processo (`CartaoAdmissao`: dois selos, validade,
 * faixa de progresso), filtros por estado (grupos que viram `p_estados`) e «Mostrar mais» (paginacao por cursor).
 *
 * «Rever» abre a revisao (`RevisaoAdmissaoDialog`, so de consulta na V3a) e so existe com `hr.onboarding.approve` e `hr.pessoas.view`. A
 * organizacao e a ativa no ecra: quem monta este componente deve dar-lhe `key` com o id da organizacao, para uma troca de
 * organizacao fechar a revisao e recomecar o filtro.
 *
 * `vista="colunas"` (so aspeto, usado pela lista de /rh-exemplo): os mesmos cartoes, as mesmas acoes e os mesmos filtros,
 * mas arrumados em colunas por grupo (os grupos de `GRUPOS_PIPELINE`), como um quadro. Continua a ser UMA lista «Admissoes»
 * (cada coluna e um item com a sua sublista), e a ordem dentro de cada coluna e a da base. Sem `vista`, fica a lista de sempre.
 */
import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { CartaoAdmissao } from "@/components/hr/admissao/CartaoAdmissao";
import { RevisaoAdmissaoDialog } from "@/components/hr/admissao/RevisaoAdmissaoDialog";
import { useAdmissoesPipeline, type ErroPipeline } from "@/hooks/useAdmissoesPipeline";
import { usePermissions } from "@/hooks/usePermissions";
import { useTranslation } from "@/hooks/useTranslation";
import {
  GRUPOS_PIPELINE,
  chaveDoErro,
  contagemDoGrupo,
  type GrupoPipelineId,
  type ItemPipeline,
} from "@/lib/hr/admissaoPipeline";
import { cn } from "@/lib/utils";

export type VistaPipeline = "lista" | "colunas";

const chipDaVista = (ativo: boolean, vista: VistaPipeline = "lista"): string =>
  cn(
    "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm motion-reduce:transition-none",
    FOCO,
    vista === "colunas" && "font-semibold transition-all duration-150",
    ativo
      ? cn("border-primary bg-primary text-primary-foreground", vista === "colunas" && "shadow-[0_4px_14px_hsl(var(--primary)/0.3)]")
      : vista === "colunas"
        ? "border-border bg-card text-foreground/80 hover:border-primary/40 hover:text-foreground"
        : "border-input bg-card text-foreground hover:border-foreground/40",
  );

interface FiltrosProps {
  grupo: GrupoPipelineId | null;
  contadores: Readonly<Record<string, number>>;
  aoEscolher: (grupo: GrupoPipelineId | null) => void;
  vista?: VistaPipeline;
}

function Filtros({ grupo, contadores, aoEscolher, vista = "lista" }: FiltrosProps) {
  const { t } = useTranslation();
  const total = Object.values(contadores).reduce((soma, n) => soma + n, 0);
  const chip = (ativo: boolean) => chipDaVista(ativo, vista);
  return (
    <div role="group" aria-label={t("rhAdm.pipeline.filtros")} className={cn("flex flex-wrap", vista === "colunas" ? "gap-1.5" : "gap-2")}>
      <button type="button" aria-pressed={grupo === null} className={chip(grupo === null)} onClick={() => aoEscolher(null)}>
        {grupo === null && <Check className="h-4 w-4" aria-hidden="true" />}
        {t("rhAdm.pipeline.todas")} <span className="tabular-nums">{total}</span>
      </button>
      {GRUPOS_PIPELINE.map((g) => (
        <button key={g.id} type="button" aria-pressed={grupo === g.id} className={chip(grupo === g.id)} onClick={() => aoEscolher(g.id)}>
          {grupo === g.id && <Check className="h-4 w-4" aria-hidden="true" />}
          {t(`rhAdm.grupo.${g.id}`)} <span className="tabular-nums">{contagemDoGrupo(g, contadores)}</span>
        </button>
      ))}
    </div>
  );
}

function ErroDoPipeline({ erro, aoTentar }: { erro: ErroPipeline; aoTentar: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 p-4">
      <p className="text-sm text-destructive">{t(chaveDoErro(erro.codigo, "rhAdm.erro.generico"))}</p>
      <Button type="button" variant="outline" className={cn("min-h-11", FOCO)} onClick={aoTentar}>
        {t("common.retry")}
      </Button>
    </div>
  );
}

/** O tom (so aspeto) do ponto de cada coluna. */
const TOM_DA_COLUNA: Readonly<Record<GrupoPipelineId | "outros", string>> = {
  por_rever: "bg-accent",
  com_a_pessoa: "bg-primary",
  contrato_e_acesso: "bg-sky-500",
  concluidas: "bg-emerald-500",
  terminadas: "bg-muted-foreground/60",
  outros: "bg-muted-foreground/40",
};

interface ColunaPipeline {
  id: GrupoPipelineId | "outros";
  titulo: string;
  contagem: number;
  itens: ItemPipeline[];
}

/** Arruma os itens ja carregados pelas colunas dos grupos (pela ordem dos grupos); um estado fora de todos vai para o fim. */
function colunasDosItens(itens: readonly ItemPipeline[], contadores: Readonly<Record<string, number>>, t: (chave: string) => string): ColunaPipeline[] {
  const colunas: ColunaPipeline[] = GRUPOS_PIPELINE.map((g) => ({
    id: g.id,
    titulo: t(`rhAdm.grupo.${g.id}`),
    contagem: contagemDoGrupo(g, contadores),
    itens: itens.filter(
      (item) => (g.estados as readonly string[]).includes(item.estado) || (g.comTerminados === true && item.estado === "terminado"),
    ),
  }));
  const arrumados = new Set(colunas.flatMap((c) => c.itens));
  const outros = itens.filter((item) => !arrumados.has(item));
  if (outros.length > 0) {
    colunas.push({ id: "outros", titulo: t("hr.convite.estadoAdmissao.desconhecido"), contagem: outros.length, itens: outros });
  }
  return colunas.filter((c) => c.itens.length > 0);
}

export function PipelineAdmissoes({ aoAbrirFicha, vista = "lista" }: { aoAbrirFicha: (pessoaId: string) => void; vista?: VistaPipeline }) {
  const { t } = useTranslation();
  const { hasPermission } = usePermissions();
  // Rever também pede hr.pessoas.view: `rpc_hr_admissao_rever_ler` lê as pendências da pessoa (`hr_admissao_pendencias`), que
  // exigem hr.pessoas.view — só com approve a revisão de um processo em curso é recusada (auditoria de permissões 05/11/2026, B1).
  const podeRever = hasPermission("hr.onboarding.approve") && hasPermission("hr.pessoas.view");
  const [grupoId, setGrupoId] = useState<GrupoPipelineId | null>(null);
  const [emRevisao, setEmRevisao] = useState<ItemPipeline | null>(null);

  const estados = useMemo(() => GRUPOS_PIPELINE.find((g) => g.id === grupoId)?.estados ?? null, [grupoId]);
  const { itens, contadores, carregando, aCarregarMais, temMais, erro, carregarMais, recarregar } = useAdmissoesPipeline({
    estados: estados ? [...estados] : null,
  });

  const resumo = carregando
    ? t("rhAdm.pipeline.carregando")
    : itens.length === 1
      ? t("rhAdm.pipeline.resumoUma")
      : t("rhAdm.pipeline.resumo", { n: itens.length });
  const vazio = !carregando && !erro && itens.length === 0;

  const emColunas = vista === "colunas";

  return (
    <div className="space-y-4">
      {emColunas ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-[620px] text-sm leading-relaxed text-foreground/80">{t("rhAdm.pipeline.explicacao")}</p>
          <Filtros grupo={grupoId} contadores={contadores} aoEscolher={setGrupoId} vista={vista} />
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t("rhAdm.pipeline.explicacao")}</p>
          <Filtros grupo={grupoId} contadores={contadores} aoEscolher={setGrupoId} />
        </>
      )}
      <p role="status" aria-live="polite" aria-atomic="true" className="min-h-5 text-sm tabular-nums text-muted-foreground">
        {erro && itens.length === 0 ? "" : resumo}
      </p>

      {erro && <ErroDoPipeline erro={erro} aoTentar={recarregar} />}

      {vazio && (
        <div
          className={cn(
            "flex flex-wrap items-center gap-3 border border-dashed border-border p-4",
            emColunas ? "rounded-[20px] bg-card px-5 py-8" : "rounded-xl",
          )}
        >
          <p className="text-sm text-foreground">{grupoId ? t("rhAdm.pipeline.vazioFiltro") : t("rhAdm.pipeline.vazio")}</p>
          {grupoId && (
            <Button type="button" className={cn("min-h-11", FOCO)} onClick={() => setGrupoId(null)}>
              {t("rhAdm.pipeline.verTodas")}
            </Button>
          )}
        </div>
      )}

      {itens.length > 0 && !emColunas && (
        <ul aria-label={t("rhAdm.pipeline.lista")} className="divide-y overflow-hidden rounded-xl border border-border bg-card">
          {itens.map((item) => (
            <CartaoAdmissao key={item.conviteId} item={item} podeRever={podeRever} aoRever={setEmRevisao} aoAbrirFicha={aoAbrirFicha} />
          ))}
        </ul>
      )}

      {itens.length > 0 && emColunas && (
        <ul aria-label={t("rhAdm.pipeline.lista")} className="grid items-start gap-3.5 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]">
          {colunasDosItens(itens, contadores, t).map((coluna) => (
            <li key={coluna.id} className="flex flex-col gap-2.5 rounded-[20px] bg-muted/70 p-3">
              <div className="flex items-center justify-between gap-2 px-1.5 py-1">
                <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
                  <span aria-hidden="true" className={cn("size-2 rounded-full", TOM_DA_COLUNA[coluna.id])} />
                  {coluna.titulo}
                </h3>
                <span aria-hidden="true" className="rounded-full bg-card px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-foreground/80">
                  {coluna.itens.length}
                </span>
              </div>
              <ul aria-label={coluna.titulo} className="flex flex-col gap-2.5">
                {coluna.itens.map((item) => (
                  <CartaoAdmissao
                    key={item.conviteId} item={item} podeRever={podeRever} aoRever={setEmRevisao} aoAbrirFicha={aoAbrirFicha}
                    aspeto="cartao"
                  />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}

      {temMais && (
        <Button
          type="button"
          variant="outline"
          className={cn("min-h-11", FOCO)}
          aria-disabled={aCarregarMais || undefined}
          onClick={() => {
            if (!aCarregarMais) void carregarMais();
          }}
        >
          {aCarregarMais ? t("rhAdm.pipeline.aCarregar") : t("rhAdm.pipeline.mostrarMais")}
        </Button>
      )}

      <RevisaoAdmissaoDialog item={emRevisao} aoFechar={() => setEmRevisao(null)} aoDecidido={recarregar} />
    </div>
  );
}
