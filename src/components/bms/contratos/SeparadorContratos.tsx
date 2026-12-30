// BMLar Beta: o separador «Contratos» da ficha do cliente (secção 8). Contratos em cartões e, em cada um, as rotinas que geram as tarefas.
import { useMemo, useState } from "react";
import { ChevronDown, Handshake, Pencil, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAtivos, useEdificios, useEscopoBms, useNegocios, useSubempresas } from "@/hooks/bms/useBms";
import { useTemCobrancas } from "@/hooks/bms/useCobrancasBms";
import { contarTarefasAtribuidas, useContratos, useDesativarRotina, useRotinas } from "@/hooks/bms/useContratosBms";
import { useAgendaTecnicos, useDarTecnicoRotinas, useTemTecnicoFixo } from "@/hooks/bms/useTecnicoFixoBms";
import { useRenovarContrato } from "@/hooks/bms/useHistoricoBms";
import { NOME_FASE, SERVICOS, type Edificio, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { ESTADOS_CONTRATO, type Contrato, type EstadoContrato, type Rotina } from "@/lib/bms/tiposOperacao";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, Carregando, Chip, ErroLeitura, Vazio } from "../pecas";
import { renovacaoDo } from "../percurso/regrasHistorico";
import { eUnica } from "../percurso/regrasPercurso";
import { ConfirmarRefazer } from "./ConfirmarRefazer";
import { DialogoContrato } from "./DialogoContrato";
import { DialogoRotina } from "./DialogoRotina";
import { EscolherTecnico } from "./EscolherTecnico";
import { AvencaDoContrato } from "./MudarAvenca";
import { PlanoDeServico } from "./PlanoDeServico";
import { VendaNoCliente, type PedidoVenda } from "./VendaNoCliente";
import { avaliarFixos, tecnicoComum } from "./tecnicoRotina";
import { dataPorExtenso, negociosAAndar, textoConfirmarAtribuidas, descreverAvenca, descreverFrequencia, especialidadeUtil, descreverPeriodo, hoje } from "./regrasContratos";

const TOM_ESTADO: Record<EstadoContrato, "neutro" | "ok" | "aviso" | "alerta"> = { rascunho: "neutro", por_assinar: "aviso", assinado: "aviso", ativo: "ok", suspenso: "aviso", terminado: "alerta" };
const nomeEstado = (e: EstadoContrato) => ESTADOS_CONTRATO.find((x) => x.id === e)?.nome ?? e;

export function SeparadorContratos({ clienteId, festejar }: { clienteId: string; festejar: () => void }) {
  const { ehMae } = useEscopoBms();
  const contratos = useContratos(clienteId);
  const edificios = useEdificios(clienteId);
  const [aEditar, setAEditar] = useState<Contrato | "novo" | null>(null), [venda, setVenda] = useState<PedidoVenda | null>(null);
  // o que já se começou e ainda não está em serviço: continua-se daqui, sem ir ao Pipeline
  const negocios = useNegocios(ehMae ? clienteId : undefined), aAndar = ehMae ? negociosAAndar(negocios.data ?? []) : [];
  const abrir = (id: string) => setVenda({ que: "negocio", id });

  return (
    <section className="space-y-4" aria-label="Contratos">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          As rotinas geram as tarefas sozinhas. Mudar a frequência muda as tarefas futuras, não as passadas.
        </p>
        {ehMae ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <BotaoLigeiro type="button" onClick={() => setAEditar("novo")}>Contrato em papel</BotaoLigeiro>
            <BotaoPrincipal type="button" seta={false} disabled={!edificios.data} onClick={() => setVenda({ que: "juntar" })} className="gap-2"><Plus className="h-4 w-4" aria-hidden="true" />Juntar serviço</BotaoPrincipal>
          </div>
        ) : null}
      </div>

      {aAndar.length ? (
        <ul aria-label="A andar" className="space-y-2">
          {aAndar.map((n) => (
            <li key={n.id} className={cn(CARTAO, "bms-entra flex flex-wrap items-center gap-x-4 gap-y-2 py-3 pl-5 pr-3")}>
              <span className="min-w-0 flex-1 basis-48"><span className="block break-words font-bold">{n.titulo}</span><span className="block text-sm text-muted-foreground">{n.renova_contrato_id ? "Mudança da avença" : "Serviço novo"} · {NOME_FASE[n.fase].toLowerCase()}</span></span>
              <BotaoSecundario type="button" onClick={() => abrir(n.id)}>Continuar</BotaoSecundario>
            </li>
          ))}
        </ul>
      ) : null}

      {contratos.isLoading ? <Carregando texto="A carregar os contratos…" /> : null}
      {contratos.error ? <ErroLeitura erro={contratos.error} /> : null}
      {contratos.data && contratos.data.length === 0 ? (
        <Vazio titulo="Ainda sem contratos" texto="Carrega em «Juntar serviço» para fazer o orçamento. Se já há um contrato assinado, usa «Contrato em papel»." />
      ) : null}
      <div className="space-y-4">
        {(contratos.data ?? []).map((c) => (
          <CartaoContrato key={c.id} contrato={c} edificiosQ={edificios} podeEditar={ehMae} editar={() => setAEditar(c)} abrir={abrir} />
        ))}
      </div>

      {aEditar ? <DialogoContrato contrato={aEditar === "novo" ? null : aEditar} clienteId={clienteId} fechar={() => setAEditar(null)} /> : null}
      {venda ? <VendaNoCliente key={venda.que === "negocio" ? venda.id : venda.que} clienteId={clienteId} edificios={edificios.data ?? []} pedido={venda} fechar={() => setVenda(null)} festejar={festejar} /> : null}
    </section>
  );
}

