// A evolução da retribuição base (aba «Carreira», ficha 360°): uma linha em degraus, uma versão de `pessoas_retribuicoes` por
// degrau, prolongada até hoje. Só se monta com `hr.pessoas.retribuicao.view` (quem chama decide). Tem a alternativa em tabela
// para quem não vê o gráfico, e a descrição em texto no próprio gráfico.
// Cada valor tem a sua unidade (`periodicidade`): o gráfico e a variação em % usam só as versões da periodicidade em vigor
// (€/h e €/mês não se comparam); a tabela mostra todas, cada uma com a sua unidade.
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { FOCO_RH } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { localeDaLingua, serieDaPeriodicidadeAtual, serieRetribuicao, valorComUnidade, type RetribuicaoLinha } from "./linhaTempo";

interface Props {
  versoes: readonly RetribuicaoLinha[];
  /** AAAA-MM-DD: o último degrau prolonga-se até aqui. */
  hoje: string;
}

const TEXTO_EIXO = { fill: "hsl(var(--muted-foreground))", fontSize: 12 };
const dia = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);
const mesAno = (ms: number): string => {
  const d = new Date(ms);
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
};
const eurosCurtos = (v: number, locale: string): string => new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v);
const percentagem = (v: number, locale: string): string => new Intl.NumberFormat(locale, { maximumFractionDigits: 1, signDisplay: "exceptZero" }).format(v);

/** Verde quando sobe, vermelho quando desce, neutro sem mudança. */
function tomDaVariacao(v: number): string {
  if (v > 0) return "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200";
  if (v < 0) return "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200";
  return "bg-muted text-muted-foreground";
}

/** Sem animação para quem pediu movimento reduzido. */
function animar(): boolean {
  return typeof window !== "undefined" && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function GraficoRetribuicao({ versoes, hoje }: Props) {
  const { t, language } = useTranslation();
  const locale = localeDaLingua(language);
  const serie = serieRetribuicao(versoes);
  const { periodicidade, pontos: daUnidade } = serieDaPeriodicidadeAtual(serie, hoje);
  const primeira = daUnidade[0];
  const ultima = daUnidade.at(-1);
  if (!primeira || !ultima) return null;
  const comUnidade = (v: number) => valorComUnidade(v, periodicidade, t);
  const deOutraUnidade = serie.length - daUnidade.length;

  // O último valor continua até hoje (se a última versão já começou); uma versão futura fica como está.
  const pontos = [...daUnidade, ...(ultima.data < hoje ? [{ data: hoje, valor: ultima.valor }] : [])].map((p) => ({ x: dia(p.data), valor: p.valor, data: p.data }));
  const variacao = primeira.valor > 0 && daUnidade.length > 1 ? ((ultima.valor - primeira.valor) / primeira.valor) * 100 : null;
  const descricao = t("rhCarreira.grafico.descricao", { de: comUnidade(primeira.valor), ate: comUnidade(ultima.valor), desde: dataPt(primeira.data) });

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{t("rhCarreira.grafico.titulo")}</CardTitle>
        <p className="text-sm text-muted-foreground">{t("rhCarreira.grafico.subtitulo")}</p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div role="img" aria-label={descricao} className="h-40 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={pontos} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
              <XAxis
                dataKey="x" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={mesAno}
                tickLine={false} axisLine={false} tick={TEXTO_EIXO} minTickGap={24}
              />
              <YAxis tickLine={false} axisLine={false} tick={TEXTO_EIXO} width={64} tickFormatter={(v: number) => eurosCurtos(v, locale)} domain={["auto", "auto"]} />
              <Tooltip
                isAnimationActive={false}
                labelFormatter={(x) => dataPt(new Date(Number(x)).toISOString().slice(0, 10))}
                formatter={(v) => [comUnidade(Number(v)), t("rhCarreira.grafico.valorBase")]}
                contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 12, color: "hsl(var(--popover-foreground))" }}
              />
              <Line dataKey="valor" type="stepAfter" stroke="hsl(var(--primary))" strokeWidth={2.5} dot={{ r: 3 }} isAnimationActive={animar()} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          {variacao !== null && (
            <span data-testid="carreira-variacao" className={cn("rounded-full px-2.5 py-1", tomDaVariacao(variacao))}>
              {t("rhCarreira.grafico.variacao", { pct: percentagem(variacao, locale) })}
            </span>
          )}
          <span className="rounded-full bg-muted px-2.5 py-1 text-muted-foreground">{t("rhCarreira.grafico.versoes", { n: serie.length })}</span>
        </div>
        {deOutraUnidade > 0 && periodicidade && (
          <p className="text-xs text-muted-foreground" data-testid="carreira-outras-unidades">
            {t("rhCarreira.grafico.soUnidade", { unidade: t(`rhCarreira.por.${periodicidade}`), n: deOutraUnidade })}
          </p>
        )}
        <details className="text-sm">
          <summary className={cn("inline-flex min-h-11 cursor-pointer items-center rounded-md px-1 text-primary", FOCO_RH)}>
            {t("rhCarreira.grafico.verTabela")}
          </summary>
          <table className="mt-2 w-full text-left text-sm">
            <caption className="sr-only">{t("rhCarreira.grafico.titulo")}</caption>
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th scope="col" className="py-1.5 pr-3 font-medium">{t("rhCarreira.grafico.desde")}</th>
                <th scope="col" className="py-1.5 text-right font-medium">{t("rhCarreira.grafico.valorBase")}</th>
              </tr>
            </thead>
            <tbody>
              {serie.map((p, i) => (
                <tr key={`${p.data}-${i}`} className="border-b border-border/60 last:border-0">
                  <td className="py-1.5 pr-3 tabular-nums">{dataPt(p.data)}</td>
                  <td className="py-1.5 text-right tabular-nums">{valorComUnidade(p.valor, p.periodicidade, t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </CardContent>
    </Card>
  );
}
