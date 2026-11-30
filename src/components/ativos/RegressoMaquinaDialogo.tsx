/**
 * «Registar regresso»: a máquina volta às 18h com o horímetro e a checklist. Mostra a saída (quem, destino, quando saiu e era previsto,
 * horímetro à saída) e pede quem devolve (por omissão quem levantou), a data e hora do regresso (por omissão agora), o horímetro (obrigatório
 * se houve na saída, nunca menor), a checklist de regresso, os acessórios devolvidos e o estado (Ok, Com danos ou Avariada). A descrição
 * dos danos só aparece, e é obrigatória, com «Com danos» ou «Avariada». Itens NC com o estado Ok dão um aviso, sem bloquear. As regras são as
 * da base (`rpc_maquina_regresso`); um erro da base aparece junto do campo, com o foco nele. «Avariada» não muda o estado da máquina.
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useMaquinaMutacoes } from "@/hooks/ativos/useMaquinaMutacoes";
import { useMaquinasOpcoes } from "@/hooks/ativos/useMaquinasOpcoes";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { CampoMaquina, OpcoesRadio } from "./CamposMaquina";
import { ChecklistMaquina } from "./ChecklistMaquina";
import {
  ESTADOS_REGRESSO, checklistCompletaDe, dataHoraCurta, deInputLisboa, horimetroParaBase, horimetroTexto, paraInputLisboa, textoOuNull, validarRegresso,
  ITENS_CHECKLIST, type CampoRequisicao, type ErrosRequisicao, type EstadoRegresso, type FormRegresso, type Requisicao,
} from "./lib/requisicao";

interface Props {
  requisicao: Requisicao | null;
  aoFechar: () => void;
  /** Ao fechar, devolve o foco a quem abriu (a página guarda a origem). */
  aoFecharFoco?: (e: Event) => void;
  /** Depois de registar o regresso: o nome da máquina (a página avisa). */
  aoRegistado?: (aviso: { nome: string }) => void;
}

const ID = {
  pessoa: "reg-pessoa", regressoEm: "reg-regresso-em", horimetro: "reg-horimetro", checklist: "reg-checklist", acessorios: "reg-acessorios",
  estado: "reg-estado", danos: "reg-danos", notas: "reg-notas",
} as const;
/** A ordem em que o foco procura o primeiro campo com erro (a da página). */
const ORDEM: readonly CampoRequisicao[] = ["pessoa", "regressoEm", "horimetro", "checklist", "acessorios", "danos", "notas"];
const CONTROLO = "min-h-11";

const idDoCampo = (campo: CampoRequisicao): string => {
  switch (campo) {
    case "pessoa": return ID.pessoa;
    case "regressoEm": return ID.regressoEm;
    case "horimetro": return ID.horimetro;
    case "checklist": return ID.checklist;
    case "acessorios": return ID.acessorios;
    case "danos": return ID.danos;
    default: return ID.notas;
  }
};

const eEstadoRegresso = (v: string): v is EstadoRegresso => (ESTADOS_REGRESSO as readonly string[]).includes(v);

