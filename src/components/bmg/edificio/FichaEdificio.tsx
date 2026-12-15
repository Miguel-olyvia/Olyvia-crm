// BMG-Services (fase 1): a ficha do edifício (/edificios/:id), página inteira com separadores (DocSheetTabs do Inventário real):
// Maquete 3D (por omissão), Dados, Espaços, Manutenção e Ocorrências. O separador fica no endereço (?separador=) e a ocorrência
// aberta também (?ocorrencia=). O 3D só se carrega quando o separador Maquete está aberto (MaqueteSegura → lazy).
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, MapPin, Plus, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DocSheetTabs, docTabId, docTabPanelId } from "@/components/inventory/DocumentSheet";
import { useEdificio } from "@/hooks/bmg/useEdificios";
import { espacosOrdenados } from "@/hooks/bmg/useEspacos";
import { ROTULO_ESTADO_EDIFICIO, ROTULO_TIPO_ESPACO, type FichaEdificio as Ficha } from "@/hooks/bmg/tipos";
import { MaqueteSegura } from "@/components/bmg/maquete/MaqueteSegura";
import type { EdificioMaquete, EquipMaquete, PinMaquete } from "@/components/bmg/maquete/geometria";
import { Cabecalho, Carregando, ChipEmpresa, ChipServico, EmPreparacao, ErroLeitura, PERM_BMG, Selo, SeloPrioridade, Vazio, useTemBmg } from "../pecas";
import { FichaOcorrencia } from "../ocorrencias/FichaOcorrencia";
import { FormOcorrencia } from "../ocorrencias/FormOcorrencia";
import { ListaOcorrencias } from "../ocorrencias/ListaOcorrencias";
import { SeparadorDados } from "./SeparadorDados";
import { SeparadorEspacos } from "./SeparadorEspacos";
import { SeparadorManutencao } from "./SeparadorManutencao";

