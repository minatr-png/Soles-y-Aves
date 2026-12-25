import { Suspense } from "react";
import {
  getHousehold,
  listAccounts,
  listAllTransactions,
  listCategories,
  listMembers,
} from "@/lib/data";
import { accountBalance } from "@/lib/derive";
import { ChromeHeader, ChromeHeaderFallback } from "@/components/chrome-header";
import { MovementSheetProvider, type MovementSheetData } from "@/components/movement-sheet";
import type { Household } from "@/lib/supabase/types";

async function getMovementSheetData(
  householdPromise: Promise<Household | null>,
): Promise<MovementSheetData | null> {
  const household = await householdPromise;
  if (!household) return null;

  // listAllTransactions va deduplicada por cache() con la de la página, así
  // que esto no añade consulta. Solo bajan al cliente los saldos (uno por
  // cuenta), no el histórico otra vez. Tras guardar, router.refresh() vuelve a
  // pasar por aquí y la hoja muestra el saldo real de la BD (ver SheetForm).
  const [accounts, categories, members, transactions] = await Promise.all([
    listAccounts(household.id),
    listCategories(household.id),
    listMembers(household.id),
    listAllTransactions(household.id),
  ]);

  const balances: Record<string, number> = {};
  for (const account of accounts) balances[account.id] = accountBalance(account.id, transactions);

  return { householdId: household.id, accounts, categories, members, balances };
}

async function ChromeHeaderAsync({
  householdPromise,
}: {
  householdPromise: Promise<Household | null>;
}) {
  const household = await householdPromise;
  const members = household ? await listMembers(household.id) : [];
  return <ChromeHeader members={members} />;
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const householdPromise = getHousehold();
  const movementDataPromise = getMovementSheetData(householdPromise);

  return (
    <>
      <div className="app-shell-bg" aria-hidden>
        <div className="blob blob-red" />
        <div className="blob blob-ink" />
        <div className="blob blob-salmon" />
      </div>

      <Suspense fallback={<ChromeHeaderFallback />}>
        <ChromeHeaderAsync householdPromise={householdPromise} />
      </Suspense>

      <MovementSheetProvider dataPromise={movementDataPromise}>
        <main className="content-column">{children}</main>
      </MovementSheetProvider>
    </>
  );
}
