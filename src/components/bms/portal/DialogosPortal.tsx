// Portal do cliente: as duas janelas de pedido. «Novo pedido» (rotina nova ou serviço de uma só vez, sem preço) e «Reportar avaria»
// (secção 9.2: o equipamento escolhe-se no 3D, que abre esta janela já com ele, ou numa lista com pesquisa; texto e fotos).
import { useMemo, useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { orgDoPortal } from "@/lib/bms/ligacaoPortal";
import { useCriarPedidoPortal, useReenviarFotosPedidoPortal, type PedidoEnviado } from "@/hooks/bms/usePortalBms";
import { ouNulo } from "@/lib/bms/tipos";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, Campo } from "../pecas";
import { JanelaPortal, ListaEscolhaAtivo } from "./pecasPortal";
import {
  MAX_DESCRICAO, MAX_FOTOS_AVARIA, MAX_TITULO, SERVICOS_PORTAL, TIPOS_PEDIDO_PORTAL, filtrarAtivos, servicoDoAtivo, tituloAvaria, validarAvaria,
  validarPedidoPortal, type AtivoPortal, type EdificioPortal, type FormPedidoPortal, type TipoPedidoPortal,
} from "./regrasPortal";

const MAX_BYTES_FOTO = 20 * 1024 * 1024;

/**
 * Depois de enviar com um aviso (fotos que falharam), a janela fica aberta com o aviso. O pedido já existe: com `repetir`, as fotos
 * tentam-se outra vez nesse mesmo pedido, em vez de se abrir outro.
 */
function RodapeAviso({ aviso, fechar, repetir, aRepetir }: { aviso: string; fechar: () => void; repetir?: () => void; aRepetir?: boolean }) {
  return (
    <div className="space-y-3">
      <p role="alert" className="break-words rounded-2xl bg-[hsl(var(--bms-sol))] text-[hsl(var(--bms-sol-t))] p-3 text-sm">{aviso}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        {repetir ? (
          <BotaoPrincipal type="button" seta={false} className="w-full sm:w-auto" disabled={aRepetir} onClick={repetir}>
            {aRepetir ? "A enviar as fotos…" : "Tentar enviar as fotos outra vez"}
          </BotaoPrincipal>
        ) : null}
        {repetir ? (
          <BotaoSecundario type="button" className="w-full sm:w-auto" disabled={aRepetir} onClick={fechar}>Fechar sem as fotos</BotaoSecundario>
        ) : (
          <BotaoPrincipal type="button" seta={false} className="w-full sm:w-auto" onClick={fechar}>Fechar</BotaoPrincipal>
        )}
      </div>
    </div>
  );
}

