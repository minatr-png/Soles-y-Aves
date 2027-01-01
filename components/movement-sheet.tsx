"use client";

import { createContext, useContext, useEffect, useRef, useState, use, Suspense } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Account, Category, HouseholdMember, MovementKind, Transaction } from "@/lib/supabase/types";
import { ownerLabel } from "@/lib/derive";
import { createTransaction, updateTransaction } from "@/lib/mutations";
import { money, moneyBalance } from "@/lib/format";
import { updateSearchParams } from "@/lib/url-state";

export type MovementSheetData = {
  householdId: string;
  accounts: Account[];
  categories: Category[];
  members: HouseholdMember[];
  // Saldo histórico por cuenta en céntimos (saldo(account), calculado en el
  // layout sobre listAllTransactions).
  balances: Record<string, number>;
};

// Último movimiento creado sin cerrar la hoja. `staleData` es el objeto de
// datos que había al guardar: mientras siga siendo el mismo, el refresh no ha
// llegado y el saldo mostrado todavía no incluye ese movimiento.
type LastSaved = {
  label: string;
  staleData: MovementSheetData | null;
};

type FormState = {
  id: string | null;
  originalAccountId?: string;
  originalToAccountId?: string | null;
  kind: MovementKind;
  amount: string;
  date: string;
  accountId: string;
  toAccountId: string;
  categoryId: string;
  note: string;
};

type FormUpdate = FormState | ((prev: FormState) => FormState);

type MovementSheetContextValue = {
  openNew: () => void;
  openEdit: (tx: Transaction) => void;
};

const MovementSheetContext = createContext<MovementSheetContextValue | null>(null);

