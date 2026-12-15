// BMG-Services (fase 1): o formulário da ocorrência (criar e editar), num diálogo como os da Frota. Regras do contrato:
//  - criar: o edifício (escolhido aqui quando vem da página Ocorrências) e a empresa responsável (só as de orgs_criar_ocorrencia);
//  - o Responsável é uma pessoa ativa do RH da empresa da ocorrência (bmg_pessoas_resumo), por isso muda com a empresa;
//  - o equipamento é do mesmo edifício e da mesma empresa;
//  - editar não muda o edifício, a empresa nem o estado (o estado muda-se nos botões da ocorrência).
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Alerta, Campo } from "@/components/frota/campos";
import { useCarteira, useEdificio } from "@/hooks/bmg/useEdificios";
import { useCriarOcorrencia, useEditarOcorrencia, usePessoasResumo, type DadosOcorrencia } from "@/hooks/bmg/useOcorrencias";
import { espacosOrdenados } from "@/hooks/bmg/useEspacos";
import {
  ROTULO_ORIGEM, ROTULO_PRIORIDADE, ROTULO_TIPO_ESPACO, ROTULO_TIPO_OCORRENCIA, type OcorrenciaResumo, type OrigemOcorrencia, type Prioridade,
  type TipoOcorrencia,
} from "@/hooks/bmg/tipos";
import { SO_LEITURA, soLeitura as soLeituraOc } from "./regras";

interface Props {
  /** Editar esta ocorrência; sem ela, cria. */
  ocorrencia?: OcorrenciaResumo | null;
  /** O edifício (na ficha); sem ele escolhe-se aqui. */
  edificioId?: string | null;
  /** Espaço já escolhido (ex. a partir da maquete). */
  espacoId?: string | null;
  aoFechar: () => void;
  aoGravar?: (id: string) => void;
}

const opcoes = <K extends string>(r: Record<K, string>) => (Object.entries(r) as [K, string][]).map(([value, label]) => ({ value, label }));

