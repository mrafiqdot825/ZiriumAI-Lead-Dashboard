/**
 * Deterministic rule-based draft generator (ZERO AI).
 * Same lead + rule + template always produces the exact same message text.
 */

export interface RuleConditions {
  channel?: string;
  status_codes?: string[];
  include_tags?: string[];
  exclude_tags?: string[];
  countries?: string[];
  fit_tiers?: string[];
  min_days_since_touch?: number;
  require_follow_up_due?: boolean;
}

export interface DraftEngineRule {
  id: number;
  name: string;
  priority: number;
  conditions: RuleConditions;
  template_id: number;
  template_channel: string;
  template_body: string;
  template_max_len: number | null;
  delay_days: number;
  status_after_send_id: number | null;
}

export interface DraftEngineLead {
  id: number;
  display_name: string;
  first_name: string | null;
  full_name: string | null;
  company_name: string | null;
  country_iso2: string | null;
  fit_tier: string | null;
  suggested_pitch: string | null;
  account_id: number | null;
  overall_status_code: string | null;
  do_not_contact: boolean;
  deleted_at: string | null;
  next_follow_up_on: string | null;
  last_activity_at: string | null;
  tags: string[];
  custom: Record<string, unknown>;
  channels: Record<
    string,
    {
      status_code: string | null;
      account_id: number | null;
      last_event_at: string | null;
    }
  >;
}

export interface TemplateContextVars {
  first_name?: string | null;
  full_name?: string | null;
  company?: string | null;
  opener?: string | null;
  sender_first_name?: string | null;
  sender_company?: string | null;
  descriptor?: string | null;
  portfolio_link?: string | null;
  booking_link?: string | null;
  custom?: Record<string, unknown>;
}

/**
 * Deterministic template interpolation with explicit fallbacks (SRS FR-DRAFT-1).
 * Reproduces the EdTech greeting fallback ("Hi! " when first_name is missing).
 */
export function renderTemplate(templateBody: string, vars: TemplateContextVars): string {
  const firstName = vars.first_name?.trim() || "";
  const fullName = vars.full_name?.trim() || firstName || "";
  const company = vars.company?.trim() || "your team";
  const greeting = firstName ? `Hi ${firstName},` : "Hi!";

  const map: Record<string, string> = {
    greeting,
    first_name: firstName || "there",
    full_name: fullName || "there",
    company,
    opener: vars.opener?.trim() || "",
    sender_first_name: vars.sender_first_name?.trim() || "",
    sender_company: vars.sender_company?.trim() || "Zirium",
    descriptor: vars.descriptor?.trim() || "",
    portfolio_link: vars.portfolio_link?.trim() || "",
    booking_link: vars.booking_link?.trim() || "",
  };

  let rendered = templateBody.replace(/\{([a-zA-Z0-9_.]+)\}/g, (_match, rawKey: string) => {
    if (rawKey.startsWith("custom.")) {
      const customKey = rawKey.slice("custom.".length);
      const val = vars.custom?.[customKey];
      return val !== null && val !== undefined ? String(val).trim() : "";
    }
    return map[rawKey] ?? "";
  });

  // Normalize extra spaces left by empty optional placeholders without altering newlines
  rendered = rendered
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([,!.?])/g, "$1")
    .trim();

  return rendered;
}

export function isLeadEligibleForDrafts(lead: DraftEngineLead): boolean {
  if (lead.do_not_contact || lead.deleted_at !== null) {
    return false;
  }
  const lowerTags = lead.tags.map((t) => t.toLowerCase());
  if (lowerTags.includes("parked")) {
    return false;
  }
  return true;
}

export function matchesRule(
  lead: DraftEngineLead,
  rule: DraftEngineRule,
  todayIso: string,
  nowMs: number,
): boolean {
  if (!isLeadEligibleForDrafts(lead)) {
    return false;
  }

  const cond = rule.conditions ?? {};
  const channel = cond.channel ?? rule.template_channel;
  const chState = lead.channels[channel];
  const effectiveStatus = chState?.status_code ?? lead.overall_status_code ?? "new";

  if (Array.isArray(cond.status_codes) && cond.status_codes.length > 0) {
    if (!cond.status_codes.includes(effectiveStatus)) {
      return false;
    }
  }

  const leadTags = new Set(lead.tags.map((t) => t.toLowerCase()));
  if (Array.isArray(cond.include_tags)) {
    for (const reqTag of cond.include_tags) {
      if (!leadTags.has(reqTag.toLowerCase())) {
        return false;
      }
    }
  }
  if (Array.isArray(cond.exclude_tags)) {
    for (const exTag of cond.exclude_tags) {
      if (leadTags.has(exTag.toLowerCase())) {
        return false;
      }
    }
  }

  if (Array.isArray(cond.countries) && cond.countries.length > 0) {
    if (!lead.country_iso2 || !cond.countries.includes(lead.country_iso2)) {
      return false;
    }
  }

  if (Array.isArray(cond.fit_tiers) && cond.fit_tiers.length > 0) {
    if (!lead.fit_tier || !cond.fit_tiers.includes(lead.fit_tier)) {
      return false;
    }
  }

  if (cond.require_follow_up_due === true) {
    if (!lead.next_follow_up_on || lead.next_follow_up_on > todayIso) {
      return false;
    }
  }

  const minDays = cond.min_days_since_touch ?? rule.delay_days;
  if (typeof minDays === "number" && minDays > 0) {
    const lastTouchIso = chState?.last_event_at ?? lead.last_activity_at;
    if (lastTouchIso) {
      const elapsedDays = (nowMs - new Date(lastTouchIso).getTime()) / (1000 * 60 * 60 * 24);
      if (elapsedDays < minDays) {
        return false;
      }
    }
  }

  return true;
}

export function isOverChannelLimit(body: string, maxLen: number | null): boolean {
  return maxLen !== null && maxLen > 0 && body.length > maxLen;
}
