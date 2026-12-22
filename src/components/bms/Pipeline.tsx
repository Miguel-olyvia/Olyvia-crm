// O Pipeline da BMG Services (especificação, secções 3 e 4.2). 22/12/2026: quatro passos em vez de sete colunas e, em cada negócio,
// um só botão com o que vem a seguir. As fases da base não mudaram (regrasFluxo.ts). Quando o cliente aceita, o negócio passa a
// cliente e a app leva logo à ficha dele, onde se preparam os edifícios e os ativos.
// Computador: um quadro com quatro colunas. Tablet e telemóvel: um passo de cada vez, sem scroll para o lado.
import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, PartyPopper, Plus, RotateCcw } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { useOrgContexto } from "@/hooks/useOrgContexto";
import { useClientes, useGravarCliente, useGravarNegocio, useNegocios, useOrgAtivaBms } from "@/hooks/bms/useBms";
import { NOME_FASE, SERVICOS, euros, numeroInvalido, numeroOuNulo, ouNulo, type Cliente, type FaseNegocio, type Negocio, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio } from "./Predio";
import { JanelaForm } from "./contratos/JanelaForm";
import { Festa, useFesta } from "./jogo/Festa";
import {
  ASPETO_SERVICO, BotaoLigeiro, BotaoPrincipal, Cabecalho, Campo, CARTAO, Carregando, ChipServico, ErroLeitura, EscolhaCartoes, Etiqueta, MaisDetalhes, Pastilhas, TOM, Vazio, ordem, type Tom,
} from "./pecas";
import { PASSOS_VENDA, clienteComONome, faseAoMudarPara, passoDaFase, seguinteDoNegocio, type PassoVenda } from "./regrasFluxo";

const TOM_PASSO: Record<PassoVenda, Tom> = { conhecer: "aviso", proposta: "azul", arranque: "pessego", servico: "menta" };
const OPCOES_SERVICO = SERVICOS.map((s) => ({ id: s.id, nome: s.nome, ...ASPETO_SERVICO[s.id] }));

type Aberto = { que: "novo" } | { que: "ficha" | "valor" | "cliente"; negocio: Negocio };

