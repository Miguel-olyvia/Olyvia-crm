// O portal de um fornecedor ou subcontratado, sem conta. Mostra o que lhe serve: a quem faz serviços, a agenda, a equipa e os serviços; a quem
// vende material, os produtos e os preços (28/12/2026). Pode ser as duas coisas, e é ele que o diz em «Dados».
// Lê tudo de uma vez (bmg_beta_parceiro_ver) e escreve por bmg_beta_parceiro_agir. Aqui não há preços nem dados dos clientes.
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Check, ClipboardPaste, Link2, MapPin, Plus, UserRoundCog } from "lucide-react";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { mensagemErro } from "@/hooks/bms/useBms";
import { dadosDoProduto, dadosDoTecnico } from "@/hooks/bms/useFornecedoresBms";
import { useAgora } from "@/hooks/bms/usePulseBms";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { ASPETO_SERVICO, BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, Cabecalho, Campo, Chip, Pastilhas, TOM, Vazio } from "../pecas";
import { PartilharLigacao } from "../portal/LigacaoDoPortal";
import { atrasada, duracaoTexto, ligacaoMapa } from "../pulse/regrasPulse";
import { JanelaColar, JanelaProduto, LinhaProduto, ListaProdutos } from "../produtos/pecasProdutos";
import { textoDaLista, type ProdutoFornecedor } from "../produtos/regrasProdutos";
import { diaLisboa, diaPorExtenso, horaLisboa, tituloDia } from "../tarefas/regrasTarefas";
import { JanelaMotivo, JanelaServico, JanelaTecnico, LinhaServico, LinhaTecnico, OQueFornece, useGravarJanela } from "./pecasFornecedor";
import { agendaDoParceiro, lerPreco, ligacaoDoParceiro, nomeDoServico, oQueFornece, ordenarTecnicos, quemPodeIr, textoParaTecnico, type FormServico, type ServicoFornecedor, type TarefaParceiro, type TecnicoFornecedor, type VistaFornecedor } from "./regrasFornecedores";

type Agir = (acao: string, dados: Record<string, unknown>, ok?: string | ((r: unknown) => string)) => Promise<unknown>;
/** Fala com a base com o código da ligação. */
export type ChamarParceiro = (nome: "bmg_beta_parceiro_ver" | "bmg_beta_parceiro_agir", a: Record<string, unknown>) => Promise<unknown>;

const SEPARADORES = [{ id: "agenda", nome: "Agenda" }, { id: "tecnicos", nome: "Equipa" }, { id: "servicos", nome: "Serviços" }, { id: "produtos", nome: "Produtos" }, { id: "dados", nome: "Dados" }] as const;
type Separador = (typeof SEPARADORES)[number]["id"];
type Janela = { que: "tecnico"; t: TecnicoFornecedor | null } | { que: "servico"; s: ServicoFornecedor | null } | { que: "produto"; p: ProdutoFornecedor | null } | { que: "colar" } | { que: "ligacao"; t: TecnicoFornecedor } | { que: "sair"; t: TecnicoFornecedor } | { que: "passar"; x: TarefaParceiro } | { que: "devolver"; x: TarefaParceiro };

type Fornece = { produtos: boolean; servicos: boolean };
/** Enquanto a base não tiver os produtos, o portal é o de sempre. */
const forneceNoPortal = (v: VistaFornecedor): Fornece => (v.produtos ? oQueFornece(v.fornecedor, { produtos: v.produtos.length, servicos: v.servicos.length, tecnicos: v.tecnicos.filter((t) => t.estado === "aprovado" || t.estado === "por_aprovar").length }) : { produtos: false, servicos: true });
const FRASE = (x: Fornece) => (x.produtos && x.servicos ? "Os serviços marcados pela BMG Services, a vossa equipa e os produtos que vendem." : x.produtos ? "Os produtos que vendem à BMG Services, com os preços em dia." : "Os serviços marcados pela BMG Services, a vossa equipa e o que fazem.");

