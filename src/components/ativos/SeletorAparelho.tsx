/**
 * O aparelho de uma linha (P5): um telemóvel ativo da organização, ou nenhum. Só se lê com `ativos.view` (a base não dá a lista a quem não a tem, e recusa escolher um
 * aparelho sem ela). Uma lista nativa, que se pesquisa a escrever e funciona bem no telemóvel. Se a linha já tem um aparelho que a lista não traz (desativado entretanto,
 * ou a lista ainda não chegou), esse fica lá, para a ligação não se perder ao gravar. A lista pode estar a carregar ou ter falhado: em cada caso o campo di-lo.
 */
import { Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { NativeSelect } from "@/components/ui/native-select";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";

/** O estado da lista de aparelhos: lida, a carregar, ou falhada. */
export type EstadoAparelhos = "ok" | "carregar" | "falhou";

export interface AparelhoOpcao {
  id: string;
  codigo: string | null;
  nome: string;
}

interface Props {
  id: string;
  /** O id do aparelho escolhido (vazio = nenhum). */
  valor: string;
  aoMudar: (id: string) => void;
  aparelhos: readonly AparelhoOpcao[];
  /** O aparelho com que a linha abriu, se já tinha um: fica na lista mesmo que a base já não o ofereça. */
  atual?: AparelhoOpcao | null;
  erro: string | null;
  estado?: EstadoAparelhos;
  /** O texto da etiqueta, se não for «Aparelho». */
  rotulo?: string;
}

const CHAVE_ESTADO: Record<Exclude<EstadoAparelhos, "ok">, string> = {
  carregar: "ativos.lin.aparelhosACarregar",
  falhou: "ativos.lin.aparelhosErro",
};

const rotuloDoAparelho = (a: AparelhoOpcao): string => (a.codigo ? `${a.codigo} · ${a.nome}` : a.nome);

export function SeletorAparelho({ id, valor, aoMudar, aparelhos, atual, erro, estado = "ok", rotulo }: Props) {
  const { t } = useTranslation();
  const opcoes = [{ value: "", label: t("ativos.lin.aparelhoNenhum") }, ...aparelhos.map((a) => ({ value: a.id, label: rotuloDoAparelho(a) }))];
  if (atual && !aparelhos.some((a) => a.id === atual.id)) opcoes.push({ value: atual.id, label: rotuloDoAparelho(atual) });
  const idEstado = `${id}-estado`;
  return (
    <Envolvente id={id} label={rotulo ?? t("ativos.lin.campo.aparelho")} erro={erro}>
      <NativeSelect
        id={id} value={valor} options={opcoes} onValueChange={aoMudar} aria-invalid={erro ? true : undefined} aria-busy={estado === "carregar" ? true : undefined}
        aria-describedby={descricaoDoCampo(id, { erro, descritoPor: estado === "ok" ? undefined : idEstado })} className={cn("min-h-11", erro && "border-destructive", FOCO)}
      />
      {estado !== "ok" && (
        <p id={idEstado} role={estado === "falhou" ? "alert" : "status"} className={cn("text-xs", estado === "falhou" ? "text-destructive" : "text-muted-foreground")}>
          {t(CHAVE_ESTADO[estado])}
        </p>
      )}
    </Envolvente>
  );
}
