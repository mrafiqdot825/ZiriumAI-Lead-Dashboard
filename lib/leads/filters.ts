import { z } from "zod";
import { decodeCursor, encodeCursor } from "@/lib/http/cursor";

export const ALLOWED_CHANNELS = [
  "linkedin",
  "email",
  "phone",
  "whatsapp",
  "instagram",
  "facebook",
  "other",
] as const;

export type LeadChannel = (typeof ALLOWED_CHANNELS)[number];

export const ALLOWED_SORTS = [
  "-id",
  "next_follow_up_on",
  "-last_activity_at",
  "full_name_norm",
] as const;

export type LeadSort = (typeof ALLOWED_SORTS)[number];

export const ALLOWED_LEAD_FIELDS = [
  "id",
  "display_name",
  "lead_type",
  "company_name",
  "country_iso2",
  "overall_status",
  "primary_email",
  "primary_phone",
  "owner_user_id",
  "account_id",
  "next_follow_up_on",
  "last_activity_at",
  "needs_review",
  "do_not_contact",
  "flags",
  "version",
] as const;

export type LeadListField = (typeof ALLOWED_LEAD_FIELDS)[number];

const positiveIntString = z
  .string()
  .regex(/^\d+$/, "Must be a positive integer")
  .transform((v) => Number(v))
  .refine((n) => Number.isSafeInteger(n) && n > 0, "Must be a positive integer");

const boolString = z
  .enum(["true", "false"])
  .transform((v) => v === "true");

export const leadFilterQuerySchema = z.object({
  account: positiveIntString.optional(),
  source_list: positiveIntString.optional(),
  status: positiveIntString.optional(),
  channel: z.enum(ALLOWED_CHANNELS).optional(),
  country: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/, "Country must be a 2-letter ISO2 code")
    .transform((v) => v.toUpperCase())
    .optional(),
  owner: positiveIntString.optional(),
  tag: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .transform((v) => v.toLowerCase())
    .optional(),
  flag: z.string().trim().min(1).max(64).optional(),
  needs_review: boolString.optional(),
  do_not_contact: boolString.optional(),
  email_missing: boolString.optional(),
  due_before: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "due_before must be YYYY-MM-DD")
    .optional(),
  q: z.string().trim().min(1).max(120).optional(),
  sort: z.enum(ALLOWED_SORTS).optional().default("-id"),
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .refine((n) => n >= 1 && n <= 200, "limit must be between 1 and 200")
    .optional()
    .default(50),
  cursor: z.string().max(512).optional(),
  fields: z.string().max(400).optional(),
  count: z.enum(["estimated"]).optional(),
});

export type LeadFilterQuery = z.infer<typeof leadFilterQuerySchema>;

const cursorSchema = z.object({
  s: z.enum(ALLOWED_SORTS),
  id: z.number().int().positive(),
  v: z.string().nullable().optional(),
});

export type LeadCursorPayload = z.infer<typeof cursorSchema>;

export function encodeLeadCursor(sort: LeadSort, id: number, v?: string | null): string {
  return encodeCursor(v === undefined ? { s: sort, id } : { s: sort, id, v });
}

export function decodeLeadCursor(cursor: string, expectedSort: LeadSort): LeadCursorPayload | null {
  const decoded = decodeCursor(cursor, cursorSchema);
  if (!decoded || decoded.s !== expectedSort) {
    return null;
  }
  return decoded;
}

export function parseLeadFields(rawFields: string | undefined): LeadListField[] | null {
  if (!rawFields) {
    return null;
  }
  const allowSet = new Set<string>(ALLOWED_LEAD_FIELDS);
  const parts = rawFields
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return null;
  }
  for (const part of parts) {
    if (!allowSet.has(part)) {
      return null;
    }
  }
  return parts as LeadListField[];
}

export interface BuiltWhereClause {
  whereSql: string;
  values: unknown[];
}

