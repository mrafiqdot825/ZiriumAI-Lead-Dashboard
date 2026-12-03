import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { getIdempotencyKey, runWithIdempotency } from "@/lib/http/idempotency";
import { parseQuery, problems, readJsonBody } from "@/lib/http/problem";
import {
  ALLOWED_CHANNELS,
  buildLeadWhereClause,
  buildSortAndCursorSql,
  decodeLeadCursor,
  encodeLeadCursor,
  leadFilterQuerySchema,
  parseLeadFields,
} from "@/lib/leads/filters";
import { findExistingEmails } from "@/lib/leads/email-check";
import { normalizeEmail, normalizeLinkedinSlug, normalizePhone } from "@/lib/leads/normalize";

interface LeadDbRow {
  id: string | number;
  display_name: string;
  full_name_norm: string | null;
  lead_type: "person" | "business" | "unknown";
  company_name: string | null;
  country_iso2: string | null;
  overall_status_id: number | null;
  overall_status_label: string | null;
  primary_email: string | null;
  primary_phone: string | null;
  owner_user_id: string | number | null;
  account_id: string | number | null;
  next_follow_up_on: string | Date | null;
  last_activity_at: string | Date | null;
  needs_review: boolean;
  do_not_contact: boolean;
  flags: string[] | null;
  version: number;
}

function formatDateOnly(value: string | Date | null): string | null {
  if (!value) return null;
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function formatIsoTimestamp(value: string | Date | null): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  return value.toISOString();
}

function mapLeadRow(row: LeadDbRow) {
  return {
    id: Number(row.id),
    display_name: row.display_name,
    lead_type: row.lead_type,
    company_name: row.company_name,
    country_iso2: row.country_iso2,
    overall_status:
      row.overall_status_id !== null && row.overall_status_label !== null
        ? { id: Number(row.overall_status_id), label: row.overall_status_label }
        : null,
    primary_email: row.primary_email,
    primary_phone: row.primary_phone,
    owner_user_id: row.owner_user_id !== null ? Number(row.owner_user_id) : null,
    account_id: row.account_id !== null ? Number(row.account_id) : null,
    next_follow_up_on: formatDateOnly(row.next_follow_up_on),
    last_activity_at: formatIsoTimestamp(row.last_activity_at),
    needs_review: row.needs_review,
    do_not_contact: row.do_not_contact,
    flags: row.flags ?? [],
    version: row.version,
  };
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = parseQuery(request, leadFilterQuerySchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const filters = parsed.data;
  const requestedFields = filters.fields ? parseLeadFields(filters.fields) : null;
  if (filters.fields && !requestedFields) {
    return problems.badRequest("Unknown field name in fields parameter.", "invalid_fields");
  }

  const decodedCursor = filters.cursor
    ? decodeLeadCursor(filters.cursor, filters.sort)
    : null;
  if (filters.cursor && !decodedCursor) {
    return problems.badRequest("Invalid or mismatched pagination cursor.", "invalid_cursor");
  }

  try {
    const payload = await withReadQuery(async (client) => {
      const { whereSql, values } = buildLeadWhereClause(filters);
      const { cursorSql, orderBySql } = buildSortAndCursorSql(
        filters.sort,
        decodedCursor,
        values,
      );

      const fullWhere = cursorSql ? `${whereSql} and ${cursorSql}` : whereSql;
      values.push(filters.limit + 1);
      const limitParam = `$${values.length}`;

      const rowsRes = await client.query<LeadDbRow>(
        `select
           l.id,
           l.display_name,
           l.full_name_norm,
           l.lead_type,
           co.name as company_name,
           l.country_iso2,
           l.overall_status_id,
           st.label as overall_status_label,
           l.primary_email,
           l.primary_phone,
           l.owner_user_id,
           l.account_id,
           l.next_follow_up_on,
           l.last_activity_at,
           l.needs_review,
           l.do_not_contact,
           l.flags,
           l.version
         from lead l
         left join company co on co.id = l.company_id
         left join status st on st.id = l.overall_status_id
         where ${fullWhere}
         order by ${orderBySql}
         limit ${limitParam}`,
        values,
      );

      const hasMore = rowsRes.rows.length > filters.limit;
      const pageRows = hasMore ? rowsRes.rows.slice(0, filters.limit) : rowsRes.rows;

      let nextCursor: string | null = null;
      if (hasMore && pageRows.length > 0) {
        const last = pageRows[pageRows.length - 1];
        const lastId = Number(last.id);
        if (filters.sort === "-id") {
          nextCursor = encodeLeadCursor("-id", lastId);
        } else if (filters.sort === "next_follow_up_on") {
          nextCursor = encodeLeadCursor(
            "next_follow_up_on",
            lastId,
            formatDateOnly(last.next_follow_up_on),
          );
        } else if (filters.sort === "-last_activity_at") {
          nextCursor = encodeLeadCursor(
            "-last_activity_at",
            lastId,
            formatIsoTimestamp(last.last_activity_at),
          );
        } else {
          nextCursor = encodeLeadCursor("full_name_norm", lastId, last.full_name_norm);
        }
      }

      const mapped = pageRows.map((row) => {
        const item = mapLeadRow(row);
        if (!requestedFields) {
          return item;
        }
        const trimmed: Record<string, unknown> = {};
        for (const f of requestedFields) {
          trimmed[f] = item[f];
        }
        return trimmed;
      });

      let estimatedTotal: number | undefined;
      if (filters.count === "estimated") {
        const base = buildLeadWhereClause(filters);
        const countRes = await client.query<{ cnt: number }>(
          `select count(*)::int as cnt from lead l where ${base.whereSql}`,
          base.values,
        );
        estimatedTotal = countRes.rows[0]?.cnt ?? 0;
      }

      return {
        items: mapped,
        next: nextCursor,
        ...(estimatedTotal !== undefined ? { estimated_total: estimatedTotal } : {}),
      };
    });

    return jsonResponse(request, payload, { cacheClass: "R" });
  } catch {
    return problems.internal("Failed to load leads.");
  }
}

const createLeadSchema = z.object({
  lead_type: z.enum(["person", "business", "unknown"]).default("person"),
  full_name: z.string().trim().max(300).optional(),
  first_name: z.string().trim().max(150).optional(),
  last_name: z.string().trim().max(150).optional(),
  job_title: z.string().trim().max(200).optional(),
  company_name: z.string().trim().max(300).optional(),
  email: z.string().trim().max(320).optional(),
  phone: z.string().trim().max(64).optional(),
  linkedin_url: z.string().trim().max(300).optional(),
  country_iso2: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/, "Country must be 2-letter ISO2")
    .transform((v) => v.toUpperCase())
    .optional(),
  city: z.string().trim().max(120).optional(),
  industry: z.string().trim().max(150).optional(),
  notes: z.string().trim().max(20000).optional(),
  channel: z.enum(ALLOWED_CHANNELS).optional(),
  status_code: z.string().trim().max(64).optional(),
  account_id: z.number().int().positive().optional(),
  account_name: z.string().trim().max(120).optional(),
  tags: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
});

