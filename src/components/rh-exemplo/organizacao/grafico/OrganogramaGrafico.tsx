/**
 * A vista «Organograma» da página «Organização»: a MESMA árvore da lista (`construirArvore`, nada é lido de novo), desenhada
 * de cima para baixo, com arrastar (rato ou caneta), Ctrl/⌘ + roda a aproximar à volta do cursor (25 % a 200 %), botões
 * +/−, «Ajustar ao ecrã» e, em ecrã tátil, dois dedos a mover e a aproximar. A roda sem Ctrl e um dedo deslocam a página.
 *
 * Pesquisa: aqui não filtra; destaca os nós cujo nome corresponde, abre o caminho até eles, põe o primeiro ao centro e diz
 * quantos são (a vista «Lista» mantém o filtro de sempre). Os nós no caminho até um resultado ficam abertos enquanto a
 * pesquisa durar: não têm chevron e ← sobe ao pai. Clicar (ou Enter) numa pessoa abre a ficha; num nó da estrutura
 * abre o mesmo painel do nó da lista.
 *
 * Teclado (o mesmo da lista): Tab entra no organograma, ↑↓ percorrem os nós visíveis, → abre ou desce, ← fecha ou sobe,
 * Home/End, Enter ou espaço abrem. O nó que recebe o foco pelo teclado é trazido à vista (um clique ou um toque não mexe
 * na vista). A vista «Lista» é a alternativa acessível, com o mesmo conteúdo.
 *
 * `aAtualizar`: a página está a reler os dados depois de uma gravação; o organograma fica montado (zoom, posição, foco e
 * «Custo por equipa» mantêm-se) e só mostra um aviso discreto.
 *
 * «Custo por equipa» só aparece com `hr.pessoas.retribuicao.view`; o motor dos Custos só se monta quando é ligado.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { Scan, ZoomIn, ZoomOut } from "lucide-react";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { euros } from "@/components/rh-exemplo/custo/formato";
import { useCusto } from "@/components/rh-exemplo/dados/lojaCusto";
import { usePermissions } from "@/components/rh-exemplo/hooks/usePermissions";
import {
  BotaoCustoPorEquipa, MotorCustoOrganograma, NotaCustoPorEquipa, type EstadoCustoOrganograma,
} from "@/components/rh-exemplo/organizacao/grafico/CustoPorEquipa";
import { desenharOrganograma, procurarNaArvore, type NoPosicionado } from "@/components/rh-exemplo/organizacao/grafico/layout";
import { NoGrafico, type CustoNoCentro } from "@/components/rh-exemplo/organizacao/grafico/NoGrafico";
import { useVistaOrganograma } from "@/components/rh-exemplo/organizacao/grafico/useVistaOrganograma";
import { FOCO_RH } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import type { NoArvore, NoOrg } from "@/components/rh-exemplo/organizacao/tipos";

export interface OrganogramaGraficoProps {
  /** A árvore inteira (não filtrada). */
  raiz: NoOrg;
  /** Os nós abertos sem contar com a pesquisa (o que «Expandir/Recolher tudo» e os chevrons decidem). */
  abertos: ReadonlySet<string>;
  termo: string;
  seleccionado: string | null;
  aoAlternar: (id: string) => void;
  aoAbrir: (id: string) => void;
  aoAbrirPessoa: (pessoaId: string) => void;
  /** A página está a reler os dados (depois de ligar, alterar ou desligar): mostra «A atualizar», sem desmontar nada. */
  aAtualizar?: boolean;
}

const BOTAO_ZOOM = cn("flex size-11 items-center justify-center text-foreground/80 transition-colors hover:bg-muted motion-reduce:transition-none", FOCO_RH);

function idsDosCentros(no: NoArvore): string[] {
  return [...(no.tipo === "centro" ? [no.id] : []), ...no.filhos.flatMap(idsDosCentros)];
}

