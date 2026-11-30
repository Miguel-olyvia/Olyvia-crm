/**
 * Enviar UM ficheiro de um tipo dado para um ativo, uma licença ou uma linha (P6): o campo do ficheiro com etiqueta própria, o botão e o estado do envio. Serve a lista de
 * «Documentos e fotos» (que escolhe o tipo) e o diálogo de desativar como perdido (que pede a participação). O envio, a verificação da assinatura real e a confirmação são da
 * Edge Function; aqui só se escolhe o ficheiro, se recusa cedo o que ela recusaria e se diz o resultado, na língua do utilizador.
 *
 * O estado do envio (a enviar, a verificar, enviado) diz-se num só aviso `role="status"`, sempre montado, SEM a percentagem (um leitor de ecrã anunciaria cada número); a percentagem
 * vê-se numa barra `<progress>`. Quem já tem um aviso de estado permanente (a secção de documentos, o diálogo de desativar) passa `aoMensagem` e o texto vai para lá, para não haver
 * dois avisos a anunciar; sem `aoMensagem` este componente mostra o seu. O erro (`role="alert"`) limpa-se ao escolher outro ficheiro e depois de um envio que correu: um erro antigo
 * nunca fica ao lado do resultado novo. Um erro nunca mostra o código em bruto: ou o texto do código, ou o texto geral do envio.
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useAnexarPatrimonio } from "@/hooks/ativos/useAnexarPatrimonio";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { AvisoAtivo } from "./AvisoAtivo";
import { ACEITA_ANEXO, chaveDoErroAnexo, type AlvoAnexo, type AnexoPatrimonio, type TipoAnexo } from "./lib/anexos";

interface Props {
  alvo: AlvoAnexo;
  alvoId: string;
  tipo: TipoAnexo;
  /** A etiqueta do campo do ficheiro (já traduzida, com os formatos e o limite). */
  rotulo: string;
  /** O texto do botão em repouso (já traduzido). */
  rotuloBotao: string;
  /** Identifica o campo (única na página). */
  idCampo: string;
  /** Depois de o servidor aceitar o ficheiro. */
  aoEnviado?: (anexo: AnexoPatrimonio) => void;
  /** O aviso de estado do envio (sem percentagem) vai para o aviso permanente de quem o recebe, em vez de se mostrar aqui. `null`: nada a dizer. */
  aoMensagem?: (mensagem: string | null) => void;
}

export function EnviarAnexoPatrimonio({ alvo, alvoId, tipo, rotulo, rotuloBotao, idCampo, aoEnviado, aoMensagem }: Props) {
  const { t } = useTranslation();
  const { envios, enviar, descartarEnvio, limparErros } = useAnexarPatrimonio();
  const entrada = useRef<HTMLInputElement>(null);
  const ocupado = useRef(false);
  const [ficheiro, setFicheiro] = useState<File | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState<string | null>(null);
  const [aEnviar, setAEnviar] = useState(false);

  const carregar = async () => {
    if (ocupado.current) return;
    setFeito(null);
    if (!ficheiro) {
      setErro(t("ativos.anexos.semFicheiro"));
      return;
    }
    setErro(null);
    ocupado.current = true;
    setAEnviar(true);
    try {
      const r = await enviar(alvo, alvoId, tipo, ficheiro);
      if (r.ok) {
        // Um envio que correu: nenhum erro antigo (de outro tipo, por exemplo) fica ao lado do «enviado».
        limparErros();
        setFeito(t("ativos.anexos.enviado", { nome: ficheiro.name }));
        setFicheiro(null);
        if (entrada.current) entrada.current.value = "";
        if (r.anexo) aoEnviado?.(r.anexo);
      } else {
        setErro(t(chaveDoErroAnexo(r.codigo, "anexo_falha_envio")));
      }
    } finally {
      ocupado.current = false;
      setAEnviar(false);
    }
  };

  // Um erro que o hook guardou (de um envio anterior) só se mostra se o ecrã não tiver já o do envio de agora: nunca dois avisos para a mesma falha.
  const errosAntigos = erro ? [] : Object.entries(envios).filter(([, e]) => e.fase === "erro");
  const aProgredir = aEnviar ? Object.values(envios).find((e) => e.fase === "a_enviar" || e.fase === "a_verificar") : undefined;
  const aVerificar = aProgredir?.fase === "a_verificar";
  // O texto do estado, sem a percentagem: o que se anuncia só muda quando muda a fase.
  const mensagem = aEnviar ? t(aVerificar ? "ativos.anexos.aVerificar" : "ativos.anexos.aEnviar") : feito;
  useEffect(() => {
    aoMensagem?.(mensagem);
  }, [mensagem, aoMensagem]);

  return (
    <div className="space-y-2">
      <div className="space-y-1.5">
        <label htmlFor={idCampo} className="block text-sm font-medium">{rotulo}</label>
        <input
          ref={entrada} id={idCampo} type="file" accept={ACEITA_ANEXO}
          onChange={(e) => { setFicheiro(e.target.files?.[0] ?? null); setErro(null); setFeito(null); limparErros(); }}
          className={cn("block w-full text-sm file:mr-3 file:min-h-10 file:rounded-md file:border file:bg-background file:px-3 file:text-sm", FOCO)}
        />
      </div>
      <Button type="button" variant="outline" onClick={() => void carregar()} disabled={aEnviar} className={cn("min-h-11", FOCO)}>
        {aEnviar ? t("ativos.anexos.aEnviar") : rotuloBotao}
      </Button>
      {aProgredir && !aVerificar && (
        <progress
          value={aProgredir.progresso} max={100} aria-label={t("ativos.anexos.progressoNome", { nome: aProgredir.nome })}
          className="block h-2 w-full overflow-hidden rounded-full"
        />
      )}
      {!aoMensagem && <p role="status" className={mensagem ? "text-sm text-muted-foreground" : "sr-only"}>{mensagem}</p>}
      {erro && <AvisoAtivo tom="erro" role="alert">{erro}</AvisoAtivo>}
      {errosAntigos.map(([id, e]) => (
        <div key={id} className="flex flex-wrap items-start gap-2">
          <AvisoAtivo tom="erro" role="alert" className="flex-1 text-sm">{t(chaveDoErroAnexo(e.codigoErro, "anexo_falha_envio"))}</AvisoAtivo>
          <Button type="button" variant="ghost" size="sm" aria-label={t("ativos.anexos.dispensarNome", { nome: e.nome })} onClick={() => descartarEnvio(id)} className={FOCO}>
            {t("ativos.anexos.dispensar")}
          </Button>
        </div>
      ))}
    </div>
  );
}
