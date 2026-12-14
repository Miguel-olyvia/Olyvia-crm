/**
 * Uma linha compacta (cerca de 45 px) do módulo «Custos»: avatar, nome (o botão que abre a ficha no separador Custo, com
 * alvo de 44 px sem aumentar a linha), cargo, centro e filial, e os valores do mês. A linha toda também abre ao clicar; o
 * botão do nome serve o teclado e o leitor de ecrã. A composição abre numa segunda linha, por um botão próprio.
 */
import { ChevronDown, ChevronRight } from "lucide-react";
import { TableCell, TableRow } from "@/components/ui/table";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { iniciaisDoNome } from "@/components/rh-exemplo/lib/anexosAdmissao";
import { AvatarRh } from "@/components/rh-exemplo/visual/AvatarRh";
import type { LinhaCusto } from "@/components/rh-exemplo/lib/custoOrganizacao";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { BarraComposicao } from "@/components/rh-exemplo/custo/BarraComposicao";
import { chaveRazaoSemValor, euros } from "@/components/rh-exemplo/custo/formato";
import { ItensDoMes } from "./ItensDoMes";

const CELULA = "px-3 py-1 align-middle text-sm";
const NUMERO = `${CELULA} text-right tabular-nums`;

interface Props {
  linha: LinhaCusto;
  expandida: boolean;
  aoAbrir: (id: string) => void;
  aoAlternar: (id: string) => void;
  /** A tabela mostra a coluna «Comissão» (alguém tem comissão no mês). */
  comComissao?: boolean;
}

/** A comissão que entrou no total e, por baixo, o estado (a «não confirmada no fecho» mostra 0 € e di-lo). */
function Comissao({ linha }: { linha: LinhaCusto }) {
  const { t } = useTranslation();
  if (!linha.comissao) return <>{euros(0, "—")}</>;
  return (
    <>
      {euros(linha.comissaoMes ?? 0, "—")}
      <span className="block text-xs leading-4 text-muted-foreground">{t(`rhCustos.comissao.estado.${linha.comissao.estado}`)}</span>
    </>
  );
}

function Equipamentos({ linha }: { linha: LinhaCusto }) {
  const { t } = useTranslation();
  return (
    <>
      {euros(linha.equipamentosMes, "—")}
      <span className="block text-xs leading-4 text-muted-foreground">{t("rhCustos.nEquipamentos", { n: linha.nEquipamentos })}</span>
    </>
  );
}

function CelulaPessoa({ linha, aoAbrir }: { linha: LinhaCusto; aoAbrir: (id: string) => void }) {
  const { t } = useTranslation();
  return (
    <TableCell className={CELULA}>
      <span className="flex items-center gap-2.5">
        <AvatarRh id={linha.pessoaId} iniciais={iniciaisDoNome(linha.nome)} className="size-9 rounded-full text-xs" />
        <span className="flex min-w-0 flex-col">
          <button
            type="button" aria-label={t("rhCustos.abrirFicha", { nome: linha.nome })}
            onClick={(e) => { e.stopPropagation(); aoAbrir(linha.pessoaId); }}
            className={cn("relative w-fit rounded-sm text-left text-sm font-bold leading-5 text-foreground hover:text-violet-700 hover:underline dark:hover:text-violet-300 after:absolute after:-inset-x-1 after:-inset-y-3 after:content-['']", FOCO)}
          >
            {linha.nome}
          </button>
          <span className="text-xs leading-4 text-muted-foreground">{linha.cargo ?? t("rhCustos.semValor")}</span>
        </span>
      </span>
    </TableCell>
  );
}

interface CelulaComposicaoProps {
  linha: LinhaCusto;
  expandida: boolean;
  idDetalhe: string;
  aoAlternar: (id: string) => void;
}

