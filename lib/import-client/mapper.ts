import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import countryMapJson from "@/json-mapping/config/country_map.json";
import fieldAliasesJson from "@/json-mapping/config/field_aliases.json";
import statusMapJson from "@/json-mapping/config/status_map.json";
import valueRulesJson from "@/json-mapping/config/value_rules.json";
import type { CellValue, ParsedSheet, SheetRow } from "./parse-file";

export type MatchConfidence = "high" | "medium" | "low";

export const TARGET_FIELDS = [
  { key: "ignore", label: "— Ignore column —" },
  { key: "full_name", label: "Full Name" },
  { key: "first_name", label: "First Name" },
  { key: "last_name", label: "Last Name" },
  { key: "job_title", label: "Job Title" },
  { key: "company_name", label: "Company Name" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "linkedin_url", label: "LinkedIn Profile URL" },
  { key: "company_linkedin", label: "Company LinkedIn URL" },
  { key: "website", label: "Website" },
  { key: "instagram", label: "Instagram" },
  { key: "country", label: "Country / Region" },
  { key: "city", label: "City" },
  { key: "industry", label: "Industry" },
  { key: "status_linkedin", label: "Status (LinkedIn)" },
  { key: "status_email", label: "Status (Email)" },
  { key: "status_phone", label: "Status (Phone)" },
  { key: "status_instagram", label: "Status (Instagram)" },
  { key: "account_linkedin", label: "Account (LinkedIn)" },
  { key: "date_contacted", label: "Date Contacted" },
  { key: "notes", label: "Notes / Comments" },
  { key: "reply_text", label: "Reply Text" },
  { key: "fit_tier", label: "Fit Tier" },
  { key: "tags", label: "Tags" },
] as const;

export type TargetFieldKey = (typeof TARGET_FIELDS)[number]["key"];

export interface ColumnAssignment {
  index: number; // 0-based
  header: string;
  target: TargetFieldKey;
  confidence: MatchConfidence;
}

export interface SavedMappingLike {
  mapping_id: string;
  version: number;
  header_fingerprint: string[];
  body: Record<string, unknown>;
}

export interface PreviewRowItem {
  sourceRow: number;
  raw: Record<string, string>;
  cleaned: {
    display_name: string;
    company: string | null;
    email: string | null;
    phone: string | null;
    linkedin_slug: string | null;
    country_iso2: string | null;
    status: string | null;
    status_raw: string | null;
    date_contacted: string | null;
    flags: string[];
  };
}

export interface TransformSheetResult {
  leads: Record<string, unknown>[];
  previewRows: PreviewRowItem[];
  unknownStatuses: Array<{ raw: string; count: number }>;
  unknownCountries: Array<{ raw: string; count: number }>;
  bannersFound: Array<{ row: number; raw: string; isoDate: string }>;
  skippedEmpty: number;
}

export const CANONICAL_STATUSES = statusMapJson.canonical as Array<{
  id: string;
  label: string;
  order: number;
  kind: string;
}>;

const STATUS_ALIASES = statusMapJson.aliases as Record<
  string,
  { id: string; confidence: string; text_seen?: string }
>;
const COUNTRY_ALIASES = countryMapJson.aliases as Record<string, string>;
const NOT_A_COUNTRY = new Set(
  (countryMapJson.not_a_country as string[]).map((s) => nkey(s)),
);
const NULL_TOKENS = new Set(
  (valueRulesJson.null_tokens as string[]).map((s) => s.trim().toLowerCase()),
);
const GENERIC_EMAIL_LOCALS = new Set(
  (valueRulesJson.email.generic_local_parts as string[]).map((s) => s.toLowerCase()),
);

export function nkey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function cellToText(val: CellValue): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).trim();
}

function isNullToken(text: string): boolean {
  const t = text.trim().toLowerCase();
  return t === "" || NULL_TOKENS.has(t);
}

// Build normalized header -> TargetFieldKey lookup from json-mapping/config/field_aliases.json
const FIELD_ALIAS_MAP = new Map<string, TargetFieldKey>();

