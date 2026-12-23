// BMG-Services (fase 1): a ficha do edifício (/edificios/:id), fiel ao protótipo aprovado (vault/olyvia-edificios, vEdificio):
// a banda de herói, os separadores com contador (Maquete 3D, Corte, Ocorrências, FM, Limpeza, Consumíveis, Manutenção, Concierge,
// Contratos, Relatório mensal (fase 5), Fotografias 360° (fase 5) e Dados; os da fase 4, Contratos e Relatório só a quem tem a
// permissão de ver a área) e, na Maquete
// e no Corte, o painel «O que se passa hoje», o painel do espaço escolhido e os «Espaços do edifício». O separador fica no endereço
// (?separador=, «espacos» antigo leva a Dados), a ocorrência aberta também (?ocorrencia=) e o item pedido pelas Equipas (?item=). O 3D só se carrega no separador Maquete.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { docTabId, docTabPanelId } from "@/components/inventory/DocumentSheet";
import { useEdificio } from "@/hooks/bmg/useEdificios";
import { useContratos } from "@/hooks/bmg/useContratos";
import { useConcierge } from "@/hooks/bmg/useConcierge";
import { useConsumiveis, useLimpeza, useLimpezaFeita } from "@/hooks/bmg/useLimpeza";
import { espacosOrdenados } from "@/hooks/bmg/useEspacos";
import type { Equipamento, Espaco, FichaEdificio as Ficha } from "@/hooks/bmg/tipos";
import { MaqueteSegura } from "@/components/bmg/maquete/MaqueteSegura";
import type { EdificioMaquete, EquipMaquete, PinMaquete } from "@/components/bmg/maquete/geometria";
import { Carregando, EmPreparacao, ErroLeitura, PERM_BMG, useTemBmg } from "../pecas";
import { FichaOcorrencia } from "../ocorrencias/FichaOcorrencia";
import { FormOcorrencia } from "../ocorrencias/FormOcorrencia";
import { FiguraCorte } from "./CorteEdificio";
import { BotaoDecisoes } from "../comando/BotaoDecisoes";
import { HeroiEdificio } from "./HeroiEdificio";
import { ListaEspacosBotoes, PainelEspaco, PainelResumo } from "./PaineisEdificio";
import { contadoresOperacao, contadoresSeparadores } from "./regrasFicha";
import { Separadores } from "./Separadores";
import { SeparadorDados } from "./SeparadorDados";
import { FormEspaco } from "./SeparadorEspacos";
import { FormEquipamento, SeparadorManutencao } from "./SeparadorManutencao";
import { SeparadorOcorrencias } from "./SeparadorOcorrencias";
import { SeparadorConcierge } from "./SeparadorConcierge";
import { SeparadorConsumiveis } from "./SeparadorConsumiveis";
import { SeparadorContratos } from "./SeparadorContratos";
import { SeparadorFm } from "./SeparadorFm";
import { SeparadorLimpeza } from "./SeparadorLimpeza";
import { SeparadorRelatorio } from "../relatorio/SeparadorRelatorio";
import { SeparadorFotos } from "../fotos/SeparadorFotos";
import { BotaoFotografarFachadas, DialogoFachadas } from "../fotos/FacesFachada";
import "./ficha.css";

type Sep = "maquete" | "corte" | "ocorrencias" | "fm" | "limpeza" | "consumiveis" | "manutencao" | "concierge" | "contratos" | "relatorio" | "fotos" | "dados";
const SEPARADORES: readonly Sep[] = ["maquete", "corte", "ocorrencias", "fm", "limpeza", "consumiveis", "manutencao", "concierge", "contratos", "relatorio", "fotos", "dados"];
const ID_BASE = "bmg-edificio";

/** O separador do endereço; «espacos» (antes um separador próprio) abre Dados, onde os espaços estão agora. */
export function separadorDoEndereco(v: string | null): Sep {
  if (v === "espacos") return "dados";
  return v && (SEPARADORES as readonly string[]).includes(v) ? (v as Sep) : "maquete";
}

