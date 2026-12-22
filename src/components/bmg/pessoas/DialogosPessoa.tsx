// BMG-Services (CRM → Pessoas, fase 2, fatia B): os formulários do ecrã «Pessoas» — nova pessoa / editar (com «Ligar a» opcional),
// o papel/influência/nota numa lead ou edifício (também a partir do mapa de decisão) e «Registar contacto». Diálogos como os do
// resto do módulo (Dialog + Campo + NativeSelect). Os erros do servidor ficam dentro do diálogo; o sucesso vai num toast.
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Alerta, Campo } from "@/components/frota/campos";
import { mensagemBmg } from "@/hooks/bmg/rpcBmg";
import {
  CANAIS, diaLisboa, idDuplicado, mensagemPessoa, paraLocal, useAlvosLigacao, useGuardarPessoa, useLigarPessoa, useRegistarContacto,
  type DadosLigar, type DadosPessoa, type GuardarPessoa, type OpcaoAlvo, type ResultadoLigar,
} from "./escritaPessoas";
import { INFLUENCIAS, PAPEIS, infoPapel, type CanalRegisto, type Influencia, type Papel, type PessoaBmg } from "./pessoasBmg";

const OP_PAPEIS = PAPEIS.map((p) => ({ value: p.k, label: p.singular }));
const OP_INFLUENCIAS = [{ value: "", label: "Sem influência marcada" }, ...INFLUENCIAS.map((i) => ({ value: i.k, label: i.rotulo }))];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;


/* ------------------------------------------------------------------ nova pessoa / editar ------------------------------------------------------------------ */

type CamposPessoa = Required<{ [K in keyof DadosPessoa]: string }>;
const CHAVES: readonly (keyof CamposPessoa)[] = ["nome", "email", "telefone", "entidade", "cargo", "notas"];

