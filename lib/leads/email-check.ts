import "server-only";
import type { PoolClient } from "pg";

/**
 * Extracts all normalized lowercase email addresses from an import lead row payload.
 */
export function extractRowEmails(row: Record<string, unknown>): string[] {
  const found = new Set<string>();

  const contacts = row.contacts;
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
    const raw = row[key];
    if (typeof raw === "string") {
      const norm = raw.trim().toLowerCase();
      if (norm.includes("@")) found.add(norm);
    }
  }

  return Array.from(found);
}

/**
 * Checks which of the provided normalized emails already exist on any active lead
 * (deleted_at is null) in either contact_point or lead.primary_email.
 */
export async function findExistingEmails(
  client: PoolClient,
  emails: string[],
): Promise<Set<string>> {
  const normalized = Array.from(
    new Set(
      emails
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.length > 0 && e.includes("@")),
    ),
  );
  if (normalized.length === 0) {
    return new Set<string>();
  }

  const res = await client.query<{ email: string }>(
    `select distinct lower(cp.value_norm) as email
       from contact_point cp
       join lead l on l.id = cp.lead_id
      where cp.kind = 'email'
        and l.deleted_at is null
        and lower(cp.value_norm) = any($1::text[])
     union
     select distinct lower(l.primary_email) as email
       from lead l
      where l.deleted_at is null
        and l.primary_email is not null
        and lower(l.primary_email) = any($1::text[])`,
    [normalized],
  );

  return new Set(res.rows.map((r) => r.email.toLowerCase()));
}

export interface FilterRowsByEmailResult {
  newRows: Record<string, unknown>[];
  skippedCount: number;
  skippedEmails: string[];
}

/**
 * Filters a batch of lead rows so any row whose email already exists in the DB
 * (or duplicates an email seen earlier in the same batch) is skipped.
 * Rows with no email (e.g. LinkedIn-only leads) are kept.
 */
export async function filterNewRowsByEmail(
  client: PoolClient,
  rows: Record<string, unknown>[],
): Promise<FilterRowsByEmailResult> {
  const rowEmails = rows.map((row) => extractRowEmails(row));
  const allEmails: string[] = [];
  for (const list of rowEmails) {
    for (const e of list) allEmails.push(e);
  }

  const existingInDb = await findExistingEmails(client, allEmails);
  const seenInBatch = new Set<string>();

  const newRows: Record<string, unknown>[] = [];
  const skippedEmails: string[] = [];
  let skippedCount = 0;

  for (let i = 0; i < rows.length; i += 1) {
    const emails = rowEmails[i];
    const conflictEmail = emails.find((e) => existingInDb.has(e) || seenInBatch.has(e));
    if (conflictEmail) {
      skippedCount += 1;
      skippedEmails.push(conflictEmail);
      continue;
    }
    for (const e of emails) {
      seenInBatch.add(e);
    }
    newRows.push(rows[i]);
  }

  return { newRows, skippedCount, skippedEmails };
}