/** `inicial`: o que já se sabe (quem tocou num equipamento do 3D só tem de confirmar). */
export function DialogoPedidoPortal({ clienteId, edificios, inicial, fechar }: { clienteId: string; edificios: EdificioPortal[]; inicial?: Partial<FormPedidoPortal>; fechar: () => void }) {
  const criar = useCriarPedidoPortal();
  const [f, setF] = useState<FormPedidoPortal>({ tipo: "", edificio_id: edificios.length === 1 ? edificios[0]!.id : "", servico: "", titulo: "", descricao: "", ...inicial });
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const mudar = <K extends keyof FormPedidoPortal>(k: K, v: FormPedidoPortal[K]) => setF((x) => ({ ...x, [k]: v }));

  function enviar() {
    const problema = validarPedidoPortal(f, edificios.map((e) => e.id));
    setErro(problema);
    if (problema || !f.tipo || !f.servico) return;
    criar.mutate(
      { cliente_id: clienteId, edificio_id: f.edificio_id, ativo_id: null, tipo: f.tipo, servico: f.servico, titulo: f.titulo.trim(), descricao: ouNulo(f.descricao) },
      { onSuccess: (r: PedidoEnviado) => (r.avisoFotos ? setAviso(r.avisoFotos) : fechar()) },
    );
  }

  return (
    <JanelaPortal
      etiqueta="Pedidos"
      titulo="Novo pedido"
      descricao="Diga o que precisa. A BMG Services analisa e responde. Se tiver custo, recebe uma proposta para aprovar."
      erro={erro}
      aGravar={criar.isPending}
      rotuloEnviar="Enviar pedido"
      aoSubmeter={enviar}
      fechar={fechar}
      rodape={aviso ? <RodapeAviso aviso={aviso} fechar={fechar} /> : undefined}
    >
      <fieldset className="space-y-2">
        <legend className="mb-1 text-[13px] font-semibold text-muted-foreground">O que quer pedir</legend>
        {TIPOS_PEDIDO_PORTAL.map((t) => (
          <label key={t.id} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl bg-card p-4 shadow-cartao has-[:checked]:bg-secondary has-[:checked]:ring-[3px] has-[:checked]:ring-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
            <input type="radio" name="pp-tipo" value={t.id} checked={f.tipo === t.id} onChange={() => mudar("tipo", t.id as TipoPedidoPortal)} className="mt-1 h-4 w-4 shrink-0" />
            <span className="min-w-0">
              <span className="block font-semibold">{t.nome}</span>
              <span className="block text-sm text-muted-foreground">{t.ajuda}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Campo id="pp-edificio" rotulo="Edifício">
        <NativeSelect
          id="pp-edificio"
          value={f.edificio_id}
          onValueChange={(v) => mudar("edificio_id", v)}
          placeholder="Escolha o edifício"
          options={edificios.map((e) => ({ value: e.id, label: e.nome }))}
          className="h-11"
        />
      </Campo>
      <Campo id="pp-servico" rotulo="Tipo de serviço">
        <NativeSelect
          id="pp-servico"
          value={f.servico}
          onValueChange={(v) => mudar("servico", v as FormPedidoPortal["servico"])}
          placeholder="Escolha o tipo de serviço"
          options={SERVICOS_PORTAL.map((s) => ({ value: s.id, label: s.nome }))}
          className="h-11"
        />
      </Campo>
      <Campo id="pp-titulo" rotulo="O que precisa">
        <Input id="pp-titulo" value={f.titulo} maxLength={MAX_TITULO} onChange={(e) => mudar("titulo", e.target.value)} placeholder="Ex.: Limpar a sala nova todas as semanas" className="h-11" />
      </Campo>
      <Campo id="pp-descricao" rotulo="Descrição" ajuda="Opcional. Onde, quando, com que frequência, o que for útil.">
        <Textarea id="pp-descricao" value={f.descricao} maxLength={MAX_DESCRICAO} onChange={(e) => mudar("descricao", e.target.value)} rows={4}  />
      </Campo>
    </JanelaPortal>
  );
}

/** Uma avaria por resolver: a BMG já a tem em mãos. */
const ESTADOS_ABERTOS = new Set(["recebido", "em_analise", "incluido", "a_orcamentar", "proposta_enviada", "aceite"]);

export function DialogoAvaria({
  clienteId, edificios, ativos, aCarregarAtivos, erroAtivos, pedidos = [], edificioInicial, ativoInicial, fechar,
}: {
  clienteId: string;
  edificios: EdificioPortal[];
  ativos: AtivoPortal[];
  aCarregarAtivos: boolean;
  erroAtivos: string | null;
  /** Para dizer que esta avaria já foi reportada. */ pedidos?: readonly { ativo_id: string | null; tipo: string; estado: string }[];
  edificioInicial: string | null;
  ativoInicial: string | null;
  fechar: () => void;
}) {
  const criar = useCriarPedidoPortal();
  const reenviar = useReenviarFotosPedidoPortal();
  // O pedido já gravado com fotos por enviar ou por ligar: «Tentar outra vez» usa este pedido, não cria outro.
  const [pendente, setPendente] = useState<PedidoEnviado | null>(null);
  const depoisDeEnviar = (r: PedidoEnviado) => {
    if (!r.avisoFotos) return fechar();
    setPendente(r);
    setAviso(r.avisoFotos);
  };
  // Só vale um edifício e um ativo deste cliente (o endereço pode trazer outros).
  const ativoValido = ativos.find((a) => a.id === ativoInicial) ?? null;
  const edificioValido = edificios.find((e) => e.id === (ativoValido?.edificio_id ?? edificioInicial))?.id ?? (edificios.length === 1 ? edificios[0]!.id : "");
  const [edificioId, setEdificioId] = useState(edificioValido);
  const [ativoId, setAtivoId] = useState(ativoValido?.id ?? "");
  const [aTrocar, setATrocar] = useState(false);
  const [pesquisa, setPesquisa] = useState("");
  const [descricao, setDescricao] = useState("");
  const [fotos, setFotos] = useState<File[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // Se os ativos chegarem depois de abrir (ligação direta), adota o ativo do endereço uma vez.
  const [adotado, setAdotado] = useState(!!ativoValido);
  if (!adotado && ativoValido) {
    setAdotado(true);
    setAtivoId(ativoValido.id);
    setEdificioId(ativoValido.edificio_id);
  }

  const doEdificio = useMemo(() => ativos.filter((a) => a.edificio_id === edificioId), [ativos, edificioId]);
  const filtrados = useMemo(() => filtrarAtivos(doEdificio, pesquisa), [doEdificio, pesquisa]);
  const escolhido = doEdificio.find((a) => a.id === ativoId) ?? null;

  function juntar(novas: File[]) {
    const soImagens = novas.filter((f) => f.type.startsWith("image/"));
    // uma foto de telemóvel anda pelos 3 a 8 MB; acima de 20 MB não é uma foto (e o original segue inteiro quando não dá para reduzir)
    const imagens = soImagens.filter((f) => f.size <= MAX_BYTES_FOTO);
    setFotos((atuais) => [...atuais, ...imagens].slice(0, MAX_FOTOS_AVARIA));
    if (fotos.length + imagens.length > MAX_FOTOS_AVARIA) setErro(`Pode juntar até ${MAX_FOTOS_AVARIA} fotos.`);
    else if (imagens.length < soImagens.length) setErro("Cada foto pode ter até 20 MB.");
    else if (soImagens.length < novas.length) setErro("Só se juntam imagens.");
  }

  const jaReportada = !!escolhido && pedidos.some((p) => p.ativo_id === escolhido.id && p.tipo === "avaria" && ESTADOS_ABERTOS.has(p.estado));
  function enviar() {
    const problema = validarAvaria({ edificio_id: edificioId, ativo_id: ativoId, descricao, fotos: fotos.length }, ativos);
    setErro(problema);
    if (problema || !escolhido) return;
    criar.mutate(
      {
        cliente_id: clienteId,
        edificio_id: edificioId,
        ativo_id: escolhido.id,
        tipo: "avaria",
        servico: servicoDoAtivo(escolhido),
        titulo: tituloAvaria(escolhido),
        descricao: descricao.trim(),
        fotos,
      },
      { onSuccess: depoisDeEnviar },
    );
  }

  const repetirFotos = pendente && (pendente.porEnviar.length > 0 || pendente.porLigar)
    ? () => reenviar.mutate({ id: pendente.id, porEnviar: pendente.porEnviar, caminhos: pendente.caminhos }, { onSuccess: depoisDeEnviar })
    : undefined;

  return (
    <JanelaPortal
      etiqueta="Avarias"
      titulo={escolhido ? `Avaria: ${escolhido.nome}` : "Reportar avaria"}
      descricao={escolhido && !aTrocar ? "Conte o que se passa. A BMG Services recebe logo o pedido." : "Escolha o equipamento e descreva o problema. A BMG Services recebe logo o pedido."}
      erro={erro}
      aGravar={criar.isPending}
      rotuloEnviar="Reportar avaria"
      aoSubmeter={enviar}
      fechar={fechar}
      rodape={aviso ? <RodapeAviso aviso={aviso} fechar={fechar} repetir={repetirFotos} aRepetir={reenviar.isPending} /> : undefined}
    >
      {/* veio do 3D já com o equipamento: só falta dizer o que se passa */}
      {escolhido && !aTrocar ? null : <Campo id="av-edificio" rotulo="Edifício">
        <NativeSelect
          id="av-edificio"
          value={edificioId}
          onValueChange={(v) => {
            setEdificioId(v);
            setAtivoId("");
            setPesquisa("");
          }}
          placeholder="Escolha o edifício"
          options={edificios.map((e) => ({ value: e.id, label: e.nome }))}
          className="h-11"
        />
      </Campo>}

      <fieldset className="space-y-2">
        <legend className="mb-1 text-[13px] font-semibold text-muted-foreground">Equipamento com o problema</legend>
        {!edificioId ? (
          <p className="text-sm text-muted-foreground">Escolha primeiro o edifício.</p>
        ) : erroAtivos ? (
          <p role="alert" className="text-sm text-destructive">Não foi possível ler os equipamentos. {erroAtivos}</p>
        ) : aCarregarAtivos ? (
          <p role="status" className="text-sm text-muted-foreground">A carregar os equipamentos…</p>
        ) : doEdificio.length === 0 ? (
          <p className="text-sm text-muted-foreground">Este edifício ainda não tem equipamentos registados.</p>
        ) : (
          <>
            {escolhido ? (
              <>
              <div className="flex items-center gap-3 rounded-3xl bg-secondary py-2 pl-5 pr-2 text-secondary-foreground">
                <p className="min-w-0 flex-1 py-1 text-sm"><strong className="block break-words text-base">{escolhido.nome}</strong>{[escolhido.piso, escolhido.codigo].filter(Boolean).join(" · ")}</p>
                {aTrocar ? null : <BotaoLigeiro type="button" onClick={() => setATrocar(true)}>Trocar</BotaoLigeiro>}
              </div>
              {jaReportada ? <p role="status" className="rounded-3xl bg-[hsl(var(--bms-sol))] px-5 py-3 text-sm text-[hsl(var(--bms-sol-t))]">Já nos falou deste equipamento e estamos a tratar. Se tiver mais alguma coisa a dizer, escreva aqui em baixo.</p> : null}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Toque no equipamento na lista. Também o pode escolher no 3D, no separador Edifícios.</p>
            )}
            {escolhido && !aTrocar ? null : (
              <>
                <Input aria-label="Pesquisar equipamentos" placeholder="Pesquisar por nome, código ou piso" value={pesquisa} onChange={(e) => setPesquisa(e.target.value)} className="h-11" />
                <ListaEscolhaAtivo nome="av-ativo" ativos={filtrados} escolhido={ativoId} aoEscolher={(id) => { setAtivoId(id); setATrocar(false); }} vazio={`Nenhum equipamento com «${pesquisa}».`} />
              </>
            )}
          </>
        )}
      </fieldset>

      <Campo id="av-descricao" rotulo="O que se passa">
        <Textarea id="av-descricao" value={descricao} maxLength={MAX_DESCRICAO} onChange={(e) => setDescricao(e.target.value)} rows={4} placeholder="Ex.: Não arrefece desde ontem e faz barulho."  />
      </Campo>

      {/* as fotos vão para um espaço privado que só abre com conta: pela ligação do cliente ainda não se enviam */}
      <div className={orgDoPortal() ? "hidden" : "space-y-2"}>
        <p className="text-[13px] font-semibold text-muted-foreground">Fotos (opcional)</p>
        {fotos.length ? (
          <ul className="space-y-1">
            {fotos.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex min-h-11 items-center gap-2 rounded-2xl bg-card px-4 text-sm">
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <button
                  type="button"
                  onClick={() => setFotos((x) => x.filter((_, j) => j !== i))}
                  aria-label={`Tirar a foto ${f.name}`}
                  className="grid h-11 w-11 shrink-0 place-items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          aria-label="Tirar ou escolher fotos"
          tabIndex={-1}
          onChange={(e) => {
            juntar(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <BotaoSecundario type="button" className="w-full sm:w-auto" disabled={fotos.length >= MAX_FOTOS_AVARIA} onClick={() => input.current?.click()}>
          <Camera className="mr-2 h-4 w-4" aria-hidden="true" />
          {fotos.length ? "Juntar mais fotos" : "Tirar ou escolher fotos"}
        </BotaoSecundario>
      </div>
    </JanelaPortal>
  );
}

