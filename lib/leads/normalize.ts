const GENERIC_EMAIL_LOCAL_PARTS = new Set([
  "info",
  "sales",
  "support",
  "admin",
  "contact",
  "hello",
  "office",
  "help",
  "team",
  "hr",
  "careers",
  "marketing",
  "enquiries",
  "inquiries",
  "noreply",
  "no-reply",
]);

export function normalizeEmail(raw: string): {
  value_norm: string;
  value_raw: string;
  generic: boolean;
  strong: boolean;
  flags: string[];
} | null {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lower)) {
    return null;
  }
  const local = lower.split("@")[0] ?? "";
  const generic = GENERIC_EMAIL_LOCAL_PARTS.has(local);
  return {
    value_norm: lower,
    value_raw: trimmed,
    generic,
    strong: !generic,
    flags: generic ? ["email_generic"] : [],
  };
}

export function normalizePhone(raw: string): {
  value_norm: string;
  value_raw: string;
  generic: boolean;
  strong: boolean;
  flags: string[];
} | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (hasPlus && /^[1-9][0-9]{6,14}$/.test(digits)) {
    return {
      value_norm: `+${digits}`,
      value_raw: trimmed,
      generic: false,
      strong: true,
      flags: [],
    };
  }
  if (/^[0-9]{5,20}$/.test(digits)) {
    return {
      value_norm: `nat:${digits}`,
      value_raw: trimmed,
      generic: false,
      strong: false,
      flags: ["phone_country_unknown"],
    };
  }
  return null;
}

export function normalizeLinkedinSlug(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const match = trimmed.match(/linkedin\.com\/in\/([^/?#]+)/i);
  if (match && match[1]) {
    return decodeURIComponent(match[1]).trim().toLowerCase().replace(/\/+$/, "");
  }
  if (/^[a-zA-Z0-9._%-]{2,120}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return null;
}
