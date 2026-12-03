"use client";

import { useMemo, useState, type ChangeEvent, type DragEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Play,
  RotateCcw,
  Upload,
} from "lucide-react";
import { StagedUploadsPanel } from "@/components/upload/staged-uploads-panel";
import { useToast } from "@/components/providers/toast-provider";
import {
  apiFetch,
  queryKeys,
  useBootstrap,
  useImportHistory,
  useMappings,
  useUndoImport,
} from "@/lib/api/queries";
import type { DryRunBatchResponse } from "@/lib/api/types";
import {
  autoMapColumns,
  CANONICAL_STATUSES,
  detectHeaderRow,
  findMatchingSavedMapping,
  TARGET_FIELDS,
  transformSheetToLeads,
  type ColumnAssignment,
  type TargetFieldKey,
} from "@/lib/import-client/mapper";
import {
  extractLeadEmailsClient,
  fetchExistingEmailsForLeads,
  partitionLeadsByEmail,
} from "@/lib/import-client/check-emails";
import { parseUploadedFile, type ParsedWorkbook } from "@/lib/import-client/parse-file";

const BATCH_SIZE = 200;
const DRY_RUN_MAX_ROWS = 2000;
const TEMPLATE_CSV =
  "Full Name,Company,Job Title,Email,Phone,LinkedIn URL,Country,Status,Account,Date Contacted,Notes\r\n" +
  "Ali Khan,Acme Corp,CEO,ali@acme.com,+923001234567,https://www.linkedin.com/in/alikhan,Pakistan,Connection Request,Wahaj,2026-11-30,Sample row\r\n";

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  async function loop() {
    while (nextIdx < items.length) {
      const current = nextIdx;
      nextIdx += 1;
      results[current] = await worker(items[current], current);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => loop());
  await Promise.all(workers);
  return results;
}

