// BMLar Beta: o levantamento do edifício (especificação, secção 7.3, ponto 1, e 7.4). Por baixo do 3D: carregar o vídeo, as fotos
// e o modelo .glb (entregue pelo Rúben e pelo Claude), e a lista do que já foi carregado. O upload do supabase-js não dá percentagem:
// mostra-se «A carregar…» com o nome do ficheiro, sem barra inventada. O bucket aceita só alguns formatos e até 200 MB por ficheiro:
// valida-se antes de carregar e diz-se o que se aceita.
import { useId, useRef, useState } from "react";
import { Box, ExternalLink, Image as ImagemIcone, Upload, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useEnderecosAssinados } from "@/hooks/bms/useOperacao";
import { LIMITE_LEVANTAMENTOS, RegistoEmFalta, useLevantamentos, useRegistarLevantamento, useRetirarLevantamento } from "@/hooks/bms/useTresDBms";
import type { Levantamento as LinhaLevantamento, TipoLevantamento } from "@/lib/bms/tiposOperacao";
import { BotaoPrincipal, Chip, ErroLeitura, Etiqueta } from "../pecas";
import { ACCEPT_LEVANTAMENTO, FORMATOS_ACEITES, LIMITE_AVISO_BYTES, dataPorExtenso, modeloMaisRecente, tabelaEmFalta, tamanhoLegivel, tipoLevantamentoDoFicheiro } from "./regrasPlanta";

const NOME_TIPO: Record<TipoLevantamento, string> = { video: "Vídeo", foto: "Foto", modelo: "Modelo 3D" };
const ICONE: Record<TipoLevantamento, typeof Video> = { video: Video, foto: ImagemIcone, modelo: Box };

