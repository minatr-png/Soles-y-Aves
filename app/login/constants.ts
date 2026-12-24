// Compartido entre el formulario (cliente) y las acciones/cookies (servidor).

/** Longitud del código OTP configurada en Supabase Auth. */
export const CODE_LENGTH = 8;

/**
 * Supabase no deja pedir otro código al mismo correo hasta pasados 60 s
 * (límite por defecto de Auth). La cuenta atrás de "Reenviar" lo refleja para
 * no ofrecer un botón que va a fallar.
 */
export const RESEND_COOLDOWN_S = 60;
