#!/usr/bin/env python3
"""Writes json-mapping/mappings/*.mapping.json (one per sheet/CSV layout). Run after dump_raw.py. Exact header text is read from data/raw."""

import sys
from pathlib import Path

from jsonio import read_json, write_json

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
RAW = ROOT / "data/raw"
OUT = ROOT / "json-mapping/mappings"
OUT.mkdir(exist_ok=True)


def headers_of(raw_name, header_row):
    d = read_json(RAW / raw_name)
    row = next((r for r in d["rows"] if r["row"] == header_row), None)
    return [str(v).strip() for v in row["cells"].values() if str(v).strip()] if row else []


def C(source, to, *transforms, **kw):
    c = {"source": source, "to": to}
    if transforms:
        c["transforms"] = list(transforms)
    c.update(kw)
    return c


def IGN(source, reason):
    return {"source": source, "reason": reason}


def A(id_, text, needs=True):
    return {"id": id_, "text": text, "needs_confirmation": needs}


NUMBERING = "Row numbers restart inside the sheet (e.g. 1.0 appears again lower down), so they cannot be used as an ID."
MARK = {
    "enabled": True,
    "max_marker_column_index": 1,
    "date_target": "channels.linkedin.date_contacted",
    "note": "A row holding only a date (e.g. 'Friday, 18th September 2026') starts a new day-batch; its date is applied to the rows below it.",
}
MARK_A = A(
    "batch_date_is_send_date",
    "The date banner above a block of rows is the day the LinkedIn message/request was sent. "
    "Stored as channels.linkedin.date_contacted with date_source='section_banner'.",
)


def OWNER_A(who):
    return A("owner_from_sheet_name", f"Sheet name suggests the account/owner is {who}; not stated inside the sheet.")


FP_FILE = {"shagufta": r"(?i)shagufta"}


def mapping(
    mapping_id,
    desc,
    raw,
    sheet,
    file_regex,
    header_row,
    columns,
    ignore,
    *,
    kind="leads",
    headerless=False,
    first_data_row=None,
    markers=False,
    defaults=None,
    row_rules=None,
    assumptions=None,
    issues=None,
    header_renames=None,
    expected=None,
    header_row_for_fp=None,
):
    fp = [] if headerless else headers_of(raw, header_row_for_fp or header_row)
    m = {
        "$schema": "../format/mapping.schema.json",
        "mapping_id": mapping_id,
        "version": 1,
        "kind": kind,
        "description": desc,
        "match": {
            "file_name_regex": file_regex,
            "sheet_name": sheet,
            "header_fingerprint": fp,
            "min_fingerprint_ratio": 0.7,
        },
        "layout": {
            "headerless": headerless,
            "header_row": None if headerless else header_row,
            "first_data_row": first_data_row,
            "section_markers": MARK if markers else {"enabled": False},
        },
        "columns": columns,
        "ignore_columns": ignore,
    }
    if header_renames:
        m["header_renames"] = header_renames
    if defaults:
        m["defaults"] = defaults
    if row_rules:
        m["row_rules"] = row_rules
    m["assumptions"] = assumptions or []
    m["known_issues"] = issues or []
    if expected:
        m["expected"] = expected
    write_json(OUT / f"{mapping_id}.mapping.json", m)
    out_list.append(mapping_id)


out_list: list[str] = []
SH = "Shaguftaaaaaaaaa_2.xlsx"
SHR = "shaguftaaaaaaaaa_2__"
NAME = ("Lead's Name", "full_name", "text")
HYPERLINK_NOTE = (
    "Cell holds a clickable link; engine prefers the link target over the visible text when use_hyperlink is true."
)
STRAY_NUM = [{"if_matches": r"^\d+(\.0)?$", "action": "null", "flag": "stray_number_in_notes"}]
NO_EMAIL = [{"if_matches": r"don'?t send email", "action": "null", "flag": "do_not_email_comment"}]

