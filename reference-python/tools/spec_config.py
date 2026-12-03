#!/usr/bin/env python3
"""Writes every file in config/ and schema/ (the 'rulebook' the import engine reads).

Evidence tags used in the JSON:
  user_file:<name>     seen in the files the team uploaded
  research:R##         seen in a vendor doc / standard (see json-mapping/config/research_sources.json)
  common_convention    widely used naming, NOT verified against a specific source
"""

import json
import unicodedata
from pathlib import Path

import pycountry

US_STATES = [
    "Alabama",
    "Alaska",
    "Arizona",
    "Arkansas",
    "California",
    "Colorado",
    "Connecticut",
    "Delaware",
    "Florida",
    "Georgia",
    "Hawaii",
    "Idaho",
    "Illinois",
    "Indiana",
    "Iowa",
    "Kansas",
    "Kentucky",
    "Louisiana",
    "Maine",
    "Maryland",
    "Massachusetts",
    "Michigan",
    "Minnesota",
    "Mississippi",
    "Missouri",
    "Montana",
    "Nebraska",
    "Nevada",
    "New Hampshire",
    "New Jersey",
    "New Mexico",
    "New York",
    "North Carolina",
    "North Dakota",
    "Ohio",
    "Oklahoma",
    "Oregon",
    "Pennsylvania",
    "Rhode Island",
    "South Carolina",
    "South Dakota",
    "Tennessee",
    "Texas",
    "Utah",
    "Vermont",
    "Virginia",
    "Washington",
    "West Virginia",
    "Wisconsin",
    "Wyoming",
    "District of Columbia",
]


def nkey(s):
    import re

    s = unicodedata.normalize("NFKC", str(s)).lower()
    return re.sub(r"[\W_]+", "", s)


def dump(path, obj):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with Path(path).open("w", encoding="utf-8") as f:
        json.dump(obj, f, indent=2, ensure_ascii=False)
        f.write("\n")


