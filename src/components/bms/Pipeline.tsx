// O Pipeline da BMG Services (especificação, secções 3 e 4.2). 22/12/2026: ligar › levantamento › orçamento › proposta no portal › contrato e
// pagamento › em serviço, e em cada negócio um só botão com o que vem a seguir. O cliente aceita, assina e avisa que pagou na página
// dele; quando a BMG Services confirma o dinheiro, o serviço começa e a app leva à ficha do cliente. Regras em regrasFluxo.ts.
// Computador: um quadro com os seis passos (duas filas de três, ou uma só num ecrã muito largo). Tablet e telemóvel: um passo de cada vez, sem scroll para o lado.
import { useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, BellRing, Box, Calculator, CalendarClock, ChevronRight, ClipboardCheck, HandCoins, Inbox, PenLine, Ruler, Phone, Plus, RotateCcw, Send, Smartphone, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { useOrgContexto } from "@/hooks/useOrgContexto";
import { useClientes, useGravarCliente, useGravarNegocio, useNegocios, useOrgAtivaBms } from "@/hooks/bms/useBms";
import { useEntradasPorJuntar, useFormularioBms } from "@/hooks/bms/useEntradasBms";
import { useMedidas } from "@/hooks/bms/useLevantamentoBms";
import { useSituacoesVenda, type SituacaoVenda } from "@/hooks/bms/usePercursoBms";
import { useTemVias } from "@/hooks/bms/useViasBms";
import { CANAIS, NOME_FASE, NOME_TIPO_EDIFICIO, SERVICOS, euros, numeroInvalido, numeroOuNulo, ouNulo, type Canal, type Cliente, type FaseNegocio, type Negocio, type Servico, type TipoEdificio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio } from "./Predio";
import { JanelaForm } from "./contratos/JanelaForm";
import { hoje } from "./contratos/regrasContratos";
import { JanelaAssinar, JanelaLigar, JanelaOrcamento, JanelaPagamento, JanelaPartilhar, type Rascunho } from "./percurso/JanelasVenda";
import { JanelaEntradas, PedidosDaPessoa } from "./percurso/JanelaEntradas";
import { JanelaLevantamento } from "./percurso/JanelaLevantamento";
import { avisoDaEntrada, esperaChamada, primeiroQuemEspera } from "./percurso/regrasEntradas";
import { JanelaAcesso, JanelaValidar, JanelaVia, JanelaVisita } from "./percurso/JanelasVias";
import { EscolhaTipoEdificio } from "./percurso/EscolhaTipoEdificio";
import { avisoDaEtapa, etapaDoLevantamento, passoDoNegocio, seguinteDaEtapa } from "./percurso/regrasVias";
import { oQueFalta, resumoDoNegocio } from "./percurso/regrasLevantamento";
import { Festa, useFesta } from "./jogo/Festa";
import {
  ASPETO_SERVICO, BotaoLigeiro, BotaoPrincipal, BotaoSecundario, Cabecalho, Campo, CARTAO, Carregando, ChipServico, ErroLeitura, EscolhaCartoes, Etiqueta, MaisDetalhes, Pastilhas, TOM, Vazio, ordem, type Tom,
} from "./pecas";
import { PASSOS_A_MAO, PASSOS_VENDA, avisoDoNegocio, clienteComONome, clienteEspera, faseAoMudarPara, ordenarPorUrgencia, passoDaFase, seguinteDoNegocio, type PassoVenda, type Seguinte, type TipoSeguinte } from "./regrasFluxo";

const TOM_PASSO: Record<PassoVenda, Tom> = { ligar: "aviso", levantamento: "ok", orcamento: "lilas", proposta: "azul", contrato: "pessego", servico: "menta" };
const ICONE: Partial<Record<TipoSeguinte, LucideIcon>> = { ligar: Phone, via: Ruler, visita: CalendarClock, acesso: Smartphone, validar: ClipboardCheck, levantamento: Ruler, orcamento: Calculator, partilhar: Send, assinar: PenLine, pagamento: HandCoins };
const diaCurto = (d: string) => new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d.slice(0, 10)}T12:00:00Z`)).replace(/ de | /g, " ").replace(".", "");
const OPCOES_SERVICO = SERVICOS.map((s) => ({ id: s.id, nome: s.nome, ...ASPETO_SERVICO[s.id] }));

type Aberto =
  | { que: "novo" | "entradas" }
  | { que: "ficha" | "cliente" | "ligar" | "via" | "visita" | "acesso" | "validar" | "levantamento" | "orcamento"; negocio: Negocio; rascunho?: Rascunho }
  | { que: "partilhar"; negocio: Negocio; propostaId: string; nova: boolean }
  | { que: "assinar"; negocio: Negocio; contratoId: string }
  | { que: "pagamento"; negocio: Negocio; situacao: SituacaoVenda };

export function Pipeline() {
  const org = useOrgAtivaBms();
  const navigate = useNavigate();
  const podeEditar = useOrgContexto(org).tipoNegocio === "gestao_fm";
  const entrada = useFormularioBms(), porJuntar = useEntradasPorJuntar(podeEditar && entrada.tem);
  // com a entrada ligada, uma lead nova aparece sem ter de se atualizar a página
  const { data: negocios, isLoading, error, refetch } = useNegocios(undefined, { refazerMs: entrada.formulario?.ativo ? 60_000 : undefined });
  const { data: clientes } = useClientes();
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [passoMovel, setPassoMovel] = useState<PassoVenda>("ligar");
  const [verPerdidos, setVerPerdidos] = useState(false);
  const { quando, festejar } = useFesta();
  const vendas = useSituacoesVenda();
  const dia = hoje();
  // o levantamento vem antes do orçamento; sem o SQL dele, tudo segue como antes
  const idsEdificios = useMemo(() => (negocios ?? []).flatMap((n) => (n.edificio_id && n.fase !== "perdido" ? [n.edificio_id] : [])), [negocios]);
  const levantamento = useMedidas(idsEdificios), vias = useTemVias(), gravar = useGravarNegocio();
  // sem as duas vias na base, o passo do levantamento não tem o que mostrar
  const passos = vias.lidas && !vias.tem ? PASSOS_A_MAO : PASSOS_VENDA;
  const medidasDe = (n: Negocio) => (n.edificio_id ? levantamento.porEdificio.get(n.edificio_id) : undefined);
  const falta = (n: Negocio) => !levantamento.semSql && !levantamento.error && !!oQueFalta(n.servicos, n.edificio_id, medidasDe(n));
  /** O negócio como está agora na base (a janela pode ter sido aberta antes de ele mudar). */
  const vivo = (n: Negocio) => (negocios ?? []).find((x) => x.id === n.id) ?? n;
  // uma proposta já respondida a refazer fica no Orçamento; o levantamento é antes da primeira
  // (enquanto não se sabe tudo, ou se a base não tem as duas vias, o negócio fica no passo da fase dele, como antes)
  const etapa = (n: Negocio) => (!vias.tem || !vendas.lidas || vendas.porNegocio.has(n.id) || (!levantamento.lidas && !(n.edificio_id && medidasDe(n))) ? null : etapaDoLevantamento(n, falta(n), Date.now()));
  /** O que se segue a «Quer proposta»: escolher a via do levantamento, ou logo o orçamento se já se sabe o que há. */
  const orcamentar = (n: Negocio) => setAberto({ que: !falta(n) ? "orcamento" : vias.tem && !n.edificio_id && !vendas.porNegocio.has(n.id) ? "via" : "levantamento", negocio: n });
  const aviso = (n: Negocio) => { const e = etapa(n); return avisoDaEntrada(n, Date.now()) || (e && avisoDaEtapa(e, n, dia, diaCurto)) || avisoDoNegocio(n, vendas.porNegocio.get(n.id), dia, diaCurto); };
  const seguinte = (n: Negocio) => { const e = etapa(n); return e ? seguinteDaEtapa(e, n, dia) : seguinteDoNegocio(n, vendas.porNegocio.get(n.id), dia, falta(n)); };
  /** Do levantamento para o orçamento: fica dito que está visto, para o negócio sair desse passo. */
  function levantado(n: Negocio, edificioId: string, rascunho?: Rascunho) {
    const abrir = () => setAberto({ que: "orcamento", negocio: { ...vivo(n), edificio_id: edificioId }, rascunho });
    if (!vias.tem || vivo(n).levantamento_validado_em) return abrir();
    gravar.mutate({ id: n.id, calado: true, dados: { levantamento_validado_em: new Date().toISOString() } }, { onSuccess: abrir });
  }

  const { porPasso, perdidos } = useMemo(() => {
    const m = new Map<PassoVenda, Negocio[]>(PASSOS_VENDA.map((p) => [p.id, []]));
    const fora: Negocio[] = [];
    for (const n of negocios ?? []) {
      const p = passoDoNegocio(n, etapa(n));
      if (p) m.get(p)!.push(n);
      else fora.push(n);
    }
    for (const [p, l] of m) m.set(p, ordenarPorUrgencia(l, (n) => aviso(n)?.urgente ?? false));
    for (const [k, v] of m) m.set(k, primeiroQuemEspera(v));
    return { porPasso: m, perdidos: fora };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `etapa` e `aviso` só leem o que está aqui
  }, [negocios, vendas.porNegocio, vendas.lidas, vias.tem, dia, levantamento.porEdificio, levantamento.lidas, levantamento.semSql, levantamento.error]);
  const esperam = podeEditar ? (negocios ?? []).filter((n) => (esperaChamada(n) || clienteEspera(n, vendas.porNegocio.get(n.id))) && passoDoNegocio(n, etapa(n)) !== passoMovel) : [];
  const nomeCliente = useMemo(() => new Map((clientes ?? []).map((c) => [c.id, c.nome])), [clientes]);
  const emConversa = (["ligar", "levantamento", "orcamento", "proposta", "contrato"] as const).reduce((s, p) => s + porPasso.get(p)!.length, 0);
  const mensal = porPasso.get("servico")!.reduce((s, n) => s + (n.valor_mensal ?? 0), 0);

  function seguir(n: Negocio) {
    const v = vendas.porNegocio.get(n.id);
    const s = seguinte(n);
    if (!s) return;
    // sem o SQL, a chamada e a proposta não têm onde ficar: o negócio trata-se na ficha, como antes
    if (vendas.semSql && (s.tipo === "ligar" || s.tipo === "orcamento")) { setAberto({ que: "ficha", negocio: n }); return; }
    if (s.tipo === "abrir") navigate(`/bmg/clientes/${n.cliente_id}`);
    else if (s.tipo === "partilhar") setAberto({ que: "partilhar", negocio: n, propostaId: v!.propostaId, nova: false });
    else if (s.tipo === "assinar") setAberto({ que: "assinar", negocio: n, contratoId: v!.contratoId! });
    else if (s.tipo === "pagamento") setAberto({ que: "pagamento", negocio: n, situacao: v! });
    else setAberto({ que: s.tipo, negocio: n });
  }
  /** Outra janela para o mesmo negócio. */
  const trocar = (que: "visita" | "acesso" | "levantamento" | "orcamento") => setAberto((a) => (a && "negocio" in a ? { que, negocio: vivo(a.negocio) } : a));
  const comecou = (clienteId: string) => { setAberto(null); festejar(); window.setTimeout(() => navigate(`/bmg/clientes/${clienteId}`), 1100); };
  const lista = (itens: Negocio[], vazio: string) => (
    <ListaNegocios
      itens={itens} vazio={vazio} nomeCliente={nomeCliente} podeEditar={podeEditar}
      // sem saber se há proposta ou contrato, não se oferece um passo que podia estar errado (só ligar é sempre certo)
      seguinte={(n) => ((vendas.lidas && vias.lidas && (levantamento.lidas || !!levantamento.error || !levantamento.aLer)) || passoDaFase(n.fase) === "ligar" ? seguinte(n) : null)} aviso={aviso}
      medidas={(n) => { const m = medidasDe(n); return m ? resumoDoNegocio(n, m) : ""; }}
      abrir={(n) => setAberto({ que: "ficha", negocio: n })} seguir={seguir}
    />
  );

  return (
    <div className="space-y-6">
      <Festa quando={quando} />
      <Cabecalho
        titulo="Pipeline"
        descricao={negocios?.length ? `${emConversa} ${emConversa === 1 ? "negócio" : "negócios"} em aberto · ${mensal.toLocaleString("pt-PT", { maximumFractionDigits: 0 })} € por mês em serviço` : undefined}
        acoes={podeEditar ? <>
          {entrada.tem ? <BotaoSecundario onClick={() => setAberto({ que: "entradas" })}><Inbox className="h-5 w-5" aria-hidden="true" /><span className="sm:hidden">Entradas</span><span className="hidden sm:inline">Entrada automática</span>{porJuntar.data?.length ? <span className={cn("rounded-full px-2 text-sm tabular-nums", TOM.aviso)}>{porJuntar.data.length}<span className="sr-only"> por decidir</span></span> : null}</BotaoSecundario> : null}
          <BotaoPrincipal onClick={() => setAberto({ que: "novo" })}><Plus className="h-5 w-5" aria-hidden="true" />Nova lead</BotaoPrincipal>
        </> : null}
      />

      {podeEditar && vendas.semSql ? (
        <p role="status" className={cn("rounded-3xl px-5 py-4 text-[15px] font-semibold", TOM.aviso)}>As chamadas, as propostas no portal e os pagamentos ainda não estão ligados: falta correr o SQL do percurso na base. Até lá, os botões abrem a ficha do negócio.</p>
      ) : vendas.error || levantamento.error || vias.error || entrada.error || porJuntar.error ? <ErroLeitura erro={vendas.error ?? levantamento.error ?? vias.error ?? entrada.error ?? porJuntar.error} /> : null}
      {isLoading ? <Carregando /> : error ? <ErroLeitura erro={error} /> : (negocios ?? []).length === 0 ? (
        <Vazio
          titulo="Ainda não há leads"
          texto="Basta um nome e um contacto. O resto junta-se pelo caminho."
          acao={podeEditar ? <BotaoPrincipal onClick={() => setAberto({ que: "novo" })}>Criar o primeiro</BotaoPrincipal> : undefined}
        />
      ) : (
        <>
          <div className="space-y-4 xl:hidden">
            {esperam[0] ? (
              // no telemóvel só se vê um passo de cada vez: quem respondeu noutro passo não pode passar despercebido
              <button type="button" onClick={() => setPassoMovel(passoDoNegocio(esperam[0]!, etapa(esperam[0]!))!)} className={cn("bms-mola flex min-h-14 w-full items-center gap-3 rounded-3xl px-4 py-3 text-left", TOM.azul)}>
                <BellRing className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-bold">{esperam.length === 1 ? esperam[0].titulo : `${esperam.length} clientes à tua espera`}</span>
                  <span className="line-clamp-2 break-words text-sm">{esperam.length === 1 ? aviso(esperam[0])?.texto : esperam.map((n) => n.titulo).join(", ")}</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0" aria-hidden="true" />
              </button>
            ) : null}
            <Pastilhas rotulo="Passo" valor={passoMovel} aoMudar={setPassoMovel} opcoes={passos.map((p) => ({ id: p.id, nome: p.nome, n: porPasso.get(p.id)!.length }))} />
            {lista(porPasso.get(passoMovel)!, PASSOS_VENDA.find((p) => p.id === passoMovel)!.dica)}
          </div>

          <div className="hidden gap-3 xl:grid xl:grid-cols-3 min-[1700px]:grid-cols-6">
            {passos.map((p, i) => (
              <section key={p.id} aria-label={p.nome} className="bms-entra flex min-h-[14rem] min-w-0 flex-col gap-3 rounded-[2rem] bg-[hsl(var(--muted)/0.65)] p-3" style={ordem(i)}>
                <div className="flex items-center justify-between gap-2 px-2 pt-1">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold leading-tight">{p.nome}</h2>
                    <p className="truncate text-xs text-muted-foreground">{p.dica}</p>
                  </div>
                  <span className={cn("grid h-8 min-w-8 place-items-center rounded-full px-2 text-sm font-bold tabular-nums", TOM[TOM_PASSO[p.id]])}>{porPasso.get(p.id)!.length}</span>
                </div>
                {lista(porPasso.get(p.id)!, "Nada aqui por agora.")}
              </section>
            ))}
          </div>

          {perdidos.length > 0 ? (
            <div className="space-y-3">
              <BotaoLigeiro type="button" aria-expanded={verPerdidos} onClick={() => setVerPerdidos((v) => !v)}>
                {verPerdidos ? "Esconder os perdidos" : perdidos.length === 1 ? "Ver 1 negócio perdido" : `Ver ${perdidos.length} negócios perdidos`}
              </BotaoLigeiro>
              {verPerdidos ? <div className="max-w-md">{lista(perdidos, "")}</div> : null}
            </div>
          ) : null}
        </>
      )}

      {aberto?.que === "entradas" ? <JanelaEntradas fechar={() => setAberto(null)} abrir={async (id) => { const n = (negocios ?? []).find((x) => x.id === id) ?? (await refetch()).data?.find((x) => x.id === id); if (n) setAberto({ que: "ficha", negocio: n }); return !!n; }} /> : null}
      {aberto?.que === "novo" ? <JanelaNegocio negocio={null} comVias={vias.tem} podeEditar={podeEditar} fechar={() => setAberto(null)} /> : null}
      {aberto?.que === "ficha" ? <JanelaNegocio negocio={aberto.negocio} passoAtual={PASSOS_VENDA.find((p) => p.id === passoDoNegocio(aberto.negocio, etapa(aberto.negocio)))?.nome} comVias={vias.tem} venda={vendas.porNegocio.get(aberto.negocio.id)} podeEditar={podeEditar} fechar={() => setAberto(null)} /> : null}
      {aberto?.que === "ligar" ? <JanelaLigar negocio={aberto.negocio} fechar={() => setAberto(null)} querProposta={orcamentar} comVias={vias.tem} /> : null}
      {aberto?.que === "via" ? <JanelaVia negocio={aberto.negocio} fechar={() => setAberto(null)} visita={() => trocar("visita")} cliente={() => trocar("acesso")} agora={() => trocar("levantamento")} /> : null}
      {aberto?.que === "visita" ? <JanelaVisita negocio={vivo(aberto.negocio)} fechar={() => setAberto(null)} comecar={() => trocar("levantamento")} cliente={() => trocar("acesso")} /> : null}
      {aberto?.que === "acesso" ? <JanelaAcesso negocio={vivo(aberto.negocio)} fechar={() => setAberto(null)} visita={() => trocar("visita")} fazer={() => trocar("levantamento")} /> : null}
      {aberto?.que === "validar" ? <JanelaValidar negocio={vivo(aberto.negocio)} fechar={() => setAberto(null)} certo={() => trocar("orcamento")} completar={() => trocar("levantamento")} /> : null}
      {aberto?.que === "levantamento" ? <JanelaLevantamento negocio={vivo(aberto.negocio)} fechar={() => setAberto(null)} orcamentar={(edificioId) => levantado(aberto.negocio, edificioId, aberto.rascunho)} /> : null}
      {aberto?.que === "orcamento" ? <JanelaOrcamento key={aberto.negocio.id} negocio={aberto.negocio} resposta={respostaDoCliente(vendas.porNegocio.get(aberto.negocio.id))} rascunho={aberto.rascunho} rever={levantamento.semSql ? undefined : (rascunho) => setAberto({ que: "levantamento", negocio: vivo(aberto.negocio), rascunho })} anterior={vendas.porNegocio.get(aberto.negocio.id)?.propostaId ?? null} fechar={() => setAberto(null)} enviada={(propostaId) => setAberto({ que: "partilhar", negocio: aberto.negocio, propostaId, nova: true })} /> : null}
      {aberto?.que === "partilhar" ? (
        <JanelaPartilhar
          negocio={aberto.negocio} propostaId={aberto.propostaId} nova={aberto.nova} fechar={() => setAberto(null)}
          clienteId={(negocios ?? []).find((n) => n.id === aberto.negocio.id)?.cliente_id ?? null}
          assinar={vendas.porNegocio.get(aberto.negocio.id)?.contrato === "por_assinar"}
          refazer={!aberto.nova && vendas.porNegocio.get(aberto.negocio.id)?.proposta === "enviada" ? () => orcamentar(vivo(aberto.negocio)) : undefined}
        />
      ) : null}
      {aberto?.que === "assinar" ? <JanelaAssinar negocio={aberto.negocio} contratoId={aberto.contratoId} fechar={() => setAberto(null)} assinado={() => { setAberto(null); festejar(); }} /> : null}
      {aberto?.que === "pagamento" ? <JanelaPagamento negocio={aberto.negocio} situacao={aberto.situacao} fechar={() => setAberto(null)} recebido={comecou} /> : null}
      {aberto?.que === "cliente" ? (
        <JanelaAceitou
          negocio={aberto.negocio}
          clientes={clientes ?? []}
          fechar={() => setAberto(null)}
          feito={comecou}
        />
      ) : null}
    </div>
  );
}

/** O que o cliente disse da última proposta, para o ter à vista enquanto se faz a próxima. */
function respostaDoCliente(v: SituacaoVenda | undefined): { ajuste: boolean; texto: string } | null {
  if (v?.proposta === "ajuste" && v.pedidoAjuste) return { ajuste: true, texto: v.pedidoAjuste };
  return v?.proposta === "recusada" && v.motivoRecusa ? { ajuste: false, texto: v.motivoRecusa } : null;
}

function ListaNegocios({ itens, vazio, nomeCliente, podeEditar, seguinte, aviso, medidas, abrir, seguir }: {
  medidas: (n: Negocio) => string;
  itens: Negocio[]; vazio: string; nomeCliente: Map<string, string>; podeEditar: boolean;
  seguinte: (n: Negocio) => Seguinte | null; aviso: (n: Negocio) => ReturnType<typeof avisoDoNegocio>; abrir: (n: Negocio) => void; seguir: (n: Negocio) => void;
}) {
  if (itens.length === 0) return <p className="px-2 py-6 text-center text-sm text-muted-foreground">{vazio}</p>;
  return (
    <ul className="grid gap-3 sm:max-xl:grid-cols-2">
      {itens.map((n, i) => {
        const s = seguinte(n);
        const a = aviso(n);
        const Icone = s ? ICONE[s.tipo] : undefined;
        const quem = n.cliente_id ? nomeCliente.get(n.cliente_id) : n.contacto_nome;
        return (
          <li key={n.id} className={cn(CARTAO, "bms-mola bms-levanta bms-entra flex min-w-0 flex-col gap-3 p-4")} style={ordem(i)}>
            <button type="button" onClick={() => abrir(n)} className="min-h-11 rounded-2xl text-left">
              <span className="block break-words text-base font-bold leading-snug">{n.titulo}</span>
              {quem && quem !== n.titulo ? <span className="mt-0.5 block truncate text-sm text-muted-foreground">{quem}</span> : null}
              {medidas(n) || n.tipo_edificio ? <span className="mt-0.5 block text-sm text-muted-foreground">{[n.tipo_edificio ? NOME_TIPO_EDIFICIO[n.tipo_edificio] : "", medidas(n)].filter(Boolean).join(" · ")}</span> : null}
              {a ? <span className={cn("mt-2 line-clamp-3 w-fit max-w-full break-words rounded-2xl px-2.5 py-1 text-xs font-bold", TOM[a.tom])}>{a.texto}</span> : null}
              <span className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="flex gap-1">{n.servicos.map((x) => <ChipServico key={x} servico={x} curto />)}</span>
                {n.valor_mensal ? <span className="whitespace-nowrap text-sm font-bold tabular-nums">{euros(n.valor_mensal).replace(",00", "")}<span className="font-medium text-muted-foreground"> /mês</span></span> : null}
              </span>
            </button>
            {podeEditar && s ? (
              <button
                type="button"
                onClick={() => seguir(n)}
                aria-label={`${s.rotulo}: ${n.titulo}`}
                className={cn("bms-mola mt-auto flex min-h-11 items-center justify-center gap-2 rounded-full px-3 text-sm font-bold hover:bg-primary hover:text-primary-foreground", a?.urgente ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground")}
              >
                {Icone ? <Icone className="h-4 w-4" aria-hidden="true" /> : null}
                {s.rotulo}
                {Icone ? null : <ArrowRight className="h-4 w-4" aria-hidden="true" />}
              </button>
            ) : null}
            {n.cliente_id ? (
              <p className="-my-1 flex flex-wrap gap-x-4 text-sm font-bold text-primary">
                <Link to={`/bmg/clientes/${n.cliente_id}`} className="inline-flex min-h-11 items-center hover:underline">Cliente</Link>
                {n.edificio_id ? <Link to={`/bmg/edificios/${n.edificio_id}`} className="inline-flex min-h-11 items-center gap-1 hover:underline"><Box className="h-4 w-4" aria-hidden="true" />Edifício em 3D</Link> : null}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** A ficha de um negócio: o essencial à vista, o resto em «Mais detalhes». */
function JanelaNegocio({ negocio, venda, podeEditar, fechar, comVias, passoAtual }: { comVias: boolean; passoAtual?: string; negocio: Negocio | null; venda?: SituacaoVenda; podeEditar: boolean; fechar: () => void }) {
  const gravar = useGravarNegocio();
  const { data: clientes } = useClientes();
  const [f, setF] = useState({
    titulo: negocio?.titulo ?? "",
    contacto_nome: negocio?.contacto_nome ?? "",
    contacto_email: negocio?.contacto_email ?? "",
    contacto_telefone: negocio?.contacto_telefone ?? "",
    servicos: negocio?.servicos ?? ([] as Servico[]),
    fase: negocio?.fase ?? ("lead" as FaseNegocio),
    valor_mensal: negocio?.valor_mensal != null ? String(negocio.valor_mensal).replace(".", ",") : "",
    cliente_id: negocio?.cliente_id ?? "",
    notas: negocio?.notas ?? "",
    canal: negocio?.canal ?? ("" as Canal | ""),
    tipo_edificio: negocio?.tipo_edificio ?? (null as TipoEdificio | null),
  });
  const [detalhes, setDetalhes] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const mudar = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const passo = passoDaFase(f.fase);
  // com uma proposta a andar, o passo e o valor vêm dela: mudá-los à mão deixava o cartão a dizer uma coisa e o portal outra
  const presa = venda?.proposta === "enviada" || venda?.proposta === "ajuste" || venda?.proposta === "aceite";

  async function submeter(fase: FaseNegocio = f.fase) {
    setErro(null);
    if (!f.titulo.trim()) return setErro("Escreve o nome do negócio.");
    if (numeroInvalido(f.valor_mensal)) return setErro("O valor por mês leva só números.");
    await gravar.mutateAsync({
      id: negocio?.id,
      dados: {
        titulo: f.titulo.trim(),
        contacto_nome: ouNulo(f.contacto_nome),
        contacto_email: ouNulo(f.contacto_email),
        contacto_telefone: ouNulo(f.contacto_telefone),
        servicos: f.servicos,
        fase,
        valor_mensal: numeroOuNulo(f.valor_mensal),
        cliente_id: f.cliente_id || null,
        notas: ouNulo(f.notas),
        ...(comVias ? { canal: f.canal || null, tipo_edificio: f.tipo_edificio } : {}),
      },
    }).then(fechar).catch(() => undefined);
  }

  return (
    <JanelaForm
      titulo={negocio ? negocio.titulo : "Nova lead"}
      etiqueta={negocio ? passoAtual ?? NOME_FASE[negocio.fase] : undefined}
      descricao={negocio ? undefined : "Um nome e um contacto chegam para começar."}
      figura={<Predio semente={negocio?.id ?? "novo"} humor="feliz" className="h-14" />}
      erro={erro} aGravar={gravar.isPending} soLeitura={!podeEditar} fechar={fechar} aoSubmeter={() => submeter()}
      gravarRotulo={negocio ? "Gravar" : "Juntar ao Pipeline"}
      acaoExtra={negocio && podeEditar && venda?.proposta !== "aceite" ? (
        negocio.fase === "perdido"
          ? <BotaoLigeiro type="button" disabled={gravar.isPending} onClick={() => submeter("lead")}><RotateCcw className="h-4 w-4" aria-hidden="true" />Reabrir</BotaoLigeiro>
          : <BotaoLigeiro type="button" disabled={gravar.isPending} onClick={() => submeter("perdido")}>Perdido</BotaoLigeiro>
      ) : undefined}
    >
      {negocio && podeEditar && esperaChamada(negocio) && passoDaFase(negocio.fase) !== "ligar" ? (
        // já passou da primeira chamada: aqui só se diz que se falou, sem voltar ao princípio
        <div className={cn("flex flex-wrap items-center justify-between gap-3 rounded-3xl px-5 py-3", TOM.azul)}>
          <p className="font-bold">{avisoDaEntrada(negocio, Date.now())!.texto}</p>
          <div className="flex flex-wrap gap-2">
            {negocio.contacto_telefone ? <BotaoSecundario asChild className="bg-card"><a href={`tel:${negocio.contacto_telefone.replace(/[^\d+]/g, "")}`}><Phone className="h-4 w-4" aria-hidden="true" />Ligar</a></BotaoSecundario> : null}
            <BotaoSecundario type="button" className="bg-card" disabled={gravar.isPending} onClick={() => gravar.mutate({ id: negocio.id, dados: { chamadas: (negocio.chamadas ?? 0) + 1, ultima_chamada_em: new Date().toISOString(), ultima_chamada: "atendeu" } }, { onSuccess: fechar })}>Já falei</BotaoSecundario>
          </div>
        </div>
      ) : null}
      {negocio ? <PedidosDaPessoa negocioId={negocio.id} entradas={negocio.entradas} /> : null}
      <Campo id="n-titulo" rotulo="Nome">
        <Input id="n-titulo" value={f.titulo} onChange={(e) => mudar("titulo", e.target.value)} placeholder="Ex.: Escritórios Avenida 24" className="h-11" autoFocus={!negocio} />
      </Campo>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id="n-cnome" rotulo="Contacto">
          <Input id="n-cnome" value={f.contacto_nome} onChange={(e) => mudar("contacto_nome", e.target.value)} className="h-11" />
        </Campo>
        <Campo id="n-ctel" rotulo="Telefone">
          <Input id="n-ctel" type="tel" value={f.contacto_telefone} onChange={(e) => mudar("contacto_telefone", e.target.value)} className="h-11" />
        </Campo>
      </div>
      <div className="space-y-2">
        <Etiqueta className="pl-1 text-sm text-foreground">O que precisa</Etiqueta>
        <EscolhaCartoes rotulo="Serviços" opcoes={OPCOES_SERVICO} escolhido={(s: Servico) => f.servicos.includes(s)} aoTocar={(s) => mudar("servicos", f.servicos.includes(s) ? f.servicos.filter((x) => x !== s) : [...f.servicos, s])} />
      </div>
      {comVias && !negocio ? <div className="space-y-2">
        <Etiqueta className="pl-1 text-sm text-foreground">De onde veio</Etiqueta>
        <div role="group" aria-label="De onde veio" className="flex flex-wrap gap-2">{CANAIS.map((c) => <button key={c.id} type="button" aria-pressed={f.canal === c.id} onClick={() => mudar("canal", f.canal === c.id ? "" : c.id)} className={cn("bms-mola min-h-11 rounded-full px-4 text-sm font-bold", f.canal === c.id ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--cartao-dentro))] text-muted-foreground hover:text-foreground")}>{c.nome}</button>)}</div>
      </div> : null}
      {negocio && !presa ? (
        <Campo id="n-valor" rotulo="Valor por mês (€)">
          <Input id="n-valor" inputMode="decimal" value={f.valor_mensal} onChange={(e) => mudar("valor_mensal", e.target.value)} className="h-11" />
        </Campo>
      ) : null}
      <MaisDetalhes aberto={detalhes} aoMudar={setDetalhes}>
        {negocio && passo && !presa ? (
          <div className="space-y-2">
            <Etiqueta className="pl-1 text-sm text-foreground">Passo</Etiqueta>
            <Pastilhas rotulo="Passo" valor={passo} aoMudar={(p) => mudar("fase", faseAoMudarPara(p, negocio.fase))} opcoes={PASSOS_A_MAO} className="sm:w-full" />
          </div>
        ) : null}
        {!negocio ? (
          <Campo id="n-valor" rotulo="Valor por mês (€)">
            <Input id="n-valor" inputMode="decimal" value={f.valor_mensal} onChange={(e) => mudar("valor_mensal", e.target.value)} className="h-11" />
          </Campo>
        ) : null}
        {comVias ? <div className="space-y-2"><Etiqueta className="pl-1 text-sm text-foreground">Tipo de edifício</Etiqueta><EscolhaTipoEdificio valor={f.tipo_edificio} aoMudar={(t) => mudar("tipo_edificio", t)} /></div> : null}
        {comVias && negocio ? <Campo id="n-canal" rotulo="De onde veio">
          <NativeSelect id="n-canal" value={f.canal} onValueChange={(v) => mudar("canal", v as Canal | "")} options={[{ value: "", label: "Não se sabe" }, ...CANAIS.map((c) => ({ value: c.id, label: c.nome }))]} className="h-11" />
        </Campo> : null}
        <Campo id="n-cemail" rotulo="Email">
          <Input id="n-cemail" type="email" value={f.contacto_email} onChange={(e) => mudar("contacto_email", e.target.value)} className="h-11" />
        </Campo>
        {presa ? null : <Campo id="n-cliente" rotulo="Já é cliente?">
          <NativeSelect id="n-cliente" value={f.cliente_id} onValueChange={(v) => mudar("cliente_id", v)} options={[{ value: "", label: "Ainda não" }, ...(clientes ?? []).map((c) => ({ value: c.id, label: c.nome }))]} className="h-11" />
        </Campo>}
        <Campo id="n-notas" rotulo="Notas">
          <Textarea id="n-notas" value={f.notas} onChange={(e) => mudar("notas", e.target.value)} rows={3} />
        </Campo>
      </MaisDetalhes>
    </JanelaForm>
  );
}

/** Um negócio fechado por fora, ainda sem cliente: junta-se a um que já existe ou cria-se um com os dados do negócio. */
function JanelaAceitou({ negocio, clientes, fechar, feito }: { negocio: Negocio; clientes: Cliente[]; fechar: () => void; feito: (clienteId: string) => void }) {
  const gravar = useGravarNegocio();
  const gravarCliente = useGravarCliente();
  const [clienteId, setClienteId] = useState(() => negocio.cliente_id ?? clienteComONome(negocio.titulo, clientes)?.id ?? "");
  const [nome, setNome] = useState(negocio.titulo);
  const [nif, setNif] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  // se o cliente se criou mas o negócio falhou, a segunda tentativa usa o mesmo cliente em vez de criar outro
  const criado = useRef<string | null>(null);

  async function submeter() {
    setErro(null);
    const limpo = nif.replace(/\s+/g, "").toUpperCase();
    if (!clienteId && !nome.trim()) return setErro("Escreve o nome do cliente.");
    if (!clienteId && limpo && !/^[0-9A-Z]{5,15}$/.test(limpo)) return setErro("O NIF só leva letras e números (5 a 15).");
    try {
      let id = clienteId || criado.current;
      if (!id) {
        const c = await gravarCliente.mutateAsync({
          dados: { nome: nome.trim(), nif: limpo || null, contacto_nome: negocio.contacto_nome, contacto_email: negocio.contacto_email, contacto_telefone: negocio.contacto_telefone, tem_avenca: negocio.valor_mensal != null },
        });
        id = criado.current = c.id;
      }
      await gravar.mutateAsync({ id: negocio.id, dados: { cliente_id: id } });
      feito(id);
    } catch {
      setErro("Não ficou gravado. Tenta outra vez.");
    }
  }

  return (
    <JanelaForm
      titulo="Boa! Temos cliente" descricao="A seguir preparamos os edifícios e os ativos dele."
      figura={<Predio semente={negocio.id} humor="feliz" className="h-16" />}
      erro={erro} aGravar={gravar.isPending || gravarCliente.isPending} aoSubmeter={submeter} fechar={fechar} gravarRotulo="Continuar"
    >
      {clientes.length > 0 ? (
        <Campo id="ac-cliente" rotulo="Quem é">
          <NativeSelect id="ac-cliente" value={clienteId} onValueChange={setClienteId} options={[{ value: "", label: "Um cliente novo" }, ...clientes.map((c) => ({ value: c.id, label: c.nome }))]} className="h-11" />
        </Campo>
      ) : null}
      {!clienteId ? (
        <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
          <Campo id="ac-nome" rotulo="Nome do cliente"><Input id="ac-nome" value={nome} onChange={(e) => setNome(e.target.value)} className="h-11" /></Campo>
          <Campo id="ac-nif" rotulo="NIF (se já souberes)"><Input id="ac-nif" value={nif} onChange={(e) => setNif(e.target.value)} className="h-11" /></Campo>
        </div>
      ) : null}
    </JanelaForm>
  );
}
