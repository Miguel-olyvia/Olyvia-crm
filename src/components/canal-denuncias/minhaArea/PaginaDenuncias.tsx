// «Denúncias» em «A minha área»: UMA página para denunciar e acompanhar. O botão «Nova denúncia» abre o assistente num
// painel lateral; as abas são «As minhas (identificadas)» (lista da própria pessoa, na organização ativa) e «Anónimas»
// (acompanhar com código e PIN). A aba escolhida vive no endereço (`?aba=`) e `?nova=1` abre já o painel (é para onde
// leva o antigo endereço /rh-exemplo/denunciar).
import { useRef, useState, type CSSProperties } from "react";
import { Plus } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Aba, ListaAbas, Tabs, TabsContent } from "@/components/ficha-comum/AbasSublinhadas";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { CabecalhoPagina } from "../comum/CabecalhoPagina";
import { useFonte } from "../dados/fonte";
import type { PessoaLigada } from "../lib/pessoaLigada";
import { AbaAnonimas } from "./AbaAnonimas";
import { AbaIdentificadas } from "./AbaIdentificadas";
import { PainelNovaDenuncia } from "./PainelNovaDenuncia";

interface PaginaDenunciasProps {
  organizacaoId: string;
  organizacaoNome: string;
  pessoa: PessoaLigada;
}

const ABAS = ["identificadas", "anonimas"] as const;

// Aspeto (lote 4), o mesmo das outras páginas de «A minha área» do RH. As classes vivem aqui (o canal não importa do RH, ver
// semBase.test.ts) e são só apresentação: o cabeçalho partilhado (`comum/CabecalhoPagina`, que a gestão também usa e não se
// altera) fica dentro de um herói com o gradiente da marca e ganha texto branco por herança; as migalhas, a ligação, o título,
// o subtítulo e a organização são os mesmos.
const HEROI = cn(
  "relative overflow-hidden rounded-3xl bg-[image:var(--gradient-primary)] px-6 py-7 text-white sm:px-9 sm:py-9",
  "shadow-[0_18px_40px_hsl(var(--primary)/0.28)] animate-in fade-in-0 slide-in-from-bottom-2 duration-300 ease-out motion-reduce:animate-none",
  "[&_header]:relative [&_header]:z-[1] [&_header]:items-end [&_header]:gap-y-5",
  "[&_nav_ol]:text-white [&_nav_li[aria-current]]:font-semibold [&_nav_li[aria-current]]:text-white",
  "[&_nav_a]:underline-offset-4 [&_nav_a:hover]:text-white [&_nav_a:hover]:underline",
  "[&_nav_a:focus-visible]:ring-white [&_nav_a:focus-visible]:ring-offset-primary",
  "[&_h1]:text-4xl [&_h1]:font-extrabold [&_h1]:leading-none [&_h1]:tracking-[-0.04em] [&_h1]:text-white sm:[&_h1]:text-[56px]",
  "[&_header_p]:text-[15px] [&_header_p]:text-white [&_header_p>svg]:text-white",
);

/** A grelha ténue por cima do gradiente (decorativa), igual à do herói do RH. */
const GRELHA: CSSProperties = {
  backgroundImage:
    "linear-gradient(rgba(255,255,255,.09) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.09) 1px, transparent 1px)",
  backgroundSize: "28px 28px",
  WebkitMaskImage: "linear-gradient(90deg, transparent 20%, #000)",
  maskImage: "linear-gradient(90deg, transparent 20%, #000)",
};

/**
 * O botão principal em cima do gradiente: continua a ser o primário do Button (cor da marca), com contorno branco e
 * sombra para se destacar do fundo; sobe ligeiramente ao passar.
 */
const BOTAO_BRANCO = cn(
  "min-h-11 rounded-xl border-2 border-white/90 px-[18px] font-bold shadow-[0_6px_20px_rgba(31,11,65,0.35)]",
  "transition-all duration-200 hover:-translate-y-px hover:shadow-[0_10px_26px_rgba(31,11,65,0.45)]",
  "motion-reduce:transition-none motion-reduce:hover:translate-y-0",
  "focus-visible:ring-white focus-visible:ring-offset-primary",
);