# --------------------------------------------------------------- Shagufta workbook (LinkedIn day-sheets)
mapping(
    "shagufta.wahaj_linkedin",
    "Main LinkedIn register for Wahaj's account: one row per lead, grouped by send-date banners.",
    SHR + "wahaj_linkedin.json",
    "Wahaj LinkedIn",
    FP_FILE["shagufta"],
    2,
    [
        C("Lead's Name", "full_name", "text"),
        C("Profile Link", "linkedin_url", "linkedin_url"),
        C("Region", "country_iso2", "country"),
        C("Status", "channels.linkedin.status", "status:linkedin"),
        C("Email Status", "channels.email.status", "status:email"),
        C("Email", "email", "email"),
        C(
            "col:H",
            "phones",
            "phone",
            note="Header cell is blank in the file; values look like '01582 478 888 (Work)' or 'Phone:478040904'.",
            value_rules=NO_EMAIL,
        ),
        C("Comments", "notes", "text", value_rules=STRAY_NUM),
    ],
    [IGN("#", NUMBERING)],
    markers=True,
    defaults={
        "fields": {"owner": "Wahaj", "linkedin_account": "Wahaj", "source_list": "Shagufta workbook / Wahaj LinkedIn"}
    },
    assumptions=[
        OWNER_A("Wahaj"),
        MARK_A,
        A("blank_status_is_unknown", "Blank status is stored as null, never guessed as 'new'.", False),
    ],
    issues=[
        "Blank header above the phone column (col H).",
        "Stray numbers/text under Comments from a side list (e.g. 'Follow up').",
        "Status 'Free Message' under Email Status is not in the status map and is reported, not guessed.",
        "Date banner 'Sepetember' is a typo and is repaired by the date parser.",
    ],
)

mapping(
    "shagufta.hamza_linkedin",
    "LinkedIn register for Hamza's account.",
    SHR + "hamza_linkedin.json",
    "Hamza LinkedIn",
    FP_FILE["shagufta"],
    1,
    [
        C("Lead's Name", "full_name", "text"),
        C("Profile Link", "linkedin_url", "linkedin_url"),
        C("Region", "country_iso2", "country"),
        C("Status", "channels.linkedin.status", "status:linkedin"),
        C("Company", "company_name", "text"),
        C("Comments", "notes", "route_account_note", value_rules=STRAY_NUM),
    ],
    [IGN("#", NUMBERING)],
    markers=True,
    defaults={
        "fields": {"owner": "Hamza", "linkedin_account": "Hamza", "source_list": "Shagufta workbook / Hamza LinkedIn"}
    },
    assumptions=[
        OWNER_A("Hamza"),
        MARK_A,
        A(
            "profile_comment_is_account",
            "A comment such as 'Wajeeha Profile' means the message was sent from that person's LinkedIn profile; stored as linkedin_account.",
        ),
    ],
    issues=["Region contains Gulf countries mostly (UAE, Qatar...); phone numbers are not present in this sheet."],
)

mapping(
    "shagufta.new_emails",
    "Leads where an email/phone was found on top of LinkedIn outreach.",
    SHR + "new_emails.json",
    "New Emails",
    FP_FILE["shagufta"],
    1,
    [
        C("Lead's Name", "full_name", "text"),
        C("LinkedIn Profile Link", "linkedin_url", "linkedin_url"),
        C("Email", "email", "email"),
        C("Phone No", "phones", "phone"),
        C("LinkedIn Message Status", "channels.linkedin.status", "status:linkedin"),
        C("Email Status", "channels.email.status", "status:email"),
    ],
    [IGN("#", NUMBERING)],
    markers=True,
    defaults={"fields": {"source_list": "Shagufta workbook / New Emails"}},
    assumptions=[MARK_A],
    issues=[
        "No Region column, so phone numbers without '+' cannot be given a country and are flagged phone_country_unknown."
    ],
)

