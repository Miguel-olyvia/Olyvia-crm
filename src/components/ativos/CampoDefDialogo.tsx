/**
 * Criar e editar a definição de um campo por tipo (P3b), só para quem tem `ativos.campos.config`: nome em português (obrigatório) e em inglês, identificador gerado do nome
 * (editável só ao criar ou enquanto nenhum ativo tiver valor), tipo de dado, opções, unidade, mínimo, máximo e casas, formato, obrigatório, ajuda e subtipo. Quando o nome ou o
 * identificador batem na regra do segredo, avisa logo («Não se guardam palavras-passe, PIN, PUK, chaves nem números de cartão; os custos têm campos próprios»). Ao editar só
 * vai o que mudou. Ligar o obrigatório não recusa: a base diz quantos ativos ficam incompletos. A meio da gravação o diálogo não fecha.
 */
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { CampoTexto, Envolvente, descricaoDoCampo } from "@/components/rh-exemplo/form/Campos";
import { useCamposTipoMutacoes } from "@/hooks/ativos/useCamposTipoMutacoes";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { OpcoesListaEditor } from "./OpcoesListaEditor";
import { dadosDaEdicao, dadosDoFormulario, formularioDaDef, validarFormularioDef, type ErrosDef, type FormularioDef } from "./lib/camposDef";
import { FORMATOS_CAMPO, TIPOS_DADO, type DefCampo, type Subtipo } from "./lib/camposTipo";
import { chaveDoRotulo } from "./lib/camposTipoLeitura";
import type { GrupoAtivo } from "./lib/tipos";

export interface AlvoDaDefinicao {
  grupo: GrupoAtivo;
  tipo: string | null;
  /** A definição a editar; `null` = criar. */
  def: DefCampo | null;
}

interface Props {
  alvo: AlvoDaDefinicao | null;
  /** Os subtipos do tipo (para o âmbito). */
  subtipos: readonly Subtipo[];
  aoFechar: () => void;
  aoFecharFoco?: (e: Event) => void;
  /** Depois de gravar: quantos ativos ficam incompletos (ao ligar o obrigatório). */
  aoGuardar?: (r: { incompletos: number }) => void;
}

interface FormularioProps extends Omit<Props, "alvo" | "aoFecharFoco"> {
  alvo: AlvoDaDefinicao;
  aoOcupado: (o: boolean) => void;
}