type Sep = "maquete" | "dados" | "espacos" | "manutencao" | "ocorrencias";
const SEPARADORES: readonly Sep[] = ["maquete", "dados", "espacos", "manutencao", "ocorrencias"];
const ID_BASE = "bmg-edificio";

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
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tem = useTemBmg();
  const { ficha, carregando, emPreparacao, erro, recarregar } = useEdificio(id);
  const sepUrl = params.get("separador") as Sep | null;
  const sep: Sep = sepUrl && SEPARADORES.includes(sepUrl) ? sepUrl : "maquete";
  const ocorrencia = params.get("ocorrencia");
  const [espacoSel, setEspacoSel] = useState<string | null>(null);
  const [nova, setNova] = useState<{ espaco: string | null } | null>(null);

  const mudar = (chaves: Record<string, string | null>) => {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries(chaves)) if (v) n.set(k, v); else n.delete(k);
    setParams(n, { replace: true });
  };
  const irSep = (s: Sep) => mudar({ separador: s === "maquete" ? null : s });
  const abrirOc = (oc: string | null) => mudar({ ocorrencia: oc });

  useEffect(() => {
    if (!ficha) return;
    const antes = document.title;
    document.title = `Olyvia · ${ficha.edificio.nome}`;
    return () => { document.title = antes; };
  }, [ficha]);

  const maquete = useMemo(() => (ficha ? paraMaquete(ficha) : null), [ficha]);
  const espacos = useMemo(() => espacosOrdenados(ficha?.espacos ?? []), [ficha]);
  const abertas = (ficha?.ocorrencias ?? []).filter((o) => o.estado !== "resolvida");

  if (emPreparacao) return <div className="space-y-5"><Voltar /><EmPreparacao /></div>;
  if (erro) return <div className="space-y-5"><Voltar /><ErroLeitura erro={erro} aoTentar={() => recarregar()} /></div>;
  if (carregando || !ficha || !maquete) return <div className="space-y-5"><Voltar /><Carregando texto="A carregar o edifício…" /></div>;

  const b = ficha.edificio;
  const espacoEscolhido = espacoSel ? espacos.find((s) => s.id === espacoSel) ?? null : null;
  const ocDoEspaco = espacoSel ? abertas.filter((o) => o.espaco_id === espacoSel) : [];

  /** A vista em lista quando não há 3D: os espaços por nível com as ocorrências abertas. */
  const alternativa = (
    <ul className="divide-y rounded-lg border bg-card" aria-label="Espaços do edifício">
      {espacos.map((s) => {
        const oc = abertas.filter((o) => o.espaco_id === s.id);
        return (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
            <span><b className="font-medium">{s.nome}</b> <span className="text-muted-foreground">· {ROTULO_TIPO_ESPACO[s.tipo] ?? s.tipo}</span></span>
            {oc.length ? (
              <span className="flex flex-wrap gap-1">{oc.map((o) => (
                <button key={o.id} type="button" onClick={() => abrirOc(o.id)} className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <SeloPrioridade p={o.prioridade} /><span className="sr-only">: {o.titulo}</span>
                </button>
              ))}</span>
            ) : <span className="text-xs text-muted-foreground">sem ocorrências</span>}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="space-y-5" data-testid="bmg-ficha-edificio">
      <Cabecalho
        migalha={<><Link to="/edificios/carteira" className="hover:underline">Edifícios › Carteira</Link> › {b.nome}</>}
        titulo={<>{b.nome}{b.estado && b.estado !== "ativo" ? <Selo tom={b.estado === "em_arranque" ? "info" : "neutral"}>{ROTULO_ESTADO_EDIFICIO[b.estado]}</Selo> : null}</>}
        texto={<span className="inline-flex flex-wrap items-center gap-2"><MapPin className="h-4 w-4" aria-hidden="true" />{[b.morada, b.zona].filter(Boolean).join(" · ") || "—"}
          {(ficha.empresas ?? []).filter((e) => e.ativa !== false).map((e) => <ChipEmpresa key={e.org_id} nome={e.nome_curto} />)}
          {(b.servicos ?? []).map((s) => <ChipServico key={s} s={s} />)}</span>}
        acoes={(
          <>
            <Button type="button" variant="outline" className="gap-1.5" onClick={() => navigate("/edificios/carteira")}><ArrowLeft className="h-4 w-4" aria-hidden="true" />Carteira</Button>
            {ficha.permissoes?.criar_ocorrencia ? <Button type="button" className="gap-1.5" onClick={() => setNova({ espaco: espacoSel })}><Plus className="h-4 w-4" aria-hidden="true" />Nova ocorrência</Button> : null}
          </>
        )}
      />
      <DocSheetTabs<Sep> label="Secções do edifício" idBase={ID_BASE} value={sep} onChange={irSep} tabs={[
        { id: "maquete", label: "Maquete 3D" },
        { id: "dados", label: "Dados" },
        { id: "espacos", label: "Espaços", count: espacos.length },
        { id: "manutencao", label: "Manutenção", count: (ficha.equipamentos?.length ?? 0) + (ficha.inspecoes?.length ?? 0), hidden: !tem(PERM_BMG.manutencaoVer) && !(ficha.equipamentos?.length || ficha.inspecoes?.length) },
        { id: "ocorrencias", label: "Ocorrências", count: abertas.length },
      ]} />
      <div role="tabpanel" id={docTabPanelId(ID_BASE, sep)} aria-labelledby={docTabId(ID_BASE, sep)} tabIndex={-1} className="focus:outline-none">
        {sep === "maquete" ? (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
            <MaqueteSegura
              alternativa={alternativa}
              edificio={maquete.edificio}
              espacos={espacos}
              pins={maquete.pins}
              equipamentos={maquete.equipamentos}
              selecionado={espacoSel}
              aoEscolherEspaco={(s) => setEspacoSel((x) => (x === s ? null : s))}
              aoAbrirOcorrencia={(o) => abrirOc(o)}
            />
            <aside className="space-y-3 rounded-lg border bg-card p-3.5" aria-live="polite">
              {espacoEscolhido ? (
                <>
                  <div>
                    <p className="text-xs text-muted-foreground">{ROTULO_TIPO_ESPACO[espacoEscolhido.tipo] ?? espacoEscolhido.tipo}</p>
                    <h2 className="text-base font-semibold">{espacoEscolhido.nome}</h2>
                  </div>
                  {ocDoEspaco.length ? (
                    <ul className="space-y-1.5">
                      {ocDoEspaco.map((o) => (
                        <li key={o.id}><button type="button" onClick={() => abrirOc(o.id)} className="flex w-full items-start gap-2 rounded-md border px-2 py-1.5 text-left text-sm hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <SeloPrioridade p={o.prioridade} /><span>{o.titulo}</span>
                        </button></li>
                      ))}
                    </ul>
                  ) : <p className="text-sm text-muted-foreground">Sem ocorrências abertas neste espaço.</p>}
                  {ficha.permissoes?.criar_ocorrencia ? <Button type="button" size="sm" variant="outline" className="w-full gap-1.5" onClick={() => setNova({ espaco: espacoEscolhido.id })}><Plus className="h-4 w-4" aria-hidden="true" />Ocorrência neste espaço</Button> : null}
                </>
              ) : (
                <>
                  <h2 className="text-base font-semibold">Ocorrências abertas</h2>
                  {abertas.length ? (
                    <ul className="space-y-1.5">
                      {abertas.slice(0, 8).map((o) => (
                        <li key={o.id}><button type="button" onClick={() => abrirOc(o.id)} className="flex w-full items-start gap-2 rounded-md border px-2 py-1.5 text-left text-sm hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <SeloPrioridade p={o.prioridade} /><span>{o.titulo}<span className="block text-xs text-muted-foreground">{o.espaco_nome ?? "Sem espaço"}</span></span>
                        </button></li>
                      ))}
                    </ul>
                  ) : <Vazio titulo="Tudo em ordem" texto="Sem ocorrências abertas." icone={TriangleAlert} />}
                  <p className="text-xs text-muted-foreground">Clique num piso da maquete para ver o que se passa nesse espaço.</p>
                </>
              )}
            </aside>
          </div>
        ) : sep === "dados" ? <SeparadorDados ficha={ficha} />
          : sep === "espacos" ? <SeparadorEspacos ficha={ficha} aoVerNaMaquete={(s) => { setEspacoSel(s); irSep("maquete"); }} />
          : sep === "manutencao" ? <SeparadorManutencao ficha={ficha} verCustos={tem(PERM_BMG.custosVer)} />
          : (
            <div className="space-y-3">
              <ListaOcorrencias itens={ficha.ocorrencias ?? []} comEdificio={false} aoAbrir={(o) => abrirOc(o)}
                vazio={["Sem ocorrências", "Este edifício ainda não tem ocorrências registadas."]} />
              {ficha.ocorrencias_total > (ficha.ocorrencias?.length ?? 0) ? (
                <p className="text-sm text-muted-foreground">
                  A mostrar as {ficha.ocorrencias.length} mais recentes de {ficha.ocorrencias_total}.{" "}
                  <Link to={`/edificios/ocorrencias?edificio=${b.id}`} className="text-primary underline underline-offset-2">Ver todas em Ocorrências</Link>
                </p>
              ) : null}
            </div>
          )}
      </div>
      {ocorrencia ? <FichaOcorrencia key={ocorrencia} id={ocorrencia} verCustos={tem(PERM_BMG.custosVer)} aoFechar={() => abrirOc(null)} /> : null}
      {nova ? <FormOcorrencia edificioId={b.id} espacoId={nova.espaco} aoFechar={() => setNova(null)} aoGravar={(o) => abrirOc(o)} /> : null}
    </div>
  );
}

const Voltar = () => (
  <Link to="/edificios/carteira" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Carteira de edifícios</Link>
);