mapping(
    "shagufta.emails",
    "Name + email list (no LinkedIn URL). All names also appear in Wahaj LinkedIn, so this adds email data to those leads.",
    SHR + "emails.json",
    "Emails",
    FP_FILE["shagufta"],
    2,
    [
        C("Lead's Name", "full_name", "text"),
        C("Emails", "email", "email"),
        C("Message Status", "channels.linkedin.status", "status:linkedin"),
        C("Email Status", "channels.email.status", "status:email"),
        C(
            "Phone No",
            "phones",
            "phone",
            value_rules=[{"if_matches": r"company'?s? e-?mail", "action": "null", "flag": "email_is_company_mailbox"}],
        ),
    ],
    [IGN("#", NUMBERING)],
    markers=True,
    defaults={"fields": {"source_list": "Shagufta workbook / Emails"}},
    assumptions=[
        MARK_A,
        A(
            "message_status_is_linkedin",
            "'Message Status' here is the LinkedIn message status (values like 'Message sent, not replied').",
        ),
    ],
    issues=[
        "No LinkedIn URL: merge with Wahaj LinkedIn is by exact normalized name only, so it goes to a review list, not an auto-merge."
    ],
)

mapping(
    "shagufta.events_planners",
    "Event planners found on LinkedIn; the sheet has no header row.",
    SHR + "events_planners.json",
    "Events Planners",
    FP_FILE["shagufta"],
    None,
    [
        C("col:B", "full_name", "text"),
        C("col:C", "linkedin_url", "linkedin_url"),
        C("col:D", "country_iso2", "country"),
        C("col:E", "channels.linkedin.status", "status:linkedin"),
        C("col:F", "channels.email.status", "status:email"),
        C("col:G", "email", "email"),
        C("col:H", "phones", "phone"),
    ],
    [IGN("col:A", NUMBERING)],
    headerless=True,
    first_data_row=1,
    defaults={"fields": {"source_list": "Shagufta workbook / Events Planners"}, "tags": ["event_planner"]},
    assumptions=[
        A(
            "headerless_positions",
            "Columns inferred from position by comparing with the other sheets (B name, C LinkedIn, D region, E status, F email status, G email, H phone).",
        )
    ],
)

mapping(
    "shagufta.phone_nos",
    "Leads reached by phone number only.",
    SHR + "phone_nos.json",
    "Phone Nos",
    FP_FILE["shagufta"],
    2,
    [
        C("Lead's Name", "full_name", "text"),
        C("Phone No", "phones", "phone"),
        C("Message Status", "channels.linkedin.status", "status:linkedin"),
        C("Phone Status", "channels.phone.status", "status:phone"),
    ],
    [IGN("#", NUMBERING)],
    defaults={"fields": {"source_list": "Shagufta workbook / Phone Nos"}},
    assumptions=[
        A(
            "phone_country_unknown",
            "No Region column: national numbers cannot be converted to E.164 without a country; they are kept raw and flagged.",
            False,
        )
    ],
)

mapping(
    "shagufta.clinics",
    "Clinics found on Facebook/other; column A is blank, header starts in column B.",
    SHR + "clinics.json",
    "Clinics",
    FP_FILE["shagufta"],
    1,
    [
        C("Clinic Name", "company_name", "text"),
        C("Clinic Niche", "industry", "text"),
        C("Profile link", "facebook_url", "url"),
        C("Region", "country_iso2", "country"),
        C("Source", "extra.found_via", "lower"),
        C("Email", "email", "email"),
        C("Phone No", "phones", "phone"),
        C("WhatsApp", "phones", "phone:whatsapp"),
        C("Comments", "notes", "route_has_website"),
        C("Status", "channels.other.status", "status:other"),
    ],
    [IGN("col:A", NUMBERING)],
    defaults={"fields": {"source_list": "Shagufta workbook / Clinics"}, "tags": ["clinic"]},
    assumptions=[
        A("region_is_city", "'Region' holds cities (Dubai, Karachi); country comes from the city hint table.", False)
    ],
    issues=[
        "Rows 32-37 contain only 'Facebook' under Source and are skipped as empty.",
        "'Has website: xyz.com' in Comments is turned into a tag + website.",
    ],
)

