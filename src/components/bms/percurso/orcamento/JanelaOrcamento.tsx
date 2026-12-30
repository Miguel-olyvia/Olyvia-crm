// O orçamento, passo a passo: o edifício, cada serviço com o que lhe é próprio, todas as linhas com a cobrança, e a proposta. O que se escreve
// guarda-se sozinho; as contas veem-se sempre em baixo.
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Building2, Check, CloudOff, Coins, Eye, FileText, Handshake, ListChecks, Loader2, PackageOpen, Send, UsersRound, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { mensagemErro, useClientes, useGravarCliente } from "@/hooks/bms/useBms";
import { useContratos } from "@/hooks/bms/useContratosBms";
import { useContratoRenovado } from "@/hooks/bms/useHistoricoBms";
import { useMedidas } from "@/hooks/bms/useLevantamentoBms";
import { useGravarModelos, useGuardarRascunho, useLevantado, usePrecosDeCasa, useRascunho } from "@/hooks/bms/useOrcamentoBms";
import { useEnviarProposta, usePropostaAnterior, useServicoCombinado } from "@/hooks/bms/usePercursoBms";
import { useContaPortaria, useGerencia } from "@/hooks/bms/usePortariaBms";
import { useGravarTrouxe, useTrouxe } from "@/hooks/bms/useTrouxeBms";
import { SERVICOS, type Negocio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio, type Humor } from "../../Predio";
import { JANELA, JanelaForm } from "../../contratos/JanelaForm";
import { hoje } from "../../contratos/regrasContratos";
import { ASPETO_SERVICO, BotaoLigeiro, BotaoPrincipal, BotaoSecundario, Carregando, Chip, ErroLeitura, TOM } from "../../pecas";
import { clienteComONome } from "../../regrasFluxo";
import { TEXTO_FALTA, oQueFalta } from "../regrasLevantamento";
import { somarDias } from "../../tarefas/regrasTarefas";
import { cadaQuanto, comIva, dinheiro, eUnica, inicioDaMudanca, mesesDe, type Periodicidade } from "../regrasPercurso";
import { useFichaDaProposta } from "@/hooks/bms/usePdfBms";
import { clientePdf } from "../pdf/CartaoPdf";
import { paraFicha, type ClientePdf } from "../pdf/regrasPdf";
import { aArrastar } from "./Arrastar";
import { ComoAvanca } from "./ComoAvanca";
import { JanelaParametros } from "./JanelaParametros";
import { PassoDocumento, type FolhaDaProposta } from "./PassoDocumento";
import { PassoEdificio } from "./PassoEdificio";
import { PassoEquipa } from "./PassoEquipa";
import { PassoLinhas } from "./PassoLinhas";
import { PassoMaterial } from "./PassoMaterial";
import { PassoPortaria } from "./PassoPortaria";
import { PassoPreco } from "./PassoPreco";
import { PassoServico } from "./PassoServico";
import { PassoVer } from "./PassoVer";
import { QuemVende, type Vende } from "./QuemVende";
import { acertarLevantamento, incluidos, orcamentoDaPropostaAnterior, orcamentoDaAvenca, orcamentoLivre, orcamentoNovo, resumir, trocarServico, type Levantado, type Orcamento, type Partida, type Passo, type Precos } from "./contas";
import { ChipMargem, type Mexer } from "./pecasOrcamento";
import { dadosDaProposta, diasParaResponder, mudarUnico, problemaDoOrcamento, resumirUnico, trocarModo, ultimoDia, unicoAtivo, unicoDaProposta } from "./unico";
import { acompanhar, aplicarConta, estadoDe, medir, mudarPortaria, problemaDaPortaria } from "./portaria";
import { VeCustos } from "./veCustos";

export interface PropsOrcamento {
  negocio: Negocio; fechar: () => void; /** O passo de onde se veio, para o primeiro passo também ter «Voltar». */ voltar?: () => void; enviada: (propostaId: string) => void;
  /** Já estava combinado com quem é cliente: o contrato ficou logo ativo. */ combinada?: (clienteId: string) => void;
  /** O que o cliente disse da proposta anterior: pediu um ajuste, ou não aceitou. */ resposta?: { ajuste: boolean; texto: string } | null;
  /** Voltar ao levantamento; falta enquanto a base não o tiver. */ rever?: () => void;
  /** Escolher o edifício de um trabalho de uma só vez, sem passar pelo levantamento. */ onde?: () => void;
  /** Abriu-se já para um trabalho de uma só vez. */ unico?: boolean;
  /** Abriu-se para escrever à mão, sem levantamento. */ livre?: boolean;
  /** A proposta que já se enviou neste negócio. */ anterior: string | null;
}
const IDS: string[] = [];

