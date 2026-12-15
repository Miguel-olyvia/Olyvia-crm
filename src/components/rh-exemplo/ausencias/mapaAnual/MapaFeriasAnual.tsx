/**
 * O mapa de férias anual da equipa: uma linha por pessoa, o ano inteiro em largura, as pessoas agrupadas pelo centro
 * de trabalho. É a vista do modo «Ano» com «Todos» em «Toda a equipa › Mapa».
 *
 * SÓ UI SOBRE O QUE JÁ SE LÊ
 * --------------------------
 * Os dias vêm de `useAusenciasDaOrganizacao({ anoDoMapa })` (a página já os lê e já os filtra pelo Tipo), as pessoas de
 * `usePessoas`, os centros de `useLocaisTrabalho` (`pessoas.local_id` → `hr_locais_trabalho`) e os feriados de
 * `useFeriadosDaOrganizacao`. Nada se escreve aqui: clicar num bloco devolve o pedido à página, que abre o MESMO
 * detalhe (`PedidoDetalheSheet`) com as mesmas ações e confirmações de sempre.
 *
 * BLOCOS, NÃO DIAS (`blocos.ts`)
 * ------------------------------
 * Cada pedido de uma pessoa é UM botão posicionado em % do ano (como na maqueta): os dias seguidos do mesmo pedido e do
 * mesmo estado juntam-se, com os fins de semana e feriados do meio lá dentro. Cor = tipo (`corDoTipo`), riscas = por
 * decidir. Os fins de semana, os feriados, as divisões dos meses e o «hoje» são UM fundo (um SVG) por baixo de todas as
 * linhas: nada disto é um elemento por dia.
 *
 * SOBREPOSIÇÕES (`sobreposicoes.ts`)
 * ----------------------------------
 * Por centro, uma linha «Fora no dia» com quantas pessoas DISTINTAS estão fora (aprovado + por decidir, dias úteis),
 * desenhada por troços de dias seguidos com o mesmo valor. Com duas ou mais, o troço fica a âmbar, e os blocos dessas
 * pessoas ganham um contorno âmbar. Esta linha é só leitura: não recebe foco, tem um resumo para leitores de ecrã e
 * dicas ao passar o rato. Não há regra de cobertura mínima na app: é só informação, não bloqueia nada (a legenda
 * di-lo). Sem acesso aos centros (`hr.locais.view`) ou sem centro na ficha, as pessoas aparecem na mesma — nunca se
 * esconde ninguém — mas não se destacam sobreposições, porque não se sabe se partilham o centro.
 *
 * TECLADO
 * -------
 * Uma única paragem de tabulação entre os blocos (roving tabindex). ←/→ bloco anterior/seguinte da pessoa; ↑/↓ o
 * bloco mais perto na pessoa de cima/baixo (salta quem não tem blocos); `Home`/`End` primeiro/último da pessoa (com
 * Ctrl, do mapa); `Enter`/`Espaço` abrem o pedido. Os eventos tratam-se no contentor (delegação) e cada linha é
 * `memo`: mudar de bloco só volta a desenhar as duas linhas envolvidas.
 */
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { de, enUS, es, fr, pt } from "date-fns/locale";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { corDoTipo } from "@/components/rh-exemplo/ausencias/TipoEtiqueta";
import { iniciaisDoNome } from "@/components/rh-exemplo/lib/anexosAdmissao";
import { eFeriado, eFimDeSemana, nomeTipoAusencia, type IndiceFeriados } from "@/components/rh-exemplo/lib/ausencias";
import { useLocaisTrabalho } from "@/components/rh-exemplo/hooks/useLocaisTrabalho";
import { AvatarRh } from "@/components/rh-exemplo/visual/AvatarRh";
import { ALERTA_ERRO, MOLDURA_MAPA } from "@/components/rh-exemplo/visual/estilos";
import type { PessoaListItem } from "@/components/rh-exemplo/tipos";
import type { AusenciaDia, AusenciaTipo } from "@/components/rh-exemplo/tiposAusencias";
import { diaDoAno, juntarEmBlocos, juntarIguais, maisPerto, type BlocoDoMapa } from "./blocos";
import {
  contarForaPorDia,
  diasComSobreposicao,
  eSobreposicao,
  sobreposicaoDependeDePedidos,
  type ContagemDoDia,
} from "./sobreposicoes";

const LOCALES: Record<string, typeof enUS> = { en: enUS, pt, es, fr, de };

/** O grupo das pessoas sem centro na ficha. */
const SEM_CENTRO = "__sem_centro__";
/** O grupo único quando os centros não se podem ler. */
const TODA_A_EQUIPA = "__toda_a_equipa__";