mapping(
    "shagufta.recruitment_agencies",
    "Recruitment agency leads (LinkedIn + email status).",
    SHR + "recruitment_agencies.json",
    "Recruitment Agencies",
    FP_FILE["shagufta"],
    1,
    [
        C("Lead's Name", "full_name", "text"),
        C("Profile Link", "linkedin_url", "linkedin_url"),
        C("Region", "country_iso2", "country"),
        C("Status", "channels.linkedin.status", "status:linkedin"),
        C("Email Status", "channels.email.status", "status:email"),
        C("Email", "email", "email"),
    ],
    [IGN("#", NUMBERING)],
    markers=True,
    defaults={"fields": {"source_list": "Shagufta workbook / Recruitment Agencies"}, "tags": ["recruitment_agency"]},
    assumptions=[MARK_A, A("owner_unknown", "Sheet does not say whose LinkedIn account was used; owner left empty.")],
)

mapping(
    "shagufta.restaurant",
    "Small restaurant-owner list from LinkedIn.",
    SHR + "restaurant.json",
    "Restaurant ",
    FP_FILE["shagufta"],
    1,
    [
        C("Lead's Name", "full_name", "text"),
        C("Profile Link", "linkedin_url", "linkedin_url"),
        C("Region", "country_iso2", "country"),
        C("Status", "channels.linkedin.status", "status:linkedin"),
        C("Email Status", "channels.email.status", "status:email"),
        C("Email", "email", "email"),
    ],
    [IGN("#", NUMBERING)],
    defaults={"fields": {"source_list": "Shagufta workbook / Restaurant"}, "tags": ["restaurant"]},
    assumptions=[A("owner_unknown", "Sheet does not say whose LinkedIn account was used; owner left empty.")],
    issues=[
        "Sheet name has a trailing space ('Restaurant '); the engine matches sheet names ignoring surrounding spaces."
    ],
)

# weekly report (activity, not leads)
mapping(
    "shagufta.weekly_report",
    "Daily activity counts per week (not a lead list). Parsed by parse_weekly_report into activity records, with totals cross-checked.",
    SHR + "weekly_report.json",
    "Weekly Report",
    FP_FILE["shagufta"],
    2,
    [
        C("Date", "activity.date", "date"),
        C("Total Connection Requests Sent", "activity.requests_sent", "int"),
        C("Accepted /Messages Sent", "activity.accepted_or_messages_sent", "int"),
        C("Meetings Booked", "activity.meetings_booked", "int"),
        C("Replied", "activity.replied", "int"),
        C("Message Left on Seen", "activity.left_on_seen", "int"),
        C("Not Interested", "activity.not_interested", "int"),
        C(
            "col:K",
            "activity.meeting_lead_name",
            "text",
            note="Unlabelled column beside Meetings Booked; holds the name of the lead who booked.",
        ),
    ],
    [IGN("#", "Day counter")],
    kind="activity_report",
    assumptions=[
        A(
            "report_is_wahaj",
            "Weekly report is assumed to be for the Wahaj LinkedIn account (it is in the same workbook and its numbers match that sheet's date banners).",
        )
    ],
    issues=[
        "Cells such as 'Not Verified Yet' and 'LinkedIn Weekly Connection Requests Limit' are text inside number columns; they are stored as events/flags, not numbers.",
        "The 'Total' row can disagree with the sum of the days; the engine reports both numbers.",
    ],
)

