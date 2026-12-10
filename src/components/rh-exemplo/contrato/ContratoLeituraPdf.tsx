/**
 * O aviso, no cartao «Novo contrato», da leitura com IA do PDF do contrato anexado: enquanto le («A ler o contrato…») e depois
 * (que campos vieram do PDF, os que ficaram como a pessoa os tinha, as notas da leitura, «Desfazer»). Presentacional: o
 * separador guarda o estado e decide o que se preenche (`preencherDoPdf`).
 *
 * A MARCA «LIDO DO PDF» NOS CAMPOS e so CSS, pelo `id` de cada controlo (um anel e um sufixo no rotulo): assim os componentes
 * de formulario partilhados nao mudam. A lista acessivel dos campos e a do aviso (role="status"); o sufixo e so visual. A marca
 * e um `outline` so fora do foco (`:not(:focus-visible)`), para nunca tapar o anel de foco.
 *
 * A regiao `role="status"` fica SEMPRE montada (vazia quando nao ha nada): so o conteudo muda, para os leitores de ecra
 * anunciarem a passagem de «a ler» para o resultado.
 *
 * «LIDO, NAO APLICADO»: quando o contrato anexado nao e deste formulario (o documento ficou ligado a outro contrato, ou a
 * nenhum, e ha um contrato em vigor), o separador nao mexe no formulario; o aviso diz o que se encontrou e porque nao entrou.
 */
import { FileSearch, Loader2, Sparkles, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { PilulaRh } from "@/components/rh-exemplo/visual/PilulaRh";
import { BOTAO_CONTORNO, ENTRADA } from "@/components/rh-exemplo/visual/estilos";
import { ID_DO_CAMPO, ROTULO_DO_CAMPO, type CampoDoPdf } from "./preencherDoPdf";

export interface LeituraPdfMostrada {
  preenchidos: CampoDoPdf[];
  mantidos: CampoDoPdf[];
  avisos: string[];
  /** Lido, mas nao aplicado ao formulario (o contrato anexado e outro): `preenchidos` sao so o que se teria preenchido. */
  naoAplicado?: boolean;
}

interface ContratoLeituraPdfProps {
  aLer: boolean;
  leitura: LeituraPdfMostrada | null;
  /** Os campos que ainda tem o valor lido (os que a pessoa mudou deixam de se marcar). */
  marcados: CampoDoPdf[];
  onDesfazer: () => void;
  onFechar: () => void;
}

/** Texto seguro dentro de `content: "..."` do CSS. */
const paraCss = (texto: string) => texto.replace(/[\\"]/g, "\\$&").replace(/[\r\n]+/g, " ");

export function ContratoLeituraPdf({ aLer, leitura, marcados, onDesfazer, onFechar }: ContratoLeituraPdfProps) {
  const { t } = useTranslation();
  const mostrar = aLer || leitura !== null;
  return (
    <>
      {!aLer && leitura && !leitura.naoAplicado && <MarcasLidoDoPdf marcados={marcados} />}
      <div
        role="status"
        aria-live="polite"
        className={cn(mostrar && "rounded-2xl border border-primary/25 bg-primary/5 p-4 text-sm", mostrar && ENTRADA)}
      >
        {aLer ? (
          <div className="flex items-start gap-3">
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="font-semibold text-violet-950 dark:text-violet-100">{t("hr.contrato.lerPdf.aLer")}</p>
              <p className="text-muted-foreground">{t("hr.contrato.lerPdf.aLerDetalhe")}</p>
            </div>
          </div>
        ) : leitura ? (
          <Resultado leitura={leitura} onDesfazer={onDesfazer} onFechar={onFechar} />
        ) : null}
      </div>
    </>
  );
}

function MarcasLidoDoPdf({ marcados }: { marcados: CampoDoPdf[] }) {
  const { t } = useTranslation();
  const ids = marcados.map((campo) => ID_DO_CAMPO[campo]).filter((id): id is string => id !== null);
  if (ids.length === 0) return null;
  const sufixo = paraCss(` · ${t("hr.contrato.lerPdf.lidoDoPdf")}`);
  const css = ids
    .map(
      (id) =>
        `#${id}:not(:focus-visible){outline:2px solid hsl(var(--primary)/0.45);outline-offset:2px;}` +
        `label[for="${id}"]::after{content:"${sufixo}";margin-left:.25rem;font-size:.75rem;font-weight:600;color:hsl(var(--primary));}`,
    )
    .join("");
  return <style data-testid="marcas-lido-do-pdf">{css}</style>;
}

function Resultado({ leitura, onDesfazer, onFechar }: { leitura: LeituraPdfMostrada; onDesfazer: () => void; onFechar: () => void }) {
  const { t } = useTranslation();
  const rotulos = (campos: CampoDoPdf[]) => campos.map((campo) => t(ROTULO_DO_CAMPO[campo]));
  const temPreenchidos = leitura.preenchidos.length > 0;
  const naoAplicado = leitura.naoAplicado === true;
  const titulo = naoAplicado
    ? t("hr.contrato.lerPdf.naoAplicadoTitulo")
    : temPreenchidos
      ? t("hr.contrato.lerPdf.preenchidosTitulo")
      : t("hr.contrato.lerPdf.nenhumTitulo");
  const resumo = naoAplicado
    ? t("hr.contrato.lerPdf.naoAplicadoResumo")
    : temPreenchidos
      ? t("hr.contrato.lerPdf.preenchidosResumo", { n: leitura.preenchidos.length })
      : t("hr.contrato.lerPdf.nenhumResumo");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          {temPreenchidos && !naoAplicado ? (
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          ) : (
            <FileSearch className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          )}
          <div className="space-y-0.5">
            <p className="font-semibold text-violet-950 dark:text-violet-100">{titulo}</p>
            <p className="text-muted-foreground">{resumo}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {temPreenchidos && !naoAplicado && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={BOTAO_CONTORNO}
              aria-label={t("hr.contrato.lerPdf.desfazerAria")}
              onClick={onDesfazer}
            >
              <Undo2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              {t("hr.contrato.lerPdf.desfazer")}
            </Button>
          )}
          <Button type="button" size="sm" variant="ghost" aria-label={t("hr.contrato.lerPdf.fecharAria")} onClick={onFechar}>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only sm:ml-1.5">{t("hr.contrato.lerPdf.fechar")}</span>
          </Button>
        </div>
      </div>

      {temPreenchidos && (
        <ul
          className="flex flex-wrap gap-1.5"
          aria-label={naoAplicado ? t("hr.contrato.lerPdf.naoAplicadoTitulo") : t("hr.contrato.lerPdf.preenchidosTitulo")}
        >
          {rotulos(leitura.preenchidos).map((rotulo) => (
            <li key={rotulo}>
              <PilulaRh tom={naoAplicado ? "neutro" : "suave"}>{rotulo}</PilulaRh>
            </li>
          ))}
        </ul>
      )}

      {!naoAplicado && leitura.mantidos.length > 0 && (
        <p className="text-muted-foreground">
          {t("hr.contrato.lerPdf.mantidos", { campos: rotulos(leitura.mantidos).join(", ") })}
        </p>
      )}

      {leitura.avisos.length > 0 && (
        <div className="space-y-1">
          <p className="font-medium text-amber-700 dark:text-amber-300">{t("hr.contrato.lerPdf.avisosTitulo")}</p>
          <ul className="list-disc space-y-0.5 pl-5 text-amber-700 dark:text-amber-300" lang="pt-PT">
            {leitura.avisos.map((aviso, i) => (
              <li key={`${i}-${aviso}`}>{aviso}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
