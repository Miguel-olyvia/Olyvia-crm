// O cabeçalho da ficha de RH, no padrão da ficha de Pessoas: avatar (fotografia ou iniciais), nome, a linha "Cargo · Filial",
// os estados (acesso e contrato, sempre em texto), a navegação "n de N" e Fechar, os mosaicos da ficha 360° e por baixo as ações.
// Aspeto novo (lote 2): um herói escuro com o brilho da marca, o avatar grande em gradiente e as pílulas por cima. A ordem no
// documento é a mesma de antes (avatar, título, descrição, estados, navegação, ações).
import type { ReactNode } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { iniciaisDoNome } from "@/components/rh-exemplo/lib/anexosAdmissao";
import type { EstadoContratoDerivado } from "@/components/rh-exemplo/lib/estadoContrato";
import type { Pessoa } from "@/components/rh-exemplo/tipos";
import { GRADIENTE, HERO_ESCURO, PILULA_HERO, PILULA_HERO_TONS } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { BotoesNavegacao } from "./BotoesNavegacao";
import type { TeclaNavegacao, Vizinhas } from "./navegacao";

interface CabecalhoFichaRhProps {
  pessoa: Pessoa;
  /** "Cargo · Filial do organograma", já montado. */
  subtitulo: string;
  fotografiaUrl: string | null | undefined;
  temConta: boolean;
  /** A conta ligada foi desativada em Utilizadores (a ligação continua): mostra «Inativo» em vez de «Ativo». */
  contaInativa?: boolean;
  /** `null` quando quem olha não pode ver vínculos (não se inventa "Sem contrato"). */
  estadoContrato: EstadoContratoDerivado | null;
  vizinhas: Vizinhas;
  aoIr: (id: string, qual: TeclaNavegacao) => void;
  /** As ações da ficha (`AcoesFicha`), que ficam no fundo do herói. */
  acoes?: ReactNode;
  /** Ficha 360°: os mosaicos (antiguidade, contrato, custo, férias) por baixo do nome, já preparados por quem chama. */
  indicadores?: ReactNode;
}

/** O brilho rosa no canto do herói (decorativo). */
function Brilho() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute -right-36 -top-56 size-[420px] rounded-full"
      style={{ background: "radial-gradient(circle, hsl(340 82% 52% / 0.55), hsl(262 83% 58% / 0) 70%)" }}
    />
  );
}

export function CabecalhoFichaRh({ pessoa, subtitulo, fotografiaUrl, temConta, contaInativa = false, estadoContrato, vizinhas, aoIr, acoes, indicadores }: CabecalhoFichaRhProps) {
  const { t } = useTranslation();
  const acessoAtivo = temConta && !contaInativa;
  const chaveAcesso = !temConta ? "hr.estadoAcesso.semConta" : contaInativa ? "hr.estadoAcesso.inativo" : "hr.estadoAcesso.ativo";
  return (
    <SheetHeader className={cn(HERO_ESCURO, "space-y-0 p-5 text-left sm:p-6")}>
      <Brilho />
      <div className="relative z-[1] flex flex-wrap items-start gap-x-5 gap-y-3">
        <Avatar className="h-16 w-16 rounded-[22px] shadow-[0_0_0_5px_rgba(255,255,255,0.08),0_14px_30px_hsl(340_82%_52%/0.4)] sm:h-[84px] sm:w-[84px] sm:rounded-[26px]">
          {/* Decorativa: o nome está no título logo a seguir. */}
          {fotografiaUrl && <AvatarImage src={fotografiaUrl} alt="" className="object-cover" />}
          <AvatarFallback aria-hidden="true" className={cn(GRADIENTE, "rounded-[inherit] text-2xl font-extrabold text-white sm:text-[30px]")}>
            {iniciaisDoNome(pessoa.nome_completo)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-40 flex-1 space-y-2">
          <SheetTitle asChild className="text-[28px] font-extrabold leading-[1.05] tracking-[-0.035em] text-white sm:text-[34px]">
            <h1 tabIndex={-1} data-titulo-ficha className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-white/70">
              {pessoa.nome_completo}
            </h1>
          </SheetTitle>
          <SheetDescription className="text-[15px] text-[#DCD0F0]">{subtitulo}</SheetDescription>
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn(PILULA_HERO, acessoAtivo ? PILULA_HERO_TONS.cheia : PILULA_HERO_TONS.vidro)}>
              {t(chaveAcesso)}
            </span>
            {estadoContrato && (
              <span className={cn(PILULA_HERO, estadoContrato === "em_curso" ? PILULA_HERO_TONS.cheia : PILULA_HERO_TONS.acento)}>
                {t(`hr.estadoContrato.${estadoContrato}`)}
              </span>
            )}
            {pessoa.estado_registo === "arquivado" && (
              <span className={cn(PILULA_HERO, PILULA_HERO_TONS.vidro)}>{t("hr.estadoRegisto.arquivado")}</span>
            )}
          </div>
        </div>
        <BotoesNavegacao vizinhas={vizinhas} aoIr={aoIr} />
      </div>
      {/* Com a ficha larga, os mosaicos e as ações ficam na mesma linha; em ecrã estreito, um por baixo do outro. */}
      {(indicadores || acoes) && (
        <div className="relative z-[1] flex flex-col gap-5 pt-5 xl:flex-row xl:items-end xl:justify-between">
          {indicadores && <div className="min-w-0 xl:flex-1">{indicadores}</div>}
          {acoes && <div className="xl:shrink-0">{acoes}</div>}
        </div>
      )}
    </SheetHeader>
  );
}