# ---------------------------------------------------------------- research sources
RESEARCH = [
    (
        "R01",
        "HubSpot - understand the import tool",
        "https://knowledge.hubspot.com/import-and-export/understand-the-import-tool",
        "Map file columns to properties; preview of first 3 rows; unique identifiers (email, domain, Record ID) prevent duplicates.",
    ),
    (
        "R02",
        "HubSpot - imports API",
        "https://developers.hubspot.com/docs/api/crm/imports",
        "columnMappings array; default operation UPSERT; dateFormat options MONTH_DAY_YEAR / DAY_MONTH_YEAR / YEAR_MONTH_DAY.",
    ),
    (
        "R03",
        "HubSpot - lifecycle stages and lead status",
        "https://knowledge.hubspot.com/records/use-lifecycle-stages",
        "Default Lead Status: New, Open, In Progress, Open Deal, Unqualified, Attempted to Contact, Connected, Bad Timing.",
    ),
    (
        "R04",
        "Salesforce Trailhead - Data Import Wizard",
        "https://trailhead.salesforce.com/content/learn/projects/import-and-export-with-data-management-tools/use-the-data-import-wizard",
        "Match Lead by Email; assign lead source; map columns such as Owner -> Lead Owner, Address Line 1 -> Street.",
    ),
    (
        "R05",
        "Salesforce Trailhead - import data module",
        "https://trailhead.salesforce.com/content/learn/modules/lex_implementation_data_management/lex_implementation_data_import",
        "Wizard auto-maps what it can; unmapped fields are not imported; review the mapped/unmapped list.",
    ),
    (
        "R06",
        "Salesforce Trailhead - configure, map and submit import",
        "https://trailhead.salesforce.com/content/learn/modules/data-import/configure-map-and-submit-your-import",
        "Mapping suggestions carry High / Medium / Low confidence; a mapping can be saved and reused.",
    ),
    (
        "R07",
        "Salesforce Lead Status object",
        "https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_leadstatus.htm",
        "Lead status is a picklist (e.g. Open, Qualified, Converted) with IsConverted / IsDefault / SortOrder.",
    ),
    (
        "R08",
        "Pipedrive - import from spreadsheet",
        "https://support.pipedrive.com/en/article/importing-data-into-pipedrive-with-spreadsheets",
        "One tab per import; header row required; preview step; import history shows added/updated/merged/skipped; imports can be reverted.",
    ),
    (
        "R09",
        "Pipedrive - import fields",
        "https://support.pipedrive.com/en/article/import-fields",
        "Default / system / custom fields; create a custom field first when data has no matching field.",
    ),
    (
        "R10",
        "Zoho CRM - import data into a module",
        "https://help.zoho.com/portal/en/kb/crm/data-administration/import-data/articles/import-data-into-a-crm-module",
        "CSV/XLS/XLSX/VCF; remove unwanted columns; Apply Auto Mapping; first rows shown as sample while mapping.",
    ),
    (
        "R11",
        "Zoho CRM - import FAQ",
        "https://help.zoho.com/portal/en/kb/crm-v2/faqs/data-administration/import/articles/crm-v2-exist-faqs-import",
        "Import fails when a dropdown value is missing in CRM or date format is not mapped; Last Name is required for Leads/Contacts.",
    ),
    (
        "R12",
        "Apollo - import a CSV of contacts",
        "https://knowledge.apollo.io/hc/en-us/articles/4409161532045-Upload-a-CSV-of-Contacts-to-Apollo",
        "Map CSV headers to Apollo fields; multi-value cells separated by semicolon; keep files under 10,000 rows.",
    ),
    (
        "R13",
        "Apollo - CSV enrichment",
        "https://knowledge.apollo.io/hc/en-us/articles/4409226361229-Use-CSV-Enrichment",
        "Minimum column groups: First Name + Last Name + Company URL/Name; accounts: Account Website / Account LinkedIn URL / Account Domain.",
    ),
    (
        "R14",
        "lemlist - import leads from CSV",
        "https://help.lemlist.com/en/articles/4515109-how-to-import-leads-from-a-csv-file",
        "Default variables: email, firstName, lastName, companyName, companyDomain, linkedinUrl, phone, picture, icebreaker; row 1 must be headers.",
    ),
    (
        "R15",
        "lemlist - choose the right CSV import type",
        "https://help.lemlist.com/en/articles/7219824-choose-the-right-csv-import-type",
        "Each CSV column is assigned a default type or a custom variable.",
    ),
    (
        "R16",
        "Instantly - upload leads with a CSV",
        "https://help.instantly.ai/en/articles/9214308-upload-leads-with-a-csv-file",
        "No duplicate column names, max 20 characters per column name, UTF-8 encoding.",
    ),
    (
        "R17",
        "Instantly - how to upload leads with a CSV",
        "https://help.instantly.ai/en/articles/6254215-how-to-upload-leads-with-a-csv-file",
        "Email column required; header names should start with capital letters; optional duplicate check across all lists.",
    ),
    (
        "R18",
        "Close - importing leads from file",
        "https://help.close.com/docs/importing-leads-from-file",
        "Header row used to guess field assignment; semicolon separates multiple emails/phones; dates like 2024-02-05; import can be reverted.",
    ),
    (
        "R19",
        "Salesflow - CSV import template",
        "https://salesflow.io/blog/seamless-data-migration-csv-contact-integration-salesflow",
        "Template headers: First Name, Last Name, LinkedIn URL, Company, Job Title, Email, Phone; standard profile URLs only (no Sales Navigator URLs).",
    ),
    (
        "R20",
        "PhantomBuster - Sales Navigator export columns",
        "https://phantombuster.com/blog/?p=8444",
        "Default export columns: Full Name, First Name, Last Name, Job Title, Company Name, Location, LinkedIn Profile URL, Source; dedupe by profile URL.",
    ),
    (
        "R21",
        "PhantomBuster - LinkedIn Profile Scraper",
        "https://support.phantombuster.com/hc/en-us/articles/26971030050834-How-to-Use-the-LinkedIn-Profile-Scraper",
        "Profile output includes identity, job/company, education, location and optional professional email.",
    ),
    (
        "R22",
        "Outscraper - Google Maps data dictionary",
        "https://outscraper.com/google-maps-scraper-v2/",
        "Google Maps export column dictionary (name, subtypes, rating, reviews, ...).",
    ),
    (
        "R23",
        "Reply.io - contact deduplication",
        "https://how.reply.io/behavior/contact-deduplication.md",
        "LinkedIn URLs normalized to https://www.linkedin.com/in/username; trailing slash, query string, http/https and www ignored when matching.",
    ),
    (
        "R24",
        "Recruitly - deduping records at scale",
        "https://recruitly.io/resources/how-we-dedupe-candidate-records-at-scale",
        "Auto-merge only when at least one strong signal agrees and no strong signal disagrees (LinkedIn vanity, phone, verified email).",
    ),
    (
        "R25",
        "Stacksync - duplicate records best practices",
        "https://www.stacksync.com/blog/eliminating-duplicate-records-when-you-sync-crm-systems-best-practices-for-clean-data.md",
        "Matching hierarchy: external ID, then lowercased email, then phone (E.164) + last name + zip.",
    ),
    (
        "R26",
        "E.164 phone format",
        "https://sent.dm/resources/e164-phone-format",
        "Max 15 digits, leading +, structural regex ^\\+[1-9]\\d{1,14}$; libphonenumber for country-aware validation (secondary source).",
    ),
    (
        "R27",
        "ISO 3166 country codes",
        "https://help.iso.org/en/articles/376285-iso-3166-international-standard-for-country-codes-and-subdivisions",
        "ISO 3166-1 alpha-2 two-letter codes (249 current). EU institutions use EL for Greece and UK for the United Kingdom, ISO uses GR and GB.",
    ),
    (
        "R28",
        "Import wizard UX - four explicit steps",
        "https://dev.to/manukminasyan/how-i-rebuilt-csv-imports-to-handle-10000-messy-rows-without-breaking-26ng",
        "Upload -> Map columns -> Review values -> Preview and import; warn when no matchable field (ID/email/domain) is mapped.",
    ),
    (
        "R29",
        "CSVBox - AI column mapping layers",
        "https://csvbox.io/resources/ai-column-mapping",
        "Matching cascade: exact -> normalized -> fuzzy string distance -> semantic.",
    ),
    (
        "R30",
        "Dromo - data mapping best practices",
        "https://dromo.io/blog/data-mapping-best-practices-csv-imports",
        "Use fuzzy matching and synonyms rather than exact header comparison; map enum values too.",
    ),
    (
        "R31",
        "DataPorter - auto-map heuristics",
        "https://seryllns.github.io/data_porter/MAPPING",
        "Order: user mapping, code mapping, auto-map (exact name, then synonym table); synonym examples such as 'E-mail Address' -> email.",
    ),
    (
        "R32",
        "Lead Hero - upload leads by CSV",
        "https://intercom.help/lead-hero/en/articles/16197417-upload-leads-by-csv",
        "Header matching ignores spaces, capitals and punctuation; 'Ignore column' discards data; phone column decides if a lead can be called.",
    ),
    (
        "R33",
        "Microsoft Dynamics 365 - import data",
        "https://learn.microsoft.com/en-us/dynamics365/marketing/import-data",
        "Unmapped columns are not imported (or choose Ignore); picklist source values can be mapped to target values.",
    ),
    (
        "R34",
        "JSON Schema 2020-12 - object",
        "https://json-schema.org/understanding-json-schema/reference/object",
        "properties / required / additionalProperties / unevaluatedProperties semantics.",
    ),
    (
        "R35",
        "mfyz - designing scalable CSV importers",
        "https://mfyz.com/designing-scalable-csv-importers-what-a-good-importer-should-do/",
        "Preview as a real workspace with row statuses; reuse mapping when people add more files.",
    ),
    (
        "R36",
        "SaaS import and mapping UX patterns",
        "https://www.saasui.design/blog/saas-data-import-mapping-ux-patterns",
        "Anti-patterns: no auto-matching, unmatched columns vanishing silently, a mapping step that forgets everything.",
    ),
]


def research_sources():
    return {
        "_about": "Pages actually read during research (Nov 2026). 'finding' is a paraphrase of what the page said, not a quote.",
        "sources": [{"id": i, "title": t, "url": u, "finding": f} for i, t, u, f in RESEARCH],
    }


