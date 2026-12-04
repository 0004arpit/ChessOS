import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { loginErrorMessage } from "@/lib/auth/login-errors";
import { safeNextPath } from "@/lib/auth/safe-next-path";
import { getSupabasePublicEnv } from "@/lib/supabase/env";
import { getSession } from "@/lib/auth/session";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in · Chessus" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);
  const error = loginErrorMessage(params.error);

  const configured = getSupabasePublicEnv() !== null;
  if (configured) {
    // Same helper (and so the same getUser() check) as every protected page. getClaims() only
    // verifies the JWT locally, so a weaker check here would bounce a revoked-but-unexpired
    // session between /login and /dashboard forever.
    const { user } = await getSession();
    if (user) redirect(next);
  }

  return (
    <div className="mx-auto mt-16 max-w-sm space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">Sign in to Chessus</h1>
        <p className="text-sm text-neutral-400">Works with Chess.com games. Free, no ads.</p>
      </div>
      {error && <p className="rounded border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">{error}</p>}
      {configured ? (
        <LoginForm next={next} />
      ) : (
        <p className="text-sm text-amber-400">
          Supabase isn&apos;t configured. Copy <code>.env.example</code> to <code>apps/web/.env.local</code>.
        </p>
      )}
    </div>
  );
}
