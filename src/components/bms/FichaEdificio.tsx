// BMG Services: a ficha do edifício (especificação, secções 5.3 e 5.4). 22/12/2026: vistas em vez de uma página comprida.
// 28/12: a primeira é o serviço (o que lá se faz e quando); depois o 3D, os ativos e a saúde. Abre no 3D quando já há uma planta. A lista dos ativos agrupa-se por piso; tocar no cubo de um ativo leva-o ao 3D. Um ativo novo pede só o
// tipo, o nome e onde está; o resto fica em «Mais detalhes». Na BMG Services edita-se; nas subempresas é só leitura e só aparecem
// os ativos de que a empresa é a responsável (a RLS decide).
import { useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Box, MapPin, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useOrgContexto } from "@/hooks/useOrgContexto";
import { useAtivos, useCliente, useEdificio, useGravarAtivo, useOrgAtivaBms, useRetirarAtivo, useSubempresas, type EmpresaGrupo } from "@/hooks/bms/useBms";
import {
  CRITICIDADES, ESTADOS_ATIVO, NOME_ESTADO, NOME_TIPO, TIPOS_ATIVO, TIPOS_CHAO, USOS_ESPACO, empresaSugerida,
  numeroInvalido, numeroOuNulo, ouNulo, type Ativo, type Criticidade, type EstadoAtivo, type TipoAtivo,
} from "@/lib/bms/tipos";
import { usePlantaEdificio } from "@/hooks/bms/usePlantaBms";
import { useSaudeDosEdificios } from "@/hooks/bms/useSaudeBms";
import { cn } from "@/lib/utils";
import { Caminho, DialogoEdificio } from "./Clientes";
import { JanelaForm } from "./contratos/JanelaForm";
import { ASPETO_SERVICO, BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, Cabecalho, Campo, Carregando, Chip, ErroLeitura, EscolhaCartoes, Etiqueta, MaisDetalhes, Pastilhas, Separadores, TOM, Vazio, ordem, type Tom } from "./pecas";
import { Predio, humorDoEdificio } from "./Predio";
import { porPiso } from "./regrasFluxo";
import { Edificio3D } from "./tresd";
import { PainelSaude } from "./jogo/PainelSaude";
import { SemanaDoEdificio } from "./jogo/SemanaDoEdificio";
import { porConfirmar } from "./edificio/regrasServicoEdificio";
import { ServicoDoEdificio } from "./edificio/ServicoDoEdificio";
import { useFornecedores } from "@/hooks/bms/useFornecedoresBms";
import { GuiaDoPosto } from "./edificio/guia/GuiaDoPosto";
import { EditarFotos, Miniaturas } from "./passos/Fotos";
import { lerFotos } from "./passos/regrasPassos";
import { AgoraAqui } from "./ordens/AgoraAqui";
import { DarOrdem } from "./ordens/DarOrdem";
import { useTarefas } from "@/hooks/bms/useOperacao";
import type { EstadoTarefa } from "@/lib/bms/tiposOperacao";

const TOM_ESTADO: Record<EstadoAtivo, Tom> = { ok: "ok", avaria: "alerta", reparacao: "aviso", fora_servico: "neutro" };
const OPCOES_TIPO = TIPOS_ATIVO.map((t) => ({ id: t.id, nome: t.nome, ...ASPETO_SERVICO[t.servico] }));
const ASPETO_TIPO = Object.fromEntries(OPCOES_TIPO.map((t) => [t.id, t])) as Record<TipoAtivo, (typeof OPCOES_TIPO)[number]>;
const VISTAS = ["servico", "guia", "3d", "ativos", "saude"] as const;
const POR_ACABAR: readonly EstadoTarefa[] = ["por_atribuir", "atribuida", "em_curso"];