# ---------------------------------------------------------------- canonical fields + aliases
# (key, label for template, type, description, aliases[(text, evidence)])
FIELDS = [
    (
        "full_name",
        "Full Name",
        "string",
        "Person's full name (decision maker / contact).",
        [
            ("Lead's Name", "user_file:Shagufta workbook"),
            ("Lead Name", "common_convention"),
            ("Name", "common_convention"),
            ("Ceo Name", "user_file:Saudia_Outreach"),
            ("CEO", "user_file:Austria_Based_Companies"),
            ("CEO / Primary Contact", "user_file:Dubai_Outreach"),
            ("Contact Name", "common_convention"),
            ("Full Name", "research:R20"),
            ("Prospect Name", "common_convention"),
            ("Decision Maker", "common_convention"),
        ],
    ),
    (
        "first_name",
        "First Name",
        "string",
        "Given name (used in message drafts).",
        [
            ("First Name", "research:R12"),
            ("firstName", "research:R14"),
            ("fname", "research:R35"),
            ("First name (edit)", "user_file:edtech_outreach_list_v2"),
        ],
    ),
    (
        "last_name",
        "Last Name",
        "string",
        "Family name.",
        [("Last Name", "research:R12"), ("lastName", "research:R14"), ("lname", "common_convention")],
    ),
    (
        "job_title",
        "Job Title",
        "string",
        "Role of the contact.",
        [
            ("Job Title", "research:R19"),
            ("Title", "research:R12"),
            ("Position", "common_convention"),
            ("Role", "common_convention"),
        ],
    ),
    (
        "company_name",
        "Company Name",
        "string",
        "Company / business / clinic / restaurant / planner name.",
        [
            ("Company Name", "research:R20"),
            ("Company", "research:R19"),
            ("companyName", "research:R14"),
            ("Business", "user_file:leads_no_website"),
            ("Business / Planner", "user_file:US_Based_EventPlanners"),
            ("Clinic Name", "user_file:Shagufta workbook"),
            ("name", "user_file:restuarants_in_lahore.csv"),
            ("Organization", "common_convention"),
            ("Account Name", "research:R04"),
        ],
    ),
    (
        "company_linkedin_url",
        "Company LinkedIn URL",
        "url",
        "LinkedIn company page.",
        [
            ("Company LinkedIn URL", "user_file:Dubai_Outreach"),
            ("Company's Linkedin", "user_file:Saudia_Outreach"),
            ("LinkedIn URL (company)", "user_file:Austria_Based_Companies"),
            ("LinkedIn page", "user_file:edtech_outreach_list_v2"),
            ("Account LinkedIn URL", "research:R13"),
        ],
    ),
    (
        "linkedin_url",
        "LinkedIn URL",
        "url",
        "Personal LinkedIn profile (canonical https://www.linkedin.com/in/<slug>).",
        [
            ("LinkedIn URL", "research:R19"),
            ("linkedinUrl", "research:R14"),
            ("LinkedIn Profile URL", "research:R20"),
            ("Profile Link", "user_file:Shagufta workbook"),
            ("LinkedIn Profile Link", "user_file:Shagufta workbook"),
            ("Contact LinkedIn", "user_file:Dubai_Outreach"),
            ("CEO LinkedIn", "user_file:Austria_Based_Companies"),
            ("Linkedin", "user_file:Saudia_Outreach"),
            ("Profile URL", "common_convention"),
        ],
    ),
    (
        "email",
        "Email",
        "email",
        "Primary email (lowercase).",
        [
            ("Email", "research:R17"),
            ("Emails", "user_file:Shagufta workbook"),
            ("Email Address", "research:R01"),
            ("E-mail Address", "research:R31"),
            ("email_address", "research:R18"),
            ("CEO / Contact Email", "user_file:Dubai_Outreach"),
            ("Work Email", "common_convention"),
            ("Contact Email", "common_convention"),
        ],
    ),
    (
        "phones",
        "Phone",
        "phone",
        "Phone number(s); stored as E.164 when the country is known.",
        [
            ("Phone", "research:R19"),
            ("Phone No", "user_file:Shagufta workbook"),
            ("Phone Number", "user_file:Austria_Based_Companies"),
            ("Contact Details", "user_file:Saudia_Outreach"),
            ("Phone (WhatsApp)", "user_file:leads_no_website"),
            ("WhatsApp", "user_file:Shagufta workbook"),
            ("Mobile", "common_convention"),
            ("Tel", "common_convention"),
        ],
    ),
    (
        "website",
        "Website",
        "url",
        "Company's own website (social pages are routed elsewhere).",
        [
            ("Website", "user_file:Saudia_Outreach"),
            ("Website Link", "user_file:Austria_Based_Companies"),
            ("Account Website", "research:R13"),
            ("website", "user_file:restuarants_in_lahore.csv"),
            ("Site", "common_convention"),
            ("companyDomain", "research:R14"),
        ],
    ),
    (
        "instagram_handle",
        "Instagram",
        "string",
        "Instagram handle without @.",
        [("Instagram Handle", "user_file:US_Based_EventPlanners"), ("Instagram", "common_convention")],
    ),
    (
        "instagram_url",
        "Instagram URL",
        "url",
        "Instagram profile link.",
        [("Instagram Link", "user_file:US_Based_EventPlanners")],
    ),
    (
        "facebook_url",
        "Facebook URL",
        "url",
        "Facebook page link.",
        [("Profile link", "user_file:Shagufta workbook (Clinics)"), ("Facebook", "common_convention")],
    ),
    (
        "google_maps_url",
        "Google Maps URL",
        "url",
        "Google Maps place link (tracking parameters removed).",
        [
            ("google_maps_url", "user_file:restuarants_in_lahore.csv"),
            ("Google Maps", "user_file:leads_no_website"),
            ("Maps Link", "common_convention"),
        ],
    ),
    (
        "address",
        "Address",
        "string",
        "Street address.",
        [
            ("Address", "user_file:leads_no_website"),
            ("address", "user_file:restuarants_in_lahore.csv"),
            ("Street", "research:R04"),
        ],
    ),
    ("city", "City", "string", "City.", [("City", "user_file:leads_no_website"), ("Location", "research:R20")]),
    ("area", "Area", "string", "Neighbourhood / district.", [("Area", "user_file:leads_no_website")]),
    ("region_state", "State / Region", "string", "State or province.", [("State", "user_file:US_Based_EventPlanners")]),
    (
        "country",
        "Country",
        "string",
        "Country name or code (converted to ISO 3166-1 alpha-2).",
        [
            ("Country", "user_file:Dubai/Saudia/edtech"),
            ("Region", "user_file:Shagufta workbook"),
            ("Country/Region", "common_convention"),
        ],
    ),
    (
        "industry",
        "Industry",
        "string",
        "Industry / niche / category.",
        [
            ("Industry", "common_convention"),
            ("Clinic Niche", "user_file:Shagufta workbook"),
            ("category", "user_file:restuarants_in_lahore.csv"),
            ("Specialty / Niche (detailed)", "user_file:US_Based_EventPlanners"),
        ],
    ),
    (
        "about",
        "About",
        "string",
        "Short description of the company.",
        [("About", "user_file:Austria_Based_Companies"), ("What they build", "user_file:edtech_outreach_list_v2")],
    ),
    (
        "rating",
        "Rating",
        "number",
        "Google rating.",
        [("Google Rating", "user_file:leads_no_website"), ("rating", "user_file:restuarants_in_lahore.csv")],
    ),
    (
        "review_count",
        "Reviews",
        "integer",
        "Number of Google reviews.",
        [("Reviews", "user_file:leads_no_website"), ("reviews", "user_file:restuarants_in_lahore.csv")],
    ),
    ("followers", "Followers", "integer", "Social followers.", [("Followers", "user_file:US_Based_EventPlanners")]),
    (
        "fit_tier",
        "Fit Tier",
        "string",
        "A / B / C style priority tier.",
        [("Fit Tier", "user_file:US_Based_EventPlanners"), ("Tier", "user_file:edtech_outreach_list_v2")],
    ),
    (
        "lead_strength",
        "Lead Strength",
        "string",
        "Strong / Good / Fair / Weak.",
        [("Lead Strength", "user_file:leads_no_website")],
    ),
    (
        "website_status",
        "Website Status",
        "string",
        "What web presence the lead has.",
        [("Website Status", "user_file:leads_no_website")],
    ),
    (
        "suggested_pitch",
        "Suggested Pitch",
        "string",
        "Pitch the researcher suggested.",
        [("Suggested Pitch / Digital Product", "user_file:US_Based_EventPlanners")],
    ),
    (
        "owner",
        "Owner",
        "string",
        "Team member responsible.",
        [("Owner", "research:R04"), ("Lead Owner", "research:R04"), ("Assigned To", "common_convention")],
    ),
    (
        "source_list",
        "Source List",
        "string",
        "Which list/batch the lead came from.",
        [("Source", "research:R20"), ("List", "common_convention")],
    ),
    (
        "linkedin_status",
        "LinkedIn Status",
        "status",
        "Outreach status on LinkedIn.",
        [
            ("Status", "user_file:Shagufta workbook"),
            ("Contact Status", "user_file:Austria_Based_Companies"),
            ("LinkedIn Message Status", "user_file:Shagufta workbook"),
            ("Message Status", "user_file:Shagufta workbook"),
        ],
    ),
    (
        "email_status",
        "Email Status",
        "status",
        "Outreach status on email.",
        [("Email Status", "user_file:Shagufta workbook")],
    ),
    (
        "phone_status",
        "Phone Status",
        "status",
        "Outreach status by phone.",
        [("Phone Status", "user_file:Shagufta workbook")],
    ),
    (
        "whatsapp_status",
        "WhatsApp Status",
        "status",
        "Outreach status on WhatsApp.",
        [("Contacted?", "user_file:leads_no_website")],
    ),
    (
        "instagram_status",
        "Instagram Status",
        "status",
        "Outreach status on Instagram.",
        [("Outreach Status", "user_file:US_Based_EventPlanners")],
    ),
    (
        "date_contacted",
        "Date Contacted",
        "date",
        "First contact date (YYYY-MM-DD).",
        [
            ("Date Contacted", "user_file:Austria_Based_Companies"),
            ("Date sent", "user_file:edtech_outreach_list_v2"),
            ("Last Contacted", "user_file:LinkedIn_Meetings_TrackRecord"),
        ],
    ),
    (
        "follow_up_date",
        "Follow Up Date",
        "date",
        "Next follow-up date.",
        [("Follow-up Date", "user_file:Saudia_Outreach"), ("Follow up", "user_file:LinkedIn_Meetings_TrackRecord")],
    ),
    (
        "notes",
        "Notes",
        "string",
        "Free-text notes.",
        [
            ("Notes", "common_convention"),
            ("Comments", "user_file:Shagufta workbook"),
            ("Reply / Notes", "user_file:leads_no_website"),
            ("Your Notes", "user_file:US_Based_EventPlanners"),
            ("Notes / risks", "user_file:edtech_outreach_list_v2"),
        ],
    ),
    (
        "tags",
        "Tags",
        "list",
        "Semicolon-separated tags.",
        [("Tags", "common_convention"), ("Labels", "common_convention")],
    ),
]

