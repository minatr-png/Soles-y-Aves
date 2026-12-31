"use client";

import { useMemo } from "react";
import { BlurredAmount } from "@/components/blurred-amount";
import { buildDonutGradient, categoryTotals } from "@/lib/derive";
import { money, money2 } from "@/lib/format";
import type { Category, Transaction } from "@/lib/supabase/types";

type Props = {
  expenses: Transaction[];
  categories: Category[];
  expense: number;
  period: "mes" | "año";
};

export function CategoryChart({ expenses, categories, expense, period }: Props) {
  const catTotals = useMemo(
    () => categoryTotals(expenses, categories),
    [expenses, categories],
  );
  const largestCategory = catTotals[0]?.totalCents ?? 0;
  const donutGradient = buildDonutGradient(catTotals, expense);

  return (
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
          <p className="text-sm text-[rgba(32,30,29,.55)]">Sin gastos registrados este {period}.</p>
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
  );
}