/** Os dados da maquete a partir da ficha (puro). */
export function paraMaquete(f: Ficha): { edificio: EdificioMaquete; pins: PinMaquete[]; equipamentos: EquipMaquete[] } {
  const b = f.edificio;
  const m = b.maquete;
  return {
    edificio: {
      id: b.id, pisos: m?.pisos ?? null, caves: m?.caves ?? null, fracoesPorPiso: m?.fracoes_por_piso ?? null, estilo: m?.estilo ?? null,
      cobertura: m?.cobertura ?? null, cor: m?.cor ?? null, largura: m?.largura ?? null, profundidade: m?.profundidade ?? null,
      alturaPiso: m?.altura_piso ?? null, concierge: !!b.concierge, lat: b.lat, lng: b.lng,
    },
    pins: (f.ocorrencias ?? []).filter((o) => o.estado !== "resolvida" && o.espaco_id)
      .map((o) => ({ id: o.id, espacoId: o.espaco_id as string, prioridade: o.prioridade, titulo: o.titulo })),
    equipamentos: (f.equipamentos ?? []).map((q) => ({ id: q.id, espacoId: q.espaco_id, nome: q.nome, tipo: q.tipo, estado: q.estado })),
  };
}

export function FichaEdificio() {
  const { id = "" } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const tem = useTemBmg();
  const { ficha, carregando, emPreparacao, erro, recarregar } = useEdificio(id);
  const sepEndereco = separadorDoEndereco(params.get("separador"));
  const ocorrencia = params.get("ocorrencia");
  const item = params.get("item");
  const [espacoSel, setEspacoSel] = useState<string | null>(null);
  const [nova, setNova] = useState<{ espaco: string | null } | null>(null);
  const [formEspaco, setFormEspaco] = useState<Partial<Espaco> | null>(null);
  const [formEq, setFormEq] = useState<Partial<Equipamento> | null>(null);
  const [fachadas, setFachadas] = useState(false);
  // fase 4 e contratos: só se lê a área que a sessão pode ver (o servidor volta a decidir e devolve `ver`)
  const verLimpeza = tem(PERM_BMG.limpezaVer);
  const verConcierge = tem(PERM_BMG.conciergeVer);
  const verFm = tem(PERM_BMG.fmVer);
  const verContratos = tem(PERM_BMG.contratosVer) || tem(PERM_BMG.faturacaoVerGrupo) || verFm;
  const verRelatorio = tem(PERM_BMG.relatorioVer) || tem(PERM_BMG.relatorioPublicar);
  const limpeza = useLimpeza(id, verLimpeza).dados;
  const consumiveis = useConsumiveis(id, verLimpeza).dados;
  const concierge = useConcierge(id, verConcierge).dados;
  const contratos = useContratos({ edificio_id: id }, verContratos);
  const feita = useLimpezaFeita();
  /** Um separador escondido (sem permissão) no endereço abre a Maquete. */
  const escondidoF4: Partial<Record<Sep, boolean>> = { fm: !verFm, limpeza: !verLimpeza, consumiveis: !verLimpeza, concierge: !verConcierge, contratos: !verContratos, relatorio: !verRelatorio };
  const sep: Sep = escondidoF4[sepEndereco] ? "maquete" : sepEndereco;

  const mudar = (chaves: Record<string, string | null>) => {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries(chaves)) if (v) n.set(k, v); else n.delete(k);
    setParams(n, { replace: true });
  };
  const irSep = (s: Sep) => mudar({ separador: s === "maquete" ? null : s, item: null });
  const abrirOc = (oc: string | null) => mudar({ ocorrencia: oc });
  const fecharEspaco = useCallback(() => setEspacoSel(null), []);

  useEffect(() => {
    if (!ficha) return;
    const antes = document.title;
    document.title = `Olyvia · ${ficha.edificio.nome}`;
    return () => { document.title = antes; };
  }, [ficha]);

  const maquete = useMemo(() => (ficha ? paraMaquete(ficha) : null), [ficha]);
  const espacos = useMemo(() => espacosOrdenados(ficha?.espacos ?? []), [ficha]);

  if (emPreparacao) return <div className="space-y-5"><Voltar /><EmPreparacao /></div>;
  if (erro) return <div className="space-y-5"><Voltar /><ErroLeitura erro={erro} aoTentar={() => recarregar()} /></div>;
  if (carregando || !ficha || !maquete) return <div className="space-y-5"><Voltar /><Carregando texto="A carregar o edifício…" /></div>;

  const b = ficha.edificio;
  const perm = ficha.permissoes;
  const verManutencao = tem(PERM_BMG.manutencaoVer);
  const temManut = !!(ficha.equipamentos?.length || ficha.inspecoes?.length);
  const contadores = contadoresSeparadores(ficha);
  const contOp = contadoresOperacao({
    limpeza, consumiveis, concierge,
    contratos: verContratos && !contratos.carregando && !contratos.emPreparacao ? contratos.contratos.filter((c) => c.edificio_id === b.id).length : null,
  });
  const hojeOp = { limpezasAtraso: limpeza?.ver ? limpeza.resumo?.atraso ?? 0 : null, encomendas: concierge?.ver ? concierge.encomendas?.por_entregar?.length ?? 0 : null };
  const espacoEscolhido = espacoSel ? espacos.find((s) => s.id === espacoSel) ?? null : null;
  const escolher = (s: string) => setEspacoSel((x) => (x === s ? null : s));
  const podeEquip = !!perm?.editar_manutencao && (perm?.orgs_editar_manutencao?.length ?? 0) > 0;

  const corte = (
    <FiguraCorte nome={b.nome} maquete={b.maquete} espacos={espacos} ocorrencias={ficha.ocorrencias ?? []}
      selecionado={espacoSel} aoEscolherEspaco={escolher} aoAbrirOcorrencia={(o) => abrirOc(o)} />
  );
  const listaEspacos = <ListaEspacosBotoes espacos={espacos} ficha={ficha} selecionado={espacoSel} aoEscolher={escolher} />;
  const resumo = (sobre3d: boolean) => (
    <PainelResumo ficha={ficha} espacos={espacos} verManutencao={verManutencao || temManut} sobre3d={sobre3d}
      aoEscolherEspaco={(s) => setEspacoSel(s)} aoAbrirOcorrencia={(o) => abrirOc(o)} limpeza={limpeza} concierge={concierge} />
  );

  return (
    <div className="space-y-0" data-testid="bmg-ficha-edificio">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><Voltar /><BotaoDecisoes edificio={{ id: b.id, nome: b.nome }} /></div>
      <HeroiEdificio ficha={ficha} hojeOperacao={hojeOp} />
      <Separadores<Sep> rotulo="Secções do edifício" idBase={ID_BASE} valor={sep} aoMudar={irSep} itens={[
        { id: "maquete", rotulo: "Maquete 3D" },
        { id: "corte", rotulo: "Corte" },
        { id: "ocorrencias", rotulo: "Ocorrências", contador: contadores.ocorrencias ?? null },
        { id: "fm", rotulo: "FM", escondido: !verFm },
        { id: "limpeza", rotulo: "Limpeza", contador: contOp.limpeza ?? null, escondido: !verLimpeza },
        { id: "consumiveis", rotulo: "Consumíveis", contador: contOp.consumiveis ?? null, escondido: !verLimpeza },
        { id: "manutencao", rotulo: "Manutenção", contador: contadores.manutencao ?? null, escondido: !verManutencao && !temManut },
        { id: "concierge", rotulo: "Concierge", contador: contOp.concierge ?? null, escondido: !verConcierge },
        { id: "contratos", rotulo: "Contratos", contador: contOp.contratos ?? null, escondido: !verContratos },
        { id: "relatorio", rotulo: "Relatório mensal", escondido: !verRelatorio },
        { id: "fotos", rotulo: "Fotografias 360°" },
        { id: "dados", rotulo: "Dados" },
      ]} />
      <div role="tabpanel" id={docTabPanelId(ID_BASE, sep)} aria-labelledby={docTabId(ID_BASE, sep)} tabIndex={-1} className="bmg-entra focus:outline-none" key={sep}>
        {sep === "maquete" ? (
          <div className="space-y-5">
            {tem(PERM_BMG.edificiosEditar) ? <div className="flex justify-end"><BotaoFotografarFachadas aoClicar={() => setFachadas(true)} /></div> : null}
            <div>
              <MaqueteSegura
                alternativa={<div className="space-y-3">{corte}</div>}
                edificio={maquete.edificio}
                espacos={espacos}
                pins={maquete.pins}
                equipamentos={maquete.equipamentos}
                selecionado={espacoSel}
                aoEscolherEspaco={(s) => setEspacoSel(s)}
                aoAbrirOcorrencia={(o) => abrirOc(o)}
              />
              {resumo(true)}
            </div>
            {listaEspacos}
          </div>
        ) : sep === "corte" ? (
          <div className="bmg-ficha-corpo">
            <div className="grid gap-3">{corte}{listaEspacos}</div>
            {resumo(false)}
          </div>
        ) : sep === "ocorrencias" ? (
          <SeparadorOcorrencias ficha={ficha} aoAbrir={(o) => abrirOc(o)} aoNova={perm?.criar_ocorrencia ? () => setNova({ espaco: null }) : undefined} />
        ) : sep === "manutencao" ? (
          <SeparadorManutencao ficha={ficha} verCustos={tem(PERM_BMG.custosVer)} aoAbrirOcorrencia={(o) => mudar({ ocorrencia: o, item: null })}
            item={item} aoFecharItem={() => mudar({ item: null })} />
        ) : sep === "fm" && verFm ? (
          <SeparadorFm ficha={ficha} item={item} />
        ) : sep === "limpeza" && verLimpeza ? (
          <SeparadorLimpeza ficha={ficha} item={item} aoAbrirOcorrencia={(o) => abrirOc(o)} />
        ) : sep === "consumiveis" && verLimpeza ? (
          <SeparadorConsumiveis ficha={ficha} />
        ) : sep === "concierge" && verConcierge ? (
          <SeparadorConcierge ficha={ficha} item={item} />
        ) : sep === "contratos" && verContratos ? (
          <SeparadorContratos ficha={ficha} verPrazos={verFm || tem(PERM_BMG.faturacaoVerGrupo)} />
        ) : sep === "relatorio" && verRelatorio ? (
          <SeparadorRelatorio edificioId={b.id} mesInicial={params.get("mes")} />
        ) : sep === "fotos" ? (
          <SeparadorFotos ficha={ficha} />
        ) : (
          <SeparadorDados ficha={ficha} aoVerNaMaquete={(s) => { setEspacoSel(s); irSep("maquete"); }} />
        )}
      </div>
      {espacoEscolhido && (sep === "maquete" || sep === "corte") ? (
        <PainelEspaco
          ficha={ficha}
          espaco={espacoEscolhido}
          verManutencao={verManutencao}
          aoFechar={fecharEspaco}
          aoAbrirOcorrencia={(o) => abrirOc(o)}
          aoNovaOcorrencia={perm?.criar_ocorrencia ? () => setNova({ espaco: espacoEscolhido.id }) : undefined}
          aoNovoEquipamento={podeEquip ? () => setFormEq({ espaco_id: espacoEscolhido.id }) : undefined}
          aoEditarEspaco={perm?.editar_espacos ? () => setFormEspaco(espacoEscolhido) : undefined}
          aoAbrirEquipamento={podeEquip ? (q) => setFormEq((ficha.equipamentos ?? []).find((x) => x.id === q) ?? null) : undefined}
          limpeza={limpeza}
          concierge={concierge}
          aoLimpezaFeita={(t) => feita.mutate({ tarefa: t })}
        />
      ) : null}
      {ocorrencia ? <FichaOcorrencia key={ocorrencia} id={ocorrencia} verCustos={tem(PERM_BMG.custosVer)} aoFechar={() => abrirOc(null)} /> : null}
      {nova ? <FormOcorrencia edificioId={b.id} espacoId={nova.espaco} aoFechar={() => setNova(null)} aoGravar={(o) => abrirOc(o)} /> : null}
      {formEspaco ? <FormEspaco edificioId={b.id} inicial={formEspaco} aoFechar={() => setFormEspaco(null)} /> : null}
      {fachadas ? <DialogoFachadas edificioId={b.id} nome={b.nome} aoFechar={() => setFachadas(false)} /> : null}
      {formEq ? <FormEquipamento ficha={ficha} inicial={formEq} custos={tem(PERM_BMG.custosVer) && !!perm?.ver_custos} aoFechar={() => setFormEq(null)} /> : null}
    </div>
  );
}

const Voltar = () => (
  <Link to="/edificios/carteira" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Carteira</Link>
);
