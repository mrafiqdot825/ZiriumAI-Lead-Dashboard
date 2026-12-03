import datetime as dt

import engine
import pytest


def test_linkedin_person_url_is_canonical(ctx):
    url = engine.t_linkedin_url("https://uk.linkedin.com/in/Jane-Doe-123/?utm_source=x", ctx)
    assert url == "https://www.linkedin.com/in/jane-doe-123"
    assert ctx.rec["linkedin_slug"] == "jane-doe-123"


def test_linkedin_without_scheme(ctx):
    assert engine.t_linkedin_url("linkedin.com/in/aimal-marjan", ctx) == "https://www.linkedin.com/in/aimal-marjan"


def test_linkedin_company_url_in_person_column_is_rerouted(ctx):
    assert engine.t_linkedin_url("https://www.linkedin.com/company/acme/", ctx) is None
    assert ctx.rec["company_linkedin_url"] == "https://www.linkedin.com/company/acme"
    assert "linkedin_url_in_wrong_column" in ctx.flags


def test_linkedin_label_is_not_a_url(ctx):
    assert engine.t_linkedin_url("Ahmad Abdu | LinkedIn", ctx) is None
    assert "linkedin_not_a_url" in ctx.flags


def test_sales_navigator_url_rejected(ctx):
    assert engine.t_linkedin_url("https://www.linkedin.com/sales/lead/ACwAAA", ctx) is None
    assert "linkedin_sales_navigator_url" in ctx.flags


@pytest.mark.parametrize(
    ("raw", "region", "expected"),
    [
        ("+971 54 462 8555", None, "+971544628555"),
        ("00971559967757 (Home)", None, "+971559967757"),
        ("0300 9818789", "PK", "+923009818789"),
        ("966534775856", None, "+966534775856"),
    ],
)
def test_phone_to_e164(ctx, raw, region, expected):
    if region:
        ctx.rec["country_iso2"] = region
    engine.t_phone(raw, ctx)
    assert ctx.rec["phones"][0]["e164"] == expected


def test_phone_without_country_is_kept_raw_and_flagged(ctx):
    engine.t_phone("03334042515 (Work)", ctx)
    p = ctx.rec["phones"][0]
    assert p["e164"] is None
    assert p["label"] == "work"
    assert "phone_country_unknown" in ctx.flags


def test_email_lowercased_and_generic_flagged(ctx):
    assert engine.t_email("INFO@Example-Co.com", ctx) == "info@example-co.com"
    assert "email_generic" in ctx.flags


def test_placeholder_email_dropped(ctx):
    assert engine.t_email("john@doe.com", ctx) is None
    assert "email_placeholder" in ctx.flags


def test_phone_and_email_in_one_cell(ctx):
    rest = engine.t_split_email("966 50 057 5802 |info@zivratech.com", ctx)
    assert rest == "966 50 057 5802"
    assert ctx.rec["emails"] == ["info@zivratech.com"]


@pytest.mark.parametrize(
    ("raw", "iso"),
    [
        ("Friday, 18th September 2026", "2026-09-18"),
        ("Saturday, 19th Sepetember 2026", "2026-09-19"),
        ("26th October 2026", "2026-10-26"),
        ("2026-11-03T00:00:00", "2026-11-03"),
        ("16/11/2026", "2026-11-16"),
    ],
)
def test_parse_date(cfg, raw, iso):
    assert engine.parse_date(raw, cfg)[0] == iso


def test_parse_date_datetime_object(cfg):
    assert engine.parse_date(dt.datetime(2026, 11, 3), cfg)[0] == "2026-11-03"


def test_weekday_mismatch_is_flagged(cfg):
    iso, notes = engine.parse_date("Tue, 6th Oct 2027", cfg)
    assert iso == "2027-10-06"
    assert any(n.startswith("weekday_mismatch") for n in notes)


@pytest.mark.parametrize(
    ("raw", "sid"),
    [("Connection Request", "requested"), ("message LEFT on seen ", "seen"), ("Agreed for the Meeting", "meeting_agreed"), ("Not started", "new")],
)
def test_status_alias(ctx, raw, sid):
    assert engine.t_status(raw, ctx, "linkedin") == sid


def test_unknown_status_is_never_guessed(ctx):
    assert engine.t_status("Free Message", ctx, "email") is None
    assert ("status:email", "Free Message") in ctx.unresolved


def test_status_raw_is_kept(ctx):
    engine.t_status("Request Sent", ctx, "linkedin")
    assert ctx.rec["channels"]["linkedin"]["status_raw"] == "Request Sent"


@pytest.mark.parametrize(("raw", "iso"), [("UK", "GB"), ("UAE", "AE"), ("Dubai, UAE", "AE"), ("Riyadh", "SA"), ("Texas", "US"), ("Austria", "AT")])
def test_country(ctx, raw, iso):
    assert engine.t_country(raw, ctx) == iso


def test_international_is_not_a_country(ctx):
    assert engine.t_country("International", ctx) is None


def test_social_page_is_not_a_website(ctx):
    assert engine.t_url("https://www.facebook.com/somepage/?fref=ts", ctx) is None
    assert ctx.rec["facebook_url"] == "https://www.facebook.com/somepage"


def test_google_maps_place_id(ctx):
    url = "https://www.google.com/maps/place/X/data=!4m7!3m6!1s0x0:0x1!19sChIJabc123?authuser=0"
    assert engine.t_google_maps(url, ctx).startswith("https://www.google.com/maps/place/X")
    assert ctx.rec["google_place_id"] == "ChIJabc123"


def test_overall_status_closed_negative_wins(cfg):
    ch = {"linkedin": {"status": "replied"}, "email": {"status": "not_interested"}}
    assert engine.overall_status(cfg, ch) == "not_interested"


def test_overall_status_highest_open(cfg):
    ch = {"linkedin": {"status": "messaged"}, "phone": {"status": "replied"}}
    assert engine.overall_status(cfg, ch) == "replied"
