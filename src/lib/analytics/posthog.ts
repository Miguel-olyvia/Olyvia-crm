// 10/12 (desempenho): o posthog-js (300 KB) só se pede quando há chave (VITE_POSTHOG_KEY). Antes entrava sempre no arranque da
// aplicação, mesmo sem chave (o testarh não tem), e não fazia nada. As funções continuam a ser chamadas da mesma forma.
type PostHog = typeof import("posthog-js").default;

/**
 * Field names that must never reach PostHog as event/user properties — same
 * PII surface already scrubbed for Sentry in main.tsx (leads/contacts/clients
 * email, phone, NIF, names, addresses).
 */
const PII_KEY_PATTERN = /email|phone|telefone|nif|iban|password|token|address|morada|first_?name|last_?name|display_?name|\bnome\b|signat/i;

/** As ligações secretas (proposta, portal do cliente, portal do fornecedor e do técnico) levam o código depois do «#»: quem o tem age em nome do outro. Nunca sai daqui. */
const CODIGO_SECRETO = /(\/bmg\/(?:proposta|meu|parceiro)[^\s#"]*)#[^\s"]*/g;

export const semCodigos = (texto: string): string => texto.replace(CODIGO_SECRETO, "$1");

function scrubPii<T>(value: T, depth = 0): T {
  if (typeof value === "string") return semCodigos(value) as unknown as T;
  if (depth > 5 || value == null) return value;
  if (Array.isArray(value)) return value.map((v) => scrubPii(v, depth + 1)) as unknown as T;
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] = PII_KEY_PATTERN.test(key) ? "[Filtered]" : scrubPii(val, depth + 1);
    }
    return out as T;
  }
  return value;
}

/** O posthog já iniciado (null sem chave ou se não carregou). */
let pronto: Promise<PostHog | null> | null = null;

/** No-op until VITE_POSTHOG_KEY is set — safe to call unconditionally from app boot. */
export function initAnalytics(): void {
  const key = import.meta.env.VITE_POSTHOG_KEY;
  if (!key || pronto) return;

  pronto = import("posthog-js").then(
    ({ default: posthog }) => {
      posthog.init(key, {
        api_host: import.meta.env.VITE_POSTHOG_HOST || "https://eu.i.posthog.com",
        person_profiles: "identified_only",
        capture_pageview: true,
        // Session recordings are opt-in at the project level in PostHog itself;
        // if enabled later, mask every input by default so form fields (NIF,
        // phone, email, addresses) never appear in a recording.
        session_recording: {
          maskAllInputs: true,
        },
        before_send: (event) => (event ? (scrubPii(event) as typeof event) : event),
      });
      return posthog;
    },
    (e: unknown) => {
      console.warn("[analytics] o PostHog não carregou:", e);
      return null;
    },
  );
}

function comPosthog(f: (p: PostHog) => void): void {
  if (!pronto) return;
  void pronto.then((p) => { if (p) f(p); });
}

/** Call after a successful sign-in. Identifies by user id only — no email/name. */
export function identifyUser(userId: string, properties?: Record<string, unknown>): void {
  comPosthog((p) => p.identify(userId, properties ? scrubPii(properties) : undefined));
}

/** Call on sign-out so the next session doesn't inherit the previous user's identity. */
export function resetAnalytics(): void {
  comPosthog((p) => p.reset());
}

/** Respect a user's opt-out choice (wire to a cookie-consent banner action). */
export function optOutAnalytics(): void {
  comPosthog((p) => p.opt_out_capturing());
}

export function optInAnalytics(): void {
  comPosthog((p) => p.opt_in_capturing());
}
