// A ficha de um negócio e a janela de quem fechou por fora (saíram do Pipeline a 23/12/2026, para o «Hoje» as abrir também).
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Building2, Calculator, Phone, RotateCcw } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { useClientes, useGravarCliente, useGravarNegocio } from "@/hooks/bms/useBms";
import { useTemCobrancas } from "@/hooks/bms/useCobrancasBms";
import { useGravarTrouxe, useTrouxe } from "@/hooks/bms/useTrouxeBms";
import type { SituacaoVenda } from "@/hooks/bms/usePercursoBms";
import { CANAIS, NOME_FASE, SERVICOS, euros, numeroInvalido, numeroOuNulo, ouNulo, type Canal, type Cliente, type FaseNegocio, type Negocio, type Servico, type TipoEdificio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { EscolherQuem } from "../premios/EscolherQuem";
import { presoPorque } from "../premios/regrasTrouxe";
import { Predio } from "../Predio";
import { JanelaForm } from "../contratos/JanelaForm";
import { ASPETO_SERVICO, BotaoLigeiro, BotaoSecundario, Campo, EscolhaCartoes, Etiqueta, MaisDetalhes, Pastilhas, TOM } from "../pecas";
import { PASSOS_A_MAO, clienteComONome, faseAoMudarPara, passoDaFase } from "../regrasFluxo";
import { EscolhaTipoEdificio } from "./EscolhaTipoEdificio";
import { PdfDaEnviada } from "./pdf/CartaoPdf";
import { HistoricoNegocio } from "./HistoricoNegocio";
import { PedidosDaPessoa } from "./JanelaEntradas";
import { JanelaPerdido } from "./PerderNegocio";
import { avisoDaEntrada, esperaChamada } from "./regrasEntradas";

const OPCOES_SERVICO = SERVICOS.map((s) => ({ id: s.id, nome: s.nome, ...ASPETO_SERVICO[s.id] }));

/** A ficha de um negócio: o essencial à vista, o resto em «Mais detalhes». */
export function JanelaNegocio({ negocio, venda, podeEditar, fechar, voltar, comVias, passoAtual, orcamentar }: { /** Ir já para o orçamento, sem levantamento. */ orcamentar?: (n: Negocio) => void; comVias: boolean; passoAtual?: string; negocio: Negocio | null; venda?: SituacaoVenda; podeEditar: boolean; fechar: () => void; voltar?: () => void }) {
  const gravar = useGravarNegocio();
  const { data: clientes } = useClientes();
  // quem trouxe o cliente: só aparece quando a base já o sabe guardar
  const trouxe = useTrouxe(podeEditar), gravarTrouxe = useGravarTrouxe(), escrita = negocio ? trouxe.data?.escritas.find((e) => e.negocio_id === negocio.id) : undefined;
  const [quemNovo, setQuem] = useState<string | null | undefined>(undefined), quem = quemNovo === undefined ? escrita?.quem_id ?? null : quemNovo;
  /** Se a lead ficou gravada mas quem a trouxe não, a segunda tentativa não cria outra. */
  const criada = useRef<string | null>(null);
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
  // uma lead nova pode ser de quem já é cliente: um serviço a mais
  const [jaCliente, setJaCliente] = useState(false), listaClientes = useMemo(() => (clientes ?? []).map((c) => ({ id: c.id, nome: c.nome, empresa: c.contacto_nome ?? "" })), [clientes]);
  const escolherCliente = (id: string | null) => { const c = clientes?.find((x) => x.id === id); setF((x) => ({ ...x, cliente_id: id ?? "", ...(c ? { titulo: x.titulo || c.nome, contacto_nome: x.contacto_nome || (c.contacto_nome ?? ""), contacto_telefone: x.contacto_telefone || (c.contacto_telefone ?? ""), contacto_email: x.contacto_email || (c.contacto_email ?? "") } : {}) })); };
  const [detalhes, setDetalhes] = useState(false), [perder, setPerder] = useState(false);
  /** A base já guarda o motivo dos perdidos e o histórico. */
  const guarda = useTemCobrancas();
  const [erro, setErro] = useState<string | null>(null);
  const mudar = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const passo = passoDaFase(f.fase);
  // com uma proposta a andar, o passo e o valor vêm dela: mudá-los à mão deixava o cartão a dizer uma coisa e o portal outra
  const unico = negocio?.valor_unico ?? null;
  const presa = venda?.proposta === "enviada" || venda?.proposta === "ajuste" || venda?.proposta === "aceite";

  /** O que impede de gravar; vê-se antes de perguntar porque se perdeu. */
  const problema = () => (!negocio && jaCliente && !f.cliente_id ? "Escolhe o cliente." : !f.titulo.trim() ? "Escreve o nome do negócio." : numeroInvalido(f.valor_mensal) ? "O valor por mês leva só números." : null);
  async function submeter(fase: FaseNegocio = f.fase, mais: Partial<Negocio> = {}, depois?: (n: Negocio) => void) {
    const p = problema();
    setErro(p);
    if (p) return;
    await gravar.mutateAsync({
      id: negocio?.id ?? criada.current ?? undefined,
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
        ...mais,
      },
    }).then(async (n) => {
      if (!negocio) criada.current = n.id;
      if (quem !== (escrita?.quem_id ?? null)) await gravarTrouxe.mutateAsync({ negocio: n.id, quem });
      if (depois) depois(n); else fechar();
    }).catch(() => undefined);
  }

  if (perder && negocio) return <JanelaPerdido negocio={negocio} aGravar={gravar.isPending} fechar={fechar} voltar={() => setPerder(false)} perder={(perdido_motivo, proximo_contacto) => void submeter("perdido", { perdido_motivo, proximo_contacto })} />;
  return (
    <JanelaForm
      titulo={negocio ? negocio.titulo : "Nova lead"}
      etiqueta={negocio ? passoAtual ?? NOME_FASE[negocio.fase] : undefined}
      descricao={negocio ? undefined : "Um nome e um contacto chegam para começar."}
      figura={<Predio semente={negocio?.id ?? "novo"} humor="feliz" className="h-14" />}
      erro={erro} aGravar={gravar.isPending || gravarTrouxe.isPending} soLeitura={!podeEditar} fechar={fechar} voltar={voltar} aoSubmeter={() => submeter()}
      gravarRotulo={negocio ? "Gravar" : "Juntar ao Pipeline"}
      acaoExtra={negocio && podeEditar && venda?.proposta !== "aceite" ? (
        negocio.fase === "perdido"
          ? <BotaoLigeiro type="button" disabled={gravar.isPending} onClick={() => submeter("lead", guarda ? { proximo_contacto: null } : {})}><RotateCcw className="h-4 w-4" aria-hidden="true" />Reabrir</BotaoLigeiro>
          : <BotaoLigeiro type="button" disabled={gravar.isPending} onClick={() => { const p = problema(); setErro(p); if (p) return; if (guarda === undefined) return setErro("Ainda não deu para ler tudo. Espera um instante e tenta outra vez."); if (guarda) setPerder(true); else void submeter("perdido"); }}>Perdido</BotaoLigeiro>
      ) : !negocio && podeEditar && orcamentar ? <BotaoSecundario type="button" disabled={gravar.isPending || gravarTrouxe.isPending} onClick={() => void submeter("orcamento", {}, orcamentar)}><Calculator className="h-4 w-4" aria-hidden="true" />Orçamentar já</BotaoSecundario>
        : undefined}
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
      {!negocio ? (
        <div className="space-y-3">
          <Pastilhas rotulo="De quem é" valor={jaCliente ? "sim" : "nao"} aoMudar={(v) => { setJaCliente(v === "sim"); if (v === "nao") escolherCliente(null); }} opcoes={[{ id: "nao", nome: "Cliente novo" }, { id: "sim", nome: "Já é cliente" }]} className="w-full" />
          {jaCliente ? <>
            <EscolherQuem obrigatorio rotulo="Cliente" procurar="Nome do cliente" nada="Nenhum cliente com esse nome." Icone={Building2} pessoas={listaClientes} valor={f.cliente_id || null} aoMudar={escolherCliente} />
            {f.cliente_id ? <p className="pl-1 text-sm text-muted-foreground">É só um aumento da avença? <Link to={`/bmg/clientes/${f.cliente_id}?sep=contratos`} className="inline-flex min-h-11 items-center font-bold text-primary hover:underline">Marca-se no contrato</Link></p> : null}
          </> : null}
        </div>
      ) : null}
      <Campo id="n-titulo" rotulo="Nome">
        <Input id="n-titulo" value={f.titulo} onChange={(e) => mudar("titulo", e.target.value)} placeholder="Ex.: Escritórios Avenida 24" className="h-11" autoFocus={!negocio && !jaCliente} />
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
      {trouxe.data ? <EscolherQuem rotulo={f.cliente_id && !negocio ? "Quem trouxe este serviço" : "Quem trouxe"} ajuda={escrita?.por_confirmar && quem === escrita.quem_id ? "À espera de quem gere os prémios." : "O colega que ganha o prémio, se houver um."} pessoas={trouxe.data.pessoas} valor={quem} nomeGravado={escrita?.quem} aoMudar={setQuem} preso={presoPorque(escrita, trouxe.data.gere)} /> : null}
      {trouxe.error ? <p role="alert" className="text-sm text-muted-foreground">Não foi possível ver quem trouxe este cliente.</p> : null}
      {unico != null ? <p className={cn("rounded-3xl px-5 py-4 text-[15px]", TOM.pessego)}><span className="font-bold">{euros(Number(unico))}</span> uma só vez, sem IVA</p> : negocio && !presa ? (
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
        {presa || !negocio ? null : <Campo id="n-cliente" rotulo="Já é cliente?">
          <NativeSelect id="n-cliente" value={f.cliente_id} onValueChange={(v) => mudar("cliente_id", v)} options={[{ value: "", label: "Ainda não" }, ...(clientes ?? []).map((c) => ({ value: c.id, label: c.nome }))]} className="h-11" />
        </Campo>}
        <Campo id="n-notas" rotulo="Notas">
          <Textarea id="n-notas" value={f.notas} onChange={(e) => mudar("notas", e.target.value)} rows={3} />
        </Campo>
      </MaisDetalhes>
      {negocio && podeEditar && venda ? <PdfDaEnviada negocio={negocio} propostaId={venda.propostaId} /> : null}
      {negocio && guarda ? <HistoricoNegocio negocio={negocio} /> : null}
    </JanelaForm>
  );
}

/** Um negócio fechado por fora, ainda sem cliente: junta-se a um que já existe ou cria-se um com os dados do negócio. */
export function JanelaAceitou({ negocio, clientes, fechar, feito }: { negocio: Negocio; clientes: Cliente[]; fechar: () => void; feito: (clienteId: string) => void }) {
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
