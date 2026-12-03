import { connection } from "next/server";
import { z } from "zod";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { parsePositiveIntId } from "@/lib/leads/detail";

const eraseSchema = z.object({
  confirm_name: z.string().trim().min(1).max(300),
});

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]/erase">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: ADMIN_ONLY_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  if (!leadId) return problems.badRequest("Invalid lead id.", "invalid_id");

  const parsed = await readJsonBody(request, eraseSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const existing = await client.query<{ display_name: string }>(
        `select display_name from lead where id = $1`,
        [leadId],
      );
      if (existing.rows.length === 0) {
        return "not_found" as const;
      }

      const expected = existing.rows[0].display_name.trim().toLowerCase();
      const provided = parsed.data.confirm_name.trim().toLowerCase();
      if (expected !== provided) {
        return "name_mismatch" as const;
      }

      await client.query(`select erase_lead($1, $2)`, [leadId, auth.user.id]);
      return "ok" as const;
    });

    if (outcome === "not_found") return problems.notFound("Lead not found.");
    if (outcome === "name_mismatch") {
      return problems.badRequest(
        "Confirmation name does not match the lead's display name.",
        "confirm_name_mismatch",
      );
    }

    return jsonResponse(request, { ok: true, erased_id: leadId }, { cacheClass: "N" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to erase lead.";
    return problems.unprocessable(message, "erase_failed");
  }
}