export function FichaEdificio() {
  const { id } = useParams<{ id: string }>();
  const org = useOrgAtivaBms();
  const ehMae = useOrgContexto(org).tipoNegocio === "gestao_fm";
  const { data: edificio, isLoading, error } = useEdificio(id);
  const { data: ativos, isLoading: aCarregarAtivos, error: erroAtivos } = useAtivos(id);
  const { data: cliente } = useCliente(edificio?.cliente_id);
  const { data: empresas } = useSubempresas();
  const saude = useSaudeDosEdificios(id ? [id] : []).porEdificio.get(id ?? "");
  const [parametros, setParametros] = useSearchParams();
  // sem um pedido no endereço, abre no 3D se já houver planta; um relvado vazio não diz nada a ninguém
  const pedida = VISTAS.find((v) => v === parametros.get("ver")) ?? (parametros.get("ativo") ? "3d" : undefined), planta = usePlantaEdificio(pedida ? undefined : id);
  const vista = pedida ?? (planta.isLoading ? "" : planta.data?.versao != null ? "3d" : "servico");
  const [filtro, setFiltro] = useState<TipoAtivo | "todos">("todos");
  const [pesquisa, setPesquisa] = useState("");
  const [aberto, setAberto] = useState<Ativo | "novo" | null>(null);
  const [editarEdificio, setEditarEdificio] = useState(false);
  // O ativo escolhido no 3D (ou na lista, com o cubo): os dois lados mostram o mesmo.
  const [no3d, setNo3d] = useState<string | null>(() => parametros.get("ativo"));
  const [aOrdenar, setAOrdenar] = useState<{ ativoId: string | null } | null>(null);
  // o que está por acabar aqui, desde há um mês (o que ficou em atraso) até daqui a uma semana
  const [janela] = useState(() => { const t = Date.now(); return { de: new Date(t - 30 * 86_400_000).toISOString(), ate: new Date(t + 7 * 86_400_000).toISOString() }; });
  const abertas = useTarefas({ edificioId: id, estados: POR_ACABAR, ...janela }, { ativo: !!id, refazerMs: 30_000 });
  // O 3D monta-se na primeira visita e depois só se esconde: mudar de vista não perde uma construção por guardar.
  const [ja3d, setJa3d] = useState(vista === "3d");
  if (vista === "3d" && !ja3d) setJa3d(true);

  const mudarVista = (v: string) => {
    const novos = new URLSearchParams(parametros);
    novos.set("ver", v);
    setParametros(novos, { replace: true });
  };
  const verNo3d = (ativoId: string) => { setNo3d(ativoId); mudarVista("3d"); };

  const nomeEmpresa = useMemo(() => new Map((empresas ?? []).map((e) => [e.id, e.nome.replace(/\s*Beta$/, "")])), [empresas]);
  const espacos = useMemo(() => (ativos ?? []).filter((a) => a.tipo === "espaco"), [ativos]);
  const nomeEspaco = useMemo(() => new Map(espacos.map((e) => [e.id, e.nome])), [espacos]);
  const pisos = useMemo(() => {
    const p = pesquisa.trim().toLowerCase();
    return porPiso((ativos ?? []).filter((a) => (filtro === "todos" || a.tipo === filtro) && (!p || [a.nome, a.codigo, a.categoria, a.marca].some((x) => x?.toLowerCase().includes(p)))));
  }, [ativos, filtro, pesquisa]);

  if (isLoading) return <Carregando />;
  if (error) return <ErroLeitura erro={error} />;
  if (!edificio) return <Vazio titulo="Edifício não encontrado" texto="Pode ter sido retirado, ou esta empresa não tem tarefas nele." />;

  const podeEditar = ehMae && edificio.organization_id === org;
  const total = ativos?.length ?? 0;
  const comProblema = (ativos ?? []).filter((a) => a.estado === "avaria" || a.estado === "reparacao").length;
  const area = espacos.reduce((s, e) => s + (e.area_m2 ?? 0), 0);
  const botaoNovo = podeEditar ? <BotaoPrincipal onClick={() => setAberto("novo")}><Plus className="h-5 w-5" aria-hidden="true" />Novo ativo</BotaoPrincipal> : undefined;

  return (
    <div className="space-y-6">
      {ehMae ? <Caminho itens={[{ para: "/bmg/clientes", nome: "Clientes" }, { para: `/bmg/clientes/${edificio.cliente_id}`, nome: cliente?.nome ?? "Cliente" }]} atual={edificio.nome} /> : null}
      <Cabecalho
        figura={<Predio semente={edificio.id} humor={ativos ? humorDoEdificio({ total, comProblema, saude: saude?.valor }) : "feliz"} className="group h-20 md:h-24" dizer />}
        titulo={edificio.nome}
        descricao={(
          <>
            {edificio.morada ? <span className="flex items-start gap-1.5"><MapPin className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />{edificio.morada}</span> : null}
            {ativos ? (
              <span className="mt-2 flex flex-wrap gap-1.5">
                <Chip tom="azul">{total} {total === 1 ? "ativo" : "ativos"}</Chip>
                {area > 0 ? <Chip tom="menta">{area.toLocaleString("pt-PT")} m²</Chip> : null}
                {comProblema ? <Chip tom="alerta">{comProblema} com problema</Chip> : total ? <Chip tom="ok">Tudo a funcionar</Chip> : null}
              </span>
            ) : null}
          </>
        )}
        acoes={podeEditar ? <><BotaoSecundario onClick={() => setEditarEdificio(true)}><Pencil className="h-4 w-4" aria-hidden="true" />Editar</BotaoSecundario>{botaoNovo}</> : null}
      />

      {aOrdenar ? <DarOrdem edificio={edificio} ativo={(ativos ?? []).find((a) => a.id === aOrdenar.ativoId) ?? null} abertas={abertas.data ?? []} porVer={!!abertas.error} fechar={() => setAOrdenar(null)} /> : null}
      <Tabs value={vista} onValueChange={mudarVista}>
        <Separadores valor={vista} itens={[{ v: "servico", t: "Serviço" }, { v: "guia", t: "Guia" }, { v: "3d", t: "Em 3D" }, { v: "ativos", t: "Ativos" }, { v: "saude", t: "Saúde" }]} />

        {vista ? null : <div className="mt-5"><Carregando /></div>}
        <TabsContent value="servico" className="mt-5 space-y-8">
          {abertas.data?.length ? <AgoraAqui tarefas={abertas.data} erro={null} aoVerNo3d={verNo3d} aoDarOrdem={podeEditar ? () => setAOrdenar({ ativoId: null }) : undefined} /> : null}
          <ServicoDoEdificio edificio={edificio} cliente={cliente?.nome ?? ""} ativos={ativos ?? []} nomeEmpresa={nomeEmpresa} ehMae={ehMae} aoVerAtivos={() => mudarVista("ativos")}
            acao={podeEditar ? <BotaoSecundario asChild><Link to={`/bmg/clientes/${edificio.cliente_id}?sep=contratos`}>Ver a avença do cliente</Link></BotaoSecundario> : undefined} />
        </TabsContent>

        <TabsContent value="guia" className="mt-5">
          <GuiaDoPosto edificioId={edificio.id} ativos={ativos ?? []} podeEditar={podeEditar} aoVerAtivo={verNo3d} />
        </TabsContent>

        <TabsContent value="3d" forceMount hidden={vista !== "3d"} className="mt-5 space-y-6">
          <AgoraAqui tarefas={abertas.data ?? []} aLer={abertas.isLoading} erro={abertas.error} aoVerNo3d={setNo3d} aoDarOrdem={podeEditar ? () => setAOrdenar({ ativoId: null }) : undefined} />
          {ja3d ? <Edificio3D edificioId={edificio.id} nomeEdificio={edificio.nome} podeEditar={podeEditar} ativoSelecionadoId={no3d} aoSelecionarAtivo={setNo3d} aoDarOrdem={podeEditar ? (ativoId) => setAOrdenar({ ativoId }) : undefined} /> : null}
        </TabsContent>

        <TabsContent value="ativos" className="mt-5 space-y-5">
          {aCarregarAtivos ? <Carregando /> : erroAtivos ? <ErroLeitura erro={erroAtivos} /> : total === 0 ? (
            <Vazio
              titulo="O que há neste edifício?"
              texto={podeEditar ? "Junta o ar condicionado, as salas, a receção: tudo o que fica a nosso cargo. Também os podes pôr diretamente no 3D." : "Ainda não há ativos desta empresa neste edifício."}
              acao={botaoNovo}
            />
          ) : (
            <>
              <div className="flex flex-col gap-3 md:flex-row md:items-center">
                <Pastilhas
                  rotulo="Tipo de ativo" valor={filtro} aoMudar={setFiltro}
                  opcoes={[{ id: "todos", nome: "Todos" }, ...TIPOS_ATIVO.map((t) => ({ id: t.id, nome: `${t.nome}s` })).filter((t) => (ativos ?? []).some((a) => a.tipo === t.id))]}
                />
                {total > 8 ? (
                  <div className="relative md:w-72">
                    <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input aria-label="Procurar ativo" placeholder="Procurar ativo" value={pesquisa} onChange={(e) => setPesquisa(e.target.value)} className="h-[3.25rem] rounded-full border-0 bg-card pl-12 shadow-cartao" />
                  </div>
                ) : null}
              </div>
              {pisos.length === 0 ? <p className="py-6 text-center text-muted-foreground">Nenhum ativo encontrado.</p> : pisos.map((g) => (
                <section key={g.piso} aria-label={g.nome} className="space-y-3">
                  <h2 className="pl-1 text-lg font-semibold">{g.nome}</h2>
                  <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
                    {g.ativos.map((a, i) => {
                      const { Icone, tom } = ASPETO_TIPO[a.tipo];
                      const empresa = a.empresa_responsavel_id ? nomeEmpresa.get(a.empresa_responsavel_id) : null;
                      return (
                        <li key={a.id} className={cn(CARTAO, "bms-mola bms-levanta bms-entra flex items-center gap-1 pr-2", no3d === a.id && "ring-[3px] ring-primary")} style={ordem(i)}>
                          <button type="button" onClick={() => setAberto(a)} className="flex min-w-0 flex-1 items-center gap-3 rounded-[1.75rem] p-3.5 text-left">
                            <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-2xl", TOM[tom])}><Icone className="h-5 w-5" aria-hidden="true" /><span className="sr-only">{NOME_TIPO[a.tipo]}</span></span>
                            <span className="min-w-0 flex-1">
                              <span className="block break-words text-base font-bold leading-snug">{a.nome}</span>
                              <span className="block truncate text-sm text-muted-foreground">{[a.espaco_id ? nomeEspaco.get(a.espaco_id) : null, a.area_m2 ? `${a.area_m2.toLocaleString("pt-PT")} m²` : null, empresa].filter(Boolean).join(" · ") || a.codigo}</span>
                              {a.estado !== "ok" || porConfirmar(a) ? <span className="mt-1.5 flex flex-wrap gap-1.5">{a.estado !== "ok" ? <Chip tom={TOM_ESTADO[a.estado]}>{NOME_ESTADO[a.estado]}</Chip> : null}{porConfirmar(a) ? <Chip tom="aviso">Por confirmar</Chip> : null}</span> : null}
                            </span>
                          </button>
                          <button type="button" onClick={() => verNo3d(a.id)} aria-label={`Ver ${a.nome} no 3D`} title="Ver no 3D" className="bms-mola grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-secondary hover:text-secondary-foreground">
                            <Box className="h-5 w-5" aria-hidden="true" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </>
          )}
        </TabsContent>

        <TabsContent value="saude" className="mt-5 space-y-6">
          {/* 18/12 (secção 20.5): a saúde do edifício. 21/12: os três objetivos da semana e os prazos das inspeções e garantias. */}
          <PainelSaude edificioId={edificio.id} vista="equipa" aoEscolherAtivo={verNo3d} />
          <SemanaDoEdificio
            edificioId={edificio.id}
            vista="equipa"
            ativos={ativos ?? []}
            aoVerNo3d={verNo3d}
            aoTratar={(ativoId) => { const a = ativos?.find((x) => x.id === ativoId); if (a) setAberto(a); }}
          />
        </TabsContent>
      </Tabs>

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
    piso: s(a?.piso), espaco_id: s(a?.espaco_id),
    empresa_responsavel_id: s(a?.empresa_responsavel_id), incluido_contrato: a?.incluido_contrato ?? true,
    criticidade: a?.criticidade ?? "media", estado: a?.estado ?? "ok", tem_qr: a?.tem_qr ?? false,
    marca: s(a?.marca), modelo: s(a?.modelo), numero_serie: s(a?.numero_serie), ano_instalacao: s(a?.ano_instalacao),
    fim_garantia: s(a?.fim_garantia), caracteristicas: s(a?.caracteristicas), inspecao_obrigatoria: s(a?.inspecao_obrigatoria),
    proxima_inspecao: s(a?.proxima_inspecao), consumiveis: s(a?.consumiveis),
    uso: s(a?.uso), area_m2: s(a?.area_m2), tipo_chao: s(a?.tipo_chao), ocupacao: s(a?.ocupacao), notas_acesso: s(a?.notas_acesso),
    tipo_posto: s(a?.tipo_posto), horario: s(a?.horario), pessoas_por_turno: s(a?.pessoas_por_turno), tarefas_posto: s(a?.tarefas_posto),
    notas: s(a?.notas), fornecedor_id: s(a?.fornecedor_id),
  };
}

function DialogoAtivo({ ativo, edificioId, espacos, empresas, podeEditar, fechar }: {
  ativo: Ativo | null; edificioId: string; espacos: Ativo[]; empresas: EmpresaGrupo[]; podeEditar: boolean; fechar: () => void;
}) {
  // só há a quem ligar depois de a base ter a coluna (os ativos trazem-na, mesmo vazia)
  const comFornecedor = podeEditar && !!ativo && "fornecedor_id" in ativo, fornecedores = useFornecedores({ ativo: comFornecedor });
  const gravar = useGravarAtivo();
  const retirar = useRetirarAtivo();
  const [f, setF] = useState<Form>(() => {
    const base = paraForm(ativo);
    if (!ativo) base.empresa_responsavel_id = empresaSugerida("equipamento", empresas);
    return base;
  });
  const [detalhes, setDetalhes] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [juntados, setJuntados] = useState(0);
  // só depois de a base ter a coluna
  const comFotos = !!ativo && "fotos" in ativo, [fotos, setFotos] = useState(() => lerFotos(ativo?.fotos)), [mudarFotos, setMudarFotos] = useState(false), aCaminho = useRef(0);
  const falhou = (m: string) => { setDetalhes(true); setErro(m); };
  const t = f.tipo as TipoAtivo;
  const str = (k: string) => String(f[k] ?? "");
  const mudar = (k: string, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const mudarTipo = (v: string) =>
    setF((x) => ({ ...x, tipo: v, empresa_responsavel_id: ativo ? x.empresa_responsavel_id : empresaSugerida(v as TipoAtivo, empresas) }));

  const texto = (k: string, rotulo: string, extra: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}, ajuda?: string) => (
    <Campo id={`a-${k}`} rotulo={rotulo} ajuda={ajuda}>
      <Input id={`a-${k}`} value={str(k)} onChange={(e) => mudar(k, e.target.value)} className="h-11" {...extra} />
    </Campo>
  );
  const escolha = (k: string, rotulo: string, opcoes: { value: string; label: string }[]) => (
    <Campo id={`a-${k}`} rotulo={rotulo}>
      <NativeSelect id={`a-${k}`} value={str(k)} onValueChange={(v) => mudar(k, v)} options={opcoes} className="h-11" />
    </Campo>
  );

  /** `outro`: grava e deixa a janela aberta no mesmo sítio, para registar o edifício de seguida. */
  function submeter(outro = false) {
    setErro(null);
    if (!str("nome").trim()) return setErro("Escreve o nome do ativo.");
    if (aCaminho.current) return setErro("Espera que a foto acabe de carregar.");
    // Um número mal escrito não se grava como vazio em silêncio (apagaria o valor que lá estava).
    const numericos: [string, string, boolean][] = [
      ["ano_instalacao", "ano de instalação", t === "equipamento"], ["area_m2", "área", t === "espaco"],
      ["ocupacao", "ocupação", t === "espaco"], ["pessoas_por_turno", "pessoas por turno", t === "posto"],
    ];
    const mal = numericos.find(([k, , usa]) => usa && numeroInvalido(str(k)));
    if (mal) return falhou(`O campo «${mal[1]}» leva só números.`);
    const ano = numeroOuNulo(str("ano_instalacao"));
    if (ano != null && (!Number.isInteger(ano) || ano < 1900 || ano > 2100)) return falhou("O ano de instalação não é válido.");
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
      ...(comFornecedor ? { fornecedor_id: t === "equipamento" ? ouNulo(str("fornecedor_id")) : null } : {}),
      ...(comFotos ? { fotos: lerFotos(fotos) } : {}),
    };
    // o código gera-se na base (SIGLA-PISO-CATEGORIA-NNN); só se envia se foi escrito à mão num ativo novo
    if (!ativo && ouNulo(str("codigo"))) dados.codigo = str("codigo").trim().toUpperCase();
    gravar.mutate({ id: ativo?.id, dados }, {
      onSuccess: () => {
        if (!outro) return fechar();
        setJuntados((q) => q + 1);
        setDetalhes(false);
        setF((x) => ({ ...paraForm(null), tipo: x.tipo, piso: x.piso, espaco_id: x.espaco_id, empresa_responsavel_id: x.empresa_responsavel_id }));
        window.setTimeout(() => document.getElementById("a-nome")?.focus(), 30);
      },
    });
  }

  const ocupado = gravar.isPending || retirar.isPending;

  const EXEMPLO: Record<TipoAtivo, string> = { equipamento: "Ex.: Ar condicionado da receção", espaco: "Ex.: Sala de reuniões", posto: "Ex.: Receção principal" };

  return (
    <JanelaForm
      titulo={ativo ? ativo.nome : "Novo ativo"} etiqueta={ativo?.codigo ?? undefined}
      descricao={juntados ? `${juntados} ${juntados === 1 ? "ativo juntado" : "ativos juntados"}. Podes continuar.` : ativo ? undefined : "O que é, como se chama e onde está. O código sai sozinho."}
      erro={erro} aGravar={ocupado} soLeitura={!podeEditar} aoSubmeter={() => submeter()} fechar={fechar} gravarRotulo={ativo ? "Gravar" : "Juntar"}
      acaoExtra={!podeEditar ? undefined : ativo ? (
        <BotaoLigeiro
          type="button" disabled={ocupado} className="px-3 text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={() => { if (window.confirm(`Retirar «${ativo.nome}» do edifício? Deixa de aparecer na lista e no 3D.`)) retirar.mutate({ id: ativo.id }, { onSuccess: fechar }); }}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />{retirar.isPending ? "A retirar…" : "Retirar"}
        </BotaoLigeiro>
      ) : <BotaoLigeiro type="button" disabled={ocupado} onClick={() => submeter(true)} className="px-3 text-primary">Juntar e pôr outro</BotaoLigeiro>}
    >
      <EscolhaCartoes rotulo="Tipo" opcoes={OPCOES_TIPO} escolhido={(x: TipoAtivo) => x === t} aoTocar={mudarTipo} />
      {texto("nome", "Nome", { placeholder: EXEMPLO[t], autoFocus: !ativo })}
      <div className="grid gap-4 sm:grid-cols-2">
        {texto("piso", "Piso", { placeholder: "Ex.: RC, 1, -1" })}
        {t !== "espaco"
          ? escolha("espaco_id", "Espaço", [{ value: "", label: "Sem espaço" }, ...espacos.map((e) => ({ value: e.id, label: e.nome }))])
          : texto("area_m2", "Área (m²)", { inputMode: "decimal" })}
      </div>
      {ativo ? escolha("estado", "Estado", ESTADOS_ATIVO.map((c) => ({ value: c.id, label: c.nome }))) : null}
      {comFotos && (podeEditar || fotos.length) ? (
        <section aria-label="Fotos" className="space-y-2">
          <p className="pl-1 text-sm font-semibold">Fotos</p>
          {mudarFotos ? null : <Miniaturas fotos={fotos} />}
          {!podeEditar ? null : !mudarFotos && fotos.length ? <BotaoSecundario type="button" onClick={() => setMudarFotos(true)}><Pencil className="h-4 w-4" aria-hidden="true" />Mudar as fotos</BotaoSecundario> : <EditarFotos id="ativo" fotos={fotos} edificioId={edificioId} mudar={setFotos} aoOcupar={(d) => { aCaminho.current += d; }} />}
        </section>
      ) : null}

      <MaisDetalhes aberto={detalhes} aoMudar={setDetalhes}>
        {t === "equipamento" ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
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
          </>
        ) : null}
        {t === "espaco" ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {escolha("uso", "Uso", [{ value: "", label: "Por dizer" }, ...USOS_ESPACO.map((u) => ({ value: u, label: u }))])}
              {escolha("tipo_chao", "Tipo de chão", [{ value: "", label: "Por dizer" }, ...TIPOS_CHAO.map((u) => ({ value: u, label: u }))])}
              {texto("ocupacao", "Ocupação (pessoas)", { inputMode: "numeric" })}
              {texto("notas_acesso", "Notas de acesso", { placeholder: "Ex.: só depois das 18 h" })}
            </div>
          </>
        ) : null}
        {t === "posto" ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {escolha("tipo_posto", "Tipo de posto", [{ value: "", label: "Por dizer" }, { value: "rececao", label: "Receção" }, { value: "portaria", label: "Portaria" }])}
              {texto("pessoas_por_turno", "Pessoas por turno", { inputMode: "numeric" })}
            </div>
            {texto("horario", "Horário", { placeholder: "Ex.: 24 h, 7 dias" })}
            <Campo id="a-tarefas_posto" rotulo="Tarefas do posto">
              <Textarea id="a-tarefas_posto" value={str("tarefas_posto")} onChange={(e) => mudar("tarefas_posto", e.target.value)} rows={3} />
            </Campo>
          </>
        ) : null}
        <Etiqueta className="pt-2">Serviço</Etiqueta>
        <div className="grid gap-4 sm:grid-cols-2">
          {escolha("empresa_responsavel_id", "Empresa responsável", [{ value: "", label: "Sem empresa" }, ...empresas.map((e) => ({ value: e.id, label: e.nome }))])}
          {comFornecedor && t === "equipamento" ? escolha("fornecedor_id", "Quem dá assistência", [{ value: "", label: "Por dizer" }, ...(fornecedores.data?.fornecedores ?? []).map((x) => ({ value: x.id, label: x.nome }))]) : null}
          {escolha("criticidade", "Criticidade", CRITICIDADES.map((c) => ({ value: c.id, label: c.nome })))}
          {texto("categoria", "Categoria", { placeholder: t === "equipamento" ? "Ex.: AVAC" : t === "espaco" ? "Ex.: Escritório" : "Ex.: Receção" })}
          {texto("subcategoria", "Subcategoria", { placeholder: t === "equipamento" ? "Ex.: Split mural" : "" })}
          {!ativo ? escolha("estado", "Estado", ESTADOS_ATIVO.map((c) => ({ value: c.id, label: c.nome }))) : null}
          {!ativo ? texto("codigo", "Código", { placeholder: "Sai sozinho" }) : null}
        </div>
        <div className="flex flex-wrap gap-x-8 gap-y-2">
          <label className="flex min-h-11 items-center gap-3 text-[15px] font-semibold">
            <Switch checked={f.incluido_contrato === true} onCheckedChange={(v) => mudar("incluido_contrato", v)} aria-label="Incluído na avença" />
            Incluído na avença
          </label>
          <label className="flex min-h-11 items-center gap-3 text-[15px] font-semibold">
            <Switch checked={f.tem_qr === true} onCheckedChange={(v) => mudar("tem_qr", v)} aria-label="Tem etiqueta QR" />
            Tem etiqueta QR
          </label>
        </div>
        <Campo id="a-notas" rotulo="Notas">
          <Textarea id="a-notas" value={str("notas")} onChange={(e) => mudar("notas", e.target.value)} rows={2} />
        </Campo>
      </MaisDetalhes>
    </JanelaForm>
  );
}
