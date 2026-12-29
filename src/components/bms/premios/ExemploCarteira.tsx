// O exemplo que só quem gere vê: a carteira de um técnico inventado. Pode-se carregar em tudo, que nada fica gravado.
import { useMemo, useState } from "react";
import { Eye } from "lucide-react";
import { cn } from "@/lib/utils";
import { hojeLisboa } from "../tarefas/regrasTarefas";
import { CARTAO, TOM } from "../pecas";
import { Carteira } from "./Carteira";
import { PCT_EXEMPLO, exemploPremios, indicacaoDeExemplo } from "./exemploPremios";
import { percentagem, type Indicacao, type RegrasPremios } from "./regrasPremios";

export function ExemploCarteira({ regras }: { regras: RegrasPremios }) {
  const base = useMemo(() => exemploPremios(regras), [regras]), [novas, setNovas] = useState<Indicacao[]>([]);
  return (
    <div className="space-y-6">
      <div role="note" className={cn(CARTAO, "bms-entra flex items-center gap-4 p-5")}>
        <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM.lilas)}><Eye className="h-6 w-6" aria-hidden="true" /></span>
        <p className="min-w-0 text-[15px]"><b className="block text-lg leading-tight">É assim que o Carlos, técnico da BM24, vê a carteira</b>Tudo inventado, com as tuas regras. Experimenta à vontade: nada fica gravado.{regras.cliente_pct == null ? ` Como falta a percentagem por cliente, aqui são ${percentagem(PCT_EXEMPLO)}.` : ""}</p>
      </div>
      <Carteira dados={{ ...base, indicacoes: [...novas, ...base.indicacoes] }} experimentar={(d) => setNovas((a) => [indicacaoDeExemplo(`n${a.length}`, d, base.regras, hojeLisboa()), ...a])} />
    </div>
  );
}
