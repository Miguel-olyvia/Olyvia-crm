// 22/12/2026: a página que o cliente abre com a ligação que recebeu, sem conta e sem palavra-passe: aceita a proposta, assina o contrato,
// vê como pagar e avisa que pagou. O código vai depois do «#» (nunca chega ao servidor das páginas nem aos registos de navegação) e
// só abre esta venda; a base confirma-o em cada passo (bmg_beta_percurso_ver e bmg_beta_percurso_agir, migração 20270169200000).
import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { mensagemErro } from "@/hooks/bms/useBms";
import { dbBms, lerBms } from "@/hooks/bms/useOperacao";
import { useTemaEmpresa } from "@/hooks/useTemaEmpresa";
import type { AcaoPercurso } from "@/hooks/bms/usePercursoBms";
import { Predio } from "@/components/bms/Predio";
import { BotaoPrincipal, Carregando } from "@/components/bms/pecas";
import { PercursoCliente } from "@/components/bms/percurso/PercursoCliente";
import { codigoDaLigacao, etapaDoPercurso, type Percurso } from "@/components/bms/percurso/regrasPercurso";

const TEMA = { tema: "bmg" as const, corAcento: null, modulos: { bmg_estetica: true } };
const recusada = (e: unknown) => (e as { code?: string } | null)?.code === "42501";

/** Outra ligação aberta no mesmo separador só muda o que está depois do «#»: a página recomeça com o código novo. */
export default function PropostaPublica() {
  const codigo = codigoDaLigacao(useLocation().hash);
  return <Pagina key={codigo ?? "sem"} codigo={codigo} />;
}

function Pagina({ codigo }: { codigo: string | null }) {
  useTemaEmpresa(TEMA);
  const qc = useQueryClient();
  const chave = ["bms-proposta-publica", codigo];
  const q = useQuery({
    queryKey: chave,
    enabled: !!codigo,
    retry: (n, e) => !recusada(e) && n < 2,
    // enquanto espera pela BMG Services, a página muda sozinha quando chega uma proposta nova, a BMG assina ou o pagamento é confirmado
    refetchInterval: (x) => (x.state.data && ["a_confirmar", "em_revisao", "terminado", "a_ajustar", "a_preparar", "falta_bmg"].includes(etapaDoPercurso(x.state.data)) ? 30_000 : false),
    queryFn: () => lerBms<Percurso>(dbBms.rpc("bmg_beta_percurso_ver", { p_codigo: codigo })),
  });
  const agir = useMutation({
    mutationFn: (v: AcaoPercurso & { proposta: string }) => lerBms<Percurso>(dbBms.rpc("bmg_beta_percurso_agir", { p_acao: v.acao, p_codigo: codigo, p_proposta: v.proposta, p_nome: v.nome ?? null, p_motivo: v.motivo ?? null })),
    onSuccess: (r) => qc.setQueryData(chave, r),
    // pode ter mudado entretanto (outra janela, uma proposta corrigida): mostra-se o que está agora na base
    onError: () => void qc.invalidateQueries({ queryKey: chave }),
  });

  useEffect(() => {
    const antes = document.title;
    document.title = "A sua proposta | BMG Services";
    const m = document.createElement("meta");
    m.name = "robots"; m.content = "noindex, nofollow";
    const ref = document.createElement("meta");
    ref.name = "referrer"; ref.content = "no-referrer";
    document.head.append(m, ref);
    return () => { document.title = antes; m.remove(); ref.remove(); };
  }, []);

  const fechada = !codigo || recusada(q.error);
  return (
    <main className="bms-pagina min-h-[100dvh] bg-background px-4 pb-16 pt-6 text-foreground sm:pt-10">
      <p className="mb-6 text-center text-lg font-bold">BMG Services</p>
      {fechada ? <Aviso titulo="Esta ligação já não está ativa" texto="Peça uma nova à BMG Services." /> : q.isLoading ? <Carregando texto="A abrir a sua proposta…" /> : q.data ? (
        <PercursoCliente percurso={q.data} agir={(a) => agir.mutateAsync({ ...a, proposta: q.data.id }).catch(() => null)} aAgir={agir.isPending} erro={agir.error ? mensagemErro(agir.error) : null} />
      ) : (
        <Aviso titulo="Não conseguimos abrir a proposta" texto="Tente outra vez daqui a pouco. Se continuar, fale com a BMG Services.">
          <BotaoPrincipal onClick={() => void q.refetch()} disabled={q.isFetching}>{q.isFetching ? "A tentar…" : "Tentar outra vez"}</BotaoPrincipal>
        </Aviso>
      )}
    </main>
  );
}

function Aviso({ titulo, texto, children }: { titulo: string; texto: string; children?: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-md space-y-3 pt-10 text-center">
      <Predio semente="aviso" humor="dorme" className="mx-auto h-28" />
      <h1 className="text-balance text-2xl font-bold">{titulo}</h1>
      <p className="text-muted-foreground">{texto}</p>
      {children}
    </div>
  );
}
