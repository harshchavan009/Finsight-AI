"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Bell,
  BookmarkCheck,
  Clock,
  NotebookPen,
  PauseCircle,
  Play,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import { WatchlistPanel } from "@/components/WatchlistPanel";
import {
  AlertType,
  createAlertRule,
  createAnalystNote,
  deleteAlertRule,
  deleteAnalystNote,
  evaluateAlertRule,
  fetchAnalystNotes,
  fetchMarketStatus,
  fetchSessionStatus,
  fetchWatchlist,
  listAlertRules,
  updateAlertRule,
  updateWatchlistNote,
} from "@/lib/api";
import { formatIsoShort } from "@/lib/format";

export default function WatchlistsPage() {
  const queryClient = useQueryClient();
  const [editingNoteTicker, setEditingNoteTicker] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteTicker, setNoteTicker] = useState("AAPL");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const [alertTicker, setAlertTicker] = useState("AAPL");
  const [alertType, setAlertType] = useState<AlertType>("new_filing");
  const [alertThreshold, setAlertThreshold] = useState("");
  const [alertInApp, setAlertInApp] = useState(true);
  const [alertEmail, setAlertEmail] = useState(false);
  const [evalMessage, setEvalMessage] = useState<string | null>(null);

  const marketQuery = useQuery({
    queryKey: ["market-status"],
    queryFn: fetchMarketStatus,
  });

  const sessionQuery = useQuery({
    queryKey: ["auth-session"],
    queryFn: fetchSessionStatus,
  });

  const watchlistQuery = useQuery({
    queryKey: ["watchlist"],
    queryFn: fetchWatchlist,
  });

  const user = sessionQuery.data?.user ?? null;

  const notesQuery = useQuery({
    queryKey: ["analyst-notes"],
    queryFn: () => fetchAnalystNotes(),
    enabled: Boolean(user),
  });

  const alertsQuery = useQuery({
    queryKey: ["alert-rules"],
    queryFn: listAlertRules,
    enabled: Boolean(user),
  });

  const createAlertMutation = useMutation({
    mutationFn: () =>
      createAlertRule({
        ticker: alertTicker.trim().toUpperCase(),
        alert_type: alertType,
        threshold_value:
          alertType === "price_above" || alertType === "price_below"
            ? Number(alertThreshold)
            : null,
        channel_in_app: alertInApp,
        channel_email: alertEmail,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["alert-rules"] });
      setAlertThreshold("");
    },
  });

  const toggleAlertMutation = useMutation({
    mutationFn: ({ id, is_active }: { id: number; is_active: boolean }) =>
      updateAlertRule(id, { is_active }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["alert-rules"] });
    },
  });

  const deleteAlertMutation = useMutation({
    mutationFn: (id: number) => deleteAlertRule(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["alert-rules"] });
    },
  });

  const evaluateAlertMutation = useMutation({
    mutationFn: (id: number) => evaluateAlertRule(id),
    onSuccess: (res) => {
      setEvalMessage(res.detail);
      queryClient.invalidateQueries({ queryKey: ["alert-rules"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const watchlistNoteMutation = useMutation({
    mutationFn: ({ ticker, note }: { ticker: string; note: string }) =>
      updateWatchlistNote(ticker, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["watchlist"] });
      setEditingNoteTicker(null);
      setNoteDraft("");
    },
  });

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
    mutationFn: deleteAnalystNote,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["analyst-notes"] });
    },
  });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-text-muted">
            {user ? `Persisted Account Watchlist (${user.email})` : "US Equity Watchlists & Live SSE Stream"}
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-text flex items-center gap-2">
            <BookmarkCheck className="h-6 w-6 text-accent" />
            <span>Watchlists & Desk Notes</span>
          </h1>
          <p className="text-xs text-text-muted mt-1">
            Monitor US SEC-listed equities with live SSE quote streaming, inline watchlist annotations, and persisted research notes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {marketQuery.data && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 font-mono rounded border border-border bg-surface">
              <Clock className="h-3.5 w-3.5 text-text-muted" />
              <span>US {marketQuery.data.session}</span>
              <span className="text-text-muted">{marketQuery.data.eastern_time}</span>
            </div>
          )}
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Live Watchlist Panel */}
        <div className="rounded border border-border bg-surface overflow-hidden min-h-[420px]">
          <WatchlistPanel />
        </div>

        {/* Inline Watchlist Notes & Analyst Notebook */}
        <div className="lg:col-span-2 space-y-5">
          <section className="p-5 rounded border border-border bg-surface space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="font-serif text-lg font-semibold">Watchlist Ticker Annotations</h2>
                <p className="text-xs text-text-muted">
                  Attach concise thesis or filing reminders to any ticker on your active watchlist.
                </p>
              </div>
            </div>

            {watchlistQuery.isLoading ? (
              <div className="h-24 rounded bg-surface-elevated animate-pulse" />
            ) : watchlistQuery.isError ? (
              <DataStateError error={watchlistQuery.error} onRetry={() => watchlistQuery.refetch()} />
            ) : (watchlistQuery.data?.items ?? []).length === 0 ? (
              <div className="text-xs text-text-muted">
                Add a ticker on the left watchlist panel (e.g. AAPL or MSFT) to attach persisted inline notes.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {(watchlistQuery.data?.items ?? []).map((item) => {
                  const isEditing = editingNoteTicker === item.ticker;
                  return (
                    <div key={item.ticker} className="py-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/company/${encodeURIComponent(item.ticker)}`}
                            className="font-mono font-semibold text-accent hover:underline"
                          >
                            {item.ticker}
                          </Link>
                          <span className="text-text-muted">{item.name || "US Listed"}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) {
                              setEditingNoteTicker(null);
                            } else {
                              setEditingNoteTicker(item.ticker);
                              setNoteDraft(item.note || "");
                            }
                          }}
                          className="text-[11px] font-mono text-accent hover:underline"
                        >
                          {isEditing ? "Cancel" : item.note ? "Edit Note" : "Add Note"}
                        </button>
                      </div>

                      {isEditing ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            watchlistNoteMutation.mutate({
                              ticker: item.ticker,
                              note: noteDraft,
                            });
                          }}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <input
                            type="text"
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            placeholder="Watchlist note (max 500 chars)"
                            aria-label={`Edit note for ${item.ticker}`}
                            className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs bg-bg border border-border rounded"
                          />
                          <button
                            type="submit"
                            disabled={watchlistNoteMutation.isPending}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded border border-border bg-accent-solid text-white"
                          >
                            <Save className="h-3 w-3" />
                            <span>Save</span>
                          </button>
                        </form>
                      ) : item.note ? (
                        <div className="p-2 rounded bg-bg border border-border text-text-muted">
                          {item.note}
                        </div>
                      ) : (
                        <div className="text-[11px] text-text-muted italic">No inline note yet.</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Per-User Analyst Notes Notebook */}
          <section className="p-5 rounded border border-border bg-surface space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <NotebookPen className="h-4 w-4 text-accent" />
                <h2 className="font-serif text-lg font-semibold">Analyst Research Notes</h2>
              </div>
              {!user && (
                <Link href="/login" className="text-xs text-accent hover:underline font-medium">
                  Sign in for private per-user notes
                </Link>
              )}
            </div>

            {!user ? (
              <div className="text-xs text-text-muted space-y-2">
                <p>
                  Sign in or register an account to maintain private multi-paragraph company research notes and saved screens tied to your user profile.
                </p>
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-border bg-accent-solid text-white"
                >
                  <span>Go to Sign In</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (noteTitle.trim() && noteContent.trim()) {
                      createNoteMutation.mutate();
                    }
                  }}
                  className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs"
                >
                  <input
                    type="text"
                    value={noteTicker}
                    onChange={(e) => setNoteTicker(e.target.value)}
                    placeholder="Ticker"
                    aria-label="Analyst note ticker"
                    className="px-2.5 py-1.5 font-mono bg-bg border border-border rounded"
                    required
                  />
                  <input
                    type="text"
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="Note heading"
                    aria-label="Analyst note heading"
                    className="sm:col-span-3 px-2.5 py-1.5 bg-bg border border-border rounded"
                    required
                  />
                  <textarea
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder="Write grounded observations from filings or earnings calls..."
                    aria-label="Analyst note body"
                    rows={3}
                    className="sm:col-span-4 px-2.5 py-1.5 bg-bg border border-border rounded"
                    required
                  />
                  <div className="sm:col-span-4 flex items-center justify-end">
                    <button
                      type="submit"
                      disabled={createNoteMutation.isPending}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium rounded border border-border bg-accent-solid text-white disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{createNoteMutation.isPending ? "Saving..." : "Save Research Note"}</span>
                    </button>
                  </div>
                </form>

                {createNoteMutation.isError && (
                  <DataStateError error={createNoteMutation.error} />
                )}

                {notesQuery.isLoading ? (
                  <div className="h-20 rounded bg-surface-elevated animate-pulse" />
                ) : notesQuery.isError ? (
                  <DataStateError error={notesQuery.error} onRetry={() => notesQuery.refetch()} />
                ) : (notesQuery.data ?? []).length === 0 ? (
                  <div className="text-xs text-text-muted">No private research notes saved yet.</div>
                ) : (
                  <div className="space-y-2.5">
                    {(notesQuery.data ?? []).map((n) => (
                      <article
                        key={n.id}
                        className="p-3 rounded border border-border bg-bg space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-accent">{n.ticker}</span>
                            <span className="font-semibold text-text">{n.title}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => deleteNoteMutation.mutate(n.id)}
                            aria-label={`Delete note ${n.title}`}
                            className="p-1 text-text-muted hover:text-loss"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <p className="text-text-muted whitespace-pre-wrap leading-relaxed">
                          {n.content}
                        </p>
                        <div className="text-[10px] font-mono text-text-muted">
                          Updated {formatIsoShort(n.updated_at)}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Price, Earnings & SEC Filing Alerts Engine */}
          <section id="alerts" className="p-5 rounded border border-border bg-surface space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-accent" />
                <h2 className="font-serif text-lg font-semibold">Alerts Engine</h2>
              </div>
              <span className="font-mono text-[11px] text-text-muted">
                Background scheduler runs every 60s | Live provider evaluation
              </span>
            </div>

            {!user ? (
              <div className="text-xs text-text-muted space-y-2">
                <p>
                  Sign in to configure price threshold, upcoming earnings date, and new SEC filing alerts delivered via the in-app bell and configured SMTP email.
                </p>
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-border bg-accent-solid text-white"
                >
                  <span>Sign In to Configure Alerts</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (alertTicker.trim()) createAlertMutation.mutate();
                  }}
                  className="grid grid-cols-1 sm:grid-cols-4 gap-2"
                >
                  <input
                    type="text"
                    value={alertTicker}
                    onChange={(e) => setAlertTicker(e.target.value)}
                    placeholder="US Ticker"
                    aria-label="Alert rule ticker"
                    className="px-2.5 py-1.5 font-mono bg-bg border border-border rounded"
                    required
                  />
                  <select
                    value={alertType}
                    onChange={(e) => setAlertType(e.target.value as AlertType)}
                    aria-label="Alert condition type"
                    className="sm:col-span-2 px-2.5 py-1.5 bg-bg border border-border rounded"
                  >
                    <option value="new_filing">New SEC Filing (10-K / 10-Q / 8-K)</option>
                    <option value="price_above">Price Above Threshold (USD)</option>
                    <option value="price_below">Price Below Threshold (USD)</option>
                    <option value="upcoming_earnings">Upcoming Earnings Date (30d)</option>
                  </select>
                  {(alertType === "price_above" || alertType === "price_below") && (
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={alertThreshold}
                      onChange={(e) => setAlertThreshold(e.target.value)}
                      placeholder="Price $"
                      aria-label="Alert price threshold"
                      className="px-2.5 py-1.5 font-mono bg-bg border border-border rounded"
                      required
                    />
                  )}
                  <div className="sm:col-span-4 flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex flex-wrap items-center gap-4 text-text-muted">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={alertInApp}
                          onChange={(e) => setAlertInApp(e.target.checked)}
                        />
                        <span>In-App Bell</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={alertEmail}
                          onChange={(e) => setAlertEmail(e.target.checked)}
                        />
                        <span>Email Delivery (SMTP if configured)</span>
                      </label>
                    </div>
                    <button
                      type="submit"
                      disabled={createAlertMutation.isPending}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium rounded border border-border bg-accent-solid text-white disabled:opacity-50"
                    >
                      <Bell className="h-3.5 w-3.5" />
                      <span>{createAlertMutation.isPending ? "Creating..." : "Create Alert Rule"}</span>
                    </button>
                  </div>
                </form>

                {createAlertMutation.isError && <DataStateError error={createAlertMutation.error} />}
                {evaluateAlertMutation.isError && <DataStateError error={evaluateAlertMutation.error} />}
                {evalMessage && (
                  <div className="p-2.5 rounded border border-accent/40 bg-accent/10 font-mono text-[11px] text-text">
                    {evalMessage}
                  </div>
                )}

                {alertsQuery.isLoading ? (
                  <div className="h-20 rounded bg-surface-elevated animate-pulse" />
                ) : alertsQuery.isError ? (
                  <DataStateError error={alertsQuery.error} onRetry={() => alertsQuery.refetch()} />
                ) : (alertsQuery.data ?? []).length === 0 ? (
                  <div className="text-text-muted">No alert rules configured yet.</div>
                ) : (
                  <div className="space-y-2">
                    {(alertsQuery.data ?? []).map((rule) => (
                      <div
                        key={rule.id}
                        data-testid={`alert-rule-${rule.id}`}
                        className="p-3 rounded border border-border bg-bg flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 font-mono">
                            <span className="font-semibold text-accent">{rule.ticker}</span>
                            <span className="text-text">{rule.alert_type}</span>
                            {rule.threshold_value !== null && (
                              <span className="text-text-muted">
                                @ ${rule.threshold_value.toFixed(2)}
                              </span>
                            )}
                            <span
                              className={`px-1.5 py-0.5 text-[10px] rounded border ${
                                rule.is_active
                                  ? "border-gain/40 text-gain bg-gain/10"
                                  : "border-border text-text-muted"
                              }`}
                            >
                              {rule.is_active ? "ACTIVE" : "PAUSED"}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-text-muted">
                            Channels: {rule.channel_in_app ? "In-App" : "Off"}{" "}
                            {rule.channel_email ? "+ Email" : ""} | Last eval:{" "}
                            {rule.last_evaluated_at ? formatIsoShort(rule.last_evaluated_at) : "never"}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => evaluateAlertMutation.mutate(rule.id)}
                            disabled={evaluateAlertMutation.isPending}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border border-border bg-surface hover:border-accent"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>Evaluate Now</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              toggleAlertMutation.mutate({ id: rule.id, is_active: !rule.is_active })
                            }
                            aria-label={rule.is_active ? "Pause alert rule" : "Resume alert rule"}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-border bg-surface hover:text-text"
                          >
                            {rule.is_active ? (
                              <>
                                <PauseCircle className="h-3 w-3" />
                                <span>Pause</span>
                              </>
                            ) : (
                              <>
                                <Play className="h-3 w-3" />
                                <span>Resume</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteAlertMutation.mutate(rule.id)}
                            aria-label={`Delete alert rule ${rule.id}`}
                            className="p-1 text-text-muted hover:text-loss"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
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
    </div>
  );
}
