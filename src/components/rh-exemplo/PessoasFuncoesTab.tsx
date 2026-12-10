/**
 * O separador Funcoes: o catalogo de CARGOS de RH (onde se gerem, com quantas
 * pessoas tem cada um), e um atalho para os GRUPOS DE PERMISSOES -- que sao
 * outra coisa.
 *
 * DOIS CONCEITOS QUE NAO SE MISTURAM
 * ----------------------------------
 * "Cargo" e o que a pessoa faz (`pessoas.cargo_id` -> `hr_cargos`, e o vinculo
 * laboral em `pessoas_vinculos`). "Papel" e o que a pessoa pode ver na
 * aplicacao (`anew_roles`, editado em `/roles` por `rpc_create_role` e
 * companhia).
 *
 * Por isso este separador NAO embute o ecra de Papeis: (a) sao conceitos
 * diferentes e junta-los faz confundir permissao com cargo; (b) esse ecra e
 * monolitico, com o catalogo de permissoes por categorias no proprio ficheiro,
 * e nao ha componente extraivel sem um refactor grande; (c) esta protegido por
 * `roles.view` -- embuti-lo aqui daria, a quem so tem permissao de RH, a
 * superficie de edicao das permissoes do sistema.
 *
 * O atalho para `/roles` so aparece a quem tem `roles.view`.
 *
 * Os cargos geriam-se noutro ecra (`/rh/cargos`); essa rota agora redirecciona
 * para aqui. Ver `CargosGestao` para as contagens e as permissoes.
 */
import { useNavigate } from "react-router-dom";
import { CARTAO, ENTRADA } from "@/components/rh-exemplo/visual/estilos";
import { PilulaRh } from "@/components/rh-exemplo/visual/PilulaRh";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ShieldCheck } from "lucide-react";
import { CargosGestao } from "@/components/rh-exemplo/CargosGestao";
import { usePermissions } from "@/components/rh-exemplo/hooks/usePermissions";
import { useTranslation } from "@/hooks/useTranslation";
import type { PessoaListItem } from "@/components/rh-exemplo/tipos";

interface PessoasFuncoesTabProps {
  pessoas: PessoaListItem[];
  loading: boolean;
}

export function PessoasFuncoesTab({ pessoas, loading }: PessoasFuncoesTabProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { hasPermission } = usePermissions();
  const podeVerPapeis = hasPermission("roles.view");

  return (
    <div className="space-y-4">
      <CargosGestao pessoas={pessoas} loading={loading} />

      <Card className={cn(CARTAO, ENTRADA)}>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base font-bold">
            <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-[10px] bg-primary/10 text-primary dark:bg-primary/20 dark:text-violet-300">
              <ShieldCheck className="h-4 w-4" />
            </span>
            {t("hr.funcoes.papeisTitulo")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("hr.funcoes.papeisExplicacao")}</p>
          {podeVerPapeis ? (
            <Button variant="outline" size="sm" className="min-h-9 rounded-[10px] hover:border-primary/40" onClick={() => navigate("/roles")}>
              {t("hr.funcoes.gerirEmPapeis")}
            </Button>
          ) : (
            <PilulaRh tom="neutro">
              {t("hr.semAcesso")}
            </PilulaRh>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