export function DialogoPessoa({ pessoa, org, aoFechar, aoGuardar, aoAbrir }: {
  /** null: nova pessoa. */
  pessoa: PessoaBmg | null;
  org: string;
  aoFechar: () => void;
  aoGuardar: (id: string) => void;
  /** Abrir a pessoa que já existe (BMG171); false se não estiver visível para o utilizador. */
  aoAbrir: (id: string) => boolean;
}) {
  const inicial: CamposPessoa = {
    nome: pessoa?.nome ?? "", email: pessoa?.email ?? "", telefone: pessoa?.telefone ?? "", entidade: pessoa?.entidade ?? "",
    cargo: pessoa?.cargo ?? "", notas: pessoa?.notas ?? "",
  };
  const [f, setF] = useState<CamposPessoa>(inicial);
  const [ligar, setLigar] = useState<{ tipo: "" | "lead" | "edificio"; alvo: string; papel: Papel; influencia: "" | Influencia }>({
    tipo: "", alvo: "", papel: "contacto", influencia: "",
  });
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroServidor, setErroServidor] = useState<{ texto: string; existente: string | null } | null>(null);
  const guardar = useGuardarPessoa();
  const alvos = useAlvosLigacao(!pessoa, org); // pessoa nova: os alvos da empresa ativa
  const m = (k: keyof CamposPessoa, v: string) => setF((x) => ({ ...x, [k]: v }));
  const opcoesAlvo: OpcaoAlvo[] = ligar.tipo === "lead" ? alvos.leads : ligar.tipo === "edificio" ? alvos.edificios : [];
  const tipos = [
    { value: "", label: "Sem ligação" },
    ...(alvos.podeEdificios ? [{ value: "edificio", label: "Edifício" }] : []),
    ...(alvos.podeLeads ? [{ value: "lead", label: "Lead" }] : []),
  ];

  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (!f.nome.trim()) e.nome = "O nome é obrigatório.";
    if (f.email.trim() && !EMAIL.test(f.email.trim())) e.email = "Email inválido.";
    if (ligar.tipo && !ligar.alvo) e.alvo = ligar.tipo === "lead" ? "Escolha a lead." : "Escolha o edifício.";
    setErros(e);
    setErroServidor(null);
    if (Object.keys(e).length) return;
    const dados: GuardarPessoa = {};
    for (const k of CHAVES) {
      const v = f[k].trim();
      if (!pessoa || v !== inicial[k].trim()) dados[k] = v;
    }
    if (pessoa) {
      if (!Object.keys(dados).length) { aoFechar(); return; }
      dados.id = pessoa.id;
    } else {
      for (const k of CHAVES) if (!dados[k]) delete dados[k];
      if (ligar.tipo) {
        const l: DadosLigar = { papel: ligar.papel, ...(ligar.influencia ? { influencia: ligar.influencia } : {}) };
        if (ligar.tipo === "lead") l.oportunidade_id = ligar.alvo; else l.edificio_id = ligar.alvo;
        dados.ligar = l;
      } else {
        dados.organization_id = org; // com ligação a pessoa nasce na empresa do alvo
      }
    }
    try {
      const r = await guardar.mutateAsync(dados);
      aoFechar();
      aoGuardar(r.id);
    } catch (err) {
      setErroServidor({ texto: mensagemPessoa(err), existente: idDuplicado(err) });
    }
  };

  return (
    <Dialog open onOpenChange={(a) => { if (!a && !guardar.isPending) aoFechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submeter} noValidate aria-label={pessoa ? `Editar ${pessoa.nome}` : "Nova pessoa"}>
          <DialogHeader>
            <DialogTitle>{pessoa ? `Editar ${pessoa.nome}` : "Nova pessoa"}</DialogTitle>
            <DialogDescription>
              {pessoa
                ? "Só se gravam os campos que mudar. Os dados que vêm de uma lead, edifício ou portal voltam a ser os de lá quando esses mudarem."
                : "Um contacto de um cliente (não um colaborador). Pode já ficar ligado a um edifício ou a uma lead."}
            </DialogDescription>
          </DialogHeader>
          <div className="my-4 grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Nome" erro={erros.nome} largo>{(p) => <Input {...p} required maxLength={200} value={f.nome} onChange={(e) => m("nome", e.target.value)} />}</Campo>
            <Campo rotulo="Email" erro={erros.email}>{(p) => <Input {...p} type="email" autoComplete="off" maxLength={200} value={f.email} onChange={(e) => m("email", e.target.value)} />}</Campo>
            <Campo rotulo="Telefone">{(p) => <Input {...p} type="tel" maxLength={40} value={f.telefone} onChange={(e) => m("telefone", e.target.value)} />}</Campo>
            <Campo rotulo="Entidade">{(p) => <Input {...p} maxLength={200} value={f.entidade} onChange={(e) => m("entidade", e.target.value)} placeholder="Ex.: Condomínio, empresa" />}</Campo>
            <Campo rotulo="Cargo">{(p) => <Input {...p} maxLength={120} value={f.cargo} onChange={(e) => m("cargo", e.target.value)} placeholder="Ex.: Administradora, CEO" />}</Campo>
            <Campo rotulo="Notas" largo>{(p) => <Textarea {...p} rows={3} maxLength={4000} value={f.notas} onChange={(e) => m("notas", e.target.value)} />}</Campo>
            {!pessoa && tipos.length > 1 ? (
              <fieldset className="grid gap-4 rounded-xl border border-[var(--bmg-line2,hsl(var(--border)))] p-3.5 sm:col-span-2 sm:grid-cols-2">
                <legend className="px-1 text-sm font-semibold">Ligar a (opcional)</legend>
                <Campo rotulo="Tipo">{(p) => (
                  <NativeSelect {...p} value={ligar.tipo} options={tipos}
                    onValueChange={(v) => setLigar((x) => ({ ...x, tipo: v as typeof x.tipo, alvo: "" }))} />
                )}</Campo>
                {ligar.tipo ? (
                  <>
                    <Campo rotulo={ligar.tipo === "lead" ? "Lead" : "Edifício"} erro={erros.alvo}>{(p) => (
                      <NativeSelect {...p} value={ligar.alvo} placeholder={alvos.carregando ? "A carregar…" : "Escolher…"}
                        options={opcoesAlvo.map((o) => ({ value: o.id, label: o.nome }))} onValueChange={(v) => setLigar((x) => ({ ...x, alvo: v }))} />
                    )}</Campo>
                    <Campo rotulo="Papel">{(p) => (
                      <NativeSelect {...p} value={ligar.papel} options={OP_PAPEIS} onValueChange={(v) => setLigar((x) => ({ ...x, papel: v as Papel }))} />
                    )}</Campo>
                    <Campo rotulo="Influência na decisão">{(p) => (
                      <NativeSelect {...p} value={ligar.influencia} options={OP_INFLUENCIAS}
                        onValueChange={(v) => setLigar((x) => ({ ...x, influencia: v as "" | Influencia }))} />
                    )}</Campo>
                  </>
                ) : null}
              </fieldset>
            ) : null}
          </div>
          {erroServidor ? (
            <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
              <span className="flex items-start gap-2"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />{erroServidor.texto}</span>
              {erroServidor.existente ? (
                <Button type="button" size="sm" variant="outline" onClick={() => {
                  if (aoAbrir(erroServidor.existente!)) aoFechar();
                  else setErroServidor({ texto: "Essa pessoa existe mas não está visível para si.", existente: null });
                }}>Abrir</Button>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar} disabled={guardar.isPending}>Cancelar</Button>
            <Button type="submit" disabled={guardar.isPending}>{guardar.isPending ? "A guardar…" : pessoa ? "Guardar" : "Criar pessoa"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ papel numa lead / edifício ------------------------------------------------------------------ */

export interface AlvoLigacao { tipo: "lead" | "edificio"; id: string; nome: string }

/**
 * O papel, a influência e a nota da pessoa numa lead ou edifício (bmg_ligar_pessoa: escreve sempre a ligação MANUAL). Com `alvo`,
 * o alvo é fixo (a ligação da ficha ou a lead do mapa de decisão); sem ele, escolhe-se a que ligar.
 */
export function DialogoLigacao({ pessoa, alvo, titulo, aoFechar }: {
  pessoa: PessoaBmg;
  alvo: AlvoLigacao | null;
  titulo?: string;
  aoFechar: () => void;
}) {
  const existente = alvo ? pessoa.ligacoes.find((l) => l.tipo === alvo.tipo && l.id === alvo.id) ?? null : null;
  const base = existente?.manual ?? null;
  // Sem ligação manual, o papel parte de «contacto» (o mais fraco): o papel do campo NÃO se copia para a manual — se se copiasse,
  // ficava preso mesmo depois de mudar a função na lead / o administrador no edifício.
  const inicial = {
    papel: (base?.papel ?? "contacto") as Papel,
    influencia: (base?.influencia ?? existente?.influencia ?? "") as "" | Influencia,
    nota: base?.nota ?? existente?.nota ?? "",
  };
  const vaiLigar = !!alvo && !existente;
  const [f, setF] = useState(inicial);
  const [escolha, setEscolha] = useState<{ tipo: "" | "lead" | "edificio"; alvo: string }>({ tipo: "", alvo: "" });
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroServidor, setErroServidor] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const fechar = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (aviso) fechar.current?.focus(); }, [aviso]);
  const ligar = useLigarPessoa();
  const alvos = useAlvosLigacao(!alvo, pessoa.organizationId);
  const ja = useMemo(() => new Set(pessoa.ligacoes.map((l) => `${l.tipo}:${l.id}`)), [pessoa.ligacoes]);
  const tipos = [
    ...(alvos.podeEdificios ? [{ value: "edificio", label: "Edifício" }] : []),
    ...(alvos.podeLeads ? [{ value: "lead", label: "Lead" }] : []),
  ];
  const opcoes = (escolha.tipo === "lead" ? alvos.leads : escolha.tipo === "edificio" ? alvos.edificios : [])
    .filter((o) => !ja.has(`${escolha.tipo}:${o.id}`));

  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (!alvo && !escolha.tipo) e.tipo = "Escolha se é um edifício ou uma lead.";
    if (!alvo && escolha.tipo && !escolha.alvo) e.alvo = escolha.tipo === "lead" ? "Escolha a lead." : "Escolha o edifício.";
    setErros(e);
    setErroServidor(null);
    if (Object.keys(e).length) return;
    const tipo = alvo?.tipo ?? (escolha.tipo as "lead" | "edificio");
    const id = alvo?.id ?? escolha.alvo;
    const p: DadosLigar & { contacto_id: string } = { contacto_id: pessoa.id, ...(tipo === "lead" ? { oportunidade_id: id } : { edificio_id: id }) };
    const papelMudado = f.papel !== inicial.papel;
    if (papelMudado) p.papel = f.papel;
    if (f.influencia !== inicial.influencia) p.influencia = f.influencia || null;
    if (f.nota.trim() !== inicial.nota.trim()) p.nota = f.nota.trim() || null;
    // nada mudou numa ligação que já existe: não se escreve (uma ligação nova escreve sempre)
    if (existente && Object.keys(p).length === 2) { aoFechar(); return; }
    // ainda sem ligação manual: nasce agora e o papel é obrigatório (o escolhido, ou «contacto»)
    if (!base) p.papel = f.papel;
    try {
      const r: ResultadoLigar = await ligar.mutateAsync(p);
      // só se avisa quando o utilizador pediu um papel e o que conta é outro (vem do campo da lead/edifício)
      if (papelMudado && r.papel_efetivo && r.papel_efetivo !== r.papel) {
        setAviso(`Ficou guardado «${infoPapel(r.papel).singular}», mas o papel que conta continua «${infoPapel(r.papel_efetivo).singular}»: `
          + `vem do formulário ${tipo === "lead" ? "da lead" : "do edifício"} e muda-se lá.`);
        return;
      }
      aoFechar();
    } catch (err) {
      setErroServidor(mensagemBmg(err));
    }
  };

  const nomeAlvo = alvo?.nome ?? null;
  return (
    <Dialog open onOpenChange={(a) => { if (!a && !ligar.isPending) aoFechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submeter} noValidate aria-label={titulo ?? (nomeAlvo ? `Papel em ${nomeAlvo}` : "Ligar a edifício ou lead")}>
          <DialogHeader>
            <DialogTitle>{titulo ?? (nomeAlvo ? `Papel em ${nomeAlvo}` : "Ligar a edifício ou lead")}</DialogTitle>
            <DialogDescription>
              {vaiLigar
                ? `${pessoa.nome} ainda não está ligada ${alvo!.tipo === "lead" ? "a esta lead" : "a este edifício"}: ao guardar, fica ligada a ${nomeAlvo}.`
                : `${pessoa.nome}${nomeAlvo ? ` · ${nomeAlvo}` : ""}.`}
              {" "}O papel pode subir aqui; abaixo do que a lead ou o edifício dizem, muda-se no formulário de lá.
            </DialogDescription>
          </DialogHeader>
          {aviso ? (
            <div className="my-4" role="status"><Alerta tom="warn" icone={TriangleAlert}>{aviso}</Alerta></div>
          ) : (
            <div className="my-4 grid gap-4">
              {!alvo ? (
                <>
                  <Campo rotulo="Tipo" erro={erros.tipo}>{(p) => (
                    <NativeSelect {...p} value={escolha.tipo} placeholder="Escolher…" options={tipos}
                      onValueChange={(v) => setEscolha({ tipo: v as "lead" | "edificio", alvo: "" })} />
                  )}</Campo>
                  {escolha.tipo ? (
                    <Campo rotulo={escolha.tipo === "lead" ? "Lead" : "Edifício"} erro={erros.alvo}>{(p) => (
                      <NativeSelect {...p} value={escolha.alvo} placeholder={alvos.carregando ? "A carregar…" : "Escolher…"}
                        options={opcoes.map((o) => ({ value: o.id, label: o.nome }))} onValueChange={(v) => setEscolha((x) => ({ ...x, alvo: v }))} />
                    )}</Campo>
                  ) : null}
                </>
              ) : null}
              <Campo rotulo="Papel" ajuda={existente && !base ? `O papel que conta agora («${infoPapel(existente.papel).singular}») vem do formulário ${existente.tipo === "lead" ? "da lead" : "do edifício"}; aqui só se marca um papel mais forte.` : undefined}>
                {(p) => <NativeSelect {...p} value={f.papel} options={OP_PAPEIS} onValueChange={(v) => setF((x) => ({ ...x, papel: v as Papel }))} />}
              </Campo>
              <Campo rotulo="Influência na decisão">{(p) => (
                <NativeSelect {...p} value={f.influencia} options={OP_INFLUENCIAS} onValueChange={(v) => setF((x) => ({ ...x, influencia: v as "" | Influencia }))} />
              )}</Campo>
              <Campo rotulo="Nota" ajuda="Ex.: «Pediu comparação com o atual fornecedor».">{(p) => (
                <Textarea {...p} rows={2} maxLength={1000} value={f.nota} onChange={(e) => setF((x) => ({ ...x, nota: e.target.value }))} />
              )}</Campo>
              {erroServidor ? <Alerta tom="bad" icone={TriangleAlert}><span role="alert">{erroServidor}</span></Alerta> : null}
            </div>
          )}
          <DialogFooter>
            {aviso ? <Button ref={fechar} type="button" onClick={aoFechar}>Fechar</Button> : (
              <>
                <Button type="button" variant="outline" onClick={aoFechar} disabled={ligar.isPending}>Cancelar</Button>
                <Button type="submit" disabled={ligar.isPending}>{ligar.isPending ? "A guardar…" : "Guardar"}</Button>
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ registar contacto ------------------------------------------------------------------ */

/** O que o «Registar contacto» pode trazer já preenchido (ex.: depois de uma chamada feita pelo ecrã). */
export interface InicialRegistar {
  canal?: CanalRegisto;
  /** Quando foi (ex.: a hora a que se carregou em «Ligar»); nunca depois de agora. */
  em?: Date;
  /** «lead:<id>» ou «edificio:<id>» (só se for uma ligação em que pode escrever). */
  sobre?: string | null;
}

/** Os atalhos da data do próximo passo, a partir do dia de hoje em Lisboa. */
const ATALHOS_PASSO: readonly { rotulo: string; dias: number }[] = [{ rotulo: "Amanhã", dias: 1 }, { rotulo: "+3 dias", dias: 3 }, { rotulo: "+1 semana", dias: 7 }];
const somarDiasLisboa = (dia: string, n: number) => {
  const [a, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(a!, m! - 1, d!) + n * 86_400_000).toISOString().slice(0, 10);
};

export function DialogoRegistar({ pessoa, aoFechar, inicial, aoRegistar }: {
  pessoa: PessoaBmg;
  aoFechar: () => void;
  inicial?: InicialRegistar;
  /** Depois de registar com sucesso (antes de fechar). */
  aoRegistar?: () => void;
}) {
  const agora = useMemo(() => new Date(), []);
  // «sobre»: só as ligações em que pode escrever (o servidor exige editar a lead/o edifício)
  const editaveis = pessoa.ligacoes.filter((l) => l.podeEditar);
  const [f, setF] = useState(() => {
    const emIni = inicial?.em && !Number.isNaN(inicial.em.getTime()) && inicial.em.getTime() <= agora.getTime() ? inicial.em : agora;
    const valido = (v: string | null | undefined) => !!v && editaveis.some((l) => `${l.tipo}:${l.id}` === v);
    // com uma só ligação editável, o contacto é sobre ela por omissão
    const sobreIni = valido(inicial?.sobre) ? inicial!.sobre! : editaveis.length === 1 ? `${editaveis[0]!.tipo}:${editaveis[0]!.id}` : "";
    return { canal: inicial?.canal ?? ("telefone" as CanalRegisto), em: paraLocal(emIni), resumo: "", sobre: sobreIni, passo: "", passoEm: "" };
  });
  const enviar = useRef(false);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroServidor, setErroServidor] = useState<string | null>(null);
  const registar = useRegistarContacto();
  const m = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const emData = new Date(f.em);
  const diaMin = Number.isNaN(emData.getTime()) ? undefined : diaLisboa(emData);
  const hojeLisboa = diaLisboa(agora);
  const sobre = [
    { value: "", label: "Geral (sem lead nem edifício)" },
    ...editaveis.map((l) => ({ value: `${l.tipo}:${l.id}`, label: `${l.tipo === "lead" ? "Lead" : "Edifício"} · ${l.nome}` })),
  ];

  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    const e: Record<string, string> = {};
    const em = new Date(f.em);
    if (!f.em || Number.isNaN(em.getTime())) e.em = "Indique quando foi o contacto.";
    else if (em.getTime() > Date.now() + 60_000) e.em = "A data do contacto não pode ser futura.";
    if (!f.resumo.trim()) e.resumo = "O resumo é obrigatório.";
    if (f.passoEm && !e.em && f.passoEm < diaLisboa(em)) e.passoEm = "Não pode ser antes do dia do contacto.";
    setErros(e);
    setErroServidor(null);
    if (Object.keys(e).length) return;
    // não submeter duas vezes (Enter repetido antes de o botão ficar desativado)
    if (enviar.current || registar.isPending) return;
    enviar.current = true;
    const [tipo, id] = f.sobre ? f.sobre.split(":") : [null, null];
    try {
      await registar.mutateAsync({
        contacto_id: pessoa.id, canal: f.canal, em: em.toISOString(), resumo: f.resumo.trim(),
        ...(tipo === "lead" ? { oportunidade_id: id! } : tipo === "edificio" ? { edificio_id: id! } : {}),
        ...(f.passo.trim() ? { proximo_passo: f.passo.trim() } : {}),
        ...(f.passoEm ? { proximo_em: f.passoEm } : {}),
      });
      aoRegistar?.();
      aoFechar();
    } catch (err) {
      setErroServidor(mensagemBmg(err));
    } finally {
      enviar.current = false;
    }
  };

  return (
    <Dialog open onOpenChange={(a) => { if (!a && !registar.isPending) aoFechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submeter} noValidate aria-label="Registar contacto">
          <DialogHeader>
            <DialogTitle>Registar contacto</DialogTitle>
            <DialogDescription>{pessoa.nome}: o que se falou e o que fica combinado. Entra na linha do tempo e no último contacto.</DialogDescription>
          </DialogHeader>
          <div className="my-4 grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Canal">{(p) => (
              <NativeSelect {...p} value={f.canal} options={CANAIS.map((c) => ({ value: c.k, label: c.rotulo }))} onValueChange={(v) => m("canal", v as CanalRegisto)} />
            )}</Campo>
            <Campo rotulo="Quando" erro={erros.em}>{(p) => (
              <Input {...p} type="datetime-local" max={paraLocal(agora)} value={f.em} onChange={(e) => m("em", e.target.value)} />
            )}</Campo>
            <Campo rotulo="Resumo" erro={erros.resumo} largo>{(p) => (
              <Textarea {...p} required rows={3} maxLength={2000} value={f.resumo} onChange={(e) => m("resumo", e.target.value)} />
            )}</Campo>
            <Campo rotulo="Sobre" largo>{(p) => <NativeSelect {...p} value={f.sobre} options={sobre} onValueChange={(v) => m("sobre", v)} />}</Campo>
            <Campo rotulo="Próximo passo">{(p) => <Input {...p} maxLength={500} value={f.passo} onChange={(e) => m("passo", e.target.value)} placeholder="Ex.: Enviar a proposta revista" />}</Campo>
            <Campo rotulo="Data do próximo passo" erro={erros.passoEm}>{(p) => (
              <Input {...p} type="date" min={diaMin} value={f.passoEm} onChange={(e) => m("passoEm", e.target.value)} />
            )}</Campo>
            <div role="group" aria-label="Atalhos da data do próximo passo" className="flex flex-wrap gap-2 sm:col-span-2">
              {ATALHOS_PASSO.map((a) => {
                const dia = somarDiasLisboa(hojeLisboa, a.dias);
                return (
                  <button key={a.rotulo} type="button" onClick={() => m("passoEm", dia)} aria-pressed={f.passoEm === dia}
                    className="inline-flex min-h-9 items-center rounded-full border border-[var(--bmg-line2,hsl(var(--border)))] px-3 text-[13px] aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary">
                    {a.rotulo}
                  </button>
                );
              })}
            </div>
          </div>
          {erroServidor ? <div className="mb-3"><Alerta tom="bad" icone={TriangleAlert}><span role="alert">{erroServidor}</span></Alerta></div> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar} disabled={registar.isPending}>Cancelar</Button>
            <Button type="submit" disabled={registar.isPending}>{registar.isPending ? "A registar…" : "Registar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
