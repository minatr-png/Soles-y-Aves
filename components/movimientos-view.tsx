"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { Account, Category, HouseholdMember, MovementKind, Transaction } from "@/lib/supabase/types";
import { money2, moneyBalance, signed } from "@/lib/format";
import {
  accountBalance,
  formatShortDateWithYear,
  isTransactionInScope,
  isTransactionOnAccount,
  movementColor,
  movementLabel,
  movementSub,
  ownerLabel,
  scopedAccountIds,
  type OwnerScope,
} from "@/lib/derive";
import { useMovementSheet } from "@/components/movement-sheet";
import { BlurredAmount } from "@/components/blurred-amount";
import { deleteTransaction } from "@/lib/mutations";
import { updateSearchParams } from "@/lib/url-state";

type Props = {
  members: HouseholdMember[];
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
};

const TYPE_OPTIONS: { value: "all" | MovementKind; label: string }[] = [
  { value: "all", label: "Todo" },
  { value: "expense", label: "Solo gastos" },
  { value: "income", label: "Solo ingresos" },
  { value: "transfer", label: "Solo traspasos" },
];

// La lista se pinta de 100 en 100 y crece al llegar al final: la página ya
// trae todo el histórico (listAllTransactions, necesario para filtrar y
// sumar en cliente), así que lo que se pagina es el render, no la consulta.
const PAGE_SIZE = 100;

function amountNode(tx: Transaction) {
  if (tx.kind === "expense") {
    return (
      <BlurredAmount categoryId={tx.category_id}>{signed(-tx.amount_cents, 2)}</BlurredAmount>
    );
  }
  if (tx.kind === "income") {
    return <span className="figure-positive">{signed(tx.amount_cents, 2)}</span>;
  }
  return <span className="figure-transfer">{money2(tx.amount_cents)}</span>;
}

