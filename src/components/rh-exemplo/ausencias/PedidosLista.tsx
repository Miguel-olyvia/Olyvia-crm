/**
 * A lista de pedidos -- a mesma tabela na fila de quem decide, no historico e
 * na ficha da pessoa.
 *
 * O QUE A LINHA DIZ SEM SE ABRIR
 * ------------------------------
 * Quem, que tipo, que datas, quantos dias, EM QUE PASSO esta, e ha quanto
 * tempo espera. O passo escreve-se por extenso ("a aguardar a chefia"), nunca
 * por um codigo de estado -- e a resposta directa ao pedido de tornar os dois
 * passos legiveis.
 *
 * Os dias mostrados sao `dias_solicitados`, que a base GRAVOU no momento do
 * pedido. Nao se recalcula aqui: o calendario de hoje pode ja nao ser o de
 * entao, e o numero que conta e o que ficou gravado.
 */
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { TipoEtiqueta } from "@/components/rh-exemplo/ausencias/TipoEtiqueta";
import { iniciaisDoNome } from "@/components/rh-exemplo/lib/anexosAdmissao";
import { AvatarRh } from "@/components/rh-exemplo/visual/AvatarRh";
import { BOTAO_CONTORNO, TABELA_RH } from "@/components/rh-exemplo/visual/estilos";
import { PilulaRh, type TomPilula } from "@/components/rh-exemplo/visual/PilulaRh";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/hooks/useTranslation";
import { formatarDias } from "@/components/rh-exemplo/lib/ausencias";
import type { AusenciaPedido, AusenciaTipo, EstadoPedido } from "@/components/rh-exemplo/tiposAusencias";

/** O tom da pilula de cada estado (so aspeto: o texto do estado e sempre o mesmo). */
const TOM: Record<EstadoPedido, TomPilula> = {
  pendente_chefia: "aviso",
  pendente_rh: "aviso",
  aprovado: "sucesso",
  recusado: "perigo",
  cancelado: "neutro",
};

interface PedidosListaProps {
  pedidos: AusenciaPedido[];
  tiposPorId: Map<string, AusenciaTipo>;
  /** Sem isto a coluna da pessoa nao se mostra (ficha de uma so pessoa). */
  nomePorPessoaId?: Map<string, string>;
  vazioTexto: string;
  onAbrir: (pedidoId: string) => void;
}

export function PedidosLista({
  pedidos,
  tiposPorId,
  nomePorPessoaId,
  vazioTexto,
  onAbrir,
}: PedidosListaProps) {
  const { t } = useTranslation();

  if (pedidos.length === 0) {
    return (
      <p className="rounded-2xl bg-primary/[0.04] px-4 py-8 text-center text-sm text-muted-foreground dark:bg-primary/10">{vazioTexto}</p>
    );
  }

  return (
    <>
      <p aria-live="polite" className="sr-only">
        {t("hr.ausencias.lista.contagem", { total: pedidos.length })}
      </p>
      <div className={cn("overflow-x-auto rounded-2xl border border-border", TABELA_RH)}>
        <Table>
          <TableHeader>
            <TableRow>
              {nomePorPessoaId && <TableHead>{t("hr.ausencias.lista.pessoa")}</TableHead>}
              <TableHead>{t("hr.ausencias.lista.tipo")}</TableHead>
              <TableHead>{t("hr.ausencias.lista.datas")}</TableHead>
              <TableHead className="text-right">{t("hr.ausencias.lista.dias")}</TableHead>
              <TableHead>{t("hr.ausencias.lista.estado")}</TableHead>
              <TableHead className="w-0" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {pedidos.map((pedido) => (
              <TableRow key={pedido.id}>
                {nomePorPessoaId && (
                  <TableCell className="font-semibold">
                    <span className="flex items-center gap-2.5">
                      <AvatarRh
                        id={pedido.pessoa_id}
                        iniciais={iniciaisDoNome(nomePorPessoaId.get(pedido.pessoa_id) ?? "—")}
                        className="size-8 rounded-full text-[11px]"
                      />
                      <span>{nomePorPessoaId.get(pedido.pessoa_id) ?? "—"}</span>
                    </span>
                  </TableCell>
                )}
                <TableCell>
                  <div className="flex items-center gap-1.5">
                    <TipoEtiqueta
                      tipo={tiposPorId.get(pedido.tipo_id) ?? null}
                      nomeAlternativo={t("hr.ausencias.tipoDesconhecido")}
                    />
                    {/* Sem esta marca, uma alteracao de dias e o pedido
                        original que ela substitui ficam como duas linhas
                        quase iguais na mesma lista, e nao se distinguem. */}
                    {pedido.substitui_pedido_id && (
                      <PilulaRh tom="contorno">
                        {t("hr.ausencias.lista.etiquetaAlteracao")}
                      </PilulaRh>
                    )}
                  </div>
                </TableCell>
                <TableCell className="whitespace-nowrap text-[13px] tabular-nums">
                  {pedido.data_inicio === pedido.data_fim
                    ? pedido.data_inicio
                    : `${pedido.data_inicio} → ${pedido.data_fim}`}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatarDias(Number(pedido.dias_solicitados))}
                </TableCell>
                <TableCell>
                  <PilulaRh tom={TOM[pedido.estado]}>
                    {t(`hr.ausencias.estado.${pedido.estado}`)}
                  </PilulaRh>
                </TableCell>
                <TableCell>
                  <Button size="sm" variant="outline" className={cn("min-h-9", BOTAO_CONTORNO)} onClick={() => onAbrir(pedido.id)}>
                    {t("hr.ausencias.lista.abrir")}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