/** Os separadores em pílula do RH por cima das abas sublinhadas (só classes; o Radix trata das setas e do estado). */
const LISTA_PILULA = "w-full max-w-full gap-1 rounded-2xl border border-border bg-card p-[5px] text-foreground/80 shadow-[0_1px_2px_hsl(var(--primary)/0.06)] sm:w-fit";
const ABA_PILULA = cn(
  "min-h-[42px] rounded-xl border-0 px-[18px] font-semibold text-foreground/75 hover:bg-muted hover:text-foreground",
  "focus-visible:ring-0 focus-visible:outline-primary focus-visible:outline-offset-2 dark:focus-visible:outline-violet-300",
  "data-[state=active]:bg-[image:var(--gradient-primary)] data-[state=active]:font-semibold data-[state=active]:text-white dark:data-[state=active]:text-white",
  "data-[state=active]:shadow-[0_6px_18px_hsl(var(--primary)/0.3)]",
);
type AbaDenuncias = (typeof ABAS)[number];

export function PaginaDenuncias({ organizacaoId, organizacaoNome, pessoa }: PaginaDenunciasProps) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [painelAberto, setPainelAberto] = useState(params.get("nova") === "1");
  const botao = useRef<HTMLButtonElement>(null);
  const leitura = useFonte().useMinhas(organizacaoId, pessoa.id);
  const minhas = leitura.dados;
  const aba: AbaDenuncias = ABAS.find((a) => a === params.get("aba")) ?? "identificadas";

  const mudarAba = (v: string): void => setParams({ aba: v }, { replace: true });
  const fechar = (): void => {
    setPainelAberto(false);
    if (params.has("nova")) setParams(Object.fromEntries([...params].filter(([k]) => k !== "nova")), { replace: true });
  };
  const acompanhar = (anonima: boolean): void => {
    setPainelAberto(false);
    setParams({ aba: anonima ? "anonimas" : "identificadas" }, { replace: true });
  };
  const abrirPainel = (): void => setPainelAberto(true);

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <div className={HEROI}>
        <span aria-hidden="true" className="pointer-events-none absolute inset-0" style={GRELHA} />
        <CabecalhoPagina
          titulo={t("cdm.minhas.titulo")}
          subtitulo={t("cdm.minhas.subtitulo")}
          raiz={{ rotulo: t("sidebar.rhExemploEu"), to: "/rh-exemplo/documentos" }}
          organizacao={organizacaoNome}
          acoes={
            <Button ref={botao} type="button" className={BOTAO_BRANCO} onClick={abrirPainel}>
              <Plus aria-hidden="true" />
              {t("cdm.denunciar.botao")}
            </Button>
          }
        />
      </div>
      <Tabs value={aba} onValueChange={mudarAba} className="max-w-4xl space-y-5">
        <ListaAbas aria-label={t("cdm.minhas.abas")} className={LISTA_PILULA}>
          <Aba value="identificadas" rotulo={t("cdm.minhas.identificadas")} contador={leitura.estado === "ok" ? minhas.length : undefined} className={ABA_PILULA} />
          <Aba value="anonimas" rotulo={t("cdm.minhas.anonimas")} className={ABA_PILULA} />
        </ListaAbas>
        <TabsContent value="identificadas" className="mt-0"><AbaIdentificadas denuncias={minhas} estado={leitura.estado} onTentar={leitura.recarregar} onNova={abrirPainel} /></TabsContent>
        <TabsContent value="anonimas" className="mt-0"><AbaAnonimas organizacaoId={organizacaoId} /></TabsContent>
      </Tabs>
      <PainelNovaDenuncia
        aberto={painelAberto}
        onFechar={fechar}
        onAcompanhar={acompanhar}
        organizacaoId={organizacaoId}
        pessoa={pessoa}
        devolverFoco={() => botao.current?.focus()}
      />
    </div>
  );
}