function CelulaComposicao({ linha, expandida, idDetalhe, aoAlternar }: CelulaComposicaoProps) {
  const { t } = useTranslation();
  const Seta = expandida ? ChevronDown : ChevronRight;
  return (
    <TableCell className={CELULA}>
      <button
        type="button" aria-expanded={expandida} aria-controls={idDetalhe}
        aria-label={t(expandida ? "rhCustos.comp.esconder" : "rhCustos.comp.ver", { nome: linha.nome })}
        onClick={(e) => { e.stopPropagation(); aoAlternar(linha.pessoaId); }}
        className={cn("relative flex w-full min-w-28 items-center gap-1.5 rounded-sm text-left after:absolute after:-inset-x-1 after:-inset-y-3 after:content-['']", FOCO)}
      >
        <Seta aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1"><BarraComposicao partes={linha.composicao} variante="mini" titulo={linha.nome} /></span>
      </button>
    </TableCell>
  );
}

export function LinhaTabelaCusto({ linha, expandida, aoAbrir, aoAlternar, comComissao = false }: Props) {
  const { t } = useTranslation();
  const sem = t("rhCustos.semValor");
  const eur = (v: number | null) => euros(v, sem);
  const idDetalhe = `rhCustos-comp-${linha.pessoaId}`;
  return (
    <>
      <TableRow data-pessoa-id={linha.pessoaId} className="cursor-pointer" onClick={() => aoAbrir(linha.pessoaId)}>
        <CelulaPessoa linha={linha} aoAbrir={aoAbrir} />
        <TableCell className={CELULA}>
          {linha.centro ?? sem}
          <span className="block text-xs leading-4 text-muted-foreground">{linha.filial ?? sem}</span>
        </TableCell>
        <TableCell className={NUMERO}>
          {eur(linha.retribuicao)}
          {linha.estimadoPeloCargo && <span className="block text-xs leading-4 text-amber-800 dark:text-amber-300">{t("rhCustoEstimativa.estimado")}</span>}
          {linha.retribuicao === null && linha.razaoSemValor && <span className="block text-xs leading-4 text-amber-800 dark:text-amber-300">{t(chaveRazaoSemValor(linha.razaoSemValor))}</span>}
          {linha.semValoresGravados && <span className="block text-xs leading-4 text-amber-800 dark:text-amber-300">{t("rhCustoFecho.semValores")}</span>}
        </TableCell>
        <TableCell className={NUMERO}>{eur(linha.retribuicao === null ? null : linha.encargos)}</TableCell>
        <TableCell className={NUMERO}>{eur(linha.avulsosMes)}</TableCell>
        {comComissao && <TableCell className={NUMERO}><Comissao linha={linha} /></TableCell>}
        <TableCell className={NUMERO}>{eur(linha.retribuicao === null ? null : linha.provisaoMes)}</TableCell>
        <TableCell className={NUMERO}><Equipamentos linha={linha} /></TableCell>
        <TableCell className={NUMERO}>{eur(linha.retribuicao === null ? null : linha.seguro)}</TableCell>
        <TableCell className={cn(NUMERO, "font-bold text-violet-700 dark:text-violet-300")}>{eur(linha.total)}</TableCell>
        <TableCell className={NUMERO}>{eur(linha.porHora)}</TableCell>
        <CelulaComposicao linha={linha} expandida={expandida} idDetalhe={idDetalhe} aoAlternar={aoAlternar} />
      </TableRow>
      {expandida && (
        <TableRow id={idDetalhe} className="bg-primary/[0.035] hover:bg-primary/[0.035] dark:bg-primary/10 dark:hover:bg-primary/10">
          <TableCell colSpan={comComissao ? 12 : 11} className="px-5 py-5">
            <p className="mb-3 text-base font-extrabold tracking-[-0.01em] text-violet-950 dark:text-violet-100">{t("rhCustos.comp.titulo", { nome: linha.nome })}</p>
            <BarraComposicao partes={linha.composicao} titulo={t("rhCustos.comp.titulo", { nome: linha.nome })} />
            <ItensDoMes pessoaId={linha.pessoaId} comissao={linha.comissao} />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
