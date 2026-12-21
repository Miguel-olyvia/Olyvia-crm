import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Editar a lead grava o email nos dois sitios: na lead (rpc_update_lead) e na ficha
// (anew_entity_emails, que a proposta e o PDF leem). O formulario abre com o email ACTUAL
// da ficha e a sincronizacao compara com a ficha, nao com field_values.

let tableRows: Record<string, unknown> = {};
const rpc = vi.fn();
const linkEmail = vi.fn();
const linkPhone = vi.fn();

vi.mock("@/integrations/supabase/client", () => {
  const makeBuilder = (table: string) => {
    const builder: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order", "limit", "is", "or"]) builder[m] = () => builder;
    builder.maybeSingle = () => Promise.resolve({ data: tableRows[table] ?? null, error: null });
    builder.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
    return builder;
  };
  return {
    supabase: {
      from: (table: string) => makeBuilder(table),
      rpc: (...args: unknown[]) => rpc(...args),
      functions: { invoke: vi.fn().mockResolvedValue({ data: null, error: null }) },
    },
  };
});
vi.mock("@/hooks/useLeadPipelineRules", () => ({
  useLeadPipelineRules: () => ({ stages: [], enforceStageTransitions: false, transitions: [] }),
}));
vi.mock("@/hooks/useTranslation", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/leads/fieldDefinitions", () => ({
  createSupabaseLeadDialogFieldDefinitionResolverClient: () => ({}),
  resolveLeadDialogFieldDefinitions: async () => [],
}));
vi.mock("@/lib/leads/entityOwnerSync", () => ({ setEntityOwner: vi.fn(), notifyOwnerChangeVisits: vi.fn() }));
vi.mock("@/utils/auditContext", () => ({ withAuditContext: (_s: unknown, _u: unknown, fn: () => unknown) => fn() }));
vi.mock("@/utils/friendlyError", () => ({ getFriendlyErrorMessage: async (e: { message?: string }) => e?.message ?? "erro" }));
vi.mock("@/utils/orgFiscalEntity", () => ({ linkEntityFiscalEntity: vi.fn() }));
vi.mock("@/utils/entityContactSync", () => ({
  linkEntityAddress: vi.fn(),
  linkEntityEmail: (...a: unknown[]) => linkEmail(...a),
  linkEntityPhone: (...a: unknown[]) => linkPhone(...a),
  splitPhoneCountryCode: (v: string) => ({ phone: v.trim(), countryCode: "+351" }),
}));
vi.mock("@/lib/duplicateBlockingRule", () => ({ checkNifCollisionOnEdit: async () => ({ collisions: [], error: null }) }));
vi.mock("@/components/leads/DynamicFormField", () => ({ DynamicFormField: () => null }));
vi.mock("@/components/leads/LeadPhoneField", () => ({ LeadPhoneField: () => null }));

import { AnewLeadEditDialog } from "@/components/leads/AnewLeadEditDialog";

const person = { type: "person", display_name: "Rui Silva", first_name: "Rui", last_name: "Silva", company_name: null };

async function open(field_values: Record<string, unknown>, entityEmail: string | null) {
  tableRows = {
    anew_entities: person,
    anew_entity_emails: entityEmail ? { email: entityEmail } : null,
    anew_entity_phones: null,
  };
  render(
    <AnewLeadEditDialog
      open
      onOpenChange={vi.fn()}
      lead={{
        id: "lead-1", organization_id: "org-1", campaign_id: null, entity_id: "ent-1",
        field_values, status: "new", source: null, notes: null, assigned_to: null,
      } as never}
      companyId="org-1"
      companyUsers={[]}
      onLeadUpdated={vi.fn()}
      userId="user-1"
    />,
  );
  await waitFor(() => expect(screen.getByRole("button", { name: /guardar alterações/i })).not.toBeDisabled());
  await waitFor(() => expect(screen.getByRole("radio", { name: /pessoa/i })).toBeChecked());
}

const save = async () => {
  fireEvent.click(screen.getByRole("button", { name: /guardar alterações/i }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith("rpc_update_lead", expect.anything()));
};
const updateLeadArgs = () => rpc.mock.calls.find((c) => c[0] === "rpc_update_lead")?.[1] as Record<string, any>;

beforeEach(() => {
  rpc.mockReset();
  linkEmail.mockReset();
  linkPhone.mockReset();
  rpc.mockImplementation(async () => ({ data: null, error: null }));
});

describe("AnewLeadEditDialog: email gravado na lead e na ficha", () => {
  it("abre com o email actual da ficha quando field_values esta desfasado", async () => {
    await open({ first_name: "Rui", last_name: "Silva", email: "velho@x.pt" }, "ficha@x.pt");
    await waitFor(() => expect(screen.getByDisplayValue("ficha@x.pt")).toBeInTheDocument());
    expect(screen.queryByDisplayValue("velho@x.pt")).toBeNull();
  });

  it("mudar o email grava-o na lead e na ficha", async () => {
    await open({ first_name: "Rui", last_name: "Silva", email: "antigo@x.pt" }, "antigo@x.pt");
    const input = await screen.findByDisplayValue("antigo@x.pt");
    fireEvent.change(input, { target: { value: "novo@x.pt" } });
    await save();
    await waitFor(() => expect(linkEmail).toHaveBeenCalledWith("ent-1", "novo@x.pt", "user-1"));
    expect(updateLeadArgs().p_field_values.email).toBe("novo@x.pt");
  });

  it("lead ja com o email novo e ficha com o antigo: voltar a escrever o novo grava na ficha", async () => {
    // field_values = novo (sincronizacao anterior falhou), ficha = antigo
    await open({ first_name: "Rui", last_name: "Silva", email: "novo@x.pt" }, "antigo@x.pt");
    const input = await screen.findByDisplayValue("antigo@x.pt");
    fireEvent.change(input, { target: { value: "novo@x.pt" } });
    await save();
    await waitFor(() => expect(linkEmail).toHaveBeenCalledWith("ent-1", "novo@x.pt", "user-1"));
  });

  it("email igual ao da ficha nao chama a sincronizacao", async () => {
    await open({ first_name: "Rui", last_name: "Silva", email: "igual@x.pt" }, "igual@x.pt");
    await screen.findByDisplayValue("igual@x.pt");
    await save();
    expect(linkEmail).not.toHaveBeenCalled();
  });

  it("ficha sem email: o email da lead e gravado na ficha", async () => {
    await open({ first_name: "Rui", last_name: "Silva", email: "so-na-lead@x.pt" }, null);
    await screen.findByDisplayValue("so-na-lead@x.pt");
    await save();
    await waitFor(() => expect(linkEmail).toHaveBeenCalledWith("ent-1", "so-na-lead@x.pt", "user-1"));
  });
});
