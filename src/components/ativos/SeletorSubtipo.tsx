/**
 * O subtipo de um ativo (P3b: impressora, monitor, tablet...), no painel de registar e editar. Só aparece quando o tipo tem subtipos ativos (ou o ativo já tem um, mesmo
 * desativado: não se perde a ligação). «Sem subtipo» é uma escolha válida. Mudar o subtipo muda os campos que se pedem por baixo.
 */
import { NativeSelect } from "@/components/ui/native-select";
import { Envolvente } from "@/components/rh-exemplo/form/Campos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import type { Lingua, Subtipo } from "./lib/camposTipo";

interface Props {
  id: string;
  /** Os subtipos do grupo e tipo do ativo (ativos e desativados). */
  subtipos: readonly Subtipo[];
  /** O id escolhido; vazio = sem subtipo. */
  valor: string;
  aoMudar: (id: string) => void;
  erro?: string | null;
}

export function SeletorSubtipo({ id, subtipos, valor, aoMudar, erro = null }: Props) {
  const { t, language } = useTranslation();
  const lingua: Lingua = language === "en" ? "en" : "pt";
  const visiveis = subtipos.filter((s) => s.ativo || s.id === valor).sort((a, b) => a.ordem - b.ordem || a.rotuloPt.localeCompare(b.rotuloPt));
  if (visiveis.length === 0) return null;
  return (
    <Envolvente id={id} label={t("ativos.campos.subtipo")} erro={erro}>
      <NativeSelect
        id={id} className={cn("h-11", erro && "border-destructive")} value={valor} aria-invalid={erro ? true : undefined} aria-describedby={erro ? `${id}-erro` : undefined}
        options={[
          { value: "", label: t("ativos.campos.subtipoNenhum") },
          ...visiveis.map((s) => {
            const nome = lingua === "en" && s.rotuloEn ? s.rotuloEn : s.rotuloPt;
            return { value: s.id, label: s.ativo ? nome : t("ativos.campos.subtipoDesativado", { nome }) };
          }),
        ]}
        onValueChange={aoMudar}
      />
    </Envolvente>
  );
}