export function PortalFornecedor({ inicial, chamar }: { inicial: VistaFornecedor; chamar: ChamarParceiro }) {
  const qc = useQueryClient(), agora = useAgora(), [escolhido, setSep] = useState<Separador | null>(null), [janela, setJanela] = useState<Janela | null>(null);
  const q = useQuery({ queryKey: ["parceiro"], queryFn: () => chamar("bmg_beta_parceiro_ver", {}) as Promise<VistaFornecedor>, initialData: inicial, refetchInterval: 60_000 });
  const v = q.data, escrever = useMutation({ mutationFn: (x: { acao: string; dados: Record<string, unknown> }) => chamar("bmg_beta_parceiro_agir", { p_acao: x.acao, p_dados: x.dados }) });
  const agir: Agir = async (acao, dados, ok) => {
    try { const r = await escrever.mutateAsync({ acao, dados }); if (ok) toast({ title: typeof ok === "function" ? ok(r) : ok }); return r; } finally { void qc.invalidateQueries({ queryKey: ["parceiro"] }); }
  };
  const agenda = agendaDoParceiro(v.tarefas, agora), porFazer = agenda.dias.reduce((s, d) => s + d.tarefas.length, 0), ativos = v.tecnicos.filter((t) => t.estado === "aprovado");
  const fechar = () => setJanela(null), fornece = forneceNoPortal(v), produtos = v.produtos ?? [];
  const separadores = SEPARADORES.filter((s) => (s.id === "produtos" ? fornece.produtos : s.id === "dados" || fornece.servicos)), sep = separadores.some((s) => s.id === escolhido) ? escolhido! : separadores[0]!.id;
  const n: Partial<Record<Separador, number>> = { agenda: porFazer, tecnicos: ativos.length, produtos: produtos.length };
  return (
    <div className="space-y-6">
      <Cabecalho titulo={v.fornecedor.nome} descricao={FRASE(fornece)} />
      {q.error ? <p role="alert" className={cn("rounded-3xl px-4 py-3 text-sm font-medium", TOM.aviso)}>Isto pode estar desatualizado. {mensagemErro(q.error)}</p> : null}
      <Comecar v={v} fornece={fornece} ir={setSep} />
      <Pastilhas className="max-sm:[&>button]:px-2 max-sm:[&>button]:text-sm" rotulo="O que ver" valor={sep} aoMudar={setSep} opcoes={separadores.map((s) => ({ ...s, n: n[s.id] || undefined }))} />
      {sep === "agenda" ? <Agenda agenda={agenda} agora={agora} temTecnicos={ativos.length > 0} podePassar={(t) => quemPodeIr(t, v.tecnicos).length > 0} abrir={setJanela} />
        : sep === "tecnicos" ? (
          <Lista botao="Juntar técnico" aoJuntar={() => setJanela({ que: "tecnico", t: null })} vazio={v.tecnicos.length ? null : ["Quem trabalha convosco?", "Junte os técnicos que podem ir aos serviços. A BMG Services confirma cada um."]}>
            {ordenarTecnicos(v.tecnicos).map((t) => (
              <LinhaTecnico key={t.id} tecnico={t} detalhe={t.estado !== "aprovado" ? null : !t.ligacao ? "Envie-lhe a agenda: é por lá que começa e acaba cada serviço" : t.ligacao.ultima_visita_em ? `Abriu a agenda a ${diaPorExtenso(diaLisboa(t.ligacao.ultima_visita_em))}` : "Tem a ligação e ainda não a abriu"}>
                {t.estado === "aprovado" ? <BotaoSecundario type="button" className="max-sm:px-4" aria-label={`Enviar a agenda a ${t.nome}`} onClick={() => setJanela({ que: "ligacao", t })}><Link2 className="h-4 w-4" aria-hidden="true" />{t.ligacao ? "Nova ligação" : "Enviar agenda"}</BotaoSecundario> : null}
                <BotaoLigeiro type="button" className="max-sm:px-3" aria-label={`${t.estado === "fora" || t.estado === "recusado" ? "Voltar a propor" : "Editar"} ${t.nome}`} onClick={() => setJanela({ que: "tecnico", t })}>{t.estado === "fora" || t.estado === "recusado" ? "Voltar a propor" : "Editar"}</BotaoLigeiro>
                {t.estado === "aprovado" || t.estado === "por_aprovar" ? <BotaoLigeiro type="button" className="max-sm:px-3" aria-label={`Retirar ${t.nome}`} onClick={() => setJanela({ que: "sair", t })}>Retirar</BotaoLigeiro> : null}
              </LinhaTecnico>
            ))}
          </Lista>
        ) : sep === "servicos" ? (
          <Lista botao="Juntar serviço" aoJuntar={() => setJanela({ que: "servico", s: null })} vazio={v.servicos.length ? null : ["O que fazem?", "Junte cada serviço com o preço. A BMG Services confirma-o antes de contar com ele."]}>
            {v.servicos.map((s) => <LinhaServico key={s.id} servico={s}><BotaoLigeiro type="button" aria-label={`Editar ${s.nome}`} onClick={() => setJanela({ que: "servico", s })}>Editar</BotaoLigeiro></LinhaServico>)}
          </Lista>
        ) : sep === "produtos" ? <Produtos l={produtos} agir={agir} ocupado={escrever.isPending} abrir={setJanela} /> : <Dados v={v} fornece={fornece} agir={agir} />}
      {janela ? <Janelas j={janela} v={v} agir={agir} ocupado={escrever.isPending} fechar={fechar} /> : null}
    </div>
  );
}

