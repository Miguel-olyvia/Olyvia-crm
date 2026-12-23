// Um pedido do cliente (secção 9.3), num painel ao lado. 22/12/2026: decide-se uma vez. A app sugere o caminho certo (marcar logo a
// tarefa ou fazer proposta), percorre sozinha os estados da base e, quando a tarefa nasce, abre a escolha do técnico.
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarPlus, Euro, PartyPopper } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useEnderecosAssinados } from "@/hooks/bms/useOperacao";
import { useSeguirPedido } from "@/hooks/bms/usePedidosBms";
import { euros } from "@/lib/bms/tipos";
import type { Pedido } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, Campo, CARTAO, ChipServico, Dados, Etiqueta, PAINEL, Pastilhas, TOM } from "../pecas";
import { ASPETO_PEDIDO, CaminhoPedido } from "./pecasPedidos";
import {
  inicioIso, lerValorEuros, opcoesDoPedido, razaoDaSugestao, sugestaoInicio, textoOrigemPedido, textoRespostaProposta, validarMotivo, validarTarefa, validarValor,
  type IdOpcao,
} from "./regrasPedidos";

export interface ContextoPedido {
  cliente?: string | null;
  edificio?: string | null;
  ativo?: { nome: string; codigo: string | null; incluido_contrato: boolean } | null;
}

const DURACOES = [["30", "30 minutos"], ["60", "1 hora"], ["90", "1 hora e meia"], ["120", "2 horas"], ["180", "3 horas"], ["240", "4 horas"], ["480", "O dia todo (8 horas)"]].map(([value, label]) => ({ value: value!, label: label! }));
const ICONE: Partial<Record<IdOpcao, typeof Euro>> = { marcar: CalendarPlus, propor: Euro, aceitou: PartyPopper };

export function PainelPedido({ pedido, contexto, fechar, aoCriarTarefa }: { pedido: Pedido; contexto: ContextoPedido; fechar: () => void; aoCriarTarefa: (tarefaId: string) => void }) {
  const { Icone, tom, nome } = ASPETO_PEDIDO[pedido.tipo];
  return (
    <Sheet open onOpenChange={(o) => { if (!o) fechar(); }}>
      <SheetContent side="right" closeLabel="Fechar" className={PAINEL}>
        <SheetHeader className="flex-row items-center gap-4 space-y-0 pr-12 text-left">
          <span className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-3xl", TOM[tom])}><Icone className="h-6 w-6" aria-hidden="true" /></span>
          <div className="min-w-0">
            <Etiqueta>{nome}{contexto.cliente ? ` · ${contexto.cliente}` : ""}</Etiqueta>
            <SheetTitle className="break-words text-2xl leading-tight">{pedido.titulo}</SheetTitle>
            <SheetDescription className="sr-only">O pedido e o que fazer a seguir.</SheetDescription>
          </div>
        </SheetHeader>
        {/* a chave: quando o estado muda, os campos da decisão anterior desaparecem */}
        <FichaPedido key={pedido.estado} pedido={pedido} contexto={contexto} aoCriarTarefa={aoCriarTarefa} />
      </SheetContent>
    </Sheet>
  );
}

