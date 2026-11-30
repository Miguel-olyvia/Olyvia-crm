/**
 * O detalhe de uma linha de comunicações (folha lateral): os dados (tipo, operador, plano, dados, fidelização, mensalidade, notas), quem a usa (com «Atribuir linha»,
 * «Devolver linha» e «Reatribuir»), o aparelho (um telemóvel, que se muda à parte) e o histórico (os utilizadores anteriores e as alterações). As ações só aparecem a
 * quem pode editar e numa linha que não está cancelada; a mensalidade só com `ativos.custos.view`, o operador só a quem pode ver fornecedores, os nomes de quem usa a linha só
 * se a base os der (senão «Atribuída») e o aparelho só com `ativos.view`. Quem decide tudo isto é a base: a linha lida diz `podeEditar`, `podeVerCustos`, `podeVerNomes`,
 * `podeVerFornecedores` e `podeVerAparelhos`. A atribuição da linha não muda o equipamento do RH da pessoa, e o aviso «o utilizador não é quem tem o aparelho» diz-o aqui.
 * Cancelar a linha fecha também o utilizador (e liberta o número para outra linha).
 */
import { useEffect, useRef, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { toneBadge } from "@/components/inventory/ui/tones";
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { useLinhaMutacoes } from "@/hooks/ativos/useLinhaMutacoes";
import { useLinhaLida, useLinhasOpcoes } from "@/hooks/ativos/useLinhas";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AtribuirLinhaDialogo, type LinhaAAtribuir } from "./AtribuirLinhaDialogo";
import { AnexosPatrimonioSecao } from "./AnexosPatrimonioSecao";
import { AvisoAtivo } from "./AvisoAtivo";
import { Linha, Seccao, TITULO_SECCAO } from "./DetalheBlocos";
import { FecharLinhaDialogo, type LinhaAFechar, type ModoDoFechoDeLinha } from "./FecharLinhaDialogo";
import { dinheiro } from "./lib/licencas";
import { emFidelizacao, formatarNumero, type AtribuicaoLinha, type LinhaLida } from "./lib/linhas";
import { SeletorAparelho } from "./SeletorAparelho";

interface Props {
  /** A linha aberta; `null` = fechado. */
  linhaId: string | null;
  /** Hoje (AAAA-MM-DD): a fidelização. */
  hoje: string;
  aoFechar: () => void;
  /** Ao fechar o detalhe, devolve o foco a quem o abriu. */
  aoFecharFoco?: (e: Event) => void;
  /** «Editar»: entrega a linha lida a quem abre o formulário. */
  aoEditar: (linha: LinhaLida) => void;
}

const BOTAO = cn("min-h-11 rounded-xl", FOCO);

const descricaoDaLinha = (l: LinhaLida): string => [formatarNumero(l.numero), l.plano].filter(Boolean).join(" · ");

function AtribuicaoFechada({ a, escondido }: { a: AtribuicaoLinha; escondido: string }) {
  const { t } = useTranslation();
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-2 text-sm last:border-b-0">
      <span className="min-w-0 flex-1 break-words">{a.pessoaNome ?? escondido}</span>
      <span className="text-xs text-muted-foreground">
        {a.ate && a.fimMotivo
          ? t(`ativos.lin.atribuicao.fim.${a.fimMotivo}`, { desde: dataPt(a.desde), data: dataPt(a.ate) })
          : t("ativos.lin.atribuicao.desde", { data: dataPt(a.desde) })}
      </span>
    </li>
  );
}