# --------------------------------------------------------------- Meeting tracker
TR = "LinkedIn_Meetings_TrackRecord_.xlsx"
TRR = "linkedin_meetings_trackrecord__"
mapping(
    "tracker.haseeb_linkedin",
    "Meeting tracker for Haseeb (names only, status + comments).",
    TRR + "haseeb_linkedin.json",
    "Haseeb LinkedIn ",
    r"(?i)trackrecord",
    1,
    [
        C("Lead's Name", "full_name", "text"),
        C("Status", "channels.linkedin.status", "status:linkedin"),
        C("Comments", "notes", "text"),
    ],
    [IGN("#", NUMBERING)],
    defaults={"fields": {"owner": "Haseeb", "linkedin_account": "Haseeb", "source_list": "Meetings tracker / Haseeb"}},
    assumptions=[OWNER_A("Haseeb")],
    issues=["Names look like 'Name + company' mixed (e.g. 'Marline Holistiq'); split is a human decision."],
)
mapping(
    "tracker.wahaj_linkedin",
    "Meeting tracker for Wahaj (status, last contacted date, follow-up).",
    TRR + "wahaj_linkedin.json",
    "Wahaj LinkedIn",
    r"(?i)trackrecord",
    1,
    [
        C("Lead's Name", "full_name", "text"),
        C("Status", "channels.linkedin.status", "status:linkedin"),
        C("Last Contacted", "channels.linkedin.date_contacted", "date"),
        C("Comments", "notes", "text"),
        C("Follow up", "follow_up_note", "text"),
    ],
    [IGN("#", NUMBERING), IGN("col:F", "Empty column"), IGN("col:G", "Empty column"), IGN("col:H", "Empty column")],
    defaults={"fields": {"owner": "Wahaj", "linkedin_account": "Wahaj", "source_list": "Meetings tracker / Wahaj"}},
    assumptions=[OWNER_A("Wahaj")],
    issues=[
        "Meeting counts here disagree with the Wahaj LinkedIn register for some leads; the tracker is treated as newer for status."
    ],
)

# --------------------------------------------------------------- Company lists
mapping(
    "dubai.dubai_companies",
    "Dubai/UAE companies with CEO contact.",
    "dubai_outreach_zirium__dubai_companies.json",
    "Dubai Companies",
    r"(?i)dubai_outreach",
    1,
    [
        C("Company Name", "company_name", "text"),
        C("Company LinkedIn URL", "company_linkedin_url", "linkedin_company_url"),
        C("Region", "country_iso2", "country"),
        C("CEO / Primary Contact", "full_name", "name_role"),
        C("Contact LinkedIn", "linkedin_url", "linkedin_url"),
        C("Website Link", "website", "url"),
        C("About", "about", "text"),
        C("Phone Number", "phones", "phone"),
        C("CEO / Contact Email", "email", "email"),
        C("Contact Status", "channels.linkedin.status", "status:linkedin"),
    ],
    [],
    header_renames={"Not contacted": "Contact Status"},
    defaults={"fields": {"source_list": "Dubai outreach"}},
    assumptions=[
        A(
            "header_is_a_value",
            "The last header is the word 'Not contacted' (a status value, not a column name); renamed to 'Contact Status'.",
            False,
        ),
        A(
            "status_channel",
            "Status is assumed to refer to LinkedIn, since the list has LinkedIn URLs and no other channel.",
        ),
    ],
    issues=[
        "'CEO / Primary Contact' holds 'Name - Title'; title is split off into job_title.",
        "Region 'California' is a US state: country resolves to US.",
    ],
)
mapping(
    "austria.tech_companies",
    "Austrian tech companies with CEO contact.",
    "austria_based_companies_1__tech_companies.json",
    "Tech Companies",
    r"(?i)austria",
    1,
    [
        C("Company Name", "company_name", "text"),
        C("LinkedIn URL", "company_linkedin_url", "linkedin_company_url"),
        C("Country", "country_iso2", "country"),
        C("CEO", "full_name", "text"),
        C("CEO LinkedIn", "linkedin_url", "linkedin_url"),
        C("Website Link", "website", "url"),
        C("About", "about", "text"),
        C("Contact Status", "channels.linkedin.status", "status:linkedin"),
        C("Date Contacted", "channels.linkedin.date_contacted", "date"),
        C("Phone Number", "phones", "phone"),
        C("Emails", "email", "email"),
    ],
    [],
    header_renames={"Austria": "Country"},
    defaults={"fields": {"source_list": "Austria tech companies"}},
    assumptions=[
        A(
            "header_is_a_value",
            "Third header is the word 'Austria' (a country value, not a column name); renamed to 'Country'.",
            False,
        )
    ],
    issues=["Links are =HYPERLINK() formulas; the cached text equals the URL so no special handling is needed."],
)
mapping(
    "saudia.leads",
    "Saudi tech companies with CEO contact.",
    "saudia_outreach_zirium_1__leads.json",
    "Leads",
    r"(?i)saudia",
    1,
    [
        C("Company Name", "company_name", "text"),
        C("Country", "country_iso2", "country"),
        C(
            "Company's Linkedin",
            "company_linkedin_url",
            "linkedin_company_url",
            use_hyperlink=True,
            note=HYPERLINK_NOTE,
        ),
        C("Ceo Name", "full_name", "text"),
        C(" Linkedin", "linkedin_url", "linkedin_url", use_hyperlink=True, note=HYPERLINK_NOTE),
        C("Status", "channels.linkedin.status", "status:linkedin"),
        C("Website", "website", "url", use_hyperlink=True),
        C("Contact Details", "phones", "split_email", "phone"),
        C("Date Contacted", "channels.linkedin.date_contacted", "date_or_note"),
        C("Follow-up Date", "follow_up_date", "date_or_note"),
        C("About", "about", "text"),
    ],
    [IGN("#", NUMBERING)],
    row_rules=[
        {"if": {"all_blank": ["Company Name", "Ceo Name"]}, "reason": "list_title_or_blank_row", "action": "skip"}
    ],
    defaults={"fields": {"source_list": "Saudia outreach"}},
    assumptions=[
        A(
            "country_is_city",
            "'Country' column actually holds a city (Riyadh); country is resolved from the city hint table (SA).",
            False,
        )
    ],
    issues=[
        "Visible text in link cells is a page title (e.g. 'Araby.AI | LinkedIn'); the real URL is in the cell hyperlink.",
        "Phone cells are formulas like =+966534775856 (cached number). One cell holds a phone and an email together and is split.",
    ],
)

