import { z } from "zod";

export const DEFAULT_MAX_BODY_BYTES = 1_048_576; // 1 MB

export interface ProblemDetail {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
  [key: string]: unknown;
}

export function problemResponse(
  status: number,
  title: string,
  detail: string,
  code: string,
  extra?: Record<string, unknown>,
  extraHeaders?: Record<string, string>,
): Response {
  const payload: ProblemDetail = {
    type: `https://lead-dashboard.internal/problems/${code}`,
    title,
    status,
    detail,
    code,
    ...extra,
  };

  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/problem+json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export const problems = {
  badRequest: (detail: string, code = "bad_request", extra?: Record<string, unknown>) =>
    problemResponse(400, "Bad Request", detail, code, extra),

  unauthorized: (detail = "Authentication required.", code = "unauthorized") =>
    problemResponse(401, "Unauthorized", detail, code),

  forbidden: (detail = "You do not have permission to perform this action.", code = "forbidden") =>
    problemResponse(403, "Forbidden", detail, code),

  notFound: (detail = "Resource not found.", code = "not_found") =>
    problemResponse(404, "Not Found", detail, code),

  conflict: (detail: string, code = "conflict", extra?: Record<string, unknown>) =>
    problemResponse(409, "Conflict", detail, code, extra),

  preconditionFailed: (detail: string, extra?: Record<string, unknown>) =>
    problemResponse(412, "Precondition Failed", detail, "version_conflict", extra),

  payloadTooLarge: (detail = "Request body exceeds the maximum allowed size.", code = "payload_too_large") =>
    problemResponse(413, "Payload Too Large", detail, code),

  unprocessable: (detail: string, code = "unprocessable_entity", extra?: Record<string, unknown>) =>
    problemResponse(422, "Unprocessable Entity", detail, code, extra),

  tooManyRequests: (retryAfterSeconds: number, detail = "Too many write requests. Please slow down.") =>
    problemResponse(
      429,
      "Too Many Requests",
      detail,
      "rate_limited",
      { retry_after: retryAfterSeconds },
      { "Retry-After": String(retryAfterSeconds) },
    ),

  internal: (detail = "An unexpected server error occurred.", code = "internal_error") =>
    problemResponse(500, "Internal Server Error", detail, code),

  serviceUnavailable: (detail = "Service temporarily unavailable.", code = "service_unavailable") =>
    problemResponse(503, "Service Unavailable", detail, code),
};

export type ParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; response: Response };

export async function readJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  options?: { maxBytes?: number },
): Promise<ParseResult<T>> {
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_BODY_BYTES;

  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        response: problems.payloadTooLarge(`Request body exceeds ${maxBytes} bytes.`),
      };
    }
  }

  let rawBytes: ArrayBuffer;
  try {
    rawBytes = await request.arrayBuffer();
  } catch {
    return { ok: false, response: problems.badRequest("Could not read request body.", "invalid_body") };
  }

  if (rawBytes.byteLength > maxBytes) {
    return {
      ok: false,
      response: problems.payloadTooLarge(`Request body exceeds ${maxBytes} bytes.`),
    };
  }

  const text = new TextDecoder("utf-8").decode(rawBytes);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(text);
  } catch {
    return { ok: false, response: problems.badRequest("Request body must be valid JSON.", "invalid_json") };
  }

  const result = schema.safeParse(parsedJson);
  if (!result.success) {
    return {
      ok: false,
      response: problems.badRequest("Validation failed.", "validation_error", {
        issues: result.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      }),
    };
  }

  return { ok: true, data: result.data };
}

export function parseQuery<T>(request: Request, schema: z.ZodType<T>): ParseResult<T> {
  const url = new URL(request.url);
  const raw: Record<string, string> = {};
  for (const [key, value] of url.searchParams.entries()) {
    raw[key] = value;
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    return {
      ok: false,
      response: problems.badRequest("Invalid query parameters.", "invalid_query", {
        issues: result.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      }),
    };
  }
  return { ok: true, data: result.data };
}
