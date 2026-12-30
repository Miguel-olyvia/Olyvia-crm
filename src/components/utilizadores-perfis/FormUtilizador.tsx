// O formulário de utilizador (convidar/criar e editar), num painel lateral no estilo de "Novo negócio": abas Dados, Vínculos e
// Permissões (só leitura, com a origem). Grava na base pela função `aoGravar` (create-user e rpc_update_user), que a página
// liga aos wrappers; a palavra-passe vive só aqui e vai na gravação. Um erro de gravação aparece no painel e o painel não fecha.
// Campo opcional «Pessoa do RH» (só com hr.pessoas.conta.link): liga-se DEPOIS de gravar o utilizador e os vínculos (a RPC exige
// membership ativa); se a ligação falhar, o utilizador fica gravado, o painel fecha e o erro aparece num aviso.
import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "@/hooks/useTranslation";
import { AbaDadosUtilizador } from "./AbaDadosUtilizador";
import { AbaForm, ListaAbasForm, Tabs, TabsContent } from "./AbaForm";
import { AbaVinculosForm, type AcoesVinculos } from "./AbaVinculosForm";
import { CampoPessoaRh } from "./CampoPessoaRh";
import { CopiarAcessos } from "./CopiarAcessos";
import type { ResultadoForm } from "./FormRole";
import type { Editor } from "./logica";
import { PainelFormulario } from "./PainelFormulario";
import { pessoaALigar, temVinculoNaOrganizacao, type EstadoPessoaRh } from "./pessoaRh";
import { desdobrarVinculos, mudarOrganizacoes } from "./regrasVinculos";
import { RodapeForm } from "./RodapeForm";
import { SeparadorPermissoesUtilizador } from "./SeparadorPermissoesUtilizador";
import {
  CHAVE_MODO, type AbaFormUtilizador, type FormAberto, type Organizacao, type Permissao, type Role, type Utilizador,
} from "./tipos";
import { gerarPalavraPasse, utilizadorDeValores, valoresIniciaisUtilizador, vinculoVazio, type ValoresFormUtilizador } from "./utilizadorForm";
import { useFocoCampo } from "./useFocoCampo";
import { useUltimo } from "./useUltimo";
import { abasComErroUtilizador, primeiroErroUtilizador, validarUtilizador, type CampoUtilizador } from "./validacoes";

export type FormUtilizadorAberto = Extract<NonNullable<FormAberto>, { tipo: "utilizador" }>;

/** O resultado da gravação; ao criar traz o `anew_users.id` criado (para ligar à ficha do RH a seguir). */
export type ResultadoGravarUtilizador = { ok: true; id?: string; aviso?: string } | { ok: false; erro: string };

interface FormUtilizadorProps {
  form: FormAberto;
  utilizadores: Utilizador[];
  roles: Role[];
  organizacoes: Organizacao[];
  catalogo: Permissao[];
  editor: Editor;
  /** users.edit com âmbito e sem as proteções de /users, para este utilizador. */
  podeEditar: (u: Utilizador) => boolean;
  /** Mudar a palavra-passe de outro pede users.change_password (a própria muda-se sempre); sem ela o campo não aparece ao editar. */
  podeMudarPalavraPasse: (u: Utilizador) => boolean;
  /** users.manage_roles: sem ele, ao editar, os vínculos e âmbitos só se veem. */
  podeGerirRoles: boolean;
  /** Cria ou guarda na base. Devolve o erro (nunca o engole). */
  aoGravar: (form: FormUtilizadorAberto, valores: ValoresFormUtilizador, original: Utilizador | undefined) => Promise<ResultadoGravarUtilizador>;
  /** O campo «Pessoa do RH». Sem ele, ou sem `podeLigar`, o campo não aparece e nada se liga. */
  pessoaRh?: EstadoPessoaRh;
  aoFechar: () => void;
  aoConcluir: (r: ResultadoForm) => void;
}

interface InteriorProps extends Omit<FormUtilizadorProps, "form" | "aoFechar"> {
  form: FormUtilizadorAberto;
  utilizador: Utilizador | undefined;
  aoSujar: () => void;
}

const ID_DO_CAMPO: Record<CampoUtilizador, string> = {
  nome: "nome", email: "email", telefone: "telefone", palavraPasse: "palavraPasse", vinculos: "v0-org",
};