# --------------------------------------------------------------- edtech
ED = "edtech_outreach_list_v2__"


def eh(col):
    return headers_of(ED + "outreach_list.json", 1)[ord(col) - 65]


mapping(
    "edtech.outreach_list",
    "International EdTech prospects with ready-made connection note and follow-up (formulas).",
    ED + "outreach_list.json",
    "Outreach list",
    r"(?i)edtech",
    1,
    [
        C("Tier", "fit_tier", "fit_tier"),
        C("Company", "company_name", "text"),
        C("Country", "country_iso2", "country"),
        C("What they build", "about", "text"),
        C("LinkedIn followers", "followers", "int"),
        C("Verified?", "extra.verified", "text"),
        C("Who to message", "extra.who_to_message", "text"),
        C("First name (edit)", "first_name", "text"),
        C("Pitch angle", "suggested_pitch", "text"),
        C("Opener (personalised line)", "extra.opener", "text"),
        C("Connection note (copy)", "extra.connection_note_draft", "text"),
        C(eh("N"), "extra.followup_draft", "text"),
        C("LinkedIn page", "company_linkedin_url", "linkedin_company_url", use_hyperlink=True),
        C("Website", "website", "url", use_hyperlink=True),
        C("Status", "channels.linkedin.status", "status:linkedin"),
        C("Date sent", "channels.linkedin.date_contacted", "date"),
        C("Notes / risks", "notes", "text"),
    ],
    [
        IGN("#", NUMBERING),
        IGN("Note length (keep <=200)", "Formula =LEN(note); recomputed by the dashboard."),
        IGN("Find people on LinkedIn", "Search link, not lead data."),
    ],
    defaults={"fields": {"source_list": "EdTech outreach v2"}, "tags": ["edtech"]},
    assumptions=[
        A(
            "who_to_message_is_text",
            "'Who to message' is free text ('CEO David Neville (co-founder)'); kept in extra, no person record is created until a human picks the person.",
            False,
        )
    ],
    issues=[
        "Connection note and follow-up are Excel formulas using the Settings sheet (name, company). The cached text is kept as a sample of the manager's own draft wording; "
        "the rule engine must recompute them from templates.",
        "Fit Tier here is A/B only.",
    ],
)
mapping(
    "edtech.parked",
    "Companies deliberately parked (not to be contacted now).",
    ED + "parked.json",
    "Parked",
    r"(?i)edtech",
    1,
    [
        C("Company", "company_name", "text"),
        C("Country", "country_iso2", "country"),
        C("LinkedIn followers", "followers", "int"),
        C("What they build", "about", "text"),
        C("Why parked", "extra.why_parked", "text"),
        C("Original 'Prospect fit'", "extra.original_prospect_fit", "text"),
        C("LinkedIn page", "company_linkedin_url", "linkedin_company_url", use_hyperlink=True),
        C("Website", "website", "url", use_hyperlink=True),
    ],
    [],
    defaults={"fields": {"source_list": "EdTech outreach v2 / Parked"}, "tags": ["edtech", "parked"]},
    assumptions=[
        A(
            "parked_means_hold",
            "Parked rows should not receive drafts. Tag 'parked' is added so the rule engine can exclude them.",
        )
    ],
)
mapping(
    "edtech.settings",
    "Key/value settings used by the edtech message formulas (name, company, descriptor, links). Not leads.",
    ED + "settings.json",
    "Settings",
    r"(?i)edtech",
    1,
    [],
    [],
    kind="settings_kv",
    headerless=True,
    first_data_row=2,
    assumptions=[
        A(
            "settings_become_template_vars",
            "These become template variables: sender_first_name, sender_company, descriptor, portfolio_link, booking_link.",
            False,
        )
    ],
    issues=["Read me sheet is documentation only and is not imported."],
)

