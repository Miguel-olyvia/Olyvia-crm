/**
 * A CASCA do painel de UMA pessoa da fila de trabalho, igual no mapa de assiduidade e no ecra de Ausencias: gaveta lateral no
 * computador e ecra inteiro no telemovel, com a lista cronologica das pendencias (cada item com a etiqueta do seu tipo e as
 * accoes nele proprio). O que difere de ecra para ecra (os dialogos de decisao, as accoes, o rodape) entra de fora.
 *
 * FOCO: ao abrir, vai para o titulo (nao para o primeiro botao, para nao se decidir sem querer); Escape fecha; ao fechar,
 * volta a linha da pessoa ou, se ela ja nao esta na lista, a linha seguinte. Quando o ultimo item sai, o foco vai para
 * «Fechar» e o painel diz «Nada por tratar» (so se a fonte leu bem; senao avisa que os itens podem estar desactualizados).
 *
 * UM SO `role="status"` para o resultado das decisoes; o erro vai noutro `role="alert"` FORA dele (dentro seria anunciado
 * duas vezes).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CircleCheck, PartyPopper, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useTranslation } from "@/hooks/useTranslation";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { cn } from "@/lib/utils";
import { iniciaisDoNome } from "@/components/rh-exemplo/lib/anexosAdmissao";
import { AvatarRh } from "@/components/rh-exemplo/visual/AvatarRh";
import { ENTRADA } from "@/components/rh-exemplo/visual/estilos";
import { dataCurta } from "@/components/rh-exemplo/fluxosC/formatosC";
import { type AccaoDoItem, type IdDeAccao, type ItemFila, type PessoaNaFila } from "@/components/rh-exemplo/hooks/useFilaDeTrabalho";
import { textoDasPendencias } from "./aspectoTipoFila";
import { diaPorExtenso } from "./datasDaFila";
import { ItemDaFila } from "./ItemFila";
import { resumoDasContagens } from "./LinhaFilaPessoa";

export interface PessoaAberta {
  id: string;
  nome: string;
}

/** A pessoa a seguir na lista: o botao «Seguinte» do fundo passa para ela sem fechar o painel. */
export interface PessoaSeguinte {
  nome: string;
  abrir: () => void;
}

export interface MensagemDoPainel {
  texto: string;
  erro: boolean;
}

export interface PainelFilaBaseProps {
  aberta: PessoaAberta;
  /** O que a fila diz dela agora; `null` quando ja nao tem nada por tratar. */
  pessoa: PessoaNaFila | null;
  hoje: string;
  /** Todas as fontes leram bem: so entao se pode dizer «Nada por tratar». */
  lidaComSucesso: boolean;
  /** As fontes cuja ultima leitura falhou: os itens delas podem estar desactualizados. */
  fontesComProblema: readonly string[];
  /** As accoes de cada item, com a permissao de quem ve (uma sem permissao leva o motivo). */
  accoesDe: (item: ItemFila) => readonly AccaoDoItem[];
  aoAccionar: (item: ItemFila, accao: IdDeAccao) => void;
  aoAbrirDetalhe?: (item: ItemFila) => void;
  /** Os colegas com ausencia aprovada nos dias de um item (so nomes). */
  colegasForaDe?: (item: ItemFila) => readonly string[];
  seguinte?: PessoaSeguinte | null;
  /** O resultado da ultima decisao (ou o erro). */
  mensagem?: MensagemDoPainel | null;
  /** Ligacao a ficha da pessoa. */
  hrefFicha: string;
  chaveFicha: string;
  chaveLista?: string;
  chaveResumo?: string;
  /** Por cima da lista (por exemplo o formulario de uma accao sobre um alerta). */
  blocoExtra?: ReactNode;
  /** Rodape fixo (por exemplo «Registar tempo a mais»). */
  rodape?: ReactNode;
  /** Os dialogos de decisao: renderizam-se dentro da gaveta, por cima dela. */
  children?: ReactNode;
  aoFechar: () => void;
  /** Devolve o foco ao fechar (a lista sabe para onde). */
  aoDevolverFoco: (evento: Event) => void;
}

