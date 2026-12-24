import {
  getHousehold,
  listAccounts,
  listAllTransactions,
  listCategories,
  listMembers,
} from "@/lib/data";
import { AnoView } from "@/components/ano-view";

// ?y=&owner= se leen en cliente (AnoView) sobre el histórico completo:
// cambiar de año o de persona no vuelve a ejecutar esta página.
export default async function AnoPage() {
  const household = await getHousehold();

  if (!household) {
    return (
      <div className="glass-card">
        <p className="kicker">Año</p>
        <p className="mt-2 text-sm text-[rgba(32,30,29,.7)]">
          Tu usuario no pertenece a ningún household todavía.
        </p>
      </div>
    );
  }

  const [members, accounts, categories, transactions] = await Promise.all([
    listMembers(household.id),
    listAccounts(household.id),
    listCategories(household.id),
    listAllTransactions(household.id),
  ]);

  return (
    <AnoView
      members={members}
      accounts={accounts}
      categories={categories}
      transactions={transactions}
    />
  );
}
