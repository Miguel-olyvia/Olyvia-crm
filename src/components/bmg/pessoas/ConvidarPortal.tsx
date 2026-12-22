// BMG-Services (CRM → Pessoas, fase 2, fatia E): «Convidar para o portal» a partir da pessoa. Dois passos, como no Portal do
// cliente: 1) bmg_convidar_pessoa_portal (migração 20270169400000) cria o acesso com os dados DA PESSOA (o acesso fica nela, sem
// duplicado); 2) o email sai pela Edge Function bmg-portal (useConvidarPortal do Portal do cliente, reutilizado: invalida e mostra
// os avisos do SMTP). Se o passo 2 falhar (ou o email não sair: smtp_warning), o acesso já existe: só se oferece «Reenviar
// convite» (o passo 2). Não fecha a meio: um estado «a correr» cobre os dois passos, sem janela entre as duas mutações.
import { useRef, useState, type FormEvent } from "react";
import { Send, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Alerta } from "@/components/frota/campos";
import { mensagemBmg } from "@/hooks/bmg/rpcBmg";
import { useCarteira } from "@/hooks/bmg/useEdificios";
import { useConvidarPortal } from "@/hooks/bmg/usePortalGestao";
import { acessoParaReenviar, telefonePortal, useCriarAcessoPessoa, type ResultadoConvitePessoa } from "./escritaPessoas";
import type { PessoaBmg } from "./pessoasBmg";

/** Os edifícios que o convite pode abranger: os da carteira cuja dona é a empresa da pessoa, sem os terminados. */
function useEdificiosDaPessoa(p: PessoaBmg) {
  const c = useCarteira();
  const lista = c.edificios.filter((e) => !!p.organizationId && e.organization_id === p.organizationId && e.estado !== "terminado");
  return { lista, carregando: c.carregando, erro: c.erro || c.emPreparacao };
}

type Fase =
  | { t: "form" }
  | { t: "sem-convite"; utilizador: string; motivo: string; telefoneIgnorado: boolean }
  | { t: "feito"; telefoneIgnorado: boolean };

const AVISO_TELEFONE = "O telefone da pessoa não está num formato que o portal aceite: o acesso ficou sem telefone (não pode aprovar estimativas).";

