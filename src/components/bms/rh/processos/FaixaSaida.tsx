// No separador «Contratos»: diz logo que a pessoa vai sair, ou que o contrato já acabou, e leva ao registo da saída.
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { hojeEmLisboa } from "@/lib/hr/periodoFolha";
import type { PessoaVinculo } from "@/types/hr";
import { useConfigRh } from "../dadosRh";
import { dataPorExtenso } from "../regrasAvisos";

/** A empresa usa o registo de saídas (tem a configuração do RH)? Nas outras, o «Terminar» fica como era. Enquanto não se sabe, ou se a leitura falhou, conta que sim: o «Terminar» antigo saltava o processo. */
// eslint-disable-next-line react-refresh/only-export-components
export function useRegistoDeSaidas(): boolean {
  const c = useConfigRh();
  return c.existe || c.estado === "a_carregar" || c.estado === "erro";
}

export function FaixaSaida({ vinculos, aoAbrir }: { vinculos: readonly PessoaVinculo[]; aoAbrir?: () => void }) {
  const hoje = hojeEmLisboa();
  const atual = vinculos.find((v) => v.estado === "activo" || v.estado === "suspenso");
  const ultimo = [...vinculos].filter((v) => v.estado === "terminado" && v.data_fim).sort((a, b) => (b.data_fim ?? "").localeCompare(a.data_fim ?? ""))[0];
  const futuro = vinculos.some((v) => v.estado === "futuro");
  const vaiSair = atual?.fim_decisao === "terminar" && atual.data_fim ? atual.data_fim : null;
  const saiu = !atual && !futuro && ultimo?.data_fim ? ultimo.data_fim : null;
  if (!vaiSair && !saiu) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-3xl bg-amber-50 px-5 py-4 text-amber-950 dark:bg-amber-500/15 dark:text-amber-100">
      <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 basis-52 font-semibold">{vaiSair ? (vaiSair < hoje ? `O contrato acabou a ${dataPorExtenso(vaiSair, true)}. Falta fechar a saída.` : `Vai sair. O último dia é ${dataPorExtenso(vaiSair, true)}.`) : `Já não trabalha aqui. O contrato acabou a ${dataPorExtenso(saiu as string, true)}.`}</p>
      {aoAbrir ? <Button type="button" variant="secondary" className="min-h-11 rounded-full" onClick={aoAbrir}>Ver a saída</Button> : null}
    </div>
  );
}
