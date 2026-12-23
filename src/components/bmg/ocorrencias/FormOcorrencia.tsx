// BMG-Services (fase 1): o formulário da ocorrência (criar e editar), num diálogo largo do «tema v2» em três secções numeradas
// («1 · O que se passa», «2 · Onde», «3 · Quem trata e prazos») com o resumo ao vivo à direita. Regras do contrato (iguais às de
// sempre; o redesenho é só de ecrã):
//  - criar: o edifício (escolhido aqui quando vem da página Ocorrências) e a empresa responsável (só as de orgs_criar_ocorrencia);
//  - o Responsável é uma pessoa ativa do RH da empresa da ocorrência (bmg_pessoas_resumo), por isso muda com a empresa;
//  - o equipamento é do mesmo edifício e da mesma empresa;
//  - editar não muda o edifício, a empresa nem o estado (o estado muda-se nos botões da ocorrência);
//  - título obrigatório ≤ 200; SLA inteiro 1–720 (vazio = sem SLA); extra ≥ 0, com vírgula decimal.
// 20270166300000: na secção 1 a categoria, o impacto, a data/hora de deteção e quem reportou; na 2 o acesso ao local; a secção 4
// tem as fotografias (criar: ficam em fila e carregam depois do registo, com o id devolvido; editar: carregam já). Criar envia só os
// campos de detalhe preenchidos; editar envia só os que mudaram (form/detalhe.ts). Carregar fotografias = executar ou editar na
// empresa executora — o técnico (só executar) vê o formulário só para leitura, mas carrega fotografias.
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  CalendarCheck2, Camera, CircleArrowDown, ConciergeBell, Euro, FileText, Globe, Lock, MapPin, MessageSquarePlus, Phone, Siren, TriangleAlert,
  UserRound, UsersRound, Wrench, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Alerta } from "@/components/frota/campos";
import { cn } from "@/lib/utils";
import { useCarteira, useEdificio } from "@/hooks/bmg/useEdificios";
import {
  useCarregarFotosOcorrencia, useCriarOcorrencia, useEditarOcorrencia, useOcorrencia, usePessoasResumo, type DadosOcorrencia,
} from "@/hooks/bmg/useOcorrencias";
import { espacosOrdenados } from "@/hooks/bmg/useEspacos";
import {
  ROTULO_ORIGEM, ROTULO_PRIORIDADE, ROTULO_TIPO_OCORRENCIA, type CategoriaOcorrencia, type OcorrenciaResumo, type OrigemOcorrencia, type Prioridade, type TipoOcorrencia,
} from "@/hooks/bmg/tipos";
import { tomEmpresa, type TomEmpresa } from "../pecas";
import { CampoDuracao } from "../CampoDuracao";
import { erroDuracao } from "../duracao";
import { PASSOS_CORRETIVA, SO_LEITURA, podeExecutarOc, soLeitura as soLeituraOc } from "./regras";
import { FotosOcorrencia, filaValida, libertarFila, type FotoEmFila } from "./FotosOcorrencia";
import { InterruptoresImpacto, OPCOES_ACESSO, OPCOES_CATEGORIA } from "./form/CamposDetalhe";
import {
  MAX_ACESSO_NOTAS, MAX_REP_CONTACTO, MAX_REP_FRACAO, MAX_REP_NOME, camposDetalhe, dadosDetalheCriar, dadosDetalheEditar, paraLocal,
  validarDetalhe, type CamposDetalhe,
} from "./form/detalhe";
import { CampoSla } from "./form/CampoSla";
import { AvisoPorResolver, CartaoEdificio, CartaoEquipamento, SelectAgrupado } from "./form/LocalOcorrencia";
import { gruposEquipamentos, gruposEspacos, porResolverEm } from "./form/local";
import { ResumoOcorrencia, type DadosResumo } from "./form/ResumoOcorrencia";
import { CampoForm, RotuloGrupo, SecaoForm } from "./form/SecaoForm";
import { SeletorCartoes, type OpcaoCartao } from "./form/SeletorCartoes";
import { SeletorResponsavel } from "./form/SeletorResponsavel";
import { formatarExtra, horasSlaValidas, lerExtra, limiteSla, slaDeEnsaio, textoLimite } from "./form/formatos";
import "./form/form-ocorrencia.css";

interface Props {
  /** Editar esta ocorrência; sem ela, cria. */
  ocorrencia?: OcorrenciaResumo | null;
  /** O edifício (na ficha); sem ele escolhe-se aqui. */
  edificioId?: string | null;
  /** Espaço já escolhido (ex. a partir da maquete). */
  espacoId?: string | null;
  /** Criar com isto já escrito (ex. a partir do Comando). */
  inicial?: { titulo?: string; prioridade?: Prioridade; categoria?: CategoriaOcorrencia | null };
  aoFechar: () => void;
  aoGravar?: (id: string) => void;
}

const MAX_TITULO = 200;
const MAX_DESCRICAO = 4000;

/* ------------------------------------------------------------------ opções (rótulos de tipos.ts) ------------------------------------------------------------------ */