export function DialogoConvidarPortal({ pessoa, aoFechar }: { pessoa: PessoaBmg; aoFechar: () => void }) {
  const eds = useEdificiosDaPessoa(pessoa);
  const ligados = new Set(pessoa.ligacoes.filter((l) => l.tipo === "edificio").map((l) => l.id));
  // null: ainda não mexeu — ficam escolhidos os edifícios a que a pessoa está ligada (assim que a carteira chega)
  const [mexidos, setMexidos] = useState<Set<string> | null>(null);
  const escolhidos = mexidos ?? new Set(eds.lista.filter((e) => ligados.has(e.id)).map((e) => e.id));
  const [aprovar, setAprovar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [reenviarId, setReenviarId] = useState<string | null>(null);
  const [fase, setFase] = useState<Fase>({ t: "form" });
  const criar = useCriarAcessoPessoa();
  const convidar = useConvidarPortal();
  const [correr, setCorrer] = useState(false);
  const correrRef = useRef(false);
  const ocupado = correr || criar.isPending || convidar.isPending;
  const semTelefone = !telefonePortal(pessoa.telefone);
  /** Corre um passo (ou os dois) sem deixar fechar nem repetir a meio. */
  const aCorrer = async (f: () => Promise<void>) => {
    if (correrRef.current) return;
    correrRef.current = true;
    setCorrer(true);
    try { await f(); } finally { correrRef.current = false; setCorrer(false); }
  };

  const alternar = (id: string) => {
    const s = new Set(escolhidos);
    if (s.has(id)) s.delete(id); else s.add(id);
    setMexidos(s);
  };

  /** Passo 2 (o email). Devolve o motivo se o email não saiu (erro, ou o aviso do SMTP com o acesso ligado). */
  const enviar = async (utilizador: string): Promise<string | null> => {
    try {
      const r = await convidar.mutateAsync({ id: utilizador });
      return r?.smtp_warning ? r.message?.trim() || "o email não saiu." : null;
    } catch (e) {
      return mensagemBmg(e);
    }
  };

  const submeter = (ev: FormEvent) => {
    ev.preventDefault();
    void aCorrer(convidarTudo);
  };
  const convidarTudo = async () => {
    setErro(null);
    setReenviarId(null);
    if (!escolhidos.size) { setErro("Escolha pelo menos um edifício."); return; }
    let r: ResultadoConvitePessoa;
    try {
      r = await criar.mutateAsync({ contacto: pessoa.id, edificios: [...escolhidos], pode_aprovar: aprovar && !semTelefone });
    } catch (e) {
      setErro(mensagemBmg(e)); // BMG005/072/073/170/177: o texto do servidor
      setReenviarId(acessoParaReenviar(e));
      return;
    }
    const motivo = await enviar(r.utilizador_id);
    if (motivo) setFase({ t: "sem-convite", utilizador: r.utilizador_id, motivo, telefoneIgnorado: !!r.telefone_ignorado });
    else if (r.telefone_ignorado) setFase({ t: "feito", telefoneIgnorado: true });
    else aoFechar();
  };

  const reenviar = (utilizador: string, telefoneIgnorado: boolean) => aCorrer(async () => {
    setErro(null);
    const motivo = await enviar(utilizador);
    if (motivo) {
      if (fase.t === "sem-convite") setFase({ ...fase, motivo });
      else setErro(motivo);
    } else if (telefoneIgnorado) setFase({ t: "feito", telefoneIgnorado: true });
    else aoFechar();
  });

  return (
    <Dialog open onOpenChange={(a) => { if (!a && !ocupado) aoFechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submeter} noValidate aria-label="Convidar para o portal">
          <DialogHeader>
            <DialogTitle>Convidar para o portal</DialogTitle>
            <DialogDescription>
              {pessoa.nome} · {pessoa.email}. O acesso usa o nome, o email e o telefone desta pessoa: para os mudar, edite a pessoa antes.
            </DialogDescription>
          </DialogHeader>

          {fase.t === "form" ? (
            <div className="my-4 grid gap-4">
              <fieldset className="grid gap-1.5">
                <legend className="mb-1 text-sm font-medium">Edifícios que pode ver (pelo menos um)</legend>
                {eds.carregando ? <p className="text-sm text-muted-foreground">A carregar os edifícios…</p>
                  : eds.erro ? <p className="text-sm text-muted-foreground">Não foi possível ler os edifícios. Feche e tente de novo.</p>
                  : !eds.lista.length ? <p className="text-sm text-muted-foreground">A empresa desta pessoa não tem edifícios ativos na carteira.</p>
                  : eds.lista.map((e) => (
                    <label key={e.id} className="flex min-h-9 items-center gap-2 text-sm">
                      <Checkbox checked={escolhidos.has(e.id)} onCheckedChange={() => alternar(e.id)} aria-label={e.nome} disabled={ocupado} />
                      {e.nome}{ligados.has(e.id) ? <span className="text-xs text-muted-foreground">(ligada a este edifício)</span> : null}
                    </label>
                  ))}
              </fieldset>
              <div className="grid gap-1">
                <label className="flex min-h-9 items-center gap-2 text-sm">
                  <Checkbox checked={aprovar && !semTelefone} onCheckedChange={(v) => setAprovar(v === true)} disabled={semTelefone || ocupado}
                    aria-label="Pode aprovar estimativas" aria-describedby="cp-aprovar-nota" />
                  Pode aprovar estimativas
                </label>
                <p id="cp-aprovar-nota" className="text-xs text-muted-foreground">
                  {semTelefone
                    ? `${pessoa.telefone ? "O telefone da pessoa não é válido (9 a 20 dígitos)" : "Precisa de telefone"}: aprovar pede um código por SMS. Corrija o telefone na pessoa para o poder escolher.`
                    : "Aprovar pede um código por SMS para o telefone da pessoa."}
                </p>
              </div>
            </div>
          ) : null}

          {fase.t === "sem-convite" ? (
            <div className="my-4 grid gap-3">
              <Alerta tom="warn" icone={TriangleAlert}>
                <span role="alert">Acesso criado, mas o convite não foi enviado: {fase.motivo}</span>
              </Alerta>
              {fase.telefoneIgnorado ? <Alerta tom="info" icone={TriangleAlert}>{AVISO_TELEFONE}</Alerta> : null}
            </div>
          ) : null}

          {fase.t === "feito" ? (
            <div className="my-4 grid gap-3">
              <p className="text-sm">Convite enviado.</p>
              {fase.telefoneIgnorado ? <Alerta tom="warn" icone={TriangleAlert}><span role="status">{AVISO_TELEFONE}</span></Alerta> : null}
            </div>
          ) : null}

          {erro ? <div className="mb-3"><Alerta tom="bad" icone={TriangleAlert}><span role="alert">{erro}</span></Alerta></div> : null}

          <DialogFooter>
            {fase.t === "feito" ? (
              <Button type="button" onClick={aoFechar}>Fechar</Button>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={aoFechar} disabled={ocupado}>{fase.t === "form" ? "Cancelar" : "Fechar"}</Button>
                {fase.t === "sem-convite" ? (
                  <Button type="button" className="gap-1.5" disabled={ocupado} onClick={() => void reenviar(fase.utilizador, fase.telefoneIgnorado)}>
                    <Send className="h-4 w-4" aria-hidden="true" />{convidar.isPending ? "A enviar…" : "Reenviar convite"}
                  </Button>
                ) : reenviarId ? (
                  <Button type="button" className="gap-1.5" disabled={ocupado} onClick={() => void reenviar(reenviarId, false)}>
                    <Send className="h-4 w-4" aria-hidden="true" />{convidar.isPending ? "A enviar…" : "Reenviar convite"}
                  </Button>
                ) : (
                  <Button type="submit" disabled={ocupado || eds.carregando || !eds.lista.length}>
                    {criar.isPending ? "A criar o acesso…" : ocupado ? "A enviar o convite…" : "Convidar"}
                  </Button>
                )}
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
