import path from "node:path";
import { describe, expect, it } from "vitest";
import { Config } from "../src/config.js";
import { Ctx } from "../src/ctx.js";
import { parseDate } from "../src/dates.js";
import { overallStatus } from "../src/engine.js";
import { closeMatch } from "../src/py.js";
import * as T from "../src/transforms.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const cfg = new Config(ROOT);
const mk = () => new Ctx(cfg, { defaults: {} });

describe("linkedin", () => {
  it("person url is canonical", () => {
    const ctx = mk();
    expect(T.t_linkedin_url("https://uk.linkedin.com/in/Jane-Doe-123/?utm_source=x", ctx)).toBe("https://www.linkedin.com/in/jane-doe-123");
    expect(ctx.rec.linkedin_slug).toBe("jane-doe-123");
  });
  it("works without a scheme", () => expect(T.t_linkedin_url("linkedin.com/in/aimal-marjan", mk())).toBe("https://www.linkedin.com/in/aimal-marjan"));
  it("company url in the person column is re-routed", () => {
    const ctx = mk();
    expect(T.t_linkedin_url("https://www.linkedin.com/company/acme/", ctx)).toBeNull();
    expect(ctx.rec.company_linkedin_url).toBe("https://www.linkedin.com/company/acme");
    expect(ctx.flags).toContain("linkedin_url_in_wrong_column");
  });
  it("a label is not a url", () => {
    const ctx = mk();
    expect(T.t_linkedin_url("Ahmad Abdu | LinkedIn", ctx)).toBeNull();
    expect(ctx.flags).toContain("linkedin_not_a_url");
  });
  it("sales navigator url is rejected", () => {
    const ctx = mk();
    expect(T.t_linkedin_url("https://www.linkedin.com/sales/lead/ACwAAA", ctx)).toBeNull();
    expect(ctx.flags).toContain("linkedin_sales_navigator_url");
  });
});

describe("phone", () => {
  it.each([
    ["+971 54 462 8555", null, "+971544628555"],
    ["00971559967757 (Home)", null, "+971559967757"],
    ["0300 9818789", "PK", "+923009818789"],
    ["966534775856", null, "+966534775856"],
  ])("%s -> E.164", (raw, region, expected) => {
    const ctx = mk();
    if (region) ctx.rec.country_iso2 = region;
    T.t_phone(raw, ctx);
    expect(ctx.rec.phones[0].e164).toBe(expected);
  });
  it("without a country the number is kept raw and flagged", () => {
    const ctx = mk();
    T.t_phone("03334042515 (Work)", ctx);
    expect(ctx.rec.phones[0].e164).toBeNull();
    expect(ctx.rec.phones[0].label).toBe("work");
    expect(ctx.flags).toContain("phone_country_unknown");
  });
  it("phone and email in one cell", () => {
    const ctx = mk();
    expect(T.t_split_email("966 50 057 5802 |info@zivratech.com", ctx)).toBe("966 50 057 5802");
    expect(ctx.rec.emails).toEqual(["info@zivratech.com"]);
  });
});

describe("email", () => {
  it("is lower-cased and generic is flagged", () => {
    const ctx = mk();
    expect(T.t_email("INFO@Example-Co.com", ctx)).toBe("info@example-co.com");
    expect(ctx.flags).toContain("email_generic");
  });
  it("placeholder is dropped", () => {
    const ctx = mk();
    expect(T.t_email("john@doe.com", ctx)).toBeNull();
    expect(ctx.flags).toContain("email_placeholder");
  });
});

describe("dates", () => {
  it.each([
    ["Friday, 18th September 2026", "2026-09-18"],
    ["Saturday, 19th Sepetember 2026", "2026-09-19"],
    ["26th October 2026", "2026-10-26"],
    ["2026-11-03T00:00:00", "2026-11-03"],
    ["16/11/2026", "2026-11-16"],
  ])("%s", (raw, iso) => expect(parseDate(raw, cfg)[0]).toBe(iso));
  it("accepts a Date object", () => expect(parseDate(new Date(Date.UTC(2026, 10, 3)), cfg)[0]).toBe("2026-11-03"));
  it("flags a weekday mismatch", () => {
    const [iso, notes] = parseDate("Tue, 6th Oct 2027", cfg);
    expect(iso).toBe("2027-10-06");
    expect(notes.some((n) => n.startsWith("weekday_mismatch"))).toBe(true);
  });
  it("rejects impossible dates", () => expect(parseDate("31/02/2026", cfg)[0]).toBeNull());
  it("fuzzy month matching behaves like Python difflib", () => {
    expect(closeMatch("sepetember", ["september", "december", "november"], 0.75)).toBe("september");
    expect(closeMatch("xyz", ["september"], 0.75)).toBeNull();
  });
});

describe("status / country / url / maps", () => {
  it.each([["Connection Request", "requested"], ["message LEFT on seen ", "seen"], ["Agreed for the Meeting", "meeting_agreed"], ["Not started", "new"]])("status alias %s", (raw, id) =>
    expect(T.t_status(raw, mk(), "linkedin")).toBe(id));
  it("unknown status is never guessed", () => {
    const ctx = mk();
    expect(T.t_status("Free Message", ctx, "email")).toBeNull();
    expect(ctx.unresolved).toContainEqual(["status:email", "Free Message"]);
  });
  it("raw status is kept", () => {
    const ctx = mk();
    T.t_status("Request Sent", ctx, "linkedin");
    expect(ctx.rec.channels.linkedin.status_raw).toBe("Request Sent");
  });
  it.each([["UK", "GB"], ["UAE", "AE"], ["Dubai, UAE", "AE"], ["Riyadh", "SA"], ["Texas", "US"], ["Austria", "AT"]])("country %s", (raw, iso) =>
    expect(T.t_country(raw, mk())).toBe(iso));
  it("'International' is not a country", () => expect(T.t_country("International", mk())).toBeNull());
  it("a facebook page is not a website", () => {
    const ctx = mk();
    expect(T.t_url("https://www.facebook.com/somepage/?fref=ts", ctx)).toBeNull();
    expect(ctx.rec.facebook_url).toBe("https://www.facebook.com/somepage");
  });
  it("tracking params are removed from a website", () =>
    expect(T.t_url("Example.com/?utm_source=x&a=1", mk())).toBe("https://example.com?a=1"));
  it("google maps place id", () => {
    const ctx = mk();
    const url = "https://www.google.com/maps/place/X/data=!4m7!3m6!1s0x0:0x1!19sChIJabc123?authuser=0";
    expect(T.t_google_maps(url, ctx)).toMatch(/^https:\/\/www\.google\.com\/maps\/place\/X/);
    expect(ctx.rec.google_place_id).toBe("ChIJabc123");
  });
});

describe("overall status", () => {
  it("closed-negative wins", () => expect(overallStatus(cfg, { linkedin: { status: "replied" }, email: { status: "not_interested" } })).toBe("not_interested"));
  it("highest open status wins", () => expect(overallStatus(cfg, { linkedin: { status: "messaged" }, phone: { status: "replied" } })).toBe("replied"));
});
