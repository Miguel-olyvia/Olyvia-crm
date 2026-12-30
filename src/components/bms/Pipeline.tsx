// O Pipeline da BMG Services (especificação, secções 3 e 4.2). 22/12/2026: ligar › levantamento › orçamento › proposta no portal › contrato e
// pagamento › em serviço, e em cada negócio um só botão com o que vem a seguir. O cliente aceita, assina e avisa que pagou na página
// dele; quando a BMG Services confirma o dinheiro, o serviço começa e a app leva à ficha do cliente. Regras em regrasFluxo.ts.
// Computador: um quadro com os seis passos (duas filas de três, ou uma só num ecrã muito largo). Tablet e telemóvel: um passo de cada vez, sem scroll para o lado.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, BellRing, Box, Calculator, ChevronRight, Inbox, Plus, Search, UserRound } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useOrgContexto } from "@/hooks/useOrgContexto";
import { useClientes, useOrgAtivaBms } from "@/hooks/bms/useBms";
import { useEntradasPorJuntar } from "@/hooks/bms/useEntradasBms";
import { useGerencia, useOrcamentos } from "@/hooks/bms/usePortariaBms";
import { useTarefasEmServico } from "@/hooks/bms/useEmServicoBms";
import { useVendasBms } from "@/hooks/bms/useVendasBms";
import { NOME_TIPO_EDIFICIO, euros, type Negocio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { AcoesVenda, abrirSeguinte, podeOrcamentarJa, useOrcamentarJa, type Aberto } from "./percurso/AcoesVenda";
import { ICONE_SEGUINTE, TOM_PASSO } from "./percurso/iconesVenda";
import { NumerosPipeline } from "./percurso/NumerosPipeline";
import { JanelaParametros } from "./percurso/orcamento/JanelaParametros";
import { Orcamentos } from "./percurso/orcamentos/Orcamentos";
import { PorFechar } from "./percurso/porFechar/PorFechar";
import { horaDeVoltar, procurarNegocios } from "./percurso/regrasHistorico";
import { esperaChamada, primeiroQuemEspera } from "./percurso/regrasEntradas";
import { resumoDoNegocio } from "./percurso/regrasLevantamento";
import { Festa, useFesta } from "./jogo/Festa";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, Cabecalho, CARTAO, Carregando, ChipServico, ErroLeitura, Pastilhas, TOM, Vazio, ordem, type Tom } from "./pecas";
import { aCorrer, fraseDoServico, resumoDoPasso, tarefasDoNegocio, type ACorrer } from "./servico/regrasServico";
import { PASSOS_A_MAO, PASSOS_VENDA, avisoDoNegocio, clienteEspera, ordenarPorUrgencia, type PassoVenda, type Seguinte } from "./regrasFluxo";

interface AvisoCartao { texto: string; tom: Tom; urgente: boolean; /** Há alguém lá agora. */ vivo?: boolean }

