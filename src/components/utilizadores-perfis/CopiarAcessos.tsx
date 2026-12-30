// «Copiar acessos de»: ao criar um utilizador, escolhe-se outro e os vínculos ficam iguais aos dele (o que se pode atribuir).
import { useMemo, useState } from "react";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FOCO } from "@/components/negocio-metas/estilos";
import { AJUDA_CAMPO, RotuloCampo } from "./CampoForm";
import type { Editor } from "./logica";
import { copiarVinculos } from "./regrasVinculos";
import type { Organizacao, Role, Utilizador, Vinculo } from "./tipos";

interface CopiarAcessosProps {
  id: string;
  utilizadores: Utilizador[];
  roles: Role[];
  organizacoes: Organizacao[];
  editor: Editor;
  aoCopiar: (vinculos: Vinculo[]) => void;
}

export function CopiarAcessos({ id, utilizadores, roles, organizacoes, editor, aoCopiar }: CopiarAcessosProps) {
  const { t } = useTranslation();
  const [escolhido, setEscolhido] = useState("");
  // só quem tem algum acesso que se possa dar
  const opcoes = useMemo(
    () => utilizadores
      .map((u) => ({ u, ...copiarVinculos(u.vinculos, roles, organizacoes, editor) }))
      .filter((o) => o.u.ativo && o.vinculos.length > 0)
      .sort((a, b) => a.u.nome.localeCompare(b.u.nome, "pt")),
    [utilizadores, roles, organizacoes, editor],
  );
  if (opcoes.length === 0) return null;
  const atual = opcoes.find((o) => o.u.id === escolhido);
  const nomes = atual?.deFora.map((x) => organizacoes.find((o) => o.id === x)?.nome).filter(Boolean) ?? [];
  return (
    <div className="space-y-1.5">
      <RotuloCampo para={`${id}-copiar`} texto={t("usersProfiles.form.links.copy")} />
      <Select value={escolhido} onValueChange={(v) => { setEscolhido(v); const o = opcoes.find((x) => x.u.id === v); if (o) aoCopiar(o.vinculos); }}>
        <SelectTrigger id={`${id}-copiar`} className={cn("min-h-11", FOCO)}><SelectValue placeholder={t("usersProfiles.form.links.copy.placeholder")} /></SelectTrigger>
        <SelectContent>
          {opcoes.map(({ u }) => <SelectItem key={u.id} value={u.id} className="min-h-11">{u.nome} · {u.email}</SelectItem>)}
        </SelectContent>
      </Select>
      {atual && atual.deFora.length > 0 && (
        <p role="status" className={AJUDA_CAMPO}>{t("usersProfiles.form.links.copy.leftOut", { n: atual.deFora.length })}{nomes.length > 0 && ` (${nomes.join(", ")})`}</p>
      )}
    </div>
  );
}
