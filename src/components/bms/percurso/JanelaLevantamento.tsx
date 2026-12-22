// O levantamento, entre a chamada e o orçamento: onde é (cliente e edifício) e o que lá há (áreas e equipamentos). O que há vem do
// 3D feito pelo Claude, do 3D desenhado à mão ou de uma lista rápida. Quando já chega para orçamentar, segue-se.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Box, Check, ClipboardList, Hammer, Plus, Sparkles, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { mensagemErro, useClientes, useEdificios } from "@/hooks/bms/useBms";
import { useAbrirLevantamento, useGravarListaRapida, useMedidas } from "@/hooks/bms/useLevantamentoBms";
import { USOS_ESPACO, siglaDoNome, type Negocio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { JanelaForm } from "../contratos/JanelaForm";
import { GerarEdificio } from "../gerar/GerarEdificio";
import { BotaoLigeiro, BotaoSecundario, Campo, CARTAO, Carregando, ErroLeitura, TOM } from "../pecas";
import { clienteComONome } from "../regrasFluxo";
import { EQUIPAMENTOS_COMUNS, TEXTO_FALTA, equipamentosPreenchidos, areasPreenchidas, oQueFalta, resumoMedidas, validarListaRapida, type AreaRapida, type EquipamentoRapido } from "./regrasLevantamento";

const AREA: AreaRapida = { nome: "", m2: "", uso: "" }, EQUIP: EquipamentoRapido = { nome: "", quantos: "1" };

export function JanelaLevantamento({ negocio: n, fechar, orcamentar }: { negocio: Negocio; fechar: () => void; orcamentar: (edificioId: string) => void }) {
  const [edificioId, setEdificioId] = useState<string | null>(n.edificio_id ?? null), [trocar, setTrocar] = useState(false);
  return edificioId && !trocar
    ? <OQueHa negocio={n} edificioId={edificioId} fechar={fechar} orcamentar={() => orcamentar(edificioId)} trocar={() => setTrocar(true)} />
    : <OndeE negocio={n} atual={edificioId} fechar={trocar ? () => setTrocar(false) : fechar} feito={(id) => { setEdificioId(id); setTrocar(false); }} />;
}

function OndeE({ negocio: n, atual, fechar, feito }: { negocio: Negocio; atual: string | null; fechar: () => void; feito: (edificioId: string) => void }) {
  const { data: clientes, isLoading, error } = useClientes();
  const edificios = useEdificios(), abrir = useAbrirLevantamento();
  const [clienteEscolhido, setCliente] = useState<string | null>(null), [nomeCliente, setNomeCliente] = useState(n.titulo);
  const [edificio, setEdificio] = useState<string | null>(null), [nome, setNome] = useState("Sede"), [morada, setMorada] = useState(""), [erro, setErro] = useState<string | null>(null);
  const clienteId = n.cliente_id ?? clienteEscolhido ?? clienteComONome(n.titulo, clientes ?? [])?.id ?? "";
  const doCliente = clienteId ? (edificios.data ?? []).filter((e) => e.cliente_id === clienteId) : [];
  const edificioId = edificio !== null && (edificio === "" || doCliente.some((e) => e.id === edificio)) ? edificio : (doCliente.find((e) => e.id === atual) ?? doCliente[0])?.id ?? "";
  // com a lista por ler não se cria nada: nascia um cliente ou um edifício repetido
  const erroListas = error ?? edificios.error;

  function submeter() {
    const problema = !clienteId && !nomeCliente.trim() ? "Escreve o nome do cliente." : !edificioId && !nome.trim() ? "Escreve o nome do edifício." : null;
    setErro(problema);
    if (problema) return;
    abrir.mutate(
      { negocioId: n.id, clienteId: clienteId || null, clienteNome: clienteId ? null : nomeCliente.trim(), edificioId: edificioId || null, edificioNome: edificioId ? null : nome.trim(), sigla: edificioId ? null : siglaDoNome(nome), morada: edificioId ? null : morada.trim(), trocar: !!atual },
      { onSuccess: feito, onError: (e) => setErro(mensagemErro(e)) },
    );
  }
  return (
    <JanelaForm
      titulo="Onde é?" etiqueta={n.titulo} descricao="Primeiro o edifício, depois o que lá há. Só com isso o orçamento bate certo."
      figura={<Predio semente={n.id} humor="feliz" className="h-14" />} erro={erro} aGravar={abrir.isPending || isLoading || edificios.isLoading} aoSubmeter={submeter} fechar={fechar} gravarRotulo="Continuar" semGravar={!!erroListas}
    >
      {erroListas ? <ErroLeitura erro={erroListas} /> : null}
      {!n.cliente_id ? (
        <Campo id="lv-cliente" rotulo="Cliente">
          <NativeSelect id="lv-cliente" value={clienteId} onValueChange={(v) => { setCliente(v); setEdificio(null); }} options={[{ value: "", label: "Um cliente novo" }, ...(clientes ?? []).map((c) => ({ value: c.id, label: c.nome }))]} className="h-11" />
          {!clienteId ? <Input aria-label="Nome do cliente novo" value={nomeCliente} maxLength={200} onChange={(e) => setNomeCliente(e.target.value)} className="mt-2 h-11" /> : null}
        </Campo>
      ) : null}
      {doCliente.length ? (
        <Campo id="lv-edificio" rotulo="Edifício">
          <NativeSelect id="lv-edificio" value={edificioId} onValueChange={setEdificio} options={[...doCliente.map((e) => ({ value: e.id, label: e.nome })), { value: "", label: "Um edifício novo" }]} className="h-11" />
        </Campo>
      ) : null}
      {!edificioId ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo id="lv-nome" rotulo="Nome do edifício"><Input id="lv-nome" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} className="h-11" /></Campo>
          <Campo id="lv-morada" rotulo="Morada (opcional)"><Input id="lv-morada" value={morada} maxLength={500} onChange={(e) => setMorada(e.target.value)} className="h-11" /></Campo>
        </div>
      ) : null}
    </JanelaForm>
  );
}

