"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BlurredAmount } from "@/components/blurred-amount";
import type { Account, Category, HouseholdMember, Transaction } from "@/lib/supabase/types";
import { money, money2, signed } from "@/lib/format";
import { currentSearchParams, updateSearchParams } from "@/lib/url-state";
import {
  MONTHS_FULL,
  accountBalance,
  balanceOf,
  buildDonutGradient,
  categoryTotals,
  formatShortDate,
  isInMonth,
  isThroughMonth,
  isTransactionInScope,
  movementColor,
  movementLabel,
  movementSub,
  ownerLabel,
  scopedAccountIds,
  sumByKind,
  totalBalance,
  type OwnerScope,
} from "@/lib/derive";

type Props = {
  members: HouseholdMember[];
  accounts: Account[];
  categories: Category[];
  // Histórico completo: el mes/año se eligen en cliente (?y=&m=), sin volver
  // al servidor al cambiar de mes.
  allTransactions: Transaction[];
};

// Mes seleccionado según ?y=&m=. Sin ?m: el mes actual si es el año en curso,
// diciembre si es otro año.
function selectedMonth(params: URLSearchParams): { year: number; month: number } {
  const now = new Date();
  const yParam = params.get("y");
  const year = yParam ? Number(yParam) : now.getFullYear();
  const mParam = params.get("m");
  const month = mParam ? Number(mParam) : year === now.getFullYear() ? now.getMonth() + 1 : 12;
  return { year, month };
}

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