function acoesDeVinculos(
  valores: ValoresFormUtilizador, mudar: (p: Partial<ValoresFormUtilizador>) => void, { roles, organizacoes, editor }: Pick<InteriorProps, "roles" | "organizacoes" | "editor">,
): AcoesVinculos {
  return {
    // Mudar a organização limpa a role (cada organização oferece as suas).
    mudar: (indice, parcial) => mudar({
      vinculos: valores.vinculos.map((v, i) => {
        if (i !== indice) return v;
        const mudouOrg = parcial.organizacaoId !== undefined && parcial.organizacaoId !== v.organizacaoId;
        return { ...v, ...(mudouOrg ? { roleId: "", ambitos: {} } : {}), ...parcial };
      }),
    }),
    mudarOrganizacoes: (indice, ids) => mudar({
      vinculos: valores.vinculos.map((v, i) => (i === indice ? mudarOrganizacoes(v, ids, roles, organizacoes, editor) : v)),
    }),
    adicionar: () => mudar({ vinculos: [...valores.vinculos, vinculoVazio()] }),
    remover: (indice) => mudar({ vinculos: valores.vinculos.filter((_, i) => i !== indice) }),
  };
}

/** Os valores do formulário, os erros (só depois de tentar enviar) e o que deles se deriva. */
function useEstadoUtilizador(props: InteriorProps, tentou: boolean) {
  const { form, utilizador, utilizadores, podeEditar, podeMudarPalavraPasse, aoSujar, roles, organizacoes } = props;
  const criar = form.modo === "criar";
  const [valores, setValores] = useState<ValoresFormUtilizador>(() => valoresIniciaisUtilizador(utilizador));
  // Um cartão com várias organizações vale por vários vínculos: é assim que se valida, mostra e grava.
  const finais = useMemo(() => ({ ...valores, vinculos: desdobrarVinculos(valores.vinculos, roles, organizacoes) }), [valores, roles, organizacoes]);
  const erros = validarUtilizador(finais, utilizadores, { criar, idAtual: form.id });
  const mudar = (parcial: Partial<ValoresFormUtilizador>) => { aoSujar(); setValores((v) => ({ ...v, ...parcial })); };
  return {
    criar, valores, finais, mudar, erros, mostrados: tentou ? erros : {}, acoes: acoesDeVinculos(valores, mudar, props),
    bloqueado: !criar && !!utilizador && !podeEditar(utilizador),
    mostrarPalavraPasse: criar || !utilizador || podeMudarPalavraPasse(utilizador),
    previsao: useMemo(() => utilizadorDeValores(finais, form.id ?? "novo"), [finais, form.id]),
  };
}

