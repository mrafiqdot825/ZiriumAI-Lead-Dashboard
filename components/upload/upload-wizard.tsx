"use client";

import { useMemo, useState, type ChangeEvent, type DragEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  History,
  Play,
  RotateCcw,
  Send,
  Upload,
} from "lucide-react";
import { useToast } from "@/components/providers/toast-provider";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  StatusBadge,
  Stepper,
  TableSkeleton,
  UnderlineTabs,
} from "@/components/ui";
import { StagedUploadsPanel } from "@/components/upload/staged-uploads-panel";
import {
  apiFetch,
  queryKeys,
  useBootstrap,
  useImportHistory,
  useMappings,
  useSidebarCounts,
  useUndoImport,
} from "@/lib/api/queries";
import type { DryRunBatchResponse } from "@/lib/api/types";
import { attachAccountToLeads } from "@/lib/import-client/attach-account";
import {
  extractLeadEmailsClient,
  fetchExistingEmailsForLeads,
  partitionLeadsByEmail,
} from "@/lib/import-client/check-emails";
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
  parseUploadedFile,
  type ParsedWorkbook,
} from "@/lib/import-client/parse-file";

const BATCH_SIZE = 200;
const DRY_RUN_MAX_ROWS = 2000;
const TEMPLATE_CSV =
  "Full Name,Company,Job Title,Email,Phone,LinkedIn URL,Country,Status,Account,Date Contacted,Notes\r\n" +
  "Ali Khan,Acme Corp,CEO,ali@acme.com,+923001234567,https://www.linkedin.com/in/alikhan,Pakistan,Connection Request,Wahaj,2026-11-30,Sample row\r\n";

const WIZARD_STEPS = [
  { id: 1, label: "Upload", description: "Choose .xlsx or .csv" },
  { id: 2, label: "Map columns", description: "Match fields" },
  { id: 3, label: "Resolve unknowns", description: "Verify values" },
  { id: 4, label: "Review & submit", description: "Dedup & apply" },
] as const;

type ImportSectionTab = "wizard" | "approvals" | "history";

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

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => loop(),
  );
  await Promise.all(workers);
  return results;
}

export interface UploadWizardProps {
  lockedAccount?: { id: number; name: string; platform: string };
}

