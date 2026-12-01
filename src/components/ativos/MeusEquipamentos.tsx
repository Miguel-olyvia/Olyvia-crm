/**
 * «Os meus equipamentos» (P9), na área de quem trabalha: o que a empresa entregou à própria pessoa (equipamentos com o estado do termo, lugares de licença, linhas e viaturas), com o
 * botão «Reportar avaria» nos equipamentos. Lê só por `rpc_patrimonio_meus`: a pessoa vem da conta e NUNCA há custos (nem aqui nem na base). Os estados (a carregar, sem ficha, sem acesso,
 * indisponível, erro, vazio) têm texto próprio, e o estado do termo diz-se por texto (nunca só pela cor).
 */
import { useRef, useState, type ReactNode } from "react";
import { CircleCheck, Clock, KeyRound, Phone, Car, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { useMeusEquipamentos } from "@/hooks/ativos/useMeusEquipamentos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { ReportarAvariaDialogo, type AvariaAlvo } from "./ReportarAvariaDialogo";
import { iconeDoAtivo } from "./lib/ativosUi";
import { totalDeItens, type MeuAtivo, type TermoDoItem } from "./lib/meusEquipamentos";
import { TIPOS_ATIVO_PESSOA } from "./lib/tipos";

const TITULO_SECCAO = "text-base font-semibold";
const CARTAO = "rounded-2xl border bg-card p-4 sm:p-5";

/** O ícone num quadrado suave: decorativo (o texto ao lado diz tudo). */
function Icone({ icone: Ico }: { icone: LucideIcon }) {
  return (
    <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary dark:text-violet-300">
      <Ico className="h-5 w-5" />
    </span>
  );
}

function Termo({ estado }: { estado: TermoDoItem }) {
  const { t } = useTranslation();
  const assinado = estado === "assinado";
  const Ico = assinado ? CircleCheck : Clock;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
        assinado ? "border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300" : "border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300",
      )}
    >
      <Ico aria-hidden="true" className="h-3.5 w-3.5" />
      {t(assinado ? "ativos.meus.termo.assinado" : "ativos.meus.termo.porAssinar")}
    </span>
  );
}

/** Uma linha de uma lista: o ícone, o título, o que interessa por baixo e, à direita, o que a pessoa pode fazer. */
function Linha({ icone, titulo, children, acao }: { icone: LucideIcon; titulo: string; children?: ReactNode; acao?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
      <Icone icone={icone} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="break-words font-medium">{titulo}</p>
        {children}
      </div>
      {acao}
    </li>
  );
}

const Detalhe = ({ children }: { children: ReactNode }) => <p className="break-words text-sm text-muted-foreground">{children}</p>;

function Seccao({ id, titulo, children }: { id: string; titulo: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={CARTAO}>
      <h2 id={id} className={cn(TITULO_SECCAO, "mb-3")}>{titulo}</h2>
      <ul className="divide-y">{children}</ul>
    </section>
  );
}