export function PanelView({ members, accounts, categories, allTransactions }: Props) {
  const searchParams = useSearchParams();
  const [notesOpen, setNotesOpen] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [accountsState, setAccountsState] = useState<"closed" | "open" | "closing">("closed");
  const [pickerYear, setPickerYear] = useState(() => selectedMonth(searchParams).year);

  const now = new Date();
  const { year, month } = selectedMonth(searchParams);
  const ownerScope = (searchParams.get("owner") as OwnerScope | null) ?? "all";

  // Cambiar de mes solo toca la URL (ver lib/url-state.ts): los datos ya
  // están aquí, así que el cambio es inmediato y no se ven pasar los meses
  // intermedios al pulsar ‹ varias veces seguidas.
  function goToMonth(y: number, m: number) {
    updateSearchParams((params) => {
      params.set("y", String(y));
      params.set("m", String(m));
    });
  }

  function step(delta: number) {
    // Desde la URL actual, no desde el render, para que clics muy seguidos
    // se acumulen aunque React no haya pintado todavía el anterior.
    const current = selectedMonth(currentSearchParams());
    let m = current.month + delta;
    let y = current.year;
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    goToMonth(y, m);
  }

  function openPicker() {
    setPickerYear(year);
    setPickerOpen(true);
  }

  // Cerrar = pasar por "closing", que reproduce la animación de salida; el
  // desmontaje real ocurre en onAnimationEnd.
  const closeAccounts = useCallback(() => {
    setAccountsState((s) => (s === "open" ? "closing" : s));
  }, []);

  // El desglose está anclado al botón, así que al hacer scroll se cierra en
  // lugar de viajar con la página. El margen de 8px evita que lo cierre el
  // pequeño reajuste de layout al abrirlo.
  useEffect(() => {
    if (accountsState !== "open") return;
    const startY = window.scrollY;
    function onScroll() {
      if (Math.abs(window.scrollY - startY) > 8) closeAccounts();
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [accountsState, closeAccounts]);

  const scopeIds = useMemo(
    () => scopedAccountIds(accounts, members, ownerScope),
    [accounts, members, ownerScope],
  );
  // isInMonth/isThroughMonth ya acotan por año, así que basta con el alcance.
  const scopedTx = useMemo(
    () => allTransactions.filter((t) => isTransactionInScope(t, scopeIds)),
    [allTransactions, scopeIds],
  );
  const monthTx = useMemo(
    () => scopedTx.filter((t) => isInMonth(t, year, month)),
    [scopedTx, year, month],
  );
  const monthExpenseTx = useMemo(() => monthTx.filter((t) => t.kind === "expense"), [monthTx]);

  const income = sumByKind(monthTx, "income");
  const expense = sumByKind(monthTx, "expense");
  const balance = income - expense;

  const ytdTx = useMemo(
    () => scopedTx.filter((t) => isThroughMonth(t, year, month)),
    [scopedTx, year, month],
  );
  const ytdBalance = balanceOf(ytdTx);

  const totalMoney = useMemo(
    () => totalBalance(allTransactions, scopeIds),
    [allTransactions, scopeIds],
  );

  // Desglose del dinero total por cuenta, con el mismo alcance (filtro de
  // persona) que el total: si una cuenta no cuenta para el total, tampoco
  // aparece aquí.
  const scopedAccountBalances = useMemo(
    () =>
      accounts
        .filter((a) => scopeIds === null || scopeIds.has(a.id))
        .map((a) => ({ account: a, balanceCents: accountBalance(a.id, allTransactions) })),
    [accounts, scopeIds, allTransactions],
  );

  const catTotals = useMemo(
    () => categoryTotals(monthExpenseTx, categories),
    [monthExpenseTx, categories],
  );
  const largestCategory = catTotals[0]?.totalCents ?? 0;
  const donutGradient = buildDonutGradient(catTotals, expense);

  const notesTx = useMemo(
    () =>
      monthTx
        .filter((t) => t.note.trim() !== "")
        .sort((a, b) => b.amount_cents - a.amount_cents),
    [monthTx],
  );

  const recentTx = monthTx.slice(0, 8);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="month-stepper-btn"
            aria-label="Mes anterior"
            onClick={() => step(-1)}
          >
            ‹
          </button>
          <button
            type="button"
            className="month-stepper-label month-stepper-label-btn"
            onClick={openPicker}
            aria-haspopup="dialog"
            aria-expanded={pickerOpen}
          >
            <span key={`${year}-${month}`} className="stepper-label-animate">
              {MONTHS_FULL[month - 1]} {year}
            </span>
          </button>
          <button
            type="button"
            className="month-stepper-btn"
            aria-label="Mes siguiente"
            onClick={() => step(1)}
          >
            ›
          </button>
        </div>
        <div className="total-money-wrap">
          <button
            type="button"
            className="total-money-btn"
            onClick={() => setAccountsState((s) => (s === "open" ? "closing" : "open"))}
            aria-haspopup="dialog"
            aria-expanded={accountsState === "open"}
          >
            <span className="kicker">Dinero total</span>
            <span className={`text-base font-extrabold ${totalMoney < 0 ? "figure-negative" : ""}`}>
              {totalMoney < 0 ? "−" : ""}
              {money(totalMoney)}
            </span>
          </button>

          {accountsState !== "closed" && (
            <>
              {accountsState === "open" && <div className="pop-veil" onClick={closeAccounts} />}
              <div
                className="accounts-pop"
                role="dialog"
                aria-label="Dinero por cuenta"
                data-closing={accountsState === "closing"}
                onAnimationEnd={() =>
                  setAccountsState((s) => (s === "closing" ? "closed" : s))
                }
              >
                <p className="kicker">Dinero por cuenta</p>
                {scopedAccountBalances.length === 0 ? (
                  <p className="accounts-pop-empty">No hay cuentas en este filtro.</p>
                ) : (
                  <div className="accounts-pop-list">
                    {scopedAccountBalances.map(({ account, balanceCents }) => (
                      <div key={account.id} className="accounts-pop-row">
                        <div className="accounts-pop-name">
                          <span className="truncate">{account.name}</span>
                          <span className="accounts-pop-owner">{ownerLabel(account, members)}</span>
                        </div>
                        <span
                          className={`accounts-pop-amount ${balanceCents < 0 ? "figure-negative" : ""}`}
                        >
                          {balanceCents < 0 ? "−" : ""}
                          {money2(balanceCents)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="accounts-pop-total">
                  <span>Total</span>
                  <span className={totalMoney < 0 ? "figure-negative" : ""}>
                    {totalMoney < 0 ? "−" : ""}
                    {money2(totalMoney)}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="kpi-grid">
        <div className="glass-card">
          <p className="kicker">Balance del mes</p>
          <p className={`kpi-figure ${balance >= 0 ? "figure-positive" : "figure-negative"}`}>
            {signed(balance)}
          </p>
        </div>
        <div className="kpi-solid-green">
          <p className="kicker">Ingresos</p>
          <p className="kpi-figure figure-positive">{money(income)}</p>
        </div>
        <div className="kpi-solid-red">
          <p className="kicker">Gastos</p>
          <p className="kpi-figure figure-negative">{money(expense)}</p>
        </div>
        <div className="kpi-filled" data-tone={ytdBalance >= 0 ? "positive" : "negative"}>
          <p className="kicker">Ahorrado en {year}</p>
          <p className="kpi-figure">{signed(ytdBalance)}</p>
        </div>
      </div>

      <div className="charts-grid">
        <div className="glass-card flex flex-col items-center gap-4">
          <p className="kicker self-start">Gasto por categoría</p>
          <div className="donut" style={{ background: donutGradient }}>
            <div className="donut-hole">
              <span className="donut-kicker">Total</span>
              <span className="donut-hole-total">{money(expense)}</span>
            </div>
          </div>
        </div>

        <div className="glass-card flex flex-col gap-3">
          <p className="kicker">Ranking</p>
          {catTotals.length === 0 ? (
            <p className="text-sm text-[rgba(32,30,29,.55)]">Sin gastos registrados este mes.</p>
          ) : (
            <div className="flex flex-col gap-[11px]">
              {catTotals.map(({ category, totalCents }) => (
                <div key={category.id} className="ranking-row">
                  <div className="ranking-name">
                    <span className="ranking-chip" style={{ background: category.color }} />
                    <span className="truncate">{category.name}</span>
                  </div>
                  <span className="ranking-amount">
                    <BlurredAmount categoryId={category.id}>{money2(totalCents)}</BlurredAmount>
                  </span>
                  <div className="ranking-track-row">
                    <div className="ranking-track">
                      <div
                        className="ranking-track-fill"
                        style={{
                          width: `${(totalCents / largestCategory) * 100}%`,
                          background: category.color,
                        }}
                      />
                    </div>
                    <span className="ranking-share">
                      {Math.round((totalCents / expense) * 100)}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="glass-card flex flex-col">
        <button type="button" className="notes-header-btn" onClick={() => setNotesOpen((v) => !v)}>
          <span className="kicker">Notas del mes</span>
          {notesTx.length > 0 && <span className="notes-badge">{notesTx.length}</span>}
          <span className="notes-toggle">{notesOpen ? "Ocultar" : "Ver"}</span>
        </button>
        {notesOpen &&
          (notesTx.length === 0 ? (
            <p className="mt-3 text-sm text-[rgba(32,30,29,.55)]">
              Ningún movimiento de este mes tiene nota. Escribe una al añadir un gasto y aparecerá
              aquí.
            </p>
          ) : (
            <div>
              {notesTx.map((tx) => (
                <div key={tx.id} className="notes-row">
                  <div className="notes-row-left">
                    <span className="dot-chip" style={{ background: movementColor(tx, categories) }} />
                    <span className="notes-row-label truncate">{movementLabel(tx, categories)}</span>
                    <span className="notes-row-date">{formatShortDate(tx.occurred_on)}</span>
                  </div>
                  <span className="notes-row-amount">{amountNode(tx)}</span>
                  <p className="notes-row-text">{tx.note}</p>
                </div>
              ))}
            </div>
          ))}
      </div>

      <div className="glass-card flex flex-col">
        <p className="kicker mb-2">Últimos movimientos</p>
        {recentTx.length === 0 ? (
          <p className="text-sm text-[rgba(32,30,29,.55)]">Sin movimientos este mes.</p>
        ) : (
          recentTx.map((tx) => (
            <div key={tx.id} className="movement-row">
              <span className="movement-date">{formatShortDate(tx.occurred_on)}</span>
              <div className="movement-mid">
                <div className="movement-label-row">
                  <span className="dot-chip" style={{ background: movementColor(tx, categories) }} />
                  <span className="movement-label truncate">{movementLabel(tx, categories)}</span>
                </div>
                <p className="movement-sub truncate">{movementSub(tx, accounts, members)}</p>
              </div>
              <span className="movement-amount">{amountNode(tx)}</span>
            </div>
          ))
        )}
      </div>

      {pickerOpen && (
        <div className="sheet-veil" onClick={() => setPickerOpen(false)}>
          <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle">
              <span className="sheet-handle-bar" />
            </div>
            <div className="sheet-header">
              <p className="sheet-title">Elegir mes</p>
              <button
                type="button"
                className="sheet-close"
                aria-label="Cerrar"
                onClick={() => setPickerOpen(false)}
              >
                ×
              </button>
            </div>

            <div className="month-picker-year-row">
              <button
                type="button"
                className="month-stepper-btn"
                aria-label="Año anterior"
                onClick={() => setPickerYear((y) => y - 1)}
              >
                ‹
              </button>
              <span className="month-picker-year-label">{pickerYear}</span>
              <button
                type="button"
                className="month-stepper-btn"
                aria-label="Año siguiente"
                onClick={() => setPickerYear((y) => y + 1)}
              >
                ›
              </button>
            </div>

            <div className="month-picker-grid">
              {MONTHS_FULL.map((label, i) => {
                const m = i + 1;
                const isSelected = pickerYear === year && m === month;
                const isCurrent = pickerYear === now.getFullYear() && m === now.getMonth() + 1;
                return (
                  <button
                    key={label}
                    type="button"
                    className="month-picker-cell"
                    data-active={isSelected}
                    data-current={isCurrent}
                    onClick={() => {
                      goToMonth(pickerYear, m);
                      setPickerOpen(false);
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
