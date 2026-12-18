// BMG-Services (18/12): o turno da área do técnico usa o «picar o ponto» do RH que já existe (O meu ponto › Picar): as picagens de hoje
// da pessoa (useAssiduidadeDaPessoa, rpc_hr_picar), o planeado e os locais de trabalho, e o mesmo botão (BotaoPicar: o sentido sai da
// última picagem, «Estou no local» obrigatório, sem confirmação). Aqui só muda a moldura: uma folha que sobe do fundo.
// O estado do ponto lê-se uma vez por ecrã (PontoDoDia) e os cartões dos turnos usam-no (usePonto).
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { Clock, LogIn, LogOut } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { BotaoPicar } from "@/components/rh-exemplo/assiduidade/BotaoPicar";
import { useAssiduidadeDaPessoa } from "@/components/rh-exemplo/hooks/useAssiduidadeDaPessoa";
import { LEITOR_PICAGENS, emVigor, hojeIso, horaCurta, sentidoSeguinte } from "@/components/rh-exemplo/lib/assiduidade";
import { leituraDoPlaneado } from "@/components/rh-exemplo/lib/planeadoDoDia";
import { GRADIENTE } from "@/components/rh-exemplo/visual/estilos";
import { useLocaisTrabalho } from "@/hooks/useLocaisTrabalho";
import { usePermissoesAssiduidade } from "@/hooks/usePermissoesAssiduidade";

export interface EstadoPonto {
  carregando: boolean;
  /** Tem hr.assiduidade.picar. */
  podePicar: boolean;
  /** O próximo sentido (o que o botão regista). */
  sentido: "entrada" | "saida";
  /** «Entrou às 08:02», «Saiu às 16:05», «Ainda não picou hoje». */
  texto: string;
  /** Está de serviço (a última picagem em vigor é uma entrada). */
  dentro: boolean;
  abrir: () => void;
}

const PontoCtx = createContext<EstadoPonto | null>(null);
/** O estado do ponto de hoje (null fora de PontoDoDia: sem turno hoje). */
export const usePonto = () => useContext(PontoCtx);

type Picagem = { hora_local: string; sentido: "entrada" | "saida"; data_local: string };

/** O texto do estado do ponto a partir das picagens de hoje em vigor (pura). */
export function textoDoPonto(picagens: readonly Pick<Picagem, "hora_local" | "sentido">[]): { texto: string; dentro: boolean } {
  const ord = [...picagens].sort((a, b) => a.hora_local.localeCompare(b.hora_local));
  const ult = ord[ord.length - 1];
  if (!ult) return { texto: "Ainda não picou hoje", dentro: false };
  return ult.sentido === "entrada"
    ? { texto: `Entrou às ${horaCurta(ult.hora_local)}`, dentro: true }
    : { texto: `Saiu às ${horaCurta(ult.hora_local)}`, dentro: false };
}

export function PontoDoDia({ pessoaId, aberto, aoMudarAberto, children }: { pessoaId: string; aberto: boolean; aoMudarAberto: (a: boolean) => void; children: ReactNode }) {
  const hoje = hojeIso();
  const janela = useMemo(() => ({ de: hoje, ate: hoje }), [hoje]);
  const assiduidade = useAssiduidadeDaPessoa(pessoaId, janela);
  const { permissoes, loading } = usePermissoesAssiduidade();
  const { locais } = useLocaisTrabalho({ apenasAtivos: true });
  const deHoje = useMemo(() => emVigor(assiduidade.picagens, LEITOR_PICAGENS).filter((p) => p.data_local === hoje), [assiduidade.picagens, hoje]);
  const planeadoDeHoje = useMemo(() => leituraDoPlaneado(assiduidade.planeado, hoje).intervalos, [assiduidade.planeado, hoje]);
  const { texto, dentro } = textoDoPonto(deHoje);
  const estado: EstadoPonto = {
    carregando: assiduidade.loading || loading,
    podePicar: permissoes.picar,
    sentido: sentidoSeguinte(deHoje),
    texto: assiduidade.picagensRecusadas ? "Sem acesso às picagens" : texto,
    dentro,
    abrir: () => aoMudarAberto(true),
  };
  return (
    <PontoCtx.Provider value={estado}>
      {children}
      <Sheet open={aberto} onOpenChange={aoMudarAberto}>
        <SheetContent side="bottom" className="max-h-[92dvh] overflow-y-auto rounded-t-3xl p-0">
          <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-muted-foreground/30" aria-hidden="true" />
          <div className="px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
            <SheetTitle className="flex items-center gap-2 text-xl font-semibold tracking-tight"><Clock className="h-5 w-5 text-primary" aria-hidden="true" />Picar o ponto</SheetTitle>
            <SheetDescription className="text-[15px] text-muted-foreground">{estado.texto}. O registo vai para o RH, como em «O meu ponto».</SheetDescription>
            <div className={cn("relative mt-4 overflow-hidden rounded-[28px] px-5 py-6 text-white shadow-[0_18px_48px_hsl(var(--primary)/0.3)]", GRADIENTE)}>
              {permissoes.picar ? (
                <BotaoPicar
                  picagensDeHoje={deHoje} planeadoDeHoje={planeadoDeHoje} locais={locais} podePicar={permissoes.picar} aGravar={assiduidade.saving}
                  idPrefixo="bmg-tecnico-picar"
                  onPicar={async (a) => {
                    const erro = await assiduidade.picar({ sentido: a.sentido, localId: a.localId, latitude: a.latitude, longitude: a.longitude, precisaoMetros: a.precisaoMetros, origem: "web" });
                    if (!erro) aoMudarAberto(false);
                    return erro;
                  }}
                />
              ) : (
                <p className="text-[15px] font-medium">A sua conta não tem a permissão de picar o ponto (RH › Assiduidade › Picar). Peça-a a quem gere os perfis.</p>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </PontoCtx.Provider>
  );
}

/** A linha do estado do ponto no cartão do turno. */
export function EstadoDoPonto({ p }: { p: EstadoPonto }) {
  const Icone = p.dentro ? LogIn : LogOut;
  return (
    <p className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium", p.dentro ? "bg-success/10 text-success" : "bg-muted text-muted-foreground")} role="status">
      <Icone className="h-3.5 w-3.5" aria-hidden="true" />{p.carregando ? "A ler o ponto…" : p.texto}
    </p>
  );
}
