/**
 * Modelos de documento de RH -- lista, cria, edita e activa/desactiva
 * `pessoas_documentos_modelos` (20261123020000). Segue o padrao de
 * `ConfiguracaoAdmissao.tsx` para o gating e `ContractTemplates.tsx` para o
 * dialogo de editor.
 *
 * VARIAVEIS E CLAUSULAS (20261202020000)
 * -----------------------------------------
 * Desde 20261202020000, `{{token}}` E substituido do lado do servidor, dentro
 * de `rpc_hr_documento_emitir` -- por isso o popover de variaveis do
 * `RichTextEditor` volta a mostrar-se (`variables={CATALOGO_VARIAVEIS_RH...}`),
 * e ha um botao extra para colar uma clausula da biblioteca
 * (`SelectorClausulasRH`, insercao por COPIA, nao por referencia).
 *
 * O campo "variaveis" deixou de ser texto livre: `pessoas_documentos_modelos.variaveis`
 * passa a gravar os tokens DETECTADOS no corpo (`extrairTokensRH`), so leitura
 * no ecra -- ninguem escreve a mao uma lista que o corpo ja contem.
 *
 * A pre-visualizacao usa `DADOS_EXEMPLO_RH` (uma pessoa ficticia) e nunca a
 * pessoa real: o corpo substituido de verdade so existe do lado do servidor,
 * no momento de emitir.
 *
 * NUNCA SE APAGA -- SO SE (DES)ACTIVA
 * -------------------------------------
 * A RLS bloqueia DELETE por politica RESTRICTIVE; este ecra nem mostra a
 * opcao. "Desactivar" e "Reactivar" sao o UPDATE de `activo`.
 */
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { NoOrganizationState } from "@/components/NoOrganizationState";
import { SemAcessoCard } from "@/components/rh-exemplo/SemAcessoCard";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RichTextEditor, type RichTextEditorHandle } from "@/components/RichTextEditor";
import { SelectorClausulasRH } from "@/components/rh-exemplo/SelectorClausulasRH";
import { sanitizeRichHtml } from "@/utils/sanitize";
import { useCompany } from "@/components/rh-exemplo/hooks/useCompany";
import { usePermissions } from "@/components/rh-exemplo/hooks/usePermissions";
import { useTranslation } from "@/hooks/useTranslation";
import {
  useModelosDocumentosRH,
  type ModeloDocumentoRH,
  type NovoModeloDocumentoRH,
} from "@/components/rh-exemplo/hooks/useModelosDocumentosRH";
import { TIPOS_DOCUMENTO_RH, type TipoDocumentoRH } from "@/components/rh-exemplo/tipos";
import {
  CATALOGO_VARIAVEIS_RH,
  DADOS_EXEMPLO_RH,
  extrairTokensRH,
  tokensDesconhecidosRH,
  substituirVariaveisRH,
} from "@/components/rh-exemplo/lib/variaveisDocumentoRH";
import { toast } from "@/lib/toast";
import { getFriendlyErrorMessage } from "@/utils/friendlyError";
import { FileText, Loader2, Plus, Pencil, Ban, RotateCcw, Eye, AlertTriangle } from "lucide-react";
import { CabecalhoCartaoRh, CartaoRh } from "@/components/rh-exemplo/visual/CartaoRh";
import { HeroRh } from "@/components/rh-exemplo/visual/HeroRh";
import { PilulaRh } from "@/components/rh-exemplo/visual/PilulaRh";
import {
  BOTAO_BRANCO, BOTAO_CONTORNO, BOTAO_GRADIENTE, BOTAO_PERIGO, CAMPO_RH, CARTAO, GRADIENTE, MOSAICO_ICONE, TITULO_SECCAO,
} from "@/components/rh-exemplo/visual/estilos";
import { cn } from "@/lib/utils";

const FORM_VAZIO: NovoModeloDocumentoRH = {
  nome: "",
  tipo: "contrato",
  corpo_html: "",
  variaveis: [],
};

/** As mesmas variaveis do catalogo, na forma `{key, label, description}` que
 *  o popover do `RichTextEditor` espera (`{{token}}` com chavetas). */
