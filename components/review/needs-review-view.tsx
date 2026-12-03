"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  GitMerge,
  UserCheck,
  UserX,
  Users,
  X,
} from "lucide-react";
import {
  apiFetch,
  queryKeys,
  useBootstrap,
  useDuplicateCandidates,
  useDuplicateDetail,
  useLeads,
  useMarkDuplicateNotSame,
  useMergeDuplicate,
} from "@/lib/api/queries";
import type { LeadDetailResponse } from "@/lib/api/types";
import { useToast } from "@/components/providers/toast-provider";

type ReviewTab = "duplicates" | "flagged";

function LeadCompareCard({
  title,
  lead,
  canWrite,
  merging,
  onKeep,
}: {
  title: string;
  lead: LeadDetailResponse;
  canWrite: boolean;
  merging: boolean;
  onKeep: () => void;
}) {
  return (
    <div className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface-secondary)]/40 p-4 space-y-3">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            {title} · #{lead.id}
          </span>
          <Link
            href={`/leads/${lead.id}`}
            className="text-xs font-medium text-brand-cyan-deep hover:underline"
          >
            Open full profile
          </Link>
        </div>

        <h3 className="text-base font-semibold text-foreground">
          {lead.display_name}
        </h3>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
          <div>
            <dt className="text-[var(--text-secondary)]">Company</dt>
            <dd className="font-medium text-foreground">
              {lead.company?.name ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--text-secondary)]">Title</dt>
            <dd className="font-medium text-foreground">
              {lead.job_title ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--text-secondary)]">Country</dt>
            <dd className="font-medium text-foreground">
              {lead.country_iso2 ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--text-secondary)]">Status</dt>
            <dd className="font-medium text-foreground">
              {lead.overall_status?.label ?? "Not contacted"}
            </dd>
          </div>
          <div className="col-span-2">
            <dt className="text-[var(--text-secondary)]">Contacts</dt>
            <dd className="mt-0.5 space-y-0.5 text-foreground">
              {lead.contacts.length > 0 ? (
                lead.contacts.map((c) => (
                  <div key={c.id} className="truncate">
                    <span className="capitalize text-[var(--text-secondary)]">
                      {c.kind}:
                    </span>{" "}
                    {c.value_raw}
                  </div>
                ))
              ) : (
                <span>—</span>
              )}
            </dd>
          </div>
          <div className="col-span-2">
            <dt className="text-[var(--text-secondary)]">Channels</dt>
            <dd className="mt-0.5 flex flex-wrap gap-1.5">
              {lead.channels.length > 0 ? (
                lead.channels.map((ch) => (
                  <span
                    key={ch.channel}
                    className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px]"
                  >
                    {ch.channel}: {ch.status_label ?? ch.status_raw ?? "unset"}
                  </span>
                ))
              ) : (
                <span>—</span>
              )}
            </dd>
          </div>
          {lead.notes ? (
            <div className="col-span-2">
              <dt className="text-[var(--text-secondary)]">Notes</dt>
              <dd className="mt-0.5 whitespace-pre-wrap text-foreground">
                {lead.notes}
              </dd>
            </div>
          ) : null}
        </dl>
      </div>

      {canWrite ? (
        <button
          type="button"
          disabled={merging}
          onClick={onKeep}
          className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-brand-cyan px-3 text-xs font-semibold text-white transition hover:bg-brand-cyan-deep disabled:opacity-50"
        >
          <GitMerge className="h-4 w-4 shrink-0" aria-hidden="true" />
          Keep #{lead.id} &amp; Merge
        </button>
      ) : null}
    </div>
  );
}

