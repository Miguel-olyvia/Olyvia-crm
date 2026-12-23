// BMLar Beta (18/12/2026): o Pulse do técnico (especificação, secção 11): a localização, o check-in, as fotos e o check-out.
// Privacidade: a localização só se lê entre «Ativar a localização» numa tarefa e o check-in. Nunca se guarda (nem em localStorage)
// nem se envia para lado nenhum a não ser a RPC bmg_beta_tarefa_checkin. Ao desligar, ao mudar de tarefa e ao sair do ecrã: clearWatch.
import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useEscopoBms, useOrgAtivaBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, carregarFicheiroBms, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import type { Ativo, Cliente, Edificio } from "@/lib/bms/tipos";
import { BUCKET_FOTOS, type Tarefa } from "@/lib/bms/tiposOperacao";
import { caminhoDaFotoDeFora, tecnicoDeFora } from "@/lib/bms/ligacaoParceiro";
import { supabase } from "@/integrations/supabase/client";
import {
  caminhoFotoTarefa,
  dimensoesReduzidas,
  erroDoCodigo,
  type ErroLocalizacao,
  type EstadoLocalizacao,
  type Posicao,
} from "@/components/bms/pulse/regrasPulse";

/** O relógio do ecrã: muda de X em X ms (para «hoje» mudar à meia-noite e a próxima tarefa avançar). */
export function useAgora(ms = 60_000): Date {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setAgora(new Date()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return agora;
}

// ---------------------------------------------------------------------------------------------------------------- localização

export interface Localizacao {
  estado: EstadoLocalizacao;
  posicao: Posicao | null;
  erro: ErroLocalizacao | null;
}

const DESLIGADA: Localizacao = { estado: "desligada", posicao: null, erro: null };

/** As opções do watchPosition: GPS, posições com até 10 s e 20 s para cada resposta. */
export const OPCOES_GPS: PositionOptions = { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 };

/**
 * Lê a posição só enquanto `ativa` for true (watchPosition). Quando passa a false, ao desmontar, ou com `tentarOutraVez`:
 * clearWatch e o estado volta a «desligada», sem posição guardada.
 */
export function useLocalizacao(ativa: boolean): Localizacao & { tentarOutraVez: () => void } {
  const [estado, setEstado] = useState<Localizacao>(DESLIGADA);
  const [volta, setVolta] = useState(0);

  useEffect(() => {
    if (!ativa) {
      setEstado(DESLIGADA);
      return;
    }
    const geo = typeof navigator !== "undefined" ? navigator.geolocation : undefined;
    const seguro = typeof window === "undefined" || window.isSecureContext !== false;
    if (!geo || !seguro) {
      setEstado({ estado: "erro", posicao: null, erro: "sem_suporte" });
      return;
    }
    let vivo = true;
    setEstado({ estado: "a_procurar", posicao: null, erro: null });
    const id = geo.watchPosition(
      (p) => {
        if (!vivo) return;
        setEstado({ estado: "ok", posicao: { lat: p.coords.latitude, lng: p.coords.longitude, precisao: Number.isFinite(p.coords.accuracy) ? p.coords.accuracy : null, em: Number.isFinite(p.timestamp) && p.timestamp > 0 ? p.timestamp : Date.now() }, erro: null });
      },
      (e) => {
        if (!vivo) return;
        const erro = erroDoCodigo(e.code);
        // Sem permissão não vale a pena continuar a vigiar; com tempo esgotado ou sem sinal, o watch continua a tentar.
        // A última posição fica com o seu instante: passado 1 minuto deixa de contar para o check-in (regrasPulse.posicaoValida).
        if (erro === "negada") geo.clearWatch(id);
        setEstado((antes) => ({ estado: antes.posicao && erro !== "negada" ? "ok" : "erro", posicao: erro === "negada" ? null : antes.posicao, erro }));
      },
      OPCOES_GPS,
    );
    return () => {
      vivo = false;
      geo.clearWatch(id);
    };
  }, [ativa, volta]);

  const tentarOutraVez = useCallback(() => setVolta((v) => v + 1), []);
  return { ...(ativa ? estado : DESLIGADA), tentarOutraVez };
}

// ---------------------------------------------------------------------------------------------------------------- o local da tarefa

export interface LocalTarefa {
  /** undefined = a RLS não deixou ler (ou não existe). */
  edificio: Pick<Edificio, "id" | "nome" | "morada" | "latitude" | "longitude"> | undefined;
  cliente: Pick<Cliente, "id" | "nome"> | undefined;
  ativo: Pick<Ativo, "id" | "nome" | "codigo" | "piso" | "tipo"> | undefined;
}

/** O edifício, o cliente e o ativo de uma tarefa. Lê pelo id: a RLS decide (uma subempresa não lê os clientes; fica sem nome). */
export function useLocalTarefa(t: { id: string; edificio_id: string; cliente_id: string; ativo_id: string | null } | null | undefined) {
  const org = useOrgAtivaBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "pulse-local", t?.id ?? null, t?.edificio_id ?? null, t?.cliente_id ?? null, t?.ativo_id ?? null],
    enabled: !!org && !!t,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<LocalTarefa> => {
      const [edificio, cliente, ativo] = await Promise.all([
        lerBms<LocalTarefa["edificio"] | null>(dbBms.from("bmg_beta_edificios").select("id, nome, morada, latitude, longitude").eq("id", t!.edificio_id).maybeSingle()),
        // O nome do cliente vem por RPC: uma subempresa não lê a ficha dos clientes (tem NIF e contactos), só o nome dos que serve.
        lerBms<{ id: string; nome: string }[] | null>(dbBms.rpc("bmg_beta_clientes_nomes", { p_ids: [t!.cliente_id] })).then((l) => l?.[0] ?? null),
        t!.ativo_id
          ? lerBms<LocalTarefa["ativo"] | null>(dbBms.from("bmg_beta_ativos").select("id, nome, codigo, piso, tipo").eq("id", t!.ativo_id).maybeSingle())
          : Promise.resolve(null),
      ]);
      return { edificio: edificio ?? undefined, cliente: cliente ?? undefined, ativo: ativo ?? undefined };
    },
  });
}

