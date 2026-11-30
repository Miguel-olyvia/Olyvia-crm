/**
 * «Requisitar máquina»: a lavadora sai às 9h com o Zé para a obra X e volta às 18h. Quem levanta, o destino (uma obra OU um texto livre,
 * nunca os dois), a saída e o regresso previsto (data e hora de Lisboa; por omissão agora e as 18:00), o horímetro (opcional), a checklist
 * de saída (obrigatória, cinco itens OK ou NC), os acessórios entregues e notas. Quem autoriza é quem regista (a base grava-o com a
 * sessão). As regras são as da base (`rpc_maquina_requisitar`): valida-se aqui antes de enviar, e um erro da base aparece junto do
 * campo a que se refere, com o foco nele. Um aviso (não bloqueante) quando a última devolução foi registada como avariada.
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useMaquinaMutacoes } from "@/hooks/ativos/useMaquinaMutacoes";
import { useMaquinasOpcoes } from "@/hooks/ativos/useMaquinasOpcoes";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { CampoMaquina, OpcoesRadio } from "./CamposMaquina";
import { ChecklistMaquina } from "./ChecklistMaquina";
import {
  checklistCompletaDe, deInputLisboa, horimetroParaBase, horimetroTexto, paraInputLisboa, regressoPrevistoPorOmissao, saidaPorOmissao, textoOuNull,
  validarRequisicao, type CampoRequisicao, type ErrosRequisicao, type FormRequisicao,
} from "./lib/requisicao";
import type { Ativo } from "./lib/tipos";

interface Props {
  ativo: Ativo | null;
  /** O último horímetro registado desta máquina (do histórico), para recusar um valor menor antes de ir à base; a base recusa na mesma. */
  ultimoHorimetro?: number | null;
  aoFechar: () => void;
  /** Ao fechar, devolve o foco a quem abriu (a página guarda a origem). */
  aoFecharFoco?: (e: Event) => void;
  /** Depois de registar a saída: o nome da máquina (a página avisa). */
  aoRequisitado?: (aviso: { nome: string }) => void;
}

const ID = {
  pessoa: "req-pessoa", obra: "req-obra", destinoTexto: "req-destino-texto", saida: "req-saida", regresso: "req-regresso",
  horimetro: "req-horimetro", checklist: "req-checklist", acessorios: "req-acessorios", notas: "req-notas",
} as const;
const ERRO_DATAS = "req-datas-erro";
/** A ordem em que o foco procura o primeiro campo com erro (a da página). */
const ORDEM: readonly CampoRequisicao[] = ["pessoa", "destino", "datas", "horimetro", "checklist", "acessorios", "notas"];
const CONTROLO = "min-h-11";

const formInicial = (ativo: Ativo): FormRequisicao => {
  const agora = new Date();
  return {
    pessoaId: "", destinoTipo: "obra", opsObraId: "", destinoTexto: "",
    saida: paraInputLisboa(saidaPorOmissao(agora, ativo.ultimoRegressoEm ?? null)), regressoPrevisto: paraInputLisboa(regressoPrevistoPorOmissao(agora)),
    horimetro: "", checklist: {}, acessorios: "", notas: "",
  };
};

