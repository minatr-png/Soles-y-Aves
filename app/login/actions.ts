"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { CODE_LENGTH } from "./constants";
import { forgetPendingCode, rememberPendingCode } from "./pending-code";

export type SendCodeState = {
  status: "idle" | "success" | "error";
  message: string;
};

export async function sendCode(
  _prevState: SendCodeState,
  formData: FormData,
): Promise<SendCodeState> {
  // Supabase trata los correos sin distinguir mayúsculas; normalizar evita que
  // el teclado del móvil ("Miguel@…") cree un "usuario" distinto en la cookie.
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();

  if (!email) {
    return { status: "error", message: "Introduce un correo electrónico." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({ email });

  if (error) {
    console.error("Error al enviar el código de acceso:", error.message);
    const rateLimited =
      error.status === 429 || error.code === "over_email_send_rate_limit";
    return {
      status: "error",
      message: rateLimited
        ? "Has pedido varios códigos seguidos. Espera un minuto y vuelve a intentarlo."
        : "No se ha podido enviar el código. Inténtalo de nuevo.",
    };
  }

  await rememberPendingCode(email);

  return {
    status: "success",
    message: `Te hemos enviado un código de acceso a ${email}.`,
  };
}

export type VerifyCodeState = {
  status: "idle" | "error";
  message: string;
};

export async function verifyCode(
  _prevState: VerifyCodeState,
  formData: FormData,
): Promise<VerifyCodeState> {
  const email = String(formData.get("email") ?? "").trim();
  // Por si llega con espacios o guiones (pegado desde el correo).
  const token = String(formData.get("token") ?? "").replace(/\D/g, "");

  if (!email || token.length !== CODE_LENGTH) {
    return {
      status: "error",
      message: `Introduce los ${CODE_LENGTH} dígitos del código.`,
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({
    email,
    token,
    type: "email",
  });

  if (error) {
    console.error("Error al verificar el código:", error.message);
    return {
      status: "error",
      // Supabase devuelve el mismo error para código erróneo y caducado.
      message: "Código incorrecto o caducado. Revísalo o pide uno nuevo.",
    };
  }

  await forgetPendingCode();
  redirect("/");
}

/** "Usar otro correo": que una recarga no vuelva a abrir el paso 2. */
export async function cancelCode() {
  await forgetPendingCode();
}