function CartaoContrato({ contrato: c, edificiosQ, podeEditar, editar, abrir }: { abrir: (negocioId: string) => void; contrato: Contrato; edificiosQ: { data?: Edificio[]; isLoading: boolean; error: unknown }; podeEditar: boolean; editar: () => void }) {
  const edificios = edificiosQ.data ?? [];
  const rotinas = useRotinas(c.id), uma = eUnica(c.periodicidade_pagamento);
  const [rotinaAberta, setRotinaAberta] = useState<Rotina | "nova" | null>(null);
  const ativas = (rotinas.data ?? []).filter((r) => r.ativa).length, fixo = useTemTecnicoFixo();

  return (
    <article className="rounded-3xl bg-card shadow-cartao">
      <div className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words text-lg font-semibold">{c.titulo}</h3>
            <Chip tom={TOM_ESTADO[c.estado]}>{nomeEstado(c.estado)}</Chip>
          </div>
          <p className="text-sm text-muted-foreground">{descreverPeriodo(c)}</p>
          <p className="text-sm">{descreverAvenca(c)}</p>
          <p className={cn("text-sm text-muted-foreground", uma && "hidden")}>
            {rotinas.isLoading ? "A contar as rotinas…" : `${ativas} ${ativas === 1 ? "rotina ativa" : "rotinas ativas"}`}
          </p>
          {c.combinado_em ? <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Handshake className="h-4 w-4 shrink-0" aria-hidden="true" />Combinado{c.combinado_nome ? ` com ${c.combinado_nome}` : ""} a {dataPorExtenso(c.combinado_em.slice(0, 10))}</p> : null}
          {c.notas ? <p className="whitespace-pre-line text-sm text-muted-foreground">{c.notas}</p> : null}
          {podeEditar ? <><AvencaDoContrato contrato={c} varios={new Set((rotinas.data ?? []).map((r) => r.edificio_id)).size > 1} abrir={abrir} /><Renovar contrato={c} abrir={abrir} /></> : null}
        </div>
        {podeEditar ? (
          <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" onClick={editar} aria-label={`Editar o contrato ${c.titulo}`}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      {uma ? <p className="px-4 pb-5 text-sm text-muted-foreground">{c.estado === "terminado" ? "Já está feito e pago." : "Um trabalho de uma só vez. As tarefas estão na agenda."}</p> : <div className="space-y-3 px-4 pb-4">
        <div className="flex items-center justify-between gap-3">
          <h4 className="text-[13px] font-semibold text-muted-foreground">Rotinas</h4>
          {podeEditar ? (
            <Button type="button" variant="outline" className="h-11 gap-2 text-sm font-bold" onClick={() => setRotinaAberta("nova")} disabled={edificiosQ.isLoading || !!edificiosQ.error || edificios.length === 0}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nova rotina
            </Button>
          ) : null}
        </div>
        {podeEditar && edificiosQ.isLoading ? <Carregando texto="A carregar os edifícios…" /> : null}
        {podeEditar && edificiosQ.error ? <ErroLeitura erro={edificiosQ.error} /> : null}
        {podeEditar && edificiosQ.data && edificios.length === 0 ? <p className="text-sm text-muted-foreground">Cria primeiro um edifício deste cliente para lhe juntar rotinas.</p> : null}
        {rotinas.isLoading ? <Carregando texto="A carregar as rotinas…" /> : null}
        {rotinas.error ? <ErroLeitura erro={rotinas.error} /> : null}
        {rotinas.data && rotinas.data.length === 0 ? <p className="text-sm text-muted-foreground">Este contrato ainda não tem rotinas.</p> : null}
        {podeEditar && c.estado === "ativo" && rotinas.data && edificios.length ? <PlanoDeServico contrato={c} edificios={edificios} /> : null}
        {fixo.error ? <p role="alert" className="text-sm text-muted-foreground">Não foi possível ver quem faz cada rotina.</p> : null}
        {/* por edifício, e fechadas quando são muitas: um contrato grande passa das cem rotinas */}
        {[...new Set((rotinas.data ?? []).map((r) => r.edificio_id))].map((edificioId) => {
          const l = (rotinas.data ?? []).filter((r) => r.edificio_id === edificioId);
          return (
            <details key={edificioId} open={(rotinas.data ?? []).length <= 6} className="group rounded-3xl bg-[hsl(var(--cartao-dentro))]">
              <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-3xl px-5 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1"><span className="block break-words font-bold">{edificios.find((e) => e.id === edificioId)?.nome ?? "Edifício"}</span><span className="block text-sm text-muted-foreground">{l.length === 1 ? "1 rotina" : `${l.length} rotinas`}{fixo.tem ? quemFaz(l) : ""}</span></span>
                <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none group-open:rotate-180" aria-hidden="true" />
              </summary>
              {fixo.tem ? <QuemFaz rotinas={l} contrato={c} edificio={edificios.find((e) => e.id === edificioId) ?? null} podeEditar={podeEditar} /> : null}
              <ul className="space-y-2 px-3 pb-3 [&>li]:rounded-2xl [&>li]:bg-card [&>li]:px-4">
                {l.map((r) => (
                  <LinhaRotina key={r.id} rotina={r} edificios={edificios} podeEditar={podeEditar} editar={() => setRotinaAberta(r)} />
                ))}
              </ul>
            </details>
          );
        })}
      </div>}

      {rotinaAberta ? (
        <DialogoRotina rotina={rotinaAberta === "nova" ? null : rotinaAberta} contratoId={c.id} contrato={c} edificios={edificios} fechar={() => setRotinaAberta(null)} />
      ) : null}
    </article>
  );
}

/** Perto do fim, a avença renova-se daqui: abre-se o orçamento já preenchido com o que o cliente tem. */
function Renovar({ contrato: c, abrir }: { contrato: Contrato; abrir: (negocioId: string) => void }) {
  const tem = useTemCobrancas(), negocios = useNegocios(c.cliente_id), renovar = useRenovarContrato();
  if (!tem || !negocios.data) return null;
  const r = renovacaoDo(c, negocios.data, hoje());
  if (!r) return null;
  if (r.que === "renovado") return <Chip tom="ok">Renovado</Chip>;
  // a que já se começou está na lista de cima, com «Continuar»
  if (r.que === "a_decorrer") return null;
  return <BotaoSecundario type="button" disabled={renovar.isPending} onClick={() => void renovar.mutateAsync(c.id).then(abrir, () => undefined)}><RefreshCw className="h-4 w-4" aria-hidden="true" />{renovar.isPending ? "A preparar…" : "Renovar"}</BotaoSecundario>;
}

/** « · Ana Sousa», « · 2 técnicos», « · 3 sem técnico»: para se ver sem abrir. */
function quemFaz(rotinas: readonly Rotina[]): string {
  const vivas = rotinas.filter((r) => r.ativa), sem = vivas.filter((r) => !r.tecnico_pessoa_id).length, nomes = new Map(vivas.flatMap((r) => (r.tecnico_pessoa_id ? [[r.tecnico_pessoa_id, r.tecnico_nome ?? "Técnico"] as const] : [])));
  return [nomes.size === 1 ? [...nomes.values()][0] : nomes.size ? `${nomes.size} técnicos` : null, sem ? `${sem} sem técnico` : null].filter(Boolean).map((x) => ` · ${x}`).join("");
}

/** Um técnico para cada serviço do edifício, de uma vez. Uma rotina só, muda-se no lápis dela. */
function QuemFaz({ rotinas, contrato, edificio, podeEditar }: { rotinas: readonly Rotina[]; contrato: Contrato; edificio: Edificio | null; podeEditar: boolean }) {
  const vivas = rotinas.filter((r) => r.ativa), agenda = useAgendaTecnicos(podeEditar && vivas.length > 0), dar = useDarTecnicoRotinas(), [agora] = useState(() => new Date());
  const grupos = SERVICOS.map((s) => ({ servico: s.id as Servico, nome: s.nome, l: vivas.filter((r) => r.servico === s.id) })).filter((g) => g.l.length);
  const listas = useMemo(() => new Map(agenda.agenda ? SERVICOS.map((s) => { const l = vivas.filter((r) => r.servico === s.id); return [s.id as Servico, l.length ? avaliarFixos({ rotinas: l, edificio, contrato }, agenda.agenda!, agora) : []] as const; }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agenda.agenda, rotinas, edificio, contrato, agora]);
  if (!podeEditar || !grupos.length) return null;
  return (
    <div className="space-y-3 px-3 pb-3">
      {agenda.erroAusencias ? <p role="alert" className="px-1 text-sm text-muted-foreground">Não foi possível ver as ausências. Nos dias em que alguém faltar, a tarefa fica por atribuir.</p> : null}
      {grupos.map((g) => {
        const t = tecnicoComum(g.l);
        return (
          <div key={g.servico} className="space-y-1 rounded-2xl bg-card p-2">
            <p className="px-3 pt-1 text-[13px] font-semibold text-muted-foreground">Quem faz: {g.nome.toLowerCase()}</p>
            <EscolherTecnico rotulo={`Quem faz: ${g.nome.toLowerCase()} em ${edificio?.nome ?? "este edifício"}`} valor={t.id} nome={t.nome} varios={t.varios} lista={listas.get(g.servico) ?? []} aLer={agenda.aLer} erro={agenda.erro}
              aGravar={dar.isPending && dar.variables?.rotinas[0] === g.l[0]!.id} aoMudar={(x) => dar.mutate({ rotinas: g.l.map((r) => r.id), pessoa: x?.tecnico.pessoa_id ?? null, nome: x?.tecnico.nome ?? null })} />
          </div>
        );
      })}
    </div>
  );
}

function LinhaRotina({ rotina: r, edificios, podeEditar, editar }: { rotina: Rotina; edificios: Edificio[]; podeEditar: boolean; editar: () => void }) {
  const empresas = useSubempresas();
  const ativos = useAtivos(r.edificio_id);
  const parar = useDesativarRotina();
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [aContar, setAContar] = useState(false);
  const [erroContar, setErroContar] = useState<string | null>(null);
  async function pedirParar() {
    setAContar(true);
    setErroContar(null);
    try {
      const atrib = textoConfirmarAtribuidas(await contarTarefasAtribuidas(r.id));
      setConfirmar(`As tarefas futuras desta rotina deixam de existir.${atrib ? ` ${atrib.replace(/ e (voltam|volta) a Por atribuir\./, " e ficam sem tarefa.")}` : ""}`);
    } catch (e) {
      setErroContar(`Não foi possível verificar as tarefas. ${(e as { message?: string })?.message ?? ""}`.trim());
    } finally {
      setAContar(false);
    }
  }
  const edificio = edificios.find((e) => e.id === r.edificio_id)?.nome ?? "Edifício";
  const ativo = r.ativo_id ? ativos.data?.find((a) => a.id === r.ativo_id)?.nome : null;
  const empresa = empresas.data?.find((e) => e.id === r.empresa_responsavel_id)?.nome;
  const servico = SERVICOS.find((s) => s.id === r.servico)?.nome ?? r.servico;

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="break-words font-medium">{r.nome}</p>
          <Chip tom={r.ativa ? "ok" : "neutro"}>{r.ativa ? "Ativa" : "Parada"}</Chip>
        </div>
        <p className="text-sm text-muted-foreground">
          {[servico, edificio, ativo].filter(Boolean).join(" · ")}
        </p>
        <p className="text-sm">{descreverFrequencia(r)}</p>
        {r.tecnico_nome ? <p className="text-sm font-semibold">{r.tecnico_nome}</p> : null}
        <p className="text-sm text-muted-foreground">
          {[especialidadeUtil(r.especialidade, servico), empresa].filter(Boolean).join(" · ") || "Sem especialidade nem empresa"}
        </p>
      </div>
      {podeEditar ? (
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          <Button type="button" variant="outline" size="icon" className="h-11 w-11" onClick={editar} aria-label={`Editar a rotina ${r.nome}`}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </Button>
          {r.ativa ? (
            <Button type="button" variant="outline" className="h-11 px-3 text-sm font-bold" disabled={parar.isPending || aContar} onClick={pedirParar} aria-label={`Parar a rotina ${r.nome}`}>
              Parar
            </Button>
          ) : null}
        </div>
      ) : null}
      {erroContar ? <p role="alert" className="basis-full text-sm text-destructive">{erroContar}</p> : null}
      {confirmar ? (
        <ConfirmarRefazer titulo="Parar a rotina?" texto={confirmar} aGravar={parar.isPending} voltar={() => setConfirmar(null)} continuar={() => parar.mutate({ id: r.id }, { onSuccess: () => setConfirmar(null) })} />
      ) : null}
    </li>
  );
}
