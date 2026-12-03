import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function collectFiles(dir: string, predicate: (filePath: string) => boolean): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, predicate));
    } else if (predicate(full)) {
      results.push(full);
    }
  }
  return results;
}

describe("Release 1 Automated Safety & Cache-Control Gates (PLAN Phase 8)", () => {
  it("every GET route in app/api/v1 sets explicit Cache-Control and calls connection()", () => {
    const apiRoot = path.join(ROOT, "app", "api", "v1");
    const routeFiles = collectFiles(apiRoot, (p) => p.endsWith("/route.ts"));
    expect(routeFiles.length).toBeGreaterThan(20);

    const missingCache: string[] = [];
    const missingConnection: string[] = [];

    for (const file of routeFiles) {
      const src = fs.readFileSync(file, "utf8");
      const exportsGet = /export\s+async\s+function\s+GET\s*\(/.test(src);
      if (!exportsGet) continue;

      const rel = path.relative(ROOT, file);
      const hasCacheControl =
        src.includes("jsonResponse(") ||
        src.includes("CACHE_CONTROL_HEADERS") ||
        /["']Cache-Control["']\s*:/.test(src);
      if (!hasCacheControl) {
        missingCache.push(rel);
      }

      const callsConnection = src.includes("await connection()");
      if (!callsConnection) {
        missingConnection.push(rel);
      }
    }

    expect(missingCache).toEqual([]);
    expect(missingConnection).toEqual([]);
  });

  it("contains zero outbound email/WhatsApp/LinkedIn send SDKs or API calls", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(ROOT, "package.json"), "utf8"),
    ) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };

    const allDeps = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ];
    const forbiddenSendPkgs = [
      "nodemailer",
      "@sendgrid/mail",
      "resend",
      "twilio",
      "postmark",
      "mailgun.js",
      "@aws-sdk/client-ses",
      "whatsapp-web.js",
    ];
    for (const bad of forbiddenSendPkgs) {
      expect(allDeps).not.toContain(bad);
    }

    const sourceFiles = [
      ...collectFiles(path.join(ROOT, "app"), (p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(".test.ts")),
      ...collectFiles(path.join(ROOT, "lib"), (p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(".test.ts")),
      ...collectFiles(path.join(ROOT, "components"), (p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(".test.ts")),
    ];

    const forbiddenPatterns = [
      /api\.linkedin\.com\/v2\/ugcPosts/i,
      /graph\.facebook\.com\/.*\/messages/i,
      /api\.sendgrid\.com/i,
      /api\.resend\.com/i,
      /smtp:\/\//i,
    ];

    const violations: string[] = [];
    for (const file of sourceFiles) {
      const src = fs.readFileSync(file, "utf8");
      for (const re of forbiddenPatterns) {
        if (re.test(src)) {
          violations.push(`${path.relative(ROOT, file)} matched ${re.source}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("contains zero AI/LLM SDK dependencies or API calls", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(ROOT, "package.json"), "utf8"),
    ) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };

    const allDeps = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ];
    const forbiddenAiPkgs = [
      "openai",
      "@anthropic-ai/sdk",
      "@google/genai",
      "@google/generative-ai",
      "ai",
      "langchain",
      "@langchain/core",
    ];
    for (const bad of forbiddenAiPkgs) {
      expect(allDeps).not.toContain(bad);
    }

    const sourceFiles = [
      ...collectFiles(path.join(ROOT, "app"), (p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(".test.ts")),
      ...collectFiles(path.join(ROOT, "lib"), (p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(".test.ts")),
      ...collectFiles(path.join(ROOT, "components"), (p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(".test.ts")),
    ];

    const forbiddenEndpoints = [
      /api\.openai\.com/i,
      /api\.anthropic\.com/i,
      /generativelanguage\.googleapis\.com/i,
    ];

    const violations: string[] = [];
    for (const file of sourceFiles) {
      const src = fs.readFileSync(file, "utf8");
      for (const re of forbiddenEndpoints) {
        if (re.test(src)) {
          violations.push(`${path.relative(ROOT, file)} matched ${re.source}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("never imports Supabase JS client or references anon/service_role keys in app code", () => {
    const sourceFiles = [
      ...collectFiles(path.join(ROOT, "app"), (p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(".test.ts")),
      ...collectFiles(path.join(ROOT, "lib"), (p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(".test.ts")),
      ...collectFiles(path.join(ROOT, "components"), (p) => /\.(ts|tsx)$/.test(p) && !p.endsWith(".test.ts")),
    ];

    const violations: string[] = [];
    for (const file of sourceFiles) {
      const src = fs.readFileSync(file, "utf8");
      if (
        src.includes("@supabase/supabase-js") ||
        src.includes("NEXT_PUBLIC_SUPABASE_ANON_KEY") ||
        src.includes("SUPABASE_SERVICE_ROLE_KEY")
      ) {
        violations.push(path.relative(ROOT, file));
      }
    }
    expect(violations).toEqual([]);
  });
});