# Fixed extra aliases (appear in tools but not as a template column)
VENDOR_NOTES = {
    "lemlist_default_variables": [
        "email",
        "firstName",
        "lastName",
        "companyName",
        "companyDomain",
        "linkedinUrl",
        "phone",
        "picture",
        "icebreaker",
    ],
    "salesflow_template": ["First Name", "Last Name", "LinkedIn URL", "Company", "Job Title", "Email", "Phone"],
    "phantombuster_export": [
        "Full Name",
        "First Name",
        "Last Name",
        "Job Title",
        "Company Name",
        "Location",
        "LinkedIn Profile URL",
        "Source",
    ],
    "apollo_enrichment_minimum": [
        ["First Name", "Last Name", "Company URL"],
        ["First Name", "Last Name", "Company Name"],
    ],
    "apollo_account_enrichment_minimum": ["Account Website", "Account LinkedIn URL", "Account Domain"],
    "outscraper_google_maps_seen_columns": [
        "name",
        "name_for_emails",
        "subtypes",
        "area_service",
        "rating",
        "reviews",
        "owner_title",
        "owner_link",
        "location_reviews_link",
    ],
}


def field_aliases():
    out = {
        "_about": "Header dictionary used by the 'alias' layer of the column-matching cascade. Matching is on a normalized key "
        '(lowercase, spaces/punctuation removed) so "Lead\'s Name", "lead_name" and "LEADS NAME" are equal.',
        "match_cascade": [
            {
                "layer": 1,
                "name": "saved_mapping",
                "description": "Header fingerprint matches a saved mapping file -> use it.",
                "confidence": "high",
                "research": ["R06", "R35"],
            },
            {
                "layer": 2,
                "name": "exact",
                "description": "Header equals a canonical template label.",
                "confidence": "high",
                "research": ["R29"],
            },
            {
                "layer": 3,
                "name": "normalized",
                "description": "Same after lowercase + removing spaces/punctuation.",
                "confidence": "high",
                "research": ["R29", "R32"],
            },
            {
                "layer": 4,
                "name": "alias",
                "description": "Header is in this dictionary.",
                "confidence": "high",
                "research": ["R30", "R31"],
            },
            {
                "layer": 5,
                "name": "content_sniff",
                "description": "Look at the values: >=80% look like emails / LinkedIn URLs / phone numbers / URLs.",
                "confidence": "medium",
            },
            {
                "layer": 6,
                "name": "fuzzy",
                "description": "difflib ratio >= 0.85 against any alias.",
                "confidence": "medium",
                "research": ["R29"],
            },
            {
                "layer": 7,
                "name": "manual",
                "description": "Nothing matched -> user picks a field, 'custom field' (extra.*) or 'ignore'. Never dropped silently.",
                "confidence": "low",
                "research": ["R05", "R33", "R36"],
            },
        ],
        "fuzzy_threshold": 0.85,
        "content_sniffers": {
            "email": r"^[^@\s]+@[^@\s]+\.[^@\s]+$",
            "linkedin_person": r"linkedin\.com/in/",
            "linkedin_company": r"linkedin\.com/company/",
            "url": r"^(https?://|www\.)",
            "phone": r"^\+?[\d\s().-]{7,20}$",
        },
        "vendor_reference_templates": VENDOR_NOTES,
        "fields": {},
    }
    for key, label, typ, desc, aliases in FIELDS:
        out["fields"][key] = {
            "label": label,
            "type": typ,
            "description": desc,
            "aliases": [{"text": t, "normalized": nkey(t), "evidence": ev} for t, ev in aliases],
        }
    return out


