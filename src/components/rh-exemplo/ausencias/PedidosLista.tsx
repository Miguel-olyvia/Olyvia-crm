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
import { useIsMobile } from "@/hooks/use-mobile";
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
  // Telemovel (< 768 px): um cartao por pedido em vez da tabela. Os mesmos dados e o mesmo «Abrir».
  const movel = useIsMobile();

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
      {movel ? (
        <ul className="space-y-2.5">
          {pedidos.map((pedido) => (
            <li key={pedido.id} className="space-y-2.5 rounded-2xl cartao p-4" data-testid={`pedido-cartao-${pedido.id}`}>
              {nomePorPessoaId && (
                <p className="flex items-center gap-2.5 font-semibold">
                  <AvatarRh
                    id={pedido.pessoa_id}
                    iniciais={iniciaisDoNome(nomePorPessoaId.get(pedido.pessoa_id) ?? "—")}
                    className="size-8 rounded-full text-[11px]"
                  />
                  <span className="min-w-0 break-words">{nomePorPessoaId.get(pedido.pessoa_id) ?? "—"}</span>
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div id={`pedido-cartao-${pedido.id}-tipo`} className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <TipoEtiqueta
                    tipo={tiposPorId.get(pedido.tipo_id) ?? null}
                    nomeAlternativo={t("hr.ausencias.tipoDesconhecido")}
                  />
                  {pedido.substitui_pedido_id && (
                    <PilulaRh tom="contorno">
                      {t("hr.ausencias.lista.etiquetaAlteracao")}
                    </PilulaRh>
                  )}
                </div>
                <PilulaRh tom={TOM[pedido.estado]}>
                  {t(`hr.ausencias.estado.${pedido.estado}`)}
                </PilulaRh>
              </div>
              <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 text-sm">
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{t("hr.ausencias.lista.datas")}</dt>
                  <dd id={`pedido-cartao-${pedido.id}-datas`} className="text-[13px] tabular-nums">
                    {pedido.data_inicio === pedido.data_fim
                      ? pedido.data_inicio
                      : `${pedido.data_inicio} → ${pedido.data_fim}`}
                  </dd>
                </div>
                <div className="text-right">
                  <dt className="text-xs text-muted-foreground">{t("hr.ausencias.lista.dias")}</dt>
                  <dd className="font-semibold tabular-nums">{formatarDias(Number(pedido.dias_solicitados))}</dd>
                </div>
              </dl>
              <Button
                variant="outline"
                className={cn("min-h-11 w-full", BOTAO_CONTORNO)}
                // Varios «Abrir» na lista: o leitor de ecra ouve tambem o tipo e as datas deste cartao.
                aria-describedby={`pedido-cartao-${pedido.id}-tipo pedido-cartao-${pedido.id}-datas`}
                onClick={() => onAbrir(pedido.id)}
              >
                {t("hr.ausencias.lista.abrir")}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
      <div className={cn("overflow-x-auto rounded-2xl cartao", TABELA_RH)}>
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
      )}
    </>
  );
}