export function PainelFilaBase({ aoFechar, aoDevolverFoco, ...resto }: PainelFilaBaseProps) {
  const conteudoRef = useRef<HTMLDivElement>(null);
  // A pessoa com que o painel abriu: nas seguintes e o proprio conteudo que leva o foco para o titulo.
  const primeira = useRef(resto.aberta.id);
  return (
    <Sheet open onOpenChange={(aberto) => !aberto && aoFechar()}>
      <SheetContent
        ref={conteudoRef}
        side="right"
        hideClose
        data-testid="painel-fila-pessoa"
        className="flex h-dvh w-full max-w-none flex-col gap-0 overflow-hidden border-0 bg-muted p-0 sm:max-w-lg sm:rounded-l-[32px] motion-reduce:animate-none motion-reduce:transition-none"
        onOpenAutoFocus={(evento) => {
          evento.preventDefault();
          conteudoRef.current?.querySelector<HTMLElement>("[data-fila-titulo]")?.focus();
        }}
        onCloseAutoFocus={aoDevolverFoco}
      >
        <ConteudoDaBase key={resto.aberta.id} {...resto} trocouDePessoa={primeira.current !== resto.aberta.id} />
      </SheetContent>
    </Sheet>
  );
}

type ConteudoProps = Omit<PainelFilaBaseProps, "aoFechar" | "aoDevolverFoco"> & { trocouDePessoa: boolean };