# ---------------------------------------------------------------- statuses
def status_map():
    S = [
        # id, label, order, kind, description
        ("new", "Not contacted", 0, "open", "Lead exists; nothing sent on this channel yet."),
        ("requested", "Connection requested", 1, "open", "LinkedIn connection request sent, not accepted yet."),
        ("connected", "Connected", 2, "open", "Request accepted / connection made, no message yet."),
        ("messaged", "Message sent", 3, "open", "A message or email has been sent."),
        ("seen", "Seen, no reply", 4, "open", "Message was seen but there is no reply."),
        ("replied", "Replied", 5, "open", "Lead replied - a human must answer."),
        ("meeting_agreed", "Meeting agreed / pending", 6, "open", "Meeting agreed or scheduled but not held."),
        ("meeting_done", "Meeting done", 7, "open", "Meeting held."),
        ("proposal_sent", "Proposal sent", 8, "open", "Proposal or collaboration offer sent."),
        ("won", "Won", 9, "closed_positive", "Client won."),
        ("not_interested", "Not interested", 20, "closed_negative", "Lead declined."),
        ("cold", "Cold lead", 21, "closed_soft", "Parked as cold."),
        ("unreachable", "No contact on this channel", 22, "channel_blocked", "No email/phone found for this channel."),
        ("do_not_contact", "Do not contact", 23, "closed_negative", "Must not be contacted again."),
    ]
    A = {  # raw text (any case/punctuation) -> (id, confidence, flags)
        "new": [
            ("Not contacted", "high"),
            ("Not started", "high"),
            ("Not yet", "high"),
            ("New", "high"),
            ("Email Not Sent", "high"),
            ("Not Sent", "high"),
            ("Not followed up yet", "high"),
        ],
        "requested": [
            ("Connection Request", "high"),
            ("Connection request sent", "high"),
            ("Request Sent", "high"),
            ("Not Accepted connection request", "medium"),
        ],
        "connected": [("Request Accepted", "high")],
        "messaged": [
            ("Message Sent", "high"),
            ("Message sent, not replied", "high"),
            ("Message Not Seen", "high"),
            ("Sent", "medium"),
        ],
        "seen": [("Message left on Seen", "high"), ("Seen", "high")],
        "replied": [("Replied", "high"), ("Replied to message", "high")],
        "meeting_agreed": [
            ("Agreed for the Meeting", "high"),
            ("Agreed for Meeting", "high"),
            ("Meeting Pending", "medium"),
        ],
        "meeting_done": [("Meeting Done", "high")],
        "proposal_sent": [("Proposal sent", "high")],
        "won": [("Won", "high"), ("Client", "medium")],
        "not_interested": [("Not Interested", "high")],
        "cold": [("Cold Lead", "high"), ("Cold", "high")],
        "do_not_contact": [("Do not contact", "high"), ("DNC", "medium")],
    }
    aliases = {}
    for sid, lst in A.items():
        for text, conf in lst:
            aliases[nkey(text)] = {"id": sid, "confidence": conf, "text_seen": text}
    channel_overrides = {
        "email": {
            nkey("Email not Found"): {
                "id": "unreachable",
                "confidence": "high",
                "flags": ["email_not_found"],
                "text_seen": "Email not Found",
            },
            nkey("Company email"): {
                "id": "new",
                "confidence": "medium",
                "flags": ["email_is_company_mailbox"],
                "text_seen": "Company email",
            },
            nkey("Phone No"): {
                "id": "unreachable",
                "confidence": "medium",
                "flags": ["phone_found_instead_of_email"],
                "text_seen": "Phone No",
            },
            nkey("Sent"): {"id": "messaged", "confidence": "high", "text_seen": "Sent"},
        },
    }
    return {
        "_about": "Canonical statuses. 'order' = progress along the funnel; >=20 are closed/side states. Raw wording is always kept in status_raw. "
        "A raw value that is not in 'aliases' is NEVER guessed - it goes to data/reports/unresolved_values.json and the preview screen asks a human.",
        "research": ["R03", "R07", "R33"],
        "null_status_means": "new",
        "null_status_note": "Blank status is stored as null (unknown). The dashboard may display null as 'new', but the import never invents a status.",
        "canonical": [{"id": i, "label": l, "order": o, "kind": k, "description": d} for i, l, o, k, d in S],
        "overall_status_rule": "closed_negative wins; else highest 'order' among channels with order < 20; if no channel has a status -> null.",
        "aliases": aliases,
        "channel_overrides": channel_overrides,
        "reference_vendor_statuses": {
            "hubspot_lead_status": [
                "New",
                "Open",
                "In Progress",
                "Open Deal",
                "Unqualified",
                "Attempted to Contact",
                "Connected",
                "Bad Timing",
            ],
            "salesforce_default_lead_status_picklist": ["Open", "Contacted", "Qualified", "Unqualified"],
            "note": "Reference only (R03, R07). Our list is longer because the team tracks LinkedIn steps (requested/connected/seen) that CRMs do not.",
        },
        "channels": ["linkedin", "email", "phone", "whatsapp", "instagram", "facebook", "other"],
    }


