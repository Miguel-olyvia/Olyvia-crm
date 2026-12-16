// BMG-Services (fase 5): o separador «Fotografias 360°» da ficha (vFotos do protótipo): as paragens do percurso (hall, garagem,
// cobertura…) com a fotografia 360° de cada uma e os pontos do espaço (ocorrências abertas e equipamentos), as «Fotografias do
// edifício» (normais) e as fachadas. O bucket `bmg-fotos` é privado: as imagens mostram-se por URL assinado. Carregar, substituir e
// apagar só com `permissoes.editar` do servidor (bmg.edificios.editar na dona); as subsidiárias veem, sem alterar.
// O visualizador 360° interativo (Pannellum no protótipo) não está na app: a fotografia equirretangular mostra-se plana.
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Campo } from "@/components/frota/campos";
import { espacosOrdenados } from "@/hooks/bmg/useEspacos";
import {
  useApagarFoto, useApagarParagem, useFotos, useGarantirParagens, useGuardarFoto, useGuardarParagem, useUrlsAssinados,
} from "@/hooks/bmg/useFotos";
import type { FichaEdificio } from "@/hooks/bmg/tipos";
import type { FotoNormal, LeituraFotos, Paragem } from "@/hooks/bmg/tiposF5";
import { Carregando, EmPreparacao, ErroLeitura, Seccao, Vazio, fData } from "../pecas";
import { DialogoAcao } from "../contratos/DialogoAcao";
import { useConfirmar } from "../edificio/Confirmar";
import { BotaoCarregar } from "./BotaoCarregar";
import { FacesFachada } from "./FacesFachada";
import "../documento.css";

const Camara360 = () => (
  <svg viewBox="0 0 88 88" aria-hidden="true"><circle cx="44" cy="44" r="40" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="6 6" /><rect x="34" y="18" width="20" height="52" rx="8" fill="currentColor" opacity=".18" stroke="currentColor" strokeWidth="3" /><circle cx="44" cy="32" r="6" fill="none" stroke="currentColor" strokeWidth="3" /><circle cx="44" cy="52" r="6" fill="none" stroke="currentColor" strokeWidth="3" /></svg>
);

export function SeparadorFotos({ ficha }: { ficha: FichaEdificio }) {
  const id = ficha.edificio.id;
  const { dados, carregando, emPreparacao, erro, recarregar } = useFotos(id);
  if (emPreparacao) return <EmPreparacao texto="As fotografias ainda não estão ligadas à base de dados desta empresa." />;
  if (erro) return <ErroLeitura erro={erro} aoTentar={() => recarregar()} />;
  if (carregando || !dados) return <Carregando texto="A carregar as fotografias…" />;
  return <CorpoFotos ficha={ficha} d={dados} />;
}

