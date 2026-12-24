import "server-only";
import { cookies } from "next/headers";
import { RESEND_COOLDOWN_S } from "./constants";

/**
 * Recuerda en cookies que hay un código pendiente de introducir.
 *
 * Sin esto, recargar la página (o que el móvil descarte la PWA al ir a la app
 * de correo a copiar el código) devolvía al paso 1 y obligaba a pedir un código
 * nuevo, invalidando el que ya había llegado. Va en cookie y no en
 * localStorage para que la página se pinte ya en el paso correcto desde el
 * servidor, sin parpadeo del paso 1 al 2.
 */

const PENDING_COOKIE = "ahorros-login-pending";
const EMAIL_COOKIE = "ahorros-login-email";

/** Lo que tarda en caducar un código OTP en Supabase (1 h por defecto). */
const PENDING_MAX_AGE_S = 60 * 60;
const EMAIL_MAX_AGE_S = 60 * 60 * 24 * 365;

const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

export type LoginCookies = {
  /** Correo usado la última vez, para rellenar el paso 1. */
  rememberedEmail: string;
  /** Código enviado y aún no usado, si lo hay. */
  pending: { email: string; resendInSeconds: number } | null;
};

export async function readLoginCookies(): Promise<LoginCookies> {
  const store = await cookies();
  const rememberedEmail = store.get(EMAIL_COOKIE)?.value ?? "";

  let pending: LoginCookies["pending"] = null;
  const raw = store.get(PENDING_COOKIE)?.value;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { email?: unknown; sentAt?: unknown };
      if (typeof parsed.email === "string" && typeof parsed.sentAt === "number") {
        const elapsed = Math.floor((Date.now() - parsed.sentAt) / 1000);
        if (elapsed < PENDING_MAX_AGE_S) {
          pending = {
            email: parsed.email,
            resendInSeconds: Math.max(0, RESEND_COOLDOWN_S - elapsed),
          };
        }
      }
    } catch {
      // Cookie corrupta: se ignora y se empieza por el paso 1.
    }
  }

  return { rememberedEmail, pending };
}

/** Solo desde una Server Function (escribe cookies). */
export async function rememberPendingCode(email: string) {
  const store = await cookies();
  store.set(PENDING_COOKIE, JSON.stringify({ email, sentAt: Date.now() }), {
    ...cookieOptions,
    maxAge: PENDING_MAX_AGE_S,
  });
  store.set(EMAIL_COOKIE, email, { ...cookieOptions, maxAge: EMAIL_MAX_AGE_S });
}

/** Solo desde una Server Function (escribe cookies). */
export async function forgetPendingCode() {
  const store = await cookies();
  store.delete(PENDING_COOKIE);
}
