// Portal do cliente: os edifícios do cliente; ao abrir um, o 3D e a lista de ativos (só leitura). Tocar num ativo no 3D ou na lista
// seleciona-o nos dois sentidos. O cartão do ativo selecionado tem «Reportar problema» (secção 9.2).
// 18/12 (secção 20.5): a saúde de cada edifício na lista (medalha), o painel da saúde ao abrir um (com as sugestões e o «Pedir»)
// e os últimos serviços concluídos, onde o cliente pode dar estrelas se quiser (nunca com janelas).
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronRight, MapPin, Search, TriangleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useSaudeDosEdificios, useServicosConcluidos } from "@/hooks/bms/useSaudeBms";
import { NOME_ESTADO, NOME_TIPO, SERVICOS } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { BotaoPrincipal, Carregando, Chip, ErroLeitura, Etiqueta, Vazio } from "../pecas";
import { Predio, humorDoEdificio } from "../Predio";
import { Vista3DEdificio } from "../tresd";
import { EstrelasServico } from "../jogo/EstrelasServico";
import { MedalhaSaude, PainelSaude } from "../jogo/PainelSaude";
import { RuaDosEdificios } from "../jogo/RuaDosEdificios";
import { SemanaDoEdificio } from "../jogo/SemanaDoEdificio";
import { diaCurto } from "../jogo/regrasSaude";
import { diaLisboa } from "../tarefas/regrasTarefas";
import { filtrarAtivos, linhasComValor, type AtivoPortal, type EdificioPortal } from "./regrasPortal";
import type { ObjetoTocado } from "../mundo/Mundo";
import type { Percurso } from "../percurso/regrasPercurso";
import type { Alerta } from "./regrasAlertas";
import { ListaAlertas } from "./SeparadorAlertas";
import { VendasDoEdificio } from "./VendaNoPortal";
import type { useEnderecoPortal } from "./useEnderecoPortal";

interface Leitura<T> {
  data?: T;
  isLoading: boolean;
  error: unknown;
}