export function UploadWizard({ lockedAccount }: UploadWizardProps = {}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: bootstrap } = useBootstrap();
  const { data: counts } = useSidebarCounts();
  const { data: mappingsData } = useMappings();
  const { data: historyData, isLoading: historyLoading } = useImportHistory();
  const undoMutation = useUndoImport();

  const isAdmin = bootstrap?.user.role === "admin";
  const savedMappings = useMemo(
    () => mappingsData?.items ?? [],
    [mappingsData?.items],
  );

  const [sectionTab, setSectionTab] = useState<ImportSectionTab>("wizard");
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // File & workbook state
  const [workbook, setWorkbook] = useState<ParsedWorkbook | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Sheet & column mapping state
  const [selectedSheetIndex, setSelectedSheetIndex] = useState(0);
  const [sourceListName, setSourceListName] = useState("");
  const [mode, setMode] = useState<"daily" | "initial">("daily");
  const [headerRow, setHeaderRow] = useState<number | null>(1);
  const [assignments, setAssignments] = useState<ColumnAssignment[]>([]);
  const [matchedMappingId, setMatchedMappingId] = useState<string | null>(null);
  const [useDateBanners, setUseDateBanners] = useState(true);
  const [statusOverrides, setStatusOverrides] = useState<Record<string, string>>({});
  const [countryOverrides, setCountryOverrides] = useState<Record<string, string>>({});

  // Dry-run, Commit, Submit-for-review, and Undo state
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
  const [submittingReview, setSubmittingReview] = useState(false);
  const [showSkippedEmails, setShowSkippedEmails] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmUndoBatchId, setConfirmUndoBatchId] = useState<number | null>(null);

  const activeSheet = workbook?.sheets[selectedSheetIndex] ?? null;

  function configureSheet(wb: ParsedWorkbook, idx: number) {
    const sheet = wb.sheets[idx];
    if (!sheet) return;
    setSelectedSheetIndex(idx);
    const detectedHeader = detectHeaderRow(sheet);
    const matched = findMatchingSavedMapping(
      wb.fileName,
      sheet,
      detectedHeader,
      savedMappings,
    );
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
    const sheetSuffix = sheet.name ? `${baseName} – ${sheet.name}` : baseName;
    setSourceListName(
      lockedAccount ? `${lockedAccount.name} – ${sheetSuffix}` : sheetSuffix,
    );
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
    const base = transformSheetToLeads({
      fileName: workbook.fileName,
      sourceListName: sourceListName.trim() || workbook.fileName,
      sheet: activeSheet,
      headerRow,
      assignments,
      useDateBanners,
      statusOverrides,
      countryOverrides,
    });
    if (!lockedAccount) return base;
    return {
      ...base,
      leads: attachAccountToLeads(
        base.leads,
        lockedAccount.name,
        lockedAccount.platform,
      ),
    };
  }, [
    workbook,
    activeSheet,
    sourceListName,
    headerRow,
    assignments,
    useDateBanners,
    statusOverrides,
    countryOverrides,
    lockedAccount,
  ]);

  const hasUnresolvedValues =
    (transformed?.unknownStatuses.length ?? 0) > 0 ||
    (transformed?.unknownCountries.length ?? 0) > 0;

  const emailCheckKey = useMemo(
    () =>
      transformed
        ? Array.from(
            new Set(
              transformed.leads.flatMap((lead) => extractLeadEmailsClient(lead)),
            ),
          ).sort()
        : [],
    [transformed],
  );

  const {
    data: existingEmails,
    isPending: emailCheckPending,
    isFetching: emailCheckFetching,
  } = useQuery({
    queryKey: ["leads", "check-emails", emailCheckKey],
    queryFn: ({ signal }) =>
      fetchExistingEmailsForLeads(transformed?.leads ?? [], signal),
    enabled: Boolean(transformed && emailCheckKey.length > 0 && step >= 3),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const checkingEmails =
    Boolean(transformed && emailCheckKey.length > 0 && step >= 3) &&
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
      const started = await apiFetch<{ batch_id: number; resumed: boolean }>(
        "/api/v1/imports",
        {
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
        },
      );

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

      await apiFetch(`/api/v1/imports/${started.batch_id}/finish`, {
        method: "POST",
      });
      totals.done = true;
      setCommitProgress({ ...totals });
      toast.success(
        `Import #${started.batch_id} committed (${totals.added} added, ${totals.merged} merged).`,
        { title: "Import complete" },
      );

      void queryClient.invalidateQueries({ queryKey: ["imports", "history"] });
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: ["accounts"] });
      void queryClient.invalidateQueries({ queryKey: ["linkedin-profiles"] });
      if (lockedAccount) {
        void queryClient.invalidateQueries({
          queryKey: ["linkedin-profile", lockedAccount.id],
        });
      }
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

  async function handleSubmitForReview() {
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
    setSubmittingReview(true);
    try {
      const staged = await apiFetch<{ id: number; state: string }>(
        "/api/v1/staged-uploads",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source_list_name: sourceListName.trim() || workbook.fileName,
            file_name: workbook.fileName,
            file_sha256: workbook.fileSha256,
            sheet_name: activeSheet.name,
            mapping_id: matchedMappingId,
            mode,
          }),
        },
      );

      const chunks = chunkArray(emailPartition.newLeads, BATCH_SIZE);
      for (let i = 0; i < chunks.length; i += 1) {
        await apiFetch(`/api/v1/staged-uploads/${staged.id}/rows`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ offset: i * BATCH_SIZE, rows: chunks[i] }),
        });
      }

      toast.success(
        `Submitted ${emailPartition.newLeads.length} leads for Admin approval.`,
        { title: "Submitted for review" },
      );
      void queryClient.invalidateQueries({ queryKey: ["staged-uploads"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
      setWorkbook(null);
      setStep(1);
      setSectionTab("approvals");
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not submit upload for review.";
      setActionError(msg);
      toast.error(msg);
    } finally {
      setSubmittingReview(false);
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
    setActionError(null);
    try {
      const res = await undoMutation.mutateAsync(batchId);
      setConfirmUndoBatchId(null);
      toast.warning(
        `Import #${batchId} undone: ${res.removed} removed, ${res.restored} restored.`,
        { title: "Import undone" },
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Undo failed.";
      setActionError(msg);
      toast.error(msg);
    }
  }

  const pendingApprovalsCount = counts?.pending_staged_uploads ?? 0;

  return (
    <div className="w-full space-y-5">
      {lockedAccount ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--primary-soft)] px-4 py-3 text-xs text-[var(--foreground)]">
          <span>
            Uploading directly to <strong>{lockedAccount.name}</strong> (
            <span className="capitalize">{lockedAccount.platform}</span>). Every lead in this spreadsheet will be automatically linked to this account.
          </span>
          <Button variant="secondary" size="sm" onClick={handleDownloadTemplate}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            CSV template
          </Button>
        </div>
      ) : (
        <PageHeader
          title="Import"
          description="Upload spreadsheets in four guided steps. Existing emails are skipped automatically and unknown values are never guessed."
          actions={
            <Button variant="secondary" size="sm" onClick={handleDownloadTemplate}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              CSV template
            </Button>
          }
        />
      )}

      <UnderlineTabs
        ariaLabel="Import sections"
        value={sectionTab}
        onChange={setSectionTab}
        options={[
          {
            value: "wizard",
            label: "New import",
            icon: <Upload className="h-4 w-4" aria-hidden="true" />,
          },
          {
            value: "approvals",
            label: isAdmin ? "Pending approvals" : "My submissions",
            count: pendingApprovalsCount > 0 ? pendingApprovalsCount : undefined,
            icon: <ClipboardCheck className="h-4 w-4" aria-hidden="true" />,
          },
          {
            value: "history",
            label: "Import history",
            icon: <History className="h-4 w-4" aria-hidden="true" />,
          },
        ]}
      />

      {/* TAB 1: 4-STEP IMPORT WIZARD (EXACTLY ONE STEP AT A TIME) */}
      {sectionTab === "wizard" ? (
        <div className="space-y-5">
          <Stepper
            steps={WIZARD_STEPS}
            currentStep={step}
            onStepClick={(s) => {
              if (s >= 1 && s <= 4 && s < step) {
                setStep(s as 1 | 2 | 3 | 4);
              }
            }}
          />

          {actionError ? (
            <div
              role="alert"
              className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-xs text-[var(--status-danger-fg)]"
            >
              {actionError}
            </div>
          ) : null}

          {/* STEP 1: UPLOAD */}
          {step === 1 ? (
            <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[var(--foreground)]">
                    Step 1 — Choose a spreadsheet
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Files are parsed in your browser (up to 50 MB). Supports .xlsx and .csv.
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <span className="text-[var(--text-secondary)]">Import mode:</span>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as "daily" | "initial")}
                    className="h-8 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 text-xs text-[var(--foreground)]"
                  >
                    <option value="daily">Daily upload</option>
                    <option value="initial">Initial bulk load</option>
                  </select>
                </label>
              </div>

              <label
                onDragEnter={handleDragOver}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={(e) => void handleDrop(e)}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors ${
                  isDragging
                    ? "border-[var(--primary)] bg-[var(--primary-soft)]"
                    : "border-[var(--border-strong)] bg-[var(--background)] hover:border-[var(--primary)]/60"
                }`}
              >
                <FileSpreadsheet
                  className="h-9 w-9 text-[var(--primary)]"
                  aria-hidden="true"
                />
                <span className="mt-3 text-sm font-semibold text-[var(--foreground)]">
                  {parsing
                    ? "Reading spreadsheet in browser…"
                    : workbook
                      ? workbook.fileName
                      : "Drag & drop an .xlsx or .csv file here, or click to browse"}
                </span>
                <span className="mt-1 text-xs text-[var(--text-secondary)]">
                  {workbook
                    ? `${workbook.sheets.length} sheet${workbook.sheets.length === 1 ? "" : "s"} detected`
                    : "Maximum file size 50 MB"}
                </span>
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={(e) => void handleFileChange(e)}
                  className="sr-only"
                />
              </label>

              {parseError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]"
                >
                  {parseError}
                </p>
              ) : null}

              {workbook && workbook.sheets.length > 1 ? (
                <label className="block space-y-1 text-xs">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Select worksheet
                  </span>
                  <select
                    value={selectedSheetIndex}
                    onChange={(e) => configureSheet(workbook, Number(e.target.value))}
                    className="h-9 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]"
                  >
                    {workbook.sheets.map((s, idx) => (
                      <option key={s.name} value={idx}>
                        {s.name} ({s.rows.length} rows)
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              <div className="flex justify-end">
                <Button
                  variant="primary"
                  size="md"
                  disabled={!workbook || !activeSheet || parsing}
                  onClick={() => setStep(2)}
                >
                  Continue to Map columns
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </section>
          ) : null}

          {/* STEP 2: MAP COLUMNS */}
          {step === 2 && workbook && activeSheet ? (
            <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[var(--foreground)]">
                    Step 2 — Map columns
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Confirm how each spreadsheet column maps to a Lead Dashboard field.
                  </p>
                </div>
                {matchedMappingId ? (
                  <StatusBadge label={`Matched saved layout: ${matchedMappingId}`} tone="success" />
                ) : null}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="space-y-1 text-xs">
                  <span className="text-[var(--text-secondary)]">Source list name</span>
                  <input
                    type="text"
                    value={sourceListName}
                    onChange={(e) => setSourceListName(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="text-[var(--text-secondary)]">Header row</span>
                  <select
                    value={headerRow === null ? "none" : String(headerRow)}
                    onChange={(e) => handleHeaderRowOverride(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]"
                  >
                    <option value="none">No header row</option>
                    {[1, 2, 3, 4, 5].map((r) => (
                      <option key={r} value={r}>
                        Row {r}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-end pb-2 text-xs text-[var(--foreground)]">
                  <span className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={useDateBanners}
                      onChange={(e) => setUseDateBanners(e.target.checked)}
                    />
                    Detect date section banners
                  </span>
                </label>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2 font-medium">Spreadsheet column</th>
                      <th className="px-3 py-2 font-medium">Sample value</th>
                      <th className="px-3 py-2 font-medium">Maps to</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {assignments.map((col) => {
                      const dataStart = headerRow !== null ? headerRow : 0;
                      const sampleRow = activeSheet.rows
                        .slice(dataStart, dataStart + 10)
                        .find((r) => {
                          const v = r[1][col.index];
                          return v !== null && v !== undefined && String(v).trim() !== "";
                        });
                      const sampleText = sampleRow
                        ? String(sampleRow[1][col.index] ?? "")
                        : "";
                      return (
                      <tr key={col.index}>
                        <td className="px-3 py-2 font-medium text-[var(--foreground)]">
                          {col.header || `Column ${col.index + 1}`}
                        </td>
                        <td className="max-w-xs truncate px-3 py-2 text-[var(--text-secondary)]">
                          {sampleText || "—"}
                        </td>
                        <td className="px-3 py-2">
                          <select
                            aria-label={`Map column ${col.header || col.index + 1}`}
                            value={col.target}
                            onChange={(e) =>
                              updateColumnTarget(col.index, e.target.value as TargetFieldKey)
                            }
                            className="h-8 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 text-xs text-[var(--foreground)]"
                          >
                            {TARGET_FIELDS.map((tf) => (
                              <option key={tf.key} value={tf.key}>
                                {tf.label}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between pt-2">
                <Button variant="secondary" size="md" onClick={() => setStep(1)}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  disabled={!transformed || transformed.leads.length === 0}
                  onClick={() => setStep(3)}
                >
                  Continue to Resolve unknowns
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </section>
          ) : null}

          {/* STEP 3: RESOLVE UNKNOWNS (NEVER GUESSES VALUES) */}
          {step === 3 && transformed ? (
            <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs space-y-5">
              <div>
                <h2 className="text-base font-semibold text-[var(--foreground)]">
                  Step 3 — Resolve unknown values
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Unknown statuses and countries halt the import until you map them explicitly.
                </p>
              </div>

              {!hasUnresolvedValues ? (
                <div className="flex items-center gap-3 rounded-xl border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-4 text-sm text-[var(--status-success-fg)]">
                  <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">All statuses and countries are recognized</p>
                    <p className="text-xs opacity-90">
                      {transformed.leads.length.toLocaleString()} lead rows are ready for duplicate check and review.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {transformed.unknownStatuses.length > 0 ? (
                    <div className="rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-4 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--status-warning-fg)]">
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                        Unknown statuses ({transformed.unknownStatuses.length}) — select a canonical status for each
                      </div>
                      <div className="space-y-2">
                        {transformed.unknownStatuses.map((u) => (
                          <div
                            key={u.raw}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--surface)] px-3 py-2 text-xs"
                          >
                            <span className="font-medium text-[var(--foreground)]">
                              &ldquo;{u.raw}&rdquo;{" "}
                              <span className="text-[var(--text-muted)]">({u.count} rows)</span>
                            </span>
                            <select
                              aria-label={`Map status ${u.raw}`}
                              value={statusOverrides[u.raw] ?? ""}
                              onChange={(e) =>
                                setStatusOverrides((prev) => ({
                                  ...prev,
                                  [u.raw]: e.target.value,
                                }))
                              }
                              className="h-8 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 text-xs text-[var(--foreground)]"
                            >
                              <option value="">Choose canonical status…</option>
                              {CANONICAL_STATUSES.map((cs) => (
                                <option key={cs.id} value={cs.id}>
                                  {cs.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {transformed.unknownCountries.length > 0 ? (
                    <div className="rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-4 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--status-warning-fg)]">
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                        Unknown countries ({transformed.unknownCountries.length}) — enter a 2-letter ISO code (e.g. US, GB, PK)
                      </div>
                      <div className="space-y-2">
                        {transformed.unknownCountries.map((u) => (
                          <div
                            key={u.raw}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--surface)] px-3 py-2 text-xs"
                          >
                            <span className="font-medium text-[var(--foreground)]">
                              &ldquo;{u.raw}&rdquo;{" "}
                              <span className="text-[var(--text-muted)]">({u.count} rows)</span>
                            </span>
                            <input
                              type="text"
                              maxLength={2}
                              aria-label={`ISO2 country code for ${u.raw}`}
                              placeholder="ISO2 (e.g. US)"
                              value={countryOverrides[u.raw] ?? ""}
                              onChange={(e) =>
                                setCountryOverrides((prev) => ({
                                  ...prev,
                                  [u.raw]: e.target.value.toUpperCase(),
                                }))
                              }
                              className="h-8 w-28 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 text-xs uppercase text-[var(--foreground)]"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <Button variant="secondary" size="md" onClick={() => setStep(2)}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  disabled={hasUnresolvedValues}
                  onClick={() => setStep(4)}
                >
                  Continue to Review &amp; submit
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </section>
          ) : null}

          {/* STEP 4: REVIEW & SUBMIT */}
          {step === 4 && transformed && workbook ? (
            <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs space-y-5">
              <div>
                <h2 className="text-base font-semibold text-[var(--foreground)]">
                  Step 4 — Review &amp; {isAdmin ? "commit" : "submit"}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {workbook.fileName} · {sourceListName || workbook.fileName}
                </p>
              </div>

              {/* Single summary dedup banner with expandable skipped list */}
              <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                    <CheckCircle2 className="h-4 w-4 text-[var(--status-success-fg)]" aria-hidden="true" />
                    {checkingEmails ? (
                      <span>Checking existing emails…</span>
                    ) : (
                      <span>
                        {emailPartition.newLeads.length.toLocaleString()} new,{" "}
                        {emailPartition.skippedCount.toLocaleString()} skipped as duplicates
                      </span>
                    )}
                  </div>

                  {emailPartition.skippedEmails.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowSkippedEmails((prev) => !prev)}
                      className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[var(--primary)] hover:underline"
                    >
                      {showSkippedEmails ? (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {showSkippedEmails ? "Hide skipped" : "Show skipped"}
                    </button>
                  ) : null}
                </div>

                {showSkippedEmails && emailPartition.skippedEmails.length > 0 ? (
                  <ul className="max-h-36 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5 text-xs font-mono text-[var(--text-secondary)] space-y-0.5">
                    {emailPartition.skippedEmails.map((em) => (
                      <li key={em}>{em}</li>
                    ))}
                  </ul>
                ) : null}
              </div>

              {/* Optional Dry-run preview */}
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={dryRunRunning || committing || submittingReview}
                  onClick={() => void handleRunDryRun()}
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {dryRunRunning ? "Running dry-run…" : "Run dry-run preview"}
                </Button>
                {dryRunSummary ? (
                  <span className="text-xs text-[var(--text-secondary)]">
                    Dry-run: <strong className="text-[var(--foreground)]">{dryRunSummary.added}</strong> add ·{" "}
                    <strong className="text-[var(--foreground)]">{dryRunSummary.merged}</strong> merge ·{" "}
                    <strong className="text-[var(--foreground)]">{dryRunSummary.review}</strong> review ·{" "}
                    <strong className="text-[var(--foreground)]">{dryRunSummary.failed}</strong> failed
                  </span>
                ) : null}
              </div>

              {/* Live commit progress */}
              {commitProgress ? (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between font-semibold text-[var(--foreground)]">
                    <span>
                      {commitProgress.done
                        ? `Import #${commitProgress.batchId} complete`
                        : `Uploading batch ${commitProgress.sentBatches} of ${commitProgress.totalBatches}…`}
                    </span>
                    <span>
                      {commitProgress.added} added · {commitProgress.merged} merged ·{" "}
                      {commitProgress.skippedExistingEmail} skipped
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-secondary)]">
                    <div
                      className="h-full rounded-full bg-[var(--primary)] transition-all"
                      style={{
                        width: `${Math.round(
                          (commitProgress.sentBatches /
                            Math.max(1, commitProgress.totalBatches)) *
                            100,
                        )}%`,
                      }}
                    />
                  </div>
                  {commitProgress.done && commitProgress.batchId ? (
                    <div className="flex items-center justify-end gap-2 pt-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setConfirmUndoBatchId(commitProgress.batchId)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Undo this import
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setWorkbook(null);
                          setCommitProgress(null);
                          setStep(1);
                        }}
                      >
                        Import another file
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="flex items-center justify-between pt-2">
                <Button
                  variant="secondary"
                  size="md"
                  disabled={committing || submittingReview}
                  onClick={() => setStep(3)}
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back
                </Button>

                {isAdmin ? (
                  <Button
                    variant="primary"
                    size="md"
                    disabled={
                      committing ||
                      checkingEmails ||
                      emailPartition.newLeads.length === 0 ||
                      Boolean(commitProgress?.done)
                    }
                    onClick={() => void handleCommit()}
                  >
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    {committing
                      ? "Committing…"
                      : `Commit ${emailPartition.newLeads.length.toLocaleString()} leads`}
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="md"
                    disabled={
                      submittingReview ||
                      checkingEmails ||
                      emailPartition.newLeads.length === 0
                    }
                    onClick={() => void handleSubmitForReview()}
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    {submittingReview
                      ? "Submitting…"
                      : `Submit ${emailPartition.newLeads.length.toLocaleString()} leads for review`}
                  </Button>
                )}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* TAB 2: PENDING APPROVALS (ADMIN) / MY SUBMISSIONS (MANAGER & MARKETING) */}
      {sectionTab === "approvals" ? <StagedUploadsPanel isAdmin={isAdmin} /> : null}

      {/* TAB 3: IMPORT HISTORY & BATCH UNDO */}
      {sectionTab === "history" ? (
        historyLoading ? (
          <TableSkeleton rows={4} />
        ) : (historyData?.items ?? []).length === 0 ? (
          <EmptyState
            icon={<History className="h-5 w-5" />}
            title="No imports recorded yet"
            description="Completed import batches will appear here with batch Undo support."
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Batch</th>
                  <th className="px-4 py-2.5 font-medium">File</th>
                  <th className="px-4 py-2.5 font-medium">Added / Merged</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {(historyData?.items ?? []).map((b) => (
                  <tr key={b.id} className="hover:bg-[var(--surface-hover)]">
                    <td className="px-4 py-3 font-semibold text-[var(--foreground)]">
                      #{b.id}
                    </td>
                    <td className="px-4 py-3 text-[var(--foreground)]">
                      <p className="font-medium">{b.file_name}</p>
                      <p className="text-[var(--text-secondary)]">{b.source_list_name}</p>
                    </td>
                    <td className="px-4 py-3 tabular-nums text-[var(--text-secondary)]">
                      {b.rows_added} added · {b.rows_merged} merged
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        label={b.undone_at ? "Undone" : b.state}
                        tone={
                          b.undone_at
                            ? "neutral"
                            : b.state === "committed"
                              ? "success"
                              : "info"
                        }
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {isAdmin && !b.undone_at ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={undoMutation.isPending}
                          onClick={() => setConfirmUndoBatchId(b.id)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Undo
                        </Button>
                      ) : (
                        <span className="text-[var(--text-muted)]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      <ConfirmDialog
        open={confirmUndoBatchId !== null}
        onClose={() => setConfirmUndoBatchId(null)}
        onConfirm={() => {
          if (confirmUndoBatchId !== null) void handleUndo(confirmUndoBatchId);
        }}
        title={`Undo import #${confirmUndoBatchId ?? ""}?`}
        description="Leads newly created by this batch will be soft-deleted and unchanged merged rows restored. Leads edited later are preserved."
        confirmLabel="Undo import"
        destructive
        loading={undoMutation.isPending}
      />
    </div>
  );
}
