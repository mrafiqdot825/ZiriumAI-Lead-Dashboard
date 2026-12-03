"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  RefreshCw,
  Save,
  SkipForward,
  Sparkles,
} from "lucide-react";
import {
  useBootstrap,
  useDraftAction,
  useDrafts,
  useGenerateDrafts,
  usePatchDraft,
} from "@/lib/api/queries";
import type { DraftQueueItem } from "@/lib/api/types";
import { ALLOWED_CHANNELS } from "@/lib/leads/filters";

function DraftCard({
  draft,
  canWrite,
  statuses,
}: {
  draft: DraftQueueItem;
  canWrite: boolean;
  statuses: Array<{ id: number; code: string; label: string }>;
}) {
  const patchDraft = usePatchDraft();
  const draftAction = useDraftAction();

  const [body, setBody] = useState(draft.body);
  const [copied, setCopied] = useState(false);
  const [statusAfterSend, setStatusAfterSend] = useState<string>(
    draft.status_after_send_id ? String(draft.status_after_send_id) : "",
  );
  const [nextFollowUp, setNextFollowUp] = useState("");
  const [error, setError] = useState<string | null>(null);

  const isDirty = body !== draft.body;
  const charCount = body.length;
  const overLimit = draft.max_len !== null && charCount > draft.max_len;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not access clipboard. Select the text and copy manually.");
    }
  }

  async function handleSave() {
    setError(null);
    try {
      await patchDraft.mutateAsync({ id: draft.id, body });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save draft.");
    }
  }

  async function handleAction(action: "ready" | "skip" | "sent") {
    setError(null);
    try {
      if (isDirty && action !== "skip") {
        await patchDraft.mutateAsync({ id: draft.id, body });
      }
      await draftAction.mutateAsync({
        id: draft.id,
        action,
        status_id: statusAfterSend ? Number(statusAfterSend) : null,
        next_follow_up_on: nextFollowUp || null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : `Action "${action}" failed.`);
    }
  }

  return (
    <article
      className={
        overLimit
          ? "rounded-xl border border-red-300 bg-white p-4 shadow-xs space-y-3"
          : "rounded-xl border border-[var(--border)] bg-white p-4 shadow-xs space-y-3"
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/leads/${draft.lead_id}`}
              className="text-sm font-semibold text-brand-cyan-deep hover:underline"
            >
              {draft.lead_display_name}
            </Link>
            {draft.company_name ? (
              <span className="text-xs text-[var(--text-secondary)]">· {draft.company_name}</span>
            ) : null}
            <span className="rounded-full bg-[var(--surface-secondary)] px-2.5 py-0.5 text-xs font-medium capitalize text-foreground">
              {draft.channel}
            </span>
            {draft.account_name ? (
              <span className="rounded-full bg-brand-cyan/10 px-2.5 py-0.5 text-xs font-medium text-brand-cyan-deep">
                {draft.account_name}
              </span>
            ) : null}
            <span
              className={
                draft.state === "ready"
                  ? "rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700"
                  : "rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800"
              }
            >
              {draft.state}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Due {draft.due_on}
            {draft.rule_name ? ` · Rule: ${draft.rule_name}` : ""}
            {draft.template_name ? ` · Template: ${draft.template_name}` : ""}
          </p>
        </div>

        <div
          className={
            overLimit
              ? "inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold tabular-nums text-red-800"
              : "rounded-full bg-[var(--surface-secondary)] px-2.5 py-1 text-xs font-medium tabular-nums text-foreground"
          }
        >
          {overLimit ? <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> : null}
          {draft.max_len !== null ? `${charCount} / ${draft.max_len} chars` : `${charCount} chars`}
        </div>
      </div>

      <textarea
        rows={3}
        value={body}
        readOnly={!canWrite || draft.state === "sent" || draft.state === "skipped"}
        onChange={(e) => setBody(e.target.value)}
        className={
          overLimit
            ? "w-full rounded-lg border border-red-300 bg-red-50/30 p-3 text-sm text-foreground focus:border-red-500 focus:outline-none"
            : "w-full rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)]/30 p-3 text-sm text-foreground focus:border-brand-cyan focus:bg-white focus:outline-none"
        }
      />

      {error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3 font-semibold text-foreground transition hover:bg-[var(--surface-secondary)]"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              Copied!
            </>
          ) : (
            <>
              <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy Text
            </>
          )}
        </button>

        {canWrite && (draft.state === "draft" || draft.state === "ready") ? (
          <>
            {isDirty ? (
              <button
                type="button"
                disabled={patchDraft.isPending}
                onClick={() => void handleSave()}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-brand-cyan/40 bg-brand-cyan/10 px-3 font-semibold text-brand-cyan-deep hover:bg-brand-cyan/20 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                Save Edit
              </button>
            ) : null}

            {draft.state === "draft" ? (
              <button
                type="button"
                disabled={overLimit || draftAction.isPending}
                onClick={() => void handleAction("ready")}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-300 bg-emerald-50 px-3 font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Mark Ready
              </button>
            ) : null}

            <button
              type="button"
              disabled={draftAction.isPending}
              onClick={() => void handleAction("skip")}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3 font-medium text-[var(--text-secondary)] hover:bg-slate-50 hover:text-foreground disabled:opacity-50"
            >
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
              Skip
            </button>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <select
                aria-label="Status after sending"
                value={statusAfterSend}
                onChange={(e) => setStatusAfterSend(e.target.value)}
                className="h-8 rounded-lg border border-[var(--border)] bg-white px-2.5 text-xs text-foreground"
              >
                <option value="">Status after send…</option>
                {statuses.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>

              <input
                type="date"
                aria-label="Next follow-up date"
                value={nextFollowUp}
                onChange={(e) => setNextFollowUp(e.target.value)}
                className="h-8 rounded-lg border border-[var(--border)] bg-white px-2 text-xs text-foreground"
              />

              <button
                type="button"
                disabled={overLimit || draftAction.isPending}
                onClick={() => void handleAction("sent")}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-cyan px-3.5 font-semibold text-white transition hover:bg-brand-cyan-deep disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                I sent it
              </button>
            </div>
          </>
        ) : null}
      </div>
    </article>
  );
}

export function DraftQueueView() {
  const { data: bootstrap } = useBootstrap();
  const canWrite = bootstrap?.user.role !== "marketing";

  const [stateFilter, setStateFilter] = useState("open");
  const [channelFilter, setChannelFilter] = useState("");
  const [accountFilter, setAccountFilter] = useState<string>("");
  const [genSummary, setGenSummary] = useState<string | null>(null);

  const { data, isLoading, error, refetch } = useDrafts({
    state: stateFilter,
    channel: channelFilter || undefined,
    account: accountFilter ? Number(accountFilter) : undefined,
  });
  const generateDrafts = useGenerateDrafts();

  const statuses = bootstrap?.statuses ?? [];
  const accounts = bootstrap?.accounts ?? [];

  async function handleGenerate() {
    setGenSummary(null);
    const res = await generateDrafts.mutateAsync();
    setGenSummary(
      `Generated ${res.created} new draft(s) · ${res.skipped_existing} already open · ${res.skipped_do_not_contact} excluded (DNC/parked) · ${res.skipped_cap_reached} paused by account cap.`,
    );
  }

  return (
    <div className="w-full space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Draft Queue</h1>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            Deterministic rule-based drafts (zero AI). Copy the text, send it manually, then click &ldquo;I sent it&rdquo;.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void refetch()}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3.5 text-xs font-semibold text-foreground shadow-xs hover:bg-[var(--surface-secondary)]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>

          {canWrite ? (
            <button
              type="button"
              disabled={generateDrafts.isPending}
              onClick={() => void handleGenerate()}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white shadow-xs hover:bg-brand-cyan-deep disabled:opacity-60"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {generateDrafts.isPending ? "Generating…" : "Generate Due Drafts"}
            </button>
          ) : null}
        </div>
      </div>

      {genSummary ? (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800">
          {genSummary}
        </p>
      ) : null}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-white p-3 text-xs shadow-xs">
        <select
          aria-label="Draft state"
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          className="h-8 rounded-lg border border-[var(--border)] bg-white px-2.5 text-foreground"
        >
          <option value="open">Open (Draft + Ready)</option>
          <option value="draft">Draft only</option>
          <option value="ready">Ready only</option>
          <option value="sent">Sent history</option>
          <option value="skipped">Skipped</option>
        </select>

        <select
          aria-label="Channel filter"
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value)}
          className="h-8 rounded-lg border border-[var(--border)] bg-white px-2.5 capitalize text-foreground"
        >
          <option value="">All channels</option>
          {ALLOWED_CHANNELS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          aria-label="Account filter"
          value={accountFilter}
          onChange={(e) => setAccountFilter(e.target.value)}
          className="h-8 rounded-lg border border-[var(--border)] bg-white px-2.5 text-foreground"
        >
          <option value="">All accounts</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.platform})
            </option>
          ))}
        </select>
      </div>

      {error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-white p-5 text-sm text-red-700">
          {error.message}
        </div>
      ) : isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-40 animate-pulse rounded-xl bg-white" />
          ))}
        </div>
      ) : data && data.items.length > 0 ? (
        <div className="space-y-3">
          {data.items.map((draft) => (
            <DraftCard
              key={draft.id}
              draft={draft}
              canWrite={canWrite}
              statuses={statuses}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[var(--border)] bg-white p-8 text-center text-sm text-[var(--text-secondary)]">
          No drafts in this view. Configure templates and rules, then click &ldquo;Generate Due Drafts&rdquo;.
        </div>
      )}
    </div>
  );
}