export function LevantamentoEdificio({ edificioId, podeEditar }: { edificioId: string; podeEditar: boolean }) {
  const idTitulo = useId();
  const idFicheiro = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const { data: lista, isLoading, error } = useLevantamentos(edificioId);
  const registar = useRegistarLevantamento();
  const retirar = useRetirarLevantamento();
  const [aCarregar, setACarregar] = useState<{ i: number; n: number; nome: string } | null>(null);
  const [recusados, setRecusados] = useState<{ formato: string[]; grandes: string[] }>({ formato: [], grandes: [] });
  const [aRetirar, setARetirar] = useState<string | null>(null);
  /** Ficheiros já no bucket cujo registo falhou: repetir faz só o registo (o bucket não deixa apagar nem substituir). */
  const [porRegistar, setPorRegistar] = useState<{ ficheiro: File; caminho: string }[]>([]);
  /** O resumo do último carregamento com várias partes ou com falhas. */
  const [resumo, setResumo] = useState<{ ok: number; n: number; falharam: string[] } | null>(null);
  const semTabela = !!error && tabelaEmFalta(error);

  const visiveis = (lista ?? []).filter((l) => l.tipo === "foto" || l.tipo === "video").map((l) => l.caminho);
  const { data: enderecos } = useEnderecosAssinados(visiveis);
  const modeloEmUso = modeloMaisRecente(lista);

  /** Carrega (ou só regista, se já estiver no bucket) um a um; no fim diz quantos ficaram e quais falharam. */
  async function carregar(itens: { ficheiro: File; caminho?: string }[]) {
    let ok = 0;
    const falharam: string[] = [];
    const novosPorRegistar: { ficheiro: File; caminho: string }[] = [];
    for (let i = 0; i < itens.length; i++) {
      const { ficheiro, caminho } = itens[i]!;
      setACarregar({ i: i + 1, n: itens.length, nome: ficheiro.name });
      try {
        await registar.mutateAsync({ edificioId, ficheiro, caminhoJaCarregado: caminho });
        ok += 1;
      } catch (e) {
        // o aviso de cada erro já saiu (useEscreverBms); aqui fica o que falta fazer
        falharam.push(ficheiro.name);
        if (e instanceof RegistoEmFalta) novosPorRegistar.push({ ficheiro, caminho: e.caminho });
      }
    }
    const tentados = new Set(itens.map((x) => x.ficheiro));
    setPorRegistar((atual) => [...atual.filter((x) => !tentados.has(x.ficheiro)), ...novosPorRegistar]);
    setResumo(itens.length > 1 || falharam.length ? { ok, n: itens.length, falharam } : null);
    setACarregar(null);
  }

  function escolher(lista: FileList | null) {
    const todos = [...(lista ?? [])];
    if (entrada.current) entrada.current.value = "";
    const formatoOk = (f: File) => !!tipoLevantamentoDoFicheiro(f.name, f.type);
    setRecusados({
      formato: todos.filter((f) => !formatoOk(f)).map((f) => f.name),
      grandes: todos.filter((f) => formatoOk(f) && f.size > LIMITE_AVISO_BYTES).map((f) => `${f.name} (${tamanhoLegivel(f.size)})`),
    });
    const aceites = todos.filter((f) => formatoOk(f) && f.size <= LIMITE_AVISO_BYTES);
    if (aceites.length) void carregar(aceites.map((ficheiro) => ({ ficheiro })));
  }

  return (
    <section aria-labelledby={idTitulo} className="space-y-4 rounded-3xl bg-card p-5 shadow-cartao sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-1">
          <Etiqueta>Levantamento</Etiqueta>
          <h2 id={idTitulo} className="text-xl font-semibold">Vídeo, fotos e modelo 3D</h2>
          <p className="text-sm text-muted-foreground">O 3D do edifício sai do vídeo do levantamento. Enquanto não houver modelo, o 3D é feito a partir dos ativos.</p>
          {podeEditar ? <p className="text-xs text-muted-foreground">Aceites: {FORMATOS_ACEITES}. Até 200 MB por ficheiro.</p> : null}
        </div>
        {podeEditar && !semTabela ? (
          <div>
            <input
              ref={entrada}
              id={idFicheiro}
              type="file"
              multiple
              accept={ACCEPT_LEVANTAMENTO}
              className="sr-only"
              onChange={(e) => escolher(e.target.files)}
              disabled={!!aCarregar}
            />
            <BotaoPrincipal seta={false} disabled={!!aCarregar} onClick={() => entrada.current?.click()} className="w-full sm:w-auto">
              <Upload className="h-4 w-4" aria-hidden="true" />
              Carregar ficheiros
            </BotaoPrincipal>
          </div>
        ) : null}
      </div>

      {semTabela ? (
        <p role="status" className="rounded-3xl bg-card shadow-cartao px-4 py-3 text-sm text-muted-foreground">
          O registo do levantamento ainda não está disponível nesta base. O 3D continua a ser feito a partir dos ativos.
        </p>
      ) : error ? (
        <ErroLeitura erro={error} />
      ) : null}

      {aCarregar ? (
        <p role="status" aria-live="polite" className="rounded-3xl bg-card shadow-cartao px-4 py-3 text-sm">
          A carregar {aCarregar.n > 1 ? `${aCarregar.i} de ${aCarregar.n}: ` : ""}<span className="break-all font-semibold">{aCarregar.nome}</span>… Não feche a página.
        </p>
      ) : null}

      {resumo && !aCarregar ? (
        <p role="status" className="rounded-3xl bg-card shadow-cartao px-4 py-3 text-sm">
          {resumo.ok === resumo.n
            ? `Ficaram carregados os ${resumo.n} ficheiros.`
            : `Ficaram carregados ${resumo.ok} de ${resumo.n}. Falharam: `}
          {resumo.ok === resumo.n ? null : <span className="break-all font-semibold">{resumo.falharam.join(", ")}</span>}
          {resumo.ok === resumo.n ? null : "."}
        </p>
      ) : null}

      {porRegistar.length && !aCarregar ? (
        <div role="alert" className="space-y-2 rounded-2xl bg-[hsl(var(--bms-rosa))] text-[hsl(var(--bms-rosa-t))] px-4 py-3 text-sm text-destructive">
          {porRegistar.map((x) => (
            <p key={x.caminho} className="break-all">{x.ficheiro.name}: o ficheiro foi carregado mas não ficou registado. Tenta de novo.</p>
          ))}
          <Button variant="outline" className="min-h-11" onClick={() => void carregar(porRegistar)}>
            Tentar de novo o registo
          </Button>
        </div>
      ) : null}

      {recusados.formato.length || recusados.grandes.length ? (
        <div role="alert" className="space-y-1 rounded-2xl bg-[hsl(var(--bms-rosa))] text-[hsl(var(--bms-rosa-t))] px-4 py-3 text-sm text-destructive">
          {recusados.formato.length ? (
            <p>Não se carregou <span className="break-all">{recusados.formato.join(", ")}</span>: formato não aceite. Aceites: {FORMATOS_ACEITES}.</p>
          ) : null}
          {recusados.grandes.length ? (
            <p>Não se carregou <span className="break-all">{recusados.grandes.join(", ")}</span>: passa dos 200 MB. Grave por partes (um vídeo por piso) ou com menos resolução.</p>
          ) : null}
        </div>
      ) : null}

      {(lista ?? []).length >= LIMITE_LEVANTAMENTOS ? (
        <p role="status" className="text-xs text-muted-foreground">
          Mostramos só os {LIMITE_LEVANTAMENTOS} ficheiros mais recentes. Os mais antigos continuam guardados.
        </p>
      ) : null}
      {isLoading ? <p role="status" className="text-sm text-muted-foreground">A ler o levantamento…</p> : null}
      {!isLoading && !error && (lista ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">Ainda não há ficheiros do levantamento deste edifício.</p>
      ) : null}

      {(lista ?? []).length ? (
        <ul className="space-y-2 [&>li]:rounded-2xl [&>li]:bg-[hsl(var(--cartao-dentro))] [&>li]:px-4">
          {(lista ?? []).map((l: LinhaLevantamento) => {
            const I = ICONE[l.tipo] ?? Box;
            const url = enderecos?.[l.caminho];
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-3 py-3">
                {l.tipo === "foto" && url ? (
                  <img src={url} alt={`Foto do levantamento: ${l.nome_ficheiro}`} loading="lazy" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                ) : (
                  <span className="grid h-14 w-14 shrink-0 place-items-center rounded-3xl bg-card shadow-cartao" aria-hidden="true">
                    <I className="h-5 w-5 text-muted-foreground" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="break-all text-[15px] font-semibold">{l.nome_ficheiro}</p>
                  <p className="text-xs text-muted-foreground">
                    {[NOME_TIPO[l.tipo] ?? l.tipo, tamanhoLegivel(l.tamanho_bytes), dataPorExtenso(l.created_at)].filter(Boolean).join(" · ")}
                  </p>
                  {l.notas ? <p className="mt-1 text-sm">{l.notas}</p> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {l.tipo === "modelo" && modeloEmUso?.id === l.id ? <Chip tom="azul">Em uso no 3D</Chip> : null}
                  {l.tipo === "video" && url ? (
                    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 px-2 text-sm underline underline-offset-4">
                      Abrir o vídeo<ExternalLink className="h-4 w-4" aria-hidden="true" />
                    </a>
                  ) : null}
                  {podeEditar ? (
                    aRetirar === l.id ? (
                      <>
                        <Button variant="destructive" className="min-h-11" disabled={retirar.isPending}
                          onClick={() => retirar.mutate({ id: l.id }, { onSettled: () => setARetirar(null) })}>
                          Confirmar retirar
                        </Button>
                        <Button variant="outline" className="min-h-11" onClick={() => setARetirar(null)}>Manter</Button>
                      </>
                    ) : (
                      <Button variant="outline" className="min-h-11" aria-label={`Retirar ${l.nome_ficheiro} do levantamento`} onClick={() => setARetirar(l.id)}>
                        Retirar
                      </Button>
                    )
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      <details className="rounded-3xl bg-card shadow-cartao">
        <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold">Como gravar o vídeo</summary>
        <div className="space-y-2 px-4 pb-4 text-sm leading-relaxed">
          <p className="text-muted-foreground">Um vídeo rápido, com pessoas à frente e luz colorida, não dá um 3D exato. Para ficar igual à realidade:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Gravar <b>devagar</b>, 2 a 3 minutos por piso, sem pessoas à frente.</li>
            <li><b>Luz branca</b> ligada.</li>
            <li>Dar <b>uma volta completa</b> a cada divisão, com a câmara à altura do peito.</li>
            <li>Filmar cada equipamento de perto, uns segundos.</li>
            <li>Fazer <b>uma medida com fita métrica</b> (por exemplo, a largura de uma porta) e registá-la.</li>
            <li>Se houver um iPhone Pro (com LiDAR), usá-lo: mede ao centímetro.</li>
          </ul>
        </div>
      </details>
    </section>
  );
}