# ---------------------------------------------------------------- countries
CITY_HINTS = {  # city -> ISO2 (evidence in the uploaded files unless noted)
    "dubai": "AE",
    "abu dhabi": "AE",
    "sharjah": "AE",
    "riyadh": "SA",
    "jeddah": "SA",
    "dammam": "SA",
    "lahore": "PK",
    "karachi": "PK",
    "islamabad": "PK",
    "rawalpindi": "PK",
    "manga mandi": "PK",
    "doha": "QA",
    "muscat": "OM",
    "kuwait city": "KW",
    "london": "GB",
    "manchester": "GB",
    "birmingham": "GB",
    "toronto": "CA",
    "vancouver": "CA",
    "sydney": "AU",
    "melbourne": "AU",
    "new york": "US",
    "los angeles": "US",
    "houston": "US",
    "hamptons": "US",
}
COUNTRY_ALIASES = {
    "uk": "GB",
    "u.k.": "GB",
    "great britain": "GB",
    "england": "GB",
    "scotland": "GB",
    "wales": "GB",
    "northern ireland": "GB",
    "usa": "US",
    "u.s.": "US",
    "u.s.a.": "US",
    "us": "US",
    "america": "US",
    "united states of america": "US",
    "uae": "AE",
    "u.a.e": "AE",
    "emirates": "AE",
    "ksa": "SA",
    "saudi": "SA",
    "saudia": "SA",
    "turkey": "TR",
    "russia": "RU",
    "south korea": "KR",
    "korea": "KR",
    "vietnam": "VN",
    "iran": "IR",
    "syria": "SY",
    "czech republic": "CZ",
    "ivory coast": "CI",
    "cape verde": "CV",
    "palestine": "PS",
    "taiwan": "TW",
    "hong kong": "HK",
    "holland": "NL",
    "burma": "MM",
    "netherland": "NL",
    "bosnia": "BA",
}


def country_map():
    aliases = {}
    names = {}
    for c in pycountry.countries:
        a2 = c.alpha_2
        names[a2] = getattr(c, "common_name", None) or c.name
        for attr in ("name", "official_name", "common_name", "alpha_2", "alpha_3"):
            v = getattr(c, attr, None)
            if v:
                aliases.setdefault(nkey(v), a2)
    for k, v in COUNTRY_ALIASES.items():
        aliases[nkey(k)] = v
    return {
        "_about": "Raw country text -> ISO 3166-1 alpha-2 (R27). Built from pycountry (249 codes) + hand aliases. "
        "Order of resolution: country alias -> US state -> city hint. 'International' and similar are NOT countries and stay unresolved on purpose.",
        "research": ["R27"],
        "not_a_country": ["international", "global", "worldwide", "remote", "not specified", "n/a", "unknown"],
        "aliases": aliases,
        "names": names,
        "city_hints": CITY_HINTS,
        "us_states": {nkey(s): s for s in US_STATES},
        "notes": [
            "EU institutions write UK/EL; ISO and this system use GB/GR (R27).",
            "Pakistan numbers: region PK; Gulf lists: AE, SA, QA, OM, KW.",
        ],
    }


