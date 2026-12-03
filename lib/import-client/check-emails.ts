import { apiFetch } from "@/lib/api/queries";

const CHECK_CHUNK_SIZE = 500;

export function extractLeadEmailsClient(lead: Record<string, unknown>): string[] {
  const found = new Set<string>();
  const contacts = lead.contacts;
  if (Array.isArray(contacts)) {
    for (const c of contacts) {
      if (c && typeof c === "object") {
        const rec = c as Record<string, unknown>;
        if (rec.kind === "email") {
          const val =
            typeof rec.value_norm === "string"
              ? rec.value_norm
              : typeof rec.value_raw === "string"
                ? rec.value_raw
                : null;
          if (val) {
            const norm = val.trim().toLowerCase();
            if (norm.includes("@")) found.add(norm);
          }
        }
      }
    }
  }
  for (const key of ["email", "primary_email"] as const) {
    const raw = lead[key];
    if (typeof raw === "string") {
      const norm = raw.trim().toLowerCase();
      if (norm.includes("@")) found.add(norm);
    }
  }
  return Array.from(found);
}

/**
 * Checks a list of parsed leads against POST /api/v1/leads/check-emails in chunks.
 * Returns the Set of normalized lowercase emails that already exist in the DB.
 */
export async function fetchExistingEmailsForLeads(
  leads: Record<string, unknown>[],
  signal?: AbortSignal,
): Promise<Set<string>> {
  const uniqueEmails = Array.from(
    new Set(leads.flatMap((lead) => extractLeadEmailsClient(lead))),
  );
  if (uniqueEmails.length === 0) return new Set<string>();

  const existing = new Set<string>();
  for (let i = 0; i < uniqueEmails.length; i += CHECK_CHUNK_SIZE) {
    if (signal?.aborted) break;
    const chunk = uniqueEmails.slice(i, i + CHECK_CHUNK_SIZE);
    const res = await apiFetch<{ existing: string[] }>("/api/v1/leads/check-emails", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ emails: chunk }),
      signal,
    });
    for (const email of res.existing ?? []) {
      existing.add(email.toLowerCase());
    }
  }
  return existing;
}

export interface PartitionLeadsByEmailResult {
  newLeads: Record<string, unknown>[];
  skippedCount: number;
  skippedEmails: string[];
}

/**
 * Partitions leads into newLeads (not in existingInDb and first occurrence in file)
 * and skipped existing/duplicate-in-file leads.
 */
export function partitionLeadsByEmail(
  leads: Record<string, unknown>[],
  existingInDb: Set<string>,
): PartitionLeadsByEmailResult {
  const seenInFile = new Set<string>();
  const newLeads: Record<string, unknown>[] = [];
  const skippedEmails: string[] = [];
  let skippedCount = 0;

  for (const lead of leads) {
    const emails = extractLeadEmailsClient(lead);
    const conflict = emails.find((e) => existingInDb.has(e) || seenInFile.has(e));
    if (conflict) {
      skippedCount += 1;
      skippedEmails.push(conflict);
      continue;
    }
    for (const e of emails) seenInFile.add(e);
    newLeads.push(lead);
  }

  return { newLeads, skippedCount, skippedEmails };
}