function Produtos({ l, agir, ocupado, abrir }: { l: ProdutoFornecedor[]; agir: Agir; ocupado: boolean; abrir: (j: Janela) => void }) {
  const botoes = <div className="flex flex-wrap justify-end gap-2"><BotaoSecundario type="button" onClick={() => abrir({ que: "colar" })}><ClipboardPaste className="h-4 w-4" aria-hidden="true" />Colar lista</BotaoSecundario><BotaoPrincipal type="button" onClick={() => abrir({ que: "produto", p: null })}><Plus className="h-5 w-5" aria-hidden="true" />Juntar produto</BotaoPrincipal></div>;
  if (!l.length) return <Vazio titulo="O que vendem?" texto="Cole a vossa lista de preços do Excel ou junte um produto de cada vez. A BMG Services confirma os preços." acao={botoes} />;
  // haver ou não haver muda-se num toque: não volta a pedir o sim
  const mudar = (p: ProdutoFornecedor) => void agir("produto_disponivel", { id: p.id, sim: !p.disponivel }, p.disponivel ? "Fica como esgotado" : "Já há outra vez").catch((e) => toast({ title: "Não foi possível gravar", description: mensagemErro(e), variant: "destructive" }));
  return (
    <section aria-label="Produtos" className="space-y-4">
      {botoes}
      <ListaProdutos produtos={l} linha={(p) => (
        <LinhaProduto key={p.id} produto={p}>
          <BotaoLigeiro type="button" className="max-sm:px-3" disabled={ocupado} aria-label={`${p.disponivel ? "Marcar como esgotado" : "Já há"}: ${p.nome}`} onClick={() => mudar(p)}>{p.disponivel ? "Esgotou" : "Já há"}</BotaoLigeiro>
          <BotaoLigeiro type="button" className="max-sm:px-3" aria-label={`Editar ${p.nome}`} onClick={() => abrir({ que: "produto", p })}>Editar</BotaoLigeiro>
        </LinhaProduto>
      )} />
    </section>
  );
}

