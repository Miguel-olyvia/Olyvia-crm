/**
 * Os subtipos de um tipo de ativo (P3b: impressora, monitor, tablet...), no separador «Campos»: acrescentar, renomear, desativar e apagar. Só se apaga um subtipo sem ativos nem
 * campos (a base recusa com ATV90 e o aviso diz «desative-o»). Chave e tipo só mudam enquanto ninguém usar o subtipo, por isso a chave só se gera ao criar.
 */
import { useState, type FormEvent } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { CampoTexto } from "@/components/rh-exemplo/form/Campos";
import { useCamposTipoMutacoes } from "@/hooks/ativos/useCamposTipoMutacoes";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import type { Subtipo } from "./lib/camposTipo";
import { chaveDoRotulo } from "./lib/camposTipoLeitura";
import { textoEhSegredo } from "./lib/segredo";
import type { GrupoAtivo } from "./lib/tipos";

interface Props {
  grupo: GrupoAtivo;
  tipo: string | null;
  subtipos: readonly Subtipo[];
  /** Diz à página que algo foi guardado (o aviso de cima). */
  aoGuardar?: (mensagem: string) => void;
}

export function SubtiposEditor({ grupo, tipo, subtipos, aoGuardar }: Props) {
  const { t, language } = useTranslation();
  const { gravarSubtipo, apagarSubtipo } = useCamposTipoMutacoes();
  const [editar, setEditar] = useState<Subtipo | "novo" | null>(null);
  const [nome, setNome] = useState("");
  const [nomeEn, setNomeEn] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const lista = subtipos.filter((s) => s.grupo === grupo && s.tipo === tipo).sort((a, b) => a.ordem - b.ordem || a.rotuloPt.localeCompare(b.rotuloPt));

  const abrir = (s: Subtipo | "novo") => {
    setEditar(s);
    setNome(s === "novo" ? "" : s.rotuloPt);
    setNomeEn(s === "novo" ? "" : s.rotuloEn ?? "");
    setErro(null);
    setAviso(null);
  };
  const correr = async (fn: () => Promise<{ ok: boolean; mensagem?: string }>, sucesso?: string) => {
    if (ocupado) return;
    setOcupado(true);
    setAviso(null);
    try {
      const r = await fn();
      if (r.ok) {
        setEditar(null);
        if (sucesso) aoGuardar?.(sucesso);
      } else setAviso(r.mensagem ?? t("ativos.erro.generico"));
    } finally {
      setOcupado(false);
    }
  };
  const guardar = (e: FormEvent) => {
    e.preventDefault();
    if (nome.trim() === "" || nome.trim().length > 60) return setErro(t("ativos.campos.def.rotuloObrigatorio"));
    if (textoEhSegredo(nome) || textoEhSegredo(nomeEn)) return setErro(t("ativos.campos.def.segredo"));
    setErro(null);
    const base = { rotulo_pt: nome.trim(), rotulo_en: nomeEn.trim() === "" ? null : nomeEn.trim() };
    const existente = editar !== "novo" && editar !== null ? editar : null;
    const dados = existente ? base : { ...base, grupo, tipo, chave: chaveDoRotulo(nome) };
    void correr(() => gravarSubtipo(existente?.id ?? null, dados), t("ativos.campos.sub.guardado"));
  };

  return (
    <section aria-labelledby="subtipos-titulo" className="space-y-3 rounded-2xl border bg-card p-4">
      <div>
        <h3 id="subtipos-titulo" className="text-sm font-semibold">{t("ativos.campos.sub.titulo")}</h3>
        <p className="text-xs text-muted-foreground">{t("ativos.campos.sub.ajuda")}</p>
      </div>
      {lista.length === 0 && editar === null && <p className="text-sm text-muted-foreground">{t("ativos.campos.sub.vazio")}</p>}
      <ul className="space-y-2">
        {lista.map((s) => {
          const rotulo = language === "en" && s.rotuloEn ? s.rotuloEn : s.rotuloPt;
          return (
            <li key={s.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className={cn("min-w-0 flex-1 font-medium", !s.ativo && "text-muted-foreground line-through")}>
                {rotulo}{!s.ativo && <span className="ml-2 text-xs font-normal">({t("ativos.campos.cfg.desativado")})</span>}
              </span>
              <Button type="button" variant="outline" className={cn("h-11 w-11 p-0", FOCO)} onClick={() => abrir(s)} aria-label={`${t("ativos.campos.cfg.editar")} ${rotulo}`}>
                <Pencil aria-hidden="true" className="h-4 w-4" />
              </Button>
              <Button
                type="button" variant="outline" className={cn("min-h-11", FOCO)} disabled={ocupado}
                onClick={() => void correr(() => gravarSubtipo(s.id, { ativo: !s.ativo }))}
              >
                {t(s.ativo ? "ativos.campos.cfg.desativar" : "ativos.campos.cfg.reativar")}<span className="sr-only"> {rotulo}</span>
              </Button>
              <Button type="button" variant="outline" className={cn("h-11 w-11 p-0", FOCO)} disabled={ocupado} onClick={() => void correr(() => apagarSubtipo(s.id))} aria-label={`${t("ativos.campos.sub.apagar")} ${rotulo}`}>
                <Trash2 aria-hidden="true" className="h-4 w-4" />
              </Button>
            </li>
          );
        })}
      </ul>
      {aviso && <AvisoAtivo tom="erro" role="alert">{aviso}</AvisoAtivo>}
      {editar === null ? (
        <Button type="button" variant="outline" className={cn("min-h-11 rounded-xl", FOCO)} onClick={() => abrir("novo")}>{t("ativos.campos.sub.novo")}</Button>
      ) : (
        <form onSubmit={guardar} noValidate className="space-y-3 rounded-xl border p-3">
          <CampoTexto id="subtipo-nome" label={t("ativos.campos.sub.rotulo")} valor={nome} onChange={setNome} obrigatorio erro={erro} />
          <CampoTexto id="subtipo-nome-en" label={t("ativos.campos.sub.rotuloEn")} valor={nomeEn} onChange={setNomeEn} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={ocupado} className={cn("min-h-11", FOCO)}>{t("ativos.campos.sub.guardar")}</Button>
            <Button type="button" variant="outline" className={cn("min-h-11", FOCO)} onClick={() => setEditar(null)}>{t("ativos.campos.def.cancelar")}</Button>
          </div>
        </form>
      )}
    </section>
  );
}