export function MovimientosView({ members, accounts, categories, transactions }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { openEdit } = useMovementSheet();
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Transaction | null>(null);
  const [searchText, setSearchText] = useState(() => searchParams.get("q") ?? "");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const ownerScope = (searchParams.get("owner") as OwnerScope | null) ?? "all";
  const typeParam = (searchParams.get("t") as MovementKind | "all" | null) ?? "all";
  const catParam = searchParams.get("cat") ?? "all";
  const accParam = searchParams.get("acc") ?? "all";
  const fromParam = searchParams.get("from") ?? "";
  const toParam = searchParams.get("to") ?? "";

  function setParams(entries: [string, string][]) {
    // Filtrado en cliente: solo cambia la URL, sin re-ejecutar la página en
    // el servidor (ver lib/url-state.ts).
    updateSearchParams((params) => {
      for (const [key, value] of entries) {
        if (value === "all" || value === "") {
          params.delete(key);
        } else {
          params.set(key, value);
        }
      }
    }, "replace");
  }

  function setParam(key: string, value: string) {
    setParams([[key, value]]);
  }

  useEffect(() => {
    const id = setTimeout(() => setParam("q", searchText), 400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText]);

  const scopeIds = useMemo(
    () => scopedAccountIds(accounts, members, ownerScope),
    [accounts, members, ownerScope],
  );
  const scopedTx = useMemo(
    () => transactions.filter((t) => isTransactionInScope(t, scopeIds) && !deletedIds.has(t.id)),
    [transactions, scopeIds, deletedIds],
  );

  // El selector de cuenta es un refinamiento del filtro de persona de la
  // cabecera: con "Miguel" activo solo se ofrecen las cuentas de Miguel.
  const availableAccounts = useMemo(
    () => (scopeIds === null ? accounts : accounts.filter((a) => scopeIds.has(a.id))),
    [accounts, scopeIds],
  );
  // Al cambiar de persona la cuenta elegida puede quedar fuera de alcance:
  // se ignora al filtrar y se limpia de la URL.
  const selectedAccount = availableAccounts.find((a) => a.id === accParam);
  const effectiveAcc = selectedAccount?.id ?? "all";
  const balance = useMemo(
    () => effectiveAcc === "all" ? null : accountBalance(effectiveAcc, scopedTx),
    [effectiveAcc, scopedTx],
  );

  useEffect(() => {
    if (accParam !== effectiveAcc) setParam("acc", "all");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accParam, effectiveAcc]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return scopedTx.filter((t) => {
      if (typeParam !== "all" && t.kind !== typeParam) return false;
      if (catParam !== "all" && t.category_id !== catParam) return false;
      if (effectiveAcc !== "all" && !isTransactionOnAccount(t, effectiveAcc)) return false;
      if (fromParam && t.occurred_on < fromParam) return false;
      if (toParam && t.occurred_on > toParam) return false;
      if (q) {
        const label = movementLabel(t, categories).toLowerCase();
        const note = t.note.toLowerCase();
        if (!label.includes(q) && !note.includes(q)) return false;
      }
      return true;
    });
  }, [scopedTx, typeParam, catParam, effectiveAcc, fromParam, toParam, searchText, categories]);

  // Cualquier cambio de filtro devuelve la lista a la primera página. Se
  // ajusta durante el render (no en un efecto) para no pintar antes el tramo
  // largo del filtro anterior.
  const filterKey = [ownerScope, typeParam, catParam, effectiveAcc, fromParam, toParam, searchText].join("|");
  const [lastFilterKey, setLastFilterKey] = useState(filterKey);
  if (lastFilterKey !== filterKey) {
    setLastFilterKey(filterKey);
    setVisibleCount(PAGE_SIZE);
  }

  const rows = filtered.slice(0, visibleCount);
  const hasMore = filtered.length > rows.length;

  // Se re-crea el observer en cada tramo (depende de visibleCount) para que
  // vuelva a evaluar el centinela: si tras crecer sigue visible, encadena
  // otro tramo sin esperar a que el usuario mueva el scroll.
  useEffect(() => {
    const node = sentinelRef.current;
    if (!hasMore || !node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) setVisibleCount((n) => n + PAGE_SIZE);
      },
      { rootMargin: "400px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, visibleCount]);

  async function handleDelete(id: string) {
    setDeleteError(null);
    setDeletedIds((prev) => new Set(prev).add(id));
    try {
      await deleteTransaction(id);
      router.refresh();
    } catch {
      setDeletedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setDeleteError("No se ha podido borrar. Inténtalo de nuevo.");
    }
  }

  function confirmDelete() {
    if (!pendingDelete) return;
    handleDelete(pendingDelete.id);
    setPendingDelete(null);
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="view-title">Movimientos</h1>

      <div className="filter-bar">
        <select
          className="filter-control"
          value={typeParam}
          onChange={(e) => setParam("t", e.target.value)}
        >
          {TYPE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          className="filter-control"
          value={catParam}
          onChange={(e) => setParam("cat", e.target.value)}
        >
          <option value="all">Todas las categorías</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          className="filter-control"
          aria-label="Cuenta"
          value={effectiveAcc}
          onChange={(e) => setParam("acc", e.target.value)}
        >
          <option value="all">Todas las cuentas</option>
          {availableAccounts.map((a) => (
            <option key={a.id} value={a.id}>
              {ownerScope === "all" ? `${a.name} · ${ownerLabel(a, members)}` : a.name}
            </option>
          ))}
        </select>

        <input
          type="date"
          className="filter-control"
          aria-label="Desde"
          value={fromParam}
          max={toParam || undefined}
          onChange={(e) => setParam("from", e.target.value)}
        />

        <input
          type="date"
          className="filter-control"
          aria-label="Hasta"
          value={toParam}
          min={fromParam || undefined}
          onChange={(e) => setParam("to", e.target.value)}
        />

        {/* En móvil el <input type="date"> nativo no ofrece forma de vaciarse,
            así que el rango necesita su propio botón para quitarse. */}
        {(fromParam || toParam) && (
          <button
            type="button"
            className="filter-control filter-clear"
            onClick={() => setParams([["from", ""], ["to", ""]])}
          >
            Quitar fechas ×
          </button>
        )}

        <input
          className="filter-control filter-search"
          placeholder="Buscar nota…"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
        />
      </div>

      {selectedAccount && balance !== null && (
        <div className="movement-balance">
          <div className="sheet-balance-row">
            <span className="sheet-balance-label">Saldo · {selectedAccount.name}</span>
            <span className="sheet-balance-value">{moneyBalance(balance)}</span>
          </div>
        </div>
      )}

      {deleteError && <p className="field-error">{deleteError}</p>}

      <div className="movement-list">
        {rows.length === 0 ? (
          <p className="text-sm text-[rgba(32,30,29,.55)] p-5">
            Ningún movimiento con estos filtros.
          </p>
        ) : (
          rows.map((tx) => (
            <div key={tx.id} className="movement-list-row">
              <span className="movement-date">{formatShortDateWithYear(tx.occurred_on)}</span>
              <div className="movement-mid">
                <div className="movement-label-row">
                  <span className="dot-chip" style={{ background: movementColor(tx, categories) }} />
                  <span className="movement-label truncate">{movementLabel(tx, categories)}</span>
                </div>
                <p className="movement-sub truncate">{movementSub(tx, accounts, members)}</p>
              </div>
              <span className="movement-amount">{amountNode(tx)}</span>
              <div className="row-actions">
                <button
                  type="button"
                  className="row-action-btn"
                  aria-label="Editar movimiento"
                  onClick={() => openEdit(tx)}
                >
                  ✎
                </button>
                <button
                  type="button"
                  className="row-action-btn"
                  data-variant="delete"
                  aria-label="Borrar movimiento"
                  onClick={() => setPendingDelete(tx)}
                >
                  ×
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {hasMore && (
        <div ref={sentinelRef} className="movement-list-sentinel" aria-hidden>
          Cargando más…
        </div>
      )}

      {pendingDelete && (
        <div className="confirm-veil" onClick={() => setPendingDelete(null)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <p className="confirm-title">Borrar movimiento</p>
            <p className="confirm-text">
              ¿Seguro que quieres borrar «{movementLabel(pendingDelete, categories)}» del{" "}
              {formatShortDateWithYear(pendingDelete.occurred_on)}? Esta acción no se puede
              deshacer.
            </p>
            <div className="confirm-actions">
              <button type="button" className="btn-delete" onClick={confirmDelete}>
                Borrar
              </button>
              <button type="button" className="btn-cancel" onClick={() => setPendingDelete(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
