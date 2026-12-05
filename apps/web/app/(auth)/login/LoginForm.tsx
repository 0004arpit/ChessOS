"use client";

import { type FormEvent, useState } from "react";
import { z } from "zod";
import { createClient } from "@/lib/supabase/client";

const emailSchema = z.email().max(254);

type Provider = "google" | "github";

export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState<Provider | "email" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const callbackUrl = () => `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  async function signInWithProvider(provider: Provider) {
    setError(null);
    setPending(provider);
    const { error } = await createClient().auth.signInWithOAuth({
      provider,
      options: { redirectTo: callbackUrl() },
    });
    // On success the browser is already navigating to the provider.
    if (error) {
      setError(error.message);
      setPending(null);
    }
  }

  async function sendMagicLink(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const parsed = emailSchema.safeParse(email.trim());
    if (!parsed.success) {
      setError("Enter a valid email address.");
      return;
    }
    setPending("email");
    const { error } = await createClient().auth.signInWithOtp({
      email: parsed.data,
      options: { emailRedirectTo: callbackUrl(), shouldCreateUser: true },
    });
    setPending(null);
    if (error) setError(error.message);
    else setSentTo(parsed.data);
  }

  if (sentTo) {
    return (
      <div className="space-y-2 rounded border border-emerald-900 bg-emerald-950/40 p-4 text-sm">
        <p className="font-medium text-emerald-300">Check your inbox</p>
        <p className="text-neutral-300">
          We sent a sign-in link to <b>{sentTo}</b>. Open it in this browser.
        </p>
        <button type="button" className="text-sky-400 underline" onClick={() => setSentTo(null)}>
          Use a different method
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <button
          type="button"
          disabled={pending !== null}
          onClick={() => void signInWithProvider("google")}
          className="w-full rounded border border-neutral-700 bg-neutral-900 px-4 py-2 font-medium hover:bg-neutral-800 disabled:opacity-50"
        >
          {pending === "google" ? "Redirecting…" : "Continue with Google"}
        </button>
        <button
          type="button"
          disabled={pending !== null}
          onClick={() => void signInWithProvider("github")}
          className="w-full rounded border border-neutral-700 bg-neutral-900 px-4 py-2 font-medium hover:bg-neutral-800 disabled:opacity-50"
        >
          {pending === "github" ? "Redirecting…" : "Continue with GitHub"}
        </button>
      </div>

      <div className="flex items-center gap-3 text-xs text-neutral-500">
        <div className="h-px flex-1 bg-neutral-800" />
        or
        <div className="h-px flex-1 bg-neutral-800" />
      </div>

      <form onSubmit={(e) => void sendMagicLink(e)} className="space-y-2">
        <label htmlFor="email" className="block text-sm text-neutral-300">
          Email
        </label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="w-full rounded border border-neutral-700 bg-neutral-950 px-3 py-2 outline-none focus:border-sky-600"
        />
        <button
          type="submit"
          disabled={pending !== null}
          className="w-full rounded bg-sky-600 px-4 py-2 font-medium hover:bg-sky-500 disabled:opacity-50"
        >
          {pending === "email" ? "Sending…" : "Email me a magic link"}
        </button>
      </form>

      {error && <p className="text-sm text-red-400">{error}</p>}
    </div>
  );
}
