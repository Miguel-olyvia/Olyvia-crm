// As peças que os ecrãs dos processos do RH repetem: o estado de uma leitura, um texto pronto a enviar, os ficheiros e uma linha.
import { useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Check, Copy, FileText, Mail, Paperclip, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { CabecalhoCartaoRh, CartaoRh } from "@/components/rh-exemplo/visual/CartaoRh";
import { Campo, Pastilhas } from "../pecas";
import { JanelaForm } from "../contratos/JanelaForm";
import { ACEITA_FICHEIROS, COLUNAS_FICHEIRO, useConfigRh, useDaPessoa, useFicheirosRh, type AreaFicheiro, type EstadoLeitura, type FicheiroRh, type Leitura } from "./dadosRh";
import { CONTACTOS, ligacaoEmail, ZONAS_MEDICINA, type TextoPronto } from "./textosProntos";

export const BOTAO = "min-h-11 gap-2 rounded-full";
export const LINHA = "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-muted/50 px-4 py-3";

/** O que se mostra enquanto uma leitura não está pronta. `null` = está pronta. */
export function AvisoDeLeitura({ estado, reler }: { estado: EstadoLeitura; reler?: () => void }) {
  if (estado === "pronto") return null;
  if (estado === "a_carregar") return <p role="status" className="py-3 text-sm text-muted-foreground">A carregar…</p>;
  const texto = { sem_acesso: "A sua conta não pode ver esta parte.", sem_sql: "Falta correr o SQL «BMG 46» nesta base de dados.", erro: "Não foi possível ler esta parte." }[estado];
  return (
    <div role={estado === "erro" ? "alert" : undefined} className="flex flex-wrap items-center gap-3 rounded-2xl bg-muted/60 px-4 py-3 text-sm text-foreground/80">
      <span className="min-w-0 flex-1">{texto}</span>
      {estado === "erro" && reler ? <Button type="button" variant="secondary" className={BOTAO} onClick={reler}>Tentar outra vez</Button> : null}
    </div>
  );
}

export function Seccao({ titulo, texto, acoes, children }: { titulo: string; texto?: ReactNode; acoes?: ReactNode; children?: ReactNode }) {
  return (
    <CartaoRh className="space-y-4 p-5 sm:p-6">
      <CabecalhoCartaoRh acoes={acoes} className="border-0 p-0 sm:p-0">
        <h3 className="text-lg font-extrabold tracking-tight">{titulo}</h3>
        {texto ? <p className="mt-1 text-sm text-muted-foreground">{texto}</p> : null}
      </CabecalhoCartaoRh>
      {children}
    </CartaoRh>
  );
}

export function Alerta({ children }: { children: ReactNode }) {
  return <div className="flex gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:bg-amber-500/15 dark:text-amber-100"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><div className="min-w-0">{children}</div></div>;
}

/** Corre uma escrita e diz o resultado. Devolve se correu bem. */
export async function dizer(faz: Promise<{ erro: string | null }>, sucesso: string): Promise<boolean> {
  const { erro } = await faz;
  if (erro) toast.error(erro);
  else toast.success(sucesso);
  return erro === null;
}

/** Um texto já escrito: copia-se, abre-se no email, e marca-se como enviado. A Olyvia não o envia sozinha. */
export function JanelaTexto({ texto, emailDaPessoa, fechar, enviado, voltar }: { texto: TextoPronto; emailDaPessoa?: string | null; fechar: () => void; enviado?: { rotulo: string; fazer: () => Promise<boolean> }; voltar?: () => void }) {
  const { config } = useConfigRh();
  const [corpo, setCorpo] = useState(texto.corpo);
  const [para, setPara] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState(false);
  const destino = para ?? (texto.para === "pessoa" ? emailDaPessoa : texto.para === "responsavel" ? "" : config.contactos[texto.para]) ?? "";
  const quem = texto.para === "pessoa" ? "a pessoa" : texto.para === "responsavel" ? "o responsável" : CONTACTOS.find((c) => c.id === texto.para)?.nome;
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(corpo);
      toast.success("Texto copiado");
    } catch {
      toast.error("O browser não deixou copiar. Selecione o texto e copie.");
    }
  };
  return (
    <JanelaForm
      titulo="Texto pronto a enviar" descricao={`Reveja e envie do seu email para ${quem}. A Olyvia não envia sozinha.`} erro={null} aGravar={aGravar} fechar={fechar} voltar={voltar} larga
      semGravar={!enviado} gravarRotulo={enviado?.rotulo}
      aoSubmeter={async () => {
        if (!enviado) return;
        setAGravar(true);
        const bem = await enviado.fazer();
        setAGravar(false);
        if (bem) fechar();
      }}
    >
      <Campo id="txt-para" rotulo="Para" ajuda={destino || texto.para === "pessoa" || texto.para === "responsavel" ? undefined : "Pode guardar este endereço em «Avisos e prazos», «Configurar»."}>
        <Input id="txt-para" type="email" className="h-11 rounded-2xl" value={destino} onChange={(e) => setPara(e.target.value)} placeholder="email" />
      </Campo>
      {texto.para === "medicina" && (!destino || ZONAS_MEDICINA.some((z) => z.id === destino.trim().toLowerCase())) ? <Pastilhas rotulo="Zona da consulta" valor={destino.trim().toLowerCase()} opcoes={ZONAS_MEDICINA} aoMudar={setPara} /> : null}
      <p className="break-words text-sm"><span className="font-semibold">Assunto:</span> {texto.assunto}</p>
      <Campo id="txt-corpo" rotulo="Texto"><Textarea id="txt-corpo" rows={14} className="rounded-2xl" value={corpo} onChange={(e) => setCorpo(e.target.value)} /></Campo>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" className={BOTAO} onClick={() => void copiar()}><Copy className="h-4 w-4" aria-hidden="true" />Copiar o texto</Button>
        <Button asChild variant="secondary" className={BOTAO}><a href={ligacaoEmail({ ...texto, corpo }, destino.trim())}><Mail className="h-4 w-4" aria-hidden="true" />Abrir no email</a></Button>
      </div>
    </JanelaForm>
  );
}