function CorpoFotos({ ficha, d }: { ficha: FichaEdificio; d: LeituraFotos }) {
  const editar = !!d.permissoes?.editar;
  const ps = d.paragens ?? [];
  const [sel, setSel] = useState<string | null>(null);
  const p = ps.find((x) => x.id === sel) ?? ps[0] ?? null;
  const [formParagem, setFormParagem] = useState<Partial<Paragem> | null>(null);
  const [formFoto, setFormFoto] = useState<FotoNormal | null>(null);
  const garantir = useGarantirParagens();
  const apagarParagem = useApagarParagem();
  const apagarFoto = useApagarFoto();
  const { confirmar, dialogo } = useConfirmar();
  const urls = useUrlsAssinados([p?.foto?.caminho, ...(d.fotos ?? []).map((f) => f.caminho)]);
  const base = { edificio: d.edificio_id, prefixo: d.prefixo };

  return (
    <div className="space-y-8" data-testid="bmg-sep-fotos">
      <div className="bmg-visita">
        <div className="grid content-start gap-2">
          <h2 className="text-base font-semibold">Paragens</h2>
          {ps.length ? (
            <ol className="grid gap-1.5">
              {ps.map((x, i) => (
                <li key={x.id}>
                  <button type="button" className="bmg-paragem" aria-pressed={x.id === p?.id} onClick={() => setSel(x.id)}>
                    <span className="num" aria-hidden="true">{i + 1}</span>
                    <span>{x.nome}<small>{x.foto?.caminho ? "Fotografia 360° carregada" : x.foto ? "Fotografia por carregar" : "Sem fotografia"}</small></span>
                  </button>
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-muted-foreground">Ainda sem paragens.</p>}
          {editar ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setFormParagem({})}><Plus className="h-4 w-4" aria-hidden="true" />Nova paragem</Button>
              {!ps.length ? <Button type="button" size="sm" variant="outline" disabled={garantir.isPending} onClick={() => garantir.mutate(d.edificio_id)}>Criar paragens base</Button> : null}
            </div>
          ) : null}
        </div>
        <div>
          {!p ? (
            <div className="bmg-vazio-360"><Camara360 /><h3 className="text-lg font-semibold">Sem paragens</h3><p>Crie uma paragem (hall, garagem, cobertura…) para lhe associar uma fotografia 360°.</p></div>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <h2 className="me-auto text-lg font-semibold">{p.nome}{p.espaco_nome ? <span className="ms-2 text-sm font-normal text-muted-foreground">{p.espaco_nome}</span> : null}</h2>
                {editar ? (
                  <>
                    <BotaoCarregar rotulo={p.foto?.caminho ? "Substituir foto 360°" : "Carregar foto 360°"} pedido={{ ...base, tipo: "360", paragem_id: p.id, espaco_id: p.espaco_id }} />
                    <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Alterar a paragem ${p.nome}`} onClick={() => setFormParagem(p)}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                    <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label={`Apagar a paragem ${p.nome}`}
                      onClick={() => confirmar({ titulo: `Apagar a paragem «${p.nome}»?`, texto: "A paragem e a sua fotografia 360° saem do edifício.", acao: "Apagar", aoConfirmar: () => apagarParagem.mutate(p.id) })}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </>
                ) : null}
              </div>
              {p.foto?.caminho && urls[p.foto.caminho] ? (
                <>
                  <img className="bmg-pano" src={urls[p.foto.caminho]} alt={`Fotografia 360° de ${p.nome}`} width={1600} height={800} />
                  <p className="mt-2 text-sm text-muted-foreground">Fotografia equirretangular (vista plana){p.foto.tirada_em ? ` · tirada a ${fData(p.foto.tirada_em)}` : ""}.</p>
                </>
              ) : p.foto?.caminho ? <Carregando texto="A abrir a fotografia…" /> : (
                <div className="bmg-vazio-360">
                  <Camara360 />
                  <h3 className="text-lg font-semibold">Ainda sem fotografia 360°</h3>
                  <p>Tira uma fotografia 360° (ex.: Insta360) e carrega-a aqui.</p>
                  <p className="text-sm text-muted-foreground">Formato equirretangular (2:1) em JPEG, PNG ou WebP, até 25 MB. As ocorrências e os equipamentos deste espaço aparecem como pontos.</p>
                  {!editar ? <p className="text-sm text-muted-foreground">Só quem pode editar este edifício consegue carregar fotografias.</p> : null}
                </div>
              )}
              {p.pontos?.length ? (
                <ul className="mt-3 flex flex-wrap gap-2" aria-label={`Pontos em ${p.nome}`}>
                  {p.pontos.map((x) => <li key={`${x.tipo}-${x.id}`} className="rounded-full border bg-card px-3 py-1 text-sm">{x.texto}</li>)}
                </ul>
              ) : null}
            </>
          )}
        </div>
      </div>

      <Seccao titulo="Fotografias do edifício" texto="Fotografias normais para o registo do estado do edifício"
        acoes={editar ? <BotaoCarregar rotulo="Adicionar fotografia" pedido={{ ...base, tipo: "normal" }} /> : null}>
        {d.fotos?.length ? (
          <div className="bmg-fotos">
            {d.fotos.map((f) => (
              <figure key={f.id}>
                {f.caminho && urls[f.caminho]
                  ? <img src={urls[f.caminho]} alt={f.legenda || "Fotografia do edifício"} width={400} height={300} loading="lazy" />
                  : <div className="sem">{f.marcador ? "Fotografia por carregar" : "A abrir…"}</div>}
                <figcaption>
                  <span>{f.legenda || "Sem legenda"}{f.tirada_em ? ` · ${fData(f.tirada_em)}` : ""}</span>
                  {editar ? (
                    <span className="flex">
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={`Alterar ${f.legenda || "fotografia"}`} onClick={() => setFormFoto(f)}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={`Apagar ${f.legenda || "fotografia"}`}
                        onClick={() => confirmar({ titulo: "Apagar a fotografia?", texto: "O ficheiro sai do armazenamento.", acao: "Apagar", aoConfirmar: () => apagarFoto.mutate(f.id) })}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </span>
                  ) : null}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : <Vazio titulo="Ainda não há fotografias normais deste edifício." texto={editar ? undefined : "Só quem pode editar consegue carregar."} />}
      </Seccao>

      <Seccao titulo="Fotografias das fachadas" texto="Para a maquete se parecer com o prédio verdadeiro">
        <FacesFachada d={d} />
      </Seccao>

      {formParagem ? <FormParagem ficha={ficha} inicial={formParagem} aoFechar={() => setFormParagem(null)} /> : null}
      {formFoto ? <FormFoto ficha={ficha} foto={formFoto} aoFechar={() => setFormFoto(null)} /> : null}
      {dialogo}
    </div>
  );
}

function FormParagem({ ficha, inicial, aoFechar }: { ficha: FichaEdificio; inicial: Partial<Paragem>; aoFechar: () => void }) {
  const guardar = useGuardarParagem();
  const [nome, setNome] = useState(inicial.nome ?? "");
  const [espaco, setEspaco] = useState(inicial.espaco_id ?? "");
  const [erro, setErro] = useState<string | undefined>();
  const espacos = espacosOrdenados(ficha.espacos ?? []);
  return (
    <DialogoAcao titulo={inicial.id ? "Alterar paragem" : "Nova paragem"} acao={inicial.id ? "Guardar" : "Criar paragem"} ocupado={guardar.isPending} aoFechar={aoFechar}
      aoConfirmar={() => {
        if (!nome.trim()) { setErro("Indique o nome."); throw new Error("validação"); }
        setErro(undefined);
        return guardar.mutateAsync(inicial.id ? { id: inicial.id, nome: nome.trim(), espaco_id: espaco || null } : { edificio_id: ficha.edificio.id, nome: nome.trim(), espaco_id: espaco || null });
      }}>
      <Campo rotulo="Nome" erro={erro} largo>{(a) => <Input {...a} maxLength={120} placeholder="Ex.: Entrada e hall" value={nome} onChange={(e) => setNome(e.target.value)} />}</Campo>
      <Campo rotulo="Espaço" largo>{(a) => <NativeSelect {...a} value={espaco} onValueChange={setEspaco} options={[{ value: "", label: "Sem espaço" }, ...espacos.map((s) => ({ value: s.id, label: s.nome }))]} />}</Campo>
    </DialogoAcao>
  );
}

function FormFoto({ ficha, foto, aoFechar }: { ficha: FichaEdificio; foto: FotoNormal; aoFechar: () => void }) {
  const guardar = useGuardarFoto();
  const [legenda, setLegenda] = useState(foto.legenda ?? "");
  const [data, setData] = useState(foto.tirada_em ?? "");
  const [espaco, setEspaco] = useState(foto.espaco_id ?? "");
  const espacos = espacosOrdenados(ficha.espacos ?? []);
  return (
    <DialogoAcao titulo="Alterar fotografia" acao="Guardar" ocupado={guardar.isPending} aoFechar={aoFechar}
      aoConfirmar={() => guardar.mutateAsync({ id: foto.id, legenda: legenda.trim() || null, tirada_em: data || null, espaco_id: espaco || null })}>
      <Campo rotulo="Legenda" largo>{(a) => <Input {...a} maxLength={300} value={legenda} onChange={(e) => setLegenda(e.target.value)} />}</Campo>
      <Campo rotulo="Tirada a">{(a) => <Input {...a} type="date" value={data} onChange={(e) => setData(e.target.value)} />}</Campo>
      <Campo rotulo="Espaço">{(a) => <NativeSelect {...a} value={espaco} onValueChange={setEspaco} options={[{ value: "", label: "Edifício" }, ...espacos.map((s) => ({ value: s.id, label: s.nome }))]} />}</Campo>
    </DialogoAcao>
  );
}