export function JanelaOrcamento({ anterior: ultima, ...props }: PropsOrcamento) {
  const n = props.negocio;
  // a que havia ao abrir: a que se acaba de enviar também passa a «anterior», e relê-la desmontava a janela antes de ela avisar
  const [anterior] = useState(ultima), [renova] = useState(ultima ? null : n.renova_contrato_id ?? null);
  const velho = useContratoRenovado(renova), p = usePropostaAnterior(anterior ?? velho.data?.proposta_id ?? null);
  // quem já tem um contrato a decorrer pode juntar um serviço sem passar outra vez pelo portal
  const contratos = useContratos(n.cliente_id ?? undefined), emVigor = (contratos.data ?? []).filter((c) => (c.estado === "ativo" || c.estado === "suspenso") && !eUnica(c.periodicidade_pagamento) && (!c.data_fim || c.data_fim >= hoje()));
  const rascunho = useRascunho(n.id), casa = usePrecosDeCasa(), lev = useLevantado(n, true);
  const [ids] = useState(() => (n.edificio_id ? [n.edificio_id] : IDS)), medidas = useMedidas(ids);
  // uma releitura que falhe a meio não fecha o que já está aberto
  const erro = [rascunho, p, velho].find((q) => q.error && q.data === undefined)?.error ?? casa.erro ?? lev.erro;
  if (erro || rascunho.isLoading || casa.aLer || lev.aLer || p.isLoading || velho.isLoading || contratos.isLoading || !(medidas.lidas || medidas.error)) {
    return (
      <JanelaForm semGravar larga titulo="Orçamento" etiqueta={n.titulo} erro={erro ? mensagemErro(erro) : null} aGravar={false} aoSubmeter={() => undefined} fechar={props.fechar} voltar={props.voltar}>
        {erro ? <BotaoSecundario type="button" onClick={() => { void rascunho.refetch(); void p.refetch(); void velho.refetch(); void casa.refetch(); lev.refetch(); }}>Tentar outra vez</BotaoSecundario> : <Carregando texto="A juntar tudo o que já sabemos…" />}
      </JanelaForm>
    );
  }
  const partida = (): { o: Orcamento; nota: string | null } => {
    const dia = hoje(), inicio = renova ? inicioDaMudanca(velho.data ?? null, dia) : undefined;
    const d: Partida = { titulo: n.titulo, servicos: n.servicos, valor: n.valor_mensal == null ? null : Number(n.valor_mensal), levantado: lev.levantado, precos: casa.precos, hoje: dia, mudar: inicio };
    const g = rascunho.data?.orcamento;
    // a avença que já se paga reparte-se pelas linhas: sem isto começava-se pelo que as contas dão, que é outro valor
    const deHoje = renova && !g && !p.data && n.servicos.length && Number(n.valor_mensal) > 0 ? Number(n.valor_mensal) : null;
    let o = g && (g.base ?? null) === anterior ? g : p.data && eUnica(p.data.periodicidade) ? daUnica(p.data, d, anterior) : p.data ? { ...orcamentoDaPropostaAnterior(p.data, d), base: anterior, intacto: true } : deHoje ? orcamentoDaAvenca(d, deHoje) : orcamentoNovo(d);
    if (props.livre || o.livre) o = orcamentoLivre(o, casa.precos.margem);
    if (props.unico) o = trocarModo(o, true, dia, casa.precos.margem);
    // responde-se a um pedido novo: a mensagem da proposta anterior já não serve
    if (o.intacto && props.resposta) o = { ...o, mensagem: "", intacto: false };
    // um orçamento começado antes de se saberem os custos ganha-os agora
    o = { ...o, taxas: { ...casa.precos.taxas, ...Object.fromEntries(Object.entries(o.taxas).filter(([, v]) => v)) } };
    // num trabalho de uma só vez as linhas do levantamento não contam: não se fala delas
    if (unicoAtivo(o)) return { o: acertarLevantamento(o, lev.incerto ? null : lev.levantado, casa.precos.margem).o, nota: null };
    if (o.livre) return { o, nota: null };
    if (lev.incerto) return { o, nota: "Não foi possível ler o desenho em 3D todo. As linhas ficaram como estavam: confere as áreas antes de enviar." };
    const a = acertarLevantamento(o, lev.levantado, casa.precos.margem), veioDeAntes = !!g || !!p.data;
    const partes = [a.entraram ? `${a.entraram === 1 ? "entrou 1 linha nova" : `entraram ${a.entraram} linhas novas`}` : "", a.sairam ? `${a.sairam === 1 ? "saiu 1 que já não existe" : `saíram ${a.sairam} que já não existem`}` : ""].filter(Boolean).join(" e ");
    return { o: a.o, nota: veioDeAntes && partes ? `Pelo levantamento, ${partes}. Confirma os valores.` : deHoje ? `O cliente paga hoje ${dinheiro(deHoje)} por mês. Está repartido pelas linhas: muda o que for preciso.` : !veioDeAntes && !renova && emVigor.length ? "Este cliente já tem avença. Tira as linhas que já lá estão, para não se cobrarem duas vezes." : null };
  };
  const antes = props.resposta && p.data ? { total: comIva(p.data.linhas.reduce((t, l) => t + Number(l.valor), 0) * mesesDe(p.data.periodicidade), Number(p.data.iva_taxa)), periodicidade: p.data.periodicidade } : null;
  const m = n.edificio_id ? medidas.porEdificio.get(n.edificio_id) : undefined;
  return (
    <Guiado
      {...props} partida={partida} levantado={lev.levantado} precos={casa.precos} precosGuardados={casa.guardados} semSql={!!rascunho.data?.semSql} semModelos={casa.semSql} versao={rascunho.data?.versao ?? null} acaba={velho.data?.data_fim ?? null} antes={antes}
      aviso={medidas.error ? `Não foi possível ler as medidas do edifício. ${mensagemErro(medidas.error)}` : null}
      semUnica={n.valor_unico === undefined} nova={!rascunho.data?.orcamento && !p.data && !renova}
      cliente={{ emVigor: emVigor.length > 0, combinar: emVigor.some((c) => c.combinado_em !== undefined), ajuste: !!n.renova_contrato_id }}
      faltaLevantar={(o) => { if (unicoAtivo(o)) return n.edificio_id ? null : "Falta dizer onde é."; if (o.livre) return null; const f = props.rever && lev.levantado && m ? oQueFalta(o.servicos, n.edificio_id, m) : null; return f ? TEXTO_FALTA[f] : null; }}
    />
  );
}

