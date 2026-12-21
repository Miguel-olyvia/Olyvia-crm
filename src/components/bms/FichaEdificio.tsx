// BMLar Beta: a ficha do edifício ou lugar (especificação, secções 5.3 e 5.4). Os ativos do edifício, dos três tipos (Equipamento,
// Espaço, Posto), com os campos comuns e os de cada tipo. Na BMG Services edita-se; nas subempresas é só leitura e só aparecem os
// ativos de que a empresa é a responsável (a RLS decide). 18/12: o 3D do edifício (secção 7) por cima da lista; tocar num ativo
// da lista mostra-o no 3D, e vice-versa. O boneco do técnico com check-in aparece junto ao ativo da tarefa em curso.
import { useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Box, MapPin, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { useOrgContexto } from "@/hooks/useOrgContexto";
import { useAtivos, useCliente, useEdificio, useGravarAtivo, useOrgAtivaBms, useRetirarAtivo, useSubempresas, type EmpresaGrupo } from "@/hooks/bms/useBms";
import {
  CRITICIDADES, ESTADOS_ATIVO, NOME_ESTADO, NOME_TIPO, TIPOS_ATIVO, TIPOS_CHAO, USOS_ESPACO, empresaSugerida,
  numeroInvalido, numeroOuNulo, ouNulo, type Ativo, type Criticidade, type EstadoAtivo, type TipoAtivo,
} from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { DialogoEdificio } from "./Clientes";
import { BotaoPrincipal, BotaoSecundario, Cabecalho, Campo, Carregando, Chip, ErroLeitura, Etiqueta, Vazio } from "./pecas";
import { Edificio3D } from "./tresd";
import { PainelSaude } from "./jogo/PainelSaude";
import { SemanaDoEdificio } from "./jogo/SemanaDoEdificio";

const TOM_ESTADO: Record<EstadoAtivo, "ok" | "alerta" | "aviso" | "neutro"> = { ok: "ok", avaria: "alerta", reparacao: "aviso", fora_servico: "neutro" };

export function FichaEdificio() {
  const { id } = useParams<{ id: string }>();
  const org = useOrgAtivaBms();
  const ehMae = useOrgContexto(org).tipoNegocio === "gestao_fm";
  const { data: edificio, isLoading, error } = useEdificio(id);
  const { data: ativos, isLoading: aCarregarAtivos, error: erroAtivos } = useAtivos(id);
  const { data: cliente } = useCliente(edificio?.cliente_id);
  const { data: empresas } = useSubempresas();
  const [filtro, setFiltro] = useState<TipoAtivo | "todos">("todos");
  const [aberto, setAberto] = useState<Ativo | "novo" | null>(null);
  const [editarEdificio, setEditarEdificio] = useState(false);
  // O ativo escolhido no 3D (ou na lista, com «Ver no 3D»): os dois lados mostram o mesmo.
  const [no3d, setNo3d] = useState<string | null>(null);
  const zona3d = useRef<HTMLElement>(null);
  const verNo3d = (id: string) => {
    setNo3d(id);
    zona3d.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const nomeEmpresa = useMemo(() => new Map((empresas ?? []).map((e) => [e.id, e.nome.replace(/\s*Beta$/, "")])), [empresas]);
  const visiveis = (ativos ?? []).filter((a) => filtro === "todos" || a.tipo === filtro);
  const espacos = (ativos ?? []).filter((a) => a.tipo === "espaco");
  const nomeEspaco = new Map(espacos.map((e) => [e.id, e.nome]));
  const podeEditar = ehMae && edificio?.organization_id === org;

  if (isLoading) return <Carregando />;
  if (error) return <ErroLeitura erro={error} />;
  if (!edificio) return <Vazio titulo="Edifício não encontrado." texto="Pode ter sido retirado, ou esta empresa não tem tarefas nele." />;

  const area = espacos.reduce((s, e) => s + (e.area_m2 ?? 0), 0);

  return (
    <div className="space-y-8">
      {ehMae ? (
        <nav aria-label="Caminho" className="flex flex-wrap items-center text-sm text-muted-foreground">
          <Link to="/bmg/clientes" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Clientes</Link>
          <span aria-hidden="true" className="px-1">/</span>
          <Link to={`/bmg/clientes/${edificio.cliente_id}`} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">{cliente?.nome ?? "Cliente"}</Link>
          <span aria-hidden="true" className="px-1">/</span>
          <span className="text-foreground">{edificio.nome}</span>
        </nav>
      ) : null}
      <Cabecalho
        etiqueta={`Edifício · ${edificio.sigla}`}
        titulo={edificio.nome}
        descricao={edificio.morada ? <span className="inline-flex items-start gap-1"><MapPin className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />{edificio.morada}</span> : undefined}
        acoes={podeEditar ? (
          <>
            <BotaoSecundario onClick={() => setEditarEdificio(true)}>Editar</BotaoSecundario>
            <BotaoPrincipal onClick={() => setAberto("novo")}>Novo ativo</BotaoPrincipal>
          </>
        ) : null}
      />

      <div className="grid grid-cols-2 border-y border-border sm:grid-cols-4">
        {[
          { r: "Ativos", v: String(ativos?.length ?? 0) },
          { r: "Equipamentos", v: String((ativos ?? []).filter((a) => a.tipo === "equipamento").length) },
          { r: "Espaços", v: area > 0 ? `${espacos.length} · ${area.toLocaleString("pt-PT")} m²` : String(espacos.length) },
          { r: "Com problema", v: String((ativos ?? []).filter((a) => a.estado !== "ok").length) },
        ].map((k, i) => (
          <div key={k.r} className={cn("p-4", i % 2 === 1 && "border-l border-border", i >= 2 && "max-sm:border-t sm:border-l")}>
            <Etiqueta>{k.r}</Etiqueta>
            <p className="bms-titulo mt-1 text-2xl font-semibold">{k.v}</p>
          </div>
        ))}
      </div>

      {/* 18/12: a saúde do edifício (secção 20.5); tocar numa sugestão com ativo mostra-o no 3D */}
      <PainelSaude edificioId={edificio.id} vista="equipa" aoEscolherAtivo={verNo3d} />

      {/* 21/12 (fase D): os três objetivos da semana, o que mudou desde segunda e os prazos das inspeções e garantias */}
      <SemanaDoEdificio
        edificioId={edificio.id}
        vista="equipa"
        ativos={ativos ?? []}
        aoVerNo3d={verNo3d}
        aoTratar={(id) => { const a = ativos?.find((x) => x.id === id); if (a) setAberto(a); }}
      />

      <section ref={zona3d} className="scroll-mt-20 space-y-4" aria-labelledby="titulo-3d">
        <h2 id="titulo-3d" className="text-2xl font-semibold">3D do edifício</h2>
        <Edificio3D edificioId={edificio.id} nomeEdificio={edificio.nome} podeEditar={podeEditar} ativoSelecionadoId={no3d} aoSelecionarAtivo={setNo3d} />
      </section>

      <section className="space-y-4" aria-labelledby="titulo-ativos">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="titulo-ativos" className="text-2xl font-semibold">Ativos</h2>
          <div role="group" aria-label="Filtrar por tipo" className="flex flex-wrap border border-border">
            {([{ id: "todos", nome: "Todos" }, ...TIPOS_ATIVO] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={filtro === t.id}
                onClick={() => setFiltro(t.id as TipoAtivo | "todos")}
                className={cn(
                  "min-h-11 px-4 text-xs font-semibold uppercase tracking-[0.14em] transition-colors",
                  filtro === t.id ? "bg-foreground text-background" : "hover:bg-card",
                )}
              >
                {t.nome}
              </button>
            ))}
          </div>
        </div>

        {aCarregarAtivos ? <Carregando /> : erroAtivos ? <ErroLeitura erro={erroAtivos} /> : visiveis.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {(ativos ?? []).length === 0 ? "Ainda não há ativos. Registam-se na visita de levantamento, depois do contrato." : "Nenhum ativo deste tipo."}
          </p>
        ) : (
          <>
            {/* Desktop: tabela */}
            <div className="hidden border border-border md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-card">
                  <tr>
                    {["Código", "Nome", "Tipo", "Onde", "Responsável", "Contrato", "Criticidade", "Estado", "3D"].map((h) => (
                      <th key={h} scope="col" className="px-3 py-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((a) => (
                    <tr key={a.id} aria-selected={no3d === a.id} className={cn("border-b border-border last:border-b-0 hover:bg-card", no3d === a.id && "bg-primary/10")}>
                      <td className="px-3 py-3 font-mono text-xs">{a.codigo}</td>
                      <td className="px-3 py-3">
                        <button type="button" onClick={() => setAberto(a)} className="min-h-11 text-left font-semibold underline-offset-4 hover:underline">
                          {a.nome}
                        </button>
                        {a.categoria ? <span className="block text-xs text-muted-foreground">{[a.categoria, a.subcategoria].filter(Boolean).join(" › ")}</span> : null}
                      </td>
                      <td className="px-3 py-3">{NOME_TIPO[a.tipo]}</td>
                      <td className="px-3 py-3">{[a.piso, a.espaco_id ? nomeEspaco.get(a.espaco_id) : null].filter(Boolean).join(" › ") || "—"}</td>
                      <td className="px-3 py-3">{a.empresa_responsavel_id ? nomeEmpresa.get(a.empresa_responsavel_id) ?? "—" : "—"}</td>
                      <td className="px-3 py-3">{a.incluido_contrato ? "Incluído" : "Fora"}</td>
                      <td className="px-3 py-3">{CRITICIDADES.find((c) => c.id === a.criticidade)?.nome}</td>
                      <td className="px-3 py-3"><Chip tom={TOM_ESTADO[a.estado]}>{NOME_ESTADO[a.estado]}</Chip></td>
                      <td className="px-1 py-1">
                        <button
                          type="button"
                          onClick={() => verNo3d(a.id)}
                          aria-label={`Ver ${a.nome} no 3D`}
                          aria-pressed={no3d === a.id}
                          className={cn("inline-flex h-11 w-11 items-center justify-center transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary", no3d === a.id && "text-primary")}
                        >
                          <Box className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Telemóvel: cartões */}
            <ul className="space-y-2 md:hidden">
              {visiveis.map((a) => (
                <li key={a.id} className={cn("border border-border bg-card", no3d === a.id && "border-primary")}>
                  <button type="button" onClick={() => setAberto(a)} className="block min-h-11 w-full p-4 text-left">
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0 break-words font-semibold">{a.nome}</span>
                      <Chip tom={TOM_ESTADO[a.estado]}>{NOME_ESTADO[a.estado]}</Chip>
                    </span>
                    <span className="mt-1 block font-mono text-xs text-muted-foreground">{a.codigo}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {[NOME_TIPO[a.tipo], a.piso, a.empresa_responsavel_id ? nomeEmpresa.get(a.empresa_responsavel_id) : null, a.incluido_contrato ? "no contrato" : "fora do contrato"].filter(Boolean).join(" · ")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => verNo3d(a.id)}
                    aria-pressed={no3d === a.id}
                    className="flex min-h-11 w-full items-center gap-2 border-t border-border px-4 text-xs font-semibold uppercase tracking-[0.14em] text-primary"
                  >
                    <Box className="h-4 w-4" aria-hidden="true" />
                    {no3d === a.id ? "Está no 3D" : "Ver no 3D"}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {aberto ? (
        <DialogoAtivo
          ativo={aberto === "novo" ? null : aberto}
          edificioId={edificio.id}
          espacos={espacos}
          empresas={empresas ?? []}
          podeEditar={podeEditar}
          fechar={() => setAberto(null)}
        />
      ) : null}
      {editarEdificio ? <DialogoEdificio edificio={edificio} clienteId={edificio.cliente_id} fechar={() => setEditarEdificio(false)} /> : null}
    </div>
  );
}

type Form = Record<string, string | boolean>;

function paraForm(a: Ativo | null): Form {
  const s = (v: unknown) => (v == null ? "" : String(v));
  return {
    nome: s(a?.nome), tipo: a?.tipo ?? "equipamento", codigo: s(a?.codigo), categoria: s(a?.categoria), subcategoria: s(a?.subcategoria),
    piso: s(a?.piso), espaco_id: s(a?.espaco_id), pos_x: s(a?.pos_x), pos_y: s(a?.pos_y), pos_z: s(a?.pos_z),
    empresa_responsavel_id: s(a?.empresa_responsavel_id), incluido_contrato: a?.incluido_contrato ?? true,
    criticidade: a?.criticidade ?? "media", estado: a?.estado ?? "ok", tem_qr: a?.tem_qr ?? false,
    marca: s(a?.marca), modelo: s(a?.modelo), numero_serie: s(a?.numero_serie), ano_instalacao: s(a?.ano_instalacao),
    fim_garantia: s(a?.fim_garantia), caracteristicas: s(a?.caracteristicas), inspecao_obrigatoria: s(a?.inspecao_obrigatoria),
    proxima_inspecao: s(a?.proxima_inspecao), consumiveis: s(a?.consumiveis),
    uso: s(a?.uso), area_m2: s(a?.area_m2), tipo_chao: s(a?.tipo_chao), ocupacao: s(a?.ocupacao), notas_acesso: s(a?.notas_acesso),
    tipo_posto: s(a?.tipo_posto), horario: s(a?.horario), pessoas_por_turno: s(a?.pessoas_por_turno), tarefas_posto: s(a?.tarefas_posto),
    notas: s(a?.notas),
  };
}

function DialogoAtivo({ ativo, edificioId, espacos, empresas, podeEditar, fechar }: {
  ativo: Ativo | null; edificioId: string; espacos: Ativo[]; empresas: EmpresaGrupo[]; podeEditar: boolean; fechar: () => void;
}) {
  const gravar = useGravarAtivo();
  const retirar = useRetirarAtivo();
  const [f, setF] = useState<Form>(() => {
    const base = paraForm(ativo);
    if (!ativo) base.empresa_responsavel_id = empresaSugerida("equipamento", empresas);
    return base;
  });
  const [erro, setErro] = useState<string | null>(null);
  const t = f.tipo as TipoAtivo;
  const str = (k: string) => String(f[k] ?? "");
  const mudar = (k: string, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const mudarTipo = (v: string) =>
    setF((x) => ({ ...x, tipo: v, empresa_responsavel_id: ativo ? x.empresa_responsavel_id : empresaSugerida(v as TipoAtivo, empresas) }));

  const texto = (k: string, rotulo: string, extra: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}, ajuda?: string) => (
    <Campo id={`a-${k}`} rotulo={rotulo} ajuda={ajuda}>
      <Input id={`a-${k}`} value={str(k)} onChange={(e) => mudar(k, e.target.value)} className="h-11 rounded-none" {...extra} />
    </Campo>
  );
  const escolha = (k: string, rotulo: string, opcoes: { value: string; label: string }[]) => (
    <Campo id={`a-${k}`} rotulo={rotulo}>
      <NativeSelect id={`a-${k}`} value={str(k)} onValueChange={(v) => mudar(k, v)} options={opcoes} className="h-11 rounded-none" />
    </Campo>
  );

  function submeter(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    if (!str("nome").trim()) return setErro("Escreve o nome do ativo.");
    // Um número mal escrito não se grava como vazio em silêncio (apagaria o valor que lá estava).
    const numericos: [string, string, boolean][] = [
      ["pos_x", "posição X", true], ["pos_y", "posição Y", true], ["pos_z", "posição Z", true],
      ["ano_instalacao", "ano de instalação", t === "equipamento"], ["area_m2", "área", t === "espaco"],
      ["ocupacao", "ocupação", t === "espaco"], ["pessoas_por_turno", "pessoas por turno", t === "posto"],
    ];
    const mal = numericos.find(([k, , usa]) => usa && numeroInvalido(str(k)));
    if (mal) return setErro(`O campo «${mal[1]}» leva só números.`);
    const ano = numeroOuNulo(str("ano_instalacao"));
    if (ano != null && (!Number.isInteger(ano) || ano < 1900 || ano > 2100)) return setErro("O ano de instalação não é válido.");
    const n = (k: string) => numeroOuNulo(str(k));
    const inteiro = (k: string) => { const v = n(k); return v == null ? null : Math.round(v); };
    const dados: Partial<Ativo> = {
      edificio_id: edificioId,
      nome: str("nome").trim(),
      tipo: t,
      categoria: ouNulo(str("categoria")),
      subcategoria: ouNulo(str("subcategoria")),
      piso: ouNulo(str("piso")),
      espaco_id: t !== "espaco" ? ouNulo(str("espaco_id")) : null,
      pos_x: n("pos_x"), pos_y: n("pos_y"), pos_z: n("pos_z"),
      empresa_responsavel_id: ouNulo(str("empresa_responsavel_id")),
      incluido_contrato: f.incluido_contrato === true,
      criticidade: str("criticidade") as Criticidade,
      estado: str("estado") as EstadoAtivo,
      tem_qr: f.tem_qr === true,
      // os campos dos outros tipos ficam vazios (não se misturam)
      marca: t === "equipamento" ? ouNulo(str("marca")) : null,
      modelo: t === "equipamento" ? ouNulo(str("modelo")) : null,
      numero_serie: t === "equipamento" ? ouNulo(str("numero_serie")) : null,
      ano_instalacao: t === "equipamento" ? ano : null,
      fim_garantia: t === "equipamento" ? ouNulo(str("fim_garantia")) : null,
      caracteristicas: t === "equipamento" ? ouNulo(str("caracteristicas")) : null,
      inspecao_obrigatoria: t === "equipamento" ? ouNulo(str("inspecao_obrigatoria")) : null,
      proxima_inspecao: t === "equipamento" ? ouNulo(str("proxima_inspecao")) : null,
      consumiveis: t === "equipamento" ? ouNulo(str("consumiveis")) : null,
      uso: t === "espaco" ? ouNulo(str("uso")) : null,
      area_m2: t === "espaco" ? n("area_m2") : null,
      tipo_chao: t === "espaco" ? ouNulo(str("tipo_chao")) : null,
      ocupacao: t === "espaco" ? inteiro("ocupacao") : null,
      notas_acesso: t === "espaco" ? ouNulo(str("notas_acesso")) : null,
      tipo_posto: t === "posto" ? ((ouNulo(str("tipo_posto")) as Ativo["tipo_posto"]) ?? null) : null,
      horario: t === "posto" ? ouNulo(str("horario")) : null,
      pessoas_por_turno: t === "posto" ? inteiro("pessoas_por_turno") : null,
      tarefas_posto: t === "posto" ? ouNulo(str("tarefas_posto")) : null,
      notas: ouNulo(str("notas")),
    };
    // o código gera-se na base (SIGLA-PISO-CATEGORIA-NNN); só se envia se foi escrito à mão num ativo novo
    if (!ativo && ouNulo(str("codigo"))) dados.codigo = str("codigo").trim().toUpperCase();
    gravar.mutate({ id: ativo?.id, dados }, { onSuccess: fechar });
  }

  const ocupado = gravar.isPending || retirar.isPending;

  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto rounded-none">
        <form onSubmit={submeter} className="space-y-6">
          <DialogHeader>
            <Etiqueta>{ativo?.codigo ?? "Ativo novo"}</Etiqueta>
            <DialogTitle className="text-2xl">{ativo ? ativo.nome : "Novo ativo"}</DialogTitle>
            <DialogDescription>Os campos comuns e os do tipo: Equipamento (BM24), Espaço (BMClean) ou Posto (BMConcierge).</DialogDescription>
          </DialogHeader>

          <fieldset disabled={!podeEditar || ocupado} className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              {escolha("tipo", "Tipo", TIPOS_ATIVO.map((x) => ({ value: x.id, label: x.nome })))}
              {texto("nome", "Nome", { placeholder: "Ex.: Ar condicionado da sala de reuniões" })}
              {texto("categoria", "Categoria", { placeholder: t === "equipamento" ? "Ex.: AVAC" : t === "espaco" ? "Ex.: Escritório" : "Ex.: Receção" })}
              {texto("subcategoria", "Subcategoria", { placeholder: t === "equipamento" ? "Ex.: Split mural" : "" })}
              {texto("piso", "Piso", { placeholder: "Ex.: RC, 1, -1" })}
              {t !== "espaco"
                ? escolha("espaco_id", "Espaço", [{ value: "", label: "Sem espaço" }, ...espacos.map((e) => ({ value: e.id, label: e.nome }))])
                : <div className="hidden sm:block" />}
              {escolha("empresa_responsavel_id", "Empresa responsável", [{ value: "", label: "Sem empresa" }, ...empresas.map((e) => ({ value: e.id, label: e.nome }))])}
              {escolha("criticidade", "Criticidade", CRITICIDADES.map((c) => ({ value: c.id, label: c.nome })))}
              {escolha("estado", "Estado", ESTADOS_ATIVO.map((c) => ({ value: c.id, label: c.nome })))}
              {!ativo ? texto("codigo", "Código", { placeholder: "Gerado sozinho" }, "Deixa vazio para gerar: sigla, piso, categoria e número.") : null}
            </div>
            <div className="flex flex-wrap gap-x-8 gap-y-2">
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <Switch checked={f.incluido_contrato === true} onCheckedChange={(v) => mudar("incluido_contrato", v)} aria-label="Incluído no contrato" />
                Incluído no contrato
              </label>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <Switch checked={f.tem_qr === true} onCheckedChange={(v) => mudar("tem_qr", v)} aria-label="Tem etiqueta QR" />
                Tem etiqueta QR
              </label>
            </div>

            {t === "equipamento" ? (
              <fieldset className="space-y-4 border-t border-border pt-5">
                <legend className="pt-5 text-[11px] font-semibold uppercase tracking-[0.22em]">Equipamento</legend>
                <div className="grid gap-4 sm:grid-cols-3">
                  {texto("marca", "Marca")}
                  {texto("modelo", "Modelo")}
                  {texto("numero_serie", "N.º de série")}
                  {texto("ano_instalacao", "Ano de instalação", { inputMode: "numeric" })}
                  {texto("fim_garantia", "Fim da garantia", { type: "date" })}
                  {texto("proxima_inspecao", "Próxima inspeção", { type: "date" })}
                </div>
                {texto("inspecao_obrigatoria", "Inspeção obrigatória", { placeholder: "Ex.: Extintor, inspeção anual" })}
                {texto("caracteristicas", "Características", { placeholder: "Ex.: 3,5 kW; gás R32" })}
                {texto("consumiveis", "Consumíveis habituais", { placeholder: "Ex.: filtro, gás" })}
              </fieldset>
            ) : null}
            {t === "espaco" ? (
              <fieldset className="space-y-4 border-t border-border pt-5">
                <legend className="pt-5 text-[11px] font-semibold uppercase tracking-[0.22em]">Espaço</legend>
                <div className="grid gap-4 sm:grid-cols-2">
                  {escolha("uso", "Uso", [{ value: "", label: "—" }, ...USOS_ESPACO.map((u) => ({ value: u, label: u }))])}
                  {texto("area_m2", "Área (m²)", { inputMode: "decimal" })}
                  {escolha("tipo_chao", "Tipo de chão", [{ value: "", label: "—" }, ...TIPOS_CHAO.map((u) => ({ value: u, label: u }))])}
                  {texto("ocupacao", "Ocupação (pessoas)", { inputMode: "numeric" })}
                </div>
                {texto("notas_acesso", "Notas de acesso", { placeholder: "Ex.: só depois das 18 h" })}
              </fieldset>
            ) : null}
            {t === "posto" ? (
              <fieldset className="space-y-4 border-t border-border pt-5">
                <legend className="pt-5 text-[11px] font-semibold uppercase tracking-[0.22em]">Posto</legend>
                <div className="grid gap-4 sm:grid-cols-3">
                  {escolha("tipo_posto", "Tipo de posto", [{ value: "", label: "—" }, { value: "rececao", label: "Receção" }, { value: "portaria", label: "Portaria" }])}
                  {texto("horario", "Horário", { placeholder: "Ex.: 24 h, 7 dias" })}
                  {texto("pessoas_por_turno", "Pessoas por turno", { inputMode: "numeric" })}
                </div>
                <Campo id="a-tarefas_posto" rotulo="Tarefas do posto">
                  <Textarea id="a-tarefas_posto" value={str("tarefas_posto")} onChange={(e) => mudar("tarefas_posto", e.target.value)} rows={3} className="rounded-none" />
                </Campo>
              </fieldset>
            ) : null}

            <fieldset className="space-y-4 border-t border-border pt-5">
              <legend className="pt-5 text-[11px] font-semibold uppercase tracking-[0.22em]">Posição no 3D (metros)</legend>
              <p className="text-xs text-muted-foreground">Preenche-se no levantamento, quando houver o 3D do edifício.</p>
              <div className="grid grid-cols-3 gap-4">
                {texto("pos_x", "X", { inputMode: "decimal" })}
                {texto("pos_y", "Y", { inputMode: "decimal" })}
                {texto("pos_z", "Z", { inputMode: "decimal" })}
              </div>
            </fieldset>
            <Campo id="a-notas" rotulo="Notas">
              <Textarea id="a-notas" value={str("notas")} onChange={(e) => mudar("notas", e.target.value)} rows={2} className="rounded-none" />
            </Campo>
          </fieldset>

          {erro ? <p role="alert" className="text-sm text-destructive">{erro}</p> : null}
          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-between sm:gap-2">
            {ativo && podeEditar ? (
              <button
                type="button"
                disabled={ocupado}
                className="inline-flex min-h-11 items-center justify-center gap-2 border border-destructive px-4 text-sm font-semibold text-destructive transition-colors hover:bg-destructive hover:text-destructive-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                onClick={() => { if (window.confirm(`Retirar «${ativo.nome}» do edifício? Deixa de aparecer na lista e no 3D.`)) retirar.mutate({ id: ativo.id }, { onSuccess: fechar }); }}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                {retirar.isPending ? "A retirar…" : "Retirar ativo"}
              </button>
            ) : <span />}
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <BotaoSecundario type="button" onClick={fechar}>{podeEditar ? "Cancelar" : "Fechar"}</BotaoSecundario>
              {podeEditar ? <BotaoPrincipal type="submit" disabled={ocupado}>{gravar.isPending ? "A gravar…" : "Gravar"}</BotaoPrincipal> : null}
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