export function MeusEquipamentos() {
  const { t } = useTranslation();
  const { estado, dados, mensagem, refazer } = useMeusEquipamentos();
  const [alvo, setAlvo] = useState<AvariaAlvo | null>(null);
  const [feito, setFeito] = useState<string | null>(null);
  // O contentor da confirmação: um role=status que existe desde o primeiro desenho (um aviso que nasce já preenchido muitos leitores de ecrã não anunciam) e que recebe o foco ao
  // fechar o diálogo, para a pessoa ouvir e ver a confirmação junto de onde estava, mesmo numa lista longa.
  const confirmacao = useRef<HTMLDivElement>(null);
  const confirmou = useRef(false);

  const focoFinal = (): boolean => {
    if (!confirmou.current) return false;
    confirmou.current = false;
    confirmacao.current?.focus();
    return true;
  };

  const aoFeito = (avisados: number) => {
    confirmou.current = true;
    setFeito(avisados <= 0 ? t("ativos.avaria.feito.ninguem") : avisados === 1 ? t("ativos.avaria.feito.um") : t("ativos.avaria.feito.varios", { n: avisados }));
  };

  const tipoDe = (a: MeuAtivo): string | null => (a.tipo && (TIPOS_ATIVO_PESSOA as readonly string[]).includes(a.tipo) ? t(`ativos.tipo.pessoa.${a.tipo}`) : null);

  const corpo = (): ReactNode => {
    if (estado === "a_carregar") return null;
    if (estado === "recusado") return <AvisoAtivo tom="aviso" role="note">{t("ativos.meus.semAcesso")}</AvisoAtivo>;
    if (estado === "indisponivel") return <AvisoAtivo tom="aviso" role="note">{t("ativos.meus.indisponivel")}</AvisoAtivo>;
    if (estado === "erro" || !dados) {
      return (
        <div className="space-y-3">
          <AvisoAtivo tom="erro" role="alert">{mensagem ?? t("ativos.meus.erro")}</AvisoAtivo>
          <Button type="button" variant="outline" onClick={refazer} className={cn("min-h-11", FOCO)}>{t("ativos.meus.tentarOutraVez")}</Button>
        </div>
      );
    }
    if (!dados.temFicha) return <AvisoAtivo tom="aviso" role="note">{t("ativos.meus.semFicha")}</AvisoAtivo>;
    if (totalDeItens(dados) === 0) {
      return (
        <div className="rounded-2xl border border-dashed p-8 text-center">
          <p className="font-medium">{t("ativos.meus.vazio.titulo")}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t("ativos.meus.vazio.corpo")}</p>
        </div>
      );
    }
    return (
      <div className="space-y-4">
        {dados.ativos.length > 0 && (
          <Seccao id="meus-equipamentos" titulo={t("ativos.meus.sec.equipamentos")}>
            {dados.ativos.map((a) => {
              const linha = [a.codigo, tipoDe(a)].filter((x): x is string => x !== null).join(" · ");
              return (
                <Linha
                  key={a.id}
                  icone={iconeDoAtivo("pessoa", a.tipo)}
                  titulo={a.nome}
                  acao={(
                    <Button
                      type="button" variant="outline" size="sm" className={cn("min-h-11 sm:min-h-9", FOCO)}
                      aria-label={t("ativos.meus.reportarDe", { nome: a.nome })}
                      onClick={() => { confirmou.current = false; setFeito(null); setAlvo({ id: a.id, nome: a.nome }); }}
                    >
                      {t("ativos.meus.reportar")}
                    </Button>
                  )}
                >
                  {linha !== "" && <Detalhe>{linha}</Detalhe>}
                  {a.numSerie && <Detalhe>{t("ativos.meus.serie", { serie: a.numSerie })}</Detalhe>}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {a.desde && <span className="text-sm text-muted-foreground">{t("ativos.meus.desde", { data: dataPt(a.desde) })}</span>}
                    {a.termo && <Termo estado={a.termo} />}
                  </div>
                </Linha>
              );
            })}
          </Seccao>
        )}
        {dados.licencas.length > 0 && (
          <Seccao id="meus-licencas" titulo={t("ativos.meus.sec.licencas")}>
            {dados.licencas.map((l) => (
              <Linha key={l.id} icone={KeyRound} titulo={l.produto}>
                {l.desde && <Detalhe>{t("ativos.meus.desde", { data: dataPt(l.desde) })}</Detalhe>}
              </Linha>
            ))}
          </Seccao>
        )}
        {dados.linhas.length > 0 && (
          <Seccao id="meus-linhas" titulo={t("ativos.meus.sec.linhas")}>
            {dados.linhas.map((l) => (
              <Linha key={l.id} icone={Phone} titulo={l.numero}>
                {l.operador && <Detalhe>{l.operador}</Detalhe>}
                {l.desde && <Detalhe>{t("ativos.meus.desde", { data: dataPt(l.desde) })}</Detalhe>}
              </Linha>
            ))}
          </Seccao>
        )}
        {dados.viaturas.length > 0 && (
          <Seccao id="meus-viaturas" titulo={t("ativos.meus.sec.viaturas")}>
            {dados.viaturas.map((v) => (
              <Linha key={v.id} icone={Car} titulo={v.matricula}>
                {[v.descricao, v.codigo].some((x) => x !== null) && <Detalhe>{[v.descricao, v.codigo].filter((x): x is string => x !== null).join(" · ")}</Detalhe>}
                {v.desde && <Detalhe>{t("ativos.meus.desde", { data: dataPt(v.desde) })}</Detalhe>}
              </Linha>
            ))}
          </Seccao>
        )}
      </div>
    );
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 p-4 sm:p-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">{t("ativos.meus.titulo")}</h1>
        <p className="text-sm text-muted-foreground">{t("ativos.meus.sub")}</p>
      </header>
      <div ref={confirmacao} role="status" tabIndex={-1} className="rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring empty:!mt-0">
        {estado === "a_carregar" && !feito && <p className="text-sm text-muted-foreground">{t("ativos.meus.carregar")}</p>}
        {feito && <p className="flex items-start gap-2.5 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"><CircleCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" /><span>{feito}</span></p>}
      </div>
      {corpo()}
      <ReportarAvariaDialogo alvo={alvo} aoFechar={() => setAlvo(null)} aoFeito={aoFeito} focoFinal={focoFinal} />
    </div>
  );
}
