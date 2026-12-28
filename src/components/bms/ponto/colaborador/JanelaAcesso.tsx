// Dar a um colaborador a conta que só marca o ponto: confirma-se o email, sai um link e a mensagem já escrita. A app não manda nada sozinha.
import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { useCriarAcessoPonto, useTirarAcessoPonto } from "@/hooks/bms/usePontoBms";
import { JanelaForm } from "../../contratos/JanelaForm";
import { BotaoLigeiro, BotaoPrincipal, Campo } from "../../pecas";
import { MensagemPronta } from "../../percurso/MensagemPronta";
import { diaLisboa, diaPorExtenso } from "../../tarefas/regrasTarefas";
import type { PessoaPonto } from "../regrasPonto";
import { ESTADO_ACESSO, emailCerto, linkDoPonto, mensagemDoPonto, type AcessoPonto } from "./regrasAcesso";

export function JanelaAcesso({ pessoa: p, acesso: a, fechar }: { pessoa: PessoaPonto; acesso: AcessoPonto; fechar: () => void }) {
  const id = useId(), criar = useCriarAcessoPonto(), tirar = useTirarAcessoPonto();
  const [email, setEmail] = useState(a.email ?? ""), [tentou, setTentou] = useState(false), [texto, setTexto] = useState<string | null>(null), [certeza, setCerteza] = useState(false);
  const ocupado = criar.isPending || tirar.isPending, comum = { etiqueta: p.empresa_nome, titulo: p.nome, fechar, aGravar: ocupado };
  const tirarJa = () => void tirar.mutateAsync({ pessoa: p.pessoa_id }).then(fechar, () => setCerteza(false));

  if (certeza) return (
    <JanelaForm {...comum} erro={null} voltar={() => setCerteza(false)} aoSubmeter={tirarJa} gravarRotulo="Tirar o acesso">
      <p className="text-[15px] leading-relaxed">{a.estado === "ativo" ? "Deixa de conseguir marcar o ponto com esta conta. O que já marcou fica guardado." : "O link que mandaste deixa de abrir."} Podes dar outro acesso quando quiseres.</p>
    </JanelaForm>
  );
  if (texto !== null) return (
    <JanelaForm {...comum} descricao="Manda-lhe esta mensagem. Quem abrir o link escolhe a password: manda-o só a esta pessoa." erro={null} semGravar voltar={() => setTexto(null)} aoSubmeter={fechar} acaoExtra={<BotaoPrincipal type="button" onClick={fechar}>Concluído</BotaoPrincipal>}>
      <MensagemPronta nome={p.nome} telefone={a.telefone ?? p.telefone} email={email.trim()} assunto="Marcar o ponto no telemóvel" texto={texto} mudar={setTexto} />
    </JanelaForm>
  );
  if (a.estado === "ativo") return (
    <JanelaForm {...comum} descricao={ESTADO_ACESSO.ativo} erro={null} semGravar aoSubmeter={fechar} acaoExtra={a.so_ponto ? <BotaoLigeiro type="button" className="text-destructive" onClick={() => setCerteza(true)}>Tirar o acesso</BotaoLigeiro> : undefined}>
      <p className="break-words text-[15px]">Entra com <b className="break-all">{a.email}</b>.</p>
      <p className="text-[15px] text-muted-foreground">{a.so_ponto ? "Só vê o botão do ponto. Se se esqueceu da password, usa «Esqueceu a password?» na entrada." : "Já tinha conta com outro perfil, por isso continua a ver o que via. O acesso dela gere-se em Utilizadores."}</p>
    </JanelaForm>
  );
  const erro = tentou && !emailCerto(email) ? "Falta um email certo." : null;
  return (
    <JanelaForm
      {...comum} descricao="Fica com uma conta que só mostra o botão para marcar a entrada e a saída." erro={erro} gravarRotulo="Criar o link"
      acaoExtra={a.estado === "sem" ? undefined : <BotaoLigeiro type="button" className="text-destructive" onClick={() => setCerteza(true)}>Anular o link</BotaoLigeiro>}
      aoSubmeter={() => { setTentou(true); if (emailCerto(email)) return criar.mutateAsync({ pessoa: p.pessoa_id, email: email.trim() }).then((r) => setTexto(mensagemDoPonto(p.nome, p.empresa_nome, linkDoPonto(r.codigo))), () => undefined); }}
    >
      {a.estado !== "sem" ? <p className="text-[15px]">{ESTADO_ACESSO[a.estado]}{a.expira_em ? ` (vale até ${diaPorExtenso(diaLisboa(a.expira_em))})` : ""}. Um link novo anula o anterior.</p> : null}
      <Campo id={id} rotulo="Email da pessoa" ajuda="É com ele que entra. Cada pessoa precisa do seu.">
        <Input id={id} type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} className="h-12" />
      </Campo>
    </JanelaForm>
  );
}
