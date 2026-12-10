/**
 * Picar: um botao grande, e um so.
 *
 * O SENTIDO NAO SE PERGUNTA
 * -------------------------
 * O ecra ja sabe: se a ultima picagem em vigor do dia foi uma entrada, o botao
 * regista a saida; sem nenhuma, regista a entrada. Pedir a quem esta a chegar
 * ao servico que escolha "entrada" num selector e atrito por atrito.
 *
 * NAO HA CONFIRMACAO
 * ------------------
 * Nenhum dialogo, nenhum "tem a certeza". A rede de seguranca de uma picagem
 * errada e a CORRECCAO -- que fica com autor, motivo e rasto -- e nao um passo
 * a mais para as noventa e nove vezes em que esta certa.
 *
 * O LOCAL VEM DO PLANEADO E FICA EDITAVEL
 * ---------------------------------------
 * Pre-selecciona-se o local do intervalo planeado que contem a hora actual --
 * que e tambem o que a RPC vai ligar. Fica editavel porque quem trabalha em
 * dois sitios no mesmo dia e o caso central deste modulo, e nao a excepcao.
 *
 * A LOCALIZACAO E SIMULADA, E EXIGIDA (fluxo 5)
 * -------------------------------------------
 * Picar exige dizer onde se esta: «Estou no local» ou «Estou fora do local», num seletor de exemplo (nunca se pede
 * localizacao ao navegador). Sem escolher, o botao recusa. A mais de 200 m do local a picagem grava na mesma e
 * fica marcada «fora do local» para o RH ver no alerta do fim do dia.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LogIn, LogOut, Loader2 } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { EscolhaDeLocalizacao } from "@/components/rh-exemplo/fluxosB/alertas/EscolhaDeLocalizacao";
import { agoraHoraLocal, horaCurta, sentidoSeguinte } from "@/components/rh-exemplo/lib/assiduidade";
import { avaliarPicagem, referenciaDoLocal, type EscolhaLocalizacao } from "@/components/rh-exemplo/lib/picagemLocal";
import { planeadoQueContemHora } from "@/components/rh-exemplo/lib/planeadoDoDia";
import type { Picagem, SentidoPicagem } from "@/components/rh-exemplo/tiposAssiduidade";
import type { HorarioPlaneado, LocalTrabalho } from "@/components/rh-exemplo/tipos";

const SEM_LOCAL = "__sem_local__";

interface BotaoPicarProps {
  /** As picagens de hoje JA em vigor. O sentido sai da ultima. */
  picagensDeHoje: Picagem[];
  planeadoDeHoje: HorarioPlaneado[];
  locais: LocalTrabalho[];
  podePicar: boolean;
  aGravar: boolean;
  onPicar: (args: {
    sentido: SentidoPicagem;
    localId: string | null;
    latitude: number | null;
    longitude: number | null;
    precisaoMetros: number | null;
  }) => Promise<string | null>;
  idPrefixo?: string;
}