function FichaPedido({ pedido, contexto, aoCriarTarefa }: { pedido: Pedido; contexto: ContextoPedido; aoCriarTarefa: (tarefaId: string) => void }) {
  const seguir = useSeguirPedido();
  const incluido = contexto.ativo?.incluido_contrato ?? null;
  const opcoes = opcoesDoPedido(pedido, incluido);
  const [escolhida, setEscolhida] = useState<IdOpcao | null>(null);
  const [motivo, setMotivo] = useState("");
  const [valor, setValor] = useState(pedido.valor_proposto != null ? String(pedido.valor_proposto).replace(".", ",") : "");
  const [destino, setDestino] = useState<"avenca" | "fatura">(pedido.tipo === "rotina_nova" ? "avenca" : "fatura");
  const [quando, setQuando] = useState(() => sugestaoInicio(pedido.tipo, new Date()));
  const [duracao, setDuracao] = useState("60");
  const [erro, setErro] = useState<string | null>(null);
  const { data: urls, isError: fotosComErro } = useEnderecosAssinados(pedido.fotos ?? []);
  const opcao = opcoes.find((o) => o.id === escolhida) ?? null;
  const razao = razaoDaSugestao(pedido, incluido);
  const comTarefa = !!opcao?.caminho.includes("tarefa_criada");

  function confirmar(semEnviar = false) {
    if (!opcao) return;
    const problema = opcao.id === "recusar" ? validarMotivo(motivo)
      : opcao.id === "propor" && !semEnviar ? validarValor(valor)
      : comTarefa ? (pedido.edificio_id ? validarTarefa(quando.dia, quando.hora, duracao) : "Este pedido não tem edifício, por isso não se pode marcar a tarefa.")
      : null;
    setErro(problema);
    if (problema) return;
    // pela promessa e não pelo `onSuccess` do mutate: quando isto acaba, o pedido já mudou de estado e esta ficha já saiu do ecrã
    void seguir.mutateAsync(
      {
        pedidoId: pedido.id, de: pedido.estado,
        caminho: semEnviar ? opcao.caminho.filter((e) => e !== "proposta_enviada") : opcao.caminho,
        valor: lerValorEuros(valor) ?? undefined, destino, motivo: motivo.trim(),
        tarefa: comTarefa ? { inicio: inicioIso(quando.dia, quando.hora)!, duracaoMin: Number(duracao) } : undefined,
      },
    ).then((tarefaId) => { if (tarefaId) aoCriarTarefa(tarefaId); }, () => { /* o erro já aparece no aviso da própria escrita */ });
  }

  return (
    <div className="mt-6 space-y-5">
      <CaminhoPedido pedido={pedido} />

      {pedido.descricao ? <p className={cn(CARTAO, "whitespace-pre-line break-words p-4 text-[15px] leading-relaxed")}>{pedido.descricao}</p> : null}
      {(pedido.fotos ?? []).length > 0 ? (
        <div>
          {fotosComErro ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar as fotos.</p> : null}
          <ul className="grid grid-cols-3 gap-2">
            {pedido.fotos.map((c, i) => (
              <li key={c} className="aspect-square overflow-hidden rounded-2xl bg-muted">
                {urls?.[c] ? <a href={urls[c]} target="_blank" rel="noreferrer" className="block h-full w-full"><img src={urls[c]} alt={`Foto ${i + 1} do pedido`} loading="lazy" className="h-full w-full object-cover" /></a> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {opcoes.length > 0 ? (
        <section aria-label="O que fazer" className={cn(CARTAO, "space-y-4 p-4 sm:p-5")}>
          {!opcao ? (
            <>
              <div>
                <h3 className="text-xl font-semibold">{pedido.estado === "proposta_enviada" ? `À espera do cliente · ${euros(pedido.valor_proposto)}` : "O que fazemos?"}</h3>
                {razao ? <p className="mt-0.5 text-[15px] text-muted-foreground">{razao}</p> : null}
              </div>
              <div className="flex flex-col gap-2">
                {opcoes.map((o) => {
                  const Ic = ICONE[o.id];
                  const abrir = () => { setErro(null); setEscolhida(o.id); };
                  return o.principal
                    ? <BotaoPrincipal key={o.id} type="button" onClick={abrir} className="h-[3.25rem]">{Ic ? <Ic className="h-5 w-5" aria-hidden="true" /> : null}{o.rotulo}</BotaoPrincipal>
                    : o.id === "recusar" ? <BotaoLigeiro key={o.id} type="button" onClick={abrir}>{o.rotulo}</BotaoLigeiro>
                    : <BotaoSecundario key={o.id} type="button" onClick={abrir} className="h-[3.25rem]">{Ic ? <Ic className="h-5 w-5" aria-hidden="true" /> : null}{o.rotulo}</BotaoSecundario>;
                })}
              </div>
            </>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); confirmar(); }} className="bms-entra space-y-4">
              <h3 className="text-xl font-semibold">{opcao.id === "recusar" ? "Porquê?" : opcao.id === "propor" ? "Qual é o valor?" : opcao.id === "aceitou" ? "Boa! Quando fazemos?" : "Quando fazemos?"}</h3>
              {opcao.id === "recusar" ? (
                <Campo id="pd-motivo" rotulo="Motivo" ajuda="O cliente vê este motivo no portal."><Textarea id="pd-motivo" autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} /></Campo>
              ) : null}
              {opcao.id === "propor" ? (
                <Campo id="pd-valor" rotulo="Valor da proposta, sem IVA (€)">
                  <Input id="pd-valor" autoFocus inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Ex.: 450,00" className="h-14 text-2xl font-bold md:text-2xl" />
                </Campo>
              ) : null}
              {opcao.id === "aceitou" ? (
                <Pastilhas rotulo="Como se cobra" valor={destino} aoMudar={setDestino} opcoes={[{ id: "fatura", nome: "Fatura única" }, { id: "avenca", nome: "Entra na avença" }]} className="bg-[hsl(var(--cartao-dentro))] shadow-none sm:w-full" />
              ) : null}
              {opcao.id === "aceitou" ? <p className="px-1 text-sm text-muted-foreground">{destino === "avenca" ? "O valor da avença não muda sozinho: acerta-o no contrato, na ficha do cliente." : "Quando o técnico acabar, o valor entra nas cobranças."}</p> : null}
              {comTarefa ? (
                <div className="grid grid-cols-2 gap-4">
                  <Campo id="pd-dia" rotulo="Dia"><Input id="pd-dia" type="date" value={quando.dia} onChange={(e) => setQuando({ ...quando, dia: e.target.value })} className="h-11" /></Campo>
                  <Campo id="pd-hora" rotulo="Hora"><Input id="pd-hora" type="time" value={quando.hora} onChange={(e) => setQuando({ ...quando, hora: e.target.value })} className="h-11" /></Campo>
                  <Campo id="pd-dur" rotulo="Quanto demora" className="col-span-2"><NativeSelect id="pd-dur" value={duracao} onValueChange={setDuracao} options={DURACOES} className="h-11" /></Campo>
                </div>
              ) : null}
              {erro ? <p role="alert" className="text-sm font-semibold text-destructive">{erro}</p> : null}
              <div className="flex flex-wrap items-center gap-2">
                <BotaoLigeiro type="button" disabled={seguir.isPending} onClick={() => { setErro(null); setEscolhida(null); }}>Voltar</BotaoLigeiro>
                <BotaoPrincipal type="submit" disabled={seguir.isPending} className={cn("flex-1", opcao.id === "recusar" && "bg-destructive text-destructive-foreground hover:bg-destructive/90")}>
                  {seguir.isPending ? "A gravar…" : opcao.id === "recusar" ? "Recusar" : opcao.id === "propor" ? "Proposta enviada" : "Marcar"}
                </BotaoPrincipal>
              </div>
              {opcao.id === "propor" && opcao.caminho.includes("a_orcamentar") ? (
                <button type="button" disabled={seguir.isPending} onClick={() => confirmar(true)} className="min-h-11 w-full rounded-full text-sm font-bold text-primary hover:underline">Ainda não tenho o valor, guardar para depois</button>
              ) : null}
            </form>
          )}
        </section>
      ) : null}

      {pedido.estado === "recusado" ? <p className={cn("rounded-3xl p-4 text-[15px]", TOM.alerta)}><strong>Recusado.</strong> {pedido.motivo_recusa || "Sem motivo registado."}</p> : null}
      {pedido.estado === "tarefa_criada" ? (
        pedido.tarefa_id
          ? <BotaoPrincipal asChild className="w-full"><Link to={`/bmg/tarefas?tarefa=${pedido.tarefa_id}`}>Ver a tarefa<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link></BotaoPrincipal>
          : <p className={cn("rounded-3xl p-4 text-[15px]", TOM.ok)}>A tarefa foi criada.</p>
      ) : null}

      <Dados
        linhas={[
          { rotulo: "Edifício", valor: contexto.edificio },
          { rotulo: "Ativo", valor: contexto.ativo?.nome },
          { rotulo: "Serviço", valor: pedido.servico ? <span className="inline-block pt-1"><ChipServico servico={pedido.servico} /></span> : null },
          { rotulo: "Chegou por", valor: textoOrigemPedido(pedido) },
          { rotulo: "Valor proposto", valor: pedido.valor_proposto != null ? euros(pedido.valor_proposto) : null },
          ...(pedido.destino ? [{ rotulo: "Cobrança", valor: pedido.destino === "avenca" ? "Entra na avença" : "Fatura única" }] : []),
          { rotulo: "Resposta à proposta", valor: textoRespostaProposta(pedido) },
        ].filter((l) => !!l.valor)}
      />
    </div>
  );
}