function OQueHa({ negocio: n, edificioId, fechar, orcamentar, trocar }: { negocio: Negocio; edificioId: string; fechar: () => void; orcamentar: () => void; trocar: () => void }) {
  const ids = useMemo(() => [edificioId], [edificioId]), medidas = useMedidas(ids), m = medidas.porEdificio.get(edificioId);
  const [lista, setLista] = useState(false);
  const falta = oQueFalta(n.servicos, edificioId, m), resumo = m ? resumoMedidas(m) : "";
  const podeTrocar = n.fase === "lead" || n.fase === "qualificacao" || n.fase === "orcamento";
  // o edifício foi apagado entretanto: escolhe-se outro
  if (medidas.lidas && !m) return <JanelaForm semGravar titulo="O que há no edifício?" etiqueta={n.titulo} erro={null} aGravar={false} fechar={fechar} aoSubmeter={() => undefined}><p role="alert" className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.aviso)}>O edifício deste negócio já não existe.</p><BotaoSecundario type="button" onClick={trocar}>Escolher outro edifício</BotaoSecundario></JanelaForm>;
  if (lista) return <ListaRapida negocio={n} edificioId={edificioId} doDesenho={!!m?.doDesenho} voltar={() => setLista(false)} />;
  return (
    <JanelaForm
      titulo="O que há no edifício?" etiqueta={n.titulo} descricao="O 3D mede as salas e encontra os equipamentos. A lista serve quando só tens os números."
      figura={<Predio semente={n.id} humor="feliz" className="h-14" />} erro={null} aGravar={false} fechar={fechar} aoSubmeter={orcamentar} gravarRotulo="Fazer orçamento" semGravar={!m || !!falta}
    >
      {medidas.error ? <ErroLeitura erro={medidas.error} /> : !medidas.lidas && !m ? <Carregando texto="A ver o que já há…" /> : (
        <div aria-live="polite" className={cn("flex items-center gap-3 rounded-3xl px-5 py-4", falta ? TOM.aviso : TOM.menta)}>
          {falta ? <ClipboardList className="h-6 w-6 shrink-0" aria-hidden="true" /> : <Check className="h-6 w-6 shrink-0" aria-hidden="true" />}
          <p className="min-w-0 text-sm font-semibold">{resumo ? <span className="block text-base">{resumo}</span> : null}{falta ? TEXTO_FALTA[falta] : "Já chega para orçamentar."}</p>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <GerarEdificio
          edificioId={edificioId} nome={n.titulo} negocioId={n.id}
          botao={(abrir, ha) => <Caminho Icone={Sparkles} tom="lilas" titulo={ha ? "Refazer o 3D" : "Criar o 3D"} texto="Com um vídeo, fotografias ou a planta." onClick={abrir} />}
        />
        <Caminho Icone={ClipboardList} tom="pessego" titulo="Lista rápida" texto="Escrever as áreas e os equipamentos." onClick={() => setLista(true)} />
      </div>
      <BotaoSecundario asChild className="w-full"><Link to={`/bmg/edificios/${edificioId}`}><Hammer className="h-4 w-4" aria-hidden="true" />Abrir o edifício e construir à mão</Link></BotaoSecundario>
      {podeTrocar ? <BotaoLigeiro type="button" onClick={trocar} className="w-full">É outro edifício</BotaoLigeiro> : null}
    </JanelaForm>
  );
}

function Caminho({ Icone, tom, titulo, texto, onClick }: { Icone: typeof Box; tom: "lilas" | "pessego"; titulo: string; texto: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn(CARTAO, "bms-mola bms-levanta flex w-full items-center gap-4 p-5 text-left sm:flex-col sm:items-start")}>
      <span aria-hidden="true" className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-6 w-6" /></span>
      <span className="min-w-0"><span className="block text-lg font-bold">{titulo}</span><span className="block text-sm text-muted-foreground">{texto}</span></span>
    </button>
  );
}