export function BotaoPicar({
  picagensDeHoje,
  planeadoDeHoje,
  locais,
  podePicar,
  aGravar,
  onPicar,
  idPrefixo = "hr-picar",
}: BotaoPicarProps) {
  const { t } = useTranslation();
  const [agora, setAgora] = useState(() => agoraHoraLocal());
  const [localEscolhido, setLocalEscolhido] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState("");
  const [onde, setOnde] = useState<EscolhaLocalizacao | null>(null);
  const [ultimaForaDoLocal, setUltimaForaDoLocal] = useState<number | null>(null);
  const [alerta, setAlerta] = useState<{ texto: string; seq: number } | null>(null);
  const tocado = useRef(false);

  // O relogio anda: quem olha para o ecra antes de picar tem de ver a hora que
  // vai ficar gravada, e nao a de quando abriu a pagina.
  useEffect(() => {
    const timer = window.setInterval(() => setAgora(agoraHoraLocal()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const planeadoAgora = useMemo(
    () => planeadoQueContemHora(planeadoDeHoje, agora),
    [planeadoDeHoje, agora],
  );

  // Enquanto ninguem mexer no selector, o local segue o planeado; a partir do
  // momento em que alguem escolhe, a escolha manda.
  const localEfectivo = tocado.current ? localEscolhido : (planeadoAgora?.local_id ?? null);

  const sentido = sentidoSeguinte(picagensDeHoje);
  const eEntrada = sentido === "entrada";

  const picar = async () => {
    const referencia = referenciaDoLocal(locais.find((local) => local.id === localEfectivo) ?? null);
    const avaliacao = avaliarPicagem(onde, referencia);
    if (avaliacao.ok === false) {
      const mensagem = t(avaliacao.erro);
      setAlerta((anterior) => ({ texto: mensagem, seq: (anterior?.seq ?? 0) + 1 }));
      toast.error(mensagem);
      return;
    }
    setAlerta(null);
    const { localizacao } = avaliacao;
    const erro = await onPicar({
      sentido,
      localId: localEfectivo,
      latitude: localizacao.latitude,
      longitude: localizacao.longitude,
      precisaoMetros: null,
    });
    if (erro) {
      toast.error(t(erro));
      return;
    }
    setUltimaForaDoLocal(localizacao.fora ? localizacao.distanciaM : null);
    const hora = agoraHoraLocal();
    const mensagem = eEntrada
      ? t("hr.assiduidade.picar.entradaRegistada", { hora })
      : t("hr.assiduidade.picar.saidaRegistada", { hora });
    setAnuncio(mensagem);
    toast.success(mensagem);
  };

  if (!podePicar) return null;

  const idLocal = `${idPrefixo}-local`;

  // Aspeto (lote 4): em cima do gradiente do cartão de picar. À esquerda a hora, o local e onde se está; à direita o botão
  // redondo branco, que fica por último (é a ação final). Os textos, os campos e o que cada um faz são os mesmos.
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-7 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <p className="text-3xl font-extrabold leading-tight tracking-[-0.03em] tabular-nums [text-shadow:0_8px_30px_rgba(31,11,65,0.25)] sm:text-5xl">
            {t("hr.assiduidade.picar.agoraSao", { hora: agora })}
          </p>

          <div className="max-w-sm space-y-2">
            <Label htmlFor={idLocal} className="block text-[13px] font-semibold text-white">
              {t("hr.assiduidade.picar.local")}
            </Label>
            <Select
              value={localEfectivo ?? SEM_LOCAL}
              onValueChange={(valor) => {
                tocado.current = true;
                setLocalEscolhido(valor === SEM_LOCAL ? null : valor);
              }}
            >
              <SelectTrigger
                id={idLocal}
                className="h-12 rounded-xl border-white/60 bg-white text-[15px] font-semibold text-violet-950 focus:ring-white focus:ring-offset-primary dark:border-white/60 dark:bg-white dark:text-violet-950"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SEM_LOCAL}>{t("hr.assiduidade.semLocal")}</SelectItem>
                {locais.map((local) => (
                  <SelectItem key={local.id} value={local.id}>
                    {local.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {planeadoAgora && (
              <p className="text-sm font-medium text-white">
                {t("hr.assiduidade.picar.doPlaneado", {
                  inicio: horaCurta(planeadoAgora.hora_inicio),
                  fim: horaCurta(planeadoAgora.hora_fim),
                })}
              </p>
            )}
          </div>

          <EscolhaDeLocalizacao valor={onde} onChange={setOnde} idPrefixo={idPrefixo} />
        </div>

        <div className="flex shrink-0 justify-center lg:px-6">
          <Button
            type="button"
            size="lg"
            className={cn(
              "h-16 w-full rounded-2xl border border-white bg-white text-base font-extrabold text-violet-700",
              "shadow-[0_0_0_10px_rgba(255,255,255,0.14),0_18px_40px_rgba(31,11,65,0.3)]",
              "transition-transform duration-200 hover:bg-white hover:text-violet-800 motion-safe:hover:scale-[1.02]",
              "focus-visible:ring-white focus-visible:ring-offset-4 focus-visible:ring-offset-primary",
              "disabled:opacity-80 [&_svg]:size-5 lg:[&_svg]:size-7",
              "dark:bg-white dark:text-violet-700 dark:hover:bg-white dark:hover:text-violet-800",
              "lg:size-[208px] lg:flex-col lg:gap-2 lg:rounded-full lg:text-lg",
              "lg:shadow-[0_0_0_14px_rgba(255,255,255,0.16),0_0_0_30px_rgba(255,255,255,0.08),0_18px_40px_rgba(31,11,65,0.3)]",
            )}
            disabled={aGravar}
            onClick={() => void picar()}
          >
            {aGravar ? (
              <Loader2 className="animate-spin" />
            ) : eEntrada ? (
              <LogIn />
            ) : (
              <LogOut />
            )}
            {eEntrada ? t("hr.assiduidade.picar.entrar") : t("hr.assiduidade.picar.sair")}
          </Button>
        </div>
      </div>

      <p aria-live="polite" className="sr-only">
        {anuncio}
      </p>
      {alerta && (
        <p
          key={alerta.seq}
          role="alert"
          className="rounded-xl bg-white px-3.5 py-2.5 text-sm font-semibold text-red-700 shadow-sm dark:bg-white dark:text-red-700"
        >
          {alerta.texto}
        </p>
      )}
      {ultimaForaDoLocal !== null && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm font-semibold text-amber-900 dark:border-amber-300 dark:bg-amber-50 dark:text-amber-900">
          {t("rhExemplo.pic.marcadaForaDoLocal", { metros: String(ultimaForaDoLocal) })}
        </p>
      )}
    </div>
  );
}
