"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { loginUser, registerUser } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      if (mode === "login") {
        await loginUser(email, password);
      } else {
        await registerUser(email, password);
      }
      await queryClient.invalidateQueries({ queryKey: ["auth-me"] });
      router.push("/admin");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="max-w-md mx-auto bg-surface border border-border rounded p-6 space-y-4">
      <div className="flex items-center gap-2">
        <Lock className="h-4 w-4 text-accent" />
        <h1 className="text-lg font-semibold tracking-tight">
          {mode === "login" ? "Sign In to FinSight AI" : "Create Account"}
        </h1>
      </div>

      <p className="text-xs text-text-muted">
        {mode === "register"
          ? "Passwords must be at least 10 characters and are hashed with Argon2id. The first registered account is assigned administrator privileges."
          : "Sign in with your analyst or administrator credentials."}
      </p>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="space-y-1">
          <label htmlFor="email" className="block text-xs font-medium">
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-bg border border-border rounded"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="password" className="block text-xs font-medium">
            Password (min 10 chars)
          </label>
          <input
            id="password"
            type="password"
            required
            minLength={10}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-bg border border-border rounded"
          />
        </div>

        {error && (
          <div className="p-2.5 rounded border border-loss/40 bg-loss/10 text-xs text-loss">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={pending}
          className="w-full px-3 py-2 text-xs font-medium rounded border border-border bg-accent text-white hover:opacity-90 disabled:opacity-50"
        >
          {pending ? "Submitting..." : mode === "login" ? "Sign In" : "Register"}
        </button>
      </form>

      <button
        type="button"
        onClick={() => setMode((m) => (m === "login" ? "register" : "login"))}
        className="text-xs text-accent hover:underline"
      >
        {mode === "login"
          ? "Need an account? Register"
          : "Already have an account? Sign in"}
      </button>
    </div>
  );
}
