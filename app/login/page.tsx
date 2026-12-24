import { LoginForm } from "./login-form";
import { readLoginCookies } from "./pending-code";

export default async function LoginPage() {
  const { rememberedEmail, pending } = await readLoginCookies();

  return (
    <>
      <div className="app-shell-bg" aria-hidden>
        <div className="blob blob-red" />
        <div className="blob blob-ink" />
        <div className="blob blob-salmon" />
      </div>

      <div className="auth-shell">
        <LoginForm
          initialStep={pending ? "code" : "email"}
          initialEmail={pending?.email ?? rememberedEmail}
          initialResendIn={pending?.resendInSeconds ?? 0}
        />
      </div>
    </>
  );
}