export async function POST(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES, isWrite: true });
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = await readJsonBody(request, createLeadSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const input = parsed.data;
  if (auth.user.role === "marketing" && !input.account_id && !input.account_name) {
    return problems.forbidden(
      "Marketing users can only add leads to their assigned account.",
    );
  }
  const fullName =
    input.full_name ||
    [input.first_name, input.last_name].filter(Boolean).join(" ").trim() ||
    undefined;

  if (input.lead_type === "person" && !fullName && !input.first_name) {
    return problems.badRequest("A person lead requires a full name or first name.", "missing_name");
  }
  if (input.lead_type === "business" && !input.company_name) {
    return problems.badRequest("A business lead requires a company name.", "missing_company");
  }

  const contacts: Array<{
    kind: string;
    value_norm: string;
    value_raw: string;
    label: string | null;
    generic: boolean;
    strong: boolean;
    flags: string[];
  }> = [];
  const flags: string[] = [];

  if (input.email) {
    const normalized = normalizeEmail(input.email);
    if (!normalized) {
      return problems.badRequest("Invalid email address.", "invalid_email");
    }
    contacts.push({ kind: "email", label: null, ...normalized });
    flags.push(...normalized.flags);
  }

  if (input.phone) {
    const normalized = normalizePhone(input.phone);
    if (!normalized) {
      return problems.badRequest("Invalid phone number.", "invalid_phone");
    }
    contacts.push({ kind: "phone", label: null, ...normalized });
    flags.push(...normalized.flags);
  }

  const linkedinSlug = input.linkedin_url ? normalizeLinkedinSlug(input.linkedin_url) : null;
  if (input.linkedin_url && !linkedinSlug) {
    return problems.badRequest("Invalid LinkedIn profile URL or slug.", "invalid_linkedin");
  }

  const displayName =
    fullName || input.company_name || contacts[0]?.value_norm || linkedinSlug || "Unnamed lead";

  const channels: Record<string, Record<string, unknown>> = {};
  if (input.channel) {
    channels[input.channel] = {
      status: input.status_code ?? "not_contacted",
      status_raw: input.status_code ?? "Not contacted",
      status_confidence: "high",
      account: input.account_name ?? null,
      date_source: "manual",
    };
  }

  const upsertPayload = {
    lead_type: input.lead_type,
    full_name: fullName ?? null,
    first_name: input.first_name ?? (fullName ? fullName.split(/\s+/)[0] : null),
    last_name: input.last_name ?? null,
    display_name: displayName,
    job_title: input.job_title ?? null,
    linkedin_slug: linkedinSlug,
    country_iso2: input.country_iso2 ?? null,
    city: input.city ?? null,
    industry: input.industry ?? null,
    notes: input.notes ?? null,
    company: input.company_name ? { name: input.company_name } : {},
    contacts,
    channels,
    tags: input.tags ?? [],
    flags: Array.from(new Set(flags)),
    source: {
      source_list: "manual",
      file: "manual",
      sheet: "manual",
      row: 1,
    },
  };

  const idempotencyKey = getIdempotencyKey(request);

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      let resolvedAccount: {
        id: number;
        name: string;
        owner_user_id: number | null;
      } | null = null;

      if (input.account_id) {
        const accRes = await client.query<{
          id: string | number;
          name: string;
          owner_user_id: string | number | null;
        }>(`select id, name, owner_user_id from account where id = $1`, [input.account_id]);
        if (accRes.rows[0]) {
          resolvedAccount = {
            id: Number(accRes.rows[0].id),
            name: accRes.rows[0].name,
            owner_user_id:
              accRes.rows[0].owner_user_id !== null ? Number(accRes.rows[0].owner_user_id) : null,
          };
        }
      } else if (input.account_name) {
        const accRes = await client.query<{
          id: string | number;
          name: string;
          owner_user_id: string | number | null;
        }>(
          `select id, name, owner_user_id from account where lower(name) = lower($1) limit 1`,
          [input.account_name],
        );
        if (accRes.rows[0]) {
          resolvedAccount = {
            id: Number(accRes.rows[0].id),
            name: accRes.rows[0].name,
            owner_user_id:
              accRes.rows[0].owner_user_id !== null ? Number(accRes.rows[0].owner_user_id) : null,
          };
        }
      }

      if (auth.user.role === "marketing") {
        if (!resolvedAccount) {
          return {
            forbidden: "Marketing users can only add leads to an existing assigned account.",
          } as const;
        }
        const isOwner = resolvedAccount.owner_user_id === auth.user.id;
        let isMember = false;
        if (!isOwner) {
          const memRes = await client.query(
            `select 1 from account_member where account_id = $1 and user_id = $2`,
            [resolvedAccount.id, auth.user.id],
          );
          isMember = memRes.rows.length > 0;
        }
        if (!isOwner && !isMember) {
          return {
            forbidden: "You are not assigned to this account.",
          } as const;
        }
      }

      if (resolvedAccount && input.channel && channels[input.channel]) {
        channels[input.channel].account = resolvedAccount.name;
      }

      const emailContact = contacts.find((c) => c.kind === "email");
      if (emailContact) {
        const existing = await findExistingEmails(client, [emailContact.value_norm]);
        if (existing.has(emailContact.value_norm.toLowerCase())) {
          return {
            forbidden: null,
            conflict: `A lead with email "${emailContact.value_norm}" already exists and was not uploaded.`,
          } as const;
        }
      }

      const result = await runWithIdempotency(
        client,
        {
          userId: auth.user.id,
          key: idempotencyKey,
          method: "POST",
          path: "/api/v1/leads",
        },
        async () => {
          const upsertRes = await client.query<{ lead_id: string | number; action: string }>(
            `select lead_id, action from lead_upsert($1::jsonb, null)`,
            [JSON.stringify(upsertPayload)],
          );
          const leadId = Number(upsertRes.rows[0].lead_id);
          const action = upsertRes.rows[0].action;

          if (resolvedAccount) {
            await client.query(
              `update lead
                  set account_id = $2,
                      owner_user_id = coalesce(owner_user_id, $3)
                where id = $1`,
              [leadId, resolvedAccount.id, resolvedAccount.owner_user_id],
            );
          }

          const leadRes = await client.query<LeadDbRow>(
            `select
               l.id, l.display_name, l.full_name_norm, l.lead_type,
               co.name as company_name, l.country_iso2,
               l.overall_status_id, st.label as overall_status_label,
               l.primary_email, l.primary_phone,
               l.owner_user_id, l.account_id,
               l.next_follow_up_on, l.last_activity_at,
               l.needs_review, l.do_not_contact, l.flags, l.version
             from lead l
             left join company co on co.id = l.company_id
             left join status st on st.id = l.overall_status_id
             where l.id = $1`,
            [leadId],
          );

          return {
            status: 201,
            body: {
              id: leadId,
              action,
              lead: leadRes.rows[0] ? mapLeadRow(leadRes.rows[0]) : null,
            },
          };
        },
      );

      return { forbidden: null, conflict: null, ...result } as const;
    });

    if (outcome.forbidden) {
      return problems.forbidden(outcome.forbidden);
    }
    if (outcome.conflict) {
      return problems.conflict(outcome.conflict, "email_already_exists");
    }

    return jsonResponse(request, outcome.body, {
      cacheClass: "N",
      status: outcome.status,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create lead.";
    return problems.unprocessable(message, "lead_upsert_failed");
  }
}