# ---------------------------------------------------------------- value rules
def value_rules():
    return {
        "_about": "Small, explicit lists used by transforms. Edit here, not in code.",
        "null_tokens": [
            "",
            "none",
            "n/a",
            "na",
            "null",
            "nil",
            "nan",
            "-",
            "--",
            "not found",
            "not available",
            "unknown",
        ],
        "email": {
            "placeholder_domains": [
                "doe.com",
                "example.com",
                "example.org",
                "test.com",
                "domain.com",
                "email.com",
                "yourcompany.com",
            ],
            "generic_local_parts": [
                "info",
                "contact",
                "support",
                "hello",
                "office",
                "admin",
                "sales",
                "enquiries",
                "inquiries",
                "inquiry",
                "customercare",
                "customerservice",
                "feedback",
                "orders",
                "order",
                "mail",
                "team",
                "hr",
                "help",
                "reservations",
                "booking",
                "bookings",
                "care",
                "corporate",
                "ecm",
                "snpfood",
            ],
            "third_party_domains": ["foodpanda.pk", "foodpanda.com", "foodbooking.com", "placyo.com"],
            "free_providers": [
                "gmail.com",
                "hotmail.com",
                "hotmail.co.uk",
                "yahoo.com",
                "yahoo.co.uk",
                "outlook.com",
                "live.com",
                "icloud.com",
                "aol.com",
                "proton.me",
                "protonmail.com",
            ],
            "note": "Generic or shared mailboxes are WEAK identity keys: they never auto-merge two leads (R24).",
        },
        "websites": {
            "social_hosts": {
                "facebook.com": "facebook_url",
                "fb.com": "facebook_url",
                "instagram.com": "instagram_url",
                "wa.me": "extra.whatsapp_link",
                "linkedin.com": "linkedin",
                "twitter.com": "extra.twitter_url",
                "x.com": "extra.twitter_url",
                "tiktok.com": "extra.tiktok_url",
                "youtube.com": "extra.youtube_url",
                "linktr.ee": "extra.linktree_url",
            },
            "third_party_hosts": [
                "foodpanda.pk",
                "foodpanda.com",
                "placyo.com",
                "foodbooking.com",
                "airbnb.com",
                "vio.com",
                "podsot.com",
                "ubereats.com",
                "zomato.com",
            ],
            "tracking_params": [
                "utm_source",
                "utm_medium",
                "utm_campaign",
                "utm_content",
                "igsh",
                "fref",
                "_rdr",
                "authuser",
                "hl",
                "rclk",
                "skipRedirect",
            ],
        },
        "phones": {
            "label_words": ["work", "mobile", "home", "cell", "office", "direct", "whatsapp"],
            "prefixes_to_strip": ["phone", "tel", "mobile", "cell", "whatsapp", "contact"],
            "e164_regex": r"^\+[1-9]\d{1,14}$",
            "research": ["R26"],
        },
        "area_hints": [
            "Gulberg",
            "DHA",
            "Johar Town",
            "Model Town",
            "Garden Town",
            "Walled City",
            "Lake City",
            "Saddar",
            "Cantt",
            "Manga Mandi",
            "Valencia",
            "Bahria Town",
            "Wapda Town",
            "Fortress Stadium",
            "Mozang",
            "Sabzazar",
            "Liberty",
        ],
        "dates": {
            "month_typo_cutoff": 0.75,
            "dayfirst": True,
            "outlier_days_from_median": 30,
            "note": "Typos like 'Sepetember' are repaired by fuzzy match to month names. Weekday words are checked against the date and mismatches flagged.",
        },
    }


# ---------------------------------------------------------------- lead schema
def lead_schema():
    chan = {
        "type": "object",
        "properties": {
            "status": {"type": ["string", "null"]},
            "status_raw": {"type": ["string", "null"]},
            "status_confidence": {"enum": ["high", "medium", "low", None]},
            "date_contacted": {"type": ["string", "null"], "pattern": r"^\d{4}-\d{2}-\d{2}$"},
            "date_source": {"type": ["string", "null"]},
            "account": {"type": ["string", "null"]},
        },
        "additionalProperties": True,
    }
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "https://zirium.local/schema/lead.schema.json",
        "title": "Normalized lead (output of the import engine)",
        "type": "object",
        "required": ["lead_id", "lead_type", "display_name", "provenance", "flags"],
        "properties": {
            "lead_id": {"type": "string", "pattern": "^ld_[0-9a-f]{12}$"},
            "lead_key": {"type": "string"},
            "lead_type": {"enum": ["person", "business", "unknown"]},
            "display_name": {"type": "string", "minLength": 1},
            "full_name": {"type": "string"},
            "first_name": {"type": "string"},
            "first_name_guess": {"type": "string"},
            "last_name": {"type": "string"},
            "job_title": {"type": "string"},
            "company_name": {"type": "string"},
            "company_linkedin_url": {
                "type": "string",
                "pattern": r"^https://www\.linkedin\.com/(company|school|showcase)/[^/\s]+$",
            },
            "linkedin_url": {"type": "string", "pattern": r"^https://www\.linkedin\.com/in/[^/\s]+$"},
            "linkedin_slug": {"type": "string"},
            "email": {"type": "string", "pattern": r"^[^@\s]+@[^@\s]+\.[^@\s]+$"},
            "emails": {"type": "array", "items": {"type": "string"}},
            "phones": {
                "type": "array",
                "items": {
                    "type": "object",
                    "required": ["raw", "normalization"],
                    "properties": {
                        "e164": {"type": ["string", "null"], "pattern": r"^\+[1-9]\d{1,14}$"},
                        "raw": {"type": "string"},
                        "label": {"type": ["string", "null"]},
                        "region": {"type": ["string", "null"]},
                        "is_whatsapp": {"type": "boolean"},
                        "normalization": {
                            "enum": ["as_given", "national_with_region", "assumed_plus_prefix", "unresolved"]
                        },
                    },
                },
            },
            "phone_e164": {"type": "string", "pattern": r"^\+[1-9]\d{1,14}$"},
            "whatsapp_e164": {"type": "string", "pattern": r"^\+[1-9]\d{1,14}$"},
            "website": {"type": "string"},
            "website_domain": {"type": "string"},
            "instagram_handle": {"type": "string"},
            "instagram_url": {"type": "string"},
            "facebook_url": {"type": "string"},
            "google_maps_url": {"type": "string"},
            "google_place_id": {"type": "string"},
            "address": {"type": "string"},
            "city": {"type": "string"},
            "area": {"type": "string"},
            "region_state": {"type": "string"},
            "country_iso2": {"type": "string", "pattern": "^[A-Z]{2}$"},
            "country_raw": {"type": "string"},
            "industry": {"type": "string"},
            "about": {"type": "string"},
            "rating": {"type": "number"},
            "review_count": {"type": "integer"},
            "followers": {"type": "integer"},
            "fit_tier": {"type": "string"},
            "fit_tier_label": {"type": "string"},
            "lead_strength": {"type": "string"},
            "website_status": {"type": "string"},
            "suggested_pitch": {"type": "string"},
            "owner": {"type": "string"},
            "linkedin_account": {"type": "string"},
            "channels": {
                "type": "object",
                "properties": dict.fromkeys(
                    ["linkedin", "email", "phone", "whatsapp", "instagram", "facebook", "other"], chan
                ),
                "additionalProperties": False,
            },
            "overall_status": {"type": ["string", "null"]},
            "follow_up_date": {"type": "string", "pattern": r"^\d{4}-\d{2}-\d{2}$"},
            "follow_up_note": {"type": "string"},
            "batch_date": {"type": "string", "pattern": r"^\d{4}-\d{2}-\d{2}$"},
            "reply_text": {"type": "string"},
            "notes": {"type": "string"},
            "tags": {"type": "array", "items": {"type": "string"}, "uniqueItems": True},
            "contact_points": {
                "type": "array",
                "items": {"enum": ["linkedin", "email", "phone", "whatsapp", "instagram", "facebook"]},
                "uniqueItems": True,
            },
            "flags": {"type": "array", "items": {"type": "string"}, "uniqueItems": True},
            "extra": {"type": "object"},
            "provenance": {
                "type": "object",
                "required": ["mapping_id", "source_file", "source_row"],
                "properties": {
                    "mapping_id": {"type": "string"},
                    "source_file": {"type": "string"},
                    "source_sheet": {"type": ["string", "null"]},
                    "source_row": {"type": "integer"},
                    "source_list": {"type": ["string", "null"]},
                    "batch_label": {"type": ["string", "null"]},
                },
            },
        },
        "additionalProperties": False,
    }


