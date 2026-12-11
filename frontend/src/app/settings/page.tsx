"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CheckCircle2,
  KeyRound,
  LogIn,
  LogOut,
  MailCheck,
  Moon,
  NotebookPen,
  Save,
  Settings as SettingsIcon,
  Sun,
  Trash2,
} from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import { useTheme } from "@/components/ThemeProvider";
import {
  changePassword,
  confirmEmailVerification,
  createAnalystNote,
  deleteAnalystNote,
  fetchAnalystNotes,
  fetchGoogleOAuthUrl,
  fetchSessionStatus,
  logoutUser,
  requestEmailVerification,
  SessionStatusResponse,
  updateAccountPreferences,
} from "@/lib/api";
import { formatIsoShort } from "@/lib/format";
import { clearRecentTickers, getRecentTickers } from "@/lib/recentTickers";

export default function SettingsPage() {
  const { theme, toggleTheme } = useTheme();
  const queryClient = useQueryClient();
  const [recent, setRecent] = useState<string[]>(() => getRecentTickers());
  const [verifyToken, setVerifyToken] = useState("");
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [noteTicker, setNoteTicker] = useState("AAPL");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const [inAppOverride, setInAppOverride] = useState<boolean | null>(null);
  const [emailOverride, setEmailOverride] = useState<boolean | null>(null);

  const sessionQuery = useQuery({
    queryKey: ["auth-session"],
    queryFn: fetchSessionStatus,
  });

  const user = sessionQuery.data?.user ?? null;

  const googleQuery = useQuery({
    queryKey: ["google-oauth-url"],
    queryFn: fetchGoogleOAuthUrl,
  });

  const notesQuery = useQuery({
    queryKey: ["analyst-notes"],
    queryFn: () => fetchAnalystNotes(),
    enabled: Boolean(user),
  });

  const logoutMutation = useMutation({
    mutationFn: logoutUser,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["auth-session"] });
      queryClient.invalidateQueries({ queryKey: ["watchlist"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const requestVerifyMutation = useMutation({
    mutationFn: requestEmailVerification,
    onSuccess: (res) => {
      setVerifyMsg(
        res.dev_token
          ? `${res.message} Dev verification token: ${res.dev_token}`
          : res.message
      );
      if (res.dev_token) setVerifyToken(res.dev_token);
    },
  });

  const confirmVerifyMutation = useMutation({
    mutationFn: () => confirmEmailVerification(verifyToken),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["auth-session"] });
      setVerifyMsg(`Verified ${updated.email}.`);
      setVerifyToken("");
    },
  });

  const passwordMutation = useMutation({
    mutationFn: () => changePassword(currentPw, newPw),
    onSuccess: () => {
      setCurrentPw("");
      setNewPw("");
      setPwMsg("Password updated cleanly.");
    },
    onError: (err) => {
      setPwMsg((err as Error).message);
    },
  });

  const prefsMutation = useMutation({
    mutationFn: (payload: { email_alerts_enabled?: boolean; in_app_alerts_enabled?: boolean }) =>
      updateAccountPreferences(payload),
    onSuccess: (updatedUser) => {
      queryClient.setQueryData<SessionStatusResponse>(["auth-session"], {
        authenticated: true,
        user: updatedUser,
      });
      setInAppOverride(null);
      setEmailOverride(null);
    },
    onError: () => {
      setInAppOverride(null);
      setEmailOverride(null);
      queryClient.invalidateQueries({ queryKey: ["auth-session"] });
    },
  });

  const handleTogglePref = (payload: {
    email_alerts_enabled?: boolean;
    in_app_alerts_enabled?: boolean;
  }) => {
    if (payload.in_app_alerts_enabled !== undefined) {
      setInAppOverride(payload.in_app_alerts_enabled);
    }
    if (payload.email_alerts_enabled !== undefined) {
      setEmailOverride(payload.email_alerts_enabled);
    }
    prefsMutation.mutate(payload);
  };

  const createNoteMutation = useMutation({
    mutationFn: () =>
      createAnalystNote({
        ticker: noteTicker.trim().toUpperCase(),
        title: noteTitle.trim(),
        content: noteContent.trim(),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["analyst-notes"] });
      setNoteTitle("");
      setNoteContent("");
    },
  });

  const deleteNoteMutation = useMutation({
    mutationFn: (id: number) => deleteAnalystNote(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["analyst-notes"] });
    },
  });

  return (
    <div className="space-y-6">
      <header className="border-b border-border pb-4">
        <div className="font-mono text-[11px] uppercase tracking-wider text-text-muted">
          Desk Preferences, Security, Alerts & Notes
        </div>
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-text flex items-center gap-2">
          <SettingsIcon className="h-6 w-6 text-accent" />
          <span>Settings</span>
        </h1>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Session & Verification Block */}
        <section className="p-5 rounded border border-border bg-surface space-y-4">
          <h2 className="font-serif text-lg font-semibold">Account Profile & Verification</h2>
          {sessionQuery.isLoading ? (
            <div className="h-16 rounded bg-surface-elevated animate-pulse" />
          ) : sessionQuery.isError ? (
            <DataStateError error={sessionQuery.error} onRetry={() => sessionQuery.refetch()} />
          ) : user ? (
            <div className="space-y-4 text-xs">
              <div className="space-y-1 font-mono">
                <div className="text-text font-medium">{user.email}</div>
                <div className="text-text-muted uppercase">
                  Role: {user.role} | Verified: {user.is_verified ? "YES" : "PENDING"}
                </div>
                <div className="text-text-muted">
                  OAuth Provider: {user.oauth_provider ? user.oauth_provider : "Password Auth"}
                </div>
              </div>

              {!user.is_verified && (
                <div className="p-3 rounded border border-border bg-bg space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium flex items-center gap-1.5">
                      <MailCheck className="h-3.5 w-3.5 text-accent" />
                      <span>Email Verification</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => requestVerifyMutation.mutate()}
                      disabled={requestVerifyMutation.isPending}
                      className="px-2.5 py-1 rounded border border-border bg-surface-elevated hover:bg-surface text-[11px]"
                    >
                      Request Token
                    </button>
                  </div>

                  {verifyMsg && (
                    <div className="font-mono text-[11px] text-gain break-all">{verifyMsg}</div>
                  )}

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={verifyToken}
                      onChange={(e) => setVerifyToken(e.target.value)}
                      placeholder="Verification token"
                      aria-label="Verification token"
                      className="flex-1 px-2.5 py-1.5 font-mono bg-surface border border-border rounded"
                    />
                    <button
                      type="button"
                      onClick={() => confirmVerifyMutation.mutate()}
                      disabled={confirmVerifyMutation.isPending || verifyToken.trim().length < 16}
                      className="px-3 py-1.5 font-medium rounded border border-border bg-accent-solid text-white disabled:opacity-50"
                    >
                      Confirm
                    </button>
                  </div>
                </div>
              )}

              {user.is_verified && (
                <div className="inline-flex items-center gap-1.5 text-gain font-mono">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Email Verified</span>
                </div>
              )}

              <div className="p-3 rounded border border-border bg-bg space-y-2">
                <div className="font-semibold flex items-center gap-1.5">
                  <span>Google OAuth Connection</span>
                </div>
                {user.oauth_provider === "google" ? (
                  <div className="font-mono text-gain text-[11px]">
                    Connected via Google OAuth2 ({user.email})
                  </div>
                ) : googleQuery.data?.configured && googleQuery.data.authorize_url ? (
                  <a
                    href={googleQuery.data.authorize_url}
                    className="inline-block px-3 py-1.5 font-medium rounded border border-border bg-surface hover:border-accent text-accent"
                  >
                    Connect Google Account
                  </a>
                ) : (
                  <div className="text-[11px] text-text-muted">
                    {googleQuery.data?.message ??
                      "Google OAuth2 unavailable: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured."}
                  </div>
                )}
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => logoutMutation.mutate()}
                  disabled={logoutMutation.isPending}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-border bg-surface-elevated hover:text-loss"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <p className="text-text-muted">
                No active signed-in user. Public US equity research via SEC EDGAR works without login; private watchlists, alerts, personal notes, and administration require authentication.
              </p>
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border border-border bg-accent-solid text-white"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In or Register</span>
              </Link>
            </div>
          )}
        </section>

        {/* Password Change & Alert Preferences */}
        <div className="space-y-5">
          <section className="p-5 rounded border border-border bg-surface space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-lg font-semibold flex items-center gap-2">
                <Bell className="h-4 w-4 text-accent" />
                <span>Alert Delivery Preferences</span>
              </h2>
              <Link href="/watchlists#alerts" className="text-accent hover:underline font-medium">
                Configure Rules
              </Link>
            </div>

            {user ? (
              <div className="space-y-2.5">
                <label className="flex items-center justify-between p-2.5 rounded border border-border bg-bg cursor-pointer">
                  <div>
                    <div className="font-medium text-text">In-App Notification Bell</div>
                    <div className="text-[11px] text-text-muted">
                      Record triggered price, earnings, and SEC filing notifications inside TopNav.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    aria-label="Enable in-app alert notifications"
                    checked={inAppOverride ?? user.in_app_alerts_enabled ?? true}
                    onChange={(e) =>
                      handleTogglePref({ in_app_alerts_enabled: e.target.checked })
                    }
                  />
                </label>

                <label className="flex items-center justify-between p-2.5 rounded border border-border bg-bg cursor-pointer">
                  <div>
                    <div className="font-medium text-text">Email Alert Delivery</div>
                    <div className="text-[11px] text-text-muted">
                      Dispatch alert emails when SMTP_HOST is configured on the backend server.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    aria-label="Enable email alert notifications"
                    checked={emailOverride ?? user.email_alerts_enabled ?? true}
                    onChange={(e) =>
                      handleTogglePref({ email_alerts_enabled: e.target.checked })
                    }
                  />
                </label>
              </div>
            ) : (
              <p className="text-text-muted">
                Sign in to manage in-app and email alert delivery preferences.
              </p>
            )}
          </section>

          <section className="p-5 rounded border border-border bg-surface space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-lg font-semibold flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-accent" />
                <span>Password & Security</span>
              </h2>
              <Link href="/login" className="text-accent hover:underline">
                Forgot / Reset Token
              </Link>
            </div>

            {user ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  passwordMutation.mutate();
                }}
                className="space-y-2.5"
              >
                <input
                  type="password"
                  value={currentPw}
                  onChange={(e) => setCurrentPw(e.target.value)}
                  placeholder="Current password"
                  aria-label="Current password"
                  required
                  className="w-full px-2.5 py-1.5 bg-bg border border-border rounded"
                />
                <input
                  type="password"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  placeholder="New password (min 10 chars)"
                  aria-label="New password"
                  minLength={10}
                  required
                  className="w-full px-2.5 py-1.5 bg-bg border border-border rounded"
                />
                {pwMsg && <div className="font-mono text-[11px] text-accent">{pwMsg}</div>}
                <button
                  type="submit"
                  disabled={passwordMutation.isPending}
                  className="px-3 py-1.5 font-medium rounded border border-border bg-accent-solid text-white disabled:opacity-50"
                >
                  {passwordMutation.isPending ? "Updating..." : "Update Password"}
                </button>
              </form>
            ) : (
              <p className="text-text-muted">
                Sign in to change your account password directly or request a password reset token on `/login`.
              </p>
            )}
          </section>
        </div>

        {/* Appearance & Recent History */}
        <section className="p-5 rounded border border-border bg-surface space-y-4">
          <div className="space-y-2">
            <h2 className="font-serif text-lg font-semibold">Desk Theme</h2>
            <p className="text-xs text-text-muted">
              Switch between Deep Ink (dark neutral) and Warm Paper (light editorial) themes.
            </p>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg"
            >
              {theme === "dark" ? (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  <span>Switch to Warm Paper Theme</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span>Switch to Deep Ink Theme</span>
                </>
              )}
            </button>
          </div>

          <div className="pt-3 border-t border-border space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">Recent Command Palette Tickers</span>
              {recent.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearRecentTickers();
                    setRecent([]);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-text-muted hover:text-loss"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Clear</span>
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {recent.length === 0 ? (
                <span className="text-xs text-text-muted">No recent tickers recorded yet.</span>
              ) : (
                recent.map((sym) => (
                  <Link
                    key={sym}
                    href={`/company/${encodeURIComponent(sym)}`}
                    className="px-2 py-1 text-xs font-mono rounded border border-border bg-bg text-accent hover:border-accent"
                  >
                    {sym}
                  </Link>
                ))
              )}
            </div>
          </div>
        </section>

        {/* Personal Research Notes Manager */}
        <section className="p-5 rounded border border-border bg-surface space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg font-semibold flex items-center gap-2">
              <NotebookPen className="h-4 w-4 text-accent" />
              <span>Personal Research Notes</span>
            </h2>
            <Link href="/watchlists" className="text-accent hover:underline">
              Open Watchlists Desk
            </Link>
          </div>

          {!user ? (
            <p className="text-text-muted">Sign in to manage personal company notes.</p>
          ) : (
            <div className="space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (noteTitle.trim() && noteContent.trim()) createNoteMutation.mutate();
                }}
                className="grid grid-cols-1 sm:grid-cols-3 gap-2"
              >
                <input
                  type="text"
                  value={noteTicker}
                  onChange={(e) => setNoteTicker(e.target.value)}
                  placeholder="Ticker"
                  aria-label="Personal note ticker"
                  className="px-2.5 py-1.5 font-mono bg-bg border border-border rounded"
                  required
                />
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Note heading"
                  aria-label="Personal note heading"
                  className="sm:col-span-2 px-2.5 py-1.5 bg-bg border border-border rounded"
                  required
                />
                <textarea
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder="Write analytical notes..."
                  aria-label="Personal note body"
                  rows={2}
                  className="sm:col-span-3 px-2.5 py-1.5 bg-bg border border-border rounded"
                  required
                />
                <div className="sm:col-span-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={createNoteMutation.isPending}
                    className="inline-flex items-center gap-1 px-3 py-1.5 font-medium rounded border border-border bg-accent-solid text-white"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>Save Note</span>
                  </button>
                </div>
              </form>

              {notesQuery.isLoading ? (
                <div className="h-16 rounded bg-surface-elevated animate-pulse" />
              ) : (notesQuery.data ?? []).length === 0 ? (
                <div className="text-text-muted">No personal notes stored yet.</div>
              ) : (
                <div className="space-y-2 max-h-52 overflow-y-auto">
                  {(notesQuery.data ?? []).map((n) => (
                    <div key={n.id} className="p-2.5 rounded border border-border bg-bg space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">
                          <span className="font-mono text-accent mr-1.5">{n.ticker}</span>
                          {n.title}
                        </span>
                        <button
                          type="button"
                          onClick={() => deleteNoteMutation.mutate(n.id)}
                          aria-label={`Delete personal note ${n.title}`}
                          className="text-text-muted hover:text-loss"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="text-text-muted">{n.content}</p>
                      <div className="font-mono text-[10px] text-text-muted">
                        Updated {formatIsoShort(n.updated_at)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
