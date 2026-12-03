import { describe, expect, it } from "vitest";
import {
  isLeadEligibleForDrafts,
  isOverChannelLimit,
  matchesRule,
  renderTemplate,
  type DraftEngineLead,
  type DraftEngineRule,
} from "./engine";

const baseLead: DraftEngineLead = {
  id: 10,
  display_name: "Ali Khan",
  first_name: "Ali",
  full_name: "Ali Khan",
  company_name: "Acme",
  country_iso2: "PK",
  fit_tier: "A",
  suggested_pitch: "Saw your EdTech launch",
  account_id: 1,
  overall_status_code: "new",
  do_not_contact: false,
  deleted_at: null,
  next_follow_up_on: "2026-12-01",
  last_activity_at: "2026-11-25T10:00:00Z",
  tags: ["edtech"],
  custom: { descriptor: "founder" },
  channels: {
    linkedin: { status_code: "new", account_id: 1, last_event_at: "2026-11-25T10:00:00Z" },
  },
};

const baseRule: DraftEngineRule = {
  id: 1,
  name: "LinkedIn intro",
  priority: 100,
  conditions: {
    channel: "linkedin",
    status_codes: ["new"],
    min_days_since_touch: 3,
  },
  template_id: 1,
  template_channel: "linkedin",
  template_body: "{greeting} {opener} — I'm {sender_first_name} at {sender_company}. Would love to connect!",
  template_max_len: 200,
  delay_days: 3,
  status_after_send_id: 2,
};

describe("deterministic Draft Engine (zero AI)", () => {
  it("produces identical output on repeat runs and handles missing first_name fallback", () => {
    const vars = {
      first_name: "Ali",
      opener: "Saw your EdTech launch",
      sender_first_name: "Wahaj",
      sender_company: "Zirium",
    };
    const first = renderTemplate(baseRule.template_body, vars);
    const second = renderTemplate(baseRule.template_body, vars);
    expect(first).toBe(second);
    expect(first).toBe("Hi Ali, Saw your EdTech launch — I'm Wahaj at Zirium. Would love to connect!");

    const noName = renderTemplate(baseRule.template_body, { ...vars, first_name: null });
    expect(noName.startsWith("Hi! ")).toBe(true);
  });

  it("blocks parked and do-not-contact leads (FR-DRAFT-9)", () => {
    expect(isLeadEligibleForDrafts(baseLead)).toBe(true);
    expect(isLeadEligibleForDrafts({ ...baseLead, do_not_contact: true })).toBe(false);
    expect(isLeadEligibleForDrafts({ ...baseLead, tags: ["parked"] })).toBe(false);
  });

  it("evaluates channel status and delay days deterministically", () => {
    const nowMs = new Date("2026-12-01T12:00:00Z").getTime();
    expect(matchesRule(baseLead, baseRule, "2026-12-01", nowMs)).toBe(true);

    const tooRecent: DraftEngineLead = {
      ...baseLead,
      channels: {
        linkedin: { status_code: "new", account_id: 1, last_event_at: "2026-11-30T12:00:00Z" },
      },
    };
    expect(matchesRule(tooRecent, baseRule, "2026-12-01", nowMs)).toBe(false);
  });

  it("flags 201-char LinkedIn note as over channel limit (FR-DRAFT-3)", () => {
    expect(isOverChannelLimit("a".repeat(200), 200)).toBe(false);
    expect(isOverChannelLimit("a".repeat(201), 200)).toBe(true);
  });

  it("reproduces EdTech Nurture follow-up rule with custom field interpolation", () => {
    const nurtureRule: DraftEngineRule = {
      ...baseRule,
      name: "EdTech Nurture",
      conditions: {
        channel: "linkedin",
        include_tags: ["edtech"],
        require_follow_up_due: true,
      },
      template_body: "{greeting} Following up with a fellow {custom.descriptor} at {company}.",
    };
    const nowMs = new Date("2026-12-01T12:00:00Z").getTime();
    expect(matchesRule(baseLead, nurtureRule, "2026-12-01", nowMs)).toBe(true);
    expect(matchesRule(baseLead, nurtureRule, "2026-11-30", nowMs)).toBe(false);

    const rendered = renderTemplate(nurtureRule.template_body, {
      first_name: baseLead.first_name,
      company: baseLead.company_name,
      custom: baseLead.custom,
    });
    expect(rendered).toBe("Hi Ali, Following up with a fellow founder at Acme.");
  });
});