/**
 * Uma tarefa pelo id, no âmbito da empresa ativa (mãe: organization_id; subempresa: empresa_responsavel_id) e, se dado, do técnico.
 * Para o endereço `?tarefa=` de uma tarefa que já não está nas listas (por exemplo concluída de um dia anterior).
 */
export function useTarefaPorId(id: string | null, tecnicoPessoaId?: string, opcoes: { ativo?: boolean } = {}) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "pulse-tarefa", ehMae, id, tecnicoPessoaId ?? null],
    enabled: pronto && !!id && (opcoes.ativo ?? true),
    queryFn: () => {
      let q = dbBms.from("bmg_beta_tarefas").select("*").eq("id", id).is("deleted_at", null).eq(ehMae ? "organization_id" : "empresa_responsavel_id", org);
      if (tecnicoPessoaId) q = q.eq("tecnico_pessoa_id", tecnicoPessoaId);
      return lerBms<Tarefa | null>(q.maybeSingle());
    },
  });
}

export type EdificioCurto = Pick<Edificio, "id" | "nome" | "morada">;

/** Os nomes e as moradas de vários edifícios (para as listas). Os que a RLS esconde ficam de fora. */
export function useEdificiosPorId(ids: readonly string[]) {
  const org = useOrgAtivaBms();
  const unicos = [...new Set(ids)].sort();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "pulse-edificios", unicos.join(",")],
    enabled: !!org && unicos.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const linhas = await lerBms<EdificioCurto[]>(dbBms.from("bmg_beta_edificios").select("id, nome, morada").in("id", unicos));
      return new Map((linhas ?? []).map((e) => [e.id, e]));
    },
  });
}

// ---------------------------------------------------------------------------------------------------------------- check-in e check-out

