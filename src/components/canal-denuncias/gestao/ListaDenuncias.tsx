// A lista compacta (~45 px por linha). Clicar na linha, ou usar o código com o teclado, abre o painel da denúncia.
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useTranslation } from "@/hooks/useTranslation";
import { EstadoChip, OrigemChip, PrazoTexto } from "../comum/Etiquetas";
import { prazoAtual } from "../lib/prazos";
import type { Denuncia, Responsavel } from "../lib/tipos";
import { CARTAO } from "./aspeto";

interface ListaDenunciasProps {
  denuncias: readonly Denuncia[];
  hoje: string;
  /** Para escrever o nome do responsável de cada linha (a lista do canal). */
  responsaveis: readonly Responsavel[];
  onAbrir: (id: string) => void;
}

const COLUNAS = ["codigo", "tipo", "resumo", "origem", "estado", "prazo", "responsavel"] as const;

export function ListaDenuncias({ denuncias, hoje, responsaveis, onAbrir }: ListaDenunciasProps) {
  const { t } = useTranslation();
  const nomeDoResponsavel = (id: string | null): string | null => responsaveis.find((r) => r.id === id)?.nome ?? null;
  if (denuncias.length === 0) {
    return <p role="status" className="rounded-[20px] border border-dashed border-primary/25 bg-card/70 p-8 text-center text-sm text-muted-foreground dark:border-primary/30">{t("cd.lista.vazia")}</p>;
  }
  return (
    <div className={`overflow-x-auto ${CARTAO} [&_thead_tr]:bg-primary/[0.035] dark:[&_thead_tr]:bg-primary/10 [&_tbody_tr:hover]:bg-primary/[0.05] dark:[&_tbody_tr:hover]:bg-primary/10`}>
      <Table aria-label={t("cd.lista.titulo")}>
        <TableHeader>
          <TableRow>
            {COLUNAS.map((c) => <TableHead key={c} className="h-11 whitespace-nowrap text-xs font-bold tracking-[0.02em]">{t(`cd.coluna.${c}`)}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {denuncias.map((d) => (
            <TableRow key={d.id} className="h-[45px] cursor-pointer" onClick={() => onAbrir(d.id)}>
              <TableCell className="py-0">
                <button
                  type="button"
                  className={`h-11 whitespace-nowrap rounded-sm px-1 font-mono text-sm font-semibold text-violet-700 underline-offset-2 hover:underline dark:text-violet-300 ${FOCO}`}
                  onClick={(e) => { e.stopPropagation(); onAbrir(d.id); }}
                  aria-label={t("cd.lista.abrir", { codigo: d.codigo })}
                >
                  {d.codigo}
                </button>
              </TableCell>
              <TableCell className="whitespace-nowrap py-0 text-sm">{t(`cd.tipo.${d.tipo}`)}</TableCell>
              <TableCell className="max-w-[20rem] truncate py-0 text-sm" title={d.resumo}>{d.resumo}</TableCell>
              <TableCell className="py-0"><OrigemChip anonima={d.anonima} /></TableCell>
              <TableCell className="py-0"><EstadoChip estado={d.estado} /></TableCell>
              <TableCell className="whitespace-nowrap py-0 text-sm"><PrazoTexto prazo={prazoAtual(d, hoje)} /></TableCell>
              <TableCell className="whitespace-nowrap py-0 text-sm">{nomeDoResponsavel(d.responsavelId) ?? <span className="text-muted-foreground">{t("cd.semResponsavel")}</span>}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
