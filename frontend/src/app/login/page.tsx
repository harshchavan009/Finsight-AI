"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, KeyRound, Lock, MailCheck } from "lucide-react";
import {
  confirmEmailVerification,
  confirmPasswordReset,
  fetchGoogleOAuthUrl,
  loginUser,
  registerUser,
  requestPasswordReset,
} from "@/lib/api";

type AuthMode = "login" | "register" | "reset";

export default function LoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [verifyToken, setVerifyToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [devTokenHint, setDevTokenHint] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      const res =
        mode === "login"
          ? await loginUser(email, password)
          : await registerUser(email, password);
      await queryClient.invalidateQueries({ queryKey: ["auth-session"] });
      await queryClient.invalidateQueries({ queryKey: ["watchlist"] });
      if (res.user.role === "admin") {
        router.push("/admin");
      } else {
        router.push("/watchlists");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setPending(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setDevTokenHint(null);
    setPending(true);
    try {
      const res = await requestPasswordReset(email);
      setNotice(res.message);
      if (res.dev_token) {
        setDevTokenHint(res.dev_token);
        setResetToken(res.dev_token);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset request failed");
    } finally {
      setPending(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      const res = await confirmPasswordReset(resetToken, newPassword);
      setNotice(res.message);
      setDevTokenHint(null);
      setMode("login");
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Password update failed");
    } finally {
      setPending(false);
    }
  };

  const handleGoogleOAuth = async () => {
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      const res = await fetchGoogleOAuthUrl();
      if (res.configured && res.authorize_url) {
        window.location.href = res.authorize_url;
      } else {
        setError(res.message || "Google OAuth2 is not configured on backend.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to initiate Google OAuth2");
    } finally {
      setPending(false);
    }
  };

  const handleConfirmVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      const updated = await confirmEmailVerification(verifyToken);
      await queryClient.invalidateQueries({ queryKey: ["auth-session"] });
      setNotice(`Verified email for ${updated.email}.`);
      setVerifyToken("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Email verification failed");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-surface border border-border rounded p-6 space-y-5">
        <div className="space-y-1 border-b border-border pb-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Lock className="h-4 w-4 text-accent" />
            <h1 className="font-serif text-2xl font-semibold">
              {mode === "login"
                ? "Sign In to FinSight AI"
                : mode === "register"
                ? "Create FinSight AI Account"
                : "Reset Account Password"}
            </h1>
          </div>
          <p className="text-xs text-text-muted">
            {mode === "register"
              ? "The initial registered account receives administrator access; subsequent accounts are analyst workspaces."
              : mode === "reset"
              ? "Request a cryptographic password reset token and apply a new password."
              : "Authenticate to access private per-user watchlists, saved screens, analyst notes, and admin tools."}
          </p>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="grid grid-cols-3 gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`px-2.5 py-1.5 font-medium rounded border ${
              mode === "login"
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-bg text-text-muted hover:text-text"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError(null);
            }}
            className={`px-2.5 py-1.5 font-medium rounded border ${
              mode === "register"
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-bg text-text-muted hover:text-text"
            }`}
          >
            Register
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("reset");
              setError(null);
            }}
            className={`px-2.5 py-1.5 font-medium rounded border ${
              mode === "reset"
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-bg text-text-muted hover:text-text"
            }`}
          >
            Reset Password
          </button>
        </div>

        {error && (
          <div className="p-3 rounded border border-loss/40 bg-loss/10 text-xs text-loss">
            {error}
          </div>
        )}

        {notice && (
          <div className="p-3 rounded border border-gain/40 bg-gain/10 text-xs text-gain space-y-1">
            <div className="flex items-center gap-1.5 font-medium">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{notice}</span>
            </div>
            {devTokenHint && (
              <div className="font-mono text-[11px] break-all text-text">
                Development reset token (SMTP unconfigured): {devTokenHint}
              </div>
            )}
          </div>
        )}

        {mode === "reset" ? (
          <div className="space-y-4">
            <form onSubmit={handleRequestReset} className="space-y-3 text-xs">
              <div>
                <label htmlFor="reset-email" className="block font-medium mb-1">
                  Account Email
                </label>
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 bg-bg border border-border rounded"
                  placeholder="analyst@example.com"
                />
              </div>
              <button
                type="submit"
                disabled={pending}
                className="w-full px-3 py-2 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg disabled:opacity-50"
              >
                Request Reset Token
              </button>
            </form>

            <form onSubmit={handleConfirmReset} className="space-y-3 text-xs pt-3 border-t border-border">
              <div className="font-semibold flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-accent" />
                <span>Apply Reset Token</span>
              </div>
              <div>
                <label htmlFor="reset-token" className="block font-medium mb-1">
                  Reset Token
                </label>
                <input
                  id="reset-token"
                  type="text"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-bg border border-border rounded"
                />
              </div>
              <div>
                <label htmlFor="new-password" className="block font-medium mb-1">
                  New Password (min 10 chars)
                </label>
                <input
                  id="new-password"
                  type="password"
                  required
                  minLength={10}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-bg border border-border rounded"
                />
              </div>
              <button
                type="submit"
                disabled={pending}
                className="w-full px-3 py-2 text-xs font-medium rounded border border-border bg-accent-solid text-white hover:opacity-90 disabled:opacity-50"
              >
                Confirm Password Reset
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-4">
            <form onSubmit={handleAuthSubmit} className="space-y-3 text-xs">
              <div>
                <label htmlFor="email" className="block font-medium mb-1">
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-bg border border-border rounded"
                  placeholder="analyst@example.com"
                />
              </div>
              <div>
                <label htmlFor="password" className="block font-medium mb-1">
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

              <button
                type="submit"
                disabled={pending}
                className="w-full px-3 py-2 text-xs font-medium rounded border border-border bg-accent-solid text-white hover:opacity-90 disabled:opacity-50"
              >
                {pending ? "Submitting..." : mode === "login" ? "Sign In" : "Register"}
              </button>
            </form>

            <div className="pt-3 border-t border-border space-y-2">
              <button
                type="button"
                onClick={handleGoogleOAuth}
                disabled={pending}
                className="w-full px-3 py-2 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg transition-colors"
              >
                Continue with Google OAuth
              </button>
            </div>
          </div>
        )}

        {/* Email Verification Confirm Helper */}
        <form
          onSubmit={handleConfirmVerify}
          className="pt-4 border-t border-border space-y-2 text-xs"
        >
          <div className="flex items-center justify-between">
            <span className="font-medium flex items-center gap-1.5 text-text-muted">
              <MailCheck className="h-3.5 w-3.5" />
              <span>Have an email verification token?</span>
            </span>
            <Link href="/settings" className="text-accent hover:underline">
              Settings
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={verifyToken}
              onChange={(e) => setVerifyToken(e.target.value)}
              placeholder="Paste verification token"
              aria-label="Email verification token"
              className="flex-1 px-2.5 py-1.5 font-mono bg-bg border border-border rounded"
            />
            <button
              type="submit"
              disabled={pending || verifyToken.trim().length < 16}
              className="px-3 py-1.5 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg disabled:opacity-50"
            >
              Verify
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