export function useMovementSheet(): MovementSheetContextValue {
  const ctx = useContext(MovementSheetContext);
  if (!ctx) throw new Error("useMovementSheet debe usarse dentro de MovementSheetProvider");
  return ctx;
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function emptyForm(): FormState {
  return {
    id: null,
    kind: "expense",
    amount: "",
    date: todayIso(),
    accountId: "",
    toAccountId: "",
    categoryId: "",
    note: "",
  };
}

function normalizeAmountInput(value: string): string {
  const sanitized = value.replace(/[^\d,.-]/g, "");
  if (!sanitized) return "";

  const normalized = sanitized.replace(",", ".");
  const pieces = normalized.split(".");

  if (pieces.length > 2) {
    return `${pieces[0]}.${pieces.slice(1).join("")}`;
  }

  if (normalized === "." || normalized === "-") return "";

  return normalized;
}

function finalizeAmountInput(value: string): string {
  const normalized = normalizeAmountInput(value);
  if (!normalized) return "";

  const numeric = Number(normalized);
  if (!Number.isFinite(numeric)) return "";

  return `${numeric.toFixed(2)}€`;
}

function parseAmount(value: string): number {
  return Number(value.replace(/€/g, "").replace(",", "."));
}

function formFromTransaction(tx: Transaction): FormState {
  return {
    id: tx.id,
    originalAccountId: tx.account_id,
    originalToAccountId: tx.to_account_id,
    kind: tx.kind,
    amount: finalizeAmountInput((tx.amount_cents / 100).toFixed(2)),
    date: tx.occurred_on,
    accountId: tx.account_id,
    toAccountId: tx.to_account_id ?? "",
    categoryId: tx.category_id ?? "",
    note: tx.note,
  };
}

const KIND_LABEL: Record<MovementKind, string> = {
  expense: "Gasto",
  income: "Ingreso",
  transfer: "Traspaso",
};

type Props = {
  dataPromise: Promise<MovementSheetData | null>;
  children: React.ReactNode;
};

// The provider itself never awaits `dataPromise`, so it and `children` render
// immediately; only opening the sheet (SheetForm, below) resolves it, behind
// its own Suspense boundary that doesn't gate the rest of the page.
export function MovementSheetProvider({ dataPromise, children }: Props) {
  const [form, setForm] = useState<FormState | null>(null);

  function openNew() {
    setForm(emptyForm());
  }

  function openEdit(tx: Transaction) {
    setForm(formFromTransaction(tx));
  }

  function close() {
    setForm(null);
  }

  // Admite actualización funcional: al encadenar altas, el reset tras guardar
  // tiene que partir del estado actual (el usuario puede haber empezado a
  // escribir el siguiente importe mientras se guardaba).
  function updateForm(update: FormUpdate) {
    setForm((prev) => (prev === null ? prev : typeof update === "function" ? update(prev) : update));
  }

  return (
    <MovementSheetContext.Provider value={{ openNew, openEdit }}>
      {children}

      <button type="button" className="fab" aria-label="Añadir movimiento" onClick={openNew}>
        +
      </button>

      {form && (
        <Suspense fallback={<SheetFallback onClose={close} />}>
          <SheetForm dataPromise={dataPromise} form={form} onFormChange={updateForm} onClose={close} />
        </Suspense>
      )}
    </MovementSheetContext.Provider>
  );
}

function SheetFallback({ onClose }: { onClose: () => void }) {
  return (
    <MovementScreen onClose={onClose}>
      <div className="mov-panel">
        <div className="mov-top">
          <div className="sheet-header">
            <h2 className="sheet-title">Nuevo movimiento</h2>
            <button type="button" className="sheet-close" aria-label="Cerrar" onClick={onClose}>
              ×
            </button>
          </div>
        </div>
        <div className="mov-body">
          <p className="text-sm text-[rgba(32,30,29,.7)]">Cargando…</p>
        </div>
      </div>
    </MovementScreen>
  );
}

// Pantalla completa en móvil, tarjeta centrada en escritorio (ver .mov-* en
// globals.css). Solo se cierra con ×, Cancelar/Hecho o Escape: nada de tocar
// fuera ni arrastrar, para no perder el borrador mientras se encadenan altas.
//
// iOS no encoge el layout viewport al abrir el teclado: lo pone encima y
// desplaza el visual viewport. Por eso la pantalla se ajusta al visual
// viewport (--vv-top/--vv-height) y así la barra de Guardar queda justo sobre
// el teclado. Es sincronizar con un sistema externo, de ahí el efecto; se
// escribe en el estilo del nodo para no re-renderizar el formulario.
function MovementScreen({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const screenRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = screenRef.current;
    if (!node) return;
    const screen: HTMLDivElement = node;

    const html = document.documentElement;
    const prevOverflow = html.style.overflow;
    html.style.overflow = "hidden";

    const vv = window.visualViewport;
    let frame = 0;

    function sync() {
      if (!vv) return;
      screen.style.setProperty("--vv-top", `${vv.offsetTop}px`);
      screen.style.setProperty("--vv-height", `${vv.height}px`);
      // clientHeight del <html> es el layout viewport, que el teclado de iOS no
      // cambia; si el visual es bastante más bajo, el teclado está abierto.
      screen.dataset.keyboard = String(html.clientHeight - vv.height > 120);
    }

    function onResize() {
      sync();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => revealFocused(screen));
    }

    sync();
    vv?.addEventListener("resize", onResize);
    vv?.addEventListener("scroll", sync);
    return () => {
      cancelAnimationFrame(frame);
      vv?.removeEventListener("resize", onResize);
      vv?.removeEventListener("scroll", sync);
      html.style.overflow = prevOverflow;
    };
  }, []);

  return (
    <div
      ref={screenRef}
      className="mov-screen"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mov-title"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
      onFocus={(e) => {
        const screen = e.currentTarget;
        requestAnimationFrame(() => revealFocused(screen));
      }}
    >
      {children}
    </div>
  );
}

// Si el campo enfocado ha quedado tapado por la barra superior o la de
// acciones (p. ej. al abrirse el teclado), desplaza solo la zona de campos
// en vez de dejar que iOS mueva toda la página.
function revealFocused(screen: HTMLElement) {
  const body = screen.querySelector<HTMLElement>(".mov-body");
  const active = document.activeElement;
  if (!body || !(active instanceof HTMLElement) || !body.contains(active)) return;

  const margin = 12;
  const a = active.getBoundingClientRect();
  const b = body.getBoundingClientRect();
  if (a.bottom > b.bottom - margin) body.scrollTop += a.bottom - b.bottom + margin;
  else if (a.top < b.top + margin) body.scrollTop -= b.top + margin - a.top;
}

type SheetFormProps = {
  dataPromise: Promise<MovementSheetData | null>;
  form: FormState;
  onFormChange: (update: FormUpdate) => void;
  onClose: () => void;
};