# --------------------------------------------------------------- US event planners (Instagram)
UP = "us_based_eventplanners__leads.json"
mapping(
    "us_eventplanners.leads",
    "US event planners found on Instagram.",
    UP,
    "Leads",
    r"(?i)eventplanners",
    1,
    [
        C("Business / Planner", "company_name", "text"),
        C("Instagram Handle", "instagram_handle", "instagram"),
        C("Instagram Link", "instagram_url", "url", use_hyperlink=True),
        C("City", "city", "text"),
        C("State", "country_iso2", "country"),
        C("Followers", "followers", "int"),
        C("Fit Tier", "fit_tier", "fit_tier"),
        C("Specialty / Niche (detailed)", "industry", "text"),
        C("Suggested Pitch / Digital Product", "suggested_pitch", "text"),
        C("Outreach Status", "channels.instagram.status", "status:instagram"),
        C("Date Contacted", "channels.instagram.date_contacted", "date"),
        C("Follow-up Date", "follow_up_date", "date"),
        C("Response", "reply_text", "text"),
        C("Your Notes", "notes", "text"),
    ],
    [IGN("#", NUMBERING)],
    defaults={"fields": {"source_list": "US event planners (Instagram)"}, "tags": ["event_planner"]},
    assumptions=[
        A(
            "state_column_has_states",
            "'State' holds US states or 'United States'; the country is always US, the state goes to region_state.",
            False,
        ),
        A("instagram_is_channel", "Outreach is on Instagram (no email/phone in this file)."),
    ],
    issues=[
        "Instagram Link cells are =HYPERLINK() formulas.",
        "'New York / New Jersey' resolves to the last state only.",
    ],
)

# --------------------------------------------------------------- Google Maps style lists
GM = "leads_no_website__"
for sheet, raw, mid, tag, _city in [
    ("Rest Houses - Lahore", "rest_houses_lahore", "leads_no_website.rest_houses", "guest_house", "Lahore"),
    ("Clinics - Lahore & Islamabad", "clinics_lahore_islamabad", "leads_no_website.clinics", "clinic", None),
]:
    mapping(
        mid,
        f"Google-Maps businesses with no website ({sheet}).",
        GM + raw + ".json",
        sheet,
        r"(?i)leads_no_website",
        1,
        [
            C("Business", "company_name", "text"),
            C("City", "city", "text"),
            C("Area", "area", "text"),
            C("Address", "address", "text"),
            C("Phone (WhatsApp)", "phones", "phone:whatsapp"),
            C("Google Rating", "rating", "float"),
            C("Reviews", "review_count", "int"),
            C("Website Status", "website_status", "text"),
            C("Lead Strength", "lead_strength", "strength"),
            C("Google Maps", "google_maps_url", "google_maps", use_hyperlink=True),
            C("Contacted?", "channels.whatsapp.status", "status:whatsapp"),
            C("Reply / Notes", "notes", "text"),
        ],
        [],
        defaults={
            "fields": {"country_iso2": "PK", "source_list": f"Google Maps - no website ({sheet})"},
            "tags": [tag],
            "compute_no_website": True,
        },
        row_rules=[{"if": {"starts_with": {"Business": "Source:"}}, "reason": "footer_source_note", "action": "note"}],
        assumptions=[
            A(
                "country_pk",
                "All businesses are in Pakistan (Lahore/Islamabad), so default country PK is applied and used for phone parsing.",
                False,
            ),
            A("phone_is_whatsapp", "Column title 'Phone (WhatsApp)' means the number is also on WhatsApp.", False),
        ],
        issues=[
            "The 'Google Maps' column shows the word 'Open map'; the real link is the cell hyperlink.",
            "Footer row with the data source is stored as a list note.",
        ],
    )