/** Check-in: a posição vai só para aqui. Devolve a distância em metros (ou null se o edifício não tem coordenadas). */
export function useCheckin() {
  return useEscreverBms<{ tarefaId: string; posicao: Posicao }, number | null>(
    async ({ tarefaId, posicao }) => lerBms<number | null>(dbBms.rpc("bmg_beta_tarefa_checkin", { p_tarefa: tarefaId, p_lat: posicao.lat, p_lng: posicao.lng })),
    (d) => (d == null ? "Check-in feito." : `Check-in feito, a ${d} m do edifício.`),
  );
}

/** O técnico de fora não pode ir: o serviço volta à BMG Services, com a razão. */
export function useDevolverTarefa() {
  return useEscreverBms<{ tarefaId: string; motivo: string }, unknown>(async ({ tarefaId, motivo }) => {
    const fora = tecnicoDeFora();
    if (!fora) throw new Error("Isto só se faz na agenda que abre pela ligação.");
    return lerBms(fora.agir("devolver", { tarefa_id: tarefaId, motivo }));
  }, "A BMG Services já sabe que não pode ir");
}

/** Reduz uma foto no browser (lado maior até 1600 px, JPEG 0,8). Se não der, devolve null e carrega-se o original. */
export async function reduzirImagem(ficheiro: File, max = 1600, qualidade = 0.8): Promise<Blob | null> {
  try {
    if (typeof document === "undefined") return null;
    let fonte: CanvasImageSource;
    let largura: number, altura: number;
    let fechar = () => {};
    if (typeof createImageBitmap === "function") {
      const bmp = await createImageBitmap(ficheiro, { imageOrientation: "from-image" });
      fonte = bmp; largura = bmp.width; altura = bmp.height; fechar = () => bmp.close();
    } else {
      const url = URL.createObjectURL(ficheiro);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        fonte = img; largura = img.naturalWidth; altura = img.naturalHeight;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    const d = dimensoesReduzidas(largura, altura, max);
    const canvas = document.createElement("canvas");
    canvas.width = d.largura;
    canvas.height = d.altura;
    const ctx = canvas.getContext("2d");
    if (!ctx) { fechar(); return null; }
    ctx.drawImage(fonte, 0, 0, d.largura, d.altura);
    fechar();
    return await new Promise<Blob | null>((ok) => canvas.toBlob((b) => ok(b), "image/jpeg", qualidade));
  } catch {
    return null;
  }
}

function novoUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

/** O telemóvel não conseguiu ler ou reduzir a foto: repetir não adianta, tem de se tirar outra. */
export class FotoPorPreparar extends Error {}

/** Carrega uma foto do check-out para `{organization_id da tarefa}/tarefas/{tarefa_id}/{uuid}.jpg` (reduzida, se der). */
export async function carregarFotoTarefa(orgTarefa: string, tarefaId: string, ficheiro: File): Promise<string> {
  const reduzida = await reduzirImagem(ficheiro), fora = tecnicoDeFora();
  if (fora) {
    if (!reduzida) throw new FotoPorPreparar("A foto não se conseguiu preparar.");
    const caminho = await caminhoDaFotoDeFora(fora, tarefaId);
    const { error } = await supabase.storage.from(BUCKET_FOTOS).upload(caminho, reduzida, { contentType: "image/jpeg", upsert: false });
    // a autorização é da base: se o armazém a recusa, a ligação deixou de valer ou o serviço mudou de mãos
    if (error) throw /row-level security|unauthorized/i.test(error.message) ? new Error("BMS701: esta ligação já não deixa juntar fotos a este serviço. Peça uma nova ao seu responsável.") : error;
    return caminho;
  }
  if (reduzida) return carregarFicheiroBms(caminhoFotoTarefa(orgTarefa, tarefaId, novoUuid(), "jpg"), reduzida, "image/jpeg");
  const ext = (ficheiro.name.split(".").pop() ?? "").toLowerCase();
  const extensao = /^(jpe?g|png|webp|heic|heif)$/.test(ext) ? ext : "jpg";
  return carregarFicheiroBms(caminhoFotoTarefa(orgTarefa, tarefaId, novoUuid(), extensao), ficheiro, ficheiro.type || undefined);
}
