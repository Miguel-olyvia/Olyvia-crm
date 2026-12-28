// Ponto (23/12/2026): a picagem de cada colaborador e o dia da equipa, nas quatro empresas da BMG. No telemóvel, o botão vem primeiro.
import { Link, useSearchParams } from "react-router-dom";
import { CalendarDays } from "lucide-react";
import { useCompany } from "@/contexts/CompanyContext";
import { useAgora } from "@/hooks/bms/usePulseBms";
import { useEquipaPonto, useMeuPonto } from "@/hooks/bms/usePontoBms";
import { cn } from "@/lib/utils";
import { Cabecalho, Carregando, ErroLeitura, Vazio } from "../pecas";
import { diaLisboa, tituloDia } from "../tarefas/regrasTarefas";
import { BotaoPonto } from "./BotaoPonto";
import { EquipaPonto } from "./EquipaPonto";
import { MeuPonto } from "./MeuPonto";
import { horaCerta } from "./regrasPonto";

export function PaginaPonto() {
  const { activeCompany } = useCompany();
  const relogio = useAgora(20_000), meu = useMeuPonto(), agora = horaCerta(relogio, meu.data?.agora, meu.dataUpdatedAt, meu.data?.picagens), hoje = diaLisboa(agora), [params, setParams] = useSearchParams(), pedido = params.get("dia");
  const dia = pedido && /^\d{4}-\d{2}-\d{2}$/.test(pedido) && !Number.isNaN(Date.parse(pedido)) && pedido <= hoje ? pedido : hoje;
  const equipa = useEquipaPonto(dia);
  const mudarDia = (d: string) => setParams((p) => { const x = new URLSearchParams(p); if (d === hoje) x.delete("dia"); else x.set("dia", d); return x; }, { replace: true });
  const minha = meu.data?.pessoa ? { ...meu.data, pessoa: meu.data.pessoa } : null, ve = !!equipa.data?.pode_ver, semBase = meu.data === null || equipa.data === null;
  // o mês, as horas extra e as justificações são do RH, na empresa da ficha
  const oMeuMes = minha && activeCompany?.id === minha.pessoa.empresa_id ? <Link to="/rh-exemplo/assiduidade?aba=calendario" className="mx-auto flex min-h-11 w-fit items-center gap-2 px-4 text-sm font-semibold text-primary"><CalendarDays className="h-4 w-4" aria-hidden="true" />O meu mês e as horas extra</Link> : null;
  const erro = meu.error ?? equipa.error;
  // quem não vê a equipa só tem uma coisa a fazer aqui: carregar no botão
  if (minha && !ve && !semBase && !equipa.isLoading) return (
    <div className="flex min-h-[70dvh] flex-col items-center justify-center gap-4 py-4">
      <h1 className="sr-only">Ponto</h1>
      <BotaoPonto dados={minha} agora={agora} />
      {oMeuMes}
    </div>
  );
  return (
    <div className="space-y-6">
      <Cabecalho etiqueta={tituloDia(hoje, hoje)} titulo="Ponto" descricao={ve ? "Quem está a trabalhar, onde, e quem precisa de ajuda com o ponto." : undefined} />
      {erro ? <ErroLeitura erro={erro} /> : null}
      {semBase ? <Vazio titulo="O ponto ainda não está ligado" texto="Falta correr o SQL «BMG 13» na base de teste. Assim que correr, este ecrã começa a funcionar." />
        : meu.isLoading || equipa.isLoading ? <Carregando /> : (
          <div className={cn("grid items-start gap-6", minha && "xl:grid-cols-[23rem_minmax(0,1fr)]")}>
            {minha ? (
              <div className="space-y-3">
                <MeuPonto dados={minha} agora={agora} />
                {oMeuMes}
              </div>
            ) : null}
            {ve ? <EquipaPonto pessoas={equipa.data!.pessoas} dia={dia} agora={horaCerta(relogio, equipa.data!.agora, equipa.dataUpdatedAt)} mudarDia={mudarDia} /> : null}
            {!minha && !ve && !erro ? <Vazio titulo="A tua conta ainda não tem ficha" texto="Para marcar o ponto, a empresa tem de ligar a tua conta à tua ficha de colaborador, em Recursos humanos." /> : null}
          </div>
        )}
    </div>
  );
}