function ListaRapida({ negocio: n, edificioId, doDesenho, voltar }: { negocio: Negocio; edificioId: string; doDesenho: boolean; voltar: () => void }) {
  const gravar = useGravarListaRapida();
  const [areas, setAreas] = useState<AreaRapida[]>([{ ...AREA }]), [equips, setEquips] = useState<EquipamentoRapido[]>([]), [erro, setErro] = useState<string | null>(null);
  const mudarA = (i: number, m: Partial<AreaRapida>) => setAreas((l) => l.map((a, k) => (k === i ? { ...a, ...m } : a)));
  const mudarE = (i: number, m: Partial<EquipamentoRapido>) => setEquips((l) => l.map((a, k) => (k === i ? { ...a, ...m } : a)));
  const juntar = (nome: string) => setEquips((l) => { const i = l.findIndex((e) => e.nome === nome); return i < 0 ? [...l, { nome, quantos: "1" }] : l.map((e, k) => (k === i ? { ...e, quantos: String((Number(e.quantos) || 0) + 1) } : e)); });
  function submeter() {
    const problema = validarListaRapida(areas, equips);
    setErro(problema);
    if (!problema) gravar.mutate({ negocioId: n.id, edificioId, areas: areasPreenchidas(areas), equipamentos: equipamentosPreenchidos(equips) }, { onSuccess: voltar, onError: (e) => setErro(mensagemErro(e)) });
  }
  const tirar = (nome: string, onClick: () => void) => <button type="button" aria-label={`Tirar ${nome || "esta linha"}`} onClick={onClick} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-foreground/[0.06]"><X className="h-4 w-4" aria-hidden="true" /></button>;
  return (
    <JanelaForm larga titulo="Lista rápida" etiqueta={n.titulo} descricao="Chega um número aproximado. Afina-se depois no 3D." erro={erro} aGravar={gravar.isPending} aoSubmeter={submeter} fechar={voltar} gravarRotulo="Guardar">
      <section aria-labelledby="lr-areas" className={cn(CARTAO, "space-y-3 p-4 sm:p-5")}>
        <h3 id="lr-areas" className="text-lg font-bold">Áreas</h3>
        {doDesenho ? <p className="text-sm text-muted-foreground">As áreas já vêm das salas do 3D. Para as mudar, abre o edifício e ajusta o desenho.</p> : <><ul className="space-y-3">{areas.map((a, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2">
            <Input aria-label={`Área ${i + 1}: nome`} placeholder="Ex.: Escritório" value={a.nome} maxLength={200} onChange={(e) => mudarA(i, { nome: e.target.value })} className="h-11 min-w-0 flex-1 basis-40" />
            <span className="relative w-28 shrink-0"><Input aria-label={`Área ${i + 1}: metros quadrados`} inputMode="decimal" placeholder="0" value={a.m2} onChange={(e) => mudarA(i, { m2: e.target.value })} className="h-11 pr-10 text-right" /><span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-sm text-muted-foreground">m²</span></span>
            <NativeSelect aria-label={`Área ${i + 1}: uso`} value={a.uso} onValueChange={(v) => mudarA(i, { uso: v })} options={[{ value: "", label: "Uso" }, ...USOS_ESPACO.map((u) => ({ value: u, label: u }))]} className="h-11 w-40 max-sm:flex-1" />
            {areas.length > 1 ? tirar(a.nome, () => setAreas((l) => l.filter((_, k) => k !== i))) : null}
          </li>))}</ul>
        <BotaoSecundario type="button" onClick={() => setAreas((l) => [...l, { ...AREA }])}><Plus className="h-4 w-4" aria-hidden="true" />Outra área</BotaoSecundario></>}
      </section>
      <section aria-labelledby="lr-equip" className={cn(CARTAO, "space-y-3 p-4 sm:p-5")}>
        <h3 id="lr-equip" className="text-lg font-bold">Equipamentos</h3>
        <div className="flex flex-wrap gap-2">{EQUIPAMENTOS_COMUNS.map((e) => <button key={e} type="button" onClick={() => juntar(e)} className={cn("bms-mola inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold", TOM.lilas)}><Plus className="h-4 w-4" aria-hidden="true" />{e}</button>)}</div>
        {equips.length ? <ul className="space-y-2">{equips.map((e, i) => (
          <li key={i} className="flex items-center gap-2">
            <Input aria-label={`Equipamento ${i + 1}: nome`} placeholder="Ex.: Caldeira" value={e.nome} maxLength={190} onChange={(x) => mudarE(i, { nome: x.target.value })} className="h-11 min-w-0 flex-1" />
            <Input aria-label={`Quantos: ${e.nome || `equipamento ${i + 1}`}`} inputMode="numeric" value={e.quantos} onChange={(x) => mudarE(i, { quantos: x.target.value })} className="h-11 w-20 shrink-0 text-center" />
            {tirar(e.nome, () => setEquips((l) => l.filter((_, k) => k !== i)))}
          </li>))}</ul> : null}
        <BotaoSecundario type="button" onClick={() => setEquips((l) => [...l, { ...EQUIP }])}><Plus className="h-4 w-4" aria-hidden="true" />Outro equipamento</BotaoSecundario>
      </section>
    </JanelaForm>
  );
}