export function Pipeline() {
  const org = useOrgAtivaBms();
  const navigate = useNavigate();
  const podeEditar = useOrgContexto(org).tipoNegocio === "gestao_fm";
  const { data: negocios, isLoading, error } = useNegocios();
  const { data: clientes } = useClientes();
  const gravar = useGravarNegocio();
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [passoMovel, setPassoMovel] = useState<PassoVenda>("conhecer");
  const [verPerdidos, setVerPerdidos] = useState(false);
  const { quando, festejar } = useFesta();

  const { porPasso, perdidos } = useMemo(() => {
    const m = new Map<PassoVenda, Negocio[]>(PASSOS_VENDA.map((p) => [p.id, []]));
    const fora: Negocio[] = [];
    for (const n of negocios ?? []) {
      const p = passoDaFase(n.fase);
      if (p) m.get(p)!.push(n);
      else fora.push(n);
    }
    return { porPasso: m, perdidos: fora };
  }, [negocios]);
  const nomeCliente = useMemo(() => new Map((clientes ?? []).map((c) => [c.id, c.nome])), [clientes]);
  const emConversa = porPasso.get("conhecer")!.length + porPasso.get("proposta")!.length;
  const mensal = porPasso.get("servico")!.reduce((s, n) => s + (n.valor_mensal ?? 0), 0);

  function seguir(n: Negocio) {
    const s = seguinteDoNegocio(n);
    if (!s) return;
    if (s.tipo === "abrir") navigate(`/bmg/clientes/${s.clienteId}`);
    else if (s.tipo === "cliente") setAberto({ que: "cliente", negocio: n });
    else if (s.tipo === "valor" && n.valor_mensal == null) setAberto({ que: "valor", negocio: n });
    else gravar.mutate({ id: n.id, dados: { fase: s.fase } });
  }
  const lista = (itens: Negocio[], vazio: string) => (
    <ListaNegocios
      itens={itens} vazio={vazio} nomeCliente={nomeCliente} podeEditar={podeEditar}
      aMover={gravar.isPending ? gravar.variables?.id ?? null : null}
      abrir={(n) => setAberto({ que: "ficha", negocio: n })} seguir={seguir}
    />
  );

  return (
    <div className="space-y-6">
      <Festa quando={quando} />
      <Cabecalho
        titulo="Pipeline"
        descricao={negocios?.length ? `${emConversa} ${emConversa === 1 ? "negócio" : "negócios"} em conversa · ${mensal.toLocaleString("pt-PT", { maximumFractionDigits: 0 })} € por mês em serviço` : undefined}
        acoes={podeEditar ? <BotaoPrincipal onClick={() => setAberto({ que: "novo" })}><Plus className="h-5 w-5" aria-hidden="true" />Novo negócio</BotaoPrincipal> : null}
      />

      {isLoading ? <Carregando /> : error ? <ErroLeitura erro={error} /> : (negocios ?? []).length === 0 ? (
        <Vazio
          titulo="Ainda não há negócios"
          texto="Basta um nome e um contacto. O resto junta-se pelo caminho."
          acao={podeEditar ? <BotaoPrincipal onClick={() => setAberto({ que: "novo" })}>Criar o primeiro</BotaoPrincipal> : undefined}
        />
      ) : (
        <>
          <div className="space-y-4 lg:hidden">
            <Pastilhas rotulo="Passo" valor={passoMovel} aoMudar={setPassoMovel} opcoes={PASSOS_VENDA.map((p) => ({ id: p.id, nome: p.nome, n: porPasso.get(p.id)!.length }))} />
            {lista(porPasso.get(passoMovel)!, PASSOS_VENDA.find((p) => p.id === passoMovel)!.dica)}
          </div>

          <div className="hidden gap-4 lg:grid lg:grid-cols-4">
            {PASSOS_VENDA.map((p, i) => (
              <section key={p.id} aria-label={p.nome} className="bms-entra flex min-h-[24rem] min-w-0 flex-col gap-3 rounded-[2rem] bg-[hsl(var(--muted)/0.65)] p-3" style={ordem(i)}>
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

      {aberto?.que === "novo" ? <JanelaNegocio negocio={null} podeEditar={podeEditar} fechar={() => setAberto(null)} /> : null}
      {aberto?.que === "ficha" ? <JanelaNegocio negocio={aberto.negocio} podeEditar={podeEditar} fechar={() => setAberto(null)} /> : null}
      {aberto?.que === "valor" ? <JanelaValor negocio={aberto.negocio} fechar={() => setAberto(null)} /> : null}
      {aberto?.que === "cliente" ? (
        <JanelaAceitou
          negocio={aberto.negocio}
          clientes={clientes ?? []}
          fechar={() => setAberto(null)}
          feito={(clienteId) => { setAberto(null); festejar(); window.setTimeout(() => navigate(`/bmg/clientes/${clienteId}`), 900); }}
        />
      ) : null}
    </div>
  );
}

function ListaNegocios({ itens, vazio, nomeCliente, podeEditar, aMover, abrir, seguir }: {
  itens: Negocio[]; vazio: string; nomeCliente: Map<string, string>; podeEditar: boolean; aMover: string | null; abrir: (n: Negocio) => void; seguir: (n: Negocio) => void;
}) {
  if (itens.length === 0) return <p className="px-2 py-6 text-center text-sm text-muted-foreground">{vazio}</p>;
  return (
    <ul className="grid gap-3 sm:max-lg:grid-cols-2">
      {itens.map((n, i) => {
        const s = seguinteDoNegocio(n);
        const quem = n.cliente_id ? nomeCliente.get(n.cliente_id) : n.contacto_nome;
        return (
          <li key={n.id} className={cn(CARTAO, "bms-mola bms-levanta bms-entra flex flex-col gap-3 p-4")} style={ordem(i)}>
            <button type="button" onClick={() => abrir(n)} className="min-h-11 rounded-2xl text-left">
              <span className="block break-words text-base font-bold leading-snug">{n.titulo}</span>
              {quem && quem !== n.titulo ? <span className="mt-0.5 block truncate text-sm text-muted-foreground">{quem}</span> : null}
              <span className="mt-2.5 flex items-center justify-between gap-2">
                <span className="flex gap-1">{n.servicos.map((x) => <ChipServico key={x} servico={x} curto />)}</span>
                {n.valor_mensal ? <span className="whitespace-nowrap text-sm font-bold tabular-nums">{euros(n.valor_mensal).replace(",00", "")}<span className="font-medium text-muted-foreground"> /mês</span></span> : null}
              </span>
            </button>
            {podeEditar && s ? (
              <button
                type="button"
                disabled={aMover === n.id}
                onClick={() => seguir(n)}
                aria-label={`${s.rotulo}: ${n.titulo}`}
                className="bms-mola flex min-h-11 items-center justify-center gap-2 rounded-full bg-secondary px-3 text-sm font-bold text-secondary-foreground hover:bg-primary hover:text-primary-foreground disabled:opacity-60"
              >
                {s.tipo === "cliente" && n.fase === "proposta" ? <PartyPopper className="h-4 w-4" aria-hidden="true" /> : null}
                {aMover === n.id ? "A gravar…" : s.rotulo}
                {s.tipo === "cliente" && n.fase === "proposta" ? null : <ArrowRight className="h-4 w-4" aria-hidden="true" />}
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** A ficha de um negócio: o essencial à vista, o resto em «Mais detalhes». */
function JanelaNegocio({ negocio, podeEditar, fechar }: { negocio: Negocio | null; podeEditar: boolean; fechar: () => void }) {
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
  });
  const [detalhes, setDetalhes] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const mudar = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const passo = passoDaFase(f.fase);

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
      },
    }).then(fechar).catch(() => undefined);
  }

  return (
    <JanelaForm
      titulo={negocio ? negocio.titulo : "Novo negócio"}
      etiqueta={negocio ? NOME_FASE[negocio.fase] : undefined}
      descricao={negocio ? undefined : "Um nome e um contacto chegam para começar."}
      figura={<Predio semente={negocio?.id ?? "novo"} humor="feliz" className="h-14" />}
      erro={erro} aGravar={gravar.isPending} soLeitura={!podeEditar} fechar={fechar} aoSubmeter={() => submeter()}
      gravarRotulo={negocio ? "Gravar" : "Criar negócio"}
      acaoExtra={negocio && podeEditar ? (
        negocio.fase === "perdido"
          ? <BotaoLigeiro type="button" disabled={gravar.isPending} onClick={() => submeter("lead")}><RotateCcw className="h-4 w-4" aria-hidden="true" />Reabrir</BotaoLigeiro>
          : <BotaoLigeiro type="button" disabled={gravar.isPending} onClick={() => submeter("perdido")}>Perdido</BotaoLigeiro>
      ) : undefined}
    >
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
      {negocio ? (
        <Campo id="n-valor" rotulo="Valor por mês (€)">
          <Input id="n-valor" inputMode="decimal" value={f.valor_mensal} onChange={(e) => mudar("valor_mensal", e.target.value)} className="h-11" />
        </Campo>
      ) : null}
      <MaisDetalhes aberto={detalhes} aoMudar={setDetalhes}>
        {negocio && passo ? (
          <div className="space-y-2">
            <Etiqueta className="pl-1 text-sm text-foreground">Passo</Etiqueta>
            <Pastilhas rotulo="Passo" valor={passo} aoMudar={(p) => mudar("fase", faseAoMudarPara(p, negocio.fase))} opcoes={PASSOS_VENDA} className="sm:w-full" />
          </div>
        ) : null}
        {!negocio ? (
          <Campo id="n-valor" rotulo="Valor por mês (€)">
            <Input id="n-valor" inputMode="decimal" value={f.valor_mensal} onChange={(e) => mudar("valor_mensal", e.target.value)} className="h-11" />
          </Campo>
        ) : null}
        <Campo id="n-cemail" rotulo="Email">
          <Input id="n-cemail" type="email" value={f.contacto_email} onChange={(e) => mudar("contacto_email", e.target.value)} className="h-11" />
        </Campo>
        <Campo id="n-cliente" rotulo="Já é cliente?">
          <NativeSelect id="n-cliente" value={f.cliente_id} onValueChange={(v) => mudar("cliente_id", v)} options={[{ value: "", label: "Ainda não" }, ...(clientes ?? []).map((c) => ({ value: c.id, label: c.nome }))]} className="h-11" />
        </Campo>
        <Campo id="n-notas" rotulo="Notas">
          <Textarea id="n-notas" value={f.notas} onChange={(e) => mudar("notas", e.target.value)} rows={3} />
        </Campo>
      </MaisDetalhes>
    </JanelaForm>
  );
}

/** A proposta seguiu e falta o valor: pede-se só isso. */
function JanelaValor({ negocio, fechar }: { negocio: Negocio; fechar: () => void }) {
  const gravar = useGravarNegocio();
  const [valor, setValor] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  function submeter() {
    const v = numeroOuNulo(valor);
    if (v == null || v <= 0) return setErro("Escreve o valor por mês, em euros.");
    gravar.mutate({ id: negocio.id, dados: { fase: "proposta", valor_mensal: v } }, { onSuccess: fechar });
  }
  return (
    <JanelaForm titulo="Quanto foi a proposta?" etiqueta={negocio.titulo} erro={erro} aGravar={gravar.isPending} aoSubmeter={submeter} fechar={fechar} gravarRotulo="Proposta enviada">
      <Campo id="v-valor" rotulo="Valor por mês (€)">
        <Input id="v-valor" inputMode="decimal" autoFocus value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Ex.: 1 250,00" className="h-14 text-2xl font-bold md:text-2xl" />
      </Campo>
    </JanelaForm>
  );
}

/** O cliente aceitou: junta-se a um cliente que já existe ou cria-se um com os dados do negócio. */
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
      const depois = passoDaFase(negocio.fase) === "conhecer" || passoDaFase(negocio.fase) === "proposta";
      await gravar.mutateAsync({ id: negocio.id, dados: { cliente_id: id, ...(depois ? { fase: "contrato" as const } : {}) } });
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