export const useFicheirosDaPessoa = (pessoaId: string) => useDaPessoa<FicheiroRh>("pessoas_ficheiros_rh", COLUNAS_FICHEIRO, pessoaId, "created_at");

/** Os ficheiros de uma linha (uma consulta, um acidente, um documento), com juntar, abrir e retirar. */
export function Ficheiros({ pessoaId, area, refId, todos, podeEditar, rotulo = "Juntar ficheiro" }: { pessoaId: string; area: AreaFicheiro; refId: string; todos: Leitura<FicheiroRh>; podeEditar: boolean; rotulo?: string }) {
  const { juntar, abrir, retirar } = useFicheirosRh(pessoaId);
  const entrada = useRef<HTMLInputElement>(null);
  const [aSubir, setASubir] = useState(false);
  const [aRetirar, setARetirar] = useState<string | null>(null);
  if (todos.estado !== "pronto") return todos.estado === "erro" ? <AvisoDeLeitura estado="erro" reler={todos.reler} /> : null;
  const meus = todos.dados.filter((f) => f.area === area && f.ref_id === refId);
  return (
    <div className="flex w-full flex-wrap items-center gap-2">
      {meus.map((f) => (
        <span key={f.id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-card pl-1 shadow-sm">
          <button type="button" className="inline-flex min-h-11 min-w-0 items-center gap-2 rounded-full px-3 text-sm font-medium hover:underline" onClick={() => void abrir(f.caminho).then((e) => e && toast.error(e))}>
            <FileText className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="max-w-[180px] truncate">{f.nome}</span>
          </button>
          {podeEditar ? (
            aRetirar === f.id
              ? <Button type="button" variant="ghost" className="min-h-11 rounded-full text-destructive" onClick={() => void dizer(retirar(f.id), "Ficheiro retirado").then(() => setARetirar(null))}>Retirar mesmo</Button>
              : <button type="button" aria-label={`Retirar ${f.nome}`} className="grid h-11 w-11 place-items-center rounded-full text-muted-foreground hover:text-destructive" onClick={() => setARetirar(f.id)}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
          ) : null}
        </span>
      ))}
      {podeEditar ? (
        <>
          <input ref={entrada} type="file" className="sr-only" tabIndex={-1} aria-label={rotulo} accept={ACEITA_FICHEIROS}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setASubir(true);
              await dizer(juntar(area, refId, f), "Ficheiro guardado");
              setASubir(false);
            }} />
          <Button type="button" variant="ghost" className={BOTAO} disabled={aSubir} onClick={() => entrada.current?.click()}><Paperclip className="h-4 w-4" aria-hidden="true" />{aSubir ? "A subir…" : rotulo}</Button>
        </>
      ) : null}
    </div>
  );
}

/** A caixa de um passo: 44 px de toque, com o visto. */
export function Visto({ feito, rotulo, disabled, onClick }: { feito: boolean; rotulo: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={feito} aria-label={rotulo} disabled={disabled} onClick={onClick} className="-m-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-full disabled:opacity-60">
      <span className={cn("grid h-6 w-6 place-items-center rounded-full transition-all duration-200", feito ? "scale-110 bg-emerald-600 text-white" : "bg-card shadow-[inset_0_0_0_2px_hsl(var(--muted-foreground)/0.45)]")}>{feito ? <Check className="h-4 w-4" aria-hidden="true" /> : null}</span>
    </button>
  );
}