/** A percentagem do zoom: o único texto que muda com a vista (subscreve a escala; arrastar não volta a desenhar os nós). */
function PercentagemZoom({ escala }: { escala: { subscrever: (ouvir: () => void) => () => void; ler: () => number } }) {
  const valor = useSyncExternalStore(escala.subscrever, escala.ler, escala.ler);
  return <span className="min-w-[3.25rem] text-center text-[13px] font-semibold tabular-nums" data-testid="rhorg-zoom">{Math.round(valor * 100)}%</span>;
}

/** Os irmãos visíveis de cada nó (para `aria-setsize`/`aria-posinset`). */
function irmaos(nos: readonly NoPosicionado[]): Map<string, { setsize: number; posinset: number }> {
  const porPai = new Map<string, string[]>();
  for (const n of nos) {
    const chave = n.paiId ?? "";
    porPai.set(chave, [...(porPai.get(chave) ?? []), n.no.id]);
  }
  const mapa = new Map<string, { setsize: number; posinset: number }>();
  for (const ids of porPai.values()) ids.forEach((id, i) => mapa.set(id, { setsize: ids.length, posinset: i + 1 }));
  return mapa;
}

export function OrganogramaGrafico({ raiz, abertos, termo, seleccionado, aoAlternar, aoAbrir, aoAbrirPessoa, aAtualizar = false }: OrganogramaGraficoProps) {
  const { t } = useTranslation();
  const { hasPermission } = usePermissions();
  const podeVerCusto = hasPermission("hr.pessoas.retribuicao.view");
  const mes = useCusto((e) => e.mes);

  const pesquisa = useMemo(() => procurarNaArvore(raiz, termo), [raiz, termo]);
  const abertosVistos = useMemo(() => new Set([...abertos, ...pesquisa.caminho]), [abertos, pesquisa.caminho]);
  const desenho = useMemo(() => desenharOrganograma(raiz, abertosVistos), [raiz, abertosVistos]);
  const tamanho = useMemo(() => ({ largura: desenho.largura, altura: desenho.altura }), [desenho.largura, desenho.altura]);
  const v = useVistaOrganograma(tamanho);
  const posicoes = useMemo(() => new Map(desenho.nos.map((n) => [n.no.id, n])), [desenho.nos]);
  const posNaFila = useMemo(() => irmaos(desenho.nos), [desenho.nos]);
  const achados = useMemo(() => new Set(pesquisa.achados), [pesquisa.achados]);

  // O primeiro resultado vai ao centro (uma vez por pesquisa, não a cada desenho).
  const primeiro = pesquisa.achados[0] ?? null;
  const centrado = useRef<string | null>(null);
  const { centrar } = v;
  useEffect(() => {
    if (primeiro === null) {
      centrado.current = null;
      return;
    }
    const pos = posicoes.get(primeiro);
    if (!pos || centrado.current === primeiro) return;
    centrado.current = primeiro;
    centrar(pos);
  }, [primeiro, posicoes, centrar]);

  // Teclado: foco itinerante, como na lista.
  const { desenhoRef } = v;
  const [foco, setFoco] = useState<string>(raiz.id);
  // O foco que vem de um clique ou toque não mexe na vista (senão a vista saltava a meio de um arrasto): só o do teclado.
  // Fica marcado desde o último «premir» até à próxima tecla (Tab, setas...), em qualquer sítio da página.
  const focoPorPonteiro = useRef(false);
  useEffect(() => {
    const aoTeclarNaPagina = (): void => { focoPorPonteiro.current = false; };
    window.addEventListener("keydown", aoTeclarNaPagina, true);
    return () => window.removeEventListener("keydown", aoTeclarNaPagina, true);
  }, []);
  const aoFocarNo = (pos: NoPosicionado): void => {
    setFoco(pos.no.id);
    if (!focoPorPonteiro.current) v.mostrar(pos);
  };
  const focoId = posicoes.has(foco) ? foco : raiz.id;
  const irPara = (id: string | null | undefined): void => {
    if (!id) return;
    setFoco(id);
    desenhoRef.current?.querySelector<HTMLElement>(`[data-no="${id.replace(/"/g, '\\"')}"]`)?.focus();
  };
  const abrir = (no: NoArvore): void => {
    if (no.tipo === "pessoa") aoAbrirPessoa(no.pessoaId);
    else if (no.tipo === "semCentro") aoAlternar(no.id);
    else aoAbrir(no.id);
  };
  const aoTeclar = (e: KeyboardEvent<HTMLDivElement>, pos: NoPosicionado): void => {
    const lista = desenho.nos;
    const i = lista.findIndex((n) => n.no.id === pos.no.id);
    const { no } = pos;
    const aberto = abertosVistos.has(no.id);
    const filhos = no.filhos.length > 0;
    // No caminho até um resultado da pesquisa o nó não fecha: ← sobe ao pai.
    const podeFechar = aberto && filhos && !pesquisa.caminho.has(no.id);
    const acoes: Record<string, () => void> = {
      ArrowDown: () => irPara(lista[i + 1]?.no.id),
      ArrowUp: () => irPara(lista[i - 1]?.no.id),
      Home: () => irPara(lista[0]?.no.id),
      End: () => irPara(lista[lista.length - 1]?.no.id),
      ArrowRight: () => (!filhos ? undefined : aberto ? irPara(no.filhos[0]?.id) : aoAlternar(no.id)),
      ArrowLeft: () => (podeFechar ? aoAlternar(no.id) : irPara(pos.paiId)),
      Enter: () => abrir(no),
      " ": () => abrir(no),
    };
    const acao = acoes[e.key];
    if (!acao) return;
    e.preventDefault();
    acao();
  };

  // Custo por equipa: desligado não monta nada.
  const [custoLigado, setCustoLigado] = useState(false);
  const [estadoCusto, setEstadoCusto] = useState<EstadoCustoOrganograma>({ tipo: "aCalcular" });
  const aoMudarCusto = useCallback((e: EstadoCustoOrganograma) => setEstadoCusto(e), []);
  const alternarCusto = (): void => {
    setEstadoCusto({ tipo: "aCalcular" });
    setCustoLigado((l) => !l);
  };
  const mostrarCusto = podeVerCusto && custoLigado;
  const centroIds = useMemo(() => idsDosCentros(raiz), [raiz]);
  const custoDoNo = (no: NoArvore): CustoNoCentro | null => {
    if (!mostrarCusto || no.tipo !== "centro") return null;
    if (estadoCusto.tipo === "aCalcular") return { texto: t("rhOrg.custo.aCalcularNo") };
    if (estadoCusto.tipo !== "pronto") return null;
    const valor = estadoCusto.custos.porCentro.get(no.id);
    return valor === undefined ? null : { texto: t("rhOrg.custo.porMes", { valor: euros(valor, "—") }) };
  };

  const contagem = termo.trim() === ""
    ? ""
    : pesquisa.achados.length === 0
      ? t("rhOrg.semResultados")
      : t(pesquisa.achados.length === 1 ? "rhOrg.grafico.achados.um" : "rhOrg.grafico.achados.n", { n: pesquisa.achados.length });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <div role="group" aria-label={t("rhOrg.grafico.zoom")} className="inline-flex items-center overflow-hidden rounded-xl border border-border bg-card">
          <button type="button" className={BOTAO_ZOOM} onClick={v.afastar} aria-label={t("rhOrg.grafico.afastar")} title={t("rhOrg.grafico.afastar")}>
            <ZoomOut className="h-4 w-4" aria-hidden="true" />
          </button>
          <PercentagemZoom escala={v.escala} />
          <button type="button" className={BOTAO_ZOOM} onClick={v.aproximar} aria-label={t("rhOrg.grafico.aproximar")} title={t("rhOrg.grafico.aproximar")}>
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          </button>
          <button type="button" className={BOTAO_ZOOM} onClick={v.ajustar} aria-label={t("rhOrg.grafico.ajustar")} title={t("rhOrg.grafico.ajustar")}>
            <Scan className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {podeVerCusto && <BotaoCustoPorEquipa ligado={custoLigado} aoAlternar={alternarCusto} />}
        <p role="status" aria-live="polite" className="min-h-5 text-sm font-semibold text-violet-700 dark:text-violet-300" data-testid="rhorg-achados">{contagem}</p>
      </div>
      {mostrarCusto && (
        <>
          <MotorCustoOrganograma mes={mes} centroIds={centroIds} aoMudar={aoMudarCusto} />
          <NotaCustoPorEquipa estado={estadoCusto} mes={mes} />
        </>
      )}
      <div
        ref={v.ecraRef}
        {...v.gestos}
        onPointerDownCapture={() => { focoPorPonteiro.current = true; }}
        className="relative h-[min(640px,70vh)] min-h-[360px] cursor-grab touch-pan-y select-none overflow-hidden rounded-2xl border border-border/70 bg-[radial-gradient(hsl(var(--border))_1px,transparent_1px)] [background-size:22px_22px] active:cursor-grabbing"
      >
        <div
          ref={desenhoRef}
          role="tree"
          aria-label={t("rhOrg.grafico.rotulo")}
          aria-describedby="rhOrgG-ajuda"
          className="absolute left-0 top-0 origin-top-left will-change-transform"
          style={{ width: desenho.largura, height: desenho.altura }}
          data-testid="rhorg-desenho"
        >
          <svg aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-visible" width={desenho.largura} height={desenho.altura}>
            {desenho.linhas.map((d, i) => (
              <path key={i} d={d} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-primary/25 dark:stroke-primary/40" />
            ))}
          </svg>
          {desenho.nos.map((pos) => {
            const fila = posNaFila.get(pos.no.id) ?? { setsize: 1, posinset: 1 };
            return (
              <NoGrafico
                key={pos.no.id} pos={pos} aberto={abertosVistos.has(pos.no.id)} seleccionado={seleccionado === pos.no.id}
                achado={achados.has(pos.no.id)} focavel={focoId === pos.no.id} custo={custoDoNo(pos.no)}
                alternavel={!pesquisa.caminho.has(pos.no.id)}
                aoClicar={() => abrir(pos.no)} aoAlternar={() => aoAlternar(pos.no.id)}
                aoFocar={() => aoFocarNo(pos)} aoTeclar={(e) => aoTeclar(e, pos)}
                setsize={fila.setsize} posinset={fila.posinset}
              />
            );
          })}
        </div>
        {aAtualizar && (
          <div role="status" className="pointer-events-none absolute right-3 top-3 flex items-center gap-2 rounded-full border border-border/70 bg-card/90 px-3 py-1 text-xs font-semibold text-muted-foreground shadow-sm" data-testid="rhorg-a-atualizar">
            <span aria-hidden="true" className="inline-flex"><OlyviaLoader inline size={14} /></span>
            <span data-testid="rhorg-a-atualizar-texto">{t("rhOrg.grafico.aAtualizar")}</span>
          </div>
        )}
        <p aria-hidden="true" className="pointer-events-none absolute bottom-3 right-3 rounded-full border border-border/70 bg-card/90 px-3 py-1 text-xs text-muted-foreground shadow-sm" data-testid="rhorg-dica-zoom">
          <span className="[@media(pointer:coarse)]:hidden">{t("rhOrg.grafico.dicaRoda")}</span>
          <span className="hidden [@media(pointer:coarse)]:inline">{t("rhOrg.grafico.dicaDedos")}</span>
        </p>
      </div>
      <p id="rhOrgG-ajuda" className="text-xs text-muted-foreground">
        {t("rhOrg.grafico.ajuda")}
      </p>
    </div>
  );
}