/** Os primeiros passos: a quem faz serviços, até haver um técnico com a agenda na mão; a quem vende, até haver produtos e com quem falar. */
function Comecar({ v, fornece, ir }: { v: VistaFornecedor; fornece: Fornece; ir: (s: Separador) => void }) {
  const f = v.fornecedor, passos: { feito: boolean; texto: string; sep: Separador }[] = [...(fornece.servicos ? [
    { feito: v.servicos.length > 0, texto: "Dizer que serviços fazem", sep: "servicos" }, { feito: v.tecnicos.length > 0, texto: "Juntar a equipa", sep: "tecnicos" },
    { feito: v.tecnicos.some((t) => t.ligacao), texto: v.tecnicos.some((t) => t.estado === "aprovado") ? "Enviar a agenda a cada técnico" : "Esperar que a BMG confirme os técnicos", sep: "tecnicos" },
  ] satisfies { feito: boolean; texto: string; sep: Separador }[] : []), ...(fornece.produtos ? [{ feito: !!v.produtos?.length, texto: "Pôr os produtos que vendem", sep: "produtos" as const }] : []),
  ...(fornece.servicos ? [] : [{ feito: !!f.contacto_nome && !!(f.telefone || f.email), texto: "Dizer com quem falamos", sep: "dados" as const }])];
  if (passos.every((p) => p.feito)) return null;
  const agora = passos.findIndex((p) => !p.feito);
  return (
    <section aria-labelledby="comecar" className={cn(CARTAO, "bms-entra p-5")}>
      <h2 id="comecar" className="mb-3 text-lg font-semibold">Para começar</h2>
      <ol className={cn("grid grid-cols-1 gap-2", passos.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2", passos.length === 4 && "xl:grid-cols-4")}>
        {passos.map((p, i) => (
          <li key={p.texto}>
            <button type="button" onClick={() => ir(p.sep)} aria-current={i === agora ? "step" : undefined} className={cn("bms-mola flex min-h-14 w-full items-center gap-3 rounded-3xl px-4 py-2 text-left font-semibold", i === agora ? TOM.azul : "bg-[hsl(var(--cartao-dentro))]", p.feito && "text-muted-foreground")}>
              <span aria-hidden="true" className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold", p.feito ? TOM.ok : "bg-card")}>{p.feito ? <Check className="h-4 w-4" /> : i + 1}</span>
              <span className="min-w-0">{p.texto}{p.feito ? <span className="sr-only"> (feito)</span> : null}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Lista({ botao, aoJuntar, vazio, children }: { botao: string; aoJuntar: () => void; vazio: [string, string] | null; children: ReactNode }) {
  const b = <BotaoPrincipal type="button" onClick={aoJuntar}><Plus className="h-5 w-5" aria-hidden="true" />{botao}</BotaoPrincipal>;
  if (vazio) return <Vazio titulo={vazio[0]} texto={vazio[1]} acao={b} />;
  return <section className="space-y-3"><div className="flex justify-end">{b}</div><ul className={cn(CARTAO, "bms-entra divide-y divide-border/50 overflow-hidden")}>{children}</ul></section>;
}

function Agenda({ agenda, agora, temTecnicos, podePassar, abrir }: { agenda: ReturnType<typeof agendaDoParceiro>; agora: Date; temTecnicos: boolean; podePassar: (t: TarefaParceiro) => boolean; abrir: (j: Janela) => void }) {
  const hoje = diaLisboa(agora), [verFeitas, setVerFeitas] = useState(false), feitas = agenda.feitas.slice(0, 100);
  return (
    <section aria-label="Agenda" className="space-y-6">
      {agenda.dias.length === 0 ? <Vazio titulo="Nada marcado" texto={temTecnicos ? "Quando a BMG Services marcar um serviço para um dos vossos técnicos, aparece aqui." : "Os serviços começam a aparecer quando houver um técnico confirmado."} /> : null}
      {agenda.dias.map((d) => (
        <div key={d.dia} className="bms-entra space-y-2">
          <h2 className="px-1 text-lg font-semibold">{tituloDia(d.dia, hoje)}</h2>
          <ul className={cn(CARTAO, "divide-y divide-border/50 overflow-hidden")}>{d.tarefas.map((t) => <Servico key={t.id} t={t} agora={agora} passar={podePassar(t) ? () => abrir({ que: "passar", x: t }) : null} devolver={() => abrir({ que: "devolver", x: t })} />)}</ul>
        </div>
      ))}
      {feitas.length ? (
        <div className="space-y-2">
          <BotaoLigeiro type="button" aria-expanded={verFeitas} onClick={() => setVerFeitas((x) => !x)}><CalendarCheck className="h-4 w-4" aria-hidden="true" />{verFeitas ? "Esconder os feitos" : agenda.feitas.length > feitas.length ? `Ver os ${feitas.length} feitos mais recentes` : `Ver os feitos nos últimos 60 dias (${feitas.length})`}</BotaoLigeiro>
          {verFeitas ? <ul className={cn(CARTAO, "bms-entra divide-y divide-border/50 overflow-hidden")}>{feitas.map((t) => <Servico key={t.id} t={t} agora={agora} />)}</ul> : null}
        </div>
      ) : null}
    </section>
  );
}

function Servico({ t, agora, passar, devolver }: { t: TarefaParceiro; agora: Date; passar?: (() => void) | null; devolver?: () => void }) {
  const a = ASPETO_SERVICO[t.servico], dia = diaLisboa(t.inicio_previsto), feito = t.estado === "concluida", mapa = ligacaoMapa({ latitude: null, longitude: null, morada: t.morada, nome: t.edificio });
  return (
    <li className="space-y-2 p-4">
      <div className="flex items-start gap-3">
        <span title={nomeDoServico(t.servico)} className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM[a.tom])}><a.Icone className="h-5 w-5" aria-hidden="true" /><span className="sr-only">{nomeDoServico(t.servico)}</span></span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="break-words font-bold leading-snug">{t.titulo}</span>{t.estado === "em_curso" ? <Chip tom="azul">A decorrer</Chip> : feito ? <Chip tom="ok">Feito</Chip> : atrasada(t, agora) ? <Chip tom="alerta">Atrasado</Chip> : null}</p>
          <p className="text-sm text-muted-foreground">{feito || dia < diaLisboa(agora) ? `${diaPorExtenso(dia)}, ` : ""}{horaLisboa(t.inicio_previsto)} · {duracaoTexto(t.duracao_min)} · {t.tecnico_nome}</p>
          {mapa && !feito ? <a href={mapa} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 max-w-full items-center gap-1.5 text-sm text-primary"><MapPin className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{[t.edificio, t.morada].filter(Boolean).join(", ")}</span><span className="sr-only">(abre o mapa noutro separador)</span></a>
            : <p className="break-words text-sm text-muted-foreground">{t.edificio}</p>}
          {t.notas_fecho ? <p className="whitespace-pre-wrap break-words text-sm">{t.notas_fecho}</p> : null}
        </div>
      </div>
      {t.estado === "atribuida" && devolver ? (
        <div className="flex flex-wrap gap-2 sm:pl-14">
          {passar ? <BotaoSecundario type="button" className="max-sm:px-4" aria-label={`Mudar o técnico de ${t.titulo}`} onClick={passar}><UserRoundCog className="h-4 w-4" aria-hidden="true" />Mudar técnico</BotaoSecundario> : null}
          <BotaoLigeiro type="button" className="max-sm:px-3" aria-label={`Não podemos ir a ${t.titulo}`} onClick={devolver}>Não podemos ir</BotaoLigeiro>
        </div>
      ) : null}
    </li>
  );
}

function Dados({ v, fornece, agir }: { v: VistaFornecedor; fornece: Fornece; agir: Agir }) {
  const f = v.fornecedor, [d, setD] = useState({ contacto_nome: f.contacto_nome ?? "", telefone: f.telefone ?? "", email: f.email ?? "", zona: f.zona ?? "" }), [x, setX] = useState(fornece), [erro, setErro] = useState<string | null>(null), [aGravar, setAGravar] = useState(false);
  const linha = (k: keyof typeof d, rotulo: string, x: React.ComponentProps<typeof Input> = {}) => <Campo id={`d-${k}`} rotulo={rotulo}><Input id={`d-${k}`} value={d[k]} maxLength={200} onChange={(e) => setD((a) => ({ ...a, [k]: e.target.value }))} className="h-11" {...x} /></Campo>;
  const gravar = async () => { setErro(null); if (!x.produtos && !x.servicos) return setErro("Escolha pelo menos uma: produtos ou serviços."); setAGravar(true); try { if (x.produtos !== fornece.produtos || x.servicos !== fornece.servicos) await agir("fornece", x); await agir("dados", d, "Dados gravados"); } catch (e) { setErro(mensagemErro(e)); } finally { setAGravar(false); } };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void gravar(); }} className={cn(CARTAO, "bms-entra max-w-2xl space-y-5 p-5")}>
      <div className="grid gap-5 sm:grid-cols-2">{linha("contacto_nome", "Com quem falamos")}{linha("telefone", "Telefone", { type: "tel", maxLength: 40 })}{linha("email", "Email", { type: "email" })}{linha("zona", "Zona onde trabalham")}</div>
      {v.produtos ? <OQueFornece rotulo="O que nos fornecem" valor={x} aoMudar={setX} /> : null}
      {erro ? <p role="alert" className="text-sm font-semibold text-destructive">{erro}</p> : null}
      <BotaoPrincipal type="submit" disabled={aGravar}>{aGravar ? "A gravar…" : "Gravar"}</BotaoPrincipal>
    </form>
  );
}

function Janelas({ j, v, agir, ocupado, fechar }: { j: Janela; v: VistaFornecedor; agir: Agir; ocupado: boolean; fechar: () => void }) {
  const [erro, setErro] = useState<string | null>(null);
  switch (j.que) {
    case "tecnico": return <JanelaTecnico tecnico={j.t} nota="A BMG Services confirma-o antes de receber serviços." fechar={fechar} gravar={(f) => agir("tecnico", dadosDoTecnico(f, j.t?.id ?? null), j.t?.estado === "aprovado" ? "Contactos gravados" : "Enviado à BMG Services")} />;
    case "servico": return (
      <JanelaServico servico={j.s} nota={j.s?.estado === "aceite" ? "Ao mudar, a BMG Services volta a confirmar." : "A BMG Services confirma o serviço e o preço."} fechar={fechar}
        gravar={(f: FormServico) => agir("servico", { id: j.s?.id ?? null, servico: f.servico, nome: f.nome.trim(), preco: lerPreco(f.preco) ?? null, unidade: f.unidade }, "Enviado à BMG Services")}
        acaoExtra={j.s ? <><BotaoLigeiro type="button" className="text-destructive" disabled={ocupado} onClick={() => void agir("servico_tirar", { id: j.s!.id }, "Serviço retirado").then(fechar, (e) => setErro(mensagemErro(e)))}>Retirar</BotaoLigeiro>{erro ? <span role="alert" className="text-sm font-semibold text-destructive">{erro}</span> : null}</> : undefined} />
    );
    case "produto": return (
      <JanelaProduto produto={j.p} nota={j.p?.estado === "aceite" ? "Ao mudar, a BMG Services volta a confirmar." : "A BMG Services confirma o produto e o preço."} fechar={fechar} gravar={(f) => agir("produtos", { lista: [{ ...dadosDoProduto(f), id: j.p?.id ?? null }] }, "Enviado à BMG Services")}
        acaoExtra={j.p ? <><BotaoLigeiro type="button" className="text-destructive" disabled={ocupado} onClick={() => void agir("produto_tirar", { id: j.p!.id }, "Produto retirado").then(fechar, (e) => setErro(mensagemErro(e)))}>Retirar</BotaoLigeiro>{erro ? <span role="alert" className="text-sm font-semibold text-destructive">{erro}</span> : null}</> : undefined} />
    );
    case "colar": return <JanelaColar nota="Quem já cá está é atualizado. A BMG Services confirma o que for novo ou mudar de preço." fechar={fechar} gravar={(lista) => agir("produtos", { lista }, textoDaLista)} />;
    case "sair": return <JanelaMotivo titulo={`Retirar ${j.t.nome}`} descricao="Deixa de receber serviços e a agenda dele deixa de abrir. O que tinha marcado volta à BMG Services." botao="Retirar" obrigatorio={false} fechar={fechar} gravar={(motivo) => agir("tecnico_tirar", { id: j.t.id, motivo }, "Técnico retirado")} />;
    case "devolver": return <JanelaMotivo titulo="Não podemos ir" descricao={`${j.x.titulo}, ${diaPorExtenso(diaLisboa(j.x.inicio_previsto))} às ${horaLisboa(j.x.inicio_previsto)}. A BMG Services procura outra pessoa.`} botao="Devolver o serviço" exemplo="Por exemplo: nesse dia não temos ninguém livre" fechar={fechar} gravar={(motivo) => agir("devolver", { tarefa_id: j.x.id, motivo }, "Serviço devolvido")} />;
    case "passar": return <JanelaPassar x={j.x} tecnicos={quemPodeIr(j.x, v.tecnicos)} agir={agir} fechar={fechar} />;
    case "ligacao": return <JanelaAgenda t={j.t} agir={agir} fechar={fechar} />;
  }
}

function JanelaPassar({ x, tecnicos, agir, fechar }: { x: TarefaParceiro; tecnicos: TecnicoFornecedor[]; agir: Agir; fechar: () => void }) {
  const [quem, setQuem] = useState<string | null>(tecnicos.length === 1 ? tecnicos[0]!.id : null), { erro, aGravar, gravar } = useGravarJanela(fechar), t = tecnicos.find((y) => y.id === quem);
  return (
    <JanelaForm titulo="Quem vai?" descricao={`${x.titulo}, ${diaPorExtenso(diaLisboa(x.inicio_previsto))} às ${horaLisboa(x.inicio_previsto)}`} erro={erro} aGravar={aGravar} gravarRotulo="Mudar" fechar={fechar}
      aoSubmeter={() => gravar(quem ? null : "Falta escolher quem vai.", () => agir("passar", { tarefa_id: x.id, id: quem }, `Agora vai ${t?.nome ?? "outra pessoa"}`))}>
      <div role="group" aria-label="Quem vai" className="space-y-2">
        {tecnicos.map((y) => (
          <button key={y.id} type="button" aria-pressed={y.id === quem} onClick={() => setQuem(y.id)} className={cn("bms-mola flex min-h-14 w-full items-center gap-3 rounded-3xl px-4 py-2 text-left", y.id === quem ? cn(TOM.azul, "ring-[3px] ring-primary") : "bg-[hsl(var(--cartao-dentro))]")}>
            <span className="min-w-0 flex-1"><span className="block break-words font-bold">{y.nome}</span><span className="block break-words text-sm opacity-80">{[...y.oficios, y.zona].filter(Boolean).join(" · ")}</span></span>
            {y.id === quem ? <Check className="h-5 w-5 shrink-0" aria-hidden="true" /> : null}
          </button>
        ))}
      </div>
    </JanelaForm>
  );
}

function JanelaAgenda({ t, agir, fechar }: { t: TecnicoFornecedor; agir: Agir; fechar: () => void }) {
  const [url, setUrl] = useState<string | null>(null), [erro, setErro] = useState<string | null>(null), [aCriar, setACriar] = useState(false);
  const criar = () => {
    setErro(null); setACriar(true);
    agir("tecnico_ligacao", { id: t.id }).then((r) => { const c = (r as { codigo?: string } | null)?.codigo; if (c) setUrl(ligacaoDoParceiro(window.location.origin, c)); else setErro("A ligação não chegou. Tente outra vez."); }, (e) => setErro(mensagemErro(e))).finally(() => setACriar(false));
  };
  return (
    <JanelaForm titulo={`A agenda de ${t.nome}`} descricao="Os serviços marcados, a morada e o botão para começar. Abre no telemóvel dele, sem conta." semGravar erro={erro} aGravar={false} aoSubmeter={fechar} fechar={fechar}>
      {url ? <PartilharLigacao url={url} assunto="A sua agenda da BMG Services" texto={textoParaTecnico(t.nome, url)} telefone={t.telefone} email={t.email} quem="Quem a tiver vê a agenda deste técnico e age em nome dele." />
        : <div className={cn(CARTAO, "space-y-3 p-5")}><BotaoPrincipal type="button" className="w-full" disabled={aCriar} onClick={criar}>{aCriar ? "A criar…" : t.ligacao ? "Criar uma ligação nova" : "Criar a ligação"}</BotaoPrincipal>{t.ligacao ? <p className="text-sm text-muted-foreground">Criar outra faz a antiga deixar de abrir.</p> : null}</div>}
    </JanelaForm>
  );
}