mapping(
    "restaurants_lahore.csv",
    "Google Maps scrape of Lahore restaurants (CSV, snake_case headers).",
    "restuarants_in_lahore__csv.json",
    None,
    r"(?i)restuarants_in_lahore",
    1,
    [
        C("name", "company_name", "text"),
        C("category", "industry", "text"),
        C("rating", "rating", "float"),
        C("reviews", "review_count", "int"),
        C("address", "address", "text"),
        C("phone", "phones", "phone"),
        C("website", "website", "url"),
        C("email", "email", "email"),
        C("google_maps_url", "google_maps_url", "google_maps"),
    ],
    [],
    defaults={
        "fields": {"country_iso2": "PK", "city": "Lahore", "source_list": "Google Maps scrape - Lahore restaurants"},
        "tags": ["restaurant"],
    },
    assumptions=[
        A("country_pk", "The file name says Lahore; country PK and city Lahore are applied as defaults.", False)
    ],
    issues=[
        "Some 'website' values are Facebook/Foodpanda pages; they are routed to facebook_url or flagged website_is_third_party_page.",
        "Some emails are generic mailboxes (info@, support@); flagged and never used to merge two businesses.",
    ],
)

# --------------------------------------------------------------- email-only lists
mapping(
    "clean_email_list.emails",
    "A plain list of emails with no header and no names.",
    "clean_email_list_1__emails.json",
    "Emails",
    r"(?i)clean_email",
    None,
    [C("col:A", "email", "email")],
    [],
    headerless=True,
    first_data_row=1,
    defaults={"fields": {"source_list": "Clean email list"}},
    assumptions=[
        A(
            "first_row_is_data",
            "Row 1 is an email (no header). Tools that auto-detect headers would treat it as a header; this mapping says headerless.",
            False,
        )
    ],
    issues=["Leads have no name: display name is the email and they are flagged needs_enrichment_no_name."],
)
mapping(
    "emails_ceos.sheet1",
    "Name + email list, same layout as the Emails sheet in the Shagufta workbook.",
    "emails_ceos__sheet1.json",
    "Sheet1",
    r"(?i)emails_ceos",
    2,
    [
        C("Lead's Name", "full_name", "text"),
        C("Emails", "email", "email"),
        C("Message Status", "channels.linkedin.status", "status:linkedin"),
        C("Email Status", "channels.email.status", "status:email"),
    ],
    [IGN("#", NUMBERING)],
    markers=True,
    defaults={"fields": {"source_list": "CEO emails"}},
    assumptions=[MARK_A],
    issues=["All 90 emails also appear in the Shagufta 'Emails' sheet."],
)

write_json(
    OUT / "_index.json",
    {
        "_about": "Index of mapping files. 'ignored_sheets' are documentation, not data.",
        "mappings": sorted(out_list),
        "ignored_sheets": [
            {
                "file": "edtech_outreach_list_v2.xlsx",
                "sheet": "Read me",
                "reason": "Instructions text; its rules are summarised in docs/OBSERVATIONS.md",
            }
        ],
    },
)
print(len(out_list), "mapping files written")
