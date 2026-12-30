// A ficha de um negócio e a janela de quem fechou por fora (saíram do Pipeline a 23/12/2026, para o «Hoje» as abrir também).
import { useRef, useState } from "react";
import { Phone, RotateCcw } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { useClientes, useGravarCliente, useGravarNegocio } from "@/hooks/bms/useBms";
import { useTemCobrancas } from "@/hooks/bms/useCobrancasBms";
import type { SituacaoVenda } from "@/hooks/bms/usePercursoBms";
import { CANAIS, NOME_FASE, SERVICOS, euros, numeroInvalido, numeroOuNulo, ouNulo, type Canal, type Cliente, type FaseNegocio, type Negocio, type Servico, type TipoEdificio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { JanelaForm } from "../contratos/JanelaForm";
import { ASPETO_SERVICO, BotaoLigeiro, BotaoSecundario, Campo, EscolhaCartoes, Etiqueta, MaisDetalhes, Pastilhas, TOM } from "../pecas";
import { PASSOS_A_MAO, clienteComONome, faseAoMudarPara, passoDaFase } from "../regrasFluxo";
import { EscolhaTipoEdificio } from "./EscolhaTipoEdificio";
import { HistoricoNegocio } from "./HistoricoNegocio";
import { PedidosDaPessoa } from "./JanelaEntradas";
import { JanelaPerdido } from "./PerderNegocio";
import { avisoDaEntrada, esperaChamada } from "./regrasEntradas";

const OPCOES_SERVICO = SERVICOS.map((s) => ({ id: s.id, nome: s.nome, ...ASPETO_SERVICO[s.id] }));

/** A ficha de um negócio: o essencial à vista, o resto em «Mais detalhes». */
export function JanelaNegocio({ negocio, venda, podeEditar, fechar, voltar, comVias, passoAtual }: { comVias: boolean; passoAtual?: string; negocio: Negocio | null; venda?: SituacaoVenda; podeEditar: boolean; fechar: () => void; voltar?: () => void }) {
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
  const problema = () => (!f.titulo.trim() ? "Escreve o nome do negócio." : numeroInvalido(f.valor_mensal) ? "O valor por mês leva só números." : null);
  async function submeter(fase: FaseNegocio = f.fase, mais: Partial<Negocio> = {}) {
    const p = problema();
    setErro(p);
    if (p) return;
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
        ...mais,
      },
    }).then(fechar).catch(() => undefined);
  }

  if (perder && negocio) return <JanelaPerdido negocio={negocio} aGravar={gravar.isPending} fechar={fechar} voltar={() => setPerder(false)} perder={(perdido_motivo, proximo_contacto) => void submeter("perdido", { perdido_motivo, proximo_contacto })} />;
  return (
    <JanelaForm
      titulo={negocio ? negocio.titulo : "Nova lead"}
      etiqueta={negocio ? passoAtual ?? NOME_FASE[negocio.fase] : undefined}
      descricao={negocio ? undefined : "Um nome e um contacto chegam para começar."}
      figura={<Predio semente={negocio?.id ?? "novo"} humor="feliz" className="h-14" />}
      erro={erro} aGravar={gravar.isPending} soLeitura={!podeEditar} fechar={fechar} voltar={voltar} aoSubmeter={() => submeter()}
      gravarRotulo={negocio ? "Gravar" : "Juntar ao Pipeline"}
      acaoExtra={negocio && podeEditar && venda?.proposta !== "aceite" ? (
        negocio.fase === "perdido"
          ? <BotaoLigeiro type="button" disabled={gravar.isPending} onClick={() => submeter("lead", guarda ? { proximo_contacto: null } : {})}><RotateCcw className="h-4 w-4" aria-hidden="true" />Reabrir</BotaoLigeiro>
          : <BotaoLigeiro type="button" disabled={gravar.isPending} onClick={() => { const p = problema(); setErro(p); if (p) return; if (guarda === undefined) return setErro("Ainda não deu para ler tudo. Espera um instante e tenta outra vez."); if (guarda) setPerder(true); else void submeter("perdido"); }}>Perdido</BotaoLigeiro>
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
        {presa ? null : <Campo id="n-cliente" rotulo="Já é cliente?">
          <NativeSelect id="n-cliente" value={f.cliente_id} onValueChange={(v) => mudar("cliente_id", v)} options={[{ value: "", label: "Ainda não" }, ...(clientes ?? []).map((c) => ({ value: c.id, label: c.nome }))]} className="h-11" />
        </Campo>}
        <Campo id="n-notas" rotulo="Notas">
          <Textarea id="n-notas" value={f.notas} onChange={(e) => mudar("notas", e.target.value)} rows={3} />
        </Campo>
      </MaisDetalhes>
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