function SheetForm({ dataPromise, form, onFormChange, onClose }: SheetFormProps) {
  const data = use(dataPromise);
  const router = useRouter();
  const pathname = usePathname();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const [lastSaved, setLastSaved] = useState<LastSaved | null>(null);

  // Patrón "pending" del repo: se compara en render, sin efecto. Cuando
  // router.refresh() trae datos nuevos, `data` deja de ser el objeto guardado.
  const refreshing = lastSaved !== null && lastSaved.staleData === data;

  const accounts = data?.accounts ?? [];
  const sourceAccounts = accounts.filter((a) => !a.archived || a.id === form.originalAccountId);
  const targetAccounts = accounts.filter((a) => !a.archived || a.id === form.originalToAccountId);
  const categories = data?.categories ?? [];
  const members = data?.members ?? [];
  const balances = data?.balances ?? {};

  const balanceAccounts = [form.accountId, form.kind === "transfer" ? form.toAccountId : ""]
    .filter((id) => id !== "")
    .map((id) => accounts.find((account) => account.id === id))
    .filter((account): account is Account => account !== undefined);

  function savedLabel(): string {
    const amount = money(Math.round(parseAmount(form.amount) * 100));
    if (form.kind === "expense") {
      const category = categories.find((c) => c.id === form.categoryId);
      return `${amount} · ${category?.name ?? KIND_LABEL.expense}`;
    }
    if (form.kind === "transfer") {
      const to = accounts.find((a) => a.id === form.toAccountId);
      return `${amount} · Traspaso a ${to?.name ?? "otra cuenta"}`;
    }
    return `${amount} · ${KIND_LABEL.income}`;
  }

  function closeSheet() {
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!data) {
      setError("Tu usuario no pertenece a ningún household todavía.");
      return;
    }

    const rawAmount = form.amount.trim();
    const amount = parseAmount(rawAmount);
    if (!rawAmount || !Number.isFinite(amount) || amount <= 0) {
      setError("Introduce un importe válido.");
      return;
    }
    if (!sourceAccounts.some((a) => a.id === form.accountId)) {
      setError(form.kind === "transfer" ? "Elige la cuenta de origen." : "Elige una cuenta.");
      return;
    }
    if (form.kind === "transfer" && (!targetAccounts.some((a) => a.id === form.toAccountId) || form.toAccountId === form.accountId)) {
      setError("Elige dos cuentas distintas para el traspaso.");
      return;
    }
    if (form.kind === "expense" && !form.categoryId) {
      setError("Elige una categoría.");
      return;
    }

    const input = {
      kind: form.kind,
      amountCents: Math.round(amount * 100),
      occurredOn: form.date,
      accountId: form.accountId,
      toAccountId: form.kind === "transfer" ? form.toAccountId : null,
      categoryId: form.kind === "expense" ? form.categoryId : null,
      note: form.note.trim(),
    };

    // Al crear, el foco vuelve al importe aquí, de forma síncrona: iOS solo
    // muestra el teclado si focus() ocurre dentro del gesto (el toque en
    // Guardar), no tras el await. Así el teclado no llega a cerrarse.
    if (!form.id) amountRef.current?.focus();

    setSaving(true);
    setError(null);
    try {
      if (form.id) {
        await updateTransaction(form.id, input);
        closeSheet();
      } else {
        await createTransaction(data.householdId, input);
        // Al crear, la hoja se queda abierta para encadenar movimientos: se
        // mantienen tipo, fecha y cuentas; se vacían importe, categoría y nota.
        setLastSaved({ label: savedLabel(), staleData: data });
        onFormChange((prev) => ({
          ...prev,
          // Si mientras se guardaba ya se tecleó otro importe, se respeta.
          amount: parseAmount(prev.amount) === amount ? "" : prev.amount,
          categoryId: "",
          note: "",
        }));
        setSaving(false);
      }
      if (pathname === "/") {
        // Salta en el Panel al mes del movimiento. Solo cambia la URL (el
        // Panel elige el mes en cliente, ver lib/url-state.ts); el refresh de
        // abajo trae los datos nuevos.
        const [year, month] = form.date.split("-");
        updateSearchParams((params) => {
          params.set("y", year);
          params.set("m", String(Number(month)));
        });
      }
      router.refresh();
    } catch {
      setSaving(false);
      setError("No se ha podido guardar. Inténtalo de nuevo.");
    }
  }

  return (
    <MovementScreen onClose={closeSheet}>
      <form onSubmit={handleSubmit} className="mov-panel">
        <div className="mov-top">
          <div className="sheet-header">
            <h2 id="mov-title" className="sheet-title">
              {form.id ? "Editar movimiento" : "Nuevo movimiento"}
            </h2>
            <button type="button" className="sheet-close" aria-label="Cerrar" onClick={closeSheet}>
              ×
            </button>
          </div>

          {balanceAccounts.length > 0 && (
            <div className="sheet-balance" data-refreshing={refreshing}>
              {balanceAccounts.map((account) => (
                <div key={account.id} className="sheet-balance-row">
                  <span className="sheet-balance-label">Saldo · {account.name}</span>
                  <span className="sheet-balance-value">
                    {moneyBalance(balances[account.id] ?? 0)}
                  </span>
                </div>
              ))}
              {lastSaved && (
                <p className="sheet-balance-status" aria-live="polite">
                  {refreshing ? "Actualizando saldo…" : `✓ Guardado: ${lastSaved.label}`}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="mov-body">
          <div className="kind-switch">
            {(Object.keys(KIND_LABEL) as MovementKind[]).map((kind) => (
              <button
                key={kind}
                type="button"
                className="kind-btn"
                data-kind={kind}
                data-active={form.kind === kind}
                onClick={() => onFormChange({ ...form, kind })}
              >
                {KIND_LABEL[kind]}
              </button>
            ))}
          </div>

          <label className="field">
            <span className="field-label">Importe (€)</span>
            <input
              ref={amountRef}
              className="field-control field-amount"
              inputMode="decimal"
              placeholder="0.00€"
              value={form.amount}
              onFocus={() => {
                if (form.amount.endsWith("€")) {
                  onFormChange({ ...form, amount: form.amount.replace(/€/g, "") });
                }
              }}
              onBlur={() => {
                onFormChange({ ...form, amount: finalizeAmountInput(form.amount) });
              }}
              onChange={(e) => onFormChange({ ...form, amount: normalizeAmountInput(e.target.value) })}
            />
          </label>

          {form.kind === "expense" && (
            <label className="field">
              <span className="field-label">Categoría</span>
              <select
                className="field-control"
                value={form.categoryId}
                onChange={(e) => onFormChange({ ...form, categoryId: e.target.value })}
              >
                <option value="" disabled>
                  Selecciona una categoría
                </option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="field">
            <span className="field-label">Fecha</span>
            <input
              type="date"
              className="field-control"
              value={form.date}
              onChange={(e) => onFormChange({ ...form, date: e.target.value })}
            />
          </label>

          <label className="field">
            <span className="field-label">{form.kind === "transfer" ? "Desde" : "Cuenta"}</span>
            <select
              className="field-control"
              value={form.accountId}
              onChange={(e) => onFormChange({ ...form, accountId: e.target.value })}
            >
              <option value="" disabled>
                {sourceAccounts.length ? "Selecciona una cuenta" : "Activa o crea una cuenta en Ajustes"}
              </option>
              {sourceAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} — {ownerLabel(account, members)}
                </option>
              ))}
            </select>
          </label>

          {form.kind === "transfer" && (
            <>
              <label className="field">
                <span className="field-label">Hacia</span>
                <select
                  className="field-control"
                  value={form.toAccountId}
                  onChange={(e) => onFormChange({ ...form, toAccountId: e.target.value })}
                >
                  <option value="" disabled>
                    Selecciona una cuenta
                  </option>
                  {targetAccounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name} — {ownerLabel(account, members)}
                    </option>
                  ))}
                </select>
              </label>
              <p className="field-hint">
                Los traspasos no cuentan como gasto ni como ingreso: solo mueven saldo entre
                cuentas.
              </p>
            </>
          )}

          <label className="field">
            <span className="field-label">Nota</span>
            <input
              className="field-control"
              placeholder="Opcional"
              value={form.note}
              onChange={(e) => onFormChange({ ...form, note: e.target.value })}
            />
          </label>

          {error && <p className="field-error">{error}</p>}
        </div>

        <div className="mov-footer">
          <button type="submit" className="btn-save" disabled={saving}>
            {saving ? "Guardando…" : "Guardar"}
          </button>
          <button type="button" className="btn-cancel" onClick={closeSheet}>
            {lastSaved ? "Hecho" : "Cancelar"}
          </button>
        </div>
      </form>
    </MovementScreen>
  );
}
