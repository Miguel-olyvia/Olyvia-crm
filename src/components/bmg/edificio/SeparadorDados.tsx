// BMG-Services (fase 1): o separador Dados da ficha: os dados do edifício (alterar só a dona, permissoes.editar_edificio) e as
// empresas ligadas com o papel, «desde» e «até» (ligar/desligar só a dona, permissoes.gerir_empresas). Ligar escolhe entre as
// empresas do utilizador; o servidor confirma que o papel condiz com a empresa (BMG007) e que tem o módulo ligado. Por fim, os Espaços
// com os «registos ligados» (no protótipo vivem dentro de Dados).
import { useState, type FormEvent } from "react";
import { Link2, Pencil, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/frota/campos";
import { DocInfoGrid } from "@/components/inventory/DocumentSheet";
import { useCompany } from "@/contexts/CompanyContext";
import { COBERTURAS, ESTILOS } from "@/components/bmg/maquete/geometria";
import { useDesligarEmpresa, useGuardarEdificio, useLigarEmpresa } from "@/hooks/bmg/useEdificios";
import { usePessoasResumo } from "@/hooks/bmg/useOcorrencias";
import { ROTULO_ESTADO_EDIFICIO, ROTULO_PAPEL, type EstadoEdificio, type FichaEdificio, type Nivel, type PapelEmpresa } from "@/hooks/bmg/tipos";
import { ChipEmpresa, ChipServico, Seccao, Selo, Tabela, fData } from "../pecas";
import { useConfirmar } from "./Confirmar";
import { SeparadorEspacos } from "./SeparadorEspacos";

export function SeparadorDados({ ficha, aoVerNaMaquete }: { ficha: FichaEdificio; aoVerNaMaquete: (espaco: string) => void }) {
  const b = ficha.edificio;
  const mq = b.maquete;
  const [editar, setEditar] = useState(false);
  const [ligar, setLigar] = useState(false);
  const desligar = useDesligarEmpresa();
  const { confirmar, dialogo } = useConfirmar();
  return (
    <div className="space-y-8">
      <Seccao titulo="Dados do edifício" texto="Pisos, caves, frações, dimensões e estilo redesenham a maquete e o corte."
        acoes={ficha.permissoes?.editar_edificio ? <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setEditar(true)}><Pencil className="h-4 w-4" aria-hidden="true" />Alterar</Button> : null}>
        <DocInfoGrid className="my-0" items={[
          { label: "Morada", value: b.morada ?? "—" },
          { label: "Zona", value: b.zona ?? "—" },
          { label: "Tipo", value: b.tipo ?? "—" },
          { label: "Nível", value: b.nivel ?? "—" },
          { label: "Estado", value: b.estado ? ROTULO_ESTADO_EDIFICIO[b.estado] : "—" },
          { label: "Serviços", value: b.servicos?.length ? <span className="flex flex-wrap gap-1">{b.servicos.map((s) => <ChipServico key={s} s={s} />)}</span> : "—" },
          { label: "Administração", value: b.admin_nome ?? "—" },
          { label: "Contacto", value: [b.contacto_nome, b.telefone].filter(Boolean).join(" · ") || "—" },
          { label: "Gestor de cliente", value: b.gestor_nome ?? "—" },
          { label: "Construção", value: mq ? `${mq.pisos ?? 0} pisos · ${mq.caves ?? 0} caves · ${mq.fracoes_por_piso ?? 1} frações/piso${mq.ano ? ` · ${mq.ano}` : ""}` : "—" },
          b.notas ? { label: "Notas", value: <span className="whitespace-pre-line">{b.notas}</span>, wide: true } : null,
        ]} />
      </Seccao>
      <Seccao titulo="Empresas no edifício" texto="A BMGest é a dona e gere o edifício; a BM24 faz a manutenção e a BMClean a limpeza."
        acoes={ficha.permissoes?.gerir_empresas ? <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setLigar(true)}><Link2 className="h-4 w-4" aria-hidden="true" />Ligar empresa</Button> : null}>
        <Tabela>
          <Table>
            <TableHeader><TableRow><TableHead>Empresa</TableHead><TableHead>Papel</TableHead><TableHead>Desde</TableHead><TableHead>Até</TableHead><TableHead><span className="sr-only">Ações</span></TableHead></TableRow></TableHeader>
            <TableBody>
              {(ficha.empresas ?? []).map((e) => (
                <TableRow key={e.org_id}>
                  <TableCell><ChipEmpresa nome={e.nome_curto} /></TableCell>
                  <TableCell>{ROTULO_PAPEL[e.papel] ?? e.papel}</TableCell>
                  <TableCell>{fData(e.desde)}</TableCell>
                  <TableCell>{e.ativa === false ? <Selo tom="neutral">Desligada · {fData(e.ate)}</Selo> : fData(e.ate)}</TableCell>
                  <TableCell className="text-right">
                    {ficha.permissoes?.gerir_empresas && e.papel !== "gestor" && e.ativa !== false ? (
                      <Button type="button" size="sm" variant="ghost" className="gap-1.5"
                        onClick={() => confirmar({
                          titulo: `Desligar a ${e.nome_curto}?`,
                          texto: "Se a empresa já tem registos no edifício, a ligação fica inativa a partir de hoje e os registos continuam visíveis. Sem registos, a ligação é apagada.",
                          acao: "Desligar", aoConfirmar: () => desligar.mutate({ edificio: b.id, org: e.org_id }),
                        })}>
                        <Unlink className="h-4 w-4" aria-hidden="true" />Desligar
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Tabela>
      </Seccao>
      <SeparadorEspacos ficha={ficha} aoVerNaMaquete={aoVerNaMaquete} />
      {editar ? <FormDados ficha={ficha} aoFechar={() => setEditar(false)} /> : null}
      {ligar ? <LigarEmpresa ficha={ficha} aoFechar={() => setLigar(false)} /> : null}
      {dialogo}
    </div>
  );
}

type PapelLigar = Exclude<PapelEmpresa, "gestor">;

function LigarEmpresa({ ficha, aoFechar }: { ficha: FichaEdificio; aoFechar: () => void }) {
  const { companies } = useCompany();
  const ligadas = new Set((ficha.empresas ?? []).filter((e) => e.ativa !== false).map((e) => e.org_id));
  const opcoes = companies.filter((c) => !ligadas.has(c.id)).map((c) => ({ value: c.id, label: c.name }));
  const [org, setOrg] = useState("");
  const [papel, setPapel] = useState<PapelLigar>("manutencao");
  const [erro, setErro] = useState("");
  const ligar = useLigarEmpresa();
  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!org) { setErro("Escolha a empresa."); return; }
    try { await ligar.mutateAsync({ edificio: ficha.edificio.id, org, papel }); aoFechar(); } catch { /* toast */ }
  };
  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submeter} noValidate>
          <DialogHeader><DialogTitle>Ligar empresa</DialogTitle><DialogDescription>A empresa passa a ver o edifício na carteira e a tratar as suas ocorrências.</DialogDescription></DialogHeader>
          <div className="my-4 grid gap-4">
            <Campo rotulo="Empresa" erro={erro}>{(p) => <NativeSelect {...p} value={org} onValueChange={setOrg} placeholder={opcoes.length ? "Escolha a empresa" : "Sem empresas por ligar"} options={opcoes} />}</Campo>
            <Campo rotulo="Papel" ajuda="Manutenção = BM24; Limpeza = BMClean; Concierge = BMConcierge. O papel tem de condizer com a empresa.">
              {(p) => <NativeSelect {...p} value={papel} onValueChange={(v) => setPapel(v as PapelLigar)} options={[{ value: "manutencao", label: "Manutenção" }, { value: "limpeza", label: "Limpeza" }, { value: "concierge", label: "Concierge" }]} />}
            </Campo>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
            <Button type="submit" disabled={ligar.isPending || !opcoes.length}>{ligar.isPending ? "A ligar…" : "Ligar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const NIVEIS = ["Standard", "Premium", "Luxury"];
const num = (v: number | null | undefined) => (v == null ? "" : String(v));

function FormDados({ ficha, aoFechar }: { ficha: FichaEdificio; aoFechar: () => void }) {
  const b = ficha.edificio;
  const mq = b.maquete;
  const [f, setF] = useState({
    nome: b.nome, morada: b.morada ?? "", zona: b.zona ?? "", tipo: b.tipo ?? "", nivel: b.nivel ?? "Standard", estado: (b.estado ?? "ativo") as EstadoEdificio,
    concierge: !!b.concierge, admin_nome: b.admin_nome ?? "", contacto_nome: b.contacto_nome ?? "", telefone: b.telefone ?? "", gestor_pessoa_id: b.gestor_pessoa_id ?? "",
    notas: b.notas ?? "", foto_url: b.foto_url ?? "", lat: num(b.lat), lng: num(b.lng),
    pisos: num(mq?.pisos ?? 5), caves: num(mq?.caves ?? 0), fracoes: num(mq?.fracoes_por_piso ?? 2), ano: num(mq?.ano), estilo: mq?.estilo ?? "pombalino",
    cobertura: mq?.cobertura ?? "plana", cor: mq?.cor ?? "#f1d3a8", largura: num(mq?.largura), profundidade: num(mq?.profundidade), altura_piso: num(mq?.altura_piso),
  });
  const [erros, setErros] = useState<Record<string, string>>({});
  const { pessoas } = usePessoasResumo(b.organization_id);
  const guardar = useGuardarEdificio();
  const m = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const opc = (v: string) => (v.trim() ? Number(v.replace(",", ".")) : null);
  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    const e: Record<string, string> = {};
    const faixa = (k: keyof typeof f, a: number, z: number, inteiro: boolean, obrig = false) => {
      const v = opc(String(f[k]));
      if (v === null) { if (obrig) e[k] = "Obrigatório."; return; }
      if (!Number.isFinite(v) || v < a || v > z || (inteiro && !Number.isInteger(v))) e[k] = `Entre ${a} e ${z}.`;
    };
    if (!f.nome.trim()) e.nome = "O nome é obrigatório.";
    faixa("pisos", 0, 40, true, true); faixa("caves", 0, 6, true, true); faixa("fracoes", 1, 8, true, true); faixa("ano", 1700, 2100, true);
    faixa("largura", 8, 80, false); faixa("profundidade", 9, 60, false); faixa("altura_piso", 2.5, 5, false); faixa("lat", -90, 90, false); faixa("lng", -180, 180, false);
    setErros(e);
    if (Object.keys(e).length) return;
    try {
      await guardar.mutateAsync({
        id: b.id, nome: f.nome.trim(), morada: f.morada.trim(), zona: f.zona.trim() || null, tipo: f.tipo.trim() || null, nivel: f.nivel, estado: f.estado,
        concierge: f.concierge, admin_nome: f.admin_nome.trim() || null, contacto_nome: f.contacto_nome.trim() || null, telefone: f.telefone.trim() || null,
        gestor_pessoa_id: f.gestor_pessoa_id || null, notas: f.notas.trim() || null, foto_url: f.foto_url.trim() || null, lat: opc(f.lat), lng: opc(f.lng),
        pisos: Number(f.pisos), caves: Number(f.caves), fracoes_por_piso: Number(f.fracoes), ano: opc(f.ano), estilo: f.estilo, cobertura: f.cobertura, cor: f.cor,
        largura: opc(f.largura), profundidade: opc(f.profundidade), altura_piso: opc(f.altura_piso),
      });
      aoFechar();
    } catch { /* toast */ }
  };
  const texto = (k: keyof typeof f, rotulo: string, extra: { largo?: boolean; tipo?: string; ajuda?: string } = {}) => (
    <Campo rotulo={rotulo} erro={erros[k]} largo={extra.largo} ajuda={extra.ajuda}>
      {(p) => <Input {...p} type={extra.tipo ?? "text"} value={String(f[k])} onChange={(e) => m(k, e.target.value as never)} />}
    </Campo>
  );
  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <form onSubmit={submeter} noValidate>
          <DialogHeader><DialogTitle>Alterar o edifício</DialogTitle><DialogDescription>Mudar pisos ou caves acrescenta os espaços em falta; nunca apaga nenhum.</DialogDescription></DialogHeader>
          <div className="my-4 grid gap-4 sm:grid-cols-2">
            {texto("nome", "Nome", { largo: true })}
            {texto("morada", "Morada", { largo: true })}
            {texto("zona", "Zona")}
            {texto("tipo", "Tipo")}
            <Campo rotulo="Nível">{(p) => <NativeSelect {...p} value={f.nivel} onValueChange={(v) => m("nivel", v as Nivel)} options={NIVEIS.map((v) => ({ value: v, label: v }))} />}</Campo>
            <Campo rotulo="Estado">{(p) => <NativeSelect {...p} value={f.estado} onValueChange={(v) => m("estado", v as EstadoEdificio)} options={(Object.entries(ROTULO_ESTADO_EDIFICIO) as [EstadoEdificio, string][]).map(([value, label]) => ({ value, label }))} />}</Campo>
            {texto("admin_nome", "Administração do condomínio")}
            {texto("contacto_nome", "Contacto")}
            {texto("telefone", "Telefone", { tipo: "tel" })}
            <Campo rotulo="Gestor de cliente" ajuda="Pessoa ativa do RH da BMGest.">{(p) => <NativeSelect {...p} value={f.gestor_pessoa_id} onValueChange={(v) => m("gestor_pessoa_id", v)} placeholder="Nenhum" options={[{ value: "", label: "Nenhum" }, ...pessoas.map((x) => ({ value: x.id, label: x.nome }))]} />}</Campo>
            <div className="flex items-center gap-2 self-end pb-2">
              <Checkbox id="ed-concierge" checked={f.concierge} onCheckedChange={(v) => m("concierge", v === true)} />
              <label htmlFor="ed-concierge" className="text-sm">Com portaria (BMConcierge)</label>
            </div>
            {texto("foto_url", "Fotografia (endereço)", { largo: true, ajuda: "Sem fotografia, o cartão mostra a fachada da maquete." })}
            {texto("lat", "Latitude", { ajuda: "Para o sol da maquete." })}
            {texto("lng", "Longitude")}
            {texto("pisos", "Pisos", { tipo: "number" })}
            {texto("caves", "Caves", { tipo: "number" })}
            {texto("fracoes", "Frações por piso", { tipo: "number" })}
            {texto("ano", "Ano de construção", { tipo: "number" })}
            <Campo rotulo="Estilo da fachada">{(p) => <NativeSelect {...p} value={f.estilo} onValueChange={(v) => m("estilo", v)} options={ESTILOS.map((s) => ({ value: s.v, label: s.l }))} />}</Campo>
            <Campo rotulo="Cobertura">{(p) => <NativeSelect {...p} value={f.cobertura} onValueChange={(v) => m("cobertura", v)} options={COBERTURAS.map((s) => ({ value: s.v, label: s.l }))} />}</Campo>
            <Campo rotulo="Cor da fachada">{(p) => <Input {...p} type="color" className="h-10 w-20 p-1" value={f.cor} onChange={(e) => m("cor", e.target.value)} />}</Campo>
            {texto("largura", "Largura (m)", { ajuda: "8 a 80. Vazio = pelas frações." })}
            {texto("profundidade", "Profundidade (m)")}
            {texto("altura_piso", "Altura de cada piso (m)")}
            <Campo rotulo="Notas" largo>{(p) => <Textarea {...p} rows={3} value={f.notas} onChange={(e) => m("notas", e.target.value)} />}</Campo>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar}>Cancelar</Button>
            <Button type="submit" disabled={guardar.isPending}>{guardar.isPending ? "A gravar…" : "Guardar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