const COR_SOBREPOSICAO = "#f59e0b";
/** A largura da coluna dos nomes: também o `scroll-padding-left`, para o bloco focado nunca ficar por baixo dela. */
const COLUNA_NOMES = "12rem";
const COLUNAS = `${COLUNA_NOMES} minmax(0, 1fr)`;

export type PessoaDoMapa = Pick<PessoaListItem, "id" | "nome_completo" | "local_id" | "estado_registo" | "data_saida">;

export interface CentroDoMapa {
  id: string;
  nome: string;
}

export interface MapaFeriasAnualProps {
  ano: number;
  /** O dia de hoje (`YYYY-MM-DD`), para o resumo, o marcador «hoje» e para onde o mapa abre. */
  hoje: string;
  pessoas: readonly PessoaDoMapa[];
  /** Os centros de trabalho; `null` = não se podem ler (sem `hr.locais.view` ou falha): não se agrupa. */
  centros: readonly CentroDoMapa[] | null;
  /** Os dias do ano, já filtrados pelo Tipo na página. */
  dias: readonly AusenciaDia[];
  tiposPorId: Map<string, AusenciaTipo>;
  feriados: IndiceFeriados;
  /** O nome do tipo quando o filtro Tipo da página está activo: as contagens referem-se só a ele, e o mapa di-lo. */
  tipoFiltrado?: string | null;
  /** Abre o pedido; devolve `false` se o pedido não estiver carregado na página. */
  onAbrirPedido: (pedidoId: string) => boolean;
  /** A ligação para a lista de Pedidos (o recurso quando o pedido não está carregado). */
  ligacaoPedidos: string;
}

interface Grupo {
  chave: string;
  nome: string;
  /** Há um centro comum: as sobreposições contam. */
  destacaSobreposicoes: boolean;
  pessoas: { id: string; nome: string }[];
}

function datasDoAno(ano: number): string[] {
  const datas: string[] = [];
  const dia = new Date(Date.UTC(ano, 0, 1, 12));
  while (dia.getUTCFullYear() === ano) {
    datas.push(dia.toISOString().slice(0, 10));
    dia.setUTCDate(dia.getUTCDate() + 1);
  }
  return datas;
}

const dataCurta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const intervalo = (inicio: string, fim: string) => (inicio === fim ? dataCurta(inicio) : `${dataCurta(inicio)}–${dataCurta(fim)}`);
/** A posição (em % da largura do ano) de um dia do ano. */
const pc = (dia: number, total: number) => `${((dia / total) * 100).toFixed(4)}%`;

/** Fica no mapa: activa e sem saída antes do ano, ou com ausências no ano (nunca se esconde uma marcação). */
function ficaNoMapa(pessoa: PessoaDoMapa, ano: number, comMarcas: ReadonlySet<string>): boolean {
  if (comMarcas.has(pessoa.id)) return true;
  if (pessoa.estado_registo !== "activo") return false;
  return !pessoa.data_saida || pessoa.data_saida >= `${ano}-01-01`;
}

