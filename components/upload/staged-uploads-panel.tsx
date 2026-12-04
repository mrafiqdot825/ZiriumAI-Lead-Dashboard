"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  Eye,
  Play,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { apiFetch, queryKeys, useStagedUploads } from "@/lib/api/queries";
import { useToast } from "@/components/providers/toast-provider";
import type { DryRunBatchResponse, StagedUploadItem } from "@/lib/api/types";

const BATCH_SIZE = 200;

export function StagedUploadsPanel({ isAdmin }: { isAdmin: boolean }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data, isLoading } = useStagedUploads();
  const items = data?.items ?? [];
  const pendingCount = items.filter((i) => i.state === "pending").length;

  const [reviewing, setReviewing] = useState<StagedUploadItem | null>(null);
  const [previewRows, setPreviewRows] = useState<Array<Record<string, unknown>>>([]);
  const [loadingRows, setLoadingRows] = useState(false);
  const [dryRunRunning, setDryRunRunning] = useState(false);
  const [dryRunResult, setDryRunResult] = useState<DryRunBatchResponse | null>(null);
  const [committing, setCommitting] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function loadAllStagedRows(item: StagedUploadItem) {
    const all: Array<Record<string, unknown>> = [];
    for (let offset = 0; offset < item.rows_total; offset += BATCH_SIZE) {
      const res = await apiFetch<{ rows: Array<Record<string, unknown>> }>(
        `/api/v1/staged-uploads/${item.id}/rows?offset=${offset}&limit=${BATCH_SIZE}`,
        { cache: "no-store" },
      );
      all.push(...res.rows);
      if (res.rows.length < BATCH_SIZE) break;
    }
    return all;
  }

  async function openReview(item: StagedUploadItem) {
    setReviewing(item);
    setDryRunResult(null);
    setRejectReason("");
    setErrorMsg(null);
    setFeedback(null);
    setLoadingRows(true);
    try {
      const res = await apiFetch<{ rows: Array<Record<string, unknown>> }>(
        `/api/v1/staged-uploads/${item.id}/rows?offset=0&limit=10`,
        { cache: "no-store" },
      );
      setPreviewRows(res.rows);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to load staged rows.",
      );
    } finally {
      setLoadingRows(false);
    }
  }

  async function handleAdminDryRun() {
    if (!reviewing) return;
    setDryRunRunning(true);
    setErrorMsg(null);
    try {
      const allRows = await loadAllStagedRows(reviewing);
      const totals: DryRunBatchResponse = {
        added: 0,
        merged: 0,
        review: 0,
        replayed: 0,
        failed: 0,
        skipped_existing_email: 0,
        errors: [],
      };
      const maxCheck = Math.min(allRows.length, 2000);
      for (let i = 0; i < maxCheck; i += BATCH_SIZE) {
        const chunk = allRows.slice(i, i + BATCH_SIZE);
        const r = await apiFetch<DryRunBatchResponse>("/api/v1/imports/dry-run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rows: chunk }),
        });
        totals.added += r.added;
        totals.merged += r.merged;
        totals.review += r.review;
        totals.replayed += r.replayed;
        totals.failed += r.failed;
        totals.skipped_existing_email =
          (totals.skipped_existing_email ?? 0) + (r.skipped_existing_email ?? 0);
        if (totals.errors.length < 50 && Array.isArray(r.errors)) {
          totals.errors.push(...r.errors.slice(0, 50 - totals.errors.length));
        }
      }
      setDryRunResult(totals);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Dry-run failed.");
    } finally {
      setDryRunRunning(false);
    }
  }

  async function handleApproveAndCommit() {
    if (!reviewing) return;
    setCommitting(true);
    setErrorMsg(null);
    try {
      const allRows = await loadAllStagedRows(reviewing);
      const started = await apiFetch<{ batch_id: number }>("/api/v1/imports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source_list_name: reviewing.source_list_name,
          mapping_id: reviewing.mapping_id,
          file_name: reviewing.file_name,
          file_sha256: reviewing.file_sha256,
          sheet_name: reviewing.sheet_name,
          mode: reviewing.mode,
        }),
      });

      let added = 0;
      let merged = 0;
      let skippedExistingEmail = 0;
      for (let i = 0; i < allRows.length; i += BATCH_SIZE) {
        const chunk = allRows.slice(i, i + BATCH_SIZE);
        const res = await apiFetch<{
          added: number;
          merged: number;
          skipped_existing_email?: number;
        }>(
          `/api/v1/imports/${started.batch_id}/batches`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rows: chunk }),
          },
        );
        added += res.added;
        merged += res.merged;
        skippedExistingEmail += res.skipped_existing_email ?? 0;
      }

      await apiFetch(`/api/v1/imports/${started.batch_id}/finish`, {
        method: "POST",
      });

      await apiFetch(`/api/v1/staged-uploads/${reviewing.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: "approved",
          import_batch_id: started.batch_id,
        }),
      });

      const skippedNote =
        skippedExistingEmail > 0
          ? `, ${skippedExistingEmail} skipped (existing email)`
          : "";
      const msg = `Approved & committed "${reviewing.file_name}" as Import #${started.batch_id} (${added} added, ${merged} merged${skippedNote}).`;
      setFeedback(msg);
      toast.success(msg, { title: "Upload approved" });
      setReviewing(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["staged-uploads"] }),
        queryClient.invalidateQueries({ queryKey: ["imports", "history"] }),
        queryClient.invalidateQueries({ queryKey: ["leads"] }),
        queryClient.invalidateQueries({ queryKey: ["accounts"] }),
        queryClient.invalidateQueries({ queryKey: ["linkedin-profiles"] }),
        queryClient.invalidateQueries({ queryKey: ["linkedin-profile"] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts }),
        queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap }),
      ]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to approve and commit upload.",
      );
    } finally {
      setCommitting(false);
    }
  }

  async function handleReject() {
    if (!reviewing) return;
    setRejecting(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/v1/staged-uploads/${reviewing.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: "rejected",
          reject_reason: rejectReason.trim() || null,
        }),
      });
      const msg = `Rejected staged upload "${reviewing.file_name}".`;
      setFeedback(msg);
      toast.warning(msg, { title: "Upload rejected" });
      setReviewing(null);
      await queryClient.invalidateQueries({ queryKey: ["staged-uploads"] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to reject upload.");
    } finally {
      setRejecting(false);
    }
  }

  if (isLoading && items.length === 0) return null;
  if (!isAdmin && items.length === 0) return null;

  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-amber-500" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-foreground">
            {isAdmin ? "Pending Upload Approvals" : "My Submitted Uploads"}
          </h2>
          {pendingCount > 0 ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
              {pendingCount} pending
            </span>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          {feedback}
        </div>
      ) : null}

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          {errorMsg}
        </div>
      ) : null}

      {items.length === 0 ? (
        <p className="text-xs text-[var(--text-secondary)]">
          No pending uploads submitted by team members yet.
        </p>
      ) : (
        <div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="font-semibold text-foreground">
                  {item.file_name}
                  {item.sheet_name ? ` (${item.sheet_name})` : ""} ·{" "}
                  <span className="font-normal text-[var(--text-secondary)]">
                    {item.rows_total} rows
                  </span>
                </p>
                <p className="text-[var(--text-secondary)]">
                  List: <strong>{item.source_list_name}</strong> · Submitted by{" "}
                  <strong>{item.submitter_name}</strong>
                  {item.reject_reason ? ` · Reason: ${item.reject_reason}` : ""}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 font-semibold capitalize ${
                    item.state === "pending"
                      ? "bg-amber-100 text-amber-900"
                      : item.state === "approved"
                        ? "bg-emerald-100 text-emerald-900"
                        : "bg-red-100 text-red-800"
                  }`}
                >
                  {item.state}
                </span>

                {isAdmin && item.state === "pending" ? (
                  <button
                    type="button"
                    onClick={() => void openReview(item)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand-cyan px-3 text-xs font-semibold text-white hover:bg-brand-cyan-deep"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    Review &amp; Dry-Run
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Admin Review / Dry-Run / Commit Modal */}
      {reviewing ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Review staged upload"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-[var(--surface)] p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div>
                <h3 className="text-base font-semibold text-foreground">
                  Review Staged Upload #{reviewing.id} — {reviewing.file_name}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Submitted by {reviewing.submitter_name} · {reviewing.rows_total} rows · Target list: {reviewing.source_list_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewing(null)}
                aria-label="Close review"
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {loadingRows ? (
              <div className="h-32 animate-pulse rounded-lg bg-[var(--surface-secondary)]" />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2">Company</th>
                      <th className="px-3 py-2">Country</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {previewRows.map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-1.5 font-medium">
                          {String(row.full_name ?? row.display_name ?? "—")}
                        </td>
                        <td className="px-3 py-1.5 text-[var(--text-secondary)]">
                          {String(row.company_name ?? "—")}
                        </td>
                        <td className="px-3 py-1.5 text-[var(--text-secondary)]">
                          {String(row.country_iso2 ?? row.country_raw ?? "—")}
                        </td>
                        <td className="px-3 py-1.5 text-[var(--text-secondary)]">
                          {String(row.status ?? row.status_raw ?? "—")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {dryRunResult ? (
              <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-950 space-y-1.5">
                <p className="font-semibold">Dry-Run Summary (nothing saved):</p>
                <div className="flex flex-wrap gap-4 tabular-nums">
                  <span>New: <strong>{dryRunResult.added}</strong></span>
                  <span>Merged: <strong>{dryRunResult.merged}</strong></span>
                  <span>Needs Review: <strong>{dryRunResult.review}</strong></span>
                  <span>Failed: <strong>{dryRunResult.failed}</strong></span>
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={dryRunRunning || committing || rejecting}
                  onClick={() => void handleAdminDryRun()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-brand-cyan bg-[var(--surface)] px-3.5 text-xs font-semibold text-brand-cyan-deep hover:bg-brand-cyan/10 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {dryRunRunning ? "Running Dry-Run…" : "1. Run Dry-Run"}
                </button>
                <button
                  type="button"
                  disabled={committing || dryRunRunning || rejecting}
                  onClick={() => void handleApproveAndCommit()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {committing ? (
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {committing
                    ? "Committing…"
                    : `2. Approve & Commit ${reviewing.rows_total} Rows`}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Optional reject reason…"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  className="h-9 w-48 rounded-lg border border-[var(--border)] px-2.5 text-xs"
                />
                <button
                  type="button"
                  disabled={rejecting || committing}
                  onClick={() => void handleReject()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-[var(--surface)] px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Reject
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
