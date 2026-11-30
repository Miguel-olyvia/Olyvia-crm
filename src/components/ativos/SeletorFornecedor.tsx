/**
 * O fornecedor de um ativo (P3): um dos fornecedores ativos da organização (só o id e o nome vêm da base), ou nenhum. Uma lista nativa, que se
 * pesquisa a escrever e funciona bem no telemóvel. Se o ativo já tem um fornecedor que a lista não traz (apagado no Compras, ou a lista ainda não
 * chegou), esse fica lá, para a ligação não se perder ao gravar. A lista pode estar a carregar, ter falhado ou vir vazia por falta de permissão
 * (sem suppliers.view nem ativos.edit): em cada caso o campo diz-o, num texto ligado a ele.
 */
import { Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { NativeSelect } from "@/components/ui/native-select";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";

/** O estado da lista de fornecedores: lida, a carregar, falhada, ou vazia por falta de permissão. */
export type EstadoFornecedores = "ok" | "carregar" | "falhou" | "semPermissao" | "semLista";

interface Props {
  id: string;
  /** O id do fornecedor escolhido (vazio = nenhum). */
  valor: string;
  aoMudar: (id: string) => void;
  fornecedores: readonly { id: string; nome: string }[];
  /** O fornecedor com que o ativo abriu, se já tinha um: fica na lista mesmo que a base já não o ofereça. */
  atual?: { id: string; nome: string | null; apagado: boolean } | null;
  erro: string | null;
  /** O estado da leitura da lista (lida por omissão). */
  estado?: EstadoFornecedores;
  /** O texto da etiqueta, se não for «Fornecedor» (o revendedor de uma licença usa o mesmo seletor). */
  rotulo?: string;
}

const CHAVE_ESTADO: Record<Exclude<EstadoFornecedores, "ok">, string> = {
  carregar: "ativos.ficha.fornecedoresACarregar",
  falhou: "ativos.ficha.fornecedoresErro",
  semPermissao: "ativos.ficha.fornecedoresSemPermissao",
  /** Pode ver fornecedores, mas a lista vem do património e pede `ativos.view`: o fornecedor que a licença já tem fica como está. */
  semLista: "ativos.lic.fornecedoresSemLista",
};

export function SeletorFornecedor({ id, valor, aoMudar, fornecedores, atual, erro, estado = "ok", rotulo }: Props) {
  const { t } = useTranslation();
  const opcoes = [{ value: "", label: t("ativos.ficha.fornecedorNenhum") }, ...fornecedores.map((f) => ({ value: f.id, label: f.nome }))];
  if (atual && !fornecedores.some((f) => f.id === atual.id)) {
    const nome = atual.nome ?? atual.id;
    opcoes.push({ value: atual.id, label: atual.apagado ? t("ativos.ficha.fornecedorApagado", { nome }) : nome });
  }
  const idEstado = `${id}-estado`;
  return (
    <Envolvente id={id} label={rotulo ?? t("ativos.ficha.fornecedor")} erro={erro}>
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