export function FormOcorrencia({ ocorrencia, edificioId, espacoId, aoFechar, aoGravar }: Props) {
  const editar = !!ocorrencia;
  const [edificio, setEdificio] = useState<string>(ocorrencia?.edificio_id ?? edificioId ?? "");
  const carteira = useCarteira();
  const { ficha, carregando } = useEdificio(edificio || null);
  const [f, setF] = useState(() => ({
    organization_id: ocorrencia?.organization_id ?? "",
    titulo: ocorrencia?.titulo ?? "",
    descricao: ocorrencia?.descricao ?? "",
    tipo: (ocorrencia?.tipo ?? "pedido") as TipoOcorrencia,
    prioridade: (ocorrencia?.prioridade ?? "media") as Prioridade,
    origem: (ocorrencia?.origem ?? "equipa") as OrigemOcorrencia,
    espaco_id: ocorrencia?.espaco_id ?? espacoId ?? "",
    equipamento_id: ocorrencia?.equipamento_id ?? "",
    responsavel_pessoa_id: ocorrencia?.responsavel_pessoa_id ?? "",
    sla_horas: ocorrencia?.sla_horas != null ? String(ocorrencia.sla_horas) : "",
    fora_contrato: ocorrencia?.fora_contrato ?? false,
    orcamento_extra: ocorrencia?.orcamento_extra ? String(ocorrencia.orcamento_extra) : "",
  }));
  const [erros, setErros] = useState<Record<string, string>>({});
  const mudar = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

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
  const aGravar = criar.isPending || guardar.isPending;
  const soLeitura = editar && !ocorrencia!.pode_editar;

  const validar = (): boolean => {
    const e: Record<string, string> = {};
    if (!edificio) e.edificio = "Escolha o edifício.";
    if (!editar && !f.organization_id) e.organization_id = "Escolha a empresa responsável.";
    if (!f.titulo.trim()) e.titulo = "O título é obrigatório.";
    else if (f.titulo.trim().length > 200) e.titulo = "No máximo 200 caracteres.";
    const sla = f.sla_horas.trim() ? Number(f.sla_horas) : null;
    if (sla !== null && (!Number.isInteger(sla) || sla < 1 || sla > 720)) e.sla_horas = "Entre 1 e 720 horas.";
    const extra = f.orcamento_extra.trim() ? Number(f.orcamento_extra.replace(",", ".")) : null;
    if (extra !== null && (!Number.isFinite(extra) || extra < 0)) e.orcamento_extra = "Um valor igual ou maior que zero.";
    setErros(e);
    return Object.keys(e).length === 0;
  };

  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    if (soLeitura || !validar()) return;
    const dados: DadosOcorrencia = {
      titulo: f.titulo.trim(), descricao: f.descricao.trim() || null, tipo: f.tipo, prioridade: f.prioridade, origem: f.origem,
      espaco_id: f.espaco_id || null, equipamento_id: f.equipamento_id || null, responsavel_pessoa_id: f.responsavel_pessoa_id || null,
      sla_horas: f.sla_horas.trim() ? Number(f.sla_horas) : null, fora_contrato: f.fora_contrato,
      orcamento_extra: f.orcamento_extra.trim() ? Number(f.orcamento_extra.replace(",", ".")) : 0,
    };
    try {
      if (editar) {
        await guardar.mutateAsync({ id: ocorrencia!.id, dados });
        aoGravar?.(ocorrencia!.id);
      } else {
        const id = await criar.mutateAsync({ ...dados, edificio_id: edificio, organization_id: f.organization_id });
        aoGravar?.(id);
      }
      aoFechar();
    } catch { /* o toast já disse porquê; o formulário fica aberto */ }
  };

  const semPodeCriar = !editar && !!ficha && empresas.length === 0;

  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submeter} noValidate>
          <DialogHeader>
            <DialogTitle>{editar ? `Ocorrência ${ocorrencia!.numero ?? ""}`.trim() : "Nova ocorrência"}</DialogTitle>
            <DialogDescription>
              {editar ? `${ocorrencia!.edificio_nome ?? ""} · ${ocorrencia!.empresa ?? ""}` : "Registe o que se passa, onde e quem trata. O prazo de resposta (SLA) conta desde o registo."}
            </DialogDescription>
          </DialogHeader>
          <div className="my-4 grid gap-4 sm:grid-cols-2">
            {soLeitura ? (
              <div className="sm:col-span-2"><Alerta tom="info" icone={Lock}>
                {soLeituraOc(ocorrencia!) ? `${SO_LEITURA} Pode consultar, mas não gravar.` : "Os dados da ocorrência são do responsável. A execução (iniciar, concluir, material e notas) faz-se na ficha da ocorrência."}
              </Alerta></div>
            ) : null}
            {!editar && !edificioId ? (
              <Campo rotulo="Edifício" erro={erros.edificio} largo>
                {(p) => (
                  <NativeSelect {...p} value={edificio} onValueChange={(v) => { setEdificio(v); mudar("organization_id", ""); mudar("espaco_id", ""); mudar("equipamento_id", ""); }}
                    placeholder={carteira.carregando ? "A carregar…" : "Escolha o edifício"}
                    options={carteira.edificios.map((b) => ({ value: b.id, label: b.nome }))} />
                )}
              </Campo>
            ) : null}
            {!editar ? (
              <Campo rotulo="Empresa responsável" erro={erros.organization_id} ajuda="A empresa que executa. O responsável é uma pessoa dessa empresa.">
                {(p) => (
                  <NativeSelect {...p} value={f.organization_id} disabled={!ficha}
                    onValueChange={(v) => { mudar("organization_id", v); mudar("responsavel_pessoa_id", ""); mudar("equipamento_id", ""); }}
                    placeholder={carregando ? "A carregar…" : "Escolha a empresa"} options={empresas} />
                )}
              </Campo>
            ) : null}
            {semPodeCriar ? <div className="sm:col-span-2"><Alerta tom="warn" icone={Lock}>Sem permissão para abrir ocorrências neste edifício.</Alerta></div> : null}
            <Campo rotulo="Título" erro={erros.titulo} largo>
              {(p) => <Input {...p} value={f.titulo} maxLength={200} disabled={soLeitura} onChange={(e) => mudar("titulo", e.target.value)} />}
            </Campo>
            <Campo rotulo="Descrição" largo>
              {(p) => <Textarea {...p} rows={3} maxLength={4000} value={f.descricao} disabled={soLeitura} onChange={(e) => mudar("descricao", e.target.value)} />}
            </Campo>
            <Campo rotulo="Tipo" ajuda={f.tipo === "corretiva" ? "Uma corretiva só arranca com a estimativa de custo aprovada pelo cliente." : undefined}>
              {(p) => <NativeSelect {...p} value={f.tipo} disabled={soLeitura} onValueChange={(v) => mudar("tipo", v as TipoOcorrencia)} options={opcoes(ROTULO_TIPO_OCORRENCIA)} />}
            </Campo>
            <Campo rotulo="Prioridade">
              {(p) => <NativeSelect {...p} value={f.prioridade} disabled={soLeitura} onValueChange={(v) => mudar("prioridade", v as Prioridade)} options={opcoes(ROTULO_PRIORIDADE)} />}
            </Campo>
            <Campo rotulo="Espaço">
              {(p) => (
                <NativeSelect {...p} value={f.espaco_id} disabled={soLeitura || !ficha} onValueChange={(v) => mudar("espaco_id", v)} placeholder="Sem espaço"
                  options={[{ value: "", label: "Sem espaço" }, ...espacos.map((s) => ({ value: s.id, label: `${s.nome} · ${ROTULO_TIPO_ESPACO[s.tipo] ?? s.tipo}` }))]} />
              )}
            </Campo>
            <Campo rotulo="Equipamento">
              {(p) => (
                <NativeSelect {...p} value={f.equipamento_id} disabled={soLeitura || !ficha || !f.organization_id} onValueChange={(v) => mudar("equipamento_id", v)} placeholder="Nenhum"
                  options={[{ value: "", label: "Nenhum" }, ...equipamentos.map((q) => ({ value: q.id, label: q.nome }))]} />
              )}
            </Campo>
            <Campo rotulo="Responsável" ajuda={f.organization_id ? "Pessoas ativas do RH da empresa responsável." : "Escolha primeiro a empresa."}>
              {(p) => (
                <NativeSelect {...p} value={f.responsavel_pessoa_id} disabled={soLeitura || !f.organization_id} onValueChange={(v) => mudar("responsavel_pessoa_id", v)}
                  placeholder={aCarregarPessoas ? "A carregar…" : "Por atribuir"}
                  options={[{ value: "", label: "Por atribuir" }, ...pessoas.map((x) => ({ value: x.id, label: x.cargo ? `${x.nome} · ${x.cargo}` : x.nome }))]} />
              )}
            </Campo>
            <Campo rotulo="Origem">
              {(p) => <NativeSelect {...p} value={f.origem} disabled={soLeitura} onValueChange={(v) => mudar("origem", v as OrigemOcorrencia)} options={opcoes(ROTULO_ORIGEM)} />}
            </Campo>
            <Campo rotulo="SLA (horas)" erro={erros.sla_horas} ajuda="Prazo de resposta. Vazio = sem SLA.">
              {(p) => <Input {...p} type="number" min={1} max={720} inputMode="numeric" value={f.sla_horas} disabled={soLeitura} onChange={(e) => mudar("sla_horas", e.target.value)} />}
            </Campo>
            <div className="flex items-center gap-2 self-end pb-2">
              <Checkbox id="oc-fora-contrato" checked={f.fora_contrato} disabled={soLeitura} onCheckedChange={(v) => mudar("fora_contrato", v === true)} />
              <label htmlFor="oc-fora-contrato" className="text-sm">Fora do contrato (extra a faturar)</label>
            </div>
            {f.fora_contrato ? (
              <Campo rotulo="Orçamento do extra (€)" erro={erros.orcamento_extra} ajuda="Numa corretiva aprovada, fica com o valor da estimativa se estiver a zero.">
                {(p) => <Input {...p} inputMode="decimal" value={f.orcamento_extra} disabled={soLeitura} onChange={(e) => mudar("orcamento_extra", e.target.value)} />}
              </Campo>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar}>{soLeitura ? "Fechar" : "Cancelar"}</Button>
            {!soLeitura ? <Button type="submit" disabled={aGravar || semPodeCriar}>{aGravar ? "A gravar…" : editar ? "Guardar" : "Registar ocorrência"}</Button> : null}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