export function MapaFeriasAnual({
  ano,
  hoje,
  pessoas,
  centros,
  dias,
  tiposPorId,
  feriados,
  tipoFiltrado = null,
  onAbrirPedido,
  ligacaoPedidos,
}: MapaFeriasAnualProps) {
  const { t, language } = useTranslation();
  const locale = LOCALES[language] ?? enUS;
  const rolagemRef = useRef<HTMLDivElement>(null);
  const grelhaRef = useRef<HTMLDivElement>(null);
  const ajudaId = useId();
  const [activa, setActiva] = useState<string | null>(null);
  const [naoCarregado, setNaoCarregado] = useState(false);

  const datas = useMemo(() => datasDoAno(ano), [ano]);
  const naoUtil = useMemo(
    () => new Set(datas.filter((data) => eFimDeSemana(data) || eFeriado(data, feriados))),
    [datas, feriados],
  );
  const meses = useMemo(() => {
    const lista: { indice: number; inicio: number; nome: string }[] = [];
    datas.forEach((data, coluna) => {
      const indice = Number(data.slice(5, 7)) - 1;
      if (lista[lista.length - 1]?.indice !== indice) {
        lista.push({ indice, inicio: coluna, nome: format(new Date(`${data}T12:00:00Z`), "LLL", { locale }) });
      }
    });
    return lista;
  }, [datas, locale]);

  /** Os dias do ano que se veem (aprovado e por decidir), por pessoa e data; o aprovado ganha ao pendente, como no mês. */
  const marcas = useMemo(() => {
    const mapa = new Map<string, Map<string, AusenciaDia>>();
    for (const dia of dias) {
      if (dia.estado !== "aprovado" && dia.estado !== "pendente") continue;
      if (!dia.data.startsWith(`${ano}-`)) continue;
      const linha = mapa.get(dia.pessoa_id) ?? new Map<string, AusenciaDia>();
      const actual = linha.get(dia.data);
      if (!actual || (actual.estado !== "aprovado" && dia.estado === "aprovado")) linha.set(dia.data, dia);
      mapa.set(dia.pessoa_id, linha);
    }
    return mapa;
  }, [dias, ano]);

  /** Os blocos de cada pessoa (um por pedido e estado, dias seguidos), por ordem de início. */
  const blocosPorPessoa = useMemo(() => {
    const mapa = new Map<string, BlocoDoMapa[]>();
    const eNaoUtil = (data: string) => naoUtil.has(data);
    for (const [pessoaId, linha] of marcas) {
      const blocos = juntarEmBlocos([...linha.values()], eNaoUtil);
      if (blocos.length) mapa.set(pessoaId, blocos);
    }
    return mapa;
  }, [marcas, naoUtil]);

  const grupos = useMemo<Grupo[]>(() => {
    const comMarcas = new Set(marcas.keys());
    const conhecidas = new Map(pessoas.map((p) => [p.id, p]));
    const visiveis: PessoaDoMapa[] = pessoas.filter((p) => ficaNoMapa(p, ano, comMarcas));
    // Quem tem dias no mapa mas não vem na lista de pessoas aparece na mesma (sem nome nem centro), como no mapa do mês.
    for (const id of comMarcas) {
      if (!conhecidas.has(id)) visiveis.push({ id, nome_completo: "—", local_id: null, estado_registo: "activo", data_saida: null });
    }
    const ordenar = (a: { nome: string }, b: { nome: string }) => a.nome.localeCompare(b.nome);
    const daPessoa = (p: PessoaDoMapa) => ({ id: p.id, nome: p.nome_completo || "—" });

    if (centros === null) {
      return visiveis.length === 0
        ? []
        : [{ chave: TODA_A_EQUIPA, nome: t("hr.ausencias.organizacao.anual.todaAEquipa"), destacaSobreposicoes: false, pessoas: visiveis.map(daPessoa).sort(ordenar) }];
    }
    const nomeDoCentro = new Map(centros.map((c) => [c.id, c.nome]));
    const porChave = new Map<string, Grupo>();
    for (const p of visiveis) {
      const chave = p.local_id ?? SEM_CENTRO;
      let grupo = porChave.get(chave);
      if (!grupo) {
        grupo = {
          chave,
          nome:
            chave === SEM_CENTRO
              ? t("hr.ausencias.organizacao.anual.semCentro")
              : (nomeDoCentro.get(chave) ?? t("hr.ausencias.organizacao.anual.centroDesconhecido")),
          destacaSobreposicoes: chave !== SEM_CENTRO,
          pessoas: [],
        };
        porChave.set(chave, grupo);
      }
      grupo.pessoas.push(daPessoa(p));
    }
    const lista = [...porChave.values()];
    for (const g of lista) g.pessoas.sort(ordenar);
    return lista.sort((a, b) =>
      a.chave === SEM_CENTRO ? 1 : b.chave === SEM_CENTRO ? -1 : a.nome.localeCompare(b.nome),
    );
  }, [pessoas, centros, marcas, ano, t]);

  const grupoDaPessoa = useMemo(() => {
    const mapa = new Map<string, Grupo>();
    for (const g of grupos) for (const p of g.pessoas) mapa.set(p.id, g);
    return mapa;
  }, [grupos]);

  /** Pessoas distintas fora por dia útil, por grupo (todos os grupos, para a linha «Fora no dia»). */
  const contagens = useMemo(
    () =>
      contarForaPorDia(
        [...marcas.values()].flatMap((linha) => [...linha.values()]),
        (pessoaId) => grupoDaPessoa.get(pessoaId)?.chave ?? null,
        (data) => !naoUtil.has(data),
      ),
    [marcas, grupoDaPessoa, naoUtil],
  );

  const resumo = useMemo(() => {
    const util = (data: string) => !naoUtil.has(data);
    const pessoasCom = (cond: (data: string) => boolean) =>
      [...marcas].filter(([, linha]) => [...linha.keys()].some((data) => util(data) && cond(data))).length;
    const doAnoCorrente = hoje.startsWith(`${ano}-`);
    const diasSobrepostos = new Set<string>();
    for (const g of grupos) {
      if (!g.destacaSobreposicoes) continue;
      for (const data of diasComSobreposicao(contagens.get(g.chave))) diasSobrepostos.add(data);
    }
    return {
      doAnoCorrente,
      hoje: doAnoCorrente ? pessoasCom((data) => data === hoje) : 0,
      mes: doAnoCorrente ? pessoasCom((data) => data.startsWith(hoje.slice(0, 7))) : 0,
      ano: pessoasCom(() => true),
      sobreposicoes: diasSobrepostos.size,
    };
  }, [marcas, naoUtil, hoje, ano, grupos, contagens]);

  /**
   * A ordem da navegação: as pessoas com blocos, pela ordem em que aparecem (quem não tem blocos salta-se), e onde está
   * cada bloco (linha, posição).
   */
  const navegacao = useMemo(() => {
    const linhas: BlocoDoMapa[][] = [];
    const onde = new Map<string, { linha: number; posicao: number; bloco: BlocoDoMapa }>();
    for (const g of grupos) {
      for (const p of g.pessoas) {
        const blocos = blocosPorPessoa.get(p.id);
        if (!blocos) continue;
        blocos.forEach((bloco, posicao) => onde.set(bloco.chave, { linha: linhas.length, posicao, bloco }));
        linhas.push(blocos);
      }
    }
    return { linhas, onde };
  }, [grupos, blocosPorPessoa]);

  // A paragem de tabulação: o bloco escolhido se ainda existir; senão o primeiro que acaba hoje ou depois (no ano
  // corrente), senão o primeiro do mapa.
  const paragem = useMemo(() => {
    if (activa && navegacao.onde.has(activa)) return activa;
    const todos = navegacao.linhas.flat();
    return (todos.find((b) => b.fim >= hoje) ?? todos[0])?.chave ?? null;
  }, [activa, navegacao, hoje]);

  const abrir = (chave: string | undefined) => {
    const bloco = chave ? navegacao.onde.get(chave)?.bloco : undefined;
    if (!bloco) return;
    setNaoCarregado(!onAbrirPedido(bloco.pedidoId));
  };

  const chaveDoEvento = (alvo: EventTarget): string | undefined =>
    (alvo as HTMLElement).closest?.<HTMLElement>("[data-bloco]")?.dataset.bloco;

  const focar = (chave: string) => {
    for (const el of grelhaRef.current?.querySelectorAll<HTMLElement>("[data-bloco]") ?? []) {
      if (el.dataset.bloco === chave) {
        el.focus();
        return;
      }
    }
  };

  const aoTeclar = (evento: React.KeyboardEvent) => {
    const chave = chaveDoEvento(evento.target);
    const aqui = chave ? navegacao.onde.get(chave) : undefined;
    if (!chave || !aqui) return;
    const { linhas } = navegacao;
    const daLinha = linhas[aqui.linha] ?? [];
    let proximo: BlocoDoMapa | undefined;
    switch (evento.key) {
      case "ArrowLeft": proximo = daLinha[aqui.posicao - 1]; break;
      case "ArrowRight": proximo = daLinha[aqui.posicao + 1]; break;
      case "ArrowUp": proximo = maisPerto(linhas[aqui.linha - 1] ?? [], aqui.bloco); break;
      case "ArrowDown": proximo = maisPerto(linhas[aqui.linha + 1] ?? [], aqui.bloco); break;
      case "Home": proximo = evento.ctrlKey ? linhas[0]?.[0] : daLinha[0]; break;
      case "End": {
        const ultima = evento.ctrlKey ? linhas[linhas.length - 1] : daLinha;
        proximo = ultima?.[ultima.length - 1];
        break;
      }
      case "Enter":
      case " ":
        evento.preventDefault();
        abrir(chave);
        return;
      default:
        return;
    }
    evento.preventDefault();
    if (proximo) focar(proximo.chave);
  };

  // Ao abrir (e ao mudar de ano), o ano corrente abre com o «hoje» à vista.
  const diaDeHoje = hoje.startsWith(`${ano}-`) ? diaDoAno(hoje) : null;
  useEffect(() => {
    const rolagem = rolagemRef.current;
    const grelha = grelhaRef.current;
    const linhaDoTempo = grelha?.querySelector<HTMLElement>("[data-linha-do-tempo]");
    if (!rolagem || !grelha || !linhaDoTempo || diaDeHoje === null) return;
    if (rolagem.scrollWidth <= rolagem.clientWidth) return;
    const largura = linhaDoTempo.offsetWidth;
    // O que se vê do ano é a largura visível menos a coluna dos nomes (que fica colada à esquerda).
    const visivel = rolagem.clientWidth - (grelha.offsetWidth - largura);
    rolagem.scrollLeft = Math.max(0, (diaDeHoje / datas.length) * largura - visivel / 2);
  }, [ano, diaDeHoje, datas.length]);

  const descreverBloco = useCallback(
    (nome: string, bloco: BlocoDoMapa, diasSobrepostos: number) => {
      const tipo = tiposPorId.get(bloco.tipoId) ?? null;
      const partes = [
        t("hr.ausencias.organizacao.anual.bloco", {
          nome,
          tipo: tipo ? nomeTipoAusencia(tipo, t) : t("hr.ausencias.tipoDesconhecido"),
          de: dataCurta(bloco.inicio),
          ate: dataCurta(bloco.fim),
          n: bloco.diasUteis,
          estado: t(`hr.ausencias.estadoDia.${bloco.estado}`),
        }),
      ];
      if (diasSobrepostos > 0) partes.push(t("hr.ausencias.organizacao.anual.blocoSobreposicao", { n: diasSobrepostos }));
      return partes.join(" · ");
    },
    [t, tiposPorId],
  );

  const sufixoFiltro = tipoFiltrado ? ` ${t("hr.ausencias.organizacao.anual.doTipoFiltrado")}` : "";

  return (
    <div className="space-y-4">
      <dl className="grid gap-3 sm:grid-cols-3" aria-label={t("hr.ausencias.organizacao.anual.resumo")}>
        {resumo.doAnoCorrente ? (
          <>
            <Numero rotulo={t("hr.ausencias.organizacao.anual.resumoHoje") + sufixoFiltro} valor={resumo.hoje} />
            <Numero rotulo={t("hr.ausencias.organizacao.anual.resumoMes") + sufixoFiltro} valor={resumo.mes} />
          </>
        ) : (
          <Numero rotulo={t("hr.ausencias.organizacao.anual.resumoAno", { ano }) + sufixoFiltro} valor={resumo.ano} />
        )}
        {centros !== null && (
          <Numero
            rotulo={t("hr.ausencias.organizacao.anual.resumoSobreposicoes") + sufixoFiltro}
            valor={resumo.sobreposicoes}
            destaque={resumo.sobreposicoes > 0}
          />
        )}
      </dl>

      {naoCarregado && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-amber-300/80 bg-amber-50/80 p-3 text-sm text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200">
          <span>{t("hr.ausencias.organizacao.anual.pedidoNaoCarregado")}</span>
          <Link to={ligacaoPedidos} className="font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            {t("hr.ausencias.organizacao.anual.abrirPedidos")}
          </Link>
        </div>
      )}

      {grupos.length === 0 ? (
        <p className="rounded-2xl bg-primary/[0.04] py-8 text-center text-sm text-muted-foreground dark:bg-primary/10">
          {t("hr.ausencias.organizacao.anual.semPessoas")}
        </p>
      ) : (
        <div className={MOLDURA_MAPA}>
          <p id={ajudaId} className="sr-only">{t("hr.ausencias.organizacao.anual.teclado")}</p>
          <div ref={rolagemRef} className="overflow-x-auto" style={{ scrollPaddingLeft: COLUNA_NOMES }}>
            <div
              ref={grelhaRef}
              role="group"
              aria-label={t("hr.ausencias.organizacao.anual.grelha", { ano })}
              aria-describedby={ajudaId}
              data-mapa-anual=""
              className="min-w-[1100px] text-xs"
              onKeyDown={aoTeclar}
              onClick={(evento) => abrir(chaveDoEvento(evento.target))}
              onFocus={(evento) => {
                const chave = chaveDoEvento(evento.target);
                if (chave) setActiva((antes) => (antes === chave ? antes : chave));
              }}
            >
              <div className="grid items-end pb-1" style={{ gridTemplateColumns: COLUNAS }}>
                <div className="sticky left-0 z-20 bg-card pr-2 text-left font-bold text-muted-foreground">
                  {t("hr.ausencias.lista.pessoa")}
                </div>
                <div className="relative h-6" data-linha-do-tempo="">
                  {meses.map((m) => (
                    <span
                      key={m.indice}
                      className="absolute top-1 pl-1 text-[11px] font-bold uppercase tracking-[0.04em] text-muted-foreground"
                      style={{ left: pc(m.inicio, datas.length) }}
                    >
                      {m.nome}
                    </span>
                  ))}
                  {diaDeHoje !== null && (
                    <span
                      className="absolute -top-1 -translate-x-1/2 rounded-full bg-primary px-1.5 text-[10px] font-bold uppercase leading-4 text-primary-foreground"
                      style={{ left: pc(diaDeHoje + 0.5, datas.length) }}
                    >
                      {t("hr.ausencias.organizacao.anual.hoje")}
                    </span>
                  )}
                </div>
              </div>

              <div className="relative">
                <FundoDoAno datas={datas} naoUtil={naoUtil} feriados={feriados} meses={meses} diaDeHoje={diaDeHoje} />
                {grupos.map((grupo, indiceGrupo) => (
                  <div key={grupo.chave} role="group" aria-label={grupo.nome}>
                    <LinhaForaNoDia
                      grupo={grupo}
                      primeira={indiceGrupo === 0}
                      datas={datas}
                      contagens={contagens.get(grupo.chave)}
                      sufixoFiltro={sufixoFiltro}
                    />
                    {grupo.pessoas.map((p) => {
                      const blocos = blocosPorPessoa.get(p.id);
                      return (
                        <LinhaPessoa
                          key={p.id}
                          pessoaId={p.id}
                          nome={p.nome}
                          blocos={blocos}
                          totalDias={datas.length}
                          contagens={grupo.destacaSobreposicoes ? contagens.get(grupo.chave) : undefined}
                          tiposPorId={tiposPorId}
                          descrever={descreverBloco}
                          activa={paragem && blocos?.some((b) => b.chave === paragem) ? paragem : null}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-2 text-[13px] text-muted-foreground">
        <ul className="flex flex-wrap items-center gap-x-5 gap-y-2" aria-label={t("hr.ausencias.organizacao.anual.legenda")}>
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded-[5px]" style={{ backgroundColor: COR_SOBREPOSICAO }} />
            <span>{t("hr.ausencias.organizacao.anual.legendaSobreposicao")}</span>
          </li>
          <li className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-4 w-4 shrink-0 rounded-[5px]"
              style={{
                backgroundImage: `repeating-linear-gradient(45deg, ${COR_SOBREPOSICAO}, ${COR_SOBREPOSICAO} 2px, transparent 2px, transparent 4px)`,
                boxShadow: `inset 0 0 0 1px ${COR_SOBREPOSICAO}`,
              }}
            />
            <span>{t("hr.ausencias.organizacao.anual.legendaSobreposicaoPorDecidir")}</span>
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded-[5px] bg-primary/35" />
            <span>{t("hr.ausencias.organizacao.anual.legendaForaNoDia")}</span>
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded-[5px] bg-muted-foreground/20" />
            <span>{t("hr.ausencias.organizacao.anual.legendaNaoUtil")}</span>
          </li>
        </ul>
        <p>{t("hr.ausencias.organizacao.anual.legendaContagem")}</p>
        {tipoFiltrado && <p>{t("hr.ausencias.organizacao.anual.notaTipoFiltrado", { tipo: tipoFiltrado })}</p>}
        {centros === null && <p>{t("hr.ausencias.organizacao.anual.semCentrosAcesso")}</p>}
      </div>
    </div>
  );
}

/**
 * O fundo de todas as linhas num só SVG: fins de semana e feriados (mais escuros), as divisões dos meses e o «hoje».
 * Estica-se à largura do ano (`preserveAspectRatio="none"`); as linhas não engrossam com isso (`non-scaling-stroke`).
 */
const FundoDoAno = memo(function FundoDoAno({
  datas,
  naoUtil,
  feriados,
  meses,
  diaDeHoje,
}: {
  datas: readonly string[];
  naoUtil: ReadonlySet<string>;
  feriados: IndiceFeriados;
  meses: readonly { inicio: number }[];
  diaDeHoje: number | null;
}) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="pointer-events-none absolute inset-y-0 right-0 h-full text-muted-foreground"
      style={{ left: COLUNA_NOMES, width: `calc(100% - ${COLUNA_NOMES})` }}
      viewBox={`0 0 ${datas.length} 1`}
      preserveAspectRatio="none"
    >
      {datas.map((data, i) =>
        naoUtil.has(data) ? (
          <rect key={data} x={i} y={0} width={1} height={1} fill="currentColor" fillOpacity={eFeriado(data, feriados) ? 0.18 : 0.09} />
        ) : null,
      )}
      {meses.slice(1).map((m) => (
        <line key={m.inicio} x1={m.inicio} x2={m.inicio} y1={0} y2={1} stroke="hsl(var(--border))" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      ))}
      {diaDeHoje !== null && (
        <line x1={diaDeHoje + 0.5} x2={diaDeHoje + 0.5} y1={0} y2={1} stroke="hsl(var(--primary))" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      )}
    </svg>
  );
});

/**
 * A linha «Fora no dia» de um grupo: só leitura (nada aqui recebe foco). Desenha-se por troços de dias seguidos com o
 * mesmo valor; cada troço tem a dica ao passar o rato, e o resumo para leitores de ecrã diz os dias com sobreposição.
 */
const LinhaForaNoDia = memo(function LinhaForaNoDia({
  grupo,
  primeira,
  datas,
  contagens,
  sufixoFiltro,
}: {
  grupo: Grupo;
  primeira: boolean;
  datas: readonly string[];
  contagens: Map<string, ContagemDoDia> | undefined;
  sufixoFiltro: string;
}) {
  const { t } = useTranslation();
  const { trocos, max, sobrepostos } = useMemo(() => {
    const destaca = grupo.destacaSobreposicoes;
    const lista = juntarIguais(
      datas,
      (data) => {
        const c = contagens?.get(data);
        if (!c || c.total === 0) return undefined;
        const sobre = destaca && eSobreposicao(c);
        return { total: c.total, porDecidir: c.porDecidir, sobre, soPorDecidir: sobre && sobreposicaoDependeDePedidos(c) };
      },
      (a, b) => a.total === b.total && a.porDecidir === b.porDecidir && a.sobre === b.sobre && a.soPorDecidir === b.soPorDecidir,
    );
    return {
      trocos: lista,
      max: Math.max(0, ...lista.map((tr) => tr.valor.total)),
      sobrepostos: destaca ? diasComSobreposicao(contagens).length : 0,
    };
  }, [datas, contagens, grupo.destacaSobreposicoes]);

  const descrever = (inicio: string, fim: string, v: { total: number; porDecidir: number; sobre: boolean }) => {
    const base = v.porDecidir
      ? t("hr.ausencias.organizacao.anual.diaForaPorDecidir", { data: intervalo(inicio, fim), n: v.total, p: v.porDecidir })
      : t("hr.ausencias.organizacao.anual.diaFora", { data: intervalo(inicio, fim), n: v.total });
    return v.sobre ? `${base} · ${t("hr.ausencias.organizacao.anual.sobreposicao")}` : base;
  };

  return (
    <div
      data-fora-no-dia={grupo.chave}
      className={cn("grid items-end", !primeira && "mt-3 border-t border-border/70 pt-2")}
      style={{ gridTemplateColumns: COLUNAS }}
    >
      <div className="sticky left-0 z-20 self-stretch bg-card pr-2">
        <span className="block truncate text-[11px] font-bold uppercase tracking-[0.06em] text-violet-700 dark:text-violet-300">
          {grupo.nome}
        </span>
        <span className="block truncate text-[11px] text-muted-foreground">
          {t("hr.ausencias.organizacao.anual.foraNoDia", { max, total: grupo.pessoas.length })}
          {sufixoFiltro}
        </span>
        {grupo.destacaSobreposicoes && (
          <span className="sr-only">{t("hr.ausencias.organizacao.anual.resumoGrupo", { n: sobrepostos })}</span>
        )}
      </div>
      <div className="relative h-8" aria-hidden="true">
        {trocos.map((tr) => {
          const inicio = diaDoAno(tr.inicio);
          const dias = diaDoAno(tr.fim) - inicio + 1;
          const { sobre, soPorDecidir } = tr.valor;
          return (
            <span
              key={tr.inicio}
              title={descrever(tr.inicio, tr.fim, tr.valor)}
              data-sobreposicao={sobre ? (soPorDecidir ? "por-decidir" : "sim") : undefined}
              className={cn("absolute bottom-0 rounded-t-[2px]", !sobre && "bg-primary/35")}
              style={{
                left: pc(inicio, datas.length),
                width: pc(dias, datas.length),
                height: `${Math.max(3, (tr.valor.total / Math.max(1, max)) * 28)}px`,
                ...(sobre
                  ? soPorDecidir
                    ? {
                        backgroundImage: `repeating-linear-gradient(45deg, ${COR_SOBREPOSICAO}, ${COR_SOBREPOSICAO} 2px, transparent 2px, transparent 4px)`,
                        boxShadow: `inset 0 0 0 1px ${COR_SOBREPOSICAO}`,
                      }
                    : { backgroundColor: COR_SOBREPOSICAO }
                  : {}),
              }}
            />
          );
        })}
      </div>
    </div>
  );
});

/**
 * A linha de uma pessoa: um botão por bloco, posicionado em % do ano. `memo`: só volta a desenhar quando a paragem de
 * tabulação entra ou sai desta linha (`activa`), ou quando os dados mudam.
 */
const LinhaPessoa = memo(function LinhaPessoa({
  pessoaId,
  nome,
  blocos,
  totalDias,
  contagens,
  tiposPorId,
  descrever,
  activa,
}: {
  pessoaId: string;
  nome: string;
  blocos: readonly BlocoDoMapa[] | undefined;
  totalDias: number;
  /** As contagens do centro, só quando se destacam sobreposições. */
  contagens: Map<string, ContagemDoDia> | undefined;
  tiposPorId: Map<string, AusenciaTipo>;
  descrever: (nome: string, bloco: BlocoDoMapa, diasSobrepostos: number) => string;
  activa: string | null;
}) {
  const desenhados = useMemo(
    () =>
      (blocos ?? []).map((bloco) => {
        const sobrepostos = contagens ? bloco.datas.filter((data) => eSobreposicao(contagens.get(data))).length : 0;
        const inicio = diaDoAno(bloco.inicio);
        return {
          bloco,
          sobrepostos,
          rotulo: descrever(nome, bloco, sobrepostos),
          cor: corDoTipo(tiposPorId.get(bloco.tipoId) ?? null),
          left: pc(inicio, totalDias),
          width: pc(diaDoAno(bloco.fim) - inicio + 1, totalDias),
        };
      }),
    [blocos, contagens, descrever, nome, tiposPorId, totalDias],
  );

  return (
    <div data-pessoa={pessoaId} className="grid items-center border-t border-border/50" style={{ gridTemplateColumns: COLUNAS }}>
      <div className="sticky left-0 z-20 flex min-w-0 items-center gap-2 self-stretch bg-card py-0.5 pr-2 text-[13px] font-semibold">
        <AvatarRh id={pessoaId} iniciais={iniciaisDoNome(nome)} className="size-6 rounded-full text-[10px]" />
        <span className="min-w-0 truncate" title={nome}>{nome}</span>
      </div>
      <div className="relative h-[34px]">
        {desenhados.map(({ bloco, sobrepostos, rotulo, cor, left, width }) => (
          <button
            key={bloco.chave}
            type="button"
            data-bloco={bloco.chave}
            data-sobreposicao={sobrepostos > 0 ? "sim" : undefined}
            tabIndex={bloco.chave === activa ? 0 : -1}
            aria-label={rotulo}
            title={rotulo}
            className={cn(
              // 24 px de altura (WCAG 2.5.8) e uma largura mínima para um dia só se poder clicar.
              "absolute top-[5px] z-[1] h-6 min-w-[6px] cursor-pointer rounded-[5px] transition-[filter] hover:z-[2] hover:brightness-110",
              "focus-visible:z-[3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
              bloco.estado === "pendente" && "border",
            )}
            style={{
              left,
              width,
              borderColor: bloco.estado === "pendente" ? cor : undefined,
              ...(bloco.estado === "pendente"
                ? { backgroundImage: `repeating-linear-gradient(135deg, ${cor} 0 3px, color-mix(in srgb, ${cor} 30%, transparent) 3px 6px)` }
                : { backgroundColor: cor }),
              ...(sobrepostos > 0 ? { boxShadow: `0 0 0 2px ${COR_SOBREPOSICAO}` } : {}),
            }}
          />
        ))}
      </div>
    </div>
  );
});

function Numero({ rotulo, valor, destaque = false }: { rotulo: string; valor: number; destaque?: boolean }) {
  return (
    <div className="rounded-2xl border border-border bg-card px-4 py-3">
      <dt className="text-xs font-semibold text-muted-foreground">{rotulo}</dt>
      <dd className={cn("text-2xl font-extrabold tabular-nums", destaque ? "text-amber-600 dark:text-amber-400" : "text-violet-950 dark:text-violet-100")}>
        {valor}
      </dd>
    </div>
  );
}

type MapaDaEquipaProps = Omit<MapaFeriasAnualProps, "centros">;

/**
 * O mapa ligado aos centros de trabalho (`useLocaisTrabalho`, também os desactivados, para o nome de quem ainda lá
 * está). Sem `hr.locais.view` ou com a leitura a falhar, o mapa aparece na mesma, sem agrupar.
 */
export function MapaFeriasAnualDaEquipa(props: MapaDaEquipaProps) {
  const { t } = useTranslation();
  const { locais, loading, semPermissao, error } = useLocaisTrabalho({ apenasAtivos: false });
  const centros = useMemo<CentroDoMapa[] | null>(
    () => (semPermissao || error ? null : locais.map((l) => ({ id: l.id, nome: l.nome }))),
    [locais, semPermissao, error],
  );
  if (loading) return <OlyviaLoader />;
  return (
    <>
      {error && <p role="alert" className={cn("mb-4 font-medium", ALERTA_ERRO)}>{t("hr.ausencias.organizacao.anual.centrosErro")}</p>}
      <MapaFeriasAnual {...props} centros={centros} />
    </>
  );
}
