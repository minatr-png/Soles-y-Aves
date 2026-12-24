"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { OtpInput } from "./otp-input";
import { CODE_LENGTH, RESEND_COOLDOWN_S } from "./constants";
import {
  cancelCode,
  sendCode,
  verifyCode,
  type SendCodeState,
  type VerifyCodeState,
} from "./actions";

const initialSendState: SendCodeState = { status: "idle", message: "" };
const initialVerifyState: VerifyCodeState = { status: "idle", message: "" };

function formatCountdown(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function LoginForm({
  initialStep,
  initialEmail,
  initialResendIn,
}: {
  /** "code" si ya se había enviado un código (recarga, PWA descartada…). */
  initialStep: "email" | "code";
  initialEmail: string;
  initialResendIn: number;
}) {
  const [step, setStep] = useState(initialStep);
  const [email, setEmail] = useState(initialEmail);

  // Paso 1 (y también el reenvío desde el paso 2)
  const [sendState, setSendState] = useState<SendCodeState>(initialSendState);
  const [sendPending, setSendPending] = useState(false);

  // Paso 2
  const formRef = useRef<HTMLFormElement>(null);
  const otpRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [resendIn, setResendIn] = useState(initialResendIn);
  const [resent, setResent] = useState(false);

  const [verifyState, verifyAction, verifyPending] = useActionState(
    async (prev: VerifyCodeState, formData: FormData) => {
      const result = await verifyCode(prev, formData);
      // Si el código es bueno, verifyCode redirige y aquí no llega un resultado.
      if (!result) return prev;
      // Código rechazado: se vacía para reintentar sin borrar 8 dígitos a mano.
      // El input sigue enfocado (solo estaba readOnly), así que basta con escribir.
      if (result.status === "error") setCode("");
      return result;
    },
    initialVerifyState,
  );

  // El error se oculta en cuanto se empieza a escribir otra vez; se guarda qué
  // resultado se descartó para que el siguiente error vuelva a mostrarse.
  const [dismissedVerify, setDismissedVerify] = useState<VerifyCodeState | null>(
    null,
  );
  const showVerifyError =
    verifyState.status === "error" && verifyState !== dismissedVerify;

  const missing = CODE_LENGTH - code.length;

  // Cuenta atrás del botón "Reenviar código"
  useEffect(() => {
    if (step !== "code" || resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [step, resendIn]);

  async function requestCode(address: string) {
    const formData = new FormData();
    formData.set("email", address);
    setSendPending(true);
    const result = await sendCode(initialSendState, formData);
    setSendPending(false);
    setSendState(result);
    return result;
  }

  async function handleSend(formData: FormData) {
    const address = String(formData.get("email") ?? "").trim().toLowerCase();
    const result = await requestCode(address);
    if (result.status === "success") {
      setEmail(address);
      setCode("");
      setResent(false);
      setResendIn(RESEND_COOLDOWN_S);
      setDismissedVerify(verifyState);
      setStep("code");
    }
  }

  async function handleResend() {
    setDismissedVerify(verifyState);
    setResent(false);
    const result = await requestCode(email);
    if (result.status === "success") {
      setCode("");
      setResent(true);
      setResendIn(RESEND_COOLDOWN_S);
    }
    otpRef.current?.focus();
  }

  function handleCodeChange(next: string) {
    // flushSync: el input debe tener ya el valor saneado (sin espacios del
    // pegado) cuando el formulario lea sus datos al enviarse.
    flushSync(() => setCode(next));
    setDismissedVerify(verifyState);
    setResent(false);
    if (sendState.status === "error") setSendState(initialSendState);

    // Al completar el código (tecleado, pegado o autorrelleno del SMS/correo
    // en iOS) se envía solo: no hace falta pulsar "Entrar".
    if (next.length === CODE_LENGTH && next !== code && !verifyPending) {
      formRef.current?.requestSubmit();
    }
  }

  function handleChangeEmail() {
    setCode("");
    setDismissedVerify(verifyState);
    setSendState(initialSendState);
    setResent(false);
    setStep("email");
    void cancelCode();
  }

  return (
    <div className="auth-card">
      <div className="auth-brand">
        <div className="brand-mark" />
        <span className="auth-brand-name">Ahorros</span>
      </div>

      <div className="auth-steps" aria-hidden>
        <span className="auth-step-dot" data-active="true" />
        <span className="auth-step-dot" data-active={step === "code"} />
      </div>

      {step === "code" ? (
        <>
          <p className="kicker">Paso 2 de 2</p>
          <p className="auth-lede">
            Introduce el código de {CODE_LENGTH} dígitos que hemos enviado a{" "}
            <strong>{email}</strong>.
          </p>

          <form ref={formRef} action={verifyAction} className="auth-form">
            <input type="hidden" name="email" value={email} />

            <div className="field">
              <label htmlFor="token" className="field-label">
                Código de acceso
              </label>
              <OtpInput
                id="token"
                name="token"
                length={CODE_LENGTH}
                value={code}
                onValueChange={handleCodeChange}
                inputRef={otpRef}
                invalid={showVerifyError}
                busy={verifyPending}
                describedBy={showVerifyError ? "token-error" : "token-hint"}
                autoFocus
              />
            </div>

            <button
              type="submit"
              disabled={verifyPending || missing > 0}
              className="btn-auth"
              data-busy={verifyPending}
            >
              {verifyPending
                ? "Comprobando…"
                : missing === 0
                  ? "Entrar"
                  : missing === 1
                    ? "Falta 1 dígito"
                    : `Faltan ${missing} dígitos`}
            </button>

            <div aria-live="polite" className="auth-notes">
              {showVerifyError && (
                <p id="token-error" className="auth-note" data-tone="error">
                  <span className="auth-note-dot" aria-hidden />
                  {verifyState.message}
                </p>
              )}
              {sendState.status === "error" && (
                <p className="auth-note" data-tone="error">
                  <span className="auth-note-dot" aria-hidden />
                  {sendState.message}
                </p>
              )}
              {resent && (
                <p className="auth-note">
                  <span className="auth-note-dot" aria-hidden />
                  Te hemos enviado un código nuevo. El anterior ya no sirve.
                </p>
              )}
            </div>

            <div className="auth-resend">
              <span id="token-hint">
                ¿No te llega? Mira en la carpeta de spam o
              </span>
              <button
                type="button"
                className="btn-auth-link"
                onClick={handleResend}
                disabled={resendIn > 0 || sendPending || verifyPending}
              >
                {sendPending
                  ? "enviando…"
                  : resendIn > 0
                    ? `reenvíalo en ${formatCountdown(resendIn)}`
                    : "pide otro"}
              </button>
            </div>

            <button
              type="button"
              onClick={handleChangeEmail}
              disabled={verifyPending}
              className="btn-auth-ghost"
            >
              Usar otro correo
            </button>
          </form>
        </>
      ) : (
        <>
          <p className="kicker">Paso 1 de 2</p>
          <p className="auth-lede">
            Te enviaremos un código de un solo uso a tu correo. Sin contraseñas.
          </p>

          {/* onSubmit y no action={…}: una acción de formulario corre dentro de
              una transición y React no pinta setSendPending(true) hasta que
              termina, así que el spinner nunca llegaba a verse. */}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (sendPending) return;
              void handleSend(new FormData(event.currentTarget));
            }}
            className="auth-form"
          >
            <div className="field">
              <label htmlFor="email" className="field-label">
                Correo electrónico
              </label>
              <input
                id="email"
                name="email"
                type="email"
                inputMode="email"
                required
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="send"
                autoFocus
                placeholder="tu@correo.com"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (sendState.status === "error") {
                    setSendState(initialSendState);
                  }
                }}
                aria-invalid={sendState.status === "error"}
                aria-describedby={
                  sendState.status === "error" ? "email-error" : undefined
                }
                readOnly={sendPending}
                className="field-control"
              />
            </div>

            <button
              type="submit"
              disabled={sendPending}
              className="btn-auth"
              data-busy={sendPending}
            >
              {sendPending ? "Enviando código…" : "Enviar código de acceso"}
            </button>

            <div aria-live="polite" className="auth-notes">
              {sendState.status === "error" && (
                <p id="email-error" className="auth-note" data-tone="error">
                  <span className="auth-note-dot" aria-hidden />
                  {sendState.message}
                </p>
              )}
            </div>
          </form>
        </>
      )}
    </div>
  );
}
