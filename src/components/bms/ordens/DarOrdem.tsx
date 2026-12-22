// Dar uma ordem a um técnico, a partir do 3D ou da ficha do edifício. Está tudo proposto (o que fazer, quando, quem está livre):
// na maior parte das vezes é só confirmar. A base volta a verificar se o técnico está livre.
import { useMemo, useState } from "react";
import { Check, HardHat, TriangleAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { mensagemErro } from "@/hooks/bms/useBms";
import { useDarOrdem, useQuemPode } from "@/hooks/bms/useOrdensBms";
import type { Ativo, Servico } from "@/lib/bms/tipos";
import type { Tarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { BotaoLigeiro, Campo, Carregando, Chip, ErroLeitura, Etiqueta, OPCOES_SERVICO_ORDEM, Pastilhas, TOM } from "./pecasOrdens";
import { horaLisboa, textoCarga, textoIntervalo } from "../tarefas/regrasTarefas";
import { SERVICO_DO_TIPO, inicioDaOrdem, momentos, ordemAberta, tituloDaOrdem, type QuandoOrdem } from "./regrasOrdens";

const DURACOES = [{ id: "30", nome: "30 min" }, { id: "60", nome: "1 h" }, { id: "120", nome: "2 h" }, { id: "240", nome: "4 h" }] as const;
type Duracao = (typeof DURACOES)[number]["id"];

export function DarOrdem({ edificio, ativo, abertas, porVer = false, fechar }: { edificio: { id: string; nome: string }; ativo: Ativo | null; abertas: readonly Tarefa[]; /** Ainda não se sabe (ou não se conseguiu ver) o que já está marcado. */ porVer?: boolean; fechar: () => void }) {
  const dar = useDarOrdem();
  const [agora] = useState(() => new Date());
  const [titulo, setTitulo] = useState(() => tituloDaOrdem(ativo)), [notas, setNotas] = useState("");
  const [servico, setServico] = useState<Servico>(ativo ? SERVICO_DO_TIPO[ativo.tipo] : "manutencao");
  const [quando, setQuando] = useState<QuandoOrdem>("agora"), [outra, setOutra] = useState(""), [duracao, setDuracao] = useState<Duracao>("60");
  const [escolhido, setEscolhido] = useState<string | null>(null), [depois, setDepois] = useState(false), [todos, setTodos] = useState(false), [erro, setErro] = useState<string | null>(null);
  const inicio = inicioDaOrdem(quando, agora, outra);
  const quem = useQuemPode(useMemo(() => ({ id: "nova", edificio_id: edificio.id, servico, especialidade: null, tecnico_pessoa_id: null, inicio_previsto: inicio ?? agora.toISOString(), duracao_min: Number(duracao) }), [edificio.id, servico, inicio, agora, duracao]));
  // quem está livre aparece primeiro
  const todosEles = [...quem.lista.internos, ...quem.lista.subcontratados], livres = todosEles.filter((a) => a.podeEscolher), lista = [...livres, ...todosEles.filter((a) => !a.podeEscolher)];
  // o melhor vem escolhido; se mudar a hora e a pessoa escolhida deixar de poder, passa ao seguinte
  const vai = depois || quem.aLer || quem.erro ? null : livres.find((a) => a.tecnico.pessoa_id === escolhido) ?? livres[0] ?? null;
  const repetida = ordemAberta(abertas, ativo?.id ?? null), aVer = todos ? lista : lista.slice(0, 4);

  function submeter() {
    if (quem.aLer) return; // ainda não se sabe quem está livre: a ordem ficava sem ninguém
    const falta = !titulo.trim() ? "Diz o que é para fazer." : !inicio ? "Escolhe o dia e a hora." : null;
    setErro(falta);
    if (falta) return;
    dar.mutate(
      { edificioId: edificio.id, ativoId: ativo?.id ?? null, titulo, descricao: notas, servico, inicio: inicio!, duracaoMin: Number(duracao), pessoaId: vai?.tecnico.pessoa_id ?? null, pessoaNome: vai?.tecnico.nome ?? null },
      { onSuccess: fechar, onError: (e) => setErro(mensagemErro(e)) },
    );
  }

  return (
    <JanelaForm etiqueta={[edificio.nome, ativo?.piso].filter(Boolean).join(" · ")} titulo="Dar uma ordem" erro={erro} aGravar={dar.isPending} fechar={fechar} aoSubmeter={submeter}
      figura={<span className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-full", TOM.azul)}><HardHat className="h-7 w-7" aria-hidden="true" /></span>}
      gravarRotulo={quem.aLer ? "A ver quem está livre…" : vai ? `Entregar a ${vai.tecnico.nome.split(/\s+/)[0]}` : "Criar sem técnico"}>
      {repetida ? (
        <p role="status" className={cn("flex items-start gap-3 rounded-3xl p-4 text-sm", TOM.aviso)}>
          <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <span>Já há uma ordem aqui: <b>{repetida.titulo}</b>{repetida.tecnico_nome ? `, com ${repetida.tecnico_nome}` : ", ainda sem técnico"}.{" "}
            <Link to={`/bmg/tarefas?tarefa=${repetida.id}`} className="inline-flex min-h-11 items-center font-bold underline underline-offset-4">{repetida.estado === "por_atribuir" ? "Dar essa a alguém" : "Abrir essa"}</Link></span>
        </p>
      ) : porVer && ativo ? <p role="status" className={cn("rounded-3xl p-4 text-sm", TOM.aviso)}>Não foi possível confirmar se já há uma ordem aqui.</p> : null}
      <Campo id="od-titulo" rotulo="O que é para fazer">
        <Input id="od-titulo" value={titulo} maxLength={160} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: Verificar a fuga na copa" className="h-12 text-base" autoFocus={!ativo} />
      </Campo>
      {!ativo ? <Pastilhas rotulo="Serviço" valor={servico} aoMudar={setServico} opcoes={OPCOES_SERVICO_ORDEM} /> : null}
      <div className="space-y-2">
        <Etiqueta className="pl-1 text-sm text-foreground">Quando</Etiqueta>
        <Pastilhas rotulo="Quando" valor={quando} aoMudar={setQuando} opcoes={momentos(agora)} />
        {quando === "outra" ? <Input aria-label="Dia e hora" type="datetime-local" value={outra} onChange={(e) => setOutra(e.target.value)} className="h-12" /> : null}
        <Pastilhas rotulo="Quanto demora" valor={duracao} aoMudar={setDuracao} opcoes={DURACOES} />
      </div>

      <div className="space-y-2" role="radiogroup" aria-label="Quem vai">
        <Etiqueta className="pl-1 text-sm text-foreground">Quem vai</Etiqueta>
        {quem.aLer ? <Carregando texto="A ver quem está livre…" /> : quem.erro ? <ErroLeitura erro={quem.erro} /> : quem.semTecnicos ? <p className="text-sm text-muted-foreground">Ainda não há técnicos. A ordem fica à espera nas Tarefas.</p> : (
          <>
            {aVer.map((a) => {
              const t = a.tecnico, sim = vai?.tecnico.pessoa_id === t.pessoa_id;
              return (
                <button key={t.pessoa_id} type="button" role="radio" aria-checked={sim} disabled={!a.podeEscolher} onClick={() => { setDepois(false); setEscolhido(t.pessoa_id); }}
                  className={cn("bms-mola flex min-h-14 w-full items-center gap-3 rounded-3xl bg-card px-4 py-3 text-left shadow-cartao disabled:opacity-60", sim && "bg-secondary")}>
                  <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold", sim ? "bg-primary text-primary-foreground" : TOM.neutro)} aria-hidden="true">{sim ? <Check className="h-5 w-5" /> : t.nome.split(/\s+/).map((x) => x[0]).slice(0, 2).join("")}</span>
                  <span className="min-w-0 flex-1"><span className="block break-words font-bold">{t.nome}</span><span className="block break-words text-sm text-muted-foreground">{t.empresa_nome.replace(/\s*Beta$/, "")} · {textoCarga(a.carga)}</span></span>
                  {a.ausencia === "dia" ? <Chip tom="alerta">Ausente</Chip> : a.conflitos.length ? <Chip tom="alerta">Ocupado {textoIntervalo(a.conflitos[0]!)}</Chip> : a.especialidade ? <Chip tom="ok">Livre</Chip> : <Chip>Livre, outra área</Chip>}
                </button>
              );
            })}
            <div className="flex flex-wrap gap-1">
              {lista.length > 4 && !todos ? <BotaoLigeiro type="button" onClick={() => setTodos(true)}>Ver os {lista.length}</BotaoLigeiro> : null}
              {livres.length ? <BotaoLigeiro type="button" aria-pressed={depois} onClick={() => setDepois((d) => !d)}>{depois ? "Escolher quem vai" : "Escolher depois"}</BotaoLigeiro> : null}
            </div>
            {!livres.length ? <p className="text-sm text-muted-foreground">Ninguém está livre {inicio ? `às ${horaLisboa(inicio)}` : "a essa hora"}. Muda a hora, ou cria a ordem e escolhe depois.</p> : null}
            {quem.erroAusencias ? <p role="alert" className="text-sm text-muted-foreground">Não foi possível ver as ausências. Ao entregar, a Olyvia confirma.</p> : null}
          </>
        )}
      </div>
      <Campo id="od-notas" rotulo="Notas para o técnico (opcional)">
        <Textarea id="od-notas" value={notas} maxLength={2000} rows={2} onChange={(e) => setNotas(e.target.value)} placeholder="Ex.: a chave está na receção." />
        <p className="pl-1 pt-1 text-sm text-muted-foreground">O cliente vê o título no portal dele. As notas são só para o técnico.</p>
      </Campo>
    </JanelaForm>
  );
}