/** Muda (ou tira) o aparelho da linha: um seletor com «Guardar» e «Cancelar», e o erro da base (ATV77, ATV75) ao lado. */
function MudarAparelho({ l, aoFechar, aoGuardado }: { l: LinhaLida; aoFechar: () => void; aoGuardado: () => void }) {
  const { t } = useTranslation();
  const { definirAparelho } = useLinhaMutacoes();
  const { opcoes, aCarregar, falhou } = useLinhasOpcoes(true);
  const [valor, setValor] = useState(l.aparelhoId ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const ocupado = useRef(false);
  const formulario = useRef<HTMLFormElement>(null);
  // O botão «Mudar aparelho» desaparece ao abrir: o foco vai para o seletor, que é o que se vem fazer.
  useEffect(() => {
    formulario.current?.querySelector<HTMLElement>("#lin-det-aparelho")?.focus();
  }, []);
  const guardar = async () => {
    if (ocupado.current) return;
    if (valor === (l.aparelhoId ?? "")) {
      aoFechar();
      return;
    }
    ocupado.current = true;
    setAGuardar(true);
    setErro(null);
    try {
      const r = await definirAparelho(l.id, valor === "" ? null : valor);
      if (r.ok) aoGuardado();
      else setErro(r.mensagem ?? t("ativos.erro.generico"));
    } finally {
      ocupado.current = false;
      setAGuardar(false);
    }
  };
  const atual = l.aparelhoId ? { id: l.aparelhoId, codigo: l.aparelhoCodigo, nome: l.aparelhoNome ?? l.aparelhoId } : null;
  return (
    <form ref={formulario} noValidate onSubmit={(e) => { e.preventDefault(); void guardar(); }} className="mt-3 space-y-3 rounded-xl border p-4">
      <SeletorAparelho
        id="lin-det-aparelho" valor={valor} aoMudar={(v) => { setValor(v); setErro(null); }} aparelhos={opcoes?.aparelhos ?? []} atual={atual} erro={erro}
        estado={aCarregar ? "carregar" : falhou ? "falhou" : "ok"}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={aGuardar} className={BOTAO}>{t("ativos.lin.aparelho.guardar")}</Button>
        <Button type="button" variant="outline" disabled={aGuardar} onClick={aoFechar} className={BOTAO}>{t("ativos.sheet.cancelar")}</Button>
      </div>
    </form>
  );
}

interface DetalheProps {
  l: LinhaLida;
  hoje: string;
  aoEditar: Props["aoEditar"];
}

function DetalheDaLinha({ l, hoje, aoEditar }: DetalheProps) {
  const { t } = useTranslation();
  const [aviso, setAviso] = useState<string | null>(null);
  const [aAtribuir, setAAtribuir] = useState<LinhaAAtribuir | null>(null);
  const [aFechar, setAFechar] = useState<{ alvo: LinhaAFechar; modo: ModoDoFechoDeLinha } | null>(null);
  const [aMudarAparelho, setAMudarAparelho] = useState(false);
  const cancelada = l.estado === "cancelada";
  const podeAgir = l.podeEditar && !cancelada;
  const abertas = l.atribuicoes.filter((x) => x.ate === null);
  const fechadas = l.atribuicoes.filter((x) => x.ate !== null);
  const aparelho = [l.aparelhoCodigo, l.aparelhoNome].filter(Boolean).join(" · ");
  const utilizador = l.atribuida ? (l.pessoaNome ?? t("ativos.lin.atribuidaSemNome")) : t("ativos.lin.semUtilizador");
  const descricao = descricaoDaLinha(l);

  // O foco: quem abriu um diálogo recebe-o de volta ao desistir; o aviso de «feito» recebe-o quando a ação que o abriu desaparece (devolver, cancelar).
  const origem = useRef<HTMLElement | null>(null);
  const avisoRef = useRef<HTMLParagraphElement>(null);
  const botaoAparelho = useRef<HTMLButtonElement>(null);
  const [focarAviso, setFocarAviso] = useState(false);
  const [devolverAoAparelho, setDevolverAoAparelho] = useState(false);
  useEffect(() => {
    if (focarAviso && aviso) {
      avisoRef.current?.focus();
      setFocarAviso(false);
    }
  }, [focarAviso, aviso]);
  useEffect(() => {
    if (devolverAoAparelho && !aMudarAparelho) {
      botaoAparelho.current?.focus();
      setDevolverAoAparelho(false);
    }
  }, [devolverAoAparelho, aMudarAparelho]);
  const aoFecharFocoDialogo = (e: Event) => {
    e.preventDefault();
    if (focarAviso) avisoRef.current?.focus();
    else if (origem.current?.isConnected) origem.current.focus();
  };
  // Devolver e reatribuir precisam da atribuição aberta: sem o seu id não se oferecem (a base não tem a que fechar).
  const idAtribuicao = l.atribuicaoId ?? abertas[0]?.id ?? null;
  const abrirFecho = (modo: ModoDoFechoDeLinha, botao: HTMLElement) => {
    origem.current = botao;
    const aberta = abertas[0];
    if (modo !== "cancelar" && idAtribuicao === null) return;
    setAFechar({ modo, alvo: { id: modo === "cancelar" ? l.id : (idAtribuicao ?? ""), descricao, desde: modo === "cancelar" ? null : (aberta?.desde ?? l.atribuidaDesde), pessoaAtualId: l.pessoaId } });
  };
  const fecharAparelho = () => { setAMudarAparelho(false); setDevolverAoAparelho(true); };

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="space-y-5 px-4 pb-8 pt-6 sm:px-8 sm:pt-8">
          <SheetHeader className="space-y-1.5 text-left">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pr-8">
              <SheetTitle className="break-words text-2xl font-bold tabular-nums tracking-tight">{formatarNumero(l.numero)}</SheetTitle>
              {cancelada && <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", toneBadge.neutral)}>{t("ativos.lin.estado.cancelada")}</span>}
              {l.estado === "suspensa" && <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", toneBadge.warn)}>{t("ativos.lin.estado.suspensa")}</span>}
            </div>
            <SheetDescription>{[t(`ativos.lin.tipo.${l.tipo}`), l.operadorNome, l.plano].filter(Boolean).join(" · ")}</SheetDescription>
          </SheetHeader>

          {cancelada && l.canceladaEm && <AvisoAtivo tom="aviso" role="note">{t("ativos.lin.detalhe.canceladaEm", { data: dataPt(l.canceladaEm) })}</AvisoAtivo>}
          {l.utilizadorDiferente === true && (
            <p role="note" className={cn("flex items-start gap-2 rounded-xl px-3 py-2 text-sm", toneBadge.warn)}>
              <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              {t("ativos.lin.avisoUtilizadorDiferenteLonga")}
            </p>
          )}
          {/* A região de estado existe sempre (vazia fica só para os leitores de ecrã): o que se acrescenta a uma região já presente é que se anuncia. */}
          <p ref={avisoRef} role="status" tabIndex={-1} className={aviso ? cn("rounded-xl px-3 py-2 text-sm font-medium outline-none", FOCO, toneBadge.ok) : "sr-only"}>{aviso}</p>

          <Seccao titulo={t("ativos.lin.detalhe.dados")} id="lin-det-dados">
            <Linha rotulo={t("ativos.lin.campo.tipo")} id="lin-det-tipo">{t(`ativos.lin.tipo.${l.tipo}`)}</Linha>
            {l.operadorNome && <Linha rotulo={t("ativos.lin.campo.operador")} id="lin-det-operador">{l.operadorNome}</Linha>}
            {l.plano && <Linha rotulo={t("ativos.lin.campo.plano")} id="lin-det-plano">{l.plano}</Linha>}
            <Linha rotulo={t("ativos.lin.detalhe.dadosRotulo")} id="lin-det-gb">
              {l.dadosIlimitados ? t("ativos.lin.dadosIlimitados") : l.dadosGb !== null ? t("ativos.lin.dadosGb", { n: l.dadosGb }) : t("ativos.lin.detalhe.semDados")}
            </Linha>
            {l.fidelizacaoAte && (
              <Linha rotulo={t("ativos.lin.campo.fidelizacao")} id="lin-det-fidelizacao">
                {dataPt(l.fidelizacaoAte)}
                {!cancelada && <span className="ml-2 text-xs font-medium text-muted-foreground">{t(emFidelizacao(l, hoje) ? "ativos.lin.emFidelizacao" : "ativos.lin.fidelizacaoAcabou")}</span>}
              </Linha>
            )}
            {l.podeVerCustos && l.mensalidade !== null && l.moeda !== null && (
              <Linha rotulo={t("ativos.lin.campo.mensalidade")} id="lin-det-mensalidade">{`${dinheiro(l.mensalidade, l.moeda)} ${t("ativos.lin.porMes")}`}</Linha>
            )}
            {l.notas && <Linha rotulo={t("ativos.lin.campo.notas")} id="lin-det-notas">{l.notas}</Linha>}
          </Seccao>

          <section aria-labelledby="lin-det-utilizador-titulo" className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="lin-det-utilizador-titulo" className={TITULO_SECCAO}>{t("ativos.lin.detalhe.utilizador")}</h3>
              {podeAgir && !l.atribuida && (
                <Button
                  type="button" size="sm" className={BOTAO}
                  onClick={(e) => { origem.current = e.currentTarget; setAAtribuir({ id: l.id, descricao }); }}
                >
                  {t("ativos.lin.atribuir.titulo")}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-muted/40 px-3 py-2.5 text-sm">
              <span data-testid="lin-det-utilizador" className={cn("min-w-0 flex-1 break-words font-medium", !l.atribuida && "text-muted-foreground")}>{utilizador}</span>
              {l.atribuida && l.atribuidaDesde && <span className="text-xs text-muted-foreground">{t("ativos.lin.atribuicao.desde", { data: dataPt(l.atribuidaDesde) })}</span>}
              {podeAgir && l.atribuida && idAtribuicao !== null && (
                <span className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={(e) => abrirFecho("devolver", e.currentTarget)} className={BOTAO}>{t("ativos.lin.fechar.titulo.devolver")}</Button>
                  <Button type="button" variant="outline" size="sm" onClick={(e) => abrirFecho("reatribuir", e.currentTarget)} className={BOTAO}>{t("ativos.lin.fechar.titulo.reatribuir")}</Button>
                </span>
              )}
            </div>
            {fechadas.length > 0 && (
              <div className="space-y-1 pt-2">
                <h4 className="text-xs font-semibold text-muted-foreground">{t("ativos.lin.detalhe.historicoUtilizadores")}</h4>
                <ul aria-label={t("ativos.lin.detalhe.historicoUtilizadores")}>
                  {fechadas.map((x) => <AtribuicaoFechada key={x.id} a={x} escondido={t("ativos.lin.atribuidaSemNome")} />)}
                </ul>
              </div>
            )}
          </section>

          <section aria-labelledby="lin-det-aparelho-titulo" className="rounded-2xl border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="lin-det-aparelho-titulo" className={TITULO_SECCAO}>{t("ativos.lin.sec.aparelho")}</h3>
              {podeAgir && l.podeVerAparelhos && !aMudarAparelho && (
                <Button ref={botaoAparelho} type="button" variant="outline" size="sm" onClick={() => setAMudarAparelho(true)} className={BOTAO}>{t("ativos.lin.aparelho.mudar")}</Button>
              )}
            </div>
            {aMudarAparelho
              ? <MudarAparelho l={l} aoFechar={fecharAparelho} aoGuardado={() => { fecharAparelho(); setAviso(t("ativos.lin.aviso.aparelho")); }} />
              : (
                <p data-testid="lin-det-aparelho" className="mt-2 text-sm">
                  {l.temAparelho
                    ? (l.podeVerAparelhos ? (aparelho !== "" ? aparelho : t("ativos.lin.comAparelho")) : t("ativos.lin.comAparelho"))
                    : <span className="text-muted-foreground">{t("ativos.lin.semAparelho")}</span>}
                  {l.aparelhoEstado === "desativado" && <span className="ml-2 text-xs font-medium text-muted-foreground">{t("ativos.lin.aparelhoDesativado")}</span>}
                </p>
              )}
          </section>

          {l.anexos && <AnexosPatrimonioSecao alvo="linha" alvoId={l.id} anexos={l.anexos} podeEditar={podeAgir} podeVerCustos={l.podeVerCustos} />}

          {l.eventos.length > 0 && (
            <section aria-labelledby="lin-det-eventos-titulo" className="rounded-2xl border bg-card p-4 sm:p-5">
              <h3 id="lin-det-eventos-titulo" className={TITULO_SECCAO}>{t("ativos.lin.detalhe.alteracoes")}</h3>
              <ul aria-label={t("ativos.lin.detalhe.alteracoesLista")} className="mt-2 space-y-2">
                {l.eventos.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                    <span className="font-medium">{t(`ativos.lin.evento.${e.tipo}`)}</span>
                    {e.actorNome && <span className="text-muted-foreground">{e.actorNome}</span>}
                    {e.em && <span className="text-xs text-muted-foreground">{dataPt(e.em.slice(0, 10))}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {podeAgir && (
            <div className="flex flex-wrap items-start gap-3 border-t pt-5">
              <Button type="button" onClick={() => aoEditar(l)} className={cn(BOTAO, "px-5 font-semibold")}>{t("ativos.lin.editar")}</Button>
              <Button type="button" variant="outline" onClick={(e) => abrirFecho("cancelar", e.currentTarget)} className={BOTAO}>{t("ativos.lin.fechar.titulo.cancelar")}</Button>
            </div>
          )}
        </div>
      </div>

      <AtribuirLinhaDialogo
        linha={aAtribuir} aoFechar={() => setAAtribuir(null)} aoFecharFoco={aoFecharFocoDialogo}
        aoFeito={() => {
          setAviso(t("ativos.lin.aviso.atribuida"));
          // «Atribuir linha» desaparece com a ação (a linha passa a ter utilizador): o aviso recebe o foco, como ao devolver e ao cancelar.
          setFocarAviso(true);
        }}
      />
      <FecharLinhaDialogo
        alvo={aFechar?.alvo ?? null} modo={aFechar?.modo ?? "devolver"} aoFechar={() => setAFechar(null)} aoFecharFoco={aoFecharFocoDialogo}
        aoFeito={({ modo }) => {
          setAviso(t(`ativos.lin.aviso.${modo === "cancelar" ? "cancelada" : modo === "reatribuir" ? "reatribuida" : "devolvida"}`));
          // O botão que abriu o diálogo pode desaparecer com a ação (devolver, cancelar): o aviso recebe o foco.
          setFocarAviso(true);
        }}
      />
    </>
  );
}

export function LinhaDetalhe({ linhaId, hoje, aoFechar, aoFecharFoco, aoEditar }: Props) {
  const { t } = useTranslation();
  const leitura = useLinhaLida(linhaId);
  return (
    <Sheet open={linhaId !== null} onOpenChange={(aberto) => !aberto && aoFechar()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-[760px]" onCloseAutoFocus={aoFecharFoco}>
        {leitura.estado === "ok" && leitura.linha
          ? <DetalheDaLinha key={leitura.linha.id} l={leitura.linha} hoje={hoje} aoEditar={aoEditar} />
          : (
            <div className="space-y-3 px-4 py-8 sm:px-8">
              <SheetHeader className="space-y-1 text-left">
                <SheetTitle className="text-2xl font-bold tracking-tight">{t("ativos.lin.detalhe.titulo")}</SheetTitle>
                <SheetDescription className="sr-only">{t("ativos.lin.detalhe.descricao")}</SheetDescription>
              </SheetHeader>
              {leitura.estado === "a_carregar" && <p role="status" className="text-sm text-muted-foreground">{t("ativos.lin.detalhe.aLer")}</p>}
              {leitura.estado === "recusado" && <p className="font-semibold">{t("ativos.lin.detalhe.semAcesso")}</p>}
              {leitura.estado === "indisponivel" && <p className="font-semibold">{t("ativos.lin.indisponivel")}</p>}
              {leitura.estado === "erro" && (
                <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm font-medium text-red-700 dark:text-red-400">
                  <span className="min-w-0 flex-1">{leitura.mensagem ?? t("ativos.lin.erroLerUma")}</span>
                  <Button type="button" variant="outline" onClick={leitura.refazer} className={BOTAO}>{t("ativos.tentarDeNovo")}</Button>
                </div>
              )}
            </div>
          )}
      </SheetContent>
    </Sheet>
  );
}