export function buildLeadWhereClause(
  filters: Pick<
    LeadFilterQuery,
    | "account"
    | "source_list"
    | "status"
    | "channel"
    | "country"
    | "owner"
    | "tag"
    | "flag"
    | "needs_review"
    | "do_not_contact"
    | "email_missing"
    | "due_before"
    | "q"
  >,
): BuiltWhereClause {
  const conditions: string[] = ["l.deleted_at is null"];
  const values: unknown[] = [];

  const push = (val: unknown): string => {
    values.push(val);
    return `$${values.length}`;
  };

  if (filters.account !== undefined) {
    conditions.push(`l.account_id = ${push(filters.account)}`);
  }

  if (filters.source_list !== undefined) {
    const p = push(filters.source_list);
    conditions.push(
      `exists (select 1 from lead_source ls where ls.lead_id = l.id and ls.source_list_id = ${p})`,
    );
  }

  if (filters.status !== undefined && filters.channel !== undefined) {
    const pCh = push(filters.channel);
    const pSt = push(filters.status);
    conditions.push(
      `exists (select 1 from lead_channel lc where lc.lead_id = l.id and lc.channel = ${pCh} and lc.status_id = ${pSt})`,
    );
  } else if (filters.status !== undefined) {
    conditions.push(`l.overall_status_id = ${push(filters.status)}`);
  } else if (filters.channel !== undefined) {
    const pCh = push(filters.channel);
    conditions.push(
      `exists (select 1 from lead_channel lc where lc.lead_id = l.id and lc.channel = ${pCh})`,
    );
  }

  if (filters.country !== undefined) {
    conditions.push(`l.country_iso2 = ${push(filters.country)}`);
  }

  if (filters.owner !== undefined) {
    conditions.push(`l.owner_user_id = ${push(filters.owner)}`);
  }

  if (filters.tag !== undefined) {
    const pTag = push(filters.tag);
    conditions.push(
      `exists (select 1 from lead_tag lt join tag t on t.id = lt.tag_id where lt.lead_id = l.id and t.name = ${pTag})`,
    );
  }

  if (filters.flag !== undefined) {
    conditions.push(`l.flags @> array[${push(filters.flag)}]::text[]`);
  }

  if (filters.needs_review !== undefined) {
    conditions.push(`l.needs_review = ${push(filters.needs_review)}`);
  }

  if (filters.do_not_contact !== undefined) {
    conditions.push(`l.do_not_contact = ${push(filters.do_not_contact)}`);
  }

  if (filters.email_missing === true) {
    conditions.push(`l.primary_email is null`);
  }

  if (filters.due_before !== undefined) {
    const pDate = push(filters.due_before);
    conditions.push(`l.next_follow_up_on is not null and l.next_follow_up_on <= ${pDate}::date`);
  }

  if (filters.q !== undefined) {
    const pattern = `%${filters.q.toLowerCase()}%`;
    const p = push(pattern);
    conditions.push(
      `(l.full_name_norm ilike ${p} or l.display_name ilike ${p} or exists (select 1 from contact_point cp where cp.lead_id = l.id and cp.kind in ('email', 'phone') and cp.value_norm ilike ${p}))`,
    );
  }

  return {
    whereSql: conditions.join(" and "),
    values,
  };
}

export function buildSortAndCursorSql(
  sort: LeadSort,
  cursor: LeadCursorPayload | null,
  values: unknown[],
): { cursorSql: string | null; orderBySql: string } {
  const push = (val: unknown): string => {
    values.push(val);
    return `$${values.length}`;
  };

  if (sort === "-id") {
    return {
      orderBySql: "l.id desc",
      cursorSql: cursor ? `l.id < ${push(cursor.id)}` : null,
    };
  }

  if (sort === "next_follow_up_on") {
    if (!cursor) {
      return { orderBySql: "l.next_follow_up_on asc nulls last, l.id asc", cursorSql: null };
    }
    if (cursor.v === null || cursor.v === undefined) {
      return {
        orderBySql: "l.next_follow_up_on asc nulls last, l.id asc",
        cursorSql: `(l.next_follow_up_on is null and l.id > ${push(cursor.id)})`,
      };
    }
    const pV = push(cursor.v);
    const pId = push(cursor.id);
    return {
      orderBySql: "l.next_follow_up_on asc nulls last, l.id asc",
      cursorSql: `(l.next_follow_up_on is null or l.next_follow_up_on > ${pV}::date or (l.next_follow_up_on = ${pV}::date and l.id > ${pId}))`,
    };
  }

  if (sort === "-last_activity_at") {
    if (!cursor) {
      return { orderBySql: "l.last_activity_at desc nulls last, l.id desc", cursorSql: null };
    }
    if (cursor.v === null || cursor.v === undefined) {
      return {
        orderBySql: "l.last_activity_at desc nulls last, l.id desc",
        cursorSql: `(l.last_activity_at is null and l.id < ${push(cursor.id)})`,
      };
    }
    const pV = push(cursor.v);
    const pId = push(cursor.id);
    return {
      orderBySql: "l.last_activity_at desc nulls last, l.id desc",
      cursorSql: `(l.last_activity_at is null or l.last_activity_at < ${pV}::timestamptz or (l.last_activity_at = ${pV}::timestamptz and l.id < ${pId}))`,
    };
  }

  // full_name_norm
  if (!cursor) {
    return { orderBySql: "l.full_name_norm asc nulls last, l.id asc", cursorSql: null };
  }
  if (cursor.v === null || cursor.v === undefined) {
    return {
      orderBySql: "l.full_name_norm asc nulls last, l.id asc",
      cursorSql: `(l.full_name_norm is null and l.id > ${push(cursor.id)})`,
    };
  }
  const pV = push(cursor.v);
  const pId = push(cursor.id);
  return {
    orderBySql: "l.full_name_norm asc nulls last, l.id asc",
    cursorSql: `(l.full_name_norm is null or l.full_name_norm > ${pV} or (l.full_name_norm = ${pV} and l.id > ${pId}))`,
  };
}