const ALIAS_TO_TARGET: Record<string, TargetFieldKey> = {
  full_name: "full_name",
  first_name: "first_name",
  last_name: "last_name",
  job_title: "job_title",
  company_name: "company_name",
  email: "email",
  phone: "phone",
  phones: "phone",
  linkedin_url: "linkedin_url",
  company_linkedin_url: "company_linkedin",
  website: "website",
  instagram_handle: "instagram",
  instagram_url: "instagram",
  country: "country",
  city: "city",
  industry: "industry",
  status: "status_linkedin",
  linkedin_status: "status_linkedin",
  email_status: "status_email",
  phone_status: "status_phone",
  instagram_status: "status_instagram",
  account: "account_linkedin",
  owner: "account_linkedin",
  date_contacted: "date_contacted",
  notes: "notes",
  reply_text: "reply_text",
  fit_tier: "fit_tier",
  tags: "tags",
};

type FieldAliasEntry = string | { text?: string; normalized?: string };
const rawFields = fieldAliasesJson.fields as unknown as Record<
  string,
  { aliases?: FieldAliasEntry[] }
>;
for (const [fieldKey, def] of Object.entries(rawFields)) {
  const mappedTarget = ALIAS_TO_TARGET[fieldKey];
  if (!mappedTarget) continue;
  FIELD_ALIAS_MAP.set(nkey(fieldKey), mappedTarget);
  for (const alias of def.aliases ?? []) {
    if (typeof alias === "string") {
      FIELD_ALIAS_MAP.set(nkey(alias), mappedTarget);
    } else {
      if (alias.normalized) FIELD_ALIAS_MAP.set(nkey(alias.normalized), mappedTarget);
      if (alias.text) FIELD_ALIAS_MAP.set(nkey(alias.text), mappedTarget);
    }
  }
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, sepetember: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

export function tryParseLooseDate(val: CellValue): string | null {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  const text = cellToText(val);
  if (!text) return null;

  // ISO YYYY-MM-DD
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  }

  // Day-first DD/MM/YYYY or DD-MM-YYYY
  const dmy = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  // Natural language banner: "Friday, 18th September 2026" or "18 Sepetember 2026"
  const nat = text.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+(\d{4})/i);
  if (nat) {
    const d = Number(nat[1]);
    const m = MONTHS[nat[2].toLowerCase()];
    const y = Number(nat[3]);
    if (m && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  return null;
}

export function detectDateBanner(cells: CellValue[]): string | null {
  const nonEmpty = cells
    .map((c, idx) => ({ c, idx, text: cellToText(c) }))
    .filter((x) => x.text !== "");
  if (nonEmpty.length !== 1) return null;
  if (nonEmpty[0].idx > 2) return null;
  return tryParseLooseDate(nonEmpty[0].c);
}

export function detectHeaderRow(sheet: ParsedSheet): number | null {
  let bestRow: number | null = null;
  let bestScore = 0;

  for (const [rowNum, cells] of sheet.rows.slice(0, 10)) {
    let score = 0;
    let nonEmpty = 0;
    for (const c of cells) {
      const t = cellToText(c);
      if (!t) continue;
      nonEmpty += 1;
      if (FIELD_ALIAS_MAP.has(nkey(t))) {
        score += 2;
      }
    }
    if (nonEmpty >= 2 && score > bestScore) {
      bestScore = score;
      bestRow = rowNum;
    }
  }

  return bestScore >= 2 ? bestRow : null;
}

export function findMatchingSavedMapping(
  fileName: string,
  sheet: ParsedSheet,
  headerRow: number | null,
  mappings: SavedMappingLike[],
): SavedMappingLike | null {
  const headerCells =
    headerRow !== null
      ? sheet.rows.find(([r]) => r === headerRow)?.[1].map(cellToText).filter(Boolean) ?? []
      : [];
  const headerSet = new Set(headerCells.map(nkey));

  let best: SavedMappingLike | null = null;
  let bestScore = 0;

  for (const m of mappings) {
    const body = m.body;
    if (body.kind && body.kind !== "leads") continue;
    const match = (body.match ?? {}) as Record<string, unknown>;
    const fp = m.header_fingerprint.map(nkey).filter(Boolean);

    let score = 0;
    if (fp.length > 0 && headerSet.size > 0) {
      const hits = fp.filter((h) => headerSet.has(h)).length;
      const ratio = hits / fp.length;
      if (ratio >= 0.7) {
        score += ratio * 10;
      }
    }

    if (
      typeof match.sheet_name === "string" &&
      sheet.name &&
      match.sheet_name.trim().toLowerCase() === sheet.name.trim().toLowerCase()
    ) {
      score += 5;
    }

    if (typeof match.file_name_regex === "string") {
      try {
        const cleaned = match.file_name_regex.replace(/^\(\?i\)/, "");
        if (new RegExp(cleaned, "i").test(fileName)) {
          score += 3;
        }
      } catch {
        // ignore invalid regex
      }
    }

    if (score > bestScore && score >= 7) {
      bestScore = score;
      best = m;
    }
  }

  return best;
}

function mapSavedColumnTarget(to: string): TargetFieldKey {
  if (to === "full_name") return "full_name";
  if (to === "first_name") return "first_name";
  if (to === "last_name") return "last_name";
  if (to === "job_title") return "job_title";
  if (to === "company.name") return "company_name";
  if (to === "email" || to === "contacts.email") return "email";
  if (to === "phone" || to === "contacts.phone") return "phone";
  if (to === "linkedin_url" || to === "linkedin_slug") return "linkedin_url";
  if (to === "company.linkedin_url" || to === "company.linkedin_slug") return "company_linkedin";
  if (to === "company.website" || to === "website") return "website";
  if (to === "instagram" || to === "contacts.instagram") return "instagram";
  if (to === "country_iso2" || to === "country") return "country";
  if (to === "city") return "city";
  if (to === "industry" || to === "company.industry") return "industry";
  if (to === "channels.linkedin.status") return "status_linkedin";
  if (to === "channels.email.status") return "status_email";
  if (to === "channels.phone.status") return "status_phone";
  if (to === "channels.instagram.status") return "status_instagram";
  if (to === "channels.linkedin.account") return "account_linkedin";
  if (to.endsWith(".date_contacted") || to === "date_contacted") return "date_contacted";
  if (to === "notes") return "notes";
  if (to === "reply_text") return "reply_text";
  if (to === "fit_tier") return "fit_tier";
  if (to === "tags") return "tags";
  return "ignore";
}

export function autoMapColumns(
  sheet: ParsedSheet,
  headerRow: number | null,
  savedMapping: SavedMappingLike | null,
): ColumnAssignment[] {
  const maxCols = sheet.rows.reduce((m, [, cells]) => Math.max(m, cells.length), 0);
  const headerCells =
    headerRow !== null ? sheet.rows.find(([r]) => r === headerRow)?.[1] ?? [] : [];

  const savedBySource = new Map<string, TargetFieldKey>();
  if (savedMapping && Array.isArray(savedMapping.body.columns)) {
    for (const col of savedMapping.body.columns as Array<{ source?: string; to?: string }>) {
      if (col.source && col.to) {
        savedBySource.set(nkey(String(col.source)), mapSavedColumnTarget(String(col.to)));
      }
    }
  }

  const sampleRows = sheet.rows
    .filter(([r]) => headerRow === null || r > headerRow)
    .slice(0, 15);

  const assignments: ColumnAssignment[] = [];
  for (let i = 0; i < maxCols; i += 1) {
    const headerText = headerRow !== null ? cellToText(headerCells[i] ?? null) : `Column ${i + 1}`;
    const nk = nkey(headerText);

    if (nk && savedBySource.has(nk)) {
      assignments.push({
        index: i,
        header: headerText || `Column ${i + 1}`,
        target: savedBySource.get(nk) ?? "ignore",
        confidence: "high",
      });
      continue;
    }

    if (nk && FIELD_ALIAS_MAP.has(nk)) {
      assignments.push({
        index: i,
        header: headerText || `Column ${i + 1}`,
        target: FIELD_ALIAS_MAP.get(nk) ?? "ignore",
        confidence: "high",
      });
      continue;
    }

    // Content sniffing fallback
    const samples = sampleRows
      .map(([r, cells]) => sheet.hyperlinks[`${r},${i + 1}`] || cellToText(cells[i] ?? null))
      .filter(Boolean);

    let sniffed: TargetFieldKey = "ignore";
    let confidence: MatchConfidence = "low";
    if (samples.length > 0) {
      const emailHits = samples.filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)).length;
      const liHits = samples.filter((s) => /linkedin\.com\/in\//i.test(s)).length;
      const phoneHits = samples.filter((s) => /^\+?[\d\s().-]{7,20}$/.test(s)).length;
      if (emailHits / samples.length >= 0.6) {
        sniffed = "email";
        confidence = "medium";
      } else if (liHits / samples.length >= 0.6) {
        sniffed = "linkedin_url";
        confidence = "medium";
      } else if (phoneHits / samples.length >= 0.6) {
        sniffed = "phone";
        confidence = "medium";
      }
    }

    assignments.push({
      index: i,
      header: headerText || `Column ${i + 1}`,
      target: sniffed,
      confidence,
    });
  }

  return assignments;
}