def mapping_schema():
    transform = {"type": "string", "pattern": r"^[a-z_0-9]+(:[a-z_0-9]+)?$"}
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "https://zirium.local/schema/mapping.schema.json",
        "title": "Source mapping file",
        "description": "One file per (workbook sheet | CSV layout). Declares how every source column becomes a lead field, so nothing is silently dropped.",
        "type": "object",
        "required": ["mapping_id", "version", "kind", "match", "layout", "columns", "ignore_columns"],
        "properties": {
            "$schema": {"type": "string"},
            "mapping_id": {"type": "string", "pattern": r"^[a-z0-9_]+\.[a-z0-9_]+$"},
            "version": {"type": "integer", "minimum": 1},
            "kind": {"enum": ["leads", "activity_report", "settings_kv"]},
            "description": {"type": "string"},
            "match": {
                "type": "object",
                "required": ["sheet_name", "header_fingerprint"],
                "properties": {
                    "file_name_regex": {"type": "string"},
                    "sheet_name": {"type": ["string", "null"]},
                    "header_fingerprint": {"type": "array", "items": {"type": "string"}},
                    "min_fingerprint_ratio": {"type": "number", "minimum": 0, "maximum": 1},
                },
            },
            "layout": {
                "type": "object",
                "required": ["headerless"],
                "properties": {
                    "headerless": {"type": "boolean"},
                    "header_row": {"type": ["integer", "null"], "minimum": 1},
                    "first_data_row": {"type": ["integer", "null"], "minimum": 1},
                    "section_markers": {"type": "object"},
                },
            },
            "header_renames": {"type": "object", "additionalProperties": {"type": "string"}},
            "defaults": {"type": "object"},
            "columns": {
                "type": "array",
                "items": {
                    "type": "object",
                    "required": ["source", "to"],
                    "properties": {
                        "source": {"type": "string"},
                        "to": {"type": "string"},
                        "transforms": {"type": "array", "items": transform},
                        "use_hyperlink": {"type": "boolean"},
                        "value_rules": {"type": "array"},
                        "note": {"type": "string"},
                    },
                },
            },
            "ignore_columns": {"type": "array", "items": {"type": "object", "required": ["source", "reason"]}},
            "row_rules": {"type": "array"},
            "assumptions": {
                "type": "array",
                "items": {"type": "object", "required": ["id", "text", "needs_confirmation"]},
            },
            "known_issues": {"type": "array", "items": {"type": "string"}},
            "expected": {"type": "object"},
        },
    }


def import_template_columns():
    return [(label, key, typ, desc) for key, label, typ, desc, _ in FIELDS]


def write_all(root):
    root = Path(root)
    dump(root / "json-mapping/json-mapping/config/research_sources.json", research_sources())
    dump(root / "json-mapping/config/field_aliases.json", field_aliases())
    dump(root / "json-mapping/config/status_map.json", status_map())
    dump(root / "json-mapping/config/country_map.json", country_map())
    dump(root / "json-mapping/config/value_rules.json", value_rules())
    dump(root / "json-mapping/format/lead.schema.json", lead_schema())
    dump(root / "json-mapping/format/mapping.schema.json", mapping_schema())
    # standard template (header + one example row). Headers <=20 chars, unique, UTF-8 (R16,R17)
    import csv

    cols = import_template_columns()
    assert all(len(c[0]) <= 20 for c in cols), [c[0] for c in cols if len(c[0]) > 20]
    assert len({c[0] for c in cols}) == len(cols)
    with (root / "json-mapping/format/import_template.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow([c[0] for c in cols])
        example = {
            "Full Name": "Jane Example",
            "First Name": "Jane",
            "Last Name": "Example",
            "Job Title": "CEO",
            "Company Name": "Example Ltd",
            "Company LinkedIn URL": "https://www.linkedin.com/company/example-ltd",
            "LinkedIn URL": "https://www.linkedin.com/in/jane-example",
            "Email": "jane@example-ltd.co.uk",
            "Phone": "+44 7700 900123",
            "Website": "https://example-ltd.co.uk",
            "Country": "United Kingdom",
            "City": "London",
            "Industry": "Software",
            "Source List": "UK tech - Nov 2026",
            "Owner": "Wahaj",
            "LinkedIn Status": "Connection Request",
            "Date Contacted": "2026-11-30",
            "Notes": "Example row - delete me",
            "Tags": "uk;saas",
        }
        w.writerow([example.get(c[0], "") for c in cols])
    dump(
        root / "json-mapping/format/import_template.columns.json",
        {
            "_about": "Standard template. Upload this layout and no mapping is needed. Dates YYYY-MM-DD (R18); multiple values separated by ';' (R12, R18); "
            "header names <=20 chars, unique, UTF-8 (R16).",
            "research": ["R12", "R16", "R17", "R18", "R19"],
            "columns": [{"header": l, "field": k, "type": t, "description": d} for l, k, t, d in cols],
            "required_any_of": [
                ["LinkedIn URL"],
                ["Email"],
                ["Phone"],
                ["Instagram"],
                ["Google Maps URL"],
                ["Full Name", "Company Name"],
            ],
            "required_note": "A row needs at least one identity key (LinkedIn URL, Email, Phone, Instagram, Google Maps URL) or Full Name + Company Name. Otherwise it is rejected with a row-level message (R28).",
        },
    )


if __name__ == "__main__":
    import sys

    write_all(sys.argv[1] if len(sys.argv) > 1 else ".")