export function NeedsReviewView() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: bootstrap } = useBootstrap();
  const canWrite = bootstrap?.user.role !== "marketing";

  const [tab, setTab] = useState<ReviewTab>("duplicates");
  const [selectedPairId, setSelectedPairId] = useState<number | null>(null);
  const [enrichmentOnly, setEnrichmentOnly] = useState(false);
  const [clearingId, setClearingId] = useState<number | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const duplicatesQuery = useDuplicateCandidates({ state: "open" });
  const detailQuery = useDuplicateDetail(selectedPairId);
  const mergeMutation = useMergeDuplicate();
  const notSameMutation = useMarkDuplicateNotSame();

  const flaggedLeadsQuery = useLeads({
    needs_review: true,
    sort: "-id",
    limit: 50,
  });

  const duplicateItems = duplicatesQuery.data?.items ?? [];
  const rawFlagged = flaggedLeadsQuery.data?.items ?? [];
  const flaggedItems = enrichmentOnly
    ? rawFlagged.filter(
        (l) => !l.display_name || l.display_name.includes("@") || l.display_name.startsWith("Lead #"),
      )
    : rawFlagged;

  async function handleMerge(candidateId: number, keepId: number) {
    setErrorMsg(null);
    setBanner(null);
    try {
      await mergeMutation.mutateAsync({ candidateId, keep_id: keepId });
      setSelectedPairId(null);
      const msg = `Merged duplicate pair into Lead #${keepId}.`;
      setBanner(msg);
      toast.success(msg, { title: "Duplicates merged" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to merge pair.";
      setErrorMsg(msg);
      toast.error(msg);
    }
  }

  async function handleNotSame(candidateId: number) {
    setErrorMsg(null);
    setBanner(null);
    try {
      await notSameMutation.mutateAsync({ candidateId });
      if (selectedPairId === candidateId) setSelectedPairId(null);
      const msg = "Marked pair as different people.";
      setBanner(msg);
      toast.info(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to dismiss pair.";
      setErrorMsg(msg);
      toast.error(msg);
    }
  }

  async function handleClearReviewFlag(leadId: number, version: number) {
    setClearingId(leadId);
    setErrorMsg(null);
    setBanner(null);
    try {
      await apiFetch(`/api/v1/leads/${leadId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "If-Match": String(version),
        },
        body: JSON.stringify({ needs_review: false }),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["leads"] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts }),
      ]);
      const msg = `Cleared review flag on Lead #${leadId}.`;
      setBanner(msg);
      toast.success(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to clear flag.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setClearingId(null);
    }
  }

  return (
    <div className="w-full space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
            <AlertTriangle className="h-6 w-6 text-amber-500" aria-hidden="true" />
            Possible Duplicates
          </h1>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            Resolve possible duplicate pairs and clear upload-flagged or incomplete leads.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab("duplicates")}
            className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition ${
              tab === "duplicates"
                ? "bg-brand-cyan text-white shadow-xs"
                : "border border-[var(--border)] bg-[var(--surface)] text-foreground hover:bg-[var(--surface-secondary)]"
            }`}
          >
            <GitMerge className="h-4 w-4" aria-hidden="true" />
            Possible Duplicates
            <span className="rounded-full bg-black/15 px-2 py-0.5 text-xs font-semibold">
              {duplicateItems.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab("flagged")}
            className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition ${
              tab === "flagged"
                ? "bg-brand-cyan text-white shadow-xs"
                : "border border-[var(--border)] bg-[var(--surface)] text-foreground hover:bg-[var(--surface-secondary)]"
            }`}
          >
            <Users className="h-4 w-4" aria-hidden="true" />
            Flagged &amp; Enrichment
            <span className="rounded-full bg-black/15 px-2 py-0.5 text-xs font-semibold">
              {rawFlagged.length}
            </span>
          </button>
        </div>
      </div>

      {banner ? (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Dismiss message"
            className="text-emerald-700 hover:text-emerald-950"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800"
        >
          {errorMsg}
        </div>
      ) : null}

      {tab === "duplicates" ? (
        duplicatesQuery.isLoading ? (
          <div className="h-44 animate-pulse rounded-xl bg-[var(--surface)]" />
        ) : duplicateItems.length === 0 ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
            <CheckCircle2
              className="mx-auto h-8 w-8 text-emerald-500"
              aria-hidden="true"
            />
            <p className="mt-2 text-sm font-medium text-foreground">
              No open duplicate pairs to review.
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Potential duplicates detected during uploads will appear here for side-by-side resolution.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {duplicateItems.map((pair) => (
              <div
                key={pair.id}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-900">
                      {pair.reason}
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      Pair #{pair.id}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedPairId(pair.id)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-foreground hover:bg-[var(--surface-secondary)]"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Compare Side-by-Side
                    </button>
                    {canWrite ? (
                      <button
                        type="button"
                        disabled={notSameMutation.isPending}
                        onClick={() => void handleNotSame(pair.id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-foreground hover:bg-[var(--surface-secondary)] disabled:opacity-50"
                      >
                        <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                        Not the Same
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  {[pair.lead_a, pair.lead_b].map((side, idx) => (
                    <div
                      key={side.id}
                      className="flex items-start justify-between gap-3 rounded-lg bg-[var(--surface-secondary)]/50 p-3"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/leads/${side.id}`}
                          className="text-sm font-semibold text-brand-cyan-deep hover:underline"
                        >
                          {side.display_name}
                        </Link>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {side.company_name ?? "No company"}
                          {side.country_iso2 ? ` · ${side.country_iso2}` : ""}
                          {side.overall_status_label
                            ? ` · ${side.overall_status_label}`
                            : ""}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                          {side.primary_email ?? side.primary_phone ?? "No primary contact"}
                        </p>
                      </div>
                      {canWrite ? (
                        <button
                          type="button"
                          disabled={mergeMutation.isPending}
                          onClick={() => void handleMerge(pair.id, side.id)}
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-cyan px-2.5 text-xs font-semibold text-white hover:bg-brand-cyan-deep disabled:opacity-50"
                        >
                          <GitMerge className="h-3.5 w-3.5" aria-hidden="true" />
                          Keep {idx === 0 ? "Left" : "Right"}
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
            <label className="inline-flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={enrichmentOnly}
                onChange={(e) => setEnrichmentOnly(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--border)] accent-brand-cyan"
              />
              Show enrichment queue only (missing / email-only names)
            </label>
            <span className="text-xs text-[var(--text-secondary)]">
              Showing {flaggedItems.length} lead{flaggedItems.length === 1 ? "" : "s"}
            </span>
          </div>

          {flaggedLeadsQuery.isLoading ? (
            <div className="h-44 animate-pulse rounded-xl bg-[var(--surface)]" />
          ) : flaggedItems.length === 0 ? (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
              <CheckCircle2
                className="mx-auto h-8 w-8 text-emerald-500"
                aria-hidden="true"
              />
              <p className="mt-2 text-sm font-medium text-foreground">
                No leads currently flagged for review.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--border)] bg-[var(--surface-secondary)] text-xs uppercase text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-2.5">Lead</th>
                    <th className="px-4 py-2.5">Company</th>
                    <th className="px-4 py-2.5">Contact</th>
                    <th className="px-4 py-2.5">Flags</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {flaggedItems.map((lead) => (
                    <tr key={lead.id} className="hover:bg-[var(--surface-secondary)]/40">
                      <td className="px-4 py-3">
                        <Link
                          href={`/leads/${lead.id}`}
                          className="font-semibold text-brand-cyan-deep hover:underline"
                        >
                          {lead.display_name}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                        {lead.company_name ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                        {lead.primary_email ?? lead.primary_phone ?? "—"}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {(lead.flags ?? []).length > 0 ? (
                            lead.flags.map((f) => (
                              <span
                                key={f}
                                className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900"
                              >
                                {f}
                              </span>
                            ))
                          ) : (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">
                              needs_review
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            href={`/leads/${lead.id}`}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-foreground hover:bg-[var(--surface-secondary)]"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            Inspect
                          </Link>
                          {canWrite ? (
                            <button
                              type="button"
                              disabled={clearingId === lead.id}
                              onClick={() =>
                                void handleClearReviewFlag(lead.id, lead.version)
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              Clear Flag
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Side-by-side comparison modal */}
      {selectedPairId !== null ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Compare duplicate leads"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-[var(--surface)] p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div>
                <h2 className="text-lg font-semibold text-foreground">
                  Side-by-Side Comparison
                </h2>
                {detailQuery.data ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Reason: {detailQuery.data.reason}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setSelectedPairId(null)}
                aria-label="Close comparison"
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {detailQuery.isLoading ? (
              <div className="h-48 animate-pulse rounded-xl bg-[var(--surface-secondary)]" />
            ) : detailQuery.data ? (
              <>
                <div className="grid gap-4 md:grid-cols-2">
                  <LeadCompareCard
                    title="Lead A"
                    lead={detailQuery.data.lead_a}
                    canWrite={canWrite}
                    merging={mergeMutation.isPending}
                    onKeep={() =>
                      void handleMerge(
                        detailQuery.data.id,
                        detailQuery.data.lead_a.id,
                      )
                    }
                  />
                  <LeadCompareCard
                    title="Lead B"
                    lead={detailQuery.data.lead_b}
                    canWrite={canWrite}
                    merging={mergeMutation.isPending}
                    onKeep={() =>
                      void handleMerge(
                        detailQuery.data.id,
                        detailQuery.data.lead_b.id,
                      )
                    }
                  />
                </div>
                {canWrite ? (
                  <div className="flex justify-end border-t border-[var(--border)] pt-3">
                    <button
                      type="button"
                      disabled={notSameMutation.isPending}
                      onClick={() => void handleNotSame(detailQuery.data.id)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs font-medium text-foreground hover:bg-[var(--surface-secondary)] disabled:opacity-50"
                    >
                      <UserX className="h-4 w-4" aria-hidden="true" />
                      Mark as Different People
                    </button>
                  </div>
                ) : null}
              </>
            ) : (
              <p className="text-sm text-red-700">
                Could not load duplicate details.
              </p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