export function transformSheetToLeads(params: {
  fileName: string;
  sourceListName: string;
  sheet: ParsedSheet;
  headerRow: number | null;
  assignments: ColumnAssignment[];
  useDateBanners: boolean;
  defaultCountry?: CountryCode;
  statusOverrides?: Record<string, string>; // raw -> canonical id or "__skip__"
  countryOverrides?: Record<string, string>; // raw -> ISO2 or "__skip__"
}): TransformSheetResult {
  const defaultCountry = params.defaultCountry ?? "PK";
  const statusOverrides = params.statusOverrides ?? {};
  const countryOverrides = params.countryOverrides ?? {};

  const leads: Record<string, unknown>[] = [];
  const previewRows: PreviewRowItem[] = [];
  const unknownStatusCounts = new Map<string, number>();
  const unknownCountryCounts = new Map<string, number>();
  const bannersFound: Array<{ row: number; raw: string; isoDate: string }> = [];
  let skippedEmpty = 0;
  let activeBannerDate: string | null = null;

  const dataRows: SheetRow[] = params.sheet.rows.filter(
    ([r]) => params.headerRow === null || r > params.headerRow,
  );

  for (const [rowNum, cells] of dataRows) {
    const bannerDate = detectDateBanner(cells);
    if (bannerDate) {
      const rawBanner = cells.map(cellToText).find(Boolean) ?? bannerDate;
      bannersFound.push({ row: rowNum, raw: rawBanner, isoDate: bannerDate });
      if (params.useDateBanners) {
        activeBannerDate = bannerDate;
      }
      continue;
    }

    const rawRecord: Record<string, string> = {};
    let fullName: string | null = null;
    let firstName: string | null = null;
    let lastName: string | null = null;
    let jobTitle: string | null = null;
    let companyName: string | null = null;
    let companyLinkedin: string | null = null;
    let website: string | null = null;
    let linkedinSlug: string | null = null;
    let countryIso2: string | null = null;
    let countryRaw: string | null = null;
    let city: string | null = null;
    let industry: string | null = null;
    let notes: string | null = null;
    let replyText: string | null = null;
    let fitTier: string | null = null;
    let accountLinkedin: string | null = null;
    let rowDateContacted: string | null = null;
    const tags: string[] = [];
    const flags: string[] = [];
    const contacts: Array<Record<string, unknown>> = [];
    const channels: Record<string, Record<string, unknown>> = {};

    for (const col of params.assignments) {
      const cell = cells[col.index] ?? null;
      const hyperlink = params.sheet.hyperlinks[`${rowNum},${col.index + 1}`] ?? null;
      const text = cellToText(cell);
      if (text) {
        rawRecord[col.header] = text;
      }
      if (col.target === "ignore") continue;

      const valueOrLink =
        (col.target === "linkedin_url" || col.target === "company_linkedin" || col.target === "website") &&
        hyperlink
          ? hyperlink
          : text;

      if (isNullToken(valueOrLink)) continue;

      switch (col.target) {
        case "full_name":
          fullName = valueOrLink;
          break;
        case "first_name":
          firstName = valueOrLink;
          break;
        case "last_name":
          lastName = valueOrLink;
          break;
        case "job_title":
          jobTitle = valueOrLink;
          break;
        case "company_name":
          companyName = valueOrLink;
          break;
        case "city":
          city = valueOrLink;
          break;
        case "industry":
          industry = valueOrLink;
          break;
        case "notes":
          notes = notes ? `${notes}\n${valueOrLink}` : valueOrLink;
          break;
        case "reply_text":
          replyText = valueOrLink;
          break;
        case "fit_tier":
          fitTier = valueOrLink;
          break;
        case "account_linkedin":
          accountLinkedin = valueOrLink;
          break;
        case "date_contacted":
          rowDateContacted = tryParseLooseDate(cell);
          break;
        case "tags":
          for (const t of valueOrLink.split(/[,;]/)) {
            const clean = t.trim().toLowerCase();
            if (clean) tags.push(clean);
          }
          break;
        case "website":
          website = valueOrLink;
          break;
        case "linkedin_url": {
          const m = valueOrLink.match(/linkedin\.com\/in\/([^/?#]+)/i);
          if (m && m[1]) {
            linkedinSlug = decodeURIComponent(m[1]).trim().toLowerCase().replace(/\/+$/, "");
          } else if (/^[a-zA-Z0-9._%-]{2,120}$/.test(valueOrLink)) {
            linkedinSlug = valueOrLink.toLowerCase();
          }
          break;
        }
        case "company_linkedin": {
          const m = valueOrLink.match(/linkedin\.com\/company\/([^/?#]+)/i);
          if (m && m[1]) {
            companyLinkedin = decodeURIComponent(m[1]).trim().toLowerCase().replace(/\/+$/, "");
          }
          break;
        }
        case "instagram": {
          const handle = valueOrLink
            .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
            .replace(/^@/, "")
            .split(/[/?#]/)[0]
            ?.trim()
            .toLowerCase();
          if (handle) {
            contacts.push({
              kind: "instagram",
              value_norm: handle,
              value_raw: valueOrLink,
              label: null,
              generic: false,
              strong: true,
              flags: [],
            });
          }
          break;
        }
        case "email": {
          const lower = valueOrLink.toLowerCase();
          if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lower)) {
            const local = lower.split("@")[0] ?? "";
            const generic = GENERIC_EMAIL_LOCALS.has(local);
            if (generic) flags.push("email_generic");
            contacts.push({
              kind: "email",
              value_norm: lower,
              value_raw: valueOrLink,
              label: null,
              generic,
              strong: !generic,
              flags: generic ? ["email_generic"] : [],
            });
          }
          break;
        }
        case "phone": {
          const phone = parsePhoneNumberFromString(
            valueOrLink,
            (countryIso2 as CountryCode | null) ?? defaultCountry,
          );
          if (phone && phone.isValid()) {
            contacts.push({
              kind: "phone",
              value_norm: phone.number,
              value_raw: valueOrLink,
              label: null,
              generic: false,
              strong: true,
              flags: [],
            });
          } else {
            const digits = valueOrLink.replace(/\D/g, "");
            if (digits.length >= 5 && digits.length <= 20) {
              flags.push("phone_country_unknown");
              contacts.push({
                kind: "phone",
                value_norm: `nat:${digits}`,
                value_raw: valueOrLink,
                label: null,
                generic: false,
                strong: false,
                flags: ["phone_country_unknown"],
              });
            }
          }
          break;
        }
        case "country": {
          countryRaw = valueOrLink;
          const k = nkey(valueOrLink);
          if (COUNTRY_ALIASES[k]) {
            countryIso2 = COUNTRY_ALIASES[k];
          } else if (NOT_A_COUNTRY.has(k)) {
            countryIso2 = null;
          } else if (countryOverrides[valueOrLink]) {
            countryIso2 =
              countryOverrides[valueOrLink] === "__skip__" ? null : countryOverrides[valueOrLink];
          } else {
            unknownCountryCounts.set(valueOrLink, (unknownCountryCounts.get(valueOrLink) ?? 0) + 1);
          }
          break;
        }
        case "status_linkedin":
        case "status_email":
        case "status_phone":
        case "status_instagram": {
          const chName = col.target.replace("status_", "");
          const k = nkey(valueOrLink);
          const alias = STATUS_ALIASES[k];
          let resolvedStatus: string | null = null;
          let confidence = "high";

          if (alias) {
            resolvedStatus = alias.id;
            confidence = alias.confidence || "high";
          } else if (statusOverrides[valueOrLink]) {
            resolvedStatus =
              statusOverrides[valueOrLink] === "__skip__" ? null : statusOverrides[valueOrLink];
          } else {
            unknownStatusCounts.set(valueOrLink, (unknownStatusCounts.get(valueOrLink) ?? 0) + 1);
          }

          channels[chName] = {
            ...(channels[chName] ?? {}),
            status: resolvedStatus,
            status_raw: valueOrLink,
            status_confidence: confidence,
          };
          break;
        }
      }
    }

    if (!fullName && (firstName || lastName)) {
      fullName = [firstName, lastName].filter(Boolean).join(" ");
    }

    // Reject completely empty / placeholder rows
    if (!fullName && !companyName && !linkedinSlug && contacts.length === 0) {
      skippedEmpty += 1;
      continue;
    }

    const effectiveDate = rowDateContacted ?? (params.useDateBanners ? activeBannerDate : null);
    if (effectiveDate || accountLinkedin) {
      const targetCh = channels.linkedin ? "linkedin" : Object.keys(channels)[0] ?? "linkedin";
      channels[targetCh] = {
        ...(channels[targetCh] ?? {}),
        ...(accountLinkedin && targetCh === "linkedin" ? { account: accountLinkedin } : {}),
        ...(effectiveDate
          ? {
              date_contacted: effectiveDate,
              date_source: rowDateContacted ? "row" : "section_banner",
            }
          : {}),
      };
    }

    const leadType = fullName || firstName ? "person" : companyName ? "business" : "unknown";
    const displayName =
      fullName ||
      companyName ||
      (contacts[0]?.value_norm as string | undefined) ||
      linkedinSlug ||
      `Row ${rowNum}`;

    const leadObj: Record<string, unknown> = {
      lead_type: leadType,
      full_name: fullName,
      first_name: firstName ?? (fullName ? fullName.split(/\s+/)[0] : null),
      last_name: lastName,
      display_name: displayName,
      job_title: jobTitle,
      linkedin_slug: linkedinSlug,
      country_iso2: countryIso2,
      country_raw: countryRaw,
      city,
      industry,
      fit_tier: fitTier,
      notes,
      reply_text: replyText,
      company: companyName
        ? {
            name: companyName,
            linkedin_slug: companyLinkedin,
            website,
            country_iso2: countryIso2,
            city,
            industry,
          }
        : {},
      contacts,
      channels,
      tags: Array.from(new Set(tags)),
      flags: Array.from(new Set(flags)),
      source: {
        source_list: params.sourceListName,
        file: params.fileName,
        sheet: params.sheet.name || null,
        row: rowNum,
        raw: rawRecord,
      },
    };

    leads.push(leadObj);

    if (previewRows.length < 10) {
      const firstChannel = Object.values(channels)[0];
      const firstEmail = contacts.find((c) => c.kind === "email")?.value_norm as string | undefined;
      const firstPhone = contacts.find((c) => c.kind === "phone")?.value_norm as string | undefined;
      previewRows.push({
        sourceRow: rowNum,
        raw: rawRecord,
        cleaned: {
          display_name: displayName,
          company: companyName,
          email: firstEmail ?? null,
          phone: firstPhone ?? null,
          linkedin_slug: linkedinSlug,
          country_iso2: countryIso2,
          status: (firstChannel?.status as string | null) ?? null,
          status_raw: (firstChannel?.status_raw as string | null) ?? null,
          date_contacted: effectiveDate,
          flags: Array.from(new Set(flags)),
        },
      });
    }
  }

  return {
    leads,
    previewRows,
    unknownStatuses: Array.from(unknownStatusCounts.entries()).map(([raw, count]) => ({ raw, count })),
    unknownCountries: Array.from(unknownCountryCounts.entries()).map(([raw, count]) => ({ raw, count })),
    bannersFound,
    skippedEmpty,
  };
}
