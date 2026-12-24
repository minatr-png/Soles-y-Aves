import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type {
  Account,
  Category,
  Household,
  HouseholdMember,
  Transaction,
} from "@/lib/supabase/types";

// cache() dedupes calls within a single request: the layout and every page
// call getHousehold()/listMembers()/etc with the same arguments, so without
// this each navigation issued the same Supabase queries twice.
export const getHousehold = cache(async (): Promise<Household | null> => {
  const supabase = await createClient();
  // getClaims() verifies the JWT locally (see proxy.ts) instead of a round
  // trip to Supabase Auth ahead of every page's data waterfall. RLS still
  // checks the same token on every query below.
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims.sub;
  if (!userId) return null;

  // Embeds households(*) in the household_members query (single FK, see
  // SCHEMA.sql) instead of a second round trip to look it up by id.
  const { data: membership, error } = await supabase
    .from("household_members")
    .select("households(*)")
    .eq("user_id", userId)
    .limit(1);

  if (error) throw error;
  const households = membership?.[0]?.households;
  return (Array.isArray(households) ? households[0] : households) ?? null;
});

export const listMembers = cache(async (householdId: string): Promise<HouseholdMember[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("household_members")
    .select("*")
    .eq("household_id", householdId)
    .order("joined_at", { ascending: true });

  if (error) throw error;
  return data ?? [];
});

export const listAccounts = cache(async (householdId: string): Promise<Account[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("accounts")
    .select("*")
    .eq("household_id", householdId)
    .eq("archived", false)
    .order("sort_order", { ascending: true });

  if (error) throw error;
  return data ?? [];
});

export const listCategories = cache(async (householdId: string): Promise<Category[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("categories")
    .select("*")
    .eq("household_id", householdId)
    .eq("archived", false)
    .order("sort_order", { ascending: true });

  if (error) throw error;
  return data ?? [];
});

// Histórico completo. Panel, Año y Movimientos lo usan todos: el saldo total
// (ver saldo(account) en SCHEMA.sql, sección "reading") lo necesita entero, y
// el año/mes/persona se eligen en cliente sobre él, sin volver al servidor
// al cambiar un filtro (ver lib/url-state.ts).
export const listAllTransactions = cache(async (householdId: string): Promise<Transaction[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transactions")
    .select("*")
    .eq("household_id", householdId)
    // occurred_on has no time component (a movement happens on a day, not
    // at an instant), so created_at breaks ties among same-day movements.
    .order("occurred_on", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data ?? [];
});
