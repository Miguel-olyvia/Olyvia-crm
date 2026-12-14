// Uma linha compacta (cerca de 45 px) da lista de pessoas de RH, como a lista de Pessoas: avatar, nome (o botão que abre a
// ficha, com alvo de 44 px sem aumentar a linha), e-mail, cargo, centro, entrada e os selos de estado (acesso e contrato),
// sempre em texto. A linha toda também abre ao clicar; o botão do nome é só para teclado e leitor de ecrã.
import { TableCell, TableRow } from "@/components/ui/table";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { AvatarRh } from "@/components/rh-exemplo/visual/AvatarRh";
import { PilulaRh, type TomPilula } from "@/components/rh-exemplo/visual/PilulaRh";
import { EstadoAdmissaoDaPessoa } from "@/components/rh-exemplo/admissao/EstadoAdmissaoDaPessoa";
import { iniciaisDoNome } from "@/components/rh-exemplo/lib/anexosAdmissao";
import type { PessoaListItem } from "@/components/rh-exemplo/tipos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import type { EstadoAdmissao } from "@/components/rh-exemplo/hooks/aspectoSelosAdmissao";

interface LinhaPessoaRhProps {
  pessoa: PessoaListItem;
  /** O nome do centro de trabalho, já resolvido (ou `null`). */
  local: string | null;
  comContrato: boolean;
  aberta: boolean;
  aoAbrir: (id: string) => void;
  /** O estado do processo de admissão mais recente da pessoa (da lista real), ou `undefined` se não houver. */
  estadoAdmissao?: EstadoAdmissao;
}

const CELULA = "px-4 py-2.5 align-middle text-sm";

/** Só o aspeto de cada estado (o texto é o mesmo de sempre). */
// «Inativo»: a conta foi desativada em Utilizadores (a ligação à ficha continua); o mesmo tom apagado de «Sem conta».
const TOM_ACESSO: Record<PessoaListItem["estadoAcesso"], TomPilula> = { ativo: "primario", inativo: "neutro", convidado: "contorno", semConta: "neutro" };
const TOM_CONTRATO: Record<NonNullable<PessoaListItem["estado_contrato_derivado"]>, TomPilula> = {
  em_curso: "sucesso", por_iniciar: "info", suspenso: "aviso", terminado: "neutro", sem_contrato: "neutro",
};

function Vazio({ rotulo }: { rotulo: string }) {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{rotulo}</span>
    </>
  );
}

export function LinhaPessoaRh({ pessoa, local, comContrato, aberta, aoAbrir, estadoAdmissao }: LinhaPessoaRhProps) {
  const { t } = useTranslation();
  const vazio = <Vazio rotulo={t("rhForm.lista.semValor")} />;
  return (
    <TableRow
      data-pessoa-id={pessoa.id} data-state={aberta ? "selected" : undefined}
      className="cursor-pointer border-border/60 transition-colors hover:bg-muted/60 data-[state=selected]:bg-primary/[0.07] motion-reduce:transition-none"
      onClick={(e) => {
        e.currentTarget.querySelector<HTMLElement>("[data-linha-pessoa]")?.focus();
        aoAbrir(pessoa.id);
      }}
    >
      <TableCell className={CELULA}>
        <span className="flex items-center gap-3">
          <AvatarRh id={pessoa.id} iniciais={iniciaisDoNome(pessoa.nome_completo)} />
          <span className="flex min-w-0 flex-col gap-0.5">
            <button
              type="button" data-linha-pessoa={pessoa.id} aria-label={t("rhForm.lista.abrir", { nome: pessoa.nome_completo })}
              className={cn(
                "relative w-fit rounded-sm text-left text-sm font-semibold leading-5 text-foreground hover:underline",
                "after:absolute after:-inset-x-1 after:-inset-y-3 after:content-['']", // alvo táctil de 44 px sem aumentar a linha
                FOCO,
              )}
            >
              {pessoa.nome_completo}
            </button>
            {pessoa.email_trabalho && <span className="text-xs leading-4 text-muted-foreground">{pessoa.email_trabalho}</span>}
          </span>
        </span>
      </TableCell>
      <TableCell className={CELULA}>{pessoa.cargo ?? vazio}</TableCell>
      <TableCell className={CELULA}>{local ?? pessoa.local_trabalho ?? vazio}</TableCell>
      <TableCell className={cn(CELULA, "font-mono text-[13px] tabular-nums")}>{pessoa.data_admissao ?? vazio}</TableCell>
      <TableCell className={CELULA}>
        <span className="flex flex-wrap items-center gap-1.5">
          <PilulaRh tom={TOM_ACESSO[pessoa.estadoAcesso] ?? "neutro"}>
            {t(`hr.estadoAcesso.${pessoa.estadoAcesso}`)}
          </PilulaRh>
          <EstadoAdmissaoDaPessoa estado={estadoAdmissao} />
        </span>
      </TableCell>
      {comContrato && (
        <TableCell className={CELULA}>
          {pessoa.estado_contrato_derivado && (
            <PilulaRh tom={TOM_CONTRATO[pessoa.estado_contrato_derivado] ?? "neutro"}>
              {t(`hr.estadoContrato.${pessoa.estado_contrato_derivado}`)}
            </PilulaRh>
          )}
        </TableCell>
      )}
    </TableRow>
  );
}
