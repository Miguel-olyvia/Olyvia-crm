// BMG-Services (fase 3): «Novo contrato» e «Editar contrato» (bmg_guardar_contrato). Um contrato por serviço e edifício: escolhe-se
// o edifício, o serviço e a empresa que presta, escolhida entre as empresas LIGADAS ao edifício (dados de bmg_ler_carteira, nunca
// uma lista fixa: o concierge pode ser da BMConcierge). O papel da empresa só pré-seleciona; o servidor valida o par (BMG007). Ao editar, a
// empresa, o edifício e o serviço não mudam, e só se enviam os campos alterados (o servidor recusa os outros). Num contrato em
// vigor que já tem avenças, o valor e as datas ficam fechados: mudam pela atualização anual e pela renovação (BMG032).
import { useMemo, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Alerta, Campo } from "@/components/frota/campos";
import { Info } from "lucide-react";
import { useCarteira } from "@/hooks/bmg/useEdificios";
import { useGuardarContrato, type DadosContrato } from "@/hooks/bmg/useContratos";
import type { DetalheContrato, ServicoCodigo } from "@/hooks/bmg/tiposF3";
import { DialogoAcao } from "./DialogoAcao";
import { PAPEL_SUGERIDO, ROTULO_CONSUMIVEIS, ROTULO_INDICE, ROTULO_PERIODICIDADE, ROTULO_SERVICO, hojeIso, somarMeses } from "./regrasContratos";

const SERVICOS = (Object.keys(ROTULO_SERVICO) as ServicoCodigo[]).map((s) => ({ value: s, label: `${s} · ${ROTULO_SERVICO[s]}` }));
const opcoes = <K extends string>(r: Record<K, string>) => (Object.keys(r) as K[]).map((k) => ({ value: k, label: r[k] }));

type Form = {
  edificio_id: string; empresa_org: string; servico_codigo: ServicoCodigo; servico_nome: string; valor: string; periodicidade: string; inicio: string; duracao: string;
  renovacao_automatica: boolean; aviso: string; sla_urgente: string; sla_normal: string; consumiveis: string; indice: string; pct: string;
  notas: string; estado: "proposta" | "ativo";
};

const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));

