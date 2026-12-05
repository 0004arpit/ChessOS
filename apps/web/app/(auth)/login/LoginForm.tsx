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
      <div className="space-y-2 rounded-control border border-border bg-surface p-4 text-body-sm">
        <p className="font-medium text-status-success">Check your inbox</p>
        <p className="text-fg">
          We sent a sign-in link to <b>{sentTo}</b>. Open it in this browser.
        </p>
        <button type="button" className="text-fg underline" onClick={() => setSentTo(null)}>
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
          className="w-full rounded-control border border-border-control bg-surface px-4 py-2 font-medium hover:bg-surface-hover disabled:opacity-50"
        >
          {pending === "google" ? "Redirecting…" : "Continue with Google"}
        </button>
        <button
          type="button"
          disabled={pending !== null}
          onClick={() => void signInWithProvider("github")}
          className="w-full rounded-control border border-border-control bg-surface px-4 py-2 font-medium hover:bg-surface-hover disabled:opacity-50"
        >
          {pending === "github" ? "Redirecting…" : "Continue with GitHub"}
        </button>
      </div>

      <div className="flex items-center gap-3 text-caption text-fg-tertiary">
        <div className="h-px flex-1 bg-surface-hover" />
        or
        <div className="h-px flex-1 bg-surface-hover" />
      </div>

      <form onSubmit={(e) => void sendMagicLink(e)} className="space-y-2">
        <label htmlFor="email" className="block text-body-sm text-fg">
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
          className="w-full rounded-control border border-border-control bg-surface px-3 py-2 outline-none focus:border-accent"
        />
        <button
          type="submit"
          disabled={pending !== null}
          className="w-full rounded-control bg-fg text-canvas px-4 py-2 font-medium hover:opacity-90 disabled:opacity-50"
        >
          {pending === "email" ? "Sending…" : "Email me a magic link"}
        </button>
      </form>

      {error && <p className="text-body-sm text-status-danger">{error}</p>}
    </div>
  );
}
