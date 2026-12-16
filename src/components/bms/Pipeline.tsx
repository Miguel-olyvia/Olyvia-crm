// BMLar Beta: o Pipeline da BMG Services (especificação, secções 3 e 4.2). As fases do fluxo, da lead ao contrato, e as duas depois
// do contrato (visita e levantamento, em serviço). Desktop: quadro com uma coluna por fase. Telemóvel: escolhe-se a fase e vê-se a
// lista (sem scroll horizontal). Cada negócio abre num painel onde se muda a fase, se liga a um cliente ou se cria o cliente.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Checkbox } from "@/components/ui/checkbox";
import { useOrgContexto } from "@/hooks/useOrgContexto";
import { useClientes, useGravarCliente, useGravarNegocio, useNegocios, useOrgAtivaBms } from "@/hooks/bms/useBms";
import { FASES, NOME_FASE, SERVICOS, euros, numeroOuNulo, ouNulo, type FaseNegocio, type Negocio, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { BotaoPrincipal, BotaoSecundario, Cabecalho, Campo, Carregando, Chip, ErroLeitura, Etiqueta, Vazio } from "./pecas";

export function Pipeline() {
  const org = useOrgAtivaBms();
  const podeEditar = useOrgContexto(org).tipoNegocio === "gestao_fm";
  const { data: negocios, isLoading, error } = useNegocios();
  const { data: clientes } = useClientes();
  const [aberto, setAberto] = useState<Negocio | "novo" | null>(null);
  const [faseMovel, setFaseMovel] = useState<FaseNegocio>("lead");
  const [verPerdidos, setVerPerdidos] = useState(false);

  const porFase = useMemo(() => {
    const m = new Map<FaseNegocio, Negocio[]>();
    for (const n of negocios ?? []) m.set(n.fase, [...(m.get(n.fase) ?? []), n]);
    return m;
  }, [negocios]);
  const nomeCliente = useMemo(() => new Map((clientes ?? []).map((c) => [c.id, c.nome])), [clientes]);
  const perdidos = porFase.get("perdido") ?? [];
  const totalMensal = (negocios ?? []).filter((n) => n.fase === "em_servico").reduce((s, n) => s + (n.valor_mensal ?? 0), 0);

  return (
    <div className="space-y-8">
      <Cabecalho
        etiqueta="CRM · Pipeline"
        titulo="Da lead ao contrato."
        descricao={
          <>
            Cada negócio passa por Lead, Qualificação, Orçamento, Proposta e Contrato. Depois do contrato vem a visita e o levantamento
            dos ativos, e o cliente entra em serviço.
          </>
        }
        acoes={podeEditar ? <BotaoPrincipal onClick={() => setAberto("novo")}>Novo negócio</BotaoPrincipal> : null}
      />

      {isLoading ? <Carregando /> : error ? <ErroLeitura erro={error} /> : (negocios ?? []).length === 0 ? (
        <Vazio
          titulo="Ainda não há negócios."
          texto="Cria o primeiro negócio quando entrar uma lead. Os dados de contacto passam para o cliente quando o contrato for assinado."
          acao={podeEditar ? <BotaoPrincipal onClick={() => setAberto("novo")}>Novo negócio</BotaoPrincipal> : undefined}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 border-y border-border sm:grid-cols-4">
            {[
              { r: "Em venda", v: FASES.filter((f) => !f.depoisDoContrato).reduce((s, f) => s + (porFase.get(f.id)?.length ?? 0), 0) },
              { r: "Em levantamento", v: porFase.get("levantamento")?.length ?? 0 },
              { r: "Em serviço", v: porFase.get("em_servico")?.length ?? 0 },
              { r: "Avenças por mês", v: euros(totalMensal) || "0 €" },
            ].map((k, i) => (
              <div key={k.r} className={cn("p-4", i > 0 && "border-l border-border", i === 2 && "max-sm:border-l-0 max-sm:border-t", i === 3 && "max-sm:border-t")}>
                <Etiqueta>{k.r}</Etiqueta>
                <p className="mt-1 bms-titulo text-2xl font-semibold">{k.v}</p>
              </div>
            ))}
          </div>

          {/* Telemóvel: uma fase de cada vez */}
          <div className="space-y-4 lg:hidden">
            <Campo id="fase-movel" rotulo="Fase">
              <NativeSelect
                id="fase-movel"
                value={faseMovel}
                onValueChange={(v) => setFaseMovel(v as FaseNegocio)}
                options={[...FASES.map((f) => ({ value: f.id, label: `${f.nome} (${porFase.get(f.id)?.length ?? 0})` })), { value: "perdido", label: `Perdido (${perdidos.length})` }]}
                className="h-11 rounded-none"
              />
            </Campo>
            <ListaCartoes negocios={porFase.get(faseMovel) ?? []} nomeCliente={nomeCliente} abrir={setAberto} />
          </div>

          {/* Desktop: o quadro */}
          <div className="hidden gap-px border border-border bg-border lg:grid lg:grid-cols-7">
            {FASES.map((f) => (
              <section key={f.id} aria-label={f.nome} className={cn("flex min-h-[320px] min-w-0 flex-col bg-background", f.depoisDoContrato && "bg-card")}>
                <div className="border-b border-border p-3">
                  <Etiqueta className={cn(f.depoisDoContrato && "text-primary")}>{f.nome}</Etiqueta>
                  <p className="mt-1 text-xs text-muted-foreground">{porFase.get(f.id)?.length ?? 0}</p>
                </div>
                <div className="p-2">
                  <ListaCartoes negocios={porFase.get(f.id) ?? []} nomeCliente={nomeCliente} abrir={setAberto} compacto />
                </div>
              </section>
            ))}
          </div>

          {perdidos.length > 0 ? (
            <div className="hidden lg:block">
              <button type="button" className="min-h-11 text-sm text-muted-foreground underline underline-offset-4" onClick={() => setVerPerdidos((v) => !v)}>
                {verPerdidos ? "Esconder" : "Ver"} os {perdidos.length} negócios perdidos
              </button>
              {verPerdidos ? <div className="mt-3 max-w-md"><ListaCartoes negocios={perdidos} nomeCliente={nomeCliente} abrir={setAberto} /></div> : null}
            </div>
          ) : null}
        </>
      )}

      {aberto ? (
        <DialogoNegocio
          negocio={aberto === "novo" ? null : aberto}
          podeEditar={podeEditar}
          fechar={() => setAberto(null)}
        />
      ) : null}
    </div>
  );
}

function ListaCartoes({ negocios, nomeCliente, abrir, compacto }: { negocios: Negocio[]; nomeCliente: Map<string, string>; abrir: (n: Negocio) => void; compacto?: boolean }) {
  if (negocios.length === 0) return <p className="px-1 py-3 text-xs text-muted-foreground">Nenhum.</p>;
  return (
    <ul className="space-y-2">
      {negocios.map((n) => (
        <li key={n.id}>
          <button
            type="button"
            onClick={() => abrir(n)}
            className="block min-h-11 w-full border border-border bg-card p-3 text-left transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="block break-words text-sm font-semibold">{n.titulo}</span>
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">
              {n.cliente_id ? nomeCliente.get(n.cliente_id) ?? "Cliente" : n.contacto_nome ?? "Sem contacto"}
            </span>
            {!compacto || n.servicos.length > 0 || n.valor_mensal ? (
              <span className="mt-2 flex flex-wrap items-center gap-1">
                {n.servicos.map((s) => <Chip key={s}>{SERVICOS.find((x) => x.id === s)?.nome ?? s}</Chip>)}
                {n.valor_mensal ? <span className="text-xs font-semibold">{euros(n.valor_mensal)}/mês</span> : null}
              </span>
            ) : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

function DialogoNegocio({ negocio, podeEditar, fechar }: { negocio: Negocio | null; podeEditar: boolean; fechar: () => void }) {
  const gravar = useGravarNegocio();
  const gravarCliente = useGravarCliente();
  const { data: clientes } = useClientes();
  const [f, setF] = useState({
    titulo: negocio?.titulo ?? "",
    contacto_nome: negocio?.contacto_nome ?? "",
    contacto_email: negocio?.contacto_email ?? "",
    contacto_telefone: negocio?.contacto_telefone ?? "",
    servicos: negocio?.servicos ?? ([] as Servico[]),
    fase: negocio?.fase ?? ("lead" as FaseNegocio),
    valor_mensal: negocio?.valor_mensal != null ? String(negocio.valor_mensal) : "",
    cliente_id: negocio?.cliente_id ?? "",
    notas: negocio?.notas ?? "",
  });
  const [erro, setErro] = useState<string | null>(null);
  const mudar = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const precisaCliente = ["contrato", "levantamento", "em_servico"].includes(f.fase) && !f.cliente_id;
  const ocupado = gravar.isPending || gravarCliente.isPending;

  async function submeter(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    if (!f.titulo.trim()) return setErro("Escreve o nome do negócio.");
    let clienteId = f.cliente_id || null;
    if (precisaCliente) {
      // O contrato passa o negócio a cliente: cria-se o cliente com os dados de contacto.
      const c = await gravarCliente.mutateAsync({
        dados: {
          nome: f.titulo.trim(),
          contacto_nome: ouNulo(f.contacto_nome),
          contacto_email: ouNulo(f.contacto_email),
          contacto_telefone: ouNulo(f.contacto_telefone),
          tem_avenca: numeroOuNulo(f.valor_mensal) != null,
        },
      }).catch(() => null);
      if (!c) return;
      clienteId = c.id;
    }
    await gravar.mutateAsync({
      id: negocio?.id,
      dados: {
        titulo: f.titulo.trim(),
        contacto_nome: ouNulo(f.contacto_nome),
        contacto_email: ouNulo(f.contacto_email),
        contacto_telefone: ouNulo(f.contacto_telefone),
        servicos: f.servicos,
        fase: f.fase,
        valor_mensal: numeroOuNulo(f.valor_mensal),
        cliente_id: clienteId,
        notas: ouNulo(f.notas),
      },
    }).then(fechar).catch(() => undefined);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto rounded-none">
        <form onSubmit={submeter} className="space-y-5">
          <DialogHeader>
            <Etiqueta>{negocio ? NOME_FASE[negocio.fase] : "Pipeline"}</Etiqueta>
            <DialogTitle className="text-2xl">{negocio ? "Negócio" : "Novo negócio"}</DialogTitle>
            <DialogDescription>O nome da empresa ou do edifício, quem é o contacto e que serviços quer.</DialogDescription>
          </DialogHeader>

          <fieldset disabled={!podeEditar || ocupado} className="space-y-4">
            <Campo id="n-titulo" rotulo="Nome">
              <Input id="n-titulo" value={f.titulo} onChange={(e) => mudar("titulo", e.target.value)} placeholder="Ex.: Escritórios Avenida 24" className="h-11 rounded-none" />
            </Campo>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="n-fase" rotulo="Fase">
                <NativeSelect
                  id="n-fase"
                  value={f.fase}
                  onValueChange={(v) => mudar("fase", v as FaseNegocio)}
                  options={[...FASES.map((x) => ({ value: x.id, label: x.nome })), { value: "perdido", label: "Perdido" }]}
                  className="h-11 rounded-none"
                />
              </Campo>
              <Campo id="n-valor" rotulo="Valor mensal (€)" ajuda="A avença proposta, se houver.">
                <Input id="n-valor" inputMode="decimal" value={f.valor_mensal} onChange={(e) => mudar("valor_mensal", e.target.value)} className="h-11 rounded-none" />
              </Campo>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Serviços</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                {SERVICOS.map((s) => (
                  <label key={s.id} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                    <Checkbox
                      checked={f.servicos.includes(s.id)}
                      onCheckedChange={(c) => mudar("servicos", c ? [...f.servicos, s.id] : f.servicos.filter((x) => x !== s.id))}
                    />
                    {s.nome} <span className="text-xs text-muted-foreground">({s.empresa})</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="n-cnome" rotulo="Contacto">
                <Input id="n-cnome" value={f.contacto_nome} onChange={(e) => mudar("contacto_nome", e.target.value)} className="h-11 rounded-none" />
              </Campo>
              <Campo id="n-ctel" rotulo="Telefone">
                <Input id="n-ctel" type="tel" value={f.contacto_telefone} onChange={(e) => mudar("contacto_telefone", e.target.value)} className="h-11 rounded-none" />
              </Campo>
            </div>
            <Campo id="n-cemail" rotulo="Email">
              <Input id="n-cemail" type="email" value={f.contacto_email} onChange={(e) => mudar("contacto_email", e.target.value)} className="h-11 rounded-none" />
            </Campo>
            <Campo id="n-cliente" rotulo="Cliente" ajuda={precisaCliente ? "Ao gravar, cria-se o cliente com este nome e este contacto." : "Liga o negócio a um cliente que já existe."}>
              <NativeSelect
                id="n-cliente"
                value={f.cliente_id}
                onValueChange={(v) => mudar("cliente_id", v)}
                options={[{ value: "", label: "Ainda não é cliente" }, ...(clientes ?? []).map((c) => ({ value: c.id, label: c.nome }))]}
                className="h-11 rounded-none"
              />
            </Campo>
            <Campo id="n-notas" rotulo="Notas">
              <Textarea id="n-notas" value={f.notas} onChange={(e) => mudar("notas", e.target.value)} rows={3} className="rounded-none" />
            </Campo>
          </fieldset>

          {erro ? <p role="alert" className="text-sm text-destructive">{erro}</p> : null}
          {negocio?.cliente_id ? (
            <p className="text-sm">
              <Link to={`/bmg/clientes/${negocio.cliente_id}`} className="font-semibold text-primary underline underline-offset-4">Abrir a ficha do cliente</Link>
            </p>
          ) : null}

          <DialogFooter className="gap-2 sm:gap-2">
            <BotaoSecundario type="button" onClick={fechar}>Fechar</BotaoSecundario>
            {podeEditar ? <BotaoPrincipal type="submit" disabled={ocupado}>{ocupado ? "A gravar…" : "Gravar"}</BotaoPrincipal> : null}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