const VARIAVEIS_EDITOR = CATALOGO_VARIAVEIS_RH.map((v) => ({
  key: `{{${v.token}}}`,
  label: v.rotulo,
  description: v.grupo,
}));

export default function RhModelosDocumentos() {
  const { t } = useTranslation();
  const { isLoading: companyLoading, semOrganizacao } = useCompany();
  const { hasPermission, loading: permissionsLoading } = usePermissions();
  const podeVer = hasPermission("hr.pessoas.documentos.modelos.view");
  const podeEditar = hasPermission("hr.pessoas.documentos.modelos.edit");

  const { modelos, isLoading, isSaving, criar, editar, definirActivo } = useModelosDocumentosRH();
  const editorRef = useRef<RichTextEditorHandle>(null);

  const [mostrarInactivos, setMostrarInactivos] = useState(false);
  const [dialogoAberto, setDialogoAberto] = useState(false);
  const [modeloAEditar, setModeloAEditar] = useState<ModeloDocumentoRH | null>(null);
  const [form, setForm] = useState<NovoModeloDocumentoRH>(FORM_VAZIO);
  const [mostrarPreview, setMostrarPreview] = useState(false);

  const modelosVisiveis = useMemo(
    () => (mostrarInactivos ? modelos : modelos.filter((m) => m.activo)),
    [modelos, mostrarInactivos],
  );

  // So leitura -- derivados do corpo, nunca escritos a mao. Ver cabecalho.
  const tokensDetectados = useMemo(() => extrairTokensRH(form.corpo_html), [form.corpo_html]);
  const tokensFora = useMemo(() => tokensDesconhecidosRH(form.corpo_html), [form.corpo_html]);
  // Sanitizar SEMPRE antes do dangerouslySetInnerHTML -- mesma regra que
  // SelectorClausulasRH.tsx (sanitizeRichHtml) e PessoaDocumentosTab.tsx
  // (DOMPurify.sanitize) ja seguem para corpo_html vindo de outra fonte.
  const preview = useMemo(
    () => sanitizeRichHtml(substituirVariaveisRH(form.corpo_html, DADOS_EXEMPLO_RH, true)),
    [form.corpo_html],
  );

  const abrirNovo = () => {
    setModeloAEditar(null);
    setForm(FORM_VAZIO);
    setMostrarPreview(false);
    setDialogoAberto(true);
  };

  const abrirEdicao = (modelo: ModeloDocumentoRH) => {
    setModeloAEditar(modelo);
    setForm({
      nome: modelo.nome,
      tipo: modelo.tipo,
      corpo_html: modelo.corpo_html,
      variaveis: modelo.variaveis,
    });
    setMostrarPreview(false);
    setDialogoAberto(true);
  };

  const fecharDialogo = () => {
    setDialogoAberto(false);
    setModeloAEditar(null);
    setForm(FORM_VAZIO);
    setMostrarPreview(false);
  };

  const submeter = async () => {
    if (!form.nome.trim() || !form.corpo_html.trim()) return;
    try {
      // `variaveis` grava os tokens DETECTADOS no corpo agora, no momento de
      // gravar -- nao o que estava no form antes de mexer no corpo.
      const payload: NovoModeloDocumentoRH = { ...form, variaveis: extrairTokensRH(form.corpo_html) };
      if (modeloAEditar) {
        await editar({ ...payload, id: modeloAEditar.id });
        toast.success(t("hr.modelos.actualizarSucesso"));
      } else {
        await criar(payload);
        toast.success(t("hr.modelos.criarSucesso"));
      }
      fecharDialogo();
    } catch (erro) {
      toast.error(await getFriendlyErrorMessage(erro));
    }
  };

  const alternarActivo = async (modelo: ModeloDocumentoRH) => {
    try {
      await definirActivo(modelo.id, !modelo.activo);
      toast.success(modelo.activo ? t("hr.modelos.desactivarSucesso") : t("hr.modelos.reactivarSucesso"));
    } catch (erro) {
      toast.error(await getFriendlyErrorMessage(erro));
    }
  };

  if (companyLoading || permissionsLoading) return <OlyviaLoader />;
  if (semOrganizacao) return <NoOrganizationState />;
  if (!podeVer) return <SemAcessoCard className="m-6" />;

  return (
    <div className="space-y-5">
      <HeroRh
        titulo={t("hr.modelos.tituloPagina")}
        subtitulo={t("hr.modelos.subtitulo")}
        acoes={
          podeEditar && (
            <Button onClick={abrirNovo} className={cn(BOTAO_BRANCO, "hover:bg-white")}>
              <Plus className="h-4 w-4" /> {t("hr.modelos.novoModelo")}
            </Button>
          )
        }
      />

      <CartaoRh semEntrada>
        <CabecalhoCartaoRh
          className="items-center"
          acoes={
          <div className="flex items-center gap-2.5">
            <Switch
              id="mostrar-inactivos"
              checked={mostrarInactivos}
              onCheckedChange={setMostrarInactivos}
            />
            <Label htmlFor="mostrar-inactivos" className="text-sm font-semibold">
              {t("hr.modelos.mostrarInactivos")}
            </Label>
          </div>
          }
        >
          <CardTitle className={TITULO_SECCAO}>{t("hr.modelos.tituloPagina")}</CardTitle>
        </CabecalhoCartaoRh>
        <div className="p-4 sm:p-5">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <OlyviaLoader size={32} />
            </div>
          ) : modelosVisiveis.length === 0 ? (
            <div className="rounded-[20px] border border-dashed border-primary/25 py-12 text-center text-muted-foreground dark:border-primary/30">
              <FileText className="mx-auto mb-3 h-10 w-10 text-primary/50" />
              <p>{t("hr.modelos.semModelos")}</p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {modelosVisiveis.map((modelo) => (
              <div
                key={modelo.id}
                className={cn(
                  CARTAO,
                  "flex flex-col gap-3 p-5 transition-all duration-200 hover:border-primary/40 hover:shadow-[0_6px_20px_hsl(var(--primary)/0.12)] motion-reduce:transition-none",
                  !modelo.activo && "bg-card/70",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <span
                    className={cn(
                      MOSAICO_ICONE,
                      modelo.activo
                        ? cn(GRADIENTE, "text-white shadow-[0_4px_12px_hsl(var(--primary)/0.3)]")
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    <FileText className="h-[18px] w-[18px]" />
                  </span>
                  <PilulaRh tom={modelo.activo ? "sucesso" : "neutro"}>
                    {modelo.activo ? t("hr.modelos.activo") : t("hr.modelos.inactivo")}
                  </PilulaRh>
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <span className="block text-base font-bold leading-snug tracking-[-0.01em] text-violet-950 dark:text-violet-100">{modelo.nome}</span>
                  <PilulaRh tom="suave">{t(`hr.tipoDocumentoRH.${modelo.tipo}`)}</PilulaRh>
                  <p className="text-xs text-muted-foreground">
                    {t("hr.modelos.ultimaActualizacao")}:{" "}
                    <span className="font-mono tabular-nums text-foreground/80">{new Date(modelo.updated_at).toLocaleDateString("pt-PT")}</span>
                  </p>
                </div>
                {podeEditar && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
                    <Button
                      variant="outline"
                      size="sm"
                      className={cn("min-h-10 flex-1 gap-1.5", BOTAO_CONTORNO)}
                      onClick={() => abrirEdicao(modelo)}
                      title={t("hr.modelos.editarModelo")}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      {t("hr.modelos.editarModelo")}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className={cn("min-h-10 gap-1.5", modelo.activo ? BOTAO_PERIGO : BOTAO_CONTORNO)}
                      onClick={() => alternarActivo(modelo)}
                      title={modelo.activo ? t("hr.modelos.desactivar") : t("hr.modelos.reactivar")}
                    >
                      {modelo.activo ? (
                        <Ban className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      )}
                      {modelo.activo ? t("hr.modelos.desactivar") : t("hr.modelos.reactivar")}
                    </Button>
                  </div>
                )}
              </div>
            ))}
            </div>
          )}
        </div>
      </CartaoRh>

      <Dialog open={dialogoAberto} onOpenChange={(open) => !open && fecharDialogo()}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto rounded-[20px]">
          <DialogHeader>
            <DialogTitle className={TITULO_SECCAO}>
              {modeloAEditar
                ? `${t("hr.modelos.editarModelo")} — "${modeloAEditar.nome}"`
                : t("hr.modelos.novoModelo")}
            </DialogTitle>
            <DialogDescription>{t("hr.modelos.subtitulo")}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="modelo-nome">{t("hr.documentos.coluna.titulo")}</Label>
                <Input
                  id="modelo-nome"
                  className={CAMPO_RH}
                  value={form.nome}
                  onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="modelo-tipo">{t("hr.documentos.coluna.tipo")}</Label>
                <Select
                  value={form.tipo}
                  onValueChange={(v) => setForm((f) => ({ ...f, tipo: v as TipoDocumentoRH }))}
                >
                  <SelectTrigger id="modelo-tipo" className={CAMPO_RH}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPOS_DOCUMENTO_RH.map((tipo) => (
                      <SelectItem key={tipo} value={tipo}>
                        {t(`hr.tipoDocumentoRH.${tipo}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>{t("hr.modelos.corpo")}</Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-9 gap-1.5 rounded-xl text-xs font-semibold text-violet-700 hover:bg-primary/[0.07] hover:text-violet-800 dark:text-violet-300 dark:hover:bg-primary/15 dark:hover:text-violet-200"
                  onClick={() => setMostrarPreview((v) => !v)}
                >
                  <Eye className="h-3.5 w-3.5" />
                  {mostrarPreview ? t("hr.modelos.ocultarPreview") : t("hr.modelos.verPreview")}
                </Button>
              </div>
              {mostrarPreview ? (
                <div className="rounded-2xl bg-primary/[0.05] p-3 sm:p-4 dark:bg-primary/10">
                  <div
                    className="min-h-[220px] overflow-y-auto rounded-lg border border-border bg-card px-6 py-5 font-serif text-sm leading-relaxed shadow-[0_6px_20px_hsl(var(--primary)/0.1)]"
                    style={{ maxHeight: "300px" }}
                    dangerouslySetInnerHTML={{ __html: preview }}
                  />
                </div>
              ) : (
                <RichTextEditor
                  ref={editorRef}
                  value={form.corpo_html}
                  onChange={(v) => setForm((f) => ({ ...f, corpo_html: v }))}
                  variables={VARIAVEIS_EDITOR}
                  extraToolbarButtons={<SelectorClausulasRH editorRef={editorRef} />}
                  minHeight="300px"
                />
              )}
              {mostrarPreview && (
                <p className="text-xs text-muted-foreground">{t("hr.modelos.previewAjuda")}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label>{t("hr.modelos.variaveis")}</Label>
              {tokensDetectados.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t("hr.modelos.semVariaveisDetectadas")}</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {tokensDetectados.map((token) => (
                    <Badge
                      key={token}
                      variant={tokensFora.includes(token) ? "destructive" : "secondary"}
                      className={cn(
                        "rounded-lg font-mono text-[11px]",
                        !tokensFora.includes(token) &&
                          "border-primary/20 bg-primary/[0.07] text-violet-800 hover:bg-primary/[0.07] dark:bg-primary/15 dark:text-violet-200",
                      )}
                      title={tokensFora.includes(token) ? t("hr.modelos.variavelDesconhecidaAjuda") : undefined}
                    >
                      {tokensFora.includes(token) && <AlertTriangle className="h-3 w-3 mr-1" />}
                      {`{{${token}}}`}
                    </Badge>
                  ))}
                </div>
              )}
              <p className="text-xs text-muted-foreground">{t("hr.modelos.variaveisAjuda")}</p>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" className={BOTAO_CONTORNO} onClick={fecharDialogo}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              onClick={submeter}
              className={cn("rounded-xl font-bold", BOTAO_GRADIENTE)}
              disabled={isSaving || !form.nome.trim() || !form.corpo_html.trim()}
            >
              {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {modeloAEditar ? t("common.save") : t("hr.modelos.novoModelo")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