const DESC_TIPO: Record<TipoOcorrencia, { icone: LucideIcon; frase: string; tom: string }> = {
  pedido: { icone: MessageSquarePlus, frase: "Algo pedido pelo cliente, pelos condóminos ou pela portaria.", tom: "bg-[#4462ff]/10 text-[#2f4be0] dark:text-[#b3beff]" },
  preventiva: { icone: CalendarCheck2, frase: "Manutenção planeada, para evitar avarias.", tom: "bg-[hsl(152_60%_36%)]/12 text-[hsl(152_60%_28%)] dark:text-[hsl(150_55%_62%)]" },
  corretiva: { icone: Wrench, frase: "Reparar uma avaria. Só arranca com a estimativa aprovada.", tom: "bg-[#c99a4a]/15 text-[#7a5a1f] dark:text-[#e7c88f]" },
};
const OPCOES_TIPO: OpcaoCartao<TipoOcorrencia>[] = (["pedido", "preventiva", "corretiva"] as const).map((t) => ({
  valor: t, rotulo: ROTULO_TIPO_OCORRENCIA[t], descricao: DESC_TIPO[t].frase, icone: DESC_TIPO[t].icone, tomIcone: DESC_TIPO[t].tom,
}));

const DESC_PRIORIDADE: Record<Prioridade, { icone: LucideIcon; frase: string; ativo: string; ic: string }> = {
  alta: {
    icone: Siren, frase: "Urgente: segurança ou uso do edifício em causa.",
    ativo: "border-[#c4224a] bg-[#c4224a]/[0.06] shadow-[0_0_0_3px_rgba(196,34,74,0.16)] dark:bg-[#c4224a]/15", ic: "bg-[#c4224a] text-white",
  },
  media: {
    icone: TriangleAlert, frase: "Importante, sem parar o edifício.",
    ativo: "border-[#d68c14] bg-[#fbeccc]/50 shadow-[0_0_0_3px_rgba(214,140,20,0.18)] dark:bg-[#d68c14]/15", ic: "bg-[#fbeccc] text-[#6b4300] dark:bg-[#d68c14]/25 dark:text-[#f3c26b]",
  },
  baixa: {
    icone: CircleArrowDown, frase: "Pode esperar pela próxima visita.",
    ativo: "border-[#4462ff] bg-[#e3e8ff]/50 shadow-[0_0_0_3px_rgba(68,98,255,0.16)] dark:bg-[#4462ff]/15", ic: "bg-[#e3e8ff] text-[#1d2a8f] dark:bg-[#4462ff]/25 dark:text-[#c3cbff]",
  },
};
const OPCOES_PRIORIDADE: OpcaoCartao<Prioridade>[] = (["alta", "media", "baixa"] as const).map((p) => ({
  valor: p, rotulo: ROTULO_PRIORIDADE[p], descricao: DESC_PRIORIDADE[p].frase, icone: DESC_PRIORIDADE[p].icone,
  tomAtivo: DESC_PRIORIDADE[p].ativo, tomIcone: DESC_PRIORIDADE[p].ic,
}));

const ICONE_ORIGEM: Record<OrigemOcorrencia, LucideIcon> = { equipa: UsersRound, concierge: ConciergeBell, portal: Globe, telefone: Phone };
const OPCOES_ORIGEM: OpcaoCartao<OrigemOcorrencia>[] = (Object.keys(ROTULO_ORIGEM) as OrigemOcorrencia[]).map((o) => ({
  valor: o, rotulo: ROTULO_ORIGEM[o], icone: ICONE_ORIGEM[o], tomIcone: "text-[#4462ff] dark:text-[#b3beff]",
}));

/** O ponto da empresa no tom dela (BMGest preto, BM24 azul, BMClean azul-claro, BMConcierge índigo). */
const COR_EMPRESA: Record<TomEmpresa, string> = {
  gest: "bg-black dark:bg-white", m24: "bg-[#4462ff]", clean: "bg-[#8c9dff]", conc: "bg-[#5b6cf0]", outra: "bg-muted-foreground/50",
};

const PASSOS_CABECA = [
  { n: 1, rotulo: "O que se passa", ancora: "foc-s1" },
  { n: 2, rotulo: "Onde", ancora: "foc-s2" },
  { n: 3, rotulo: "Quem trata e prazos", ancora: "foc-s3" },
  { n: 4, rotulo: "Fotografias", ancora: "foc-s4" },
] as const;

/** «Limpar» ao lado do rótulo de uma escolha opcional (categoria, acesso). */
function BotaoLimpar({ aoLimpar, rotulo, desativado }: { aoLimpar: () => void; rotulo: string; desativado?: boolean }) {
  return (
    <button type="button" onClick={aoLimpar} disabled={desativado} aria-label={rotulo}
      className="text-xs font-semibold text-[#2f4be0] underline-offset-2 hover:underline disabled:opacity-50 dark:text-[#b3beff]">
      Limpar
    </button>
  );
}

