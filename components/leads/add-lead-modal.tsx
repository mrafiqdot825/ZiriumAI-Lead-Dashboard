"use client";

import { useMemo, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import { useToast } from "@/components/providers/toast-provider";
import {
  apiFetch,
  queryKeys,
  useBootstrap,
  useCreateLead,
  useMappings,
} from "@/lib/api/queries";
import {
  autoMapColumns,
  CANONICAL_STATUSES,
  detectHeaderRow,
  findMatchingSavedMapping,
  transformSheetToLeads,
  type ColumnAssignment,
} from "@/lib/import-client/mapper";
import {
  extractLeadEmailsClient,
  fetchExistingEmailsForLeads,
  partitionLeadsByEmail,
} from "@/lib/import-client/check-emails";
import { parseUploadedFile, type ParsedWorkbook } from "@/lib/import-client/parse-file";
import { ALLOWED_CHANNELS } from "@/lib/leads/filters";

const BATCH_SIZE = 200;

type AddMode = "manual" | "drop";

function attachAccountToLeads(
  leads: Record<string, unknown>[],
  accountName: string,
  platform: string,
): Record<string, unknown>[] {
  return leads.map((lead) => {
    const rawEvents = Array.isArray(lead.channel_events)
      ? (lead.channel_events as Array<Record<string, unknown>>)
      : [];
    const existingEvents = [...rawEvents];
    const matchIdx = existingEvents.findIndex((ev) => ev.channel === platform);
    if (matchIdx >= 0) {
      existingEvents[matchIdx] = {
        ...existingEvents[matchIdx],
        account: existingEvents[matchIdx].account || accountName,
      };
    } else {
      existingEvents.push({
        channel: platform,
        status: "new",
        account: accountName,
      });
    }
    return {
      ...lead,
      channel_events: existingEvents,
    };
  });
}

export function AddLeadModal({
  open,
  onClose,
  accountId,
}: {
  open: boolean;
  onClose: () => void;
  accountId?: number;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: bootstrap } = useBootstrap();
  const { data: mappingsData } = useMappings();
  const createLead = useCreateLead();

  const lockedAccount = useMemo(
    () =>
      accountId !== undefined
        ? bootstrap?.accounts.find((a) => a.id === accountId) ?? null
        : null,
    [accountId, bootstrap?.accounts],
  );
  const savedMappings = useMemo(
    () => mappingsData?.items ?? [],
    [mappingsData?.items],
  );

  const [mode, setMode] = useState<AddMode>("manual");

  // Manual form state
  const [leadType, setLeadType] = useState<"person" | "business" | "unknown">("person");
  const [fullName, setFullName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [countryIso2, setCountryIso2] = useState("");
  const [channel, setChannel] = useState(lockedAccount?.platform ?? "linkedin");
  const [statusCode, setStatusCode] = useState("new");
  const [notes, setNotes] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Drag & Drop upload state
  const [isDragging, setIsDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [workbook, setWorkbook] = useState<ParsedWorkbook | null>(null);
  const [selectedSheetIndex, setSelectedSheetIndex] = useState(0);
  const [headerRow, setHeaderRow] = useState<number | null>(1);
  const [assignments, setAssignments] = useState<ColumnAssignment[]>([]);
  const [matchedMappingId, setMatchedMappingId] = useState<string | null>(null);
  const [statusOverrides, setStatusOverrides] = useState<Record<string, string>>({});
  const [countryOverrides, setCountryOverrides] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);
  const [dropSuccess, setDropSuccess] = useState<string | null>(null);
  const [showSkippedEmails, setShowSkippedEmails] = useState(false);

  const activeSheet = workbook?.sheets[selectedSheetIndex] ?? null;

  const transformed = useMemo(() => {
    if (!workbook || !activeSheet) return null;
    const baseName = workbook.fileName.replace(/\.(xlsx|csv)$/i, "");
    const sourceListName = lockedAccount
      ? `${lockedAccount.name} – ${baseName}`
      : baseName;
    return transformSheetToLeads({
      fileName: workbook.fileName,
      sourceListName,
      sheet: activeSheet,
      headerRow,
      assignments,
      useDateBanners: true,
      statusOverrides,
      countryOverrides,
    });
  }, [workbook, activeSheet, lockedAccount, headerRow, assignments, statusOverrides, countryOverrides]);

  const hasUnresolved =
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
      enabled: Boolean(open && transformed && emailCheckKey.length > 0),
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    });
  const checkingEmails =
    Boolean(open && transformed && emailCheckKey.length > 0) &&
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

  if (!open) return null;

  function configureSheet(wb: ParsedWorkbook, idx: number) {
    const sheet = wb.sheets[idx];
    if (!sheet) return;
    setSelectedSheetIndex(idx);
    const detected = detectHeaderRow(sheet);
    const matched = findMatchingSavedMapping(
      wb.fileName,
      sheet,
      detected,
      savedMappings,
    );
    const layout = (matched?.body.layout ?? {}) as Record<string, unknown>;
    const effectiveHeader =
      layout.headerless === true
        ? null
        : typeof layout.header_row === "number"
          ? layout.header_row
          : detected;
    setHeaderRow(effectiveHeader);
    setMatchedMappingId(matched?.mapping_id ?? null);
    setAssignments(autoMapColumns(sheet, effectiveHeader, matched));
    setStatusOverrides({});
    setCountryOverrides({});
    setDropError(null);
    setDropSuccess(null);
  }

  async function processFile(file: File) {
    setDropError(null);
    setDropSuccess(null);
    setParsing(true);
    try {
      const wb = await parseUploadedFile(file);
      setWorkbook(wb);
      configureSheet(wb, 0);
    } catch (err) {
      setDropError(
        err instanceof Error
          ? err.message
          : "Could not parse file. Upload a valid .xlsx or .csv file.",
      );
      setWorkbook(null);
    } finally {
      setParsing(false);
    }
  }

  function handleFileInput(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) void processFile(file);
    e.target.value = "";
  }

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processFile(file);
  }

  async function handleDropImport() {
    if (
      !workbook ||
      !activeSheet ||
      !transformed ||
      emailPartition.newLeads.length === 0 ||
      hasUnresolved
    ) {
      return;
    }
    setUploading(true);
    setDropError(null);
    setDropSuccess(null);

    const leadsPayload = lockedAccount
      ? attachAccountToLeads(
          emailPartition.newLeads,
          lockedAccount.name,
          lockedAccount.platform,
        )
      : emailPartition.newLeads;

    const listLabel = lockedAccount
      ? `${lockedAccount.name} – ${workbook.fileName.replace(/\.(xlsx|csv)$/i, "")}`
      : workbook.fileName.replace(/\.(xlsx|csv)$/i, "");

    try {
      const started = await apiFetch<{ batch_id: number }>("/api/v1/imports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source_list_name: listLabel,
          mapping_id: matchedMappingId,
          file_name: workbook.fileName,
          file_sha256: workbook.fileSha256,
          sheet_name: activeSheet.name,
          mode: "daily",
        }),
      });

      let added = 0;
      let merged = 0;
      let serverSkipped = 0;
      for (let i = 0; i < leadsPayload.length; i += BATCH_SIZE) {
        const chunk = leadsPayload.slice(i, i + BATCH_SIZE);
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
        serverSkipped += res.skipped_existing_email ?? 0;
      }

      await apiFetch(`/api/v1/imports/${started.batch_id}/finish`, {
        method: "POST",
      });

      const totalSkipped = emailPartition.skippedCount + serverSkipped;
      const skippedNote =
        totalSkipped > 0
          ? ` (${totalSkipped} skipped — email already exists)`
          : "";
      const msg = `Imported ${added} new${merged > 0 ? ` & ${merged} merged` : ""} leads${lockedAccount ? ` into ${lockedAccount.name}` : ""}${skippedNote}.`;
      setDropSuccess(msg);
      toast.success(msg, { title: `Import #${started.batch_id} complete` });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["leads"] }),
        queryClient.invalidateQueries({ queryKey: ["linkedin-profiles"] }),
        queryClient.invalidateQueries({ queryKey: ["imports", "history"] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts }),
        queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap }),
      ]);
      setWorkbook(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Upload failed.";
      setDropError(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFeedback(null);

    try {
      const result = await createLead.mutateAsync({
        idempotencyKey: crypto.randomUUID(),
        payload: {
          lead_type: leadType,
          full_name: fullName.trim() || undefined,
          company_name: companyName.trim() || undefined,
          job_title: jobTitle.trim() || undefined,
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
          linkedin_url: linkedinUrl.trim() || undefined,
          country_iso2: countryIso2.trim() ? countryIso2.trim().toUpperCase() : undefined,
          channel: lockedAccount?.platform ?? channel,
          account_id: lockedAccount?.id,
          account_name: lockedAccount?.name,
          status_code: statusCode,
          notes: notes.trim() || undefined,
        },
      });

      const actionLabel =
        result.action === "added"
          ? `Lead added${lockedAccount ? ` to ${lockedAccount.name}` : " to the register"}.`
          : result.action === "merged"
            ? "Matched an existing lead and merged cleanly."
            : "Added and flagged for duplicate review.";
      setFeedback(actionLabel);
      toast.success(actionLabel);
      setFullName("");
      setCompanyName("");
      setJobTitle("");
      setEmail("");
      setPhone("");
      setLinkedinUrl("");
      setCountryIso2("");
      setNotes("");
      void queryClient.invalidateQueries({ queryKey: ["linkedin-profiles"] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save lead.";
      setError(msg);
      toast.error(msg);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-lead-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
          <div>
            <h2 id="add-lead-title" className="text-lg font-semibold text-foreground">
              Add Lead{lockedAccount ? ` — ${lockedAccount.name}` : ""}
            </h2>
            {lockedAccount ? (
              <p className="text-xs capitalize text-[var(--text-secondary)]">
                Assigned automatically to {lockedAccount.name} ({lockedAccount.platform})
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode toggle: Manual Form vs Drag & Drop File */}
        <div className="mt-4 grid grid-cols-2 gap-2 rounded-lg bg-[var(--surface-secondary)]/60 p-1">
          <button
            type="button"
            onClick={() => setMode("manual")}
            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition ${
              mode === "manual"
                ? "bg-[var(--surface)] text-brand-cyan-deep shadow-2xs"
                : "text-[var(--text-secondary)] hover:text-foreground"
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Manual Form
          </button>
          <button
            type="button"
            onClick={() => setMode("drop")}
            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition ${
              mode === "drop"
                ? "bg-[var(--surface)] text-brand-cyan-deep shadow-2xs"
                : "text-[var(--text-secondary)] hover:text-foreground"
            }`}
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Drag &amp; Drop File
          </button>
        </div>

        {mode === "drop" ? (
          <div className="mt-4 space-y-4">
            <label
              onDragEnter={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                setIsDragging(false);
              }}
              onDrop={handleDrop}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition ${
                isDragging
                  ? "border-brand-cyan bg-brand-cyan/10"
                  : "border-[var(--border)] bg-[var(--surface-secondary)]/30 hover:border-brand-cyan/60 hover:bg-[var(--surface-secondary)]/60"
              }`}
            >
              <FileSpreadsheet
                className="h-9 w-9 text-brand-cyan"
                aria-hidden="true"
              />
              <p className="mt-2 text-sm font-semibold text-foreground">
                {parsing
                  ? "Parsing spreadsheet…"
                  : "Drag & drop an Excel (.xlsx) or CSV file here"}
              </p>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                or click to browse · parsed in your browser in safe 200-row batches
              </p>
              <input
                type="file"
                accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={handleFileInput}
                className="sr-only"
              />
            </label>

            {workbook && activeSheet && transformed ? (
              <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-secondary)]/30 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-foreground">
                      {workbook.fileName}
                    </p>
                    <p className="text-[var(--text-secondary)]">
                      {transformed.leads.length} leads ready
                      {lockedAccount ? ` for ${lockedAccount.name}` : ""}
                    </p>
                  </div>
                  {workbook.sheets.length > 1 ? (
                    <select
                      aria-label="Select sheet"
                      value={selectedSheetIndex}
                      onChange={(e) =>
                        configureSheet(workbook, Number(e.target.value))
                      }
                      className="h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs"
                    >
                      {workbook.sheets.map((sh, i) => (
                        <option key={sh.name} value={i}>
                          {sh.name} ({sh.rows.length} rows)
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>

                {/* Unresolved unknown values (never guessed) */}
                {hasUnresolved ? (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2">
                    <p className="flex items-center gap-1.5 font-semibold text-amber-900">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      Resolve unknown values before importing:
                    </p>
                    {transformed.unknownStatuses.map((u) => (
                      <div key={u.raw} className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[11px] text-amber-950">
                          Status: &ldquo;{u.raw}&rdquo; ({u.count})
                        </span>
                        <select
                          value={statusOverrides[u.raw] ?? ""}
                          onChange={(e) =>
                            setStatusOverrides((prev) => ({
                              ...prev,
                              [u.raw]: e.target.value,
                            }))
                          }
                          className="h-7 rounded border border-amber-300 bg-[var(--surface)] px-2 text-xs"
                        >
                          <option value="">Select status…</option>
                          {CANONICAL_STATUSES.map((cs) => (
                            <option key={cs.id} value={cs.id}>
                              {cs.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                    {transformed.unknownCountries.map((u) => (
                      <div key={u.raw} className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[11px] text-amber-950">
                          Country: &ldquo;{u.raw}&rdquo; ({u.count})
                        </span>
                        <input
                          type="text"
                          maxLength={2}
                          placeholder="ISO2 (e.g. PK)"
                          value={countryOverrides[u.raw] ?? ""}
                          onChange={(e) =>
                            setCountryOverrides((prev) => ({
                              ...prev,
                              [u.raw]: e.target.value.toUpperCase(),
                            }))
                          }
                          className="h-7 w-24 rounded border border-amber-300 bg-[var(--surface)] px-2 text-xs uppercase"
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                    <table className="w-full text-left text-[11px]">
                      <thead className="border-b border-[var(--border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)]">
                        <tr>
                          <th className="px-2.5 py-1.5">Name</th>
                          <th className="px-2.5 py-1.5">Company</th>
                          <th className="px-2.5 py-1.5">Country</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {transformed.previewRows.slice(0, 5).map((p, idx) => (
                          <tr key={idx}>
                            <td className="px-2.5 py-1.5 font-medium">
                              {p.cleaned.display_name ?? "—"}
                            </td>
                            <td className="px-2.5 py-1.5 text-[var(--text-secondary)]">
                              {p.cleaned.company ?? "—"}
                            </td>
                            <td className="px-2.5 py-1.5 text-[var(--text-secondary)]">
                              {p.cleaned.country_iso2 ?? "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Existing email check status */}
                {checkingEmails ? (
                  <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                    Checking for existing lead emails…
                  </p>
                ) : emailPartition.skippedCount > 0 ? (
                  <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {emailPartition.newLeads.length > 0
                          ? `${emailPartition.newLeads.length} new leads ready to upload · ${emailPartition.skippedCount} skipped (email already exists)`
                          : `All ${emailPartition.skippedCount} leads in this file already exist (by email). Nothing new to upload.`}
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

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setWorkbook(null)}
                    className="inline-flex h-8 items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    disabled={
                      uploading ||
                      checkingEmails ||
                      hasUnresolved ||
                      emailPartition.newLeads.length === 0
                    }
                    onClick={() => void handleDropImport()}
                    className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-cyan-deep disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    {uploading
                      ? "Uploading…"
                      : checkingEmails
                        ? "Checking emails…"
                        : `Import ${emailPartition.newLeads.length} New Leads`}
                  </button>
                </div>
              </div>
            ) : null}

            {dropError ? (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {dropError}
              </p>
            ) : null}

            {dropSuccess ? (
              <p role="status" className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {dropSuccess}
              </p>
            ) : null}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="lead-type" className="block text-xs font-medium text-foreground">
                  Lead type
                </label>
                <select
                  id="lead-type"
                  value={leadType}
                  onChange={(e) => setLeadType(e.target.value as "person" | "business" | "unknown")}
                  className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-foreground"
                >
                  <option value="person">Person</option>
                  <option value="business">Business</option>
                  <option value="unknown">Unknown</option>
                </select>
              </div>

              <div>
                <label htmlFor="lead-country" className="block text-xs font-medium text-foreground">
                  Country (ISO2)
                </label>
                <input
                  id="lead-country"
                  value={countryIso2}
                  onChange={(e) => setCountryIso2(e.target.value)}
                  maxLength={2}
                  placeholder="PK, AE, US"
                  className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm uppercase text-foreground"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="lead-fullname" className="block text-xs font-medium text-foreground">
                  Full name {leadType === "person" ? "*" : ""}
                </label>
                <input
                  id="lead-fullname"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required={leadType === "person"}
                  placeholder="Ali Khan"
                  className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-foreground"
                />
              </div>

              <div>
                <label htmlFor="lead-company" className="block text-xs font-medium text-foreground">
                  Company {leadType === "business" ? "*" : ""}
                </label>
                <input
                  id="lead-company"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  required={leadType === "business"}
                  placeholder="Acme Corp"
                  className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-foreground"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="lead-email" className="block text-xs font-medium text-foreground">
                  Email
                </label>
                <input
                  id="lead-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ali@acme.com"
                  className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-foreground"
                />
              </div>

              <div>
                <label htmlFor="lead-phone" className="block text-xs font-medium text-foreground">
                  Phone (E.164 preferred)
                </label>
                <input
                  id="lead-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+923001234567"
                  className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-foreground"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="lead-linkedin" className="block text-xs font-medium text-foreground">
                  LinkedIn URL or slug
                </label>
                <input
                  id="lead-linkedin"
                  value={linkedinUrl}
                  onChange={(e) => setLinkedinUrl(e.target.value)}
                  placeholder="https://www.linkedin.com/in/alikhan"
                  className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-foreground"
                />
              </div>

              <div>
                <label htmlFor="lead-title" className="block text-xs font-medium text-foreground">
                  Job title
                </label>
                <input
                  id="lead-title"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="CEO"
                  className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-foreground"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="lead-channel" className="block text-xs font-medium text-foreground">
                  Initial channel
                </label>
                <select
                  id="lead-channel"
                  value={lockedAccount?.platform ?? channel}
                  disabled={Boolean(lockedAccount)}
                  onChange={(e) => setChannel(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm capitalize text-foreground disabled:bg-[var(--surface-secondary)]"
                >
                  {ALLOWED_CHANNELS.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="lead-status" className="block text-xs font-medium text-foreground">
                  Initial status
                </label>
                <select
                  id="lead-status"
                  value={statusCode}
                  onChange={(e) => setStatusCode(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-foreground"
                >
                  {(bootstrap?.statuses ?? []).map((st) => (
                    <option key={st.id} value={st.code}>
                      {st.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="lead-notes" className="block text-xs font-medium text-foreground">
                Notes
              </label>
              <textarea
                id="lead-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-foreground"
              />
            </div>

            {error ? (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </p>
            ) : null}

            {feedback ? (
              <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {feedback}
              </p>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[var(--border)] px-3.5 py-2 text-sm font-medium text-foreground hover:bg-[var(--surface-secondary)]"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={createLead.isPending}
                className="rounded-lg bg-brand-cyan px-4 py-2 text-sm font-semibold text-white hover:bg-brand-cyan-deep disabled:opacity-60"
              >
                {createLead.isPending ? "Saving…" : "Save Lead"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