export function UploadWizard() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: bootstrap } = useBootstrap();
  const { data: mappingsData } = useMappings();
  const { data: historyData, isLoading: historyLoading } = useImportHistory();
  const undoMutation = useUndoImport();

  const isAdmin = bootstrap?.user.role === "admin";
  const savedMappings = useMemo(() => mappingsData?.items ?? [], [mappingsData?.items]);

  // File & workbook state
  const [workbook, setWorkbook] = useState<ParsedWorkbook | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Selected sheet & Stage 1 configuration
  const [selectedSheetIndex, setSelectedSheetIndex] = useState(0);
  const [sourceListName, setSourceListName] = useState("");
  const [mode, setMode] = useState<"daily" | "initial">("daily");
  const [headerRow, setHeaderRow] = useState<number | null>(1);
  const [assignments, setAssignments] = useState<ColumnAssignment[]>([]);
  const [matchedMappingId, setMatchedMappingId] = useState<string | null>(null);
  const [useDateBanners, setUseDateBanners] = useState(true);
  const [statusOverrides, setStatusOverrides] = useState<Record<string, string>>({});
  const [countryOverrides, setCountryOverrides] = useState<Record<string, string>>({});

  // Dry-run & Commit state
  const [dryRunRunning, setDryRunRunning] = useState(false);
  const [dryRunSummary, setDryRunSummary] = useState<DryRunBatchResponse | null>(null);
  const [committing, setCommitting] = useState(false);
  const [commitProgress, setCommitProgress] = useState<{
    sentBatches: number;
    totalBatches: number;
    added: number;
    merged: number;
    review: number;
    replayed: number;
    failed: number;
    skippedExistingEmail: number;
    batchId: number | null;
    done: boolean;
  } | null>(null);
  const [showSkippedEmails, setShowSkippedEmails] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [undoFeedback, setUndoFeedback] = useState<string | null>(null);
  const [confirmUndoBatchId, setConfirmUndoBatchId] = useState<number | null>(null);

  const activeSheet = workbook?.sheets[selectedSheetIndex] ?? null;

  function configureSheet(wb: ParsedWorkbook, idx: number) {
    const sheet = wb.sheets[idx];
    if (!sheet) return;
    setSelectedSheetIndex(idx);
    const detectedHeader = detectHeaderRow(sheet);
    const matched = findMatchingSavedMapping(wb.fileName, sheet, detectedHeader, savedMappings);
    const layout = (matched?.body.layout ?? {}) as Record<string, unknown>;
    const effectiveHeader =
      layout.headerless === true
        ? null
        : typeof layout.header_row === "number"
          ? layout.header_row
          : detectedHeader;

    setHeaderRow(effectiveHeader);
    setMatchedMappingId(matched?.mapping_id ?? null);
    setAssignments(autoMapColumns(sheet, effectiveHeader, matched));
    setStatusOverrides({});
    setCountryOverrides({});
    setDryRunSummary(null);
    setCommitProgress(null);
    setActionError(null);

    const baseName = wb.fileName.replace(/\.(xlsx|csv)$/i, "");
    setSourceListName(sheet.name ? `${baseName} – ${sheet.name}` : baseName);
  }

  async function processSelectedFile(file: File) {
    setParseError(null);
    setActionError(null);
    setParsing(true);

    try {
      const wb = await parseUploadedFile(file);
      setWorkbook(wb);
      configureSheet(wb, 0);
    } catch (err) {
      setWorkbook(null);
      setParseError(err instanceof Error ? err.message : "Could not read file.");
    } finally {
      setParsing(false);
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    await processSelectedFile(file);
    event.target.value = "";
  }

  function handleDragOver(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) setIsDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  }

  async function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    await processSelectedFile(file);
  }

  function handleHeaderRowOverride(val: string) {
    if (!activeSheet) return;
    const nextHeader = val === "none" ? null : Number(val);
    setHeaderRow(nextHeader);
    const matched = workbook
      ? findMatchingSavedMapping(workbook.fileName, activeSheet, nextHeader, savedMappings)
      : null;
    setMatchedMappingId(matched?.mapping_id ?? null);
    setAssignments(autoMapColumns(activeSheet, nextHeader, matched));
    setDryRunSummary(null);
  }

  function updateColumnTarget(index: number, target: TargetFieldKey) {
    setAssignments((prev) =>
      prev.map((c) => (c.index === index ? { ...c, target, confidence: "high" } : c)),
    );
    setDryRunSummary(null);
  }

  const transformed = useMemo(() => {
    if (!workbook || !activeSheet) return null;
    return transformSheetToLeads({
      fileName: workbook.fileName,
      sourceListName: sourceListName.trim() || workbook.fileName,
      sheet: activeSheet,
      headerRow,
      assignments,
      useDateBanners,
      statusOverrides,
      countryOverrides,
    });
  }, [
    workbook,
    activeSheet,
    sourceListName,
    headerRow,
    assignments,
    useDateBanners,
    statusOverrides,
    countryOverrides,
  ]);

  const hasUnresolvedValues =
    (transformed?.unknownStatuses.length ?? 0) > 0 ||
    (transformed?.unknownCountries.length ?? 0) > 0;

  const emailCheckKey = useMemo(
    () =>
      transformed
        ? Array.from(
            new Set(transformed.leads.flatMap((lead) => extractLeadEmailsClient(lead))),
          ).sort()
        : [],
    [transformed],
  );

  const { data: existingEmails, isPending: emailCheckPending, isFetching: emailCheckFetching } =
    useQuery({
      queryKey: ["leads", "check-emails", emailCheckKey],
      queryFn: ({ signal }) =>
        fetchExistingEmailsForLeads(transformed?.leads ?? [], signal),
      enabled: Boolean(transformed && emailCheckKey.length > 0),
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    });
  const checkingEmails =
    Boolean(transformed && emailCheckKey.length > 0) &&
    emailCheckPending &&
    emailCheckFetching;

  const emailPartition = useMemo(() => {
    if (!transformed) {
      return {
        newLeads: [] as Record<string, unknown>[],
        skippedCount: 0,
        skippedEmails: [] as string[],
      };
    }
    return partitionLeadsByEmail(transformed.leads, existingEmails ?? new Set());
  }, [transformed, existingEmails]);

  const ignoredColumnsCount = assignments.filter((a) => a.target === "ignore").length;

  async function handleRunDryRun() {
    if (!transformed || transformed.leads.length === 0 || hasUnresolvedValues) return;
    setActionError(null);
    setDryRunRunning(true);
    setDryRunSummary(null);

    try {
      const sample = transformed.leads.slice(0, DRY_RUN_MAX_ROWS);
      const chunks = chunkArray(sample, BATCH_SIZE);
      const batchResults = await runWithConcurrency(chunks, 3, (rows) =>
        apiFetch<DryRunBatchResponse>("/api/v1/imports/dry-run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rows }),
        }),
      );

      const totals: DryRunBatchResponse = {
        added: 0,
        merged: 0,
        review: 0,
        replayed: 0,
        failed: 0,
        skipped_existing_email: 0,
        errors: [],
      };
      for (const r of batchResults) {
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
      setDryRunSummary(totals);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Dry-run preview failed.");
    } finally {
      setDryRunRunning(false);
    }
  }

  async function handleCommit() {
    if (
      !workbook ||
      !activeSheet ||
      !transformed ||
      emailPartition.newLeads.length === 0 ||
      hasUnresolvedValues
    ) {
      return;
    }
    setActionError(null);
    setCommitting(true);

    try {
      const started = await apiFetch<{ batch_id: number; resumed: boolean }>("/api/v1/imports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source_list_name: sourceListName.trim() || workbook.fileName,
          mapping_id: matchedMappingId,
          file_name: workbook.fileName,
          file_sha256: workbook.fileSha256,
          sheet_name: activeSheet.name,
          mode,
        }),
      });

      const chunks = chunkArray(emailPartition.newLeads, BATCH_SIZE);
      const totals = {
        sentBatches: 0,
        totalBatches: chunks.length,
        added: 0,
        merged: 0,
        review: 0,
        replayed: 0,
        failed: 0,
        skippedExistingEmail: emailPartition.skippedCount,
        batchId: started.batch_id,
        done: false,
      };
      setCommitProgress({ ...totals });

      await runWithConcurrency(chunks, 2, async (rows) => {
        let lastErr: unknown;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            const res = await apiFetch<{
              added: number;
              merged: number;
              review: number;
              replayed: number;
              failed: number;
              skipped_existing_email?: number;
            }>(`/api/v1/imports/${started.batch_id}/batches`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ rows }),
            });
            totals.sentBatches += 1;
            totals.added += res.added;
            totals.merged += res.merged;
            totals.review += res.review;
            totals.replayed += res.replayed;
            totals.failed += res.failed;
            totals.skippedExistingEmail += res.skipped_existing_email ?? 0;
            setCommitProgress({ ...totals });
            return;
          } catch (err) {
            lastErr = err;
          }
        }
        throw lastErr;
      });

      await apiFetch(`/api/v1/imports/${started.batch_id}/finish`, { method: "POST" });
      totals.done = true;
      setCommitProgress({ ...totals });
      const skippedNote =
        totals.skippedExistingEmail > 0
          ? `, ${totals.skippedExistingEmail} skipped (existing email)`
          : "";
      toast.success(
        `Import #${started.batch_id} committed (${totals.added} added, ${totals.merged} merged${skippedNote}).`,
        { title: "Import complete" },
      );

      void queryClient.invalidateQueries({ queryKey: ["imports", "history"] });
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Commit failed.";
      setActionError(msg);
      toast.error(msg, { title: "Import failed" });
    } finally {
      setCommitting(false);
    }
  }

  function handleDownloadTemplate() {
    const blob = new Blob([TEMPLATE_CSV], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "lead_dashboard_import_template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleUndo(batchId: number) {
    setUndoFeedback(null);
    setActionError(null);
    try {
      const res = await undoMutation.mutateAsync(batchId);
      setConfirmUndoBatchId(null);
      const msg = `Import #${batchId} undone: ${res.removed} removed, ${res.restored} restored, ${res.not_restored_edited_later} left unchanged (edited later).`;
      setUndoFeedback(msg);
      toast.warning(msg, { title: "Import undone" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Undo failed.";
      setActionError(msg);
      toast.error(msg);
    }
  }

  return (
    <div className="w-full space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Upload Leads (Two-Stage Import)
          </h1>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            Parse spreadsheets, skip existing lead emails automatically, dry-run, and commit in safe 200-row batches — visible across all accounts.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadTemplate}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-white px-3.5 py-2 text-xs font-semibold text-foreground shadow-xs hover:bg-[var(--surface-secondary)]"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Download CSV Template
        </button>
      </div>

      {/* Pending Upload Approvals (Admin) / My Submitted Uploads (Marketing/Manager) */}
      <StagedUploadsPanel isAdmin={isAdmin} />

      {/* Step 1: Select file */}
      <section className="rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Upload className="h-4 w-4 text-brand-cyan" aria-hidden="true" />
            Stage 1 — Choose Spreadsheet (.xlsx or .csv)
          </h2>

          <div className="flex items-center gap-2 text-xs">
            <label className="font-medium text-[var(--text-secondary)]">Mode:</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as "daily" | "initial")}
              className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 text-foreground"
            >
              <option value="daily">Daily upload</option>
              <option value="initial">Initial bulk load</option>
            </select>
          </div>
        </div>

        <label
          onDragEnter={handleDragOver}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={(e) => void handleDrop(e)}
          className={
            isDragging
              ? "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-brand-cyan bg-brand-cyan/10 px-6 py-8 text-center transition"
              : "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-brand-cyan/40 bg-[var(--surface-secondary)]/40 px-6 py-8 text-center transition hover:bg-[var(--surface-secondary)]"
          }
        >
          <FileSpreadsheet className="h-8 w-8 text-brand-cyan" aria-hidden="true" />
          <span className="mt-2 text-sm font-semibold text-foreground">
            {parsing
              ? "Reading file in browser…"
              : isDragging
                ? "Drop your .xlsx or .csv file here"
                : workbook
                  ? workbook.fileName
                  : "Drag & drop an .xlsx or .csv file here, or click to browse"}
          </span>
          <span className="mt-1 text-xs text-[var(--text-secondary)]">
            Supports Excel (.xlsx) and CSV (.csv) up to 50 MB — parsed locally in your browser. Nothing is saved until Stage 2 Commit.
          </span>
          <input
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => void handleFileChange(e)}
            className="sr-only"
          />
        </label>

        {parseError ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {parseError}
          </p>
        ) : null}
      </section>

      {/* Stage 1 Preview & Mapping */}
      {workbook && activeSheet && transformed ? (
        <section className="space-y-5">
          {/* Sheet selector + source list + header row */}
          <div className="rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs space-y-4">
            <div className="grid gap-4 md:grid-cols-3">
              {workbook.sheets.length > 1 ? (
                <label className="block text-xs">
                  <span className="font-semibold text-foreground">
                    Sheet ({workbook.sheets.length} found)
                  </span>
                  <select
                    value={selectedSheetIndex}
                    onChange={(e) => configureSheet(workbook, Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm text-foreground"
                  >
                    {workbook.sheets.map((s, idx) => (
                      <option key={s.name || idx} value={idx}>
                        {s.name || `Sheet ${idx + 1}`} ({s.rows.length} rows)
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              <label className="block text-xs">
                <span className="font-semibold text-foreground">Source List Name</span>
                <input
                  value={sourceListName}
                  onChange={(e) => setSourceListName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-foreground"
                />
              </label>

              <label className="block text-xs">
                <span className="font-semibold text-foreground">Header Row</span>
                <select
                  value={headerRow === null ? "none" : String(headerRow)}
                  onChange={(e) => handleHeaderRowOverride(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm text-foreground"
                >
                  <option value="none">No header (headerless)</option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      Row {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
              <span>
                Parsed <strong className="text-foreground">{transformed.leads.length}</strong> lead rows
                {transformed.skippedEmpty > 0 ? ` (${transformed.skippedEmpty} empty/placeholder rows skipped)` : ""}
              </span>
              {matchedMappingId ? (
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700">
                  Matched mapping: {matchedMappingId}
                </span>
              ) : (
                <span className="rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-800">
                  Auto-mapped via field aliases
                </span>
              )}
              {ignoredColumnsCount > 0 ? (
                <span className="text-amber-800">
                  {ignoredColumnsCount} column(s) currently set to Ignore
                </span>
              ) : null}
            </div>

            {transformed.bannersFound.length > 0 ? (
              <label className="flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                <input
                  type="checkbox"
                  checked={useDateBanners}
                  onChange={(e) => setUseDateBanners(e.target.checked)}
                />
                <span>
                  Detected <strong>{transformed.bannersFound.length}</strong> date section banner(s) (e.g.{" "}
                  <em>{transformed.bannersFound[0].raw}</em> → {transformed.bannersFound[0].isoDate}). Apply banner dates to rows below?
                </span>
              </label>
            ) : null}

            {/* Column mapping table */}
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[var(--border)] text-left text-xs">
                <thead className="bg-[var(--surface-secondary)] font-semibold uppercase text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-3 py-2">Spreadsheet Column</th>
                    <th className="px-3 py-2">Confidence</th>
                    <th className="px-3 py-2">Target Field</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {assignments.map((col) => (
                    <tr key={col.index}>
                      <td className="px-3 py-2 font-medium text-foreground">{col.header}</td>
                      <td className="px-3 py-2">
                        <span
                          className={
                            col.confidence === "high"
                              ? "rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700"
                              : col.confidence === "medium"
                                ? "rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800"
                                : "rounded-full bg-slate-100 px-2 py-0.5 text-slate-600"
                          }
                        >
                          {col.confidence}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <select
                          aria-label={`Map column ${col.header}`}
                          value={col.target}
                          onChange={(e) =>
                            updateColumnTarget(col.index, e.target.value as TargetFieldKey)
                          }
                          className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1 text-foreground"
                        >
                          {TARGET_FIELDS.map((tf) => (
                            <option key={tf.key} value={tf.key}>
                              {tf.label}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Unknown values blocker (NEVER GUESS) */}
          {hasUnresolvedValues ? (
            <div
              role="alert"
              className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-3"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
                <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
                Resolve unknown values before committing (never guessed)
              </div>

              {transformed.unknownStatuses.length > 0 ? (
                <div className="space-y-2 text-xs">
                  <p className="font-medium text-amber-900">Unknown status words:</p>
                  {transformed.unknownStatuses.map((u) => (
                    <div
                      key={u.raw}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 border border-amber-200"
                    >
                      <span>
                        <strong>&ldquo;{u.raw}&rdquo;</strong> ({u.count} rows)
                      </span>
                      <select
                        value={statusOverrides[u.raw] ?? ""}
                        onChange={(e) =>
                          setStatusOverrides((prev) => ({ ...prev, [u.raw]: e.target.value }))
                        }
                        className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1 text-foreground"
                      >
                        <option value="">Choose canonical status…</option>
                        <option value="__skip__">Keep raw wording only (no canonical status)</option>
                        {CANONICAL_STATUSES.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.label} ({st.id})
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              ) : null}

              {transformed.unknownCountries.length > 0 ? (
                <div className="space-y-2 text-xs">
                  <p className="font-medium text-amber-900">Unknown country values:</p>
                  {transformed.unknownCountries.map((u) => (
                    <div
                      key={u.raw}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 border border-amber-200"
                    >
                      <span>
                        <strong>&ldquo;{u.raw}&rdquo;</strong> ({u.count} rows)
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          maxLength={2}
                          placeholder="ISO2 (e.g. PK)"
                          onChange={(e) => {
                            const val = e.target.value.trim().toUpperCase();
                            if (/^[A-Z]{2}$/.test(val)) {
                              setCountryOverrides((prev) => ({ ...prev, [u.raw]: val }));
                            }
                          }}
                          className="w-28 rounded-lg border border-[var(--border)] px-2 py-1 uppercase"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setCountryOverrides((prev) => ({ ...prev, [u.raw]: "__skip__" }))
                          }
                          className="rounded border border-[var(--border)] px-2 py-1 text-foreground hover:bg-slate-50"
                        >
                          Keep raw only
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* First 10 rows preview */}
          <div className="rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs space-y-3">
            <h3 className="text-sm font-semibold text-foreground">
              Preview — First {transformed.previewRows.length} Cleaned Rows
            </h3>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[var(--border)] text-left text-xs">
                <thead className="bg-[var(--surface-secondary)] font-semibold uppercase text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">Display Name</th>
                    <th className="px-3 py-2">Company</th>
                    <th className="px-3 py-2">Email</th>
                    <th className="px-3 py-2">Phone</th>
                    <th className="px-3 py-2">LinkedIn</th>
                    <th className="px-3 py-2">Country</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {transformed.previewRows.map((p) => (
                    <tr key={p.sourceRow}>
                      <td className="px-3 py-2 tabular-nums text-[var(--text-secondary)]">
                        {p.sourceRow}
                      </td>
                      <td className="px-3 py-2 font-medium text-foreground">
                        {p.cleaned.display_name}
                      </td>
                      <td className="px-3 py-2 text-[var(--text-secondary)]">
                        {p.cleaned.company ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-[var(--text-secondary)]">
                        {p.cleaned.email ?? "—"}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-[var(--text-secondary)]">
                        {p.cleaned.phone ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-[var(--text-secondary)]">
                        {p.cleaned.linkedin_slug ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-foreground">
                        {p.cleaned.country_iso2 ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-foreground">
                        {p.cleaned.status ?? p.cleaned.status_raw ?? "—"}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-[var(--text-secondary)]">
                        {p.cleaned.date_contacted ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Stage 1 Dry-run + Stage 2 Commit (Admin) or Submit for Review (Marketing/Manager) */}
          <div className="rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs space-y-4">
            {checkingEmails ? (
              <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                Checking for existing lead emails in the database…
              </p>
            ) : emailPartition.skippedCount > 0 ? (
              <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {emailPartition.newLeads.length > 0
                      ? `${emailPartition.newLeads.length} new rows ready to upload · ${emailPartition.skippedCount} skipped (email already exists)`
                      : `All ${emailPartition.skippedCount} rows in this file already exist (by email). Nothing new to upload.`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowSkippedEmails((prev) => !prev)}
                    className="text-[11px] font-semibold text-amber-900 underline"
                  >
                    {showSkippedEmails ? "Hide skipped" : "Show skipped emails"}
                  </button>
                </div>
                {showSkippedEmails ? (
                  <div className="max-h-24 overflow-y-auto rounded bg-white/80 p-2 font-mono text-[11px] text-amber-900">
                    {emailPartition.skippedEmails.slice(0, 50).join(", ")}
                    {emailPartition.skippedEmails.length > 50
                      ? ` … +${emailPartition.skippedEmails.length - 50} more`
                      : ""}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={
                  dryRunRunning ||
                  committing ||
                  checkingEmails ||
                  hasUnresolvedValues ||
                  transformed.leads.length === 0
                }
                onClick={() => void handleRunDryRun()}
                className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-brand-cyan bg-white px-5 text-sm font-semibold text-brand-cyan-deep shadow-xs transition hover:border-brand-cyan-deep hover:bg-brand-cyan/10 active:scale-[0.99] disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 disabled:shadow-none"
              >
                <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
                {dryRunRunning
                  ? "Running Dry-Run Preview…"
                  : "1. Run Dry-Run Preview (Saves Nothing)"}
              </button>

              <button
                type="button"
                disabled={
                  committing ||
                  dryRunRunning ||
                  checkingEmails ||
                  hasUnresolvedValues ||
                  emailPartition.newLeads.length === 0
                }
                onClick={() => void handleCommit()}
                className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-brand-cyan px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-cyan-deep active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none"
              >
                <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                {committing
                  ? "Committing in 200-row batches…"
                  : `2. Commit ${emailPartition.newLeads.length} New Rows to Register`}
              </button>
            </div>

            {hasUnresolvedValues ? (
              <p className="text-xs font-medium text-amber-800">
                Map the unknown status or country values highlighted above to enable Dry-Run and Commit.
              </p>
            ) : null}

            {dryRunSummary ? (
              <div className="rounded-lg border border-sky-200 bg-sky-50 p-4 text-xs text-sky-950 space-y-2">
                <p className="font-semibold">
                  Dry-Run Summary (nothing saved — checked up to {DRY_RUN_MAX_ROWS} rows):
                </p>
                <div className="flex flex-wrap gap-4 tabular-nums">
                  <span>New: <strong>{dryRunSummary.added}</strong></span>
                  <span>Skipped (existing email): <strong>{dryRunSummary.skipped_existing_email ?? 0}</strong></span>
                  <span>Merged: <strong>{dryRunSummary.merged}</strong></span>
                  <span>Needs Review: <strong>{dryRunSummary.review}</strong></span>
                  <span>Failed: <strong>{dryRunSummary.failed}</strong></span>
                </div>
                {dryRunSummary.errors.length > 0 ? (
                  <ul className="mt-2 list-disc pl-5 text-red-700">
                    {dryRunSummary.errors.slice(0, 5).map((e, idx) => (
                      <li key={idx}>Row {e.source_row}: {e.message}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {commitProgress ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950 space-y-2">
                <div className="flex items-center justify-between font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    {commitProgress.done ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                    ) : null}
                    {commitProgress.done
                      ? `Import #${commitProgress.batchId} committed!`
                      : `Committing batch ${commitProgress.sentBatches} of ${commitProgress.totalBatches}…`}
                  </span>
                  <span className="tabular-nums">
                    {Math.round(
                      (commitProgress.sentBatches / Math.max(1, commitProgress.totalBatches)) * 100,
                    )}
                    %
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-emerald-200">
                  <div
                    className="h-full bg-emerald-600 transition-all"
                    style={{
                      width: `${Math.round(
                        (commitProgress.sentBatches / Math.max(1, commitProgress.totalBatches)) * 100,
                      )}%`,
                    }}
                  />
                </div>
                <div className="flex flex-wrap gap-4 tabular-nums">
                  <span>Added: <strong>{commitProgress.added}</strong></span>
                  <span>Skipped (existing email): <strong>{commitProgress.skippedExistingEmail}</strong></span>
                  <span>Merged: <strong>{commitProgress.merged}</strong></span>
                  <span>Review: <strong>{commitProgress.review}</strong></span>
                  <span>Replayed: <strong>{commitProgress.replayed}</strong></span>
                  <span>Failed: <strong>{commitProgress.failed}</strong></span>
                </div>
              </div>
            ) : null}

            {actionError ? (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {actionError}
              </p>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Import History */}
      <section className="rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs space-y-3">
        <h2 className="text-sm font-semibold text-foreground">Import History</h2>
        {undoFeedback ? (
          <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {undoFeedback}
          </p>
        ) : null}

        {historyLoading ? (
          <div className="h-24 animate-pulse rounded bg-slate-100" />
        ) : historyData && historyData.items.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[var(--border)] text-left text-xs">
              <thead className="bg-[var(--surface-secondary)] font-semibold uppercase text-[var(--text-secondary)]">
                <tr>
                  <th className="px-3 py-2">ID</th>
                  <th className="px-3 py-2">File / Sheet</th>
                  <th className="px-3 py-2">Source List</th>
                  <th className="px-3 py-2">State</th>
                  <th className="px-3 py-2">Totals</th>
                  <th className="px-3 py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {historyData.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-2 tabular-nums font-medium">#{item.id}</td>
                    <td className="px-3 py-2">
                      <p className="font-medium text-foreground">{item.file_name}</p>
                      {item.sheet_name ? (
                        <p className="text-[var(--text-secondary)]">Sheet: {item.sheet_name}</p>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-foreground">{item.source_list_name}</td>
                    <td className="px-3 py-2">
                      <span
                        className={
                          item.state === "committed"
                            ? "rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700"
                            : item.state === "undone"
                              ? "rounded-full bg-slate-100 px-2 py-0.5 text-slate-600"
                              : "rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800"
                        }
                      >
                        {item.state}
                      </span>
                    </td>
                    <td className="px-3 py-2 tabular-nums text-[var(--text-secondary)]">
                      +{item.rows_added} new · {item.rows_merged} merged · {item.rows_failed} failed
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        {item.rows_failed > 0 ? (
                          <a
                            href={`/api/v1/imports/${item.id}/errors?format=csv`}
                            className="font-medium text-brand-cyan-deep hover:underline"
                          >
                            Errors CSV
                          </a>
                        ) : null}
                        {isAdmin && (item.state === "committed" || item.state === "committing") ? (
                          <button
                            type="button"
                            disabled={undoMutation.isPending}
                            onClick={() => setConfirmUndoBatchId(item.id)}
                            className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-1 font-medium text-foreground hover:bg-red-50 hover:text-red-700"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            Undo
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-[var(--text-secondary)]">No uploads yet.</p>
        )}
      </section>

      {/* Undo Import Confirmation Modal */}
      {confirmUndoBatchId !== null ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="undo-import-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[var(--border)] bg-white p-6 shadow-xl space-y-4">
            <h2 id="undo-import-title" className="text-base font-semibold text-foreground">
              Undo Import #{confirmUndoBatchId}?
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              New leads created by this import batch will be removed and merged leads will be restored unless edited since.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={undoMutation.isPending}
                onClick={() => setConfirmUndoBatchId(null)}
                className="inline-flex h-9 items-center rounded-lg border border-[var(--border)] bg-white px-3.5 text-xs font-medium text-foreground hover:bg-[var(--surface-secondary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={undoMutation.isPending}
                onClick={() => void handleUndo(confirmUndoBatchId)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                {undoMutation.isPending ? "Undoing…" : "Confirm Undo"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
