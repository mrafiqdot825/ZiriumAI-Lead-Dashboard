import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES, WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { parseIfMatchVersion } from "@/lib/http/cursor";
import { problems, readJsonBody } from "@/lib/http/problem";
import { fetchLeadDetail, parsePositiveIntId } from "@/lib/leads/detail";

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

const patchLeadSchema = z.object({
  full_name: nullableText(300),
  first_name: nullableText(150),
  last_name: nullableText(150),
  display_name: z.string().trim().min(1).max(300).optional(),
  job_title: nullableText(200),
  company_name: nullableText(300),
  country_iso2: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v.toUpperCase()))
    .refine((v) => v === null || /^[A-Z]{2}$/.test(v), "Country must be 2-letter ISO2")
    .nullable()
    .optional(),
  city: nullableText(120),
  area: nullableText(120),
  region_state: nullableText(120),
  industry: nullableText(150),
  fit_tier: nullableText(64),
  lead_strength: nullableText(64),
  suggested_pitch: nullableText(5000),
  owner_user_id: z.number().int().positive().nullable().optional(),
  account_id: z.number().int().positive().nullable().optional(),
  notes: nullableText(20000),
  reply_text: nullableText(20000),
  custom: z.record(z.string(), z.unknown()).optional(),
  do_not_contact: z.boolean().optional(),
  needs_review: z.boolean().optional(),
});

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) {
    return auth.response;
  }

  const { id: rawId } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  if (!leadId) {
    return problems.badRequest("Invalid lead id.", "invalid_id");
  }

  try {
    const detail = await withReadQuery((client) => fetchLeadDetail(client, leadId));
    if (!detail) {
      return problems.notFound("Lead not found.");
    }
    return jsonResponse(request, detail, { cacheClass: "R" });
  } catch {
    return problems.internal("Failed to load lead detail.");
  }
}

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { id: rawId } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  if (!leadId) {
    return problems.badRequest("Invalid lead id.", "invalid_id");
  }

  const expectedVersion = parseIfMatchVersion(request.headers.get("if-match"));
  if (expectedVersion === null) {
    return problems.badRequest(
      'PATCH requires an If-Match header with the current lead version (e.g. If-Match: "3").',
      "missing_if_match",
    );
  }

  const parsed = await readJsonBody(request, patchLeadSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const body = parsed.data;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const lockRes = await client.query<{ version: number; company_id: string | number | null }>(
        `select version, company_id
         from lead
         where id = $1 and deleted_at is null
         for update`,
        [leadId],
      );

      if (lockRes.rows.length === 0) {
        return { kind: "not_found" as const };
      }

      if (lockRes.rows[0].version !== expectedVersion) {
        const currentLead = await fetchLeadDetail(client, leadId);
        return { kind: "conflict" as const, currentLead };
      }

      let nextCompanyId: number | null | undefined = undefined;
      if (body.company_name !== undefined) {
        if (body.company_name === null) {
          nextCompanyId = null;
        } else {
          const existingCo = await client.query<{ id: string | number }>(
            `select id from company where deleted_at is null and lower(name) = lower($1) limit 1`,
            [body.company_name],
          );
          if (existingCo.rows.length > 0) {
            nextCompanyId = Number(existingCo.rows[0].id);
          } else {
            const insertedCo = await client.query<{ id: string | number }>(
              `insert into company (name) values ($1) returning id`,
              [body.company_name],
            );
            nextCompanyId = Number(insertedCo.rows[0].id);
          }
        }
      }

      const sets: string[] = [];
      const values: unknown[] = [];
      const pushSet = (col: string, val: unknown, cast = "") => {
        values.push(val);
        sets.push(`${col} = $${values.length}${cast}`);
      };

      if (body.full_name !== undefined) pushSet("full_name", body.full_name);
      if (body.first_name !== undefined) pushSet("first_name", body.first_name);
      if (body.last_name !== undefined) pushSet("last_name", body.last_name);
      if (body.display_name !== undefined) pushSet("display_name", body.display_name);
      if (body.job_title !== undefined) pushSet("job_title", body.job_title);
      if (nextCompanyId !== undefined) pushSet("company_id", nextCompanyId);
      if (body.country_iso2 !== undefined) pushSet("country_iso2", body.country_iso2);
      if (body.city !== undefined) pushSet("city", body.city);
      if (body.area !== undefined) pushSet("area", body.area);
      if (body.region_state !== undefined) pushSet("region_state", body.region_state);
      if (body.industry !== undefined) pushSet("industry", body.industry);
      if (body.fit_tier !== undefined) pushSet("fit_tier", body.fit_tier);
      if (body.lead_strength !== undefined) pushSet("lead_strength", body.lead_strength);
      if (body.suggested_pitch !== undefined) pushSet("suggested_pitch", body.suggested_pitch);
      if (body.owner_user_id !== undefined) pushSet("owner_user_id", body.owner_user_id);
      if (body.account_id !== undefined) pushSet("account_id", body.account_id);
      if (body.notes !== undefined) pushSet("notes", body.notes);
      if (body.reply_text !== undefined) pushSet("reply_text", body.reply_text);
      if (body.custom !== undefined) pushSet("custom", JSON.stringify(body.custom), "::jsonb");
      if (body.do_not_contact !== undefined) pushSet("do_not_contact", body.do_not_contact);
      if (body.needs_review !== undefined) pushSet("needs_review", body.needs_review);

      if (sets.length > 0) {
        values.push(leadId);
        await client.query(
          `update lead set ${sets.join(", ")} where id = $${values.length}`,
          values,
        );
      }

      const updated = await fetchLeadDetail(client, leadId);
      return { kind: "ok" as const, lead: updated };
    });

    if (outcome.kind === "not_found") {
      return problems.notFound("Lead not found.");
    }
    if (outcome.kind === "conflict") {
      return problems.preconditionFailed(
        "This lead was changed by someone else. Review the latest data and save again.",
        { current_lead: outcome.currentLead },
      );
    }

    return jsonResponse(request, outcome.lead, { cacheClass: "N" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update lead.";
    return problems.unprocessable(message, "lead_update_failed");
  }
}

export async function DELETE(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { id: rawId } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  if (!leadId) {
    return problems.badRequest("Invalid lead id.", "invalid_id");
  }

  try {
    const deleted = await withUserTx(auth.user.id, async (client) => {
      const res = await client.query<{ id: string | number }>(
        `update lead
         set deleted_at = now()
         where id = $1 and deleted_at is null
         returning id`,
        [leadId],
      );
      return res.rows.length > 0;
    });

    if (!deleted) {
      return problems.notFound("Lead not found or already deleted.");
    }
    return jsonResponse(request, { ok: true, id: leadId }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to delete lead.");
  }
}
