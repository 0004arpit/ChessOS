"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/** Used by the app shell's user menu. Sign-out goes to the landing page (plan Q7). */
export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