/** A última proposta foi de uma só vez, e o rascunho dela já não existe: refaz-se a partir do que seguiu. */
function daUnica(p: NonNullable<ReturnType<typeof usePropostaAnterior>["data"]>, d: Partida, base: string | null): Orcamento {
  const o = trocarModo({ ...orcamentoNovo(d), base, mensagem: p.mensagem ?? "", iva_taxa: Number(p.iva_taxa) }, true, d.hoje, d.precos.margem);
  return { ...(p.trabalho ? mudarUnico(o, () => unicoDaProposta({ ...p, trabalho: p.trabalho! }, d.hoje, d.precos.margem)) : o), intacto: true };
}

function Guiado({ negocio: n, resposta, fechar, voltar, enviada, combinada, cliente: ja, rever, onde, unico, livre, semUnica, nova, partida, levantado, precos, precosGuardados, semSql, semModelos, versao, acaba, antes, aviso, faltaLevantar }: Omit<PropsOrcamento, "anterior"> & {
  /** O que se sabe de quem já é cliente. */ cliente: { emVigor: boolean; combinar: boolean; ajuste: boolean };
  semUnica: boolean; /** Ainda não havia nada escrito. */ nova: boolean; partida: () => { o: Orcamento; nota: string | null }; levantado: Levantado | null; precos: Precos; precosGuardados: Partial<Precos> | null; semSql: boolean; semModelos: boolean; versao: number | null; acaba: string | null; antes: { total: number; periodicidade: Periodicidade } | null; aviso: string | null; faltaLevantar: (o: Orcamento) => string | null;
}) {
  const [inicio] = useState(partida), [o, setO] = useState(inicio.o), [nota, setNota] = useState(inicio.nota ?? aviso);
  const [passo, setPasso] = useState<Passo>(() => (livre && o.servicos[0]) || "edificio"), [vistos, setVistos] = useState<ReadonlySet<Passo>>(new Set(["edificio"])), [foco, setFoco] = useState<string | null>(null), [erro, setErro] = useState<string | null>(null), [aEnviar, setAEnviar] = useState(false);
  const { data: clientes, isLoading } = useClientes(), enviar = useEnviarProposta(), fecharNegocio = useServicoCombinado(), [combinado, setCombinado] = useState(false), [quemDisse, setQuemDisse] = useState(""), gravarModelos = useGravarModelos("Ficam para os próximos orçamentos");
  const guarda = useGuardarRascunho(n.id, { semSql, versao }), corpo = useRef<HTMLDivElement>(null), titulo = useRef<HTMLHeadingElement>(null);
  const [clienteEscolhido, setCliente] = useState<string | null>(null), [nome, setNome] = useState(n.titulo);
  const clienteId = n.cliente_id ?? clienteEscolhido ?? clienteComONome(n.titulo, clientes ?? [])?.id ?? "", nomeCliente = clientes?.find((c) => c.id === clienteId)?.nome ?? nome;

  // quem escolheu «uma só vez» antes de abrir já decidiu: isso fica guardado mesmo que feche sem escrever mais nada
  const { guardar } = guarda, [inicial] = useState(unico || livre ? null : o);
  const mexer: Mexer = (f) => { setErro(null); setFoco(null); setO((a) => { const x = calculo.aCalcular ? a : medir(a, conta), y = f(x); return y === x ? a : { ...y, intacto: false }; }); };

  // a portaria: quem faz as contas é a base; `v` é o orçamento com elas, e `o` é o que se guarda (sem custos lá dentro)
  const gerencia = useGerencia(), calculo = useContaPortaria(n.id, unicoAtivo(o) ? null : o), conta = calculo.conta, v = useMemo(() => aplicarConta(o, unicoAtivo(o) ? null : conta), [o, conta]), [valores, setValores] = useState(false);
  // o preço que se escolheu acompanha as horas e os feriados
  useEffect(() => { if (conta && !calculo.aCalcular) setO((x) => acompanhar(x, conta)); }, [conta, calculo.aCalcular]);
  const ivaPosto = useRef(!nova);
  useEffect(() => { if (!conta || ivaPosto.current) return; ivaPosto.current = true; setO((x) => (x.iva_taxa === conta.iva ? x : { ...x, iva_taxa: conta.iva })); }, [conta]);
  // de quem é o negócio: guarda-se logo que se escolhe
  const trouxe = useTrouxe(!!conta), escrita = trouxe.data?.escritas.find((e) => e.negocio_id === n.id), gravarTrouxe = useGravarTrouxe(), gravarCliente = useGravarCliente(), fichaDaProposta = useFichaDaProposta(), [vende, setVende] = useState<Partial<Vende>>({});
  const quem: Vende = { trouxe: escrita?.quem_id ?? null, ...vende, ninguem: !!o.portaria?.semAngariador };
  function mudarQuem(d: Partial<Vende>) {
    setErro(null);
    if (d.ninguem !== undefined) mexer((x) => mudarPortaria(x, { semAngariador: d.ninguem }));
    if (d.trouxe !== undefined) { const antes = quem.trouxe; setVende((x) => ({ ...x, trouxe: d.trouxe })); if (d.trouxe) setO((x) => mudarPortaria(x, { semAngariador: false })); gravarTrouxe.mutate({ negocio: n.id, quem: d.trouxe }, { onError: () => setVende((x) => ({ ...x, trouxe: antes })) }); }
  }

  const uma = unicoAtivo(o) ? o : null;
  const passos: { id: Passo; nome: string; Icone: LucideIcon }[] = uma ? [
    { id: "edificio", nome: "Edifício", Icone: Building2 }, { id: "equipa", nome: "Equipa", Icone: UsersRound }, { id: "material", nome: "Material", Icone: PackageOpen }, { id: "linhas", nome: "Preço", Icone: Coins }, { id: "documento", nome: "Proposta", Icone: FileText }, { id: "ver", nome: "Ver e enviar", Icone: Eye },
  ] : [
    { id: "edificio", nome: o.livre && !levantado ? "Serviços" : "Edifício", Icone: Building2 }, ...o.servicos.map((s) => ({ id: s as Passo, nome: SERVICOS.find((x) => x.id === s)!.nome, Icone: ASPETO_SERVICO[s].Icone })), { id: "linhas", nome: "Linhas", Icone: ListChecks }, { id: "documento", nome: "Proposta", Icone: FileText }, { id: "ver", nome: "Ver e enviar", Icone: Eye },
  ];
  const k = Math.max(0, passos.findIndex((p) => p.id === passo)), ru = uma ? resumirUnico(uma) : null, t = ru ? { ...ru, semPreco: 0 } : resumir(v, incluidos(v)), meses = uma ? 1 : mesesDe(o.periodicidade), falta = faltaLevantar(o);
  // o que mudou guarda-se, com o preço que se vê; abrir e fechar sem mexer não deixa rasto
  const porFazer = t.semPreco > 0 && v.conta?.estado === "pode";
  const total = t.preco || null, aEspera = !uma && calculo.aCalcular;
  useEffect(() => { if (o !== inicial) guardar(aEspera ? o : { ...o, total }); }, [o, inicial, total, aEspera, guardar]);
  // `soEnviar`: trava o envio, mas não o PDF
  const problemaDe = (): { passo: Passo; texto: string; item?: string; soEnviar?: boolean } | null => {
    if (!clienteId && !nome.trim()) return { passo: "edificio", texto: "Escreve o nome do cliente." };
    if (falta) return { passo: "edificio", texto: falta };
    if (uma && passo === "ver" && semUnica) return { passo: "ver", soEnviar: true, texto: "Falta correr o SQL «BMG 58». O que escreveste está guardado." };
    const daPortaria = uma ? null : problemaDaPortaria(v), resto = problemaDoOrcamento(v, hoje()), ordem = (x: { passo: Passo } | null) => (x ? passos.findIndex((p) => p.id === x.passo) : Infinity);
    if (daPortaria && ordem(daPortaria) <= ordem(resto)) return daPortaria;
    if (resto) return resto;
    if (uma || !o.servicos.includes("concierge")) return null;
    if (calculo.erro) return { passo: "concierge", texto: `Não foi possível fazer as contas da portaria. ${mensagemErro(calculo.erro)}` };
    if (calculo.aCalcular) return { passo: "ver", texto: "As contas da portaria ainda estão a ser feitas. Espera um instante." };
    if (!conta || !trouxe.data) return null;
    return !quem.trouxe && !quem.ninguem ? { passo: "ver", soEnviar: true, texto: "Diz quem trouxe este negócio." } : null;
  };
  const porResolver = problemaDe(), iFalta = porResolver ? passos.findIndex((p) => p.id === porResolver.passo) : passos.length;
  const humor: Humor = t.preco && (!gerencia || conta) ? "feliz" : !t.preco ? "dorme" : t.margem == null ? "assim" : t.margem < 10 ? "triste" : t.margem < 20 ? "assim" : "feliz";

  function ir(p: Passo, item?: string | null) {
    setPasso(p); setVistos((v) => new Set(v).add(p)); setFoco(item ?? null); setErro(null);
    if (!item) corpo.current?.scrollTo({ top: 0 });
    titulo.current?.focus({ preventScroll: true });
  }
  function seguinte() {
    // só trava no que falta neste passo ou antes dele; o resto diz-se quando lá se chegar
    if (porResolver && iFalta <= k) { ir(porResolver.passo, porResolver.item); setErro(porResolver.texto); return; }
    if (k < passos.length - 1) { ir(passos[k + 1]!.id); return; }
    void submeter();
  }
  async function submeter() {
    const podeCombinar = combinado && !!combinada && ja.combinar;
    if (podeCombinar && quemDisse.replace(/\s/g, "").length < 3) { setErro("Escreve o nome de quem disse que sim."); document.getElementById("ca-quem")?.focus(); return; }
    setAEnviar(true); setErro(null);
    try {
      // a base confere o que segue com o que está guardado: primeiro guarda-se
      if (conta || o.livre) { guardar({ ...o, total }); if (!(await guarda.gravarJa())) { setErro("Não foi possível guardar o orçamento. Tenta outra vez antes de enviar."); setAEnviar(false); return; } }
      if (podeCombinar) {
        await fecharNegocio.mutateAsync({ negocioId: n.id, quem: quemDisse.trim(), dados: dadosDaProposta(v, semSql, hoje()) });
        combinada(clienteId);
        return;
      }
      const id = await enviar.mutateAsync({ negocioId: n.id, clienteId: clienteId || null, clienteNome: clienteId ? null : nome.trim(), dados: dadosDaProposta(v, semSql, hoje()) });
      // o cliente acabou de ser criado só com o nome: passa a ter os dados que já se tinham escrito
      if (!clienteId && o.para) await fichaDaProposta.mutateAsync({ propostaId: id, dados: paraFicha(o.para) }).catch(() => undefined);
      // o rascunho fica preso à proposta que seguiu: se o cliente pedir um ajuste, os custos e as margens ainda cá estão
      guardar({ ...o, base: id, intacto: true });
      await guarda.gravarJa();
      enviada(id);
    } catch (e) { const m = mensagemErro(e); setErro(/quem fecha/.test(m) ? "Falta correr o SQL «BMG 66». O orçamento está guardado." : m); setAEnviar(false); }
  }
  async function guardarPara(c: ClientePdf) {
    if (clienteId) return gravarCliente.mutateAsync({ id: clienteId, dados: paraFicha(c) });
    setNome(c.nome.trim()); setO((x) => ({ ...x, para: c }));
  }
  /** Sai daqui para outra janela, com o que se escreveu já guardado. */
  async function sairPara(ir?: () => void) {
    if (await guarda.gravarJa()) ir?.(); else setErro("Não foi possível guardar o que já escreveste. Tenta outra vez antes de sair daqui.");
  }
  const mudouPrecos = gerencia && !semModelos && !uma && (o.servicos.some((s) => o.taxas[s] && o.taxas[s] !== precosGuardados?.taxas?.[s]) || (o.servicos.includes("limpeza") && o.ritmo !== (precosGuardados?.ritmo ?? precos.ritmo)));
  const validade = somarDias(hoje(), diasParaResponder(o, hoje()) || 30);
  const folha: FolhaDaProposta = { semente: n.id, cliente: nomeCliente, edificio: levantado?.edificio ?? null, hoje: hoje(), valor: { valor_mes: t.preco, meses, iva_taxa: o.iva_taxa, validade, ...(uma ? { periodicidade: "Única" as const, data_inicio: uma.unico.dia || hoje(), data_fim: ultimoDia(uma.unico), duracao_meses: 1 } : { periodicidade: o.periodicidade, data_inicio: o.data_inicio || hoje(), duracao_meses: o.duracao_meses }) } };
  const daResposta = resposta && (passo === "edificio" || passo === "documento" || passo === "ver") ? (
    <div className={cn("rounded-3xl px-5 py-4", resposta.ajuste ? TOM.azul : TOM.aviso)}><p className="text-[13px] font-semibold">{resposta.ajuste ? "O cliente pediu" : "O cliente não aceitou"}</p><p className="whitespace-pre-line break-words text-base font-bold">{resposta.texto}</p></div>
  ) : null;

  if (valores) return <JanelaParametros fechar={() => setValores(false)} voltar={() => setValores(false)} />;
  return (
    <VeCustos.Provider value={gerencia}><Dialog open onOpenChange={(sim) => !sim && !aEnviar && fechar()}>
      <DialogContent closeLabel="Fechar" onEscapeKeyDown={(e) => { if (aArrastar()) e.preventDefault(); }} onInteractOutside={(e) => e.preventDefault()} className={cn("flex h-[96dvh] flex-col gap-0 overflow-hidden p-0 sm:h-[94dvh]", JANELA, "max-h-[96dvh] sm:max-h-[94dvh] sm:max-w-5xl")}>
        <header className="space-y-4 px-4 pb-4 pt-4 sm:px-6 sm:pt-6">
          <div className="flex items-center gap-3 pr-12">
            <Predio semente={n.id} humor={humor} className="h-12 sm:h-14" />
            <div className="min-w-0 flex-1">
              <DialogTitle ref={titulo} tabIndex={-1} className="break-words text-left text-xl leading-tight outline-none sm:text-2xl">{n.titulo}</DialogTitle>
              <DialogDescription className="flex items-center gap-1.5 text-left text-sm"><span>Orçamento, passo {k + 1} de {passos.length}</span>{!semSql ? <Guardado estado={guarda.estado} /> : null}</DialogDescription>
            </div>
          </div>
          <nav aria-label="Os passos do orçamento">
            <ol className="flex sm:gap-1">
              {passos.map((p, i) => {
                const agora = i === k, feito = vistos.has(p.id) && i < iFalta && !agora;
                return (
                  <li key={p.id} className={cn(agora ? "min-w-0 flex-[2]" : "min-w-11 flex-1", "sm:min-w-0 lg:flex-auto", agora && "sm:flex-[4]")}>
                    <button type="button" aria-current={agora ? "step" : undefined} aria-label={`${p.nome}${feito ? ", pronto" : ""}`} onClick={() => ir(p.id)} className={cn("bms-mola flex h-12 w-full min-w-0 items-center justify-center gap-2 rounded-full px-2 text-sm font-bold", agora ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-card")}>
                      {feito ? <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full", TOM.menta)}><Check className="h-3.5 w-3.5" aria-hidden="true" /></span> : <p.Icone className={cn("h-4 w-4 shrink-0", agora && "max-sm:hidden")} aria-hidden="true" />}<span className={cn("truncate", !agora && "max-lg:hidden")}>{p.nome}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
        </header>
        <div ref={corpo} className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-10 pt-3 sm:px-6">
          <fieldset disabled={aEnviar} className="mx-auto min-w-0 max-w-3xl space-y-6">
            {guarda.estado === "conflito" ? <div role="alert" className={cn("flex flex-wrap items-center justify-between gap-3 rounded-3xl px-5 py-4", TOM.aviso)}><p className="min-w-0 flex-1 basis-60 text-sm font-semibold">Outra pessoa também está a mexer neste orçamento. O que mudares aqui não se está a guardar.</p><BotaoSecundario type="button" onClick={() => void guarda.ficarComEste(o)}>Ficar com o meu</BotaoSecundario></div> : null}
            {guarda.estado === "erro" ? <div role="alert" className={cn("flex flex-wrap items-center justify-between gap-3 rounded-3xl px-5 py-4", TOM.alerta)}><p className="min-w-0 flex-1 basis-60 text-sm font-semibold">Isto ainda não ficou guardado. {guarda.erro}</p><BotaoSecundario type="button" onClick={() => void guarda.gravarJa()}>Tentar outra vez</BotaoSecundario></div> : null}
            {nota ? <div role="status" className={cn("flex items-center gap-3 rounded-3xl py-2 pl-5 pr-2", TOM.azul)}><p className="min-w-0 flex-1 text-sm font-semibold">{nota}</p><BotaoLigeiro type="button" onClick={() => setNota(null)}>Está bem</BotaoLigeiro></div> : null}
            {daResposta}
            <div key={passo} className="bms-entra">
              {passo === "edificio" ? (
                <PassoEdificio
                  semente={n.id} o={v} levantado={levantado} falta={falta} rever={rever ? () => void sairPara(rever) : undefined} onde={onde ? () => void sairPara(onde) : undefined} semUnica={semUnica} levantar={rever ? () => { const y = { ...o, livre: false }; setO(y); guardar(y); void sairPara(rever); } : undefined} modo={ja.ajuste ? undefined : (sim) => { mexer((x) => trocarModo(x, sim, hoje(), precos.margem)); setVistos(new Set(["edificio"])); }} tocar={(s) => mexer((x) => { const y = trocarServico(x, s, levantado, precos.margem); return y.livre ? orcamentoLivre(y, precos.margem, s === "concierge" && !x.itens.some((i) => i.servico === s)) : y; })}
                  cliente={n.cliente_id ? null : { id: clienteId, nome, opcoes: clientes ?? [], escolher: setCliente, escrever: (x) => { setNome(x); setErro(null); } }}
                />
              ) : uma && passo === "equipa" ? <PassoEquipa o={uma} mexer={mexer} hoje={hoje()} item={foco} />
                : uma && passo === "material" ? <PassoMaterial o={uma} mexer={mexer} item={foco} />
                : uma && passo === "linhas" ? <PassoPreco hoje={hoje()} o={uma} mexer={mexer} abrir={ir} antes={antes?.total ?? null} />
                : passo === "equipa" || passo === "material" ? null
                : passo === "linhas" ? <PassoLinhas o={v} mexer={mexer} hoje={hoje()} acaba={acaba} antes={antes} abrir={ir} />
                : passo === "documento" ? <PassoDocumento o={v} mexer={mexer} resposta={!!resposta} irPara={ir} item={foco} folha={folha} />
                : passo === "ver" ? <div className="space-y-8">{conta && trouxe.data ? <QuemVende pessoas={trouxe.data.pessoas} valor={quem} nomes={{ trouxe: escrita?.quem }} preso={!!o.base && !gerencia} erro={gravarTrouxe.error ?? null} mudar={mudarQuem} /> : null}{ja.emVigor ? <ComoAvanca negocioId={n.id} combinado={combinado} mudar={(x) => { setCombinado(x); setErro(null); }} quem={quemDisse} escrever={(x) => { setQuemDisse(x); setErro(null); }} contacto={clientes?.find((c) => c.id === clienteId)?.contacto_nome ?? null} inicio={folha.valor.data_inicio} unico={!!uma} ajuste={ja.ajuste} podeCombinar={ja.combinar && !!combinada} /> : null}{combinado ? null : <PassoVer pdf={{ cliente: (!clienteId && o.para) || clientePdf(nomeCliente, clientes?.find((c) => c.id === clienteId), n), falta: porResolver && !porResolver.soEnviar ? porResolver.texto : null, naFicha: !!clienteId, guardar: guardarPara }} o={v} folha={folha} contacto={clientes?.find((c) => c.id === clienteId)?.contacto_nome ?? null} tituloNegocio={n.titulo} semSql={semSql} semUnica={semUnica} resposta={!!resposta} />}</div>
                : passo === "concierge" && v.conta ? <PassoPortaria negocioId={n.id} o={{ ...v, conta: v.conta }} aCalcular={calculo.aCalcular} erro={calculo.erro} mexer={mexer} item={foco} valores={gerencia ? () => setValores(true) : undefined} />
                : passo === "concierge" && calculo.aCalcular ? <Carregando texto="A fazer as contas…" />
                : passo === "concierge" && calculo.erro ? <div className="space-y-3"><ErroLeitura erro={calculo.erro} /><BotaoSecundario type="button" onClick={() => void calculo.refetch()}>Tentar outra vez</BotaoSecundario></div>
                : <PassoServico valores={passo === "concierge" && gerencia && calculo.porPreencher ? () => setValores(true) : undefined} s={passo} o={v} mexer={mexer} margem={precos.margem} item={foco} rever={rever ? () => void sairPara(rever) : undefined} guardarPrecos={mudouPrecos ? () => gravarModelos.mutate({ precos: { taxas: { ...precosGuardados?.taxas, ...o.taxas }, ritmo: o.ritmo, margem: precos.margem } }, { onError: (e) => setErro(mensagemErro(e)) }) : undefined} />}
            </div>
          </fieldset>
        </div>
        <footer className="space-y-2 bg-card px-4 py-3 shadow-[0_-12px_28px_-18px_rgba(34,38,90,0.25)] sm:px-6 sm:py-4">
          {erro ? <p role="alert" className="text-sm font-semibold text-destructive">{erro}</p> : null}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
              <p className="min-w-0"><span className="block text-2xl font-bold leading-tight tabular-nums">{t.preco ? dinheiro(t.preco) : "—"}</span><span className="block text-xs text-muted-foreground">{uma ? "uma só vez" : "por mês"}, sem IVA{t.semPreco && t.preco ? `. ${t.semPreco === 1 ? "Falta 1 linha" : `Faltam ${t.semPreco} linhas`}` : ""}</span></p>
              {t.preco && v.conta ? <div className="flex flex-col items-start gap-1"><Chip tom={calculo.aCalcular || porFazer ? "neutro" : estadoDe(v.conta).tom}>{calculo.aCalcular ? "A fazer as contas…" : porFazer ? "Por acabar" : estadoDe(v.conta).texto}</Chip>{gerencia && v.conta.custos ? <span className="text-xs tabular-nums text-muted-foreground">margem de {(v.conta.custos.margem_pct * 100).toLocaleString("pt-PT", { maximumFractionDigits: 1 })}%{o.servicos.length > 1 ? " na portaria" : ""}{v.conta.final > 0 ? `, ${((v.conta.custos.margem + v.conta.custos.estrutura) / v.conta.final * 100).toLocaleString("pt-PT", { maximumFractionDigits: 1 })}% antes da estrutura` : ""}</span> : null}</div> : t.preco && gerencia ? <div className="flex flex-col items-start gap-1"><ChipMargem custo={t.semCusto ? null : t.custo} preco={t.preco} /><span className="text-xs tabular-nums text-muted-foreground">custa {dinheiro(t.custo)}</span></div> : null}
            </div>
            <div className="flex gap-2 max-sm:w-full">
              {k > 0 || voltar ? <BotaoSecundario type="button" disabled={aEnviar} onClick={() => (k > 0 ? ir(passos[k - 1]!.id) : void sairPara(voltar))} aria-label="Voltar ao passo anterior"><ArrowLeft className="h-4 w-4" aria-hidden="true" /><span className="max-sm:sr-only">Voltar</span></BotaoSecundario> : null}
              <BotaoPrincipal type="button" disabled={aEnviar || isLoading} onClick={seguinte} className="max-sm:flex-1">
                {aEnviar ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{combinado ? "A gravar…" : "A enviar…"}</> : k < passos.length - 1 ? <>{passos[k + 1]!.nome}<ArrowRight className="h-4 w-4" aria-hidden="true" /></> : combinado ? <><Handshake className="h-4 w-4" aria-hidden="true" />{uma ? "Marcar o trabalho" : ja.ajuste ? "Mudar a avença" : "Juntar o serviço"}</> : <><Send className="h-4 w-4" aria-hidden="true" />Enviar para o portal</>}
              </BotaoPrincipal>
            </div>
          </div>
        </footer>
      </DialogContent>
    </Dialog></VeCustos.Provider>
  );
}

function Guardado({ estado }: { estado: "guardado" | "a_guardar" | "erro" | "conflito" }) {
  if (estado === "a_guardar") return <span className="text-muted-foreground">· a guardar…</span>;
  if (estado === "guardado") return <span className="text-muted-foreground">· guardado</span>;
  return <span className="inline-flex items-center gap-1 font-semibold text-destructive">· <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />por guardar</span>;
}
