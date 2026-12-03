import {
  buildClearSessionCookieHeader,
  deleteSession,
  extractSessionTokenFromRequest,
} from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/cache";

export async function POST(request: Request) {
  const token = extractSessionTokenFromRequest(request);
  if (token) {
    try {
      await deleteSession(token);
    } catch {
      // Clear cookie even if session was already removed
    }
  }

  return jsonResponse(
    request,
    { ok: true },
    {
      cacheClass: "N",
      headers: {
        "Set-Cookie": buildClearSessionCookieHeader(),
      },
    },
  );
}