function Formulario({ requisicao, aoFechar, aoRegistado }: { requisicao: Requisicao; aoFechar: () => void; aoRegistado?: Props["aoRegistado"] }) {
  const { t } = useTranslation();
  const { registarRegresso } = useMaquinaMutacoes();
  const { opcoes, aCarregar, erro: erroOpcoes } = useMaquinasOpcoes(true);
  const [f, setF] = useState<FormRegresso>(() => ({
    pessoaId: requisicao.pessoaId ?? "", regressoEm: paraInputLisboa(new Date()), horimetro: "", checklist: {}, acessorios: "", estado: "ok", danos: "", notas: "",
  }));
  const [erros, setErros] = useState<ErrosRequisicao>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const [foco, setFoco] = useState<{ id: string; n: number } | null>(null);
  const ocupado = useRef(false);
  useEffect(() => { if (foco) document.getElementById(foco.id)?.focus(); }, [foco]);

  const mudar = <K extends keyof FormRegresso>(campo: K, valor: FormRegresso[K]) => setF((atual) => ({ ...atual, [campo]: valor }));
  const pedirFoco = (campo: CampoRequisicao) => setFoco((atual) => ({ id: idDoCampo(campo), n: (atual?.n ?? 0) + 1 }));

  const confirmar = async () => {
    if (ocupado.current) return;
    const validacao = validarRegresso(f, { saidaEm: requisicao.saidaEm, horimetroSaida: requisicao.horimetroSaida }, new Date());
    const textos = Object.fromEntries(Object.entries(validacao).map(([campo, chave]) => [campo, t(chave as string)])) as ErrosRequisicao;
    setErros(textos);
    setErroGeral(null);
    const primeiro = ORDEM.find((c) => textos[c]);
    if (primeiro) { pedirFoco(primeiro); return; }
    const quando = deInputLisboa(f.regressoEm);
    if (!quando) return;
    ocupado.current = true;
    setAGuardar(true);
    try {
      const r = await registarRegresso(requisicao.id, {
        devolvidaPorPessoaId: f.pessoaId,
        regressoEm: quando.toISOString(),
        horimetroRegresso: horimetroParaBase(f.horimetro),
        checklist: checklistCompletaDe(f.checklist),
        acessorios: textoOuNull(f.acessorios),
        estadoRegresso: f.estado,
        danosDescricao: f.estado === "ok" ? null : textoOuNull(f.danos),
        notas: textoOuNull(f.notas),
      });
      if (r.ok) {
        aoRegistado?.({ nome: requisicao.ativoNome ?? "" });
        aoFechar();
        return;
      }
      const mensagem = r.mensagem ?? t("ativos.erro.generico");
      // Os erros do estado do regresso (ATV49) moram na descrição dos danos.
      const campo = r.campo === "estadoRegresso" ? "danos" : ORDEM.find((c) => c === r.campo);
      if (campo) { setErros({ [campo]: mensagem }); pedirFoco(campo); } else setErroGeral(mensagem);
    } finally {
      ocupado.current = false;
      setAGuardar(false);
    }
  };

  const temErros = Object.keys(erros).length > 0 || erroGeral !== null;
  const temNc = ITENS_CHECKLIST.some((i) => f.checklist[i] === "nc");
  // As opções só trazem pessoas ativas: quem levantou (o valor por omissão) pode já ter saído, ou as opções ainda estar a carregar. Entra
  // como opção, com o nome que a requisição já traz, para o que o select mostra ser sempre o que se envia (senão a base responde ATV43
  // num campo que parece vazio).
  const pessoas = opcoes?.pessoas ?? [];
  const levantou = requisicao.pessoaId;
  const levantouFora = levantou !== null && !pessoas.some((p) => p.id === levantou);
  const opcoesPessoa = [
    { value: "", label: t("ativos.requisicao.campo.pessoaEscolher") },
    ...(levantou !== null && levantouFora ? [{ value: levantou, label: requisicao.pessoaNome ?? "—" }] : []),
    ...pessoas.map((p) => ({ value: p.id, label: p.nome })),
  ];
  const resumoSaida = t("ativos.regresso.saida", {
    pessoa: requisicao.pessoaNome ?? "—", destino: requisicao.destino || "—", saida: dataHoraCurta(requisicao.saidaEm), previsto: dataHoraCurta(requisicao.regressoPrevistoEm),
  });

  return (
    <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void confirmar(); }}>
      <p data-testid="regresso-saida" className="rounded-xl border bg-muted/30 p-3 text-sm">{resumoSaida}</p>
      {aCarregar && <p role="status" className="text-sm text-muted-foreground">{t("ativos.requisicao.aCarregar")}</p>}
      {erroOpcoes && <AvisoAtivo tom="erro">{erroOpcoes}</AvisoAtivo>}

      <div className="grid gap-4 sm:grid-cols-2">
        <CampoMaquina id={ID.pessoa} label={t("ativos.regresso.campo.pessoa")} obrigatorio erro={erros.pessoa}>
          {(lig) => <NativeSelect {...lig} value={f.pessoaId} options={opcoesPessoa} onValueChange={(v) => mudar("pessoaId", v)} className={cn(CONTROLO, FOCO, erros.pessoa && "border-destructive")} />}
        </CampoMaquina>
        <CampoMaquina id={ID.regressoEm} label={t("ativos.regresso.campo.regressoEm")} obrigatorio erro={erros.regressoEm}>
          {(lig) => <Input {...lig} type="datetime-local" step={60} value={f.regressoEm} onChange={(e) => mudar("regressoEm", e.target.value)} className={cn(CONTROLO, erros.regressoEm && "border-destructive")} />}
        </CampoMaquina>
      </div>

      <CampoMaquina
        id={ID.horimetro} label={t("ativos.regresso.campo.horimetro")} obrigatorio={requisicao.horimetroSaida !== null} erro={erros.horimetro}
        ajuda={requisicao.horimetroSaida !== null ? t("ativos.regresso.ajuda.horimetroSaida", { valor: horimetroTexto(requisicao.horimetroSaida) }) : undefined}
      >
        {(lig) => (
          <Input
            {...lig} type="text" inputMode="decimal" autoComplete="off" value={f.horimetro} onChange={(e) => mudar("horimetro", e.target.value)}
            className={cn(CONTROLO, erros.horimetro && "border-destructive")}
          />
        )}
      </CampoMaquina>

      <ChecklistMaquina id={ID.checklist} legenda={t("ativos.regresso.campo.checklist")} valor={f.checklist} onChange={(v) => mudar("checklist", v)} erro={erros.checklist ?? null} />

      <CampoMaquina id={ID.acessorios} label={t("ativos.regresso.campo.acessorios")} erro={erros.acessorios}>
        {(lig) => <Input {...lig} type="text" autoComplete="off" value={f.acessorios} onChange={(e) => mudar("acessorios", e.target.value)} className={cn(CONTROLO, erros.acessorios && "border-destructive")} />}
      </CampoMaquina>

      <div className="space-y-2">
        <p id="reg-estado-rotulo" className="text-sm font-medium leading-none">{t("ativos.regresso.campo.estado")}</p>
        <OpcoesRadio
          rotuloId="reg-estado-rotulo" nome="reg-estado" valor={f.estado} onChange={(v) => { if (eEstadoRegresso(v)) mudar("estado", v); }}
          opcoes={ESTADOS_REGRESSO.map((e) => ({ value: e, label: t(`ativos.requisicao.estado.${e}`) }))}
        />
        {f.estado !== "ok" && (
          <CampoMaquina id={ID.danos} label={t("ativos.regresso.campo.danos")} obrigatorio erro={erros.danos}>
            {(lig) => <Textarea {...lig} rows={3} value={f.danos} onChange={(e) => mudar("danos", e.target.value)} className={cn(erros.danos && "border-destructive")} />}
          </CampoMaquina>
        )}
        {f.estado === "ok" && temNc && <AvisoAtivo tom="aviso" role="note">{t("ativos.regresso.aviso.nc")}</AvisoAtivo>}
      </div>

      <CampoMaquina id={ID.notas} label={t("ativos.regresso.campo.notas")} erro={erros.notas}>
        {(lig) => <Input {...lig} type="text" autoComplete="off" value={f.notas} onChange={(e) => mudar("notas", e.target.value)} className={cn(CONTROLO, erros.notas && "border-destructive")} />}
      </CampoMaquina>

      {temErros && <AvisoAtivo tom="erro" role="alert">{erroGeral ?? t("ativos.requisicao.resumoErros")}</AvisoAtivo>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} className={cn("min-h-11", FOCO)}>{t("ativos.requisicao.cancelar")}</Button>
        <Button type="submit" disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t("ativos.regresso.confirmar")}</Button>
      </DialogFooter>
    </form>
  );
}

export function RegressoMaquinaDialogo({ requisicao, aoFechar, aoFecharFoco, aoRegistado }: Props) {
  const { t } = useTranslation();
  return (
    <Dialog open={requisicao !== null} onOpenChange={(aberto) => !aberto && aoFechar()}>
      <DialogContent className="sm:max-w-xl" onCloseAutoFocus={aoFecharFoco}>
        <DialogHeader>
          <DialogTitle>{t("ativos.regresso.titulo")}</DialogTitle>
          <DialogDescription>{requisicao ? t("ativos.regresso.descricao", { nome: requisicao.ativoNome ?? "" }) : ""}</DialogDescription>
        </DialogHeader>
        {requisicao && <Formulario key={requisicao.id} requisicao={requisicao} aoFechar={aoFechar} aoRegistado={aoRegistado} />}
      </DialogContent>
    </Dialog>
  );
}
