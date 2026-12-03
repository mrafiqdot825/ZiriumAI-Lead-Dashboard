import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { findExistingEmails } from "@/lib/leads/email-check";

const checkEmailsSchema = z.object({
  emails: z.array(z.string().trim().max(320)).max(1000),
});

export async function POST(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, checkEmailsSchema);
  if (!parsed.ok) return parsed.response;

  if (parsed.data.emails.length === 0) {
    return jsonResponse(request, { existing: [] }, { cacheClass: "N" });
  }

  try {
    const existingSet = await withReadQuery((client) =>
      findExistingEmails(client, parsed.data.emails),
    );
    return jsonResponse(
      request,
      { existing: Array.from(existingSet) },
      { cacheClass: "N" },
    );
  } catch {
    return problems.internal("Failed to check existing lead emails.");
  }
}