const diaLocal = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function FormOcorrencia({ ocorrencia, edificioId, espacoId, inicial, aoFechar, aoGravar }: Props) {
  const editar = !!ocorrencia;
  const [edificio, setEdificio] = useState<string>(ocorrencia?.edificio_id ?? edificioId ?? "");
  const carteira = useCarteira();
  const { ficha, carregando } = useEdificio(edificio || null);
  const [f, setF] = useState(() => ({
    organization_id: ocorrencia?.organization_id ?? "",
    titulo: ocorrencia?.titulo ?? inicial?.titulo ?? "",
    descricao: ocorrencia?.descricao ?? "",
    tipo: (ocorrencia?.tipo ?? "pedido") as TipoOcorrencia,
    prioridade: (ocorrencia?.prioridade ?? inicial?.prioridade ?? "media") as Prioridade,
    origem: (ocorrencia?.origem ?? "equipa") as OrigemOcorrencia,
    espaco_id: ocorrencia?.espaco_id ?? espacoId ?? "",
    equipamento_id: ocorrencia?.equipamento_id ?? "",
    responsavel_pessoa_id: ocorrencia?.responsavel_pessoa_id ?? "",
    sla_horas: ocorrencia?.sla_horas != null ? String(ocorrencia.sla_horas) : "",
    fora_contrato: ocorrencia?.fora_contrato ?? false,
    orcamento_extra: ocorrencia?.orcamento_extra ? String(ocorrencia.orcamento_extra) : "",
    // 23/12: quando se vai lá e quanto demora (tudo opcional)
    data_prevista: ocorrencia?.data_prevista ?? "",
    hora_prevista: ocorrencia?.hora_prevista ?? "",
    duracao_min: ocorrencia?.duracao_min ?? (null as number | null),
  }));
  // 20270166300000: os campos de detalhe e o que veio do servidor (editar envia só o que mudou)
  const [detInicial] = useState<CamposDetalhe>(() => camposDetalhe(ocorrencia));
  const [det, setDet] = useState<CamposDetalhe>(() => (!editar && inicial?.categoria ? { ...detInicial, categoria: inicial.categoria } : detInicial));
  const mudarDet = <K extends keyof CamposDetalhe>(k: K, v: CamposDetalhe[K]) => setDet((x) => ({ ...x, [k]: v }));
  const [fila, setFila] = useState<FotoEmFila[]>([]);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [tentativa, setTentativa] = useState(0);
  const mudar = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const formRef = useRef<HTMLFormElement>(null);
  const corpoRef = useRef<HTMLDivElement>(null);

  // o relógio do resumo e do limite do SLA (de 30 em 30 segundos)
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setAgora(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  // as empresas que se podem escolher: as de orgs_criar_ocorrencia, com o nome curto das ligadas
  const empresas = useMemo(() => {
    if (!ficha) return [];
    const nomes = new Map(ficha.empresas.map((e) => [e.org_id, e.nome_curto]));
    return (ficha.permissoes?.orgs_criar_ocorrencia ?? []).map((id) => ({ value: id, label: nomes.get(id) ?? "Empresa" }));
  }, [ficha]);
  useEffect(() => {
    if (!editar && !f.organization_id && empresas.length === 1) mudar("organization_id", empresas[0]!.value);
  }, [editar, empresas, f.organization_id]);

  const { pessoas, carregando: aCarregarPessoas } = usePessoasResumo(f.organization_id || null);
  const espacos = useMemo(() => espacosOrdenados(ficha?.espacos ?? []), [ficha]);
  const equipamentos = useMemo(() => (ficha?.equipamentos ?? []).filter((q) => q.organization_id === f.organization_id), [ficha, f.organization_id]);

  const criar = useCriarOcorrencia();
  const guardar = useEditarOcorrencia();
  const carregarFotos = useCarregarFotosOcorrencia();
  const aGravar = criar.isPending || guardar.isPending || carregarFotos.isPending;
  const soLeitura = editar && !ocorrencia!.pode_editar;

  // fotografias: editar mostra as guardadas (bmg_ler_ocorrencia; a ficha já as leu) e carrega já; criar deixa-as em fila.
  // Carregar = executar ou editar na executora (ao criar: orgs_executar_ocorrencia da ficha do edifício, quando o servidor a manda).
  const { detalhe } = useOcorrencia(editar ? ocorrencia!.id : null);
  const orgsExecutar = ficha?.permissoes?.orgs_executar_ocorrencia;
  const podeFotosNaEmpresa = (org: string) => !!org && (orgsExecutar ? orgsExecutar.includes(org) : true);
  const podeCarregarFotos = editar ? podeExecutarOc(ocorrencia!) : podeFotosNaEmpresa(f.organization_id);
  const porqueSemFotos = editar
    ? "Só quem executa ou edita ocorrências na empresa responsável acrescenta fotografias."
    : !f.organization_id ? "Escolha primeiro a empresa responsável (secção 3)."
      : "Só quem executa ocorrências na empresa responsável acrescenta fotografias: podem ser acrescentadas depois, na ficha.";
  const agoraMax = paraLocal(new Date(agora).toISOString());
  const contactoEscondido = editar && !podeExecutarOc(ocorrencia!);

  const validar = (): boolean => {
    const e: Record<string, string> = {};
    if (!edificio) e.edificio = "Escolha o edifício.";
    if (!editar && !f.organization_id) e.organization_id = "Escolha a empresa responsável.";
    if (!f.titulo.trim()) e.titulo = "O título é obrigatório.";
    else if (f.titulo.trim().length > MAX_TITULO) e.titulo = "No máximo 200 caracteres.";
    const sla = f.sla_horas.trim() ? Number(f.sla_horas) : null;
    if (sla !== null && (!Number.isInteger(sla) || sla < 1 || sla > 720)) e.sla_horas = "Entre 1 e 720 horas.";
    const extra = lerExtra(f.orcamento_extra);
    if (extra !== null && (!Number.isFinite(extra) || extra < 0)) e.orcamento_extra = "Um valor igual ou maior que zero.";
    const dur = erroDuracao(f.duracao_min, !!f.hora_prevista);
    if (dur) e.duracao_min = f.duracao_min === null ? "Para marcar a hora, diga quanto demora." : dur;
    if (f.hora_prevista && !f.data_prevista) e.data_prevista = "Escolha o dia da visita.";
    else if (f.data_prevista && f.data_prevista !== (ocorrencia?.data_prevista ?? "") && f.data_prevista < agoraMax.slice(0, 10)) e.data_prevista = "Esse dia já passou.";
    const agoraMs = Date.now();
    Object.assign(e, validarDetalhe(det, editar ? new Date(ocorrencia!.criada_em).getTime() : agoraMs, agoraMs));
    if (!filaValida(fila)) e.fotos = "Há legendas com mais de 300 caracteres.";
    setErros(e);
    return Object.keys(e).length === 0;
  };

  // depois de uma tentativa falhada, o foco vai para o primeiro campo com erro
  useEffect(() => {
    if (!tentativa) return;
    const el = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    // num grupo de cartões o foco vai para a opção que recebe o Tab
    const alvo = el?.getAttribute("role") === "radiogroup" ? el.querySelector<HTMLElement>('[tabindex="0"]') : el;
    alvo?.focus();
  }, [tentativa]);

  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    if (soLeitura) return;
    if (!validar()) { setTentativa((n) => n + 1); return; }
    const dados: DadosOcorrencia = {
      titulo: f.titulo.trim(), descricao: f.descricao.trim() || null, tipo: f.tipo, prioridade: f.prioridade, origem: f.origem,
      espaco_id: f.espaco_id || null, equipamento_id: f.equipamento_id || null, responsavel_pessoa_id: f.responsavel_pessoa_id || null,
      sla_horas: f.sla_horas.trim() ? Number(f.sla_horas) : null, fora_contrato: f.fora_contrato,
      orcamento_extra: f.orcamento_extra.trim() ? Number(f.orcamento_extra.replace(",", ".")) : 0,
      // só o que se mexeu (vazio limpa)
      ...(f.data_prevista !== (ocorrencia?.data_prevista ?? "") ? { data_prevista: f.data_prevista || null } : {}),
      ...(f.hora_prevista !== (ocorrencia?.hora_prevista ?? "") ? { hora_prevista: f.hora_prevista || null } : {}),
      ...(f.duracao_min !== (ocorrencia?.duracao_min ?? null) ? { duracao_min: f.duracao_min } : {}),
    };
    const fotos = podeCarregarFotos ? fila.map((x) => ({ ficheiro: x.ficheiro, legenda: x.legenda })) : [];
    try {
      if (editar) {
        await guardar.mutateAsync({ id: ocorrencia!.id, dados: { ...dados, ...dadosDetalheEditar(detInicial, det) } });
        if (fotos.length) await carregarFotos.mutateAsync({ ocorrencia: ocorrencia!.id, fotos, prefixo: detalhe?.fotos_prefixo }).catch(() => undefined);
        aoGravar?.(ocorrencia!.id);
      } else {
        const id = await criar.mutateAsync({ ...dados, ...dadosDetalheCriar(det), edificio_id: edificio, organization_id: f.organization_id });
        // a ocorrência ficou registada: as fotografias da fila carregam agora (se falharem, o toast diz e acrescentam-se na ficha)
        if (id && fotos.length) await carregarFotos.mutateAsync({ ocorrencia: id, fotos }).catch(() => undefined);
        aoGravar?.(id);
      }
      libertarFila(fila);
      aoFechar();
    } catch { /* o toast já disse porquê; o formulário fica aberto */ }
  };

  const semPodeCriar = !editar && !!ficha && empresas.length === 0;
  const irPara = (ancora: string) => {
    const el = corpoRef.current?.querySelector<HTMLElement>(`#${ancora}`);
    el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };

  /* ---------- o que se mostra (derivado; nada disto é gravado) ---------- */
  const nomeEmpresa = editar ? ocorrencia!.empresa : empresas.find((e) => e.value === f.organization_id)?.label ?? null;
  const espacoEscolhido = espacos.find((s) => s.id === f.espaco_id);
  const equipEscolhido = equipamentos.find((q) => q.id === f.equipamento_id);
  const pessoaEscolhida = pessoas.find((p) => p.id === f.responsavel_pessoa_id);
  const nomeResponsavel = pessoaEscolhida?.nome
    ?? (f.responsavel_pessoa_id && f.responsavel_pessoa_id === ocorrencia?.responsavel_pessoa_id ? ocorrencia.responsavel_nome : null)
    ?? (f.responsavel_pessoa_id ? "Pessoa" : null);
  const ocorrenciasFicha = ficha?.ocorrencias ?? [];
  const noEspaco = porResolverEm(ocorrenciasFicha, "espaco_id", f.espaco_id, ocorrencia?.id);
  const noEquipamento = porResolverEm(ocorrenciasFicha, "equipamento_id", f.equipamento_id, ocorrencia?.id);

  const horas = horasSlaValidas(f.sla_horas);
  const inicioSla = editar ? new Date(ocorrencia!.criada_em).getTime() : agora;
  const slaIgual = editar && (horas ?? null) === (ocorrencia!.sla_horas ?? null);
  const sla = slaIgual
    ? ocorrencia!
    : slaDeEnsaio(horas, editar
      ? { estado: ocorrencia!.estado, criada_em: ocorrencia!.criada_em, resolvida_em: ocorrencia!.resolvida_em }
      : { estado: "aberta", criada_em: new Date(agora).toISOString(), resolvida_em: null });
  const extraValor = lerExtra(f.orcamento_extra);

  const resumo: DadosResumo = {
    numero: editar ? ocorrencia!.numero ?? "Ocorrência" : null,
    estado: editar ? ocorrencia!.estado : null,
    titulo: f.titulo,
    tipo: f.tipo,
    prioridade: f.prioridade,
    origem: f.origem,
    empresa: nomeEmpresa,
    edificio: ficha?.edificio.nome ?? ocorrencia?.edificio_nome ?? carteira.edificios.find((b) => b.id === edificio)?.nome ?? null,
    espaco: espacoEscolhido?.nome ?? (f.espaco_id && f.espaco_id === ocorrencia?.espaco_id ? ocorrencia.espaco_nome : null),
    equipamento: equipEscolhido?.nome ?? (f.equipamento_id && f.equipamento_id === ocorrencia?.equipamento_id ? ocorrencia.equipamento_nome : null),
    responsavel: nomeResponsavel,
    cargo: pessoaEscolhida?.cargo ?? null,
    sla,
    limiteTexto: horas ? textoLimite(limiteSla(inicioSla, horas), agora) : null,
    foraContrato: f.fora_contrato,
    extra: f.fora_contrato && extraValor !== null && Number.isFinite(extraValor) && extraValor > 0 ? extraValor : null,
    categoria: det.categoria || null,
    impacto: { afeta_residentes: det.afeta_residentes, risco_seguranca: det.risco_seguranca, edificio_parado: det.edificio_parado },
    fotos: (editar ? detalhe?.fotos?.length ?? ocorrencia!.fotos_n ?? 0 : 0) + fila.length,
  };
  const nErros = Object.keys(erros).length;

  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent
        closeLabel="Fechar o formulário"
        className="foc-dialogo flex max-h-[94dvh] w-[calc(100%-1rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl"
      >
        <form ref={formRef} onSubmit={submeter} noValidate className="flex min-h-0 flex-1 flex-col">
          {/* ---------- cabeçalho ---------- */}
          <DialogHeader className="foc-cabeca shrink-0 space-y-0 text-left">
            <p className="foc-etiqueta w-fit">{editar ? (soLeitura ? "Consultar ocorrência" : "Editar ocorrência") : "Registo de ocorrência"}</p>
            <DialogTitle className="mt-3 text-[22px] font-semibold leading-tight tracking-tight sm:text-[26px]">
              {editar ? `Ocorrência ${ocorrencia!.numero ?? ""}`.trim() : "Nova ocorrência"}
            </DialogTitle>
            <DialogDescription className="mt-1.5 max-w-2xl text-[13.5px]">
              {editar ? `${ocorrencia!.edificio_nome ?? ""} · ${ocorrencia!.empresa ?? ""}` : "Registe o que se passa, onde e quem trata. O prazo de resposta (SLA) conta desde o registo."}
            </DialogDescription>
            <nav aria-label="Secções do formulário" className="foc-passos">
              {PASSOS_CABECA.map((p) => (
                <button key={p.n} type="button" onClick={() => irPara(p.ancora)}>
                  <span aria-hidden="true">{p.n}</span><span>{p.rotulo}</span>
                </button>
              ))}
            </nav>
          </DialogHeader>

          {/* ---------- corpo: secções + resumo ---------- */}
          <div ref={corpoRef} className="foc-corpo min-h-0 flex-1 overflow-y-auto">
            <div className="grid gap-5 p-3 sm:p-6 lg:grid-cols-[minmax(0,1fr)_300px]">
              <div className="grid min-w-0 content-start gap-5">
                {soLeitura ? (
                  <Alerta tom="info" icone={Lock}>
                    {soLeituraOc(ocorrencia!) ? `${SO_LEITURA} Pode consultar, mas não gravar.` : "Os dados da ocorrência são do responsável. A execução (iniciar, concluir, material e notas) faz-se na ficha da ocorrência."}
                  </Alerta>
                ) : null}
                {semPodeCriar ? <Alerta tom="warn" icone={Lock}>Sem permissão para abrir ocorrências neste edifício.</Alerta> : null}

                {/* 1 · O que se passa */}
                <SecaoForm numero={1} ancora="foc-s1" titulo="O que se passa" icone={FileText} texto="Um título curto, o tipo, a prioridade e a origem. Na descrição, os pormenores.">
                  <CampoForm rotulo="Título" erro={erros.titulo} contador={{ n: f.titulo.length, max: MAX_TITULO }}>
                    {(p) => (
                      <Input {...p} value={f.titulo} maxLength={MAX_TITULO} disabled={soLeitura} onChange={(e) => mudar("titulo", e.target.value)}
                        placeholder="Ex.: Elevador A parado entre o 2.º e o 3.º piso" className="h-12 rounded-xl text-[15px] font-medium" />
                    )}
                  </CampoForm>

                  <div>
                    <RotuloGrupo id="foc-rot-tipo">Tipo</RotuloGrupo>
                    <SeletorCartoes rotuloId="foc-rot-tipo" valor={f.tipo} opcoes={OPCOES_TIPO} desativado={soLeitura} aoMudar={(v) => mudar("tipo", v)} />
                    {f.tipo === "corretiva" ? (
                      <div className="foc-corretiva mt-3" data-testid="oc-passos-corretiva">
                        <p className="flex items-start gap-2 text-[13px] font-medium">
                          <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-[#a37a33] dark:text-[#e7c88f]" aria-hidden="true" />
                          Uma corretiva só arranca com a estimativa de custo aprovada pelo cliente.
                        </p>
                        <ol aria-label="Passos da corretiva">{PASSOS_CORRETIVA.map((p) => <li key={p}>{p}</li>)}</ol>
                      </div>
                    ) : null}
                  </div>

                  <div>
                    <RotuloGrupo id="foc-rot-prioridade">Prioridade</RotuloGrupo>
                    <SeletorCartoes rotuloId="foc-rot-prioridade" valor={f.prioridade} opcoes={OPCOES_PRIORIDADE} desativado={soLeitura}
                      aoMudar={(v) => mudar("prioridade", v)} className="[&>button]:min-h-[84px]" />
                  </div>

                  <div>
                    <RotuloGrupo id="foc-rot-origem">Origem</RotuloGrupo>
                    <SeletorCartoes variante="botao" rotuloId="foc-rot-origem" valor={f.origem} opcoes={OPCOES_ORIGEM} desativado={soLeitura}
                      aoMudar={(v) => mudar("origem", v)} />
                  </div>

                  <CampoForm rotulo="Descrição" contador={{ n: f.descricao.length, max: MAX_DESCRICAO }}>
                    {(p) => (
                      <Textarea {...p} rows={5} maxLength={MAX_DESCRICAO} value={f.descricao} disabled={soLeitura} onChange={(e) => mudar("descricao", e.target.value)}
                        className="rounded-xl leading-relaxed"
                        placeholder={"O que se vê ou ouve (sintomas), desde quando acontece e o que já se tentou fazer.\nEx.: Faz um ruído forte ao parar desde segunda-feira; já se reiniciou o quadro, sem efeito."} />
                    )}
                  </CampoForm>

                  <div>
                    <RotuloGrupo id="foc-rot-categoria"
                      extra={det.categoria && !soLeitura ? <BotaoLimpar rotulo="Limpar a categoria" aoLimpar={() => mudarDet("categoria", "")} /> : null}>
                      Categoria
                    </RotuloGrupo>
                    <SeletorCartoes variante="botao" rotuloId="foc-rot-categoria" valor={det.categoria} opcoes={OPCOES_CATEGORIA} desativado={soLeitura}
                      aoMudar={(v) => mudarDet("categoria", v)} />
                  </div>

                  <div>
                    <RotuloGrupo id="foc-rot-impacto">Impacto</RotuloGrupo>
                    <InterruptoresImpacto rotuloId="foc-rot-impacto" desativado={soLeitura}
                      valor={{ afeta_residentes: det.afeta_residentes, risco_seguranca: det.risco_seguranca, edificio_parado: det.edificio_parado }}
                      aoMudar={(k, v) => mudarDet(k, v)} />
                  </div>

                  <CampoForm rotulo="Detetada em" erro={erros.detetada_em} className="max-w-xs"
                    ajuda={editar ? "Quando o problema foi notado: até ao registo da ocorrência, no máximo um ano antes." : "Quando o problema foi notado (vazio = no registo). No máximo um ano antes."}>
                    {(p) => (
                      <Input {...p} type="datetime-local" value={det.detetada_em} max={agoraMax} disabled={soLeitura}
                        onChange={(e) => mudarDet("detetada_em", e.target.value)} className="h-11 rounded-xl tabular-nums" />
                    )}
                  </CampoForm>

                  <fieldset className="rounded-2xl border bg-muted/20 p-4" aria-describedby="foc-reportou-ajuda">
                    <legend className="flex items-center gap-1.5 px-1 text-[13px] font-semibold">
                      <UserRound className="h-4 w-4 text-[#4462ff]" aria-hidden="true" />Quem reportou
                    </legend>
                    <p id="foc-reportou-ajuda" className="mb-3 text-xs text-muted-foreground">Condómino, porteiro ou quem deu o alerta. Tudo opcional.</p>
                    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
                      <CampoForm rotulo="Nome" erro={erros.reportado_por_nome} contador={{ n: det.reportado_por_nome.length, max: MAX_REP_NOME }}>
                        {(p) => (
                          <Input {...p} value={det.reportado_por_nome} maxLength={MAX_REP_NOME} disabled={soLeitura} placeholder="Ex.: Maria Silva"
                            onChange={(e) => mudarDet("reportado_por_nome", e.target.value)} className="h-11 rounded-xl" />
                        )}
                      </CampoForm>
                      <CampoForm rotulo="Fração" erro={erros.reportado_por_fracao} contador={{ n: det.reportado_por_fracao.length, max: MAX_REP_FRACAO }}>
                        {(p) => (
                          <Input {...p} value={det.reportado_por_fracao} maxLength={MAX_REP_FRACAO} disabled={soLeitura} placeholder="Ex.: 3.º Esq."
                            onChange={(e) => mudarDet("reportado_por_fracao", e.target.value)} className="h-11 rounded-xl" />
                        )}
                      </CampoForm>
                    </div>
                    <CampoForm rotulo="Contacto" erro={erros.reportado_por_contacto} className="mt-4"
                      contador={contactoEscondido ? undefined : { n: det.reportado_por_contacto.length, max: MAX_REP_CONTACTO }}
                      ajuda={contactoEscondido ? "O contacto só é visível para quem executa ou edita a ocorrência." : "Telefone ou email. Só quem executa ou edita a ocorrência o vê."}>
                      {(p) => (
                        <Input {...p} value={det.reportado_por_contacto} maxLength={MAX_REP_CONTACTO} disabled={soLeitura || contactoEscondido}
                          placeholder={contactoEscondido ? "Reservado" : "Ex.: 912 345 678"} autoComplete="off"
                          onChange={(e) => mudarDet("reportado_por_contacto", e.target.value)} className="h-11 rounded-xl" />
                      )}
                    </CampoForm>
                  </fieldset>
                </SecaoForm>

                {/* 2 · Onde */}
                <SecaoForm numero={2} ancora="foc-s2" titulo="Onde" icone={MapPin} texto="O edifício, o espaço e, se for o caso, o equipamento.">
                  {!editar && !edificioId ? (
                    <CampoForm rotulo="Edifício" erro={erros.edificio}>
                      {(p) => (
                        <NativeSelect {...p} value={edificio} className="h-11 rounded-xl"
                          onValueChange={(v) => { setEdificio(v); mudar("organization_id", ""); mudar("espaco_id", ""); mudar("equipamento_id", ""); }}
                          placeholder={carteira.carregando ? "A carregar…" : "Escolha o edifício"}
                          options={carteira.edificios.map((b) => ({ value: b.id, label: b.nome }))} />
                      )}
                    </CampoForm>
                  ) : null}
                  {edificio ? (
                    <CartaoEdificio edificio={ficha?.edificio ?? null} aCarregar={carregando} bloqueado={editar ? "Não muda ao editar" : undefined} />
                  ) : null}

                  <div className="grid gap-5 sm:grid-cols-2">
                    <div className="space-y-3">
                      <CampoForm rotulo="Espaço" ajuda={ficha && !espacos.length ? "Este edifício ainda não tem espaços." : undefined}>
                        {(p) => (
                          <SelectAgrupado {...p} value={f.espaco_id} disabled={soLeitura || !ficha} vazio="Sem espaço"
                            onValueChange={(v) => mudar("espaco_id", v)} grupos={gruposEspacos(espacos)} />
                        )}
                      </CampoForm>
                      <AvisoPorResolver onde="Este espaço" lista={noEspaco} />
                    </div>
                    <div className="space-y-3">
                      <CampoForm rotulo="Equipamento"
                        ajuda={!f.organization_id ? "Escolha primeiro a empresa responsável (secção 3)." : ficha && !equipamentos.length ? "Sem equipamentos desta empresa no edifício." : "Os equipamentos da empresa responsável."}>
                        {(p) => (
                          <SelectAgrupado {...p} value={f.equipamento_id} disabled={soLeitura || !ficha || !f.organization_id} vazio="Nenhum"
                            onValueChange={(v) => mudar("equipamento_id", v)} grupos={gruposEquipamentos(equipamentos, f.espaco_id)} />
                        )}
                      </CampoForm>
                      <AvisoPorResolver onde="Este equipamento" lista={noEquipamento} />
                    </div>
                  </div>
                  {equipEscolhido ? <CartaoEquipamento q={equipEscolhido} hoje={diaLocal(agora)} /> : null}

                  <div>
                    <RotuloGrupo id="foc-rot-acesso"
                      extra={det.acesso && !soLeitura ? <BotaoLimpar rotulo="Limpar o acesso" aoLimpar={() => mudarDet("acesso", "")} /> : null}>
                      Acesso ao local
                    </RotuloGrupo>
                    <SeletorCartoes variante="botao" rotuloId="foc-rot-acesso" valor={det.acesso} opcoes={OPCOES_ACESSO} desativado={soLeitura}
                      aoMudar={(v) => mudarDet("acesso", v)} />
                  </div>
                  <CampoForm rotulo="Notas de acesso" erro={erros.acesso_notas} contador={{ n: det.acesso_notas.length, max: MAX_ACESSO_NOTAS }}>
                    {(p) => (
                      <Textarea {...p} rows={2} maxLength={MAX_ACESSO_NOTAS} value={det.acesso_notas} disabled={soLeitura}
                        onChange={(e) => mudarDet("acesso_notas", e.target.value)} className="rounded-xl"
                        placeholder="Ex.: chave n.º 4 na portaria, das 8h às 20h; tocar ao 3.º Esq. antes de subir." />
                    )}
                  </CampoForm>
                </SecaoForm>

                {/* 3 · Quem trata e prazos */}
                <SecaoForm numero={3} ancora="foc-s3" titulo="Quem trata e prazos" icone={UsersRound} texto="A empresa que executa, o responsável, o prazo de resposta e se é extra ao contrato.">
                  {!editar ? (
                    <div>
                      <RotuloGrupo id="foc-rot-empresa">Empresa responsável</RotuloGrupo>
                      {empresas.length ? (
                        <SeletorCartoes variante="botao" rotuloId="foc-rot-empresa" valor={f.organization_id}
                          opcoes={empresas.map((e) => ({ valor: e.value, rotulo: e.label, inicio: <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", COR_EMPRESA[tomEmpresa(e.label)])} aria-hidden="true" /> }))}
                          desativado={!ficha} invalido={!!erros.organization_id} descritoPor={erros.organization_id ? "foc-empresa-erro foc-empresa-ajuda" : "foc-empresa-ajuda"}
                          aoMudar={(v) => {
                            mudar("organization_id", v); mudar("responsavel_pessoa_id", ""); mudar("equipamento_id", "");
                            if (fila.length && !podeFotosNaEmpresa(v)) { libertarFila(fila); setFila([]); }
                          }} />
                      ) : (
                        <p className="rounded-xl border border-dashed px-3.5 py-2.5 text-sm text-muted-foreground" aria-invalid={erros.organization_id ? true : undefined} tabIndex={erros.organization_id ? -1 : undefined}>
                          {!edificio ? "Escolha primeiro o edifício." : carregando ? "A carregar…" : "Nenhuma empresa disponível."}
                        </p>
                      )}
                      {erros.organization_id ? (
                        <p id="foc-empresa-erro" role="alert" className="mt-1.5 text-[13px] font-medium text-destructive">{erros.organization_id}</p>
                      ) : null}
                      <p id="foc-empresa-ajuda" className="mt-1.5 text-xs text-muted-foreground">A empresa que executa. O responsável é uma pessoa dessa empresa.</p>
                    </div>
                  ) : (
                    <div>
                      <RotuloGrupo id="foc-rot-empresa">Empresa responsável</RotuloGrupo>
                      <p aria-labelledby="foc-rot-empresa" className="inline-flex items-center gap-2 rounded-xl border bg-muted/40 px-3.5 py-2 text-sm font-semibold">
                        {ocorrencia!.empresa ?? "—"}
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-muted-foreground"><Lock className="h-3 w-3" aria-hidden="true" />não muda ao editar</span>
                      </p>
                    </div>
                  )}

                  <CampoForm rotulo="Responsável" ajuda={f.organization_id ? "Pessoas ativas do RH da empresa responsável." : "Escolha primeiro a empresa."}>
                    {(p) => (
                      <SeletorResponsavel controlo={p} valor={f.responsavel_pessoa_id} pessoas={pessoas} empresa={nomeEmpresa} aCarregar={aCarregarPessoas}
                        desativado={soLeitura || !f.organization_id} nomeAtual={ocorrencia?.responsavel_nome}
                        aoMudar={(v) => mudar("responsavel_pessoa_id", v)} />
                    )}
                  </CampoForm>

                  <CampoSla valor={f.sla_horas} aoMudar={(v) => mudar("sla_horas", v)} erro={erros.sla_horas} desativado={soLeitura}
                    inicio={inicioSla} agora={agora} editar={editar} />

                  <div className="rounded-2xl border bg-muted/20 p-4">
                    <p className="text-sm font-semibold">Quando se vai lá</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">Opcional. Com dia, aparece nesse dia na agenda do responsável; com hora, fica marcada na linha das horas.</p>
                    <div className="mt-3 grid gap-4 sm:grid-cols-2">
                      <CampoForm rotulo="Dia da visita" erro={erros.data_prevista}>
                        {(p) => <Input {...p} type="date" min={agoraMax.slice(0, 10)} value={f.data_prevista} disabled={soLeitura} onChange={(e) => mudar("data_prevista", e.target.value)} className="h-11 rounded-xl" />}
                      </CampoForm>
                      <CampoForm rotulo="Hora">
                        {(p) => <Input {...p} type="time" step={900} value={f.hora_prevista} disabled={soLeitura} onChange={(e) => mudar("hora_prevista", e.target.value)} className="h-11 rounded-xl" />}
                      </CampoForm>
                      <CampoDuracao valor={f.duracao_min} aoMudar={(v) => mudar("duracao_min", v)} desativado={soLeitura} erro={erros.duracao_min} className="sm:col-span-2" />
                    </div>
                  </div>

                  <div className={cn("rounded-2xl border p-4 transition-colors", f.fora_contrato ? "border-[#c99a4a]/50 bg-[#c99a4a]/[0.07]" : "bg-muted/20")}>
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <label htmlFor="oc-fora-contrato" className="text-sm font-semibold">Fora do contrato (extra a faturar)</label>
                        <p id="oc-fora-contrato-ajuda" className="mt-0.5 text-xs text-muted-foreground">O trabalho não está incluído no contrato e é faturado à parte.</p>
                      </div>
                      <Switch id="oc-fora-contrato" checked={f.fora_contrato} disabled={soLeitura} aria-describedby="oc-fora-contrato-ajuda"
                        onCheckedChange={(v) => mudar("fora_contrato", v === true)} className="data-[state=checked]:bg-[#c99a4a]" />
                    </div>
                    {f.fora_contrato ? (
                      <CampoForm rotulo="Orçamento do extra (€)" erro={erros.orcamento_extra} className="mt-4 max-w-xs"
                        ajuda="Numa corretiva aprovada, fica com o valor da estimativa se estiver a zero.">
                        {(p) => (
                          <div className="relative">
                            <Input {...p} inputMode="decimal" value={f.orcamento_extra} disabled={soLeitura} placeholder="0,00"
                              onChange={(e) => mudar("orcamento_extra", e.target.value)} onBlur={() => mudar("orcamento_extra", formatarExtra(f.orcamento_extra))}
                              className="h-11 rounded-xl pr-10 text-right tabular-nums" />
                            <Euro className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                          </div>
                        )}
                      </CampoForm>
                    ) : null}
                  </div>
                </SecaoForm>

                {/* 4 · Fotografias */}
                <SecaoForm numero={4} ancora="foc-s4" titulo="Fotografias" icone={Camera}
                  texto={editar ? "As fotografias carregam já, sem esperar pelo «Guardar»." : "Escolha as fotografias: carregam depois de a ocorrência ser registada."}>
                  <FotosOcorrencia fotos={editar ? detalhe?.fotos ?? [] : []} fila={fila} aoMudarFila={setFila} podeCarregar={podeCarregarFotos}
                    porqueNao={porqueSemFotos} ocorrenciaId={editar ? ocorrencia!.id : null} prefixo={detalhe?.fotos_prefixo} desativado={aGravar} />
                  {erros.fotos ? <p role="alert" className="text-[13px] font-medium text-destructive">{erros.fotos}</p> : null}
                </SecaoForm>
              </div>

              <div className="min-w-0 lg:sticky lg:top-0 lg:self-start">
                <ResumoOcorrencia d={resumo} agora={agora} />
              </div>
            </div>
          </div>

          {/* ---------- rodapé fixo ---------- */}
          <div className="foc-rodape">
            <p className={cn("text-[13px]", nErros ? "font-medium text-destructive" : "text-muted-foreground")}>
              {nErros ? (nErros === 1 ? "Há 1 campo por corrigir." : `Há ${nErros} campos por corrigir.`) : soLeitura ? "Só consulta." : "Os campos são verificados ao gravar."}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" className="rounded-xl" onClick={aoFechar}>{soLeitura ? "Fechar" : "Cancelar"}</Button>
              {!soLeitura ? (
                <Button type="submit" className="foc-btn-pri min-w-[160px]" disabled={aGravar || semPodeCriar}>
                  {aGravar ? "A gravar…" : editar ? "Guardar" : "Registar ocorrência"}
                </Button>
              ) : null}
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