function Interior(props: InteriorProps) {
  const { form, roles, organizacoes, catalogo, editor, podeGerirRoles, utilizador, aoConcluir, aoGravar, pessoaRh } = props;
  const { t } = useTranslation();
  const id = useId();
  const pedirFoco = useFocoCampo();
  const [aba, setAba] = useState<AbaFormUtilizador>(form.aba ?? "dados");
  const [tentou, setTentou] = useState(false);
  const [aGravar, setAGravar] = useState(false);
  const [erroGravar, setErroGravar] = useState<string | null>(null);
  const [pessoaRhId, setPessoaRhId] = useState("");
  const { criar, valores, finais, mudar, erros, mostrados, acoes, bloqueado, mostrarPalavraPasse, previsao } = useEstadoUtilizador(props, tentou);
  const marcas = abasComErroUtilizador(mostrados);
  // Ao criar, o criador escolhe os vínculos (o servidor valida); ao editar, gerir roles é users.manage_roles, como em /users.
  const vinculosBloqueados = bloqueado || (!criar && !podeGerirRoles);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (aGravar) return;
    setTentou(true);
    setErroGravar(null);
    const primeiro = primeiroErroUtilizador(erros);
    if (primeiro) {
      setAba(primeiro.aba);
      pedirFoco(`${id}-${ID_DO_CAMPO[primeiro.campo]}`);
      return;
    }
    setAGravar(true);
    const r = await aoGravar(form, finais, utilizador);
    if (!r.ok) { setAGravar(false); setErroGravar(r.erro); return; }
    // Só depois de o utilizador e os vínculos estarem gravados: a RPC exige membership ativa. Uma falha não desfaz a gravação.
    const aLigar = pessoaALigar(pessoaRh, pessoaRhId, finais.vinculos);
    const alvo = criar ? r.id : form.id;
    let alerta: string | undefined;
    if (pessoaRh && aLigar && alvo) {
      const l = await pessoaRh.ligar(aLigar, alvo);
      if (!l.ok) alerta = t("usersProfiles.form.user.hrPerson.linkError", { message: l.erro });
    }
    setAGravar(false);
    const nome = valores.nome.trim();
    aoConcluir({
      aviso: (criar ? r.aviso : undefined) ?? t(criar ? "usersProfiles.form.user.created" : "usersProfiles.form.user.saved"),
      anuncio: t(criar ? "usersProfiles.form.user.announce.created" : "usersProfiles.form.user.announce.saved", { name: nome }),
      ...(alerta ? { alerta } : {}),
    });
  };

  return (
    <form onSubmit={(e) => { void enviar(e); }} noValidate className="flex min-h-0 flex-1 flex-col">
      <Tabs value={aba} onValueChange={(v) => setAba(v as AbaFormUtilizador)} className="flex min-h-0 flex-1 flex-col">
        <ListaAbasForm aria-label={t("usersProfiles.form.tabs")}>
          <AbaForm value="dados" rotulo={t("usersProfiles.form.user.tab.data")} comErros={marcas.dados} />
          <AbaForm value="vinculos" rotulo={t("usersProfiles.form.user.tab.links")} contador={finais.vinculos.length} comErros={marcas.vinculos} />
          <AbaForm value="permissoes" rotulo={t("usersProfiles.form.user.tab.permissions")} />
        </ListaAbasForm>
        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          <TabsContent value="dados" className="mt-0">
            <AbaDadosUtilizador
              id={id} valores={valores} erros={mostrados} criar={criar} bloqueado={bloqueado} mostrarPalavraPasse={mostrarPalavraPasse} aoMudar={mudar}
              aoGerar={() => mudar({ palavraPasse: gerarPalavraPasse() })}
              extra={pessoaRh?.podeLigar ? (
                <CampoPessoaRh
                  id={id} estado={pessoaRh} valor={pessoaRhId} bloqueado={bloqueado}
                  organizacao={organizacoes.find((o) => o.id === pessoaRh.organizacaoId)?.nome ?? t("usersProfiles.form.user.hrPerson.thisOrg")}
                  temVinculo={temVinculoNaOrganizacao(finais.vinculos, pessoaRh.organizacaoId)}
                  aoMudar={(v) => { props.aoSujar(); setPessoaRhId(v); }}
                />
              ) : undefined}
            />
          </TabsContent>
          <TabsContent value="vinculos" className="mt-0">
            <AbaVinculosForm
              id={id} vinculos={valores.vinculos} erro={mostrados.vinculos} organizacoes={organizacoes} roles={roles}
              editor={editor} catalogo={catalogo} podeEditarAmbitos={podeGerirRoles} bloqueado={vinculosBloqueados} acoes={acoes}
              copiar={criar ? (
                <CopiarAcessos
                  id={id} utilizadores={props.utilizadores} roles={roles} organizacoes={organizacoes} editor={editor}
                  aoCopiar={(vinculos) => mudar({ vinculos })}
                />
              ) : undefined}
            />
          </TabsContent>
          <TabsContent value="permissoes" className="mt-0 space-y-3">
            <p className="text-sm text-muted-foreground">{t("usersProfiles.form.perms.note")}</p>
            <SeparadorPermissoesUtilizador utilizador={previsao} roles={roles} catalogo={catalogo} editor={editor} />
          </TabsContent>
        </div>
      </Tabs>
      {erroGravar && (
        <p role="alert" className="border-t border-destructive/40 bg-destructive/5 px-6 py-3 text-sm text-destructive">
          {t("usersProfiles.form.user.saveError", { message: erroGravar })}
        </p>
      )}
      <RodapeForm
        submeter={bloqueado ? null : t(aGravar ? "usersProfiles.form.user.saving" : criar ? "usersProfiles.form.user.submit.create" : "usersProfiles.form.user.submit.save")}
        desativado={aGravar}
      />
    </form>
  );
}

/** O painel do utilizador: «Convidar utilizador» ou «Editar utilizador». */
export function FormUtilizador({ form, aoFechar, ...resto }: FormUtilizadorProps) {
  const { t } = useTranslation();
  const [sujo, setSujo] = useState(false);
  const ultimo = useUltimo(form?.tipo === "utilizador" ? form : null);
  const aberto = form?.tipo === "utilizador";
  useEffect(() => { if (aberto) setSujo(false); }, [aberto]);
  const utilizador = ultimo?.id ? resto.utilizadores.find((u) => u.id === ultimo.id) : undefined;
  const modo = ultimo?.modo ?? "criar";
  const protegido = modo === "editar" && !!utilizador && !resto.podeEditar(utilizador);
  const selo = modo === "criar" ? "new" : protegido ? "viewing" : "editing";
  return (
    <PainelFormulario
      aberto={aberto} aoFechar={aoFechar} sujo={sujo} pai={t("usersProfiles.title")}
      titulo={t(`usersProfiles.form.user.title.${CHAVE_MODO[modo]}`)} selo={t(`usersProfiles.form.badge.${selo}`)}
    >
      {ultimo && <Interior form={ultimo} utilizador={utilizador} aoSujar={() => setSujo(true)} {...resto} />}
    </PainelFormulario>
  );
}
