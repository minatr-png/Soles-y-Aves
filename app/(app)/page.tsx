import {
  getHousehold,
  listAccounts,
  listAllTransactions,
  listCategories,
  listMembers,
} from "@/lib/data";
import { PanelView } from "@/components/panel-view";
import { signOut } from "@/app/actions";

// ?y=&m=&owner= se leen en cliente (PanelView): cambiar de mes o de persona
// no vuelve a ejecutar esta página.
export default async function PanelPage() {
  const household = await getHousehold();

  if (!household) {
    return (
      <div className="glass-card">
        <p className="kicker">Panel</p>
        <p className="mt-2 text-sm text-[rgba(32,30,29,.7)]">
          Tu usuario no pertenece a ningún household todavía.
        </p>
      </div>
    );
  }

  const [members, accounts, categories, allTransactions] = await Promise.all([
    listMembers(household.id),
    listAccounts(household.id),
    listCategories(household.id),
    listAllTransactions(household.id),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <PanelView
        members={members}
        accounts={accounts}
        categories={categories}
        allTransactions={allTransactions}
      />
      <form action={signOut} className="text-center">
        <button type="submit" className="text-sm underline">
          Cerrar sesión
        </button>
      </form>
    </div>
  );
}
