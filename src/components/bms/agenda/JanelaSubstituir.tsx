// Um técnico falta, vai de férias ou sai: escolhe-se quem fica no lugar dele e de quando até quando. Antes de passar vê-se o que passa e o que fica.
import { useId, useMemo, useState } from "react";
import { Building2, UserCheck, UserMinus, UserRoundCog } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useRotinasDoTecnico, useSubstituir } from "@/hooks/bms/useAgendaBms";
import { useTarefas, useTecnicosBeta } from "@/hooks/bms/useOperacao";
import { useAusenciasTecnicos, type NomesTarefas } from "@/hooks/bms/useTarefasBms";
import type { Tarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { Campo, Carregando, ErroLeitura, TOM } from "../pecas";
import { EscolherQuem } from "../premios/EscolherQuem";
import { ESTADOS_QUE_OCUPAM, diaLisboa, horaLisboa, inicioDiaLisboa, ondeTexto, somarDias, tituloDia } from "../tarefas/regrasTarefas";
import { EscolherVarios } from "./EscolherVarios";
import { opcoesClientes, planoSubstituir, tituloSemNumero } from "./regrasTrabalhos";

const VE = 6;
const quantas = (n: number) => (n === 1 ? "1 tarefa" : `${n} tarefas`);

export function JanelaSubstituir({ sai: saiInicial, de: deInicial, ate: ateInicial, clientes: clientesIniciais, hoje, nomes, fechar }: {
  sai?: string; de: string; ate: string; clientes: readonly string[]; hoje: string; nomes: NomesTarefas; fechar: () => void;
}) {
  const id = useId(), [sai, setSai] = useState<string | null>(saiInicial ?? null), [entra, setEntra] = useState<string | null>(null), [de, setDe] = useState(deInicial), [ate, setAte] = useState(ateInicial);
  const [clientes, setClientes] = useState<string[]>([...clientesIniciais]), [sempre, setSempre] = useState(false), [feitas, setFeitas] = useState(0), [tentou, setTentou] = useState(false);
  const tecnicos = useTecnicosBeta(), substituir = useSubstituir(setFeitas), datas = !!de && !!ate && de <= ate && de >= hoje;
  const pessoas = useMemo(() => (tecnicos.data ?? []).map((t) => ({ id: t.pessoa_id, nome: t.nome, empresa: t.empresa_nome })), [tecnicos.data]);
  // desde a véspera: uma tarefa que passa a meia-noite ainda ocupa quem entra
  const janela = { ate: datas ? inicioDiaLisboa(somarDias(ate, 1)).toISOString() : undefined, estados: ESTADOS_QUE_OCUPAM };
  const dele = useTarefas({ ...janela, de: datas ? inicioDiaLisboa(de).toISOString() : undefined, tecnicoPessoaId: sai ?? undefined }, { ativo: !!sai && datas });
  const doOutro = useTarefas({ ...janela, de: datas ? inicioDiaLisboa(somarDias(de, -1)).toISOString() : undefined, tecnicoPessoaId: entra ?? undefined }, { ativo: !!entra && datas });
  const ausencias = useAusenciasTecnicos(entra ? [entra] : [], datas ? de : null, datas ? ate : null), rotinas = useRotinasDoTecnico(sai);
  const plano = useMemo(() => {
    if (!sai || !entra || !dele.data || !doOutro.data) return null;
    const suas = clientes.length ? dele.data.filter((t) => clientes.includes(t.cliente_id)) : dele.data;
    return planoSubstituir(sai, entra, [...suas, ...doOutro.data], { ausencias: ausencias.data ?? new Map(), tecnicos: new Map((tecnicos.data ?? []).map((t) => [t.pessoa_id, t])), hoje });
  }, [sai, entra, dele.data, doOutro.data, clientes, ausencias.data, tecnicos.data, hoje]);
  const quem = (x: string | null) => pessoas.find((p) => p.id === x)?.nome ?? "", primeiro = (x: string | null) => quem(x).split(" ")[0] ?? "";
  // «sempre» mexe em todas as rotinas dele: não se junta a um filtro de clientes
  const nRotinas = clientes.length ? 0 : rotinas.data?.length ?? 0, deVez = sempre && nRotinas > 0, passam = plano?.passam.length ?? 0;
  const falta = !sai ? "Escolhe quem sai." : !entra ? "Escolhe quem entra." : !de || !ate ? "Escolhe os dias." : de < hoje ? "Começa hoje ou depois." : de > ate ? "O último dia é antes do primeiro." : plano && !passam && !deVez ? "Não há tarefas para passar nestes dias." : null;
  const aLer = dele.isLoading || doOutro.isLoading || ausencias.isLoading, erroLer = dele.error ?? doOutro.error;
  const linha = (t: Tarefa, motivo?: string) => (
    <li key={t.id} className="flex gap-3 py-2 text-sm">
      <span className="w-[6.5rem] shrink-0 font-semibold">{tituloDia(diaLisboa(t.inicio_previsto), hoje).split(",")[0]} {horaLisboa(t.inicio_previsto)}</span>
      <span className="min-w-0"><span className="block break-words">{tituloSemNumero(t.titulo)}</span><span className="block break-words text-xs opacity-80">{motivo ?? ondeTexto(t, nomes)}</span></span>
    </li>
  );
  return (
    <JanelaForm
      titulo="Substituir um técnico" descricao="As tarefas passam de um para o outro. As que já começaram ficam como estão." fechar={fechar} aGravar={substituir.isPending} erro={tentou ? falta : null}
      gravarRotulo={passam ? `Passar ${quantas(passam)}` : "Passar"} figura={<span className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-full", TOM.lilas)}><UserRoundCog className="h-7 w-7" aria-hidden="true" /></span>}
      aoSubmeter={() => {
        setTentou(true);
        if (falta || !entra || !plano || aLer) return;
        setFeitas(0);
        return substituir.mutateAsync({ entra, nome: quem(entra), tarefas: plano.passam.map((t) => t.id), rotinas: deVez ? rotinas.data ?? [] : [] }).then(fechar, () => undefined);
      }}
    >
      {tecnicos.error ? <ErroLeitura erro={tecnicos.error} /> : null}
      <EscolherQuem rotulo="Quem sai" obrigatorio procurar="Nome do técnico" nada="Nenhum técnico com esse nome." Icone={UserMinus} pessoas={pessoas.filter((p) => p.id !== entra)} valor={sai} aoMudar={(x) => { setSai(x); setSempre(false); }} />
      <EscolherQuem rotulo="Quem fica no lugar" obrigatorio procurar="Nome do técnico" nada="Nenhum técnico com esse nome." Icone={UserCheck} pessoas={pessoas.filter((p) => p.id !== sai)} valor={entra} aoMudar={setEntra} />
      <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
        <Campo id={`${id}d`} rotulo="Do dia"><Input id={`${id}d`} type="date" min={hoje} value={de} onChange={(e) => setDe(e.target.value)} className="h-12" /></Campo>
        <Campo id={`${id}a`} rotulo="Até ao dia"><Input id={`${id}a`} type="date" min={de || hoje} value={ate} onChange={(e) => setAte(e.target.value)} className="h-12" /></Campo>
      </div>
      {sai && dele.data?.length ? <EscolherVarios todos="Em todos os clientes" muitos="clientes" Icone={Building2} opcoes={opcoesClientes(dele.data, nomes.cliente, clientes)} escolhidos={clientes} aoMudar={setClientes} nota="Só os clientes onde esta pessoa tem trabalho nestes dias." /> : null}
      {nRotinas ? (
        <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] px-4 py-3 text-[15px]">
          <Checkbox checked={sempre} onCheckedChange={(v) => setSempre(v === true)} className="h-6 w-6 shrink-0 rounded-lg" />
          <span><b className="block">É para ficar</b>{nRotinas === 1 ? "A rotina" : `As ${nRotinas} rotinas`} de {primeiro(sai)} {nRotinas === 1 ? "passa" : "passam"} para {primeiro(entra) || "quem entra"}, também depois destes dias.</span>
        </label>
      ) : null}
      {substituir.isPending ? <p role="status" className="text-sm font-semibold">A passar {feitas} de {passam}…</p> : !sai || !entra || !datas ? null : aLer ? <Carregando texto="A ver o que pode passar…" /> : erroLer ? <ErroLeitura erro={erroLer} /> : plano ? (
        <div className="space-y-3" aria-live="polite">
          {passam ? (
            <section className={cn("bms-entra rounded-3xl px-4 py-3", TOM.menta)}>
              <h3 className="font-bold">{passam === 1 ? "Passa" : "Passam"} {quantas(passam)} para {primeiro(entra)}</h3>
              <ul className="mt-1">{plano.passam.slice(0, VE).map((t) => linha(t))}</ul>
              {passam > VE ? <p className="text-sm">E mais {passam - VE}.</p> : null}
            </section>
          ) : <p className="rounded-3xl bg-muted px-4 py-3 text-sm">{plano.ficam.length ? `${primeiro(entra)} não pode ir a nenhuma destas tarefas.` : `${primeiro(sai)} não tem tarefas por começar nestes dias.`}</p>}
          {plano.ficam.length ? (
            <section className={cn("bms-entra rounded-3xl px-4 py-3", TOM.aviso)}>
              <h3 className="font-bold">{plano.ficam.length === 1 ? "Fica" : "Ficam"} {quantas(plano.ficam.length)} com {primeiro(sai)}</h3>
              <ul className="mt-1">{plano.ficam.slice(0, VE).map((f) => linha(f.tarefa, f.motivo))}</ul>
              {plano.ficam.length > VE ? <p className="text-sm">E mais {plano.ficam.length - VE}.</p> : null}
            </section>
          ) : null}
          {ausencias.error ? <p className="text-sm text-muted-foreground">Não foi possível ver as ausências de {primeiro(entra)}. Ao passar, a Olyvia confirma.</p> : null}
        </div>
      ) : null}
    </JanelaForm>
  );
}