function Formulario({ alvo, subtipos, aoFechar, aoGuardar, aoOcupado }: FormularioProps) {
  const { t, language } = useTranslation();
  const { gravarDefinicao } = useCamposTipoMutacoes();
  const def = alvo.def;
  const bloqueado = def !== null && (def.nAtivos ?? 0) > 0;
  const [f, setF] = useState<FormularioDef>(() => formularioDaDef(def));
  const [erros, setErros] = useState<ErrosDef>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);
  const ocupado = useRef(false);
  const formulario = useRef<HTMLFormElement>(null);

  const mudar = (parcial: Partial<FormularioDef>) => setF((x) => ({ ...x, ...parcial }));
  const mudarRotulo = (rotuloPt: string) => setF((x) => ({ ...x, rotuloPt, ...(x.chaveTocada || bloqueado ? {} : { chave: chaveDoRotulo(rotuloPt) }) }));
  const subtiposVisiveis = subtipos.filter((s) => s.ativo || s.id === f.subtipoId);
  const eNumerico = f.tipoDado === "numero" || f.tipoDado === "inteiro";
  const msg = (e: string | undefined): string | null => (e ? t(e) : null);
  // Aviso imediato: o nome ou o identificador batem na regra do segredo (a validação também o impede de gravar).
  const avisoSegredo = validarFormularioDef(f);
  const segredoJa = [avisoSegredo.rotuloPt, avisoSegredo.chave, avisoSegredo.rotuloEn, avisoSegredo.ajudaPt, avisoSegredo.ajudaEn].includes("ativos.campos.def.segredo");

  const guardar = async () => {
    if (ocupado.current) return;
    const invalidos = validarFormularioDef(f);
    setErros(invalidos);
    setAviso(null);
    if (Object.keys(invalidos).length > 0) {
      requestAnimationFrame(() => formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"], #opcoes-lista-erro')?.focus());
      return;
    }
    const dados = def ? dadosDaEdicao(f, def) : dadosDoFormulario(f, alvo.grupo, alvo.tipo);
    if (def && Object.keys(dados).length === 0) {
      aoFechar();
      return;
    }
    ocupado.current = true;
    setAGuardar(true);
    aoOcupado(true);
    try {
      const r = await gravarDefinicao(def?.id ?? null, dados);
      if (r.ok) {
        aoGuardar?.({ incompletos: r.incompletos ?? 0 });
        aoFechar();
      } else setAviso(r.mensagem ?? t("ativos.erro.generico"));
    } finally {
      ocupado.current = false;
      setAGuardar(false);
      aoOcupado(false);
    }
  };

  const select = (id: string, label: string, valor: string, opcoes: { value: string; label: string }[], aoMudar: (v: string) => void, disabled = false, ajuda?: string) => (
    <Envolvente id={id} label={label} ajuda={ajuda}>
      <NativeSelect id={id} className="h-11" value={valor} options={opcoes} disabled={disabled} aria-describedby={descricaoDoCampo(id, { ajuda })} onValueChange={aoMudar} />
    </Envolvente>
  );

  return (
    <form ref={formulario} className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
      <div className="max-h-[62vh] space-y-4 overflow-y-auto pr-1">
        <CampoTexto id="def-rotulo" label={t("ativos.campos.def.rotulo")} valor={f.rotuloPt} onChange={mudarRotulo} obrigatorio erro={msg(erros.rotuloPt ?? (avisoSegredo.rotuloPt === "ativos.campos.def.segredo" ? avisoSegredo.rotuloPt : undefined))} />
        <CampoTexto id="def-rotulo-en" label={t("ativos.campos.def.rotuloEn")} valor={f.rotuloEn} onChange={(v) => mudar({ rotuloEn: v })} erro={msg(erros.rotuloEn)} />
        <CampoTexto
          id="def-chave" label={t("ativos.campos.def.chave")} valor={f.chave} onChange={(v) => mudar({ chave: v.toLowerCase(), chaveTocada: true })} disabled={bloqueado}
          ajuda={t(bloqueado ? "ativos.campos.def.chaveBloqueada" : "ativos.campos.def.chaveAjuda")} erro={msg(erros.chave ?? (avisoSegredo.chave === "ativos.campos.def.segredo" ? avisoSegredo.chave : undefined))}
        />
        {segredoJa && <AvisoAtivo tom="aviso" role="alert" data-testid="aviso-segredo">{t("ativos.campos.def.segredo")}</AvisoAtivo>}
        {select("def-tipo-dado", t("ativos.campos.def.tipoDado"), f.tipoDado, TIPOS_DADO.map((x) => ({ value: x, label: t(`ativos.campos.tipoDado.${x}`) })), (v) => mudar({ tipoDado: v as FormularioDef["tipoDado"] }), bloqueado)}
        {subtiposVisiveis.length > 0 && select(
          "def-subtipo", t("ativos.campos.def.subtipo"), f.subtipoId,
          [{ value: "", label: t("ativos.campos.cfg.todosSubtipos") }, ...subtiposVisiveis.map((s) => ({ value: s.id, label: language === "en" && s.rotuloEn ? s.rotuloEn : s.rotuloPt }))],
          (v) => mudar({ subtipoId: v }), bloqueado,
        )}
        {f.tipoDado === "lista" && <OpcoesListaEditor opcoes={f.opcoes} aoMudar={(opcoes) => mudar({ opcoes })} emUso={def?.nPorOpcao} erro={msg(erros.opcoes)} />}
        {f.tipoDado === "texto" && (
          <>
            <CampoTexto id="def-texto-max" label={t("ativos.campos.def.textoMax")} valor={f.textoMax} onChange={(v) => mudar({ textoMax: v })} erro={msg(erros.textoMax)} />
            {select("def-formato", t("ativos.campos.def.formato"), f.formato, [{ value: "", label: t("ativos.campos.formato.nenhum") }, ...FORMATOS_CAMPO.map((x) => ({ value: x, label: t(`ativos.campos.formato.${x}`) }))], (v) => mudar({ formato: v as FormularioDef["formato"] }))}
          </>
        )}
        {eNumerico && (
          <div className="grid gap-4 sm:grid-cols-2">
            <CampoTexto id="def-minimo" label={t("ativos.campos.def.minimo")} valor={f.minimo} onChange={(v) => mudar({ minimo: v })} erro={msg(erros.minimo)} />
            <CampoTexto id="def-maximo" label={t("ativos.campos.def.maximo")} valor={f.maximo} onChange={(v) => mudar({ maximo: v })} erro={msg(erros.maximo)} />
            {f.tipoDado === "numero" && <CampoTexto id="def-casas" label={t("ativos.campos.def.casas")} valor={f.casas} onChange={(v) => mudar({ casas: v })} erro={msg(erros.casas)} />}
            <CampoTexto id="def-unidade" label={t("ativos.campos.def.unidade")} valor={f.unidade} onChange={(v) => mudar({ unidade: v })} ajuda={t("ativos.campos.def.unidadeAjuda")} erro={msg(erros.unidade)} />
          </div>
        )}
        <div className="flex items-start justify-between gap-4 rounded-md border p-3">
          <div className="space-y-0.5">
            <Label htmlFor="def-obrigatorio">{t("ativos.campos.def.obrigatorio")}</Label>
            <p id="def-obrigatorio-ajuda" className="text-xs text-muted-foreground">{t("ativos.campos.def.obrigatorioAjuda")}</p>
          </div>
          <Switch id="def-obrigatorio" checked={f.obrigatorio} aria-describedby="def-obrigatorio-ajuda" onCheckedChange={(v) => mudar({ obrigatorio: v })} />
        </div>
        <CampoTexto id="def-ajuda-pt" label={t("ativos.campos.def.ajudaPt")} valor={f.ajudaPt} onChange={(v) => mudar({ ajudaPt: v })} erro={msg(erros.ajudaPt)} />
        <CampoTexto id="def-ajuda-en" label={t("ativos.campos.def.ajudaEn")} valor={f.ajudaEn} onChange={(v) => mudar({ ajudaEn: v })} erro={msg(erros.ajudaEn)} />
      </div>
      {aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={aoFechar} disabled={aGuardar} className={cn("min-h-11", FOCO)}>{t("ativos.campos.def.cancelar")}</Button>
        <Button type="submit" disabled={aGuardar} className={cn("min-h-11", FOCO)}>{aGuardar ? t("ativos.campos.def.aGuardar") : t("ativos.campos.def.guardar")}</Button>
      </DialogFooter>
    </form>
  );
}

export function CampoDefDialogo({ alvo, subtipos, aoFechar, aoFecharFoco, aoGuardar }: Props) {
  const { t } = useTranslation();
  const [aGravar, setAGravar] = useState(false);
  const impedir = (e: Event) => { if (aGravar) e.preventDefault(); };
  return (
    <Dialog open={alvo !== null} onOpenChange={(aberto) => !aberto && !aGravar && aoFechar()}>
      <DialogContent className="sm:max-w-xl" onCloseAutoFocus={aoFecharFoco} onEscapeKeyDown={impedir} onInteractOutside={impedir} onPointerDownOutside={impedir}>
        <DialogHeader>
          <DialogTitle>{t(alvo?.def ? "ativos.campos.def.tituloEditar" : "ativos.campos.def.tituloNovo")}</DialogTitle>
          <DialogDescription>{alvo?.def ? alvo.def.rotuloPt : ""}</DialogDescription>
        </DialogHeader>
        {alvo && <Formulario key={alvo.def?.id ?? "novo"} alvo={alvo} subtipos={subtipos} aoFechar={aoFechar} aoGuardar={aoGuardar} aoOcupado={setAGravar} />}
      </DialogContent>
    </Dialog>
  );
}
