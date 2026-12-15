// As ausências da pessoa, lidas UMA vez para a ficha 360°: o saldo de férias do cabeçalho, o cartão «Ausências» da Visão geral
// e os acontecimentos da aba «Carreira» usam a mesma leitura (`useAusenciasDaPessoa`, sete consultas sem cache partilhada), em
// vez de cada um ler a sua. Só a aba «Ausências» mantém a sua própria leitura (é onde se pede, aprova ou ajusta).
// Só se lê com a mesma regra do resumo de ausências da ficha (`ctx.podeVerAusenciasResumo`); sem ela o valor é `null` e nada
// aparece. Relê-se só depois de uma escrita nas ausências desta pessoa (o aviso de `escritasAusencias`), para o saldo do
// cabeçalho não ficar atrás; mudar de aba não relê nada.
//
// O leitor é um irmão dos filhos (e não um invólucro): ligar ou desligar a leitura nunca remonta o conteúdo da ficha.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ouvirEscritasAusencias } from "@/components/rh-exemplo/hooks/escritasAusencias";
import { useAusenciasDaPessoa } from "@/components/rh-exemplo/hooks/useAusenciasDaPessoa";
import { useAusenciasTipos } from "@/components/rh-exemplo/hooks/useAusenciasTipos";
import { ContextoAusenciasDaFicha as Contexto, type AusenciasDaFicha } from "./ausenciasDaFichaContexto";

interface LeitorProps {
  pessoaId: string;
  aoLer: (valor: AusenciasDaFicha) => void;
}

function Leitor({ pessoaId, aoLer }: LeitorProps) {
  const dados = useAusenciasDaPessoa(pessoaId);
  const tipos = useAusenciasTipos();
  const { pedidos, saldos, direitos, saldosRecusados, loading, recarregar } = dados;
  const { porId: tiposPorId, loading: tiposLoading } = tipos;
  useEffect(() => {
    aoLer({ pedidos, saldos, direitos, saldosRecusados, loading, tiposPorId, tiposLoading });
  }, [aoLer, pedidos, saldos, direitos, saldosRecusados, loading, tiposPorId, tiposLoading]);

  const reler = useRef(recarregar);
  reler.current = recarregar;
  useEffect(() => ouvirEscritasAusencias(pessoaId, () => void reler.current()), [pessoaId]);
  return null;
}

interface Props {
  pessoaId: string;
  /** A regra do resumo de ausências da ficha (`ctx.podeVerAusenciasResumo`). Sem ela não se lê nada. */
  ativo: boolean;
  children: ReactNode;
}

export function AusenciasDaFichaProvider({ pessoaId, ativo, children }: Props) {
  const [valor, setValor] = useState<AusenciasDaFicha | null>(null);
  return (
    <Contexto.Provider value={ativo ? valor : null}>
      {ativo && <Leitor pessoaId={pessoaId} aoLer={setValor} />}
      {children}
    </Contexto.Provider>
  );
}