function ConteudoDaBase({
  aberta,
  pessoa,
  hoje,
  lidaComSucesso,
  fontesComProblema,
  accoesDe,
  aoAccionar,
  aoAbrirDetalhe,
  colegasForaDe,
  seguinte = null,
  trocouDePessoa,
  mensagem: mensagemRecebida = null,
  hrefFicha,
  chaveFicha,
  chaveLista = "rhFila.painel.lista",
  chaveResumo = "rhFila.painel.resumo",
  blocoExtra,
  rodape,
  children,
}: ConteudoProps) {
  const { t, language } = useTranslation();
  const fecharRef = useRef<HTMLButtonElement>(null);
  const jaTeveItens = useRef(false);

  // O resultado da ultima decisao e da pessoa ANTERIOR quando se passa para a seguinte: nao se mostra aqui.
  const [mensagemAnterior] = useState(trocouDePessoa ? mensagemRecebida : null);
  const mensagem = mensagemRecebida === mensagemAnterior ? null : mensagemRecebida;

  const tituloRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (trocouDePessoa) tituloRef.current?.focus();
    // So ao montar: o conteudo monta-se de novo para cada pessoa (`key`).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const semItens = pessoa === null;
  useEffect(() => {
    if (!semItens) {
      jaTeveItens.current = true;
    } else if (jaTeveItens.current) {
      // O ultimo item saiu: o foco nao pode ficar num botao que desapareceu.
      fecharRef.current?.focus();
    }
  }, [semItens]);

  const dias = useMemo(() => {
    const porDia = new Map<string, ItemFila[]>();
    for (const item of pessoa?.itens ?? []) porDia.set(item.data, [...(porDia.get(item.data) ?? []), item]);
    return [...porDia.entries()];
  }, [pessoa]);

  const resumo = pessoa
    ? t(chaveResumo, {
        total: textoDasPendencias(t, pessoa.total),
        tipos: resumoDasContagens(t, pessoa),
        data: dataCurta(pessoa.maisAntigo),
      })
    : t(lidaComSucesso ? "rhFila.painel.semPendencias" : "rhFila.painel.semItensLidos");
  // «Nada por tratar» so quando as fontes leram bem; com uma a falhar o painel di-lo em vez de o afirmar.
  const nada = semItens && lidaComSucesso;

  return (
    <>
      <SheetClose asChild>
        <Button
          ref={fecharRef}
          type="button"
          variant="ghost"
          size="icon"
          className="absolute right-4 top-4 z-10 h-11 w-11 rounded-full bg-primary/[0.07] hover:bg-primary/[0.14]"
          aria-label={t("rhFila.painel.fechar")}
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </Button>
      </SheetClose>
      <SheetHeader className="flex-row items-center gap-4 space-y-0 bg-card p-5 pr-20 text-left shadow-[0_4px_20px_hsl(var(--primary)/0.07)]">
        <AvatarRh id={aberta.id} iniciais={iniciaisDoNome(aberta.nome)} className="size-14 rounded-full text-lg" />
        <div className="min-w-0 space-y-0.5">
          <SheetTitle
            ref={tituloRef}
            tabIndex={-1}
            data-fila-titulo
            className="break-words rounded-sm text-xl font-extrabold leading-tight tracking-[-0.02em] outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {aberta.nome}
          </SheetTitle>
          <SheetDescription>{resumo}</SheetDescription>
          <Link
            to={hrefFicha}
            className={cn(
              "relative inline-flex w-fit items-center gap-1.5 rounded-sm pt-1 text-sm font-semibold text-violet-700 hover:underline dark:text-violet-300",
              "after:absolute after:-inset-y-2.5 after:inset-x-0 after:content-['']",
              FOCO,
            )}
          >
            <UserRound className="size-4" aria-hidden="true" />
            {t(chaveFicha)}
          </Link>
        </div>
      </SheetHeader>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
        {fontesComProblema.length > 0 && (
          <p role="alert" data-testid="painel-fila-desactualizado" className="rounded-2xl bg-destructive/10 p-4 text-sm text-destructive">
            {t("rhFila.painel.desactualizado", { fontes: fontesComProblema.map((fonte) => t(`rhFila.fonte.${fonte}`)).join(", ") })}
          </p>
        )}
        {mensagem?.erro && (
          <p role="alert" data-testid="painel-fila-aviso" className="rounded-2xl bg-destructive/10 p-4 text-sm font-medium text-destructive">
            {mensagem.texto}
          </p>
        )}
        <div role="status" data-testid="painel-fila-estado" className={cn("empty:sr-only", nada && "flex flex-1 flex-col items-center justify-center gap-4 py-8 text-center")}>
          {nada && (
            <span aria-hidden="true" className="flex size-24 animate-in items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700 duration-500 zoom-in-50 motion-reduce:animate-none dark:text-emerald-300">
              <PartyPopper className="size-11" />
            </span>
          )}
          {mensagem && !mensagem.erro && (
            <p
              data-testid="painel-fila-aviso"
              className={cn("flex items-center gap-2 rounded-2xl bg-emerald-500/15 px-4 py-3 text-sm font-semibold text-emerald-800 dark:text-emerald-200", ENTRADA)}
            >
              <CircleCheck className="size-5 shrink-0" aria-hidden="true" />
              <span>{mensagem.texto}</span>
            </p>
          )}
          {nada && <p className="text-base font-semibold">{t("rhFila.painel.nada", { nome: aberta.nome })}</p>}
        </div>

        {blocoExtra}

        {pessoa && (
          <ol aria-label={t(chaveLista, { nome: aberta.nome })} className="space-y-4">
            {dias.map(([data, itens]) => (
              <li key={data}>
                {/* Um pedido de ausencia ja leva as datas em grande no cartao: ai o dia so fica para leitor de ecra. */}
                <h3 className={cn("px-1 pb-2 text-sm font-bold first-letter:uppercase", itens.every((item) => item.tipo === "ausencia") && "sr-only")}>{diaPorExtenso(data, language)}</h3>
                <ul className="space-y-3">
                  {itens.map((item) => (
                    <ItemDaFila
                      key={item.id}
                      item={item}
                      nome={aberta.nome}
                      hoje={hoje}
                      accoes={accoesDe(item)}
                      aoAccionar={aoAccionar}
                      aoAbrirDetalhe={aoAbrirDetalhe}
                      colegasFora={colegasForaDe?.(item)}
                    />
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </div>

      {(rodape || seguinte) && (
        <div className="flex flex-wrap items-center gap-2.5 bg-card p-4 shadow-[0_-4px_20px_hsl(var(--primary)/0.07)] sm:px-5">
          {rodape}
          {seguinte && (
            <Button
              type="button"
              variant={nada ? "default" : "ghost"}
              className={cn("ml-auto h-auto min-h-12 min-w-0 max-w-full flex-1 justify-between gap-3 rounded-2xl px-4 font-semibold", !nada && "bg-primary/[0.07] hover:bg-primary/[0.13] hover:text-foreground dark:bg-primary/15")}
              onClick={seguinte.abrir}
            >
              <span className="truncate">{t("rhFila.painel.seguinte", { nome: seguinte.nome })}</span>
              <ArrowRight className="size-5 shrink-0" aria-hidden="true" />
            </Button>
          )}
        </div>
      )}
      {children}
    </>
  );
}