function Formulario({ ativo, ultimoHorimetro, aoFechar, aoRequisitado }: { ativo: Ativo; ultimoHorimetro: number | null; aoFechar: () => void; aoRequisitado?: Props["aoRequisitado"] }) {
  const { t } = useTranslation();
  const { requisitar } = useMaquinaMutacoes();
  const { opcoes, aCarregar, erro: erroOpcoes } = useMaquinasOpcoes(true);
  const [f, setF] = useState<FormRequisicao>(() => formInicial(ativo));
  const [erros, setErros] = useState<ErrosRequisicao>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const [foco, setFoco] = useState<{ id: string; n: number } | null>(null);
  const ocupado = useRef(false);
  useEffect(() => { if (foco) document.getElementById(foco.id)?.focus(); }, [foco]);

  const mudar = <K extends keyof FormRequisicao>(campo: K, valor: FormRequisicao[K]) => setF((atual) => ({ ...atual, [campo]: valor }));
  const idDoCampo = (campo: CampoRequisicao): string => {
    switch (campo) {
      case "pessoa": return ID.pessoa;
      case "destino": return f.destinoTipo === "obra" ? ID.obra : ID.destinoTexto;
      case "datas": return ID.saida;
      case "horimetro": return ID.horimetro;
      case "checklist": return ID.checklist;
      case "acessorios": return ID.acessorios;
      default: return ID.notas;
    }
  };
  const pedirFoco = (campo: CampoRequisicao) => setFoco((atual) => ({ id: idDoCampo(campo), n: (atual?.n ?? 0) + 1 }));

  const confirmar = async () => {
    if (ocupado.current) return;
    const validacao = validarRequisicao(f, new Date(), ativo.ultimoRegressoEm ?? null, ultimoHorimetro);
    const textos = Object.fromEntries(Object.entries(validacao).map(([campo, chave]) => [campo, t(chave as string)])) as ErrosRequisicao;
    setErros(textos);
    setErroGeral(null);
    const primeiro = ORDEM.find((c) => textos[c]);
    if (primeiro) { pedirFoco(primeiro); return; }
    const saida = deInputLisboa(f.saida);
    const volta = deInputLisboa(f.regressoPrevisto);
    if (!saida || !volta) return;
    ocupado.current = true;
    setAGuardar(true);
    try {
      const r = await requisitar(ativo.id, {
        pessoaId: f.pessoaId,
        opsObraId: f.destinoTipo === "obra" ? f.opsObraId : null,
        destinoTexto: f.destinoTipo === "texto" ? f.destinoTexto.trim() : null,
        saidaEm: saida.toISOString(),
        regressoPrevistoEm: volta.toISOString(),
        horimetroSaida: horimetroParaBase(f.horimetro),
        checklist: checklistCompletaDe(f.checklist),
        acessorios: textoOuNull(f.acessorios),
        notas: textoOuNull(f.notas),
      });
      if (r.ok) {
        aoRequisitado?.({ nome: ativo.nome });
        aoFechar();
        return;
      }
      const mensagem = r.mensagem ?? t("ativos.erro.generico");
      const campo = ORDEM.find((c) => c === r.campo);
      if (campo) { setErros({ [campo]: mensagem }); pedirFoco(campo); } else setErroGeral(mensagem);
    } finally {
      ocupado.current = false;
      setAGuardar(false);
    }
  };

  const temErros = Object.keys(erros).length > 0 || erroGeral !== null;
  const opcoesPessoa = [{ value: "", label: t("ativos.requisicao.campo.pessoaEscolher") }, ...(opcoes?.pessoas ?? []).map((p) => ({ value: p.id, label: p.nome }))];
  const opcoesObra = [
    { value: "", label: t("ativos.requisicao.campo.obraEscolher") },
    ...(opcoes?.obras ?? []).map((o) => ({ value: o.id, label: o.codigo ? `${o.codigo} - ${o.titulo}` : o.titulo })),
  ];
  const ajudaHorimetro = ultimoHorimetro !== null
    ? `${t("ativos.requisicao.ajuda.horimetro")} ${t("ativos.requisicao.ajuda.horimetroUltimo", { valor: horimetroTexto(ultimoHorimetro) })}`
    : t("ativos.requisicao.ajuda.horimetro");

  return (
    <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void confirmar(); }}>
      {ativo.ultimoRegressoEstado === "avariada" && <AvisoAtivo tom="aviso" role="note">{t("ativos.requisicao.aviso.avariada")}</AvisoAtivo>}
      {aCarregar && <p role="status" className="text-sm text-muted-foreground">{t("ativos.requisicao.aCarregar")}</p>}
      {erroOpcoes && <AvisoAtivo tom="erro">{erroOpcoes}</AvisoAtivo>}

      <CampoMaquina id={ID.pessoa} label={t("ativos.requisicao.campo.pessoa")} obrigatorio erro={erros.pessoa}>
        {(lig) => <NativeSelect {...lig} value={f.pessoaId} options={opcoesPessoa} onValueChange={(v) => mudar("pessoaId", v)} className={cn(CONTROLO, FOCO, erros.pessoa && "border-destructive")} />}
      </CampoMaquina>

      <div className="space-y-2">
        <p id="req-destino-rotulo" className="text-sm font-medium leading-none">{t("ativos.requisicao.campo.destino")}</p>
        <OpcoesRadio
          rotuloId="req-destino-rotulo" nome="req-destino" valor={f.destinoTipo} onChange={(v) => mudar("destinoTipo", v === "texto" ? "texto" : "obra")}
          opcoes={[{ value: "obra", label: t("ativos.requisicao.campo.destinoObra") }, { value: "texto", label: t("ativos.requisicao.campo.destinoOutro") }]}
        />
        {f.destinoTipo === "obra" ? (
          <CampoMaquina id={ID.obra} label={t("ativos.requisicao.campo.obra")} obrigatorio erro={erros.destino}>
            {(lig) => <NativeSelect {...lig} value={f.opsObraId} options={opcoesObra} onValueChange={(v) => mudar("opsObraId", v)} className={cn(CONTROLO, FOCO, erros.destino && "border-destructive")} />}
          </CampoMaquina>
        ) : (
          <CampoMaquina id={ID.destinoTexto} label={t("ativos.requisicao.campo.destinoTexto")} obrigatorio erro={erros.destino}>
            {(lig) => (
              <Input
                {...lig} type="text" autoComplete="off" value={f.destinoTexto} onChange={(e) => mudar("destinoTexto", e.target.value)}
                className={cn(CONTROLO, erros.destino && "border-destructive")}
              />
            )}
          </CampoMaquina>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <CampoMaquina id={ID.saida} label={t("ativos.requisicao.campo.saida")} obrigatorio erro={erros.datas} erroId={ERRO_DATAS} ajuda={t("ativos.requisicao.ajuda.datas")}>
          {(lig) => <Input {...lig} type="datetime-local" step={60} value={f.saida} onChange={(e) => mudar("saida", e.target.value)} className={cn(CONTROLO, erros.datas && "border-destructive")} />}
        </CampoMaquina>
        <CampoMaquina id={ID.regresso} label={t("ativos.requisicao.campo.regressoPrevisto")} obrigatorio descritoPor={erros.datas ? ERRO_DATAS : null} invalido={Boolean(erros.datas)}>
          {(lig) => <Input {...lig} type="datetime-local" step={60} value={f.regressoPrevisto} onChange={(e) => mudar("regressoPrevisto", e.target.value)} className={cn(CONTROLO, erros.datas && "border-destructive")} />}
        </CampoMaquina>
      </div>

      <CampoMaquina id={ID.horimetro} label={t("ativos.requisicao.campo.horimetro")} ajuda={ajudaHorimetro} erro={erros.horimetro}>
        {(lig) => (
          <Input
            {...lig} type="text" inputMode="decimal" autoComplete="off" value={f.horimetro} onChange={(e) => mudar("horimetro", e.target.value)}
            className={cn(CONTROLO, erros.horimetro && "border-destructive")}
          />
        )}
      </CampoMaquina>

      <ChecklistMaquina id={ID.checklist} legenda={t("ativos.requisicao.campo.checklist")} valor={f.checklist} onChange={(v) => mudar("checklist", v)} erro={erros.checklist ?? null} />

      <CampoMaquina id={ID.acessorios} label={t("ativos.requisicao.campo.acessorios")} erro={erros.acessorios}>
        {(lig) => <Input {...lig} type="text" autoComplete="off" value={f.acessorios} onChange={(e) => mudar("acessorios", e.target.value)} className={cn(CONTROLO, erros.acessorios && "border-destructive")} />}
      </CampoMaquina>
      <CampoMaquina id={ID.notas} label={t("ativos.requisicao.campo.notas")} erro={erros.notas}>
        {(lig) => <Input {...lig} type="text" autoComplete="off" value={f.notas} onChange={(e) => mudar("notas", e.target.value)} className={cn(CONTROLO, erros.notas && "border-destructive")} />}
      </CampoMaquina>

      <p className="text-xs text-muted-foreground">{t("ativos.requisicao.autorizadoPor")}</p>
      {temErros && <AvisoAtivo tom="erro" role="alert">{erroGeral ?? t("ativos.requisicao.resumoErros")}</AvisoAtivo>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} className={cn("min-h-11", FOCO)}>{t("ativos.requisicao.cancelar")}</Button>
        <Button type="submit" disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t("ativos.requisicao.confirmar")}</Button>
      </DialogFooter>
    </form>
  );
}

export function RequisitarMaquinaDialogo({ ativo, ultimoHorimetro = null, aoFechar, aoFecharFoco, aoRequisitado }: Props) {
  const { t } = useTranslation();
  return (
    <Dialog open={ativo !== null} onOpenChange={(aberto) => !aberto && aoFechar()}>
      <DialogContent className="sm:max-w-xl" onCloseAutoFocus={aoFecharFoco}>
        <DialogHeader>
          <DialogTitle>{t("ativos.requisicao.titulo")}</DialogTitle>
          <DialogDescription>{ativo ? t("ativos.requisicao.descricao", { nome: ativo.nome }) : ""}</DialogDescription>
        </DialogHeader>
        {ativo && <Formulario key={ativo.id} ativo={ativo} ultimoHorimetro={ultimoHorimetro} aoFechar={aoFechar} aoRequisitado={aoRequisitado} />}
      </DialogContent>
    </Dialog>
  );
}
