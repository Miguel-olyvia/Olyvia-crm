// BMLar Beta: criar ou editar uma rotina de um contrato (secção 8). Gera as tarefas sozinha; mudar a agenda muda as futuras, não as passadas.
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { useAtivos, useSubempresas } from "@/hooks/bms/useBms";
import { useTecnicosBeta } from "@/hooks/bms/useOperacao";
import { contarTarefasAtribuidas, useGravarRotina } from "@/hooks/bms/useContratosBms";
import { SERVICOS, TIPO_NEGOCIO_DO_SERVICO, type Edificio, type Servico } from "@/lib/bms/tipos";
import { DIAS_SEMANA, FREQUENCIAS, type Frequencia, type Rotina } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { Campo } from "../pecas";
import { ConfirmarRefazer } from "./ConfirmarRefazer";
import { JanelaForm } from "./JanelaForm";
import { hoje, horaCurta, nomeSugerido, rotinaMudouAgenda, rotinaParaBase, textoConfirmarAtribuidas, TIPO_ATIVO_DO_SERVICO, usaDiasDaSemana, validarRotina, type FormRotina } from "./regrasContratos";

const nomeServico = (s: Servico) => SERVICOS.find((x) => x.id === s)?.nome ?? s;

export function DialogoRotina({
  rotina, contratoId, edificios, fechar,
}: { rotina: Rotina | null; contratoId: string; edificios: Edificio[]; fechar: () => void }) {
  const gravar = useGravarRotina();
  const empresas = useSubempresas();
  const tecnicos = useTecnicosBeta();
  const [f, setF] = useState<FormRotina & { ativa: boolean }>({
    servico: rotina?.servico ?? "limpeza",
    edificio_id: rotina?.edificio_id ?? (edificios.length === 1 ? edificios[0].id : ""),
    ativo_id: rotina?.ativo_id ?? "",
    nome: rotina?.nome ?? "",
    descricao: rotina?.descricao ?? "",
    frequencia: rotina?.frequencia ?? "semanal",
    dias_semana: rotina?.dias_semana ?? [1],
    hora_inicio: rotina ? horaCurta(rotina.hora_inicio) : "08:00",
    duracao_min: String(rotina?.duracao_min ?? 60),
    especialidade: rotina?.especialidade ?? "",
    empresa_responsavel_id: rotina?.empresa_responsavel_id ?? "",
    data_inicio: rotina?.data_inicio ?? hoje(),
    data_fim: rotina?.data_fim ?? "",
    ativa: rotina?.ativa ?? true,
  });
  const [nomeManual, setNomeManual] = useState(!!rotina);
  const [empresaManual, setEmpresaManual] = useState(!!rotina?.empresa_responsavel_id);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<{ texto: string; dados: ReturnType<typeof rotinaParaBase> & { ativa: boolean } } | null>(null);
  const [aContar, setAContar] = useState(false);

  const ativosQ = useAtivos(f.edificio_id || undefined);
  const tipoAtivo = TIPO_ATIVO_DO_SERVICO[f.servico];
  const ativosDoTipo = useMemo(() => (ativosQ.data ?? []).filter((a) => a.tipo === tipoAtivo), [ativosQ.data, tipoAtivo]);
  const oficios = useMemo(() => [...new Set((tecnicos.data ?? []).flatMap((t) => t.oficios))].sort((a, b) => a.localeCompare(b, "pt")), [tecnicos.data]);
  const empresaDoServico = (s: Servico) => (empresas.data ?? []).find((e) => e.tipoNegocio === TIPO_NEGOCIO_DO_SERVICO[s])?.id ?? "";

  const nomeDoAtivo = (id: string) => ativosDoTipo.find((a) => a.id === id)?.nome ?? null;
  function mudar(parcial: Partial<typeof f>) {
    setF((x) => {
      const novo = { ...x, ...parcial };
      if (!nomeManual && ("servico" in parcial || "ativo_id" in parcial)) novo.nome = nomeSugerido(novo.servico, nomeServico(novo.servico), nomeDoAtivo(novo.ativo_id));
      if (!empresaManual && "servico" in parcial) novo.empresa_responsavel_id = empresaDoServico(novo.servico);
      return novo;
    });
  }
  // Sem escolha manual, a empresa vem do serviço assim que as empresas chegam; o nome sugerido preenche-se ao abrir.
  const empresaEfetiva = f.empresa_responsavel_id || (empresaManual ? "" : empresaDoServico(f.servico));
  const nomeEfetivo = f.nome || (nomeManual ? "" : nomeSugerido(f.servico, nomeServico(f.servico), nomeDoAtivo(f.ativo_id)));

  function mudarFrequencia(freq: Frequencia) {
    const dias = freq === "diaria" ? (f.dias_semana.length ? f.dias_semana : [1, 2, 3, 4, 5]) : f.dias_semana.length ? f.dias_semana : [1];
    mudar({ frequencia: freq, dias_semana: dias });
  }
  const alternarDia = (d: number) =>
    mudar({ dias_semana: f.dias_semana.includes(d) ? f.dias_semana.filter((x) => x !== d) : [...f.dias_semana, d] });

  function gravarAgora(dados: ReturnType<typeof rotinaParaBase> & { ativa: boolean }) {
    gravar.mutate({ id: rotina?.id, contratoId, dados, antes: rotina ?? undefined }, { onSuccess: fechar });
  }

  async function submeter() {
    const completo = { ...f, nome: nomeEfetivo, empresa_responsavel_id: empresaEfetiva };
    const problema = validarRotina(completo);
    setErro(problema);
    if (problema) return;
    const dados = { ...rotinaParaBase(completo), ativa: f.ativa };
    if (rotina && rotinaMudouAgenda(rotina, dados)) {
      setAContar(true);
      try {
        const texto = textoConfirmarAtribuidas(await contarTarefasAtribuidas(rotina.id));
        if (texto) return setConfirmar({ texto, dados });
      } catch (e) {
        return setErro(`Não foi possível verificar as tarefas já atribuídas. ${(e as { message?: string })?.message ?? ""}`.trim());
      } finally {
        setAContar(false);
      }
    }
    gravarAgora(dados);
  }

  const avisos = [
    f.edificio_id && ativosQ.isLoading ? "A carregar os ativos…" : null,
    ativosQ.error ? "Não foi possível ler os ativos do edifício." : null,
    tecnicos.error ? "Não foi possível ler as especialidades dos técnicos. Podes escrevê-la à mão." : null,
    empresas.isLoading ? "A carregar as empresas…" : null,
    empresas.error ? "Não foi possível ler as empresas. Sem elas a rotina fica sem empresa responsável." : null,
  ].filter(Boolean);

  return (
    <JanelaForm
      etiqueta="Rotina"
      titulo={rotina ? "Editar rotina" : "Nova rotina"}
      descricao="Mudar a frequência muda as tarefas futuras, não as passadas."
      erro={erro}
      aGravar={gravar.isPending || aContar}
      aoSubmeter={submeter}
      fechar={fechar}
      extra={confirmar ? (
        <ConfirmarRefazer titulo="Refazer as tarefas futuras?" texto={confirmar.texto} aGravar={gravar.isPending} continuar={() => gravarAgora(confirmar.dados)} voltar={() => setConfirmar(null)} />
      ) : null}
    >
      {avisos.length ? <p role="status" className="border border-border bg-muted p-3 text-sm text-muted-foreground">{avisos.join(" ")}</p> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id="r-servico" rotulo="Serviço">
          <NativeSelect
            id="r-servico"
            value={f.servico}
            onValueChange={(v) => mudar({ servico: v as Servico, ativo_id: "" })}
            options={SERVICOS.map((s) => ({ value: s.id, label: s.nome }))}
            className="h-11 rounded-none"
          />
        </Campo>
        <Campo id="r-edificio" rotulo="Edifício">
          <NativeSelect
            id="r-edificio"
            value={f.edificio_id}
            onValueChange={(v) => mudar({ edificio_id: v, ativo_id: "" })}
            placeholder="Escolhe o edifício"
            options={edificios.map((e) => ({ value: e.id, label: e.nome }))}
            className="h-11 rounded-none"
          />
        </Campo>
      </div>
      <Campo id="r-ativo" rotulo="Ativo (opcional)" ajuda={f.edificio_id ? undefined : "Escolhe primeiro o edifício."}>
        <NativeSelect
          id="r-ativo"
          value={f.ativo_id}
          onValueChange={(v) => mudar({ ativo_id: v })}
          placeholder="Sem ativo, o edifício todo"
          disabled={!f.edificio_id}
          options={[{ value: "", label: "Sem ativo, o edifício todo" }, ...ativosDoTipo.map((a) => ({ value: a.id, label: `${a.codigo ? `${a.codigo} · ` : ""}${a.nome}` }))]}
          className="h-11 rounded-none"
        />
      </Campo>
      <Campo id="r-nome" rotulo="Nome">
        <Input
          id="r-nome"
          value={nomeEfetivo}
          onChange={(e) => {
            setNomeManual(true);
            mudar({ nome: e.target.value });
          }}
          className="h-11 rounded-none"
        />
      </Campo>
      <Campo id="r-descricao" rotulo="Descrição (opcional)">
        <Textarea id="r-descricao" value={f.descricao} onChange={(e) => mudar({ descricao: e.target.value })} rows={2} className="rounded-none" />
      </Campo>
      <Campo id="r-freq" rotulo="Frequência">
        <NativeSelect
          id="r-freq"
          value={f.frequencia}
          onValueChange={(v) => mudarFrequencia(v as Frequencia)}
          options={FREQUENCIAS.map((x) => ({ value: x.id, label: x.nome }))}
          className="h-11 rounded-none"
        />
      </Campo>
      {usaDiasDaSemana(f.frequencia) ? (
        <fieldset className="space-y-1.5">
          <legend className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Dias da semana</legend>
          <div className="flex flex-wrap gap-2 pt-1">
            {DIAS_SEMANA.map((d) => {
              const ligado = f.dias_semana.includes(d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  aria-pressed={ligado}
                  aria-label={d.nome}
                  onClick={() => alternarDia(d.id)}
                  className={cn(
                    "min-h-11 min-w-11 border px-2 text-xs font-semibold uppercase tracking-[0.08em] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                    ligado ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted",
                  )}
                >
                  {d.curto}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id="r-hora" rotulo="Hora de início">
          <Input id="r-hora" type="time" value={f.hora_inicio} onChange={(e) => mudar({ hora_inicio: e.target.value })} className="h-11 rounded-none" />
        </Campo>
        <Campo id="r-duracao" rotulo="Duração (minutos)">
          <Input id="r-duracao" inputMode="numeric" value={f.duracao_min} onChange={(e) => mudar({ duracao_min: e.target.value })} className="h-11 rounded-none" />
        </Campo>
      </div>
      <Campo id="r-esp" rotulo="Especialidade (opcional)">
        <Input id="r-esp" list="r-esp-lista" value={f.especialidade} onChange={(e) => mudar({ especialidade: e.target.value })} className="h-11 rounded-none" />
        <datalist id="r-esp-lista">
          {oficios.map((o) => <option key={o} value={o} />)}
        </datalist>
      </Campo>
      <Campo id="r-empresa" rotulo="Empresa responsável">
        <NativeSelect
          id="r-empresa"
          value={empresaEfetiva}
          onValueChange={(v) => {
            setEmpresaManual(true);
            mudar({ empresa_responsavel_id: v });
          }}
          placeholder="Escolhe a empresa"
          options={[{ value: "", label: "Sem empresa" }, ...(empresas.data ?? []).map((e) => ({ value: e.id, label: e.nome }))]}
          className="h-11 rounded-none"
        />
      </Campo>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id="r-inicio" rotulo="Começa em">
          <Input id="r-inicio" type="date" value={f.data_inicio} onChange={(e) => mudar({ data_inicio: e.target.value })} className="h-11 rounded-none" />
        </Campo>
        <Campo id="r-fim" rotulo="Acaba em (opcional)">
          <Input id="r-fim" type="date" value={f.data_fim} min={f.data_inicio} onChange={(e) => mudar({ data_fim: e.target.value })} className="h-11 rounded-none" />
        </Campo>
      </div>
      {rotina ? (
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <Switch checked={f.ativa} onCheckedChange={(v) => mudar({ ativa: v })} aria-label="Rotina ativa" />
          Rotina ativa
        </label>
      ) : null}
    </JanelaForm>
  );
}
