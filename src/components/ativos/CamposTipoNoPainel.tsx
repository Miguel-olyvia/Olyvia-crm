/**
 * A secção «Características» do painel de registar e editar um ativo (P3b): o subtipo (se o tipo tem subtipos), os campos que a empresa definiu para o tipo e, por baixo
 * do tipo. O aviso «Ao gravar perdem-se: Capacidade, Cor» (quando mudar o tipo ou o subtipo apaga valores) e o estado da leitura das definições (a carregar, ou o erro
 * com «Tentar de novo») têm componentes à parte, para ficarem junto do tipo e visíveis com a secção recolhida. Só se mostra quando há alguma coisa a pedir.
 */
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { CamposDoTipo } from "./CamposDoTipo";
import { SeletorSubtipo } from "./SeletorSubtipo";
import type { CamposTipoFormulario } from "./useCamposTipoFormulario";

/**
 * O aviso «Ao gravar perdem-se: Capacidade, Cor»: fica junto do seletor de tipo (fora da secção recolhida «Mais detalhes»), para quem muda o tipo ver o que perde
 * mesmo sem abrir a secção.
 */
export function AvisoCamposPerdem({ estado }: { estado: CamposTipoFormulario }) {
  const { t } = useTranslation();
  if (estado.perdem.length === 0) return null;
  return (
    <p role="status" data-testid="aviso-campos-perdem" className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
      <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      {t("ativos.campos.perdem", { campos: estado.perdem.join(", ") })}
    </p>
  );
}

/**
 * A leitura das definições do tipo: «A carregar as características…» enquanto chegam e, se falhou, o erro com «Tentar de novo». Enquanto uma ou outra, o painel não
 * grava (`estado.bloqueado`): um obrigatório por preencher ou um valor guardado ficaria às cegas. Fica fora da secção recolhida, ao lado do seletor de tipo.
 */
export function EstadoLeituraCampos({ estado }: { estado: CamposTipoFormulario }) {
  const { t } = useTranslation();
  if (estado.aCarregar) {
    return <p role="status" data-testid="campos-a-carregar" className="text-xs leading-5 text-muted-foreground">{t("ativos.campos.aCarregar")}</p>;
  }
  if (!estado.falhou) return null;
  return (
    <div data-testid="campos-erro-leitura" className="flex flex-wrap items-center gap-3">
      <AvisoAtivo tom="erro" role="alert" className="text-xs leading-5">{t("ativos.campos.erroLer")}</AvisoAtivo>
      <Button type="button" variant="outline" onClick={estado.refazer} className={cn("min-h-11 rounded-xl", FOCO)}>{t("ativos.campos.tentarDeNovo")}</Button>
    </div>
  );
}

export function CamposTipoNoPainel({ estado }: { estado: CamposTipoFormulario }) {
  const { t } = useTranslation();
  if (!estado.temCampos) return null;
  return (
    <div className="space-y-4 border-t pt-4" data-testid="campos-tipo-painel">
      <h4 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{t("ativos.campos.titulo")}</h4>
      <SeletorSubtipo id="ativo-subtipo" subtipos={estado.subtipos} valor={estado.subtipoId} aoMudar={estado.escolherSubtipo} />
      <CamposDoTipo defs={estado.defs} valores={estado.valores} mudar={estado.mudarValor} erros={estado.erros} prefixo="ativo-campo" />
    </div>
  );
}
