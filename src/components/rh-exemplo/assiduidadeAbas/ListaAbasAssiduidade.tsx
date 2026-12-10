// A barra de abas sublinhadas da assiduidade, com contador só onde há coisas por tratar. Setas, Home e End vêm do Radix.
// `emPilula` (só aspeto, «O meu ponto»): as mesmas abas, com os mesmos nomes, contadores e textos para o leitor de ecrã, nos
// separadores em pílula do RH (`visual/SeparadoresRh`) em vez das abas sublinhadas.
import { Aba, ListaAbas } from "@/components/ficha-comum/AbasSublinhadas";
import { ListaSeparadoresRh, SeparadorRh } from "@/components/rh-exemplo/visual/SeparadoresRh";
import { useTranslation } from "@/hooks/useTranslation";
import { CHAVE_ROTULO, type AbaAssiduidade } from "./abas";
import type { ContadoresAssiduidade } from "./useContadoresAssiduidade";

interface Props {
  visiveis: readonly AbaAssiduidade[];
  contadores: ContadoresAssiduidade;
  /** Só aspeto: separadores em pílula (a minha área) em vez de abas sublinhadas (a ficha). */
  emPilula?: boolean;
}

export function ListaAbasAssiduidade({ visiveis, contadores, emPilula = false }: Props) {
  const { t } = useTranslation();
  const numero: Partial<Record<AbaAssiduidade, number>> = {
    ...(contadores.horasExtra > 0 ? { "horas-extra": contadores.horasExtra } : {}),
    ...(contadores.justificacoes > 0 ? { justificacoes: contadores.justificacoes } : {}),
  };
  const leitor: Partial<Record<AbaAssiduidade, string>> = {
    "horas-extra": t("rhAbas.ass.contadorHorasExtra", { n: numero["horas-extra"] ?? 0 }),
    justificacoes: t("rhAbas.ass.contadorJustificacoes", { n: numero.justificacoes ?? 0 }),
  };
  if (emPilula) {
    return (
      <ListaSeparadoresRh aria-label={t("rhAbas.ass.label")}>
        {visiveis.map((aba) => (
          <SeparadorRh key={aba} value={aba} rotulo={t(CHAVE_ROTULO[aba])} contador={numero[aba]} contadorLeitor={leitor[aba]} />
        ))}
      </ListaSeparadoresRh>
    );
  }
  return (
    <ListaAbas aria-label={t("rhAbas.ass.label")}>
      {visiveis.map((aba) => (
        <Aba key={aba} value={aba} rotulo={t(CHAVE_ROTULO[aba])} contador={numero[aba]} contadorLeitor={leitor[aba]} />
      ))}
    </ListaAbas>
  );
}
