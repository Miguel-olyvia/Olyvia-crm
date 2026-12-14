/**
 * Na linha aberta do módulo «Custos»: o que conta neste mês para a pessoa, item a item, com «Como conta» e o valor do mês, e a
 * comissão comercial com o detalhe por negócio (o mesmo da aba Custo da ficha).
 */
import { useMemo } from "react";
import { useCusto } from "@/components/rh-exemplo/dados/lojaCusto";
import { useAvulsosReais } from "@/components/rh-exemplo/custo/lancamentosCusto";
import { useEquipamentosCusto } from "@/components/rh-exemplo/hooks/useEquipamentosCusto";
import type { EquipamentoPessoa } from "@/components/rh-exemplo/lib/equipamentos";
import { itensDoMes } from "@/components/rh-exemplo/lib/custoItens";
import { useTranslation } from "@/hooks/useTranslation";
import { euros, nomeDoMes } from "@/components/rh-exemplo/custo/formato";
import { rotuloDoEquipamento } from "@/components/rh-exemplo/custo/rotuloConta";
import { DetalheComissao } from "@/components/rh-exemplo/custo/CustoComissao";
import type { ComissaoDaPessoa } from "@/components/rh-exemplo/custo/comissaoCusto";

const SEM_EQUIPAMENTOS: readonly EquipamentoPessoa[] = [];

export function ItensDoMes({ pessoaId, comissao }: { pessoaId: string; comissao?: ComissaoDaPessoa }) {
  const { t, language } = useTranslation();
  const mes = useCusto((e) => e.mes);
  // Os equipamentos da organizacao vem da base (a mesma consulta que o modulo ja fez: nao ha segundo pedido).
  const { equipamentos: daBase } = useEquipamentosCusto({ enabled: true });
  const equipamentos = daBase ?? SEM_EQUIPAMENTOS;
  // Os avulsos sao os lancamentos reais do periodo (da base), nao os do store de exemplo.
  const avulsosPorPessoa = useAvulsosReais();
  const avulsos = avulsosPorPessoa.get(pessoaId);
  const itens = useMemo(() => itensDoMes(pessoaId, equipamentos, avulsos ?? [], mes), [pessoaId, equipamentos, avulsos, mes]);
  const titulo = t("rhCustos.itens.titulo", { mes: nomeDoMes(mes, language) });
  return (
    <div className="mt-3">
      <p className="mb-2 text-xs font-bold text-muted-foreground">{titulo}</p>
      {itens.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("rhCustos.itens.vazio")}</p>
      ) : (
        <ul aria-label={titulo} className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border bg-card text-sm">
          {itens.map((i) => (
            <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-2.5">
              <span className="min-w-0">
                <span className="text-xs text-muted-foreground">{t(`rhCustos.itens.${i.tipo}`)}: </span>
                {i.descricao}
                <span className="block text-xs text-muted-foreground">{t("rhCustos.conta.titulo")}: {rotuloDoEquipamento(t, i, language)}</span>
              </span>
              <span className="tabular-nums font-bold">{euros(i.valorMes, "—")}</span>
            </li>
          ))}
        </ul>
      )}
      {comissao && <div className="mt-3 rounded-2xl border border-border bg-card px-4 py-3"><DetalheComissao comissao={comissao} /></div>}
    </div>
  );
}