export function Pipeline() {
  const org = useOrgAtivaBms();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const podeEditar = useOrgContexto(org).tipoNegocio === "gestao_fm";
  const v = useVendasBms(), { negocios, isLoading, error, vendas, vias, levantamento, entrada, dia, aviso, seguinte, passo } = v;
  const porJuntar = useEntradasPorJuntar(podeEditar && entrada.tem);
  const { data: clientes } = useClientes();
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [passoMovel, setPassoMovel] = useState<PassoVenda>(() => PASSOS_VENDA.find((p) => p.id === params.get("passo"))?.id ?? "ligar");
  const [verPerdidos, setVerPerdidos] = useState(false), [texto, setTexto] = useState("");
  const { quando, festejar } = useFesta(), ver = podeEditar ? params.get("ver") : null, fechar = ver === "por-fechar", orcamentos = ver === "orcamentos";
  const gerencia = useGerencia(), pedidos = useOrcamentos(podeEditar && gerencia).data?.pedidos, [valores, setValores] = useState(false), ja = useOrcamentarJa(v, setAberto);
  const porAprovar = useMemo(() => { const vistos = new Set<string>(); return (pedidos ?? []).filter((p) => !vistos.has(p.negocio_id) && vistos.add(p.negocio_id) && p.aprovado === null).length; }, [pedidos]);
  // sem as duas vias na base, o passo do levantamento não tem o que mostrar
  const passos = vias.lidas && !vias.tem ? PASSOS_A_MAO : PASSOS_VENDA;

  const { porPasso, perdidos } = useMemo(() => {
    const m = new Map<PassoVenda, Negocio[]>(PASSOS_VENDA.map((p) => [p.id, []]));
    const fora: Negocio[] = [];
    for (const n of negocios ?? []) {
      const p = passo(n);
      if (p) m.get(p)!.push(n);
      else fora.push(n);
    }
    for (const [p, l] of m) m.set(p, ordenarPorUrgencia(l, (n) => aviso(n)?.urgente ?? false));
    for (const [k, l] of m) m.set(k, primeiroQuemEspera(l));
    // primeiro os que já é altura de voltar a tentar
    return { porPasso: m, perdidos: ordenarPorUrgencia(fora, (n) => horaDeVoltar(n, dia)) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `passo` e `aviso` só leem o que está aqui
  }, [negocios, vendas.porNegocio, vendas.lidas, vias.tem, dia, levantamento.porEdificio, levantamento.lidas, levantamento.semSql, levantamento.error]);
  const esperam = podeEditar ? (negocios ?? []).filter((n) => (esperaChamada(n) || clienteEspera(n, v.situacao(n))) && passo(n) !== passoMovel) : [];
  const nomeCliente = useMemo(() => new Map((clientes ?? []).map((c) => [c.id, c.nome])), [clientes]);
  const achados = texto.trim() ? procurarNegocios(negocios ?? [], texto, (id) => nomeCliente.get(id)) : null, aVoltar = perdidos.filter((n) => horaDeVoltar(n, dia)).length;
  const emConversa = (["ligar", "levantamento", "orcamento", "proposta", "contrato"] as const).reduce((s, p) => s + porPasso.get(p)!.length, 0);
  const mensal = porPasso.get("servico")!.reduce((s, n) => s + (n.valor_mensal ?? 0), 0);

  function seguir(n: Negocio) {
    const a = abrirSeguinte(v, n);
    if (!a) return;
    if ("ir" in a) navigate(a.ir); else setAberto(a);
  }
  // `?negocio=<id>` (da ficha do cliente) abre logo o que esse negócio pede. Espera que esteja tudo lido, e o endereço fica limpo.
  const pedido = params.get("negocio"), tratado = useRef<string | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- corre sempre: `tratado` garante que cada pedido só se abre uma vez
  useEffect(() => {
    if (!pedido) { tratado.current = null; return; }
    if (tratado.current === pedido || !negocios || !(v.lido || v.erroParcial)) return;
    const n = negocios.find((x) => x.id === pedido);
    if (!n && v.aReler) return; // acabado de criar noutro ecrã: espera pela leitura nova
    tratado.current = pedido;
    if (n) { const p = passo(n), a = podeEditar ? abrirSeguinte(v, n) : null; if (p) setPassoMovel(p); setAberto(a && !("ir" in a) ? a : { que: "ficha", negocio: n }); }
    setParams((x) => { const y = new URLSearchParams(x); y.delete("negocio"); return y; }, { replace: true });
  });
  const comecou = (clienteId: string) => { setAberto(null); festejar(); window.setTimeout(() => navigate(`/bmg/clientes/${clienteId}`), 1100); };
  // em serviço, cada cartão diz quem lá está agora e o que vem a seguir
  const emServico = porPasso.get("servico")!, tarefas = useTarefasEmServico(podeEditar && emServico.length > 0);
  const correr = useMemo(() => { const m = new Map<string, ACorrer>(), agora = new Date(); if (tarefas.data) for (const n of emServico) m.set(n.id, aCorrer(tarefasDoNegocio(n, tarefas.data), agora)); return m; }, [emServico, tarefas.data]);
  const avisar = (n: Negocio): AvisoCartao | null => { const a = aviso(n), r = correr.get(n.id), f = r && fraseDoServico(r, dia); return a ?? (f ? { urgente: false, ...f } : null); };
  const abrirCartao = (n: Negocio) => setAberto({ que: podeEditar && passo(n) === "servico" && n.cliente_id ? "acompanhar" : "ficha", negocio: n });
  const dica = (p: (typeof PASSOS_VENDA)[number]) => (p.id === "servico" && resumoDoPasso([...correr.values()])) || p.dica;
  const lista = (itens: Negocio[], vazio: string, comPasso = false) => (
    <ListaNegocios
      passo={comPasso ? (n) => PASSOS_VENDA.find((p) => p.id === passo(n))?.nome ?? "Perdido" : undefined}
      itens={itens} vazio={vazio} nomeCliente={nomeCliente} podeEditar={podeEditar} seguinte={seguinte} aviso={avisar}
      medidas={(n) => { const m = v.medidasDe(n); return m ? resumoDoNegocio(n, m) : ""; }}
      abrir={abrirCartao} seguir={seguir} orcamentar={(n) => (podeEditar && podeOrcamentarJa(v, n) ? () => ja.orcamentar(n) : null)} aAbrir={ja.aAbrir}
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
      ) : v.erroParcial || porJuntar.error || tarefas.error ? <ErroLeitura erro={v.erroParcial ?? porJuntar.error ?? tarefas.error} /> : null}
      {podeEditar ? <Pastilhas rotulo="O que ver" valor={fechar ? "por-fechar" : orcamentos ? "orcamentos" : "curso"} aoMudar={(x) => setParams((p) => { const y = new URLSearchParams(p); if (x === "curso") y.delete("ver"); else y.set("ver", x); return y; })} opcoes={[{ id: "curso", nome: "Em curso" }, { id: "orcamentos", nome: "Orçamentos", n: porAprovar || undefined }, { id: "por-fechar", nome: "Propostas por fechar" }]} /> : null}
      {fechar ? <PorFechar podeEditar={podeEditar} abrirNegocio={(id) => setParams((p) => { const y = new URLSearchParams(p); y.set("negocio", id); return y; })} /> : isLoading ? <Carregando /> : orcamentos && negocios ? <Orcamentos negocios={v.todos ?? negocios} nomeCliente={nomeCliente} valores={gerencia ? () => setValores(true) : undefined} abrir={(n, estado) => setAberto(estado === "rascunho" || estado === "aprovacao" ? { que: "orcamento", negocio: n } : { que: "ficha", negocio: n })} /> : error ? <ErroLeitura erro={error} /> : (negocios ?? []).length === 0 ? (
        <Vazio
          titulo="Ainda não há leads"
          texto="Basta um nome e um contacto. O resto junta-se pelo caminho."
          acao={podeEditar ? <BotaoPrincipal onClick={() => setAberto({ que: "novo" })}>Criar o primeiro</BotaoPrincipal> : undefined}
        />
      ) : (
        <>
          <div className="relative sm:max-w-sm">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="search" aria-label="Procurar no Pipeline" placeholder="Nome, contacto ou telefone" value={texto} onChange={(e) => setTexto(e.target.value)} className="h-11 rounded-full border-0 bg-card pl-10 shadow-sm" />
          </div>
          {achados ? (
            <section aria-label="O que se encontrou" className="space-y-3">
              <p role="status" className="px-1 text-sm text-muted-foreground">{achados.length === 0 ? "Não se encontrou nada." : achados.length === 1 ? "1 negócio" : `${achados.length} negócios`}</p>
              {achados.length ? <div className="xl:max-w-3xl">{lista(achados, "", true)}</div> : null}
            </section>
          ) : null}
          <div className={cn("space-y-4 xl:hidden", achados && "hidden")}>
            {esperam[0] ? (
              // no telemóvel só se vê um passo de cada vez: quem respondeu noutro passo não pode passar despercebido
              <button type="button" onClick={() => setPassoMovel(passo(esperam[0]!)!)} className={cn("bms-mola flex min-h-14 w-full items-center gap-3 rounded-3xl px-4 py-3 text-left", TOM.azul)}>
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

          <div className={cn("hidden gap-3 xl:grid-cols-3 min-[1700px]:grid-cols-6", !achados && "xl:grid")}>
            {passos.map((p, i) => (
              <section key={p.id} aria-label={p.nome} className="bms-entra flex min-h-[14rem] min-w-0 flex-col gap-3 rounded-[2rem] bg-[hsl(var(--muted)/0.65)] p-3" style={ordem(i)}>
                <div className="flex items-center justify-between gap-2 px-2 pt-1">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold leading-tight">{p.nome}</h2>
                    <p className="truncate text-xs text-muted-foreground">{dica(p)}</p>
                  </div>
                  <span className={cn("grid h-8 min-w-8 place-items-center rounded-full px-2 text-sm font-bold tabular-nums", TOM[TOM_PASSO[p.id]])}>{porPasso.get(p.id)!.length}</span>
                </div>
                {lista(porPasso.get(p.id)!, "Nada aqui por agora.")}
              </section>
            ))}
          </div>

          {podeEditar && !achados ? <NumerosPipeline negocios={v.todos ?? []} dia={dia} /> : null}

          {perdidos.length > 0 && !achados ? (
            <div className="space-y-3">
              <BotaoLigeiro type="button" aria-expanded={verPerdidos} onClick={() => setVerPerdidos((v) => !v)}>
                {verPerdidos ? "Esconder os perdidos" : perdidos.length === 1 ? "Ver 1 negócio perdido" : `Ver ${perdidos.length} negócios perdidos`}{!verPerdidos && aVoltar ? ` · ${aVoltar} para voltar a falar` : ""}
              </BotaoLigeiro>
              {verPerdidos ? <div className="max-w-md">{lista(perdidos, "")}</div> : null}
            </div>
          ) : null}
        </>
      )}

      {valores ? <JanelaParametros fechar={() => setValores(false)} /> : null}
      <AcoesVenda v={v} aberto={aberto} mudar={setAberto} podeEditar={podeEditar} festejar={festejar} comecou={comecou} />
    </div>
  );
}

function ListaNegocios({ passo, itens, vazio, nomeCliente, podeEditar, seguinte, aviso, medidas, abrir, seguir, orcamentar, aAbrir }: {
  /** Ir já para o orçamento, sem levantamento; `null` quando não faz sentido. */ orcamentar: (n: Negocio) => (() => void) | null; aAbrir: string | null;
  medidas: (n: Negocio) => string; /** Na pesquisa os passos vêm misturados: cada cartão diz o seu. */ passo?: (n: Negocio) => string;
  itens: Negocio[]; vazio: string; nomeCliente: Map<string, string>; podeEditar: boolean;
  seguinte: (n: Negocio) => Seguinte | null; aviso: (n: Negocio) => AvisoCartao | null; abrir: (n: Negocio) => void; seguir: (n: Negocio) => void;
}) {
  if (itens.length === 0) return <p className="px-2 py-6 text-center text-sm text-muted-foreground">{vazio}</p>;
  return (
    <ul className="grid gap-3 sm:max-xl:grid-cols-2">
      {itens.map((n, i) => {
        const s = seguinte(n);
        const a = aviso(n), ja = orcamentar(n);
        const Icone = s ? ICONE_SEGUINTE[s.tipo] : undefined;
        const quem = n.cliente_id ? nomeCliente.get(n.cliente_id) : n.contacto_nome;
        return (
          <li key={n.id} className={cn(CARTAO, "bms-mola bms-levanta bms-entra flex min-w-0 flex-col gap-3 p-4 [container-type:inline-size]")} style={ordem(i)}>
            <button type="button" onClick={() => abrir(n)} className="min-h-11 rounded-2xl text-left">
              {passo ? <span className="mb-0.5 block text-xs font-bold text-primary">{passo(n)}</span> : null}
              <span className="block break-words text-base font-bold leading-snug">{n.titulo}</span>
              {quem && quem !== n.titulo ? <span className="mt-0.5 block truncate text-sm text-muted-foreground">{quem}</span> : null}
              {medidas(n) || n.tipo_edificio ? <span className="mt-0.5 block text-sm text-muted-foreground">{[n.tipo_edificio ? NOME_TIPO_EDIFICIO[n.tipo_edificio] : "", medidas(n)].filter(Boolean).join(" · ")}</span> : null}
              {a ? <span className={cn("mt-2 flex w-fit max-w-full items-center gap-2 rounded-2xl px-2.5 py-1 text-xs font-bold", TOM[a.tom])}>{a.vivo ? <span aria-hidden="true" className="bms-pulsa ml-0.5 h-2.5 w-2.5 shrink-0 rounded-full bg-[hsl(var(--bms-menta-t))]" /> : null}<span className="line-clamp-3 min-w-0 break-words">{a.texto}</span></span> : null}
              <span className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="flex gap-1">{n.servicos.map((x) => <ChipServico key={x} servico={x} curto />)}</span>
                {n.valor_unico ? <span className="whitespace-nowrap text-sm font-bold tabular-nums">{euros(Number(n.valor_unico)).replace(",00", "")}<span className="font-medium text-muted-foreground"> uma vez</span></span> : n.valor_mensal ? <span className="whitespace-nowrap text-sm font-bold tabular-nums">{euros(n.valor_mensal).replace(",00", "")}<span className="font-medium text-muted-foreground"> /mês</span></span> : null}
              </span>
            </button>
            {podeEditar && s ? (
              <button
                type="button"
                onClick={() => seguir(n)}
                aria-label={`${s.rotulo}: ${n.titulo}`}
                className={cn("bms-mola mt-auto flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-full px-3 text-sm font-bold hover:bg-primary hover:text-primary-foreground", a?.urgente ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground")}
              >
                {/* num cartão muito estreito sai o ícone, e o texto continua numa linha */}
                {Icone ? <Icone className="hidden h-4 w-4 shrink-0 [@container(min-width:10.25rem)]:block" aria-hidden="true" /> : null}
                {s.rotulo}
                {Icone ? null : <ArrowRight className="h-4 w-4" aria-hidden="true" />}
              </button>
            ) : null}
            {ja ? <button type="button" disabled={aAbrir !== null} onClick={ja} aria-label={`Orçamentar já: ${n.titulo}`} className="bms-mola -mt-1 flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-full px-3 text-sm font-bold text-primary hover:bg-secondary disabled:opacity-60"><Calculator className="h-4 w-4 shrink-0" aria-hidden="true" />{aAbrir === n.id ? "A abrir…" : "Orçamentar já"}</button> : null}
            {n.cliente_id ? (
              <p className="-mt-1 flex gap-2 text-sm font-bold text-primary">
                <Link to={`/bmg/clientes/${n.cliente_id}`} aria-label={`Cliente: ${quem ?? n.titulo}`} className="bms-mola flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full hover:bg-secondary"><UserRound className="h-4 w-4 shrink-0" aria-hidden="true" />Cliente</Link>
                {n.edificio_id ? <Link to={`/bmg/edificios/${n.edificio_id}?ver=3d`} aria-label={`3D do edifício: ${n.titulo}`} className="bms-mola flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full hover:bg-secondary"><Box className="h-4 w-4 shrink-0" aria-hidden="true" />3D</Link> : null}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
