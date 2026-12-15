// A aba «Carreira» da ficha de RH (ficha 360°): a linha do tempo da pessoa, com a marca de hoje e filtros por tipo, o gráfico
// da evolução da retribuição e um resumo em contagens. Só UI e só leituras que a ficha já faz: cada fonte usa o mesmo hook da
// aba atual e só aparece com a MESMA permissão dessa aba (ver `vault/maquetes/rh-wow/origens.md`, ponto 2):
//   contratos, renovações (só as do contrato em vigor, como a aba Contratos), alterações e a data de antiguidade —
//   `hr.pessoas.vinculos.view`; cargo — `hr.pessoas.laborais.view`;
//   retribuição e equipamentos — `hr.pessoas.retribuicao.view`; ausências — a regra do resumo de ausências da ficha;
//   documentos — `hr.pessoas.documentos.view` (ou os próprios, com `.view.own`); anexos da admissão — `hr.pessoas.view` (ou `.own`).
// Sem permissão, o leitor nem se monta (não se pede nada à base) e o tipo não aparece — nem como zero. Um filtro cujas fontes
// estão todas sem permissão ou recusadas também não aparece.
import { useCallback, useMemo, useState } from "react";
import {
  Briefcase, CalendarDays, Euro, FileCheck2, FileText, History, Laptop, Lock, Paperclip, PenLine, RefreshCw, UserPlus, type LucideIcon,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { dataDeHojeISO } from "@/components/rh-exemplo/lib/afectacoes";
import { nomeTipoAusencia } from "@/components/rh-exemplo/lib/ausencias";
import { chipRh, numeroDoChip } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import type { AbaProps } from "./AbasPessoa";
import { useAusenciasDaFicha } from "./ausenciasDaFichaContexto";
import { GraficoRetribuicao } from "./carreira/GraficoRetribuicao";
import {
  LerAlteracoes, LerAnexos, LerCargos, LerDocumentos, LerEquipamentos, LerRenovacoes, LerRetribuicoes,
  type AoLer, type Leitura, type LeiturasCarreira,
} from "./carreira/LeitoresCarreira";
import {
  contarPorGrupo, filtrarPorGrupo, linhasDaLinhaTempo, localeDaLingua, montarLinhaTempo,
  type EventoCarreira, type GrupoFiltro, type TipoEvento,
} from "./carreira/linhaTempo";

const ICONE: Readonly<Record<TipoEvento, LucideIcon>> = {
  admissao: UserPlus, contrato: FileCheck2, renovacao: RefreshCw, alteracao: PenLine, cargo: Briefcase, retribuicao: Euro,
  ausencia: CalendarDays, equipamento: Laptop, documento: FileText, anexo: Paperclip,
};

const TOM: Readonly<Record<TipoEvento, string>> = {
  admissao: "bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-200",
  contrato: "bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-200",
  renovacao: "bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-200",
  alteracao: "bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-200",
  cargo: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-200",
  retribuicao: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-200",
  ausencia: "bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-200",
  equipamento: "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200",
  documento: "bg-pink-100 text-pink-700 dark:bg-pink-900/50 dark:text-pink-200",
  anexo: "bg-pink-100 text-pink-700 dark:bg-pink-900/50 dark:text-pink-200",
};

const SEM_LEITURAS: LeiturasCarreira = {};
const SEM_VINCULOS: AbaProps["ficha"]["vinculos"] = [];

const pronto = <T,>(l: Leitura<T> | undefined): T | undefined => (l?.estado === "pronto" ? l.dados : undefined);
const recusado = (l: Leitura<unknown> | undefined): boolean => l?.estado === "recusado";

/** O que quem olha pode ver, pelas mesmas regras das abas atuais (`useContextoFicha`). */
function permissoesDaCarreira({ pessoa, ctx }: Pick<AbaProps, "pessoa" | "ctx">) {
  const w = ctx.trabalho;
  const souAPessoa = ctx.minhaPessoaId === pessoa.id;
  return {
    vinculos: w.podeVerVinculos,
    cargos: w.podeVerLaborais,
    retribuicao: w.podeVerRetribuicao,
    ausencias: ctx.podeVerAusenciasResumo,
    documentos: ctx.permissoesDocumentos.view || (souAPessoa && ctx.permissoesDocumentos.viewOwn),
    anexos: ctx.permissoesAnexos.pessoasView || (souAPessoa && ctx.permissoesAnexos.viewOwn),
  };
}
type Permissoes = ReturnType<typeof permissoesDaCarreira>;

function useLeituras() {
  const [leituras, setLeituras] = useState<LeiturasCarreira>(SEM_LEITURAS);
  const aoLer = useCallback<AoLer>((fonte, leitura) => setLeituras((atual) => ({ ...atual, [fonte]: leitura })), []);
  return { leituras, aoLer };
}

function Tempo({ evento }: { evento: EventoCarreira }) {
  const { t } = useTranslation();
  const Icone = ICONE[evento.tipo];
  const [, mes, diaDoMes] = evento.data.split("-");
  return (
    <li className="grid grid-cols-[44px_36px_minmax(0,1fr)] sm:grid-cols-[56px_36px_minmax(0,1fr)]">
      <time dateTime={evento.data} className="pt-2.5 text-right font-mono text-[13px] text-muted-foreground tabular-nums">
        <span aria-hidden="true">{diaDoMes}/{mes}</span>
        <span className="sr-only">{dataPt(evento.data)}</span>
      </time>
      <div className="relative flex justify-center before:absolute before:-bottom-1.5 before:-top-1.5 before:w-0.5 before:bg-border">
        <span className={cn("relative z-[1] mt-1 flex h-8 w-8 items-center justify-center rounded-xl ring-4 ring-card", TOM[evento.tipo])}>
          <Icone className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      <div className={cn("my-1 ml-1.5 rounded-2xl border border-border bg-card px-3.5 py-2.5", evento.previsto && "border-dashed")}>
        <p className="text-sm font-semibold text-foreground">
          {evento.titulo}
          {evento.previsto && <span className="ml-2 align-middle text-xs font-medium text-muted-foreground">{t("rhCarreira.previsto")}</span>}
        </p>
        {evento.detalhe && <p className="mt-0.5 text-[13px] text-muted-foreground">{evento.detalhe}</p>}
      </div>
    </li>
  );
}

function LinhaDoTempo({ eventos, hoje }: { eventos: readonly EventoCarreira[]; hoje: string }) {
  const { t } = useTranslation();
  const linhas = linhasDaLinhaTempo(eventos, hoje);
  return (
    <ol aria-label={t("rhCarreira.linhaTempo.titulo")} className="m-0 list-none p-0">
      {linhas.map((l, i) => {
        if (l.k === "ano") {
          return (
            <li key={`ano-${l.ano}`} className="pb-1 pl-[56px] pt-3 text-xs font-bold uppercase tracking-wider text-muted-foreground sm:pl-[68px]">
              {l.ano}
            </li>
          );
        }
        if (l.k === "hoje") {
          return (
            <li key={`hoje-${i}`} data-testid="carreira-hoje" className="my-1 grid grid-cols-[44px_36px_1fr] items-center sm:grid-cols-[56px_36px_1fr]">
              <span className="text-right text-[11px] font-bold uppercase text-pink-600 dark:text-pink-300">{t("rhCarreira.hoje")}</span>
              <span aria-hidden="true" className="mx-auto h-2.5 w-2.5 rounded-full bg-pink-600 shadow-[0_0_0_4px_hsl(340_82%_52%/0.2)] dark:bg-pink-300" />
              <span aria-hidden="true" className="ml-1.5 h-0.5 bg-pink-600/70 dark:bg-pink-300/70" />
            </li>
          );
        }
        return <Tempo key={l.evento.id} evento={l.evento} />;
      })}
    </ol>
  );
}

interface Resumo {
  rotulo: string;
  valor: string;
}

function ResumoCarreira({ linhas }: { linhas: Resumo[] }) {
  const { t } = useTranslation();
  if (linhas.length === 0) return null;
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">{t("rhCarreira.resumo.titulo")}</CardTitle></CardHeader>
      <CardContent>
        <dl className="m-0 divide-y divide-border/60">
          {linhas.map((l) => (
            <div key={l.rotulo} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
              <dt className="text-muted-foreground">{l.rotulo}</dt>
              <dd className="m-0 text-right font-medium tabular-nums">{l.valor}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

function useResumo(p: Permissoes, ficha: AbaProps["ficha"], pessoa: AbaProps["pessoa"], leituras: LeiturasCarreira, renovacoes: number | undefined): Resumo[] {
  const { t } = useTranslation();
  const linhas: Resumo[] = [];
  if (pessoa.data_admissao) linhas.push({ rotulo: t("rhCarreira.resumo.admissao"), valor: dataPt(pessoa.data_admissao) });
  if (p.vinculos) {
    const terminados = ficha.vinculos.filter((v) => v.estado === "terminado").length;
    linhas.push({
      rotulo: t("rhCarreira.resumo.contratos"),
      valor: terminados > 0 ? t("rhCarreira.resumo.contratosTerminados", { n: ficha.vinculos.length, terminados }) : String(ficha.vinculos.length),
    });
    // Só as do contrato em vigor, e só com a leitura feita: recusada ou com erro não há linha (nunca «0»).
    if (renovacoes !== undefined) linhas.push({ rotulo: t("rhCarreira.resumo.renovacoes"), valor: String(renovacoes) });
    const alteracoes = pronto(leituras.alteracoes);
    if (alteracoes) linhas.push({ rotulo: t("rhCarreira.resumo.alteracoes"), valor: String(alteracoes.length) });
  }
  const cargos = p.cargos ? pronto(leituras.cargos) : undefined;
  if (cargos) linhas.push({ rotulo: t("rhCarreira.resumo.cargos"), valor: String(cargos.length) });
  const equipamentos = p.retribuicao ? pronto(leituras.equipamentos) : undefined;
  if (equipamentos) linhas.push({ rotulo: t("rhCarreira.resumo.equipamentosEmUso"), valor: String(equipamentos.filter((e) => !e.devolucao).length) });
  const documentos = p.documentos ? pronto(leituras.documentos) : undefined;
  if (documentos) linhas.push({ rotulo: t("rhCarreira.resumo.documentosAssinados"), valor: String(documentos.filter((d) => d.assinado_em).length) });
  return linhas;
}

/** As fontes de cada filtro que quem olha pode ver e que a base não recusou. */
function fontesDosFiltros(p: Permissoes, leituras: LeiturasCarreira, temAdmissao: boolean) {
  return {
    // Sem `vinculos.view` só sobra a admissão (campo da ficha): sem ela, o filtro «Contratos» não aparece.
    contratos: p.vinculos || temAdmissao,
    cargos: p.cargos && !recusado(leituras.cargos),
    retribuicao: p.retribuicao && !recusado(leituras.retribuicoes),
    ausencias: p.ausencias,
    equipamentos: p.retribuicao && !recusado(leituras.equipamentos),
    documentos: (p.documentos && !recusado(leituras.documentos)) || (p.anexos && !recusado(leituras.anexos)),
  };
}
type FontesDosFiltros = ReturnType<typeof fontesDosFiltros>;

/** O rótulo de cada filtro; o de cargo diz «e retribuição» só a quem a pode ver. */
function rotuloDoGrupo(grupo: GrupoFiltro, f: FontesDosFiltros, t: (c: string) => string): string {
  if (grupo === "cargo") return t(f.cargos && f.retribuicao ? "rhCarreira.filtro.cargoRetribuicao" : f.retribuicao ? "rhCarreira.filtro.retribuicao" : "rhCarreira.filtro.cargo");
  return t(`rhCarreira.filtro.${grupo}`);
}

function gruposVisiveis(f: FontesDosFiltros): GrupoFiltro[] {
  return [
    "todos",
    ...(f.contratos ? (["contratos"] as const) : []),
    ...(f.cargos || f.retribuicao ? (["cargo"] as const) : []),
    ...(f.ausencias ? (["ausencias"] as const) : []),
    ...(f.equipamentos ? (["equipamentos"] as const) : []),
    ...(f.documentos ? (["documentos"] as const) : []),
  ];
}

export function AbaCarreira({ ficha, pessoa, ctx }: AbaProps) {
  const { t, language } = useTranslation();
  const p = permissoesDaCarreira({ pessoa, ctx });
  const { leituras, aoLer } = useLeituras();
  const ausencias = useAusenciasDaFicha();
  const [grupo, setGrupo] = useState<GrupoFiltro>("todos");
  const hoje = dataDeHojeISO();
  const locale = localeDaLingua(language);
  const org = pessoa.organization_id;
  const vinculos = p.vinculos ? ficha.vinculos : SEM_VINCULOS;
  // As renovações só do contrato em vigor (como a aba Contratos): uma leitura, não uma por contrato.
  const vinculoActivoId = p.vinculos ? ctx.vinculoActivoId : null;
  const renovacoes = vinculoActivoId ? pronto(leituras.renovacoes) : undefined;
  // A data de antiguidade só se vê na aba Contratos: sem `vinculos.view` não entra no detalhe da admissão.
  const dataAntiguidade = p.vinculos ? pessoa.data_antiguidade : null;

  const ausenciasProntas = p.ausencias && ausencias && !ausencias.loading && !ausencias.tiposLoading ? ausencias : null;

  const eventos = useMemo(() => montarLinhaTempo({
    hoje,
    locale,
    admissao: { data_admissao: pessoa.data_admissao, data_antiguidade: dataAntiguidade },
    vinculos: p.vinculos ? vinculos : undefined,
    renovacoes,
    alteracoes: p.vinculos ? pronto(leituras.alteracoes) : undefined,
    alteracoesSemCargo: p.cargos,
    cargos: p.cargos ? pronto(leituras.cargos) : undefined,
    nomeDoCargo: (id) => ctx.cargos.find((c) => c.id === id)?.nome ?? null,
    retribuicoes: p.retribuicao ? pronto(leituras.retribuicoes) : undefined,
    ausencias: ausenciasProntas?.pedidos,
    nomeDoTipoAusencia: (id) => {
      const tipo = ausenciasProntas?.tiposPorId.get(id);
      return tipo ? nomeTipoAusencia(tipo, t) : null;
    },
    equipamentos: p.retribuicao ? pronto(leituras.equipamentos) : undefined,
    documentos: p.documentos ? pronto(leituras.documentos) : undefined,
    anexos: p.anexos ? pronto(leituras.anexos) : undefined,
  }, t), [hoje, locale, pessoa.data_admissao, dataAntiguidade, p.vinculos, p.cargos, p.retribuicao, p.documentos, p.anexos, vinculos, renovacoes, leituras, ctx.cargos, ausenciasProntas, t]);

  const resumo = useResumo(p, ficha, pessoa, leituras, renovacoes?.length);

  // O que ainda está a ler e o que falhou, só entre as fontes que quem olha pode ver.
  const estados: Array<[string, Leitura<unknown> | undefined]> = [
    ...(p.vinculos ? [
      [t("rhCarreira.fonte.alteracoes"), leituras.alteracoes] as [string, Leitura<unknown> | undefined],
      ...(vinculoActivoId ? [[t("rhCarreira.fonte.renovacoes"), leituras.renovacoes] as [string, Leitura<unknown> | undefined]] : []),
    ] : []),
    ...(p.cargos ? [[t("rhCarreira.fonte.cargo"), leituras.cargos] as [string, Leitura<unknown> | undefined]] : []),
    ...(p.retribuicao ? [
      [t("rhCarreira.fonte.retribuicao"), leituras.retribuicoes] as [string, Leitura<unknown> | undefined],
      [t("rhCarreira.fonte.equipamentos"), leituras.equipamentos] as [string, Leitura<unknown> | undefined],
    ] : []),
    ...(p.documentos ? [[t("rhCarreira.fonte.documentos"), leituras.documentos] as [string, Leitura<unknown> | undefined]] : []),
    ...(p.anexos ? [[t("rhCarreira.fonte.anexos"), leituras.anexos] as [string, Leitura<unknown> | undefined]] : []),
  ];
  const aCarregar = estados.some(([, l]) => l === undefined || l.estado === "carregando") || (p.ausencias && !ausenciasProntas);
  const falhas = [...new Set(estados.filter(([, l]) => l?.estado === "erro").map(([nome]) => nome))];

  const fontes = fontesDosFiltros(p, leituras, eventos.some((ev) => ev.tipo === "admissao"));
  const grupos = gruposVisiveis(fontes);
  // Se o filtro escolhido deixou de existir (a fonte foi recusada), volta-se a «Todos».
  const grupoAtivo = grupos.includes(grupo) ? grupo : "todos";
  const contagem = contarPorGrupo(eventos);
  const visiveis = filtrarPorGrupo(eventos, grupoAtivo);
  const retribuicoes = p.retribuicao ? pronto(leituras.retribuicoes) : undefined;

  return (
    <div className="space-y-4">
      {/* Os leitores: só os das fontes permitidas. Não desenham nada. */}
      {p.vinculos && <LerAlteracoes pessoaId={pessoa.id} aoLer={aoLer} />}
      {vinculoActivoId && <LerRenovacoes key={vinculoActivoId} vinculoId={vinculoActivoId} organizationId={org} aoLer={aoLer} />}
      {p.cargos && <LerCargos pessoaId={pessoa.id} organizationId={org} aoLer={aoLer} />}
      {p.retribuicao && <LerRetribuicoes pessoaId={pessoa.id} organizationId={org} aoLer={aoLer} />}
      {p.retribuicao && <LerEquipamentos pessoaId={pessoa.id} aoLer={aoLer} />}
      {p.documentos && <LerDocumentos pessoaId={pessoa.id} aoLer={aoLer} />}
      {p.anexos && <LerAnexos pessoaId={pessoa.id} organizationId={org} aoLer={aoLer} />}

      <div className="grid gap-4 md:grid-cols-2">
        {retribuicoes && retribuicoes.length > 0 && <GraficoRetribuicao versoes={retribuicoes} hoje={hoje} />}
        <ResumoCarreira linhas={resumo} />
      </div>
      {!p.retribuicao && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="carreira-sem-custos">
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />{t("rhCarreira.semPermissaoCustos")}
        </p>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{t("rhCarreira.linhaTempo.titulo")}
          </CardTitle>
          <p className="text-sm text-muted-foreground">{t("rhCarreira.linhaTempo.descricao")}</p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div role="group" aria-label={t("rhCarreira.filtro.rotulo")} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {grupos.map((g) => (
              <button key={g} type="button" aria-pressed={grupoAtivo === g} className={chipRh(grupoAtivo === g)} onClick={() => setGrupo(g)}>
                {rotuloDoGrupo(g, fontes, t)}
                <span className={numeroDoChip(grupoAtivo === g)}>{contagem[g]}</span>
              </button>
            ))}
          </div>
          {falhas.length > 0 && (
            <p role="alert" className="text-sm text-destructive">{t("rhCarreira.erroFontes", { fontes: falhas.join(", ") })}</p>
          )}
          {aCarregar && (eventos.length === 0
            ? <OlyviaLoader text={t("rhCarreira.aCarregar")} />
            : <p role="status" className="text-sm text-muted-foreground">{t("rhCarreira.aCarregarResto")}</p>)}
          {visiveis.length > 0 ? (
            <LinhaDoTempo eventos={visiveis} hoje={hoje} />
          ) : (
            !aCarregar && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {t(eventos.length === 0 ? "rhCarreira.vazio" : "rhCarreira.vazioDoTipo")}
              </p>
            )
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">{t("rhCarreira.naoEntra")}</p>
    </div>
  );
}
