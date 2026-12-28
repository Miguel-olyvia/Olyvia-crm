// As janelas e as linhas que a equipa e o fornecedor partilham: juntar um serviço, juntar um técnico, dizer porquê.
import { useState, type ReactNode } from "react";
import { Mail, Package, Phone, Wrench } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { mensagemErro } from "@/hooks/bms/useBms";
import type { Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { ASPETO_SERVICO, Campo, Chip, EscolhaCartoes, Pastilhas, TOM } from "../pecas";
import {
  ASPETO_SERVICO_FORNECEDOR, ASPETO_TECNICO, UNIDADES, erroServico, erroTecnico, formServico, formTecnico, nomeDoServico, precoTexto,
  type EstadoTecnico, type FormServico, type FormTecnico, type ServicoFornecedor, type TecnicoFornecedor,
} from "./regrasFornecedores";

const CARTOES_SERVICO = (["limpeza", "manutencao", "concierge"] as const).map((id) => ({ id, nome: nomeDoServico(id), ...ASPETO_SERVICO[id] }));

/** Grava e fecha; se falhar, a janela fica aberta e diz porquê. */
// eslint-disable-next-line react-refresh/only-export-components
export function useGravarJanela(fechar: () => void) {
  const [erro, setErro] = useState<string | null>(null), [aGravar, setAGravar] = useState(false);
  const gravar = async (falta: string | null, fazer: () => Promise<unknown>) => {
    if (falta) return setErro(falta);
    setErro(null); setAGravar(true);
    try { await fazer(); fechar(); } catch (e) { setErro(mensagemErro(e)); setAGravar(false); }
  };
  return { erro, aGravar, gravar };
}

export function JanelaServico({ servico: s, nota, gravar: aoGravar, fechar, acaoExtra }: { servico: ServicoFornecedor | null; nota?: string; gravar: (f: FormServico) => Promise<unknown>; fechar: () => void; acaoExtra?: ReactNode }) {
  const [f, setF] = useState(() => formServico(s)), { erro, aGravar, gravar } = useGravarJanela(fechar), muda = (x: Partial<FormServico>) => setF((a) => ({ ...a, ...x }));
  return (
    <JanelaForm titulo={s ? "Mudar o serviço" : "Juntar um serviço"} descricao={nota} erro={erro} aGravar={aGravar} acaoExtra={acaoExtra} fechar={fechar} aoSubmeter={() => gravar(erroServico(f), () => aoGravar(f))}>
      <EscolhaCartoes rotulo="Área" opcoes={CARTOES_SERVICO} escolhido={(id) => f.servico === id} aoTocar={(id) => muda({ servico: id as Servico })} />
      <Campo id="fs-nome" rotulo="Serviço"><Input id="fs-nome" value={f.nome} maxLength={200} onChange={(e) => muda({ nome: e.target.value })} placeholder="Por exemplo: revisão de ar condicionado" className="h-11" /></Campo>
      <div className="space-y-1.5"><p className="pl-1 text-sm font-semibold">Como se cobra</p><Pastilhas rotulo="Como se cobra" valor={f.unidade} opcoes={UNIDADES} aoMudar={(unidade) => muda({ unidade })} /></div>
      <Campo id="fs-preco" rotulo="Preço sem IVA" ajuda="Vazio fica «a combinar».">
        <div className="relative"><Input id="fs-preco" inputMode="decimal" value={f.preco} onChange={(e) => muda({ preco: e.target.value })} placeholder="25,00" className="h-11 pr-9" /><span aria-hidden="true" className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground">€</span></div>
      </Campo>
    </JanelaForm>
  );
}

export function JanelaTecnico({ tecnico: t, nota, gravar: aoGravar, fechar, acaoExtra }: { tecnico: TecnicoFornecedor | null; nota?: string; gravar: (f: FormTecnico) => Promise<unknown>; fechar: () => void; acaoExtra?: ReactNode }) {
  const [f, setF] = useState(() => formTecnico(t)), { erro, aGravar, gravar } = useGravarJanela(fechar), muda = (x: Partial<FormTecnico>) => setF((a) => ({ ...a, ...x }));
  const ativo = t?.estado === "aprovado", volta = t?.estado === "fora" || t?.estado === "recusado";
  return (
    <JanelaForm titulo={volta ? "Voltar a propor" : t ? "Mudar o técnico" : "Juntar um técnico"} descricao={ativo ? "Já está ativo: aqui mudam-se os contactos e a zona." : nota} erro={erro} aGravar={aGravar} acaoExtra={acaoExtra} fechar={fechar}
      gravarRotulo={volta ? "Propor" : "Gravar"} aoSubmeter={() => gravar(erroTecnico(f), () => aoGravar(f))}>
      {ativo ? null : <Campo id="ft-nome" rotulo="Nome e apelido"><Input id="ft-nome" value={f.nome} maxLength={200} disabled={!!t?.pessoa_id} autoComplete="off" onChange={(e) => muda({ nome: e.target.value })} className="h-11" /></Campo>}
      <div className="grid gap-5 sm:grid-cols-2">
        <Campo id="ft-tel" rotulo="Telefone"><Input id="ft-tel" type="tel" value={f.telefone} maxLength={40} autoComplete="off" onChange={(e) => muda({ telefone: e.target.value })} className="h-11" /></Campo>
        <Campo id="ft-email" rotulo="Email (opcional)"><Input id="ft-email" type="email" value={f.email} maxLength={200} autoComplete="off" onChange={(e) => muda({ email: e.target.value })} className="h-11" /></Campo>
      </div>
      {ativo ? null : (
        <>
          <div className="space-y-1.5"><p className="pl-1 text-sm font-semibold">Que serviço faz</p><EscolhaCartoes rotulo="Que serviço faz" opcoes={CARTOES_SERVICO} escolhido={(id) => f.servico === id} aoTocar={(id) => muda({ servico: id as Servico })} disabled={!!t?.pessoa_id} /></div>
          <Campo id="ft-oficios" rotulo="Especialidades (opcional)" ajuda="Separadas por vírgulas."><Input id="ft-oficios" value={f.oficios} maxLength={400} onChange={(e) => muda({ oficios: e.target.value })} placeholder="Eletricista, AVAC" className="h-11" /></Campo>
        </>
      )}
      <Campo id="ft-zona" rotulo="Zona onde trabalha (opcional)"><Input id="ft-zona" value={f.zona} maxLength={200} onChange={(e) => muda({ zona: e.target.value })} placeholder="Lisboa" className="h-11" /></Campo>
    </JanelaForm>
  );
}

const FORNECE = [{ id: "produtos", nome: "Produtos", texto: "Material com preço", tom: "pessego", Icone: Package }, { id: "servicos", nome: "Serviços", texto: "Trabalho feito por uma equipa", tom: "menta", Icone: Wrench }] as const;
/** Produtos, serviços ou os dois. É isto que decide o que aparece no portal. */
export function OQueFornece({ rotulo, valor, aoMudar }: { rotulo: string; valor: { produtos: boolean; servicos: boolean }; aoMudar: (v: { produtos: boolean; servicos: boolean }) => void }) {
  return (
    <div className="space-y-1.5">
      <p className="pl-1 text-sm font-semibold">{rotulo}</p>
      <div role="group" aria-label={rotulo} className="grid grid-cols-2 gap-2">
        {FORNECE.map(({ id, nome, texto, tom, Icone }) => (
          <button key={id} type="button" aria-pressed={valor[id]} onClick={() => aoMudar({ ...valor, [id]: !valor[id] })} className={cn("bms-mola flex min-h-[5.5rem] min-w-0 flex-col items-start justify-center gap-2 rounded-3xl p-4 text-left", valor[id] ? cn(TOM[tom], "ring-[3px] ring-primary") : "bg-[hsl(var(--cartao-dentro))] text-muted-foreground hover:text-foreground")}>
            <span aria-hidden="true" className={cn("grid h-9 w-9 place-items-center rounded-full", TOM[tom])}><Icone className="h-[18px] w-[18px]" /></span>
            <span className="min-w-0"><span className="block font-bold">{nome}</span><span className="block text-sm">{texto}</span></span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Um «não» leva sempre uma razão. */
export function JanelaMotivo({ titulo, descricao, rotulo = "Porquê", exemplo, botao, obrigatorio = true, gravar: aoGravar, fechar }: {
  titulo: string; descricao?: string; rotulo?: string; exemplo?: string; botao: string; obrigatorio?: boolean; gravar: (motivo: string) => Promise<unknown>; fechar: () => void;
}) {
  const [v, setV] = useState(""), { erro, aGravar, gravar } = useGravarJanela(fechar);
  return (
    <JanelaForm titulo={titulo} descricao={descricao} erro={erro} aGravar={aGravar} gravarRotulo={botao} fechar={fechar} aoSubmeter={() => gravar(obrigatorio && !v.trim() ? "Falta dizer porquê." : null, () => aoGravar(v.trim()))}>
      <Campo id="motivo" rotulo={obrigatorio ? rotulo : `${rotulo} (opcional)`}><Textarea id="motivo" value={v} maxLength={1000} rows={3} onChange={(e) => setV(e.target.value)} placeholder={exemplo} /></Campo>
    </JanelaForm>
  );
}

const iniciais = (n: string) => { const p = n.trim().split(/\s+/); return `${p[0]?.[0] ?? ""}${p.length > 1 ? p[p.length - 1]![0] : ""}`.toUpperCase(); };

export function LinhaTecnico({ tecnico: t, nomes, detalhe, children }: { tecnico: TecnicoFornecedor; /** Como cada um chama aos estados. */ nomes?: Partial<Record<EstadoTecnico, string>>; detalhe?: ReactNode; children?: ReactNode }) {
  const a = ASPETO_TECNICO[t.estado];
  return (
    <li className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 p-4", t.estado === "fora" && "opacity-70")}>
      <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
        <span aria-hidden="true" className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full text-sm font-bold", TOM[ASPETO_SERVICO[t.servico].tom])}>{iniciais(t.nome)}</span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="break-words font-bold leading-snug">{t.nome}</span><Chip tom={a.tom}>{nomes?.[t.estado] ?? a.nome}</Chip></p>
          <p className="break-words text-sm text-muted-foreground">{[nomeDoServico(t.servico), ...t.oficios, t.zona].filter(Boolean).join(" · ")}</p>
          {t.motivo && t.estado !== "por_aprovar" ? <p className="break-words text-sm">{t.motivo}</p> : null}
          {detalhe ? <div className="text-sm text-muted-foreground">{detalhe}</div> : null}
          {t.telefone || t.email ? (
            <div className="flex flex-wrap gap-x-4 text-sm">
              {t.telefone ? <a href={`tel:${t.telefone}`} className="inline-flex min-h-11 items-center gap-1 text-primary"><Phone className="h-4 w-4" aria-hidden="true" />{t.telefone}</a> : null}
              {t.email ? <a href={`mailto:${t.email}`} className="inline-flex min-h-11 min-w-0 items-center gap-1 break-all text-primary"><Mail className="h-4 w-4 shrink-0" aria-hidden="true" />{t.email}</a> : null}
            </div>
          ) : null}
        </div>
      </div>
      {children ? <div className="flex flex-wrap gap-2">{children}</div> : null}
    </li>
  );
}

export function LinhaServico({ servico: s, nomeEstado, children }: { servico: ServicoFornecedor; nomeEstado?: string; children?: ReactNode }) {
  const a = ASPETO_SERVICO[s.servico], e = ASPETO_SERVICO_FORNECEDOR[s.estado];
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 p-4">
      <span aria-hidden="true" className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM[a.tom])}><a.Icone className="h-5 w-5" /></span>
      <div className="min-w-0 flex-1 basis-40">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="break-words font-bold leading-snug">{s.nome}</span>{s.estado !== "aceite" ? <Chip tom={e.tom}>{nomeEstado ?? e.nome}</Chip> : null}</p>
        <p className="text-sm text-muted-foreground">{nomeDoServico(s.servico)} · <span className="tabular-nums">{precoTexto(s)}</span></p>
        {s.motivo && s.estado === "recusado" ? <p className="break-words text-sm">{s.motivo}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap gap-2">{children}</div> : null}
    </li>
  );
}
