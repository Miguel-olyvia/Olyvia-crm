-- Sinais de interesse da campanha de emails do grupo (plataforma BMLAR, campanha Boas Festas).
--
-- A plataforma de emails envia à função campanha-eventos cada pedido de presente, clique no botão
-- dos presentes, resposta «Quero avançar» e chamada registada pela equipa. Cada um fica aqui, ligado à
-- pessoa (entity_id) e à lead ou ao cliente. A lista de leads mostra um destaque («Pediu presente»,
-- «Interessado») e o detalhe da lead mostra o cartão com o que é preciso para ligar.
--
-- Só a função (service role) escreve. Quem vê a lead ou o cliente vê os sinais dele: a política de
-- leitura pergunta à própria tabela anew_leads/anew_clients, que corre com a RLS delas.
-- Não mexe em anew_leads, por isso não muda a fase nem a ordenação da lista.

CREATE TABLE IF NOT EXISTS public.campanha_sinais (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  entity_id       uuid NOT NULL REFERENCES public.anew_entities(id) ON DELETE CASCADE,
  lead_id         uuid REFERENCES public.anew_leads(id) ON DELETE SET NULL,
  client_id       uuid REFERENCES public.anew_clients(id) ON DELETE SET NULL,
  ref             text NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('pedido', 'clique', 'resposta', 'chamada')),
  campaign        text NOT NULL DEFAULT 'Boas Festas',
  brand           text,
  email_code      text,
  email_title     text,
  gift            text,
  preferred_time  text,
  message         text,
  answer          text,
  outcome         text,
  notes           text,
  author          text,
  contact_name    text,
  contact_email   text,
  contact_phone   text,
  occurred_at     timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT campanha_sinais_ref_unico UNIQUE (organization_id, ref)
);

COMMENT ON TABLE public.campanha_sinais IS
  'Sinais de interesse vindos da plataforma de emails (pedido, clique, resposta, chamada). Escrita só pela função campanha-eventos.';

CREATE INDEX IF NOT EXISTS campanha_sinais_entity_idx ON public.campanha_sinais (entity_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS campanha_sinais_lead_idx ON public.campanha_sinais (lead_id) WHERE lead_id IS NOT NULL;

ALTER TABLE public.campanha_sinais ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS campanha_sinais_select ON public.campanha_sinais;
CREATE POLICY campanha_sinais_select
  ON public.campanha_sinais
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (
    organization_id IN (SELECT public.get_user_visible_org_ids((SELECT auth.uid())))
    AND (
      EXISTS (SELECT 1 FROM public.anew_leads l WHERE l.id = campanha_sinais.lead_id)
      OR EXISTS (SELECT 1 FROM public.anew_clients c WHERE c.id = campanha_sinais.client_id)
    )
  );

-- Sem políticas de escrita: authenticated não insere, não muda, não apaga.
REVOKE INSERT, UPDATE, DELETE ON public.campanha_sinais FROM anon, authenticated;
GRANT SELECT ON public.campanha_sinais TO authenticated;
GRANT ALL ON public.campanha_sinais TO service_role;