export function FormContrato({ contrato, aoFechar, aoCriar }: { contrato?: DetalheContrato | null; aoFechar: () => void; aoCriar?: (id: string) => void }) {
  const novo = !contrato;
  const carteira = useCarteira();
  const guardar = useGuardarContrato();
  const inicial: Form = useMemo(() => ({
    edificio_id: contrato?.edificio_id ?? "", empresa_org: contrato?.organization_id ?? "", servico_codigo: contrato?.servico_codigo ?? "S1", servico_nome: contrato?.servico_nome ?? "",
    valor: contrato ? String(contrato.valor_mensal_inicial) : "", periodicidade: contrato?.periodicidade ?? "mensal",
    inicio: contrato?.inicio ?? hojeIso(), duracao: String(contrato?.duracao_meses ?? 12),
    renovacao_automatica: contrato?.renovacao_automatica ?? true, aviso: String(contrato?.aviso_denuncia_dias ?? 60),
    sla_urgente: contrato?.sla_urgente_h != null ? String(contrato.sla_urgente_h) : "", sla_normal: contrato?.sla_normal_h != null ? String(contrato.sla_normal_h) : "",
    consumiveis: contrato?.consumiveis_modo ?? "incluido", indice: contrato?.atualizacao_indice ?? "ipc_ine",
    pct: contrato?.atualizacao_pct_prevista != null ? String(contrato.atualizacao_pct_prevista) : "", notas: contrato?.notas ?? "", estado: "proposta",
  }), [contrato]);
  const [f, setF] = useState<Form>(inicial);
  const [erros, setErros] = useState<Record<string, string>>({});
  const m = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  /** Em vigor e já com avenças: valor e datas só pela atualização anual e pela renovação. */
  const fechado = !!contrato && contrato.estado !== "proposta" && (contrato.avencas ?? []).some((a) => a.estado !== "anulada");
  const edificio = carteira.edificios.find((e) => e.id === f.edificio_id) ?? null;
  /** As empresas ligadas ao edifício (ativas), sem repetidas: é daqui que sai quem presta o serviço. */
  const empresas = useMemo(() => {
    const vistas = new Set<string>();
    return (edificio?.empresas ?? []).filter((e) => e.ativa !== false && !vistas.has(e.org_id) && !!vistas.add(e.org_id));
  }, [edificio]);
  const empresa = novo ? empresas.find((e) => e.org_id === f.empresa_org) ?? null : null;
  /** Ao mudar o edifício ou o serviço: pré-seleciona a empresa cujo papel costuma prestar esse serviço (se houver só uma). */
  const sugerir = (edificioId: string, cod: ServicoCodigo) => {
    const ed = carteira.edificios.find((e) => e.id === edificioId);
    const l = (ed?.empresas ?? []).filter((e) => e.ativa !== false && String(e.papel) === PAPEL_SUGERIDO[cod]);
    return l.length === 1 ? l[0]!.org_id : "";
  };
  const edificios = useMemo(() => [...carteira.edificios].sort((a, b) => a.nome.localeCompare(b.nome, "pt-PT")).map((e) => ({ value: e.id, label: e.nome })), [carteira.edificios]);

  const confirmar = async () => {
    const e: Record<string, string> = {};
    const valor = num(f.valor), dur = num(f.duracao), aviso = num(f.aviso), su = num(f.sla_urgente), sn = num(f.sla_normal), pct = num(f.pct);
    if (novo && !f.edificio_id) e.edificio = "Escolha o edifício.";
    if (novo && f.edificio_id && !empresa) e.empresa = empresas.length ? "Escolha a empresa que presta o serviço." : "Este edifício não tem empresas ligadas.";
    if (valor == null || !Number.isFinite(valor) || valor < 0) e.valor = "Indique o valor mensal (0 ou mais).";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.inicio)) e.inicio = "Indique a data de início.";
    if (dur == null || !Number.isInteger(dur) || dur < 1 || dur > 60) e.duracao = "Entre 1 e 60 meses.";
    if (aviso == null || !Number.isInteger(aviso) || aviso < 60 || aviso > 365) e.aviso = "Entre 60 e 365 dias.";
    for (const [k, v] of [["sla_urgente", su], ["sla_normal", sn]] as const) if (v != null && (!Number.isInteger(v) || v < 1 || v > 720)) e[k] = "Entre 1 e 720 horas.";
    if (pct != null && (!Number.isFinite(pct) || pct < 0 || pct > 20)) e.pct = "Entre 0 e 20 %.";
    setErros(e);
    if (Object.keys(e).length) throw new Error("validação");

    const todos: DadosContrato = {
      servico_nome: f.servico_nome.trim() || ROTULO_SERVICO[f.servico_codigo], valor_mensal_inicial: valor!, periodicidade: f.periodicidade as DadosContrato["periodicidade"],
      inicio: f.inicio, duracao_meses: dur!, renovacao_automatica: f.renovacao_automatica, aviso_denuncia_dias: aviso!, sla_urgente_h: su, sla_normal_h: sn,
      consumiveis_modo: f.consumiveis as DadosContrato["consumiveis_modo"], atualizacao_indice: f.indice as DadosContrato["atualizacao_indice"],
      atualizacao_pct_prevista: pct, notas: f.notas.trim() || null,
    };
    if (novo) {
      const id = await guardar.mutateAsync({ ...todos, edificio_id: f.edificio_id, organization_id: empresa!.org_id, servico_codigo: f.servico_codigo, estado: f.estado });
      if (id) aoCriar?.(id);
      return;
    }
    // só o que mudou (a presença de uma chave conta para o servidor)
    const antes: DadosContrato = {
      servico_nome: contrato.servico_nome, valor_mensal_inicial: Number(contrato.valor_mensal_inicial), periodicidade: contrato.periodicidade,
      inicio: contrato.inicio, duracao_meses: contrato.duracao_meses, renovacao_automatica: contrato.renovacao_automatica,
      aviso_denuncia_dias: contrato.aviso_denuncia_dias, sla_urgente_h: contrato.sla_urgente_h, sla_normal_h: contrato.sla_normal_h,
      consumiveis_modo: contrato.consumiveis_modo, atualizacao_indice: contrato.atualizacao_indice,
      atualizacao_pct_prevista: contrato.atualizacao_pct_prevista == null ? null : Number(contrato.atualizacao_pct_prevista), notas: contrato.notas ?? null,
    };
    const mudou = Object.fromEntries(Object.entries(todos).filter(([k, v]) => antes[k as keyof DadosContrato] !== v)) as DadosContrato;
    if (!Object.keys(mudou).length) return;
    await guardar.mutateAsync({ id: contrato.id, ...mudou });
  };

  const renovacaoPrevista = /^\d{4}-\d{2}-\d{2}$/.test(f.inicio) && Number(f.duracao) > 0 ? somarMeses(f.inicio, Number(f.duracao)) : "";

  return (
    <DialogoAcao largo titulo={novo ? "Novo contrato" : `Editar ${contrato.numero}`}
      descricao={novo
        ? "Um contrato por serviço e por edifício. Nasce como proposta (ativa-se quando o cliente assina) ou já ativo."
        : "A empresa, o edifício e o serviço não mudam: para isso termina-se este contrato e cria-se outro."}
      acao={novo ? "Criar contrato" : "Guardar"} ocupado={guardar.isPending} aoFechar={aoFechar} aoConfirmar={confirmar}>
      {novo ? (
        <>
          <Campo rotulo="Edifício" erro={erros.edificio}>
            {(p) => <NativeSelect {...p} value={f.edificio_id} onValueChange={(v) => setF((x) => ({ ...x, edificio_id: v, empresa_org: sugerir(v, x.servico_codigo) }))} options={edificios}
              placeholder={carteira.carregando ? "A carregar…" : "Escolha o edifício"} />}
          </Campo>
          <Campo rotulo="Serviço">
            {(p) => <NativeSelect {...p} value={f.servico_codigo}
              onValueChange={(v) => setF((x) => ({ ...x, servico_codigo: v as ServicoCodigo, empresa_org: sugerir(x.edificio_id, v as ServicoCodigo) || x.empresa_org }))} options={SERVICOS} />}
          </Campo>
          <Campo rotulo="Empresa que presta" erro={erros.empresa} largo ajuda="As empresas ligadas a este edifício. O servidor confirma que a empresa presta este serviço.">
            {(p) => <NativeSelect {...p} value={f.empresa_org} onValueChange={(v) => m("empresa_org", v)} disabled={!f.edificio_id}
              placeholder={f.edificio_id ? "Escolha a empresa" : "Escolha primeiro o edifício"} options={empresas.map((e) => ({ value: e.org_id, label: e.nome_curto }))} />}
          </Campo>
        </>
      ) : null}
      <Campo rotulo="Nome do serviço" largo ajuda="Opcional: por omissão, o nome do serviço.">
        {(p) => <Input {...p} maxLength={150} value={f.servico_nome} placeholder={ROTULO_SERVICO[f.servico_codigo]} onChange={(e) => m("servico_nome", e.target.value)} />}
      </Campo>
      {fechado ? (
        <div className="sm:col-span-2">
          <Alerta tom="info" icone={Info}>Contrato em vigor e já faturado: o valor muda pela atualização anual e as datas pela renovação.</Alerta>
        </div>
      ) : null}
      <Campo rotulo="Valor mensal (sem IVA, €)" erro={erros.valor}>
        {(p) => <Input {...p} type="number" inputMode="decimal" min={0} step="0.01" disabled={fechado} value={f.valor} onChange={(e) => m("valor", e.target.value)} />}
      </Campo>
      <Campo rotulo="Periodicidade">
        {(p) => <NativeSelect {...p} value={f.periodicidade} onValueChange={(v) => m("periodicidade", v)} options={opcoes(ROTULO_PERIODICIDADE)} />}
      </Campo>
      <Campo rotulo="Início" erro={erros.inicio}>
        {(p) => <Input {...p} type="date" disabled={fechado} value={f.inicio} onChange={(e) => m("inicio", e.target.value)} />}
      </Campo>
      <Campo rotulo="Duração (meses)" erro={erros.duracao} ajuda={renovacaoPrevista && !fechado ? `Renova a ${renovacaoPrevista.split("-").reverse().join("/")}` : undefined}>
        {(p) => <Input {...p} type="number" min={1} max={60} disabled={fechado} value={f.duracao} onChange={(e) => m("duracao", e.target.value)} />}
      </Campo>
      <div className="flex items-center gap-2 sm:col-span-2">
        <Checkbox id="ct-renov-auto" checked={f.renovacao_automatica} onCheckedChange={(v) => m("renovacao_automatica", v === true)} />
        <label htmlFor="ct-renov-auto" className="text-sm">Renova automaticamente no fim de cada ciclo</label>
      </div>
      <Campo rotulo="Aviso para denúncia (dias)" erro={erros.aviso} ajuda="Mínimo 60 dias, por escrito.">
        {(p) => <Input {...p} type="number" min={60} max={365} value={f.aviso} onChange={(e) => m("aviso", e.target.value)} />}
      </Campo>
      <Campo rotulo="Consumíveis">
        {(p) => <NativeSelect {...p} value={f.consumiveis} onValueChange={(v) => m("consumiveis", v)} options={opcoes(ROTULO_CONSUMIVEIS)} />}
      </Campo>
      <Campo rotulo="SLA urgente (horas)" erro={erros.sla_urgente}>
        {(p) => <Input {...p} type="number" min={1} max={720} value={f.sla_urgente} onChange={(e) => m("sla_urgente", e.target.value)} />}
      </Campo>
      <Campo rotulo="SLA normal (horas)" erro={erros.sla_normal}>
        {(p) => <Input {...p} type="number" min={1} max={720} value={f.sla_normal} onChange={(e) => m("sla_normal", e.target.value)} />}
      </Campo>
      <Campo rotulo="Índice da atualização anual">
        {(p) => <NativeSelect {...p} value={f.indice} onValueChange={(v) => m("indice", v)} options={opcoes(ROTULO_INDICE)} />}
      </Campo>
      <Campo rotulo="Atualização prevista (%)" erro={erros.pct} ajuda="Opcional: entra nas «Renovações a tratar».">
        {(p) => <Input {...p} type="number" inputMode="decimal" min={0} max={20} step="0.01" value={f.pct} onChange={(e) => m("pct", e.target.value)} />}
      </Campo>
      {novo ? (
        <Campo rotulo="Estado inicial">
          {(p) => <NativeSelect {...p} value={f.estado} onValueChange={(v) => m("estado", v as Form["estado"])}
            options={[{ value: "proposta", label: "Proposta (por assinar)" }, { value: "ativo", label: "Ativo (já assinado)" }]} />}
        </Campo>
      ) : null}
      <Campo rotulo="Notas" largo>
        {(p) => <Textarea {...p} rows={2} maxLength={4000} value={f.notas} onChange={(e) => m("notas", e.target.value)} />}
      </Campo>
    </DialogoAcao>
  );
}