export function SeparadorEdificios({
  edificios, ativos, endereco, percursos, aoPedirAjuda, alertas, aoAbrirAlerta,
}: {
  /** O que se passa nos edifícios (avarias, inspeções, quem lá está agora). */ alertas: readonly Alerta[]; aoAbrirAlerta: (a: Alerta) => void;
  percursos: readonly Percurso[];
  aoPedirAjuda: (edificioId: string, o: ObjetoTocado) => void;
  edificios: Leitura<EdificioPortal[]>;
  ativos: Leitura<AtivoPortal[]>;
  endereco: ReturnType<typeof useEnderecoPortal>;
}) {
  const { edificioId, abrirEdificio } = endereco;
  // a saúde de todos os edifícios da lista numa só leitura (só quando a lista está à vista)
  const saudes = useSaudeDosEdificios(edificioId ? [] : (edificios.data ?? []).map((e) => e.id));

  if (edificios.isLoading) return <Carregando texto="A carregar os edifícios…" />;
  if (edificios.error) return <ErroLeitura erro={edificios.error} />;
  const lista = edificios.data ?? [];

  if (edificioId) {
    const ed = lista.find((e) => e.id === edificioId);
    if (!ed) {
      return (
        <Vazio
          titulo="Este edifício não está na sua lista."
          acao={<BotaoPrincipal type="button" seta={false} onClick={() => abrirEdificio(null)}>Ver os seus edifícios</BotaoPrincipal>}
        />
      );
    }
    return <VistaEdificio edificio={ed} ativos={ativos} endereco={endereco} percursos={percursos} aoPedirAjuda={(o) => aoPedirAjuda(ed.id, o)} />;
  }

  if (lista.length === 0) return <Vazio titulo="Ainda não há edifícios." texto="Quando a BMG Services registar os seus edifícios, aparecem aqui." />;

  const contagem = new Map<string, { total: number; comProblema: number }>();
  for (const a of ativos.data ?? []) {
    const c = contagem.get(a.edificio_id) ?? { total: 0, comProblema: 0 };
    c.total += 1;
    if (a.estado !== "ok") c.comProblema += 1;
    contagem.set(a.edificio_id, c);
  }

  return (
    <div className="space-y-4">
      {ativos.error ? <ErroLeitura erro={ativos.error} /> : null}
      {/* fase E (20.5 J): com mais de um edifício, a rua com a saúde de cada um e a comparação entre eles */}
      {lista.length >= 2 && !ativos.error ? (
        <RuaDosEdificios
          edificios={lista} ativos={ativos.data ?? []} saudes={saudes.porEdificio} aLer={saudes.isLoading || ativos.isLoading}
          aoAbrir={(id) => abrirEdificio(id)} className="mb-6"
        />
      ) : null}
      {alertas.length ? <section aria-label="O que se passa agora" className="pb-2"><ListaAlertas alertas={alertas} aoAbrir={aoAbrirAlerta} max={3} /></section> : null}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {lista.map((e) => {
          const c = contagem.get(e.id);
          return (
            <li key={e.id} className="bms-mola bms-levanta group rounded-[1.75rem] bg-card shadow-cartao">
              <button
                type="button"
                onClick={() => abrirEdificio(e.id)}
                className="flex h-full min-h-11 w-full flex-col gap-2 p-5 text-left rounded-[1.75rem]"
              >
                <span className="flex w-full items-start justify-between gap-3">
                  <Predio semente={e.id} humor={ativos.data ? humorDoEdificio({ total: c?.total ?? 0, comProblema: c?.comProblema ?? 0, saude: saudes.porEdificio.get(e.id)?.valor }) : "feliz"} className="h-20" dizer />
                  <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                </span>
                <span className="bms-titulo block break-words text-xl font-semibold">{e.nome}</span>
                {e.morada ? (
                  <span className="flex items-start gap-1 text-sm text-muted-foreground">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 break-words">{e.morada}</span>
                  </span>
                ) : null}
                {ativos.isLoading ? (
                  <span className="mt-auto pt-2 text-sm text-muted-foreground">A contar os equipamentos…</span>
                ) : !ativos.error ? (
                  <span className="mt-auto pt-2 text-sm">
                    {`${c?.total ?? 0} ${(c?.total ?? 0) === 1 ? "ativo" : "ativos"}`}
                    {c?.comProblema ? <span className="text-destructive"> · {c.comProblema} com problema</span> : null}
                  </span>
                ) : null}
                {saudes.porEdificio.get(e.id) && (c?.total ?? 0) > 0 ? (
                  <span className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[13px] font-semibold text-muted-foreground">Saúde</span>
                    <MedalhaSaude valor={saudes.porEdificio.get(e.id)!.valor} estrelas={saudes.porEdificio.get(e.id)!.estrelas} tamanho="pequena" />
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function VistaEdificio({ edificio, ativos, endereco, percursos, aoPedirAjuda }: { edificio: EdificioPortal; ativos: Leitura<AtivoPortal[]>; endereco: ReturnType<typeof useEnderecoPortal>; percursos: readonly Percurso[]; aoPedirAjuda: (o: ObjetoTocado) => void }) {
  const { ativoId, selecionarAtivo, abrirEdificio, abrirJanela } = endereco;
  const [pesquisa, setPesquisa] = useState("");
  const doEdificio = useMemo(() => (ativos.data ?? []).filter((a) => a.edificio_id === edificio.id), [ativos.data, edificio.id]);
  const filtrados = useMemo(() => filtrarAtivos(doEdificio, pesquisa), [doEdificio, pesquisa]);
  // Só se seleciona um ativo deste edifício (o endereço pode trazer outro).
  const selecionado = doEdificio.find((a) => a.id === ativoId) ?? null;

  // Selecionado no 3D: o cartão do equipamento aparece junto do 3D (visor). A página já não rola até à lista: no telemóvel
  // isso tirava o 3D e o cartão do ecrã. Na lista, o equipamento escolhido fica só realçado.

  const reportar = (id: string) => abrirJanela("avaria", { ed: edificio.id, ativo: id });

  return (
    <div className="space-y-6">
      <button type="button" onClick={() => abrirEdificio(null)} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Todos os edifícios
      </button>
      <div className="space-y-1">
        <h2 className="bms-titulo break-words text-2xl font-semibold">{edificio.nome}</h2>
        {edificio.morada ? <p className="break-words text-sm text-muted-foreground">{edificio.morada}</p> : null}
      </div>

      <VendasDoEdificio edificioId={edificio.id} percursos={percursos} />

      <section aria-label="O edifício em 3D" className="min-w-0">
        <Vista3DEdificio
          edificioId={edificio.id}
          nomeEdificio={edificio.nome}
          ativoSelecionadoId={selecionado?.id ?? null}
          aoSelecionarAtivo={(id) => selecionarAtivo(id && doEdificio.some((a) => a.id === id) ? id : null)}
          acaoAtivo={{ aoClicar: (id) => { if (doEdificio.some((a) => a.id === id)) reportar(id); } }}
          aoPedirAjuda={aoPedirAjuda}
          mostrarTecnicos={false}
          podeDecorar
        />
      </section>

      <PainelSaude
        edificioId={edificio.id}
        vista="cliente"
        aoEscolherAtivo={(id) => { if (doEdificio.some((a) => a.id === id)) selecionarAtivo(id); }}
        aoPedir={() => abrirJanela("pedido", { ed: edificio.id })}
      />

      <SemanaDoEdificio edificioId={edificio.id} vista="cliente" ativos={doEdificio} aoVerNo3d={selecionarAtivo} />

      <UltimosServicos edificioId={edificio.id} />

      <section aria-labelledby="portal-titulo-ativos" className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Etiqueta>Ativos</Etiqueta>
            <h3 id="portal-titulo-ativos" className="text-lg font-semibold">Equipamentos, espaços e postos</h3>
          </div>
        </div>
        {ativos.isLoading ? (
          <Carregando texto="A carregar os ativos…" />
        ) : ativos.error ? (
          <ErroLeitura erro={ativos.error} />
        ) : doEdificio.length === 0 ? (
          <p className="text-sm text-muted-foreground">Este edifício ainda não tem ativos registados.</p>
        ) : (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                aria-label="Pesquisar ativos"
                placeholder="Pesquisar por nome, código ou piso"
                value={pesquisa}
                onChange={(e) => setPesquisa(e.target.value)}
                className="h-12 rounded-full border-0 bg-card pl-10 shadow-cartao"
              />
            </div>
            <ul className="space-y-2">
              {filtrados.map((a) => {
                const ativo = a.id === selecionado?.id;
                const detalhe = linhasComValor([
                  { rotulo: "Tipo", valor: NOME_TIPO[a.tipo] },
                  { rotulo: "Categoria", valor: a.categoria },
                  { rotulo: "Piso", valor: a.piso },
                  { rotulo: "Marca", valor: a.marca },
                  { rotulo: "Modelo", valor: a.modelo },
                  { rotulo: "Estado", valor: NOME_ESTADO[a.estado] },
                  { rotulo: "Contrato", valor: a.incluido_contrato ? "Incluído no contrato" : "Ainda fora da avença" },
                ]);
                return (
                  <li key={a.id} id={`portal-ativo-${a.id}`} className={cn("rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4", ativo && "bg-accent/40")}>
                    <button
                      type="button"
                      aria-pressed={ativo}
                      onClick={() => selecionarAtivo(ativo ? null : a.id)}
                      className="flex min-h-11 w-full items-center gap-3 px-1 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-2"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block break-words font-semibold">{a.nome}</span>
                        {[a.codigo, a.piso].filter(Boolean).length ? (
                          <span className="block break-words text-sm text-muted-foreground">{[a.codigo, a.piso].filter(Boolean).join(" · ")}</span>
                        ) : null}
                      </span>
                      {!a.incluido_contrato ? <Chip tom="aviso">Fora da avença</Chip> : null}
                      {a.estado !== "ok" ? (
                        <Chip tom="alerta">
                          <TriangleAlert className="mr-1 h-3 w-3" aria-hidden="true" />
                          {NOME_ESTADO[a.estado]}
                        </Chip>
                      ) : null}
                    </button>
                    {ativo ? (
                      <div className="space-y-4 px-1 pb-4 sm:px-2">
                        <dl className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
                          {detalhe.map((l) => (
                            <div key={l.rotulo} className="py-1.5">
                              <dt className="text-[13px] font-semibold text-muted-foreground">{l.rotulo}</dt>
                              <dd className="break-words text-[15px]">{l.valor}</dd>
                            </div>
                          ))}
                        </dl>
                        <BotaoPrincipal type="button" className="w-full sm:w-auto" onClick={() => reportar(a.id)}>Reportar problema</BotaoPrincipal>
                      </div>
                    ) : null}
                  </li>
                );
              })}
              {filtrados.length === 0 ? <li className="py-3 text-sm text-muted-foreground">Nenhum ativo com «{pesquisa}».</li> : null}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

const NOME_SERVICO = new Map(SERVICOS.map((s) => [s.id, s.nome]));

/** Os últimos serviços concluídos do edifício, com as estrelas (opcionais) do cliente. */
function UltimosServicos({ edificioId }: { edificioId: string }) {
  const q = useServicosConcluidos(edificioId, 6);
  if (q.isLoading || q.error || !q.data?.length) return q.error ? <ErroLeitura erro={q.error} /> : null;
  return (
    <section aria-labelledby="portal-titulo-servicos" className="space-y-3">
      <div>
        <Etiqueta>Últimos serviços</Etiqueta>
        <h3 id="portal-titulo-servicos" className="text-lg font-semibold">O que fizemos no seu edifício</h3>
        <p className="text-sm text-muted-foreground">Se quiser, dê estrelas ao serviço com um toque.</p>
      </div>
      <ul className="space-y-2">
        {q.data.map((t) => (
          <li key={t.id} className="flex flex-col gap-1 rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <span className="min-w-0">
              <span className="block break-words font-semibold">{t.titulo}</span>
              <span className="block text-sm text-muted-foreground">
                {[diaCurto(diaLisboa(t.checkout_em)), NOME_SERVICO.get(t.servico)].filter(Boolean).join(" · ")}
              </span>
            </span>
            <EstrelasServico tarefaId={t.id} edificioId={edificioId} />
          </li>
        ))}
      </ul>
    </section>
  );
}
