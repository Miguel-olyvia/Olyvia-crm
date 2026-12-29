// Tudo o que está por fazer, pela urgência. Cada aviso abre o sítio onde se resolve; a maior parte fecha-se sozinha.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, MailWarning, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PilulaRh } from "@/components/rh-exemplo/visual/PilulaRh";
import { chipRh } from "@/components/rh-exemplo/visual/estilos";
import { hojeEmLisboa } from "@/lib/hr/periodoFolha";
import { cn } from "@/lib/utils";
import { Campo } from "../../pecas";
import { JanelaForm } from "../../contratos/JanelaForm";
import { lerTudo, useAcoesRh, useConfigRh, useLeitura } from "../dadosRh";
import { Alerta, AvisoDeLeitura, BOTAO, dizer, Seccao } from "../pecasRh";
import { COLUNAS_AVISO } from "../processos/AvisosDaPessoa";
import { agrupar, contarTipos, dataPorExtenso, nomeDoTipo, prazoEmPalavras, type AvisoRh } from "../regrasAvisos";
import { somarDias } from "../regrasSaida";

export function ListaAvisos({ tipoInicial }: { tipoInicial: string | null }) {
  const hoje = hojeEmLisboa();
  const abertos = useLeitura<AvisoRh>(["hr_avisos", "abertos"], (org) => lerTudo<AvisoRh>("hr_avisos", COLUNAS_AVISO, (q) => q.eq("organization_id", org).eq("estado", "aberto").order("data_limite", { ascending: true })));
  const [verFeitos, setVerFeitos] = useState(false);
  const feitos = useLeitura<AvisoRh>(["hr_avisos", "feitos"], (org) => lerTudo<AvisoRh>("hr_avisos", COLUNAS_AVISO, (q) => q.eq("organization_id", org).eq("estado", "tratado").gte("tratado_em", `${somarDias(hoje, -60)}T00:00:00Z`).order("tratado_em", { ascending: false })), verFeitos);
  const { org, chamar } = useAcoesRh();
  const cfg = useConfigRh();
  const [tipo, setTipo] = useState<string | null>(tipoInicial);
  const [feito, setFeito] = useState<{ a: AvisoRh; nota: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState(false);
  const [semAtualizar, setSemAtualizar] = useState<string | null>(null);

  // Ao abrir, a base volta a ver o que falta: não se espera pela passagem da noite.
  const visto = useRef<string | null>(null);
  useEffect(() => {
    if (!org || visto.current === org || abertos.estado !== "pronto") return;
    visto.current = org;
    void chamar("rpc_hr_avisos_atualizar", { p_organization_id: org }).then((r) => setSemAtualizar(r.erro));
  }, [org, chamar, abertos.estado]);

  if (abertos.estado !== "pronto") return <Seccao titulo="A tratar"><AvisoDeLeitura estado={abertos.estado} reler={abertos.reler} /></Seccao>;
  const tipos = contarTipos(abertos.dados);
  const ativo = tipos.some((t) => t.id === tipo) ? tipo : null;
  const grupos = agrupar(ativo ? abertos.dados.filter((a) => a.tipo === ativo) : abertos.dados, hoje);
  const comErro = abertos.dados.filter((a) => a.email_erro);
  const motivos = [...new Set(comErro.map((a) => a.email_erro as string))];
  // Um pedido de envio que nem chegou à função não deixa erro nenhum: dá-se por ele quando o aviso envelhece sem seguir.
  const parados = cfg.config.emails_ativos && comErro.length === 0 ? abertos.dados.filter((a) => !a.email_em && a.created_at && a.created_at.slice(0, 10) <= somarDias(hoje, -2)).length : 0;
  return (
    <div className="space-y-4">
      {semAtualizar ? <Alerta>A lista pode não estar atualizada. {semAtualizar}</Alerta> : null}
      {cfg.config.volta_erros.length > 0 ? <Alerta>Isto não correu bem na última atualização: {cfg.config.volta_erros.join("; ")}. O resto está em dia.</Alerta> : null}
      {comErro.length > 0 ? <Alerta><MailWarning className="mr-1 inline h-4 w-4" aria-hidden="true" />{comErro.length === 1 ? "Um aviso não seguiu" : `${comErro.length} avisos não seguiram`} por email. Continuam aqui. {motivos.slice(0, 2).join(" ")}</Alerta> : null}
      {parados > 0 ? <Alerta><MailWarning className="mr-1 inline h-4 w-4" aria-hidden="true" />{parados === 1 ? "Um aviso está" : `${parados} avisos estão`} por enviar há mais de 2 dias. O envio de emails ainda não está ligado no servidor.</Alerta> : null}
      {tipos.length > 1 ? (
        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="Filtrar por assunto">
          <button type="button" aria-pressed={!ativo} className={cn(chipRh(!ativo), "min-h-11 shrink-0")} onClick={() => setTipo(null)}>Todos {abertos.dados.length}</button>
          {tipos.map((t) => <button key={t.id} type="button" aria-pressed={ativo === t.id} className={cn(chipRh(ativo === t.id), "min-h-11 shrink-0")} onClick={() => setTipo(t.id)}>{t.nome} {t.n}</button>)}
        </div>
      ) : null}
      {cfg.estado !== "pronto" ? <AvisoDeLeitura estado={cfg.estado} reler={cfg.reler} />
        : !cfg.existe ? <Alerta>Os avisos ainda não estão ligados nesta empresa. Abra «Configurar» e grave os prazos.</Alerta>
          : grupos.length === 0 ? <Seccao titulo="Está tudo tratado" texto={cfg.config.emails_ativos ? "Quando houver alguma coisa com prazo, aparece aqui e segue por email." : "Quando houver alguma coisa com prazo, aparece aqui. Os emails estão desligados."} /> : null}
      {grupos.map((g) => (
        <Seccao key={g.id} titulo={g.nome} acoes={<PilulaRh tom={g.id === "atrasado" ? "perigo" : g.id === "semana" ? "aviso" : "neutro"}>{g.avisos.length}</PilulaRh>}>
          <ul className="divide-y divide-border/50">
            {g.avisos.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="font-semibold">{a.titulo}</p>
                  <p className="text-sm text-muted-foreground">{a.mensagem}</p>
                  <p className={cn("mt-1 text-sm", g.id === "atrasado" && "font-semibold text-destructive")}>{prazoEmPalavras(a.data_limite, hoje)}<span className="font-normal text-muted-foreground"> · {nomeDoTipo(a.tipo)}</span></p>
                </div>
                <div className="flex gap-1">
                  <Button type="button" variant="ghost" className={BOTAO} onClick={() => { setErro(null); setFeito({ a, nota: "" }); }}><Check className="h-4 w-4" aria-hidden="true" />Feito</Button>
                  {a.link ? <Button asChild variant="secondary" className={BOTAO}><Link to={a.link}>Abrir<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link></Button> : null}
                </div>
              </li>
            ))}
          </ul>
        </Seccao>
      ))}
      <p className="px-1 text-sm text-muted-foreground">Os avisos de saúde e de documentos só aparecem a quem tem essa permissão.</p>
      <Button type="button" variant="ghost" className={BOTAO} aria-expanded={verFeitos} onClick={() => setVerFeitos((x) => !x)}>{verFeitos ? "Esconder os tratados" : "Ver os tratados"}</Button>
      {verFeitos ? (
        <Seccao titulo="Tratados" texto="Nos últimos 60 dias">
          <AvisoDeLeitura estado={feitos.estado} reler={feitos.reler} />
          {feitos.estado === "pronto" && feitos.dados.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há nenhum.</p> : null}
          <ul className="divide-y divide-border/50">
            {feitos.dados.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1 basis-56"><p className="font-medium">{a.titulo}</p><p className="text-sm text-muted-foreground">{a.tratado_em ? `Tratado a ${dataPorExtenso(a.tratado_em)}` : ""}{a.nota ? `. ${a.nota}` : ""}</p></div>
                <Button type="button" variant="ghost" className={BOTAO} onClick={() => void dizer(chamar("rpc_hr_aviso_tratar", { p_id: a.id, p_tratado: false, p_nota: null }), "O aviso voltou à lista")}><RotateCcw className="h-4 w-4" aria-hidden="true" />Voltar a abrir</Button>
              </li>
            ))}
          </ul>
        </Seccao>
      ) : null}
      {feito ? (
        <JanelaForm titulo="Marcar como feito" descricao={feito.a.titulo} erro={erro} aGravar={aGravar} fechar={() => setFeito(null)} gravarRotulo="Está feito"
          aoSubmeter={async () => {
            setAGravar(true);
            const r = await chamar("rpc_hr_aviso_tratar", { p_id: feito.a.id, p_tratado: true, p_nota: feito.nota.trim() || null });
            setAGravar(false);
            if (r.erro) setErro(r.erro);
            else setFeito(null);
          }}>
          <Campo id="av-nota" rotulo="Nota (opcional)"><Textarea id="av-nota" rows={3} maxLength={500} className="rounded-2xl" value={feito.nota} onChange={(e) => setFeito({ ...feito, nota: e.target.value })} /></Campo>
        </JanelaForm>
      ) : null}
    </div>
  );
}
