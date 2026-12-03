#!/usr/bin/env python3
"""Attack battery: tries to break the schema. Each attack returns (ok, detail).

Usage: python3 schema/tests/attacks.py <dbname>   (connection: PGHOST, PGPORT, PGUSER, PGPASSWORD env vars)
       The database must already hold the schema, the logic and the real data (run load_real_data.py first).
The script clones the database first, so the original stays untouched.
"""
from __future__ import annotations

import argparse
import sys
import threading
import time
from collections.abc import Callable
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

import os

HOST = os.environ.get("PGHOST", "localhost")
PORT = int(os.environ.get("PGPORT", "5432"))
USER = os.environ.get("PGUSER", "postgres")
Result = tuple[bool, str]
ATTACKS: list[tuple[str, str, Callable[..., Result]]] = []


def attack(code: str, title: str):
    def deco(fn: Callable[..., Result]):
        ATTACKS.append((code, title, fn))
        return fn

    return deco


def connect(db: str, role: str | None = None, autocommit: bool = True) -> psycopg.Connection:
    conn = psycopg.connect(host=HOST, port=PORT, dbname=db, user=USER, autocommit=autocommit)
    if role:
        conn.execute(f"set role {role}")
    return conn


_row = [900000]


def mk(name: str | None, *, email: str | None = None, phone: str | None = None, slug: str | None = None, lead_type: str = "person",
       status: str | None = None, extra: dict[str, Any] | None = None, source_list: str = "attack list", row: int | None = None) -> dict[str, Any]:
    _row[0] += 1
    p: dict[str, Any] = {"lead_type": lead_type, "display_name": name or email or "x", "contacts": [],
                         "source": {"source_list": source_list, "file": "attack.xlsx", "sheet": "s", "row": row or _row[0]}}
    if name:
        p["full_name"] = name
    if slug:
        p["linkedin_slug"] = slug
    if email:
        p["contacts"].append({"kind": "email", "value_norm": email, "value_raw": email})
    if phone:
        p["contacts"].append({"kind": "phone", "value_norm": phone, "value_raw": phone})
    if status:
        p["channels"] = {"linkedin": {"status": status}}
    p.update(extra or {})
    return p


def upsert(conn: psycopg.Connection, payload: dict[str, Any], batch: int | None = None) -> tuple[int, str]:
    return conn.execute("select * from lead_upsert(%s, %s)", (Jsonb(payload), batch)).fetchone()  # type: ignore[return-value]


def scalar(conn: psycopg.Connection, sql: str, *args: Any) -> Any:
    row = conn.execute(sql, args or None).fetchone()
    return row[0] if row else None


def new_batch(conn: psycopg.Connection, name: str, sha: str | None = None) -> int:
    uid = scalar(conn, "select id from app_user where role='manager'")
    sl = scalar(conn, "insert into source_list (name) values (%s) on conflict (lower(name)) do update set name = source_list.name returning id", name)
    import hashlib

    sha = sha or hashlib.sha256(f"{name}{time.time_ns()}".encode()).hexdigest()
    return scalar(conn, "insert into import_batch (source_list_id, file_name, file_sha256, mode, started_by) values (%s,'f.xlsx',%s,'daily',%s) returning id", sl, sha, uid)


def expect_error(conn: psycopg.Connection, sql: str, *args: Any) -> str | None:
    try:
        conn.execute(sql, args)
    except psycopg.Error as e:
        return str(e).splitlines()[0]
    return None


# =================================================================== A: duplicates and idempotency
@attack("A01", "Same source row replayed in the same batch creates no second lead")
def a01(db: str) -> Result:
    c = connect(db)
    b = new_batch(c, "a01")
    p = mk("Replay Person", email="replay.person@a01.test")
    first = upsert(c, p, b)
    second = upsert(c, p, b)
    n = scalar(c, "select count(*) from lead where primary_email = 'replay.person@a01.test'")
    return (second[1] == "replayed" and n == 1, f"first={first[1]} second={second[1]} leads={n}")


@attack("A02", "Next-day file containing yesterday's leads adds 0 new leads")
def a02(db: str) -> Result:
    c = connect(db)
    before = scalar(c, "select count(*) from lead where deleted_at is null")
    b = new_batch(c, "a02")
    acts = []
    for i, r in enumerate(c.execute("select display_name, primary_email, linkedin_slug, full_name from lead where primary_email is not null and deleted_at is null and lead_type='person' order by id limit 200").fetchall()):
        acts.append(upsert(c, mk(r[3], email=r[1], slug=r[2], row=i + 1), b)[1])
    after = scalar(c, "select count(*) from lead where deleted_at is null")
    from collections import Counter

    return (after == before, f"leads before={before} after={after} actions={dict(Counter(acts))}")


@attack("A03", "Two uploads of the same file are blocked at batch level")
def a03(db: str) -> Result:
    c = connect(db)
    sha = "a" * 64
    new_batch(c, "a03", sha)
    err = expect_error(c, "insert into import_batch (source_list_id, file_name, file_sha256, mode, started_by) select source_list_id, file_name, file_sha256, mode, started_by from import_batch where file_sha256=%s", sha)
    return (err is not None, err or "second batch with same file hash was accepted")


@attack("A04", "40 parallel transactions upserting the same new person produce exactly 1 lead")
def a04(db: str) -> Result:
    errors: list[str] = []

    def work(i: int) -> None:
        try:
            with connect(db, autocommit=False) as c:
                upsert(c, mk("Race Person", email="race.person@a04.test", slug="race-person-a04", row=i + 1), None)
                c.commit()
        except psycopg.Error as e:
            errors.append(str(e).splitlines()[0])

    ts = [threading.Thread(target=work, args=(i,)) for i in range(40)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    c = connect(db)
    n = scalar(c, "select count(*) from lead where linkedin_slug = 'race-person-a04'")
    e = scalar(c, "select count(*) from contact_point where value_norm = 'race.person@a04.test'")
    return (n == 1 and e == 1 and not errors, f"leads={n} email_rows={e} errors={errors[:2]}")


@attack("A05", "Opposite key order in two concurrent transactions does not deadlock")
def a05(db: str) -> Result:
    errors: list[str] = []
    rows = [mk(f"Dl Person {i}", email=f"dl{i}@a05.test", slug=f"dl-a05-{i}") for i in range(40)]

    def work(k: int) -> None:
        try:
            with connect(db, autocommit=False) as c:
                uid = scalar(c, "select id from app_user where role='manager'")
                b = new_batch(c, f"a05-{k}")
                c.execute("update import_batch set state='committing' where id=%s", (b,))
                payload = rows if k == 0 else list(reversed(rows))
                payload = [{**r, "source": {**r["source"], "row": r["source"]["row"] + 1000 * k}} for r in payload]
                c.execute("select import_apply_batch(%s,%s,%s)", (b, Jsonb(payload), uid))
                c.commit()
        except psycopg.Error as e:
            errors.append(str(e).splitlines()[0])

    ts = [threading.Thread(target=work, args=(k,)) for k in (0, 1)]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    c = connect(db)
    n = scalar(c, "select count(*) from lead where primary_email like 'dl%@a05.test' and deleted_at is null")
    return (not errors and n == 40, f"leads={n} (expected 40) errors={errors}")


@attack("A06", "A bridging row that matches two existing leads of the SAME person merges them (no third lead)")
def a06(db: str) -> Result:
    c = connect(db)
    upsert(c, mk("Bridge Person", email="bridge.one@a06.test"))
    upsert(c, mk("Bridge Person", slug="bridge-person-a06"))
    upsert(c, mk("Bridge Person", email="bridge.one@a06.test", slug="bridge-person-a06"))
    n = scalar(c, "select count(*) from lead where full_name = 'Bridge Person' and deleted_at is null")
    return (n == 1, f"active leads for this person = {n} (expected 1)")


@attack("A07", "A shared phone between two DIFFERENT people never merges them and the phone stays unique-strong")
def a07(db: str) -> Result:
    c = connect(db)
    upsert(c, mk("Alice Switch", phone="+14155550007", email="alice@a07.test"))
    _, act = upsert(c, mk("Bob Switch", phone="+14155550007", email="bob@a07.test"))
    n = scalar(c, "select count(*) from contact_point where kind='phone' and value_norm='+14155550007' and is_strong")
    leads = scalar(c, "select count(*) from lead where full_name in ('Alice Switch','Bob Switch')")
    return (act == "review" and n == 1 and leads == 2, f"action={act} strong_phone_rows={n} leads={leads}")


@attack("A08", "Two different people at the same company are not merged by the company key")
def a08(db: str) -> Result:
    c = connect(db)
    co = {"name": "Acme A08", "linkedin_slug": "acme-a08"}
    upsert(c, mk("Carol Acme", email="carol@acme-a08.test", extra={"company": co}))
    _, act = upsert(c, mk("Dave Acme", email="dave@acme-a08.test", extra={"company": co}))
    n = scalar(c, "select count(*) from lead where full_name in ('Carol Acme','Dave Acme') and not needs_review")
    return (act == "added" and n == 2, f"action={act} clean_leads={n} (expected added / 2)")


@attack("A09", "Re-importing after an undo keeps emails and phones (soft-deleted rows must not block keys)")
def a09(db: str) -> Result:
    c = connect(db)
    uid = scalar(c, "select id from app_user where role='manager'")
    b = new_batch(c, "a09")
    upsert(c, mk("Undo Person", email="undo.person@a09.test", phone="+971500000009"), b)
    c.execute("select import_undo(%s,%s)", (b, uid))
    b2 = new_batch(c, "a09b")
    upsert(c, mk("Undo Person", email="undo.person@a09.test", phone="+971500000009"), b2)
    n = scalar(c, "select count(*) from contact_point cp join lead l on l.id=cp.lead_id where l.deleted_at is null and cp.value_norm in ('undo.person@a09.test','+971500000009')")
    return (n == 2, f"contact points on the active lead = {n} (expected 2)")


@attack("A10", "Undo restores fields a merge changed (requirement FR-IMP-18)")
def a10(db: str) -> Result:
    c = connect(db)
    uid = scalar(c, "select id from app_user where role='manager'")
    upsert(c, mk("Restore Person", email="restore@a10.test", extra={"job_title": "Old Title", "city": "Lahore"}))
    b = new_batch(c, "a10")
    c.execute("update import_batch set state='committing' where id=%s", (b,))
    c.execute("select import_apply_batch(%s, %s, %s)", (b, Jsonb([mk("Restore Person", email="restore@a10.test", extra={"job_title": "New Title", "city": "Karachi"})]), uid))
    c.execute("select import_undo(%s,%s)", (b, uid))
    row = c.execute("select job_title, city from lead where primary_email='restore@a10.test' and deleted_at is null").fetchone()
    return (row == ("Old Title", "Lahore"), f"after undo: {row}")


# =================================================================== B: bad data
@attack("B01", "Empty strings are stored as NULL, not as ''")
def b01(db: str) -> Result:
    c = connect(db)
    upsert(c, mk("Empty Str B01", email="empty@b01.test", extra={"job_title": "", "city": "  "}))
    row = c.execute("select job_title, city from lead where primary_email='empty@b01.test'").fetchone()
    return (row == (None, None), f"job_title/city = {row}")


@attack("B02", "A person with only a first name is accepted (edtech rows)")
def b02(db: str) -> Result:
    c = connect(db)
    err = expect_error(c, "insert into lead (lead_type, first_name, display_name) values ('person','David','Nurture')")
    return (err is None, err or "ok")


@attack("B03", "Upper-case email in the payload is matched to the lower-case lead (no silent failure)")
def b03(db: str) -> Result:
    c = connect(db)
    upsert(c, mk("Case Person", email="case.person@b03.test"))
    try:
        _, act = upsert(c, mk("Case Person", email="CASE.Person@B03.test"))
    except psycopg.Error as e:
        return (False, "row rejected: " + str(e).splitlines()[0])
    n = scalar(c, "select count(*) from lead where full_name='Case Person'")
    return (n == 1, f"action={act} leads={n}")


@attack("B04", "Unknown status code is rejected, never stored as NULL silently")
def b04(db: str) -> Result:
    c = connect(db)
    err = expect_error(c, "select * from lead_upsert(%s)", Jsonb(mk("Bad Status", email="bad@b04.test", status="replyed")))
    return (err is not None, err or "accepted a status code that does not exist")


@attack("B05", "Unknown account name is rejected, never stored as NULL silently")
def b05(db: str) -> Result:
    c = connect(db)
    p = mk("Bad Account", email="bad.acct@b05.test")
    p["channels"] = {"linkedin": {"status": "requested", "account": "Nobody"}}
    err = expect_error(c, "select * from lead_upsert(%s, null)", Jsonb(p))
    n = scalar(c, "select count(*) from lead where primary_email='bad.acct@b05.test'")
    return (err is not None and "unknown account" in err and n == 0, f"error={err} leads_created={n}")


@attack("B06", "10 MB notes field is rejected")
def b06(db: str) -> Result:
    c = connect(db)
    err = expect_error(c, "insert into lead (lead_type, display_name, notes) values ('unknown','Big',%s)", "x" * 10_000_000)
    return (err is not None, err or "10 MB of text accepted in one cell")


@attack("B07", "custom JSON only accepts keys that exist in custom_field_def")
def b07(db: str) -> Result:
    c = connect(db)
    err = expect_error(c, "insert into lead (lead_type, display_name, custom) values ('unknown','Cust','{\"not_defined\": 1}')")
    return (err is not None, err or "undefined custom field accepted")


@attack("B08", "Account platform must match the channel it is used on")
def b08(db: str) -> Result:
    c = connect(db)
    acc = scalar(c, "insert into account (name, platform) values ('Mail B08','email') returning id")
    lid = scalar(c, "select id from lead limit 1")
    err = expect_error(c, "insert into lead_channel (lead_id, channel, account_id) values (%s,'linkedin',%s) on conflict (lead_id, channel) do update set account_id = excluded.account_id", lid, acc)
    return (err is not None, err or "email account attached to a LinkedIn channel")


@attack("B09", "A 'reply' interaction must be incoming")
def b09(db: str) -> Result:
    c = connect(db)
    lid = scalar(c, "select id from lead limit 1")
    err = expect_error(c, "insert into interaction (lead_id, channel, direction, kind) values (%s,'linkedin','out','reply')", lid)
    return (err is not None, err or "an outgoing 'reply' was stored")


# =================================================================== C: audit, delete, permissions
@attack("C01", "App role cannot UPDATE / DELETE / TRUNCATE the audit log")
def c01(db: str) -> Result:
    c = connect(db, "app_rw")
    errs = [expect_error(c, "update activity_log set sentence='x' where id = (select min(id) from activity_log)"),
            expect_error(c, "delete from activity_log where id = (select min(id) from activity_log)"),
            expect_error(c, "truncate activity_log")]
    return (all(errs), f"errors={[bool(e) for e in errs]}")


@attack("C02", "Erasure: a lead can be hard-deleted (GDPR-style) while the audit log stays append-only")
def c02(db: str) -> Result:
    c = connect(db)
    lid = scalar(c, "insert into lead (lead_type, display_name) values ('unknown','Erase Me') returning id")
    admin = scalar(c, "select id from app_user where role='admin'")
    c.execute("select set_config('app.user_id', %s, false)", (str(admin),))
    scalar(c, "select log_event(%s,'x',null,null,null,'test')", lid)
    c.execute("select erase_lead(%s,%s)", (lid, admin))
    gone = scalar(c, "select count(*) from lead where id=%s", lid)
    left = scalar(c, "select count(*) from activity_log where lead_id=%s and sentence <> '[personal data erased]'", lid)
    # the app role can neither delete a lead directly nor edit the log
    r = connect(db, "app_rw")
    e1 = expect_error(r, "delete from lead where id = 1")
    e2 = expect_error(r, "update activity_log set sentence = 'x'")
    return (gone == 0 and left == 0 and e1 is not None and e2 is not None, f"lead rows={gone} unredacted log rows={left} direct delete={bool(e1)} log edit={bool(e2)}")


@attack("C03", "Writes without app.user_id are rejected for the app role (no anonymous audit entries)")
def c03(db: str) -> Result:
    c = connect(db, "app_rw")
    lid = scalar(c, "select id from lead where deleted_at is null limit 1")
    err = expect_error(c, "update lead set notes = coalesce(notes,'') || 'x' where id = %s", lid)
    return (err is not None and "app.user_id" in err, f"error={err}")


@attack("C04", "Deleting a company that a business lead depends on is handled cleanly")
def c04(db: str) -> Result:
    c = connect(db)
    co = scalar(c, "insert into company (name) values ('Dep Co') returning id")
    c.execute("insert into lead (lead_type, display_name, company_id) values ('business','Dep Co',%s)", (co,))
    err = expect_error(c, "delete from company where id = %s", co)
    return (err is None or "restrict" in err.lower() or "violates" in err.lower() and "foreign key" in err.lower(), err or "deleted silently")


@attack("C05", "A stale edit is detected (version stays the same when nothing really changed)")
def c05(db: str) -> Result:
    c = connect(db)
    lid = scalar(c, "select id from lead where primary_email is not null and deleted_at is null limit 1")
    v0 = scalar(c, "select version from lead where id=%s", lid)
    c.execute("update lead_channel set updated_at = now() where lead_id=%s", (lid,))  # rollup trigger touches lead
    c.execute("insert into contact_point (lead_id, kind, value_norm, value_raw) values (%s,'email','extra.c05@x.test','x') on conflict do nothing", (lid,))
    v1 = scalar(c, "select version from lead where id=%s", lid)
    return (v0 == v1, f"version before={v0} after trigger-only changes={v1}")


# =================================================================== D: rules, drafts, follow-ups
def _lead_with(c: psycopg.Connection, name: str) -> int:
    return scalar(c, "insert into lead (lead_type, display_name) values ('unknown',%s) returning id", name)


@attack("D01", "The rule engine run on 3 different days leaves only ONE open draft per lead and rule")
def d01(db: str) -> Result:
    c = connect(db)
    lid = _lead_with(c, "Draft Lead D01")
    tid = scalar(c, "insert into template (name, channel, body) values ('t d01','linkedin','Hi') returning id")
    rid = scalar(c, "insert into rule (name, conditions, template_id) values ('r d01','{}',%s) returning id", tid)
    for d in range(3):
        c.execute("insert into draft (lead_id, rule_id, template_id, channel, due_on, body) values (%s,%s,%s,'linkedin', current_date + %s, 'Hi') on conflict do nothing", (lid, rid, tid, d))
    n = scalar(c, "select count(*) from draft where lead_id=%s and state='draft'", lid)
    return (n == 1, f"open drafts = {n}")


@attack("D02", "A draft cannot be created for a do-not-contact lead")
def d02(db: str) -> Result:
    c = connect(db)
    lid = scalar(c, "insert into lead (lead_type, display_name, do_not_contact) values ('unknown','DNC D02', true) returning id")
    err = expect_error(c, "insert into draft (lead_id, channel, body, char_count) values (%s,'linkedin','Hi',2)", lid)
    return (err is not None, err or "draft created for do-not-contact lead")


@attack("D03", "char_count can never disagree with the text")
def d03(db: str) -> Result:
    c = connect(db)
    lid = _lead_with(c, "Draft Lead D03")
    err = expect_error(c, "insert into draft (lead_id, channel, body, char_count) values (%s,'linkedin','Hello there',1)", lid)
    return (err is not None, err or "stored char_count 1 for an 11-character body")


@attack("D04", "A ready/sent LinkedIn note longer than the template limit is rejected")
def d04(db: str) -> Result:
    c = connect(db)
    lid = _lead_with(c, "Draft Lead D04")
    tid = scalar(c, "insert into template (name, channel, body, max_len) values ('t d04','linkedin','Hi',200) returning id")
    err = expect_error(c, "insert into draft (lead_id, template_id, channel, body, char_count, state) values (%s,%s,'linkedin',%s,%s,'ready')", lid, tid, "x" * 250, 250)
    return (err is not None, err or "250-char note accepted as 'ready' with a 200 limit")


@attack("D05", "Only one open follow-up per lead")
def d05(db: str) -> Result:
    c = connect(db)
    lid = _lead_with(c, "FU Lead D05")
    c.execute("insert into follow_up (lead_id, due_on) values (%s, current_date)", (lid,))
    err = expect_error(c, "insert into follow_up (lead_id, due_on) values (%s, current_date + 1)", lid)
    return (err is not None, err or "two open follow-ups")


@attack("D06", "Overall status and the lead's next follow-up date stay in sync with their source rows")
def d06(db: str) -> Result:
    c = connect(db)
    upsert(c, mk("Sync Person", email="sync@d06.test", status="replied"))
    lid = scalar(c, "select id from lead where primary_email='sync@d06.test'")
    c.execute("insert into follow_up (lead_id, due_on) values (%s, current_date + 3)", (lid,))
    nf = scalar(c, "select next_follow_up_on from lead where id=%s", lid)
    st = scalar(c, "select s.code from lead l join status s on s.id=l.overall_status_id where l.id=%s", lid)
    return (nf is not None and st == "replied", f"overall={st} next_follow_up_on={nf} (a due follow-up exists but the lead column is {nf})")


# =================================================================== E: integrity of derived data
@attack("E01", "Counters on a batch equal the real number of rows it touched")
def e01(db: str) -> Result:
    c = connect(db)
    bad = c.execute("""select b.id, b.rows_total, (select count(*) from lead_source s where s.import_batch_id=b.id) + b.rows_failed
                       from import_batch b where b.state='committed' and b.rows_total <> (select count(*) from lead_source s where s.import_batch_id=b.id) + b.rows_failed""").fetchall()
    return (not bad, f"batches with wrong totals: {bad[:3]}")


@attack("E02", "Every active lead has a person name, a company, or a contact (no empty shells; a LinkedIn link counts as identity)")
def e02(db: str) -> Result:
    c = connect(db)
    n = scalar(c, "select count(*) from lead l where deleted_at is null and lead_type='unknown' and linkedin_slug is null and company_id is null and not exists (select 1 from contact_point where lead_id=l.id) and exists (select 1 from lead_source ls where ls.lead_id=l.id and ls.source_file <> 'attack.xlsx')")
    return (n == 0, f"unknown leads with no contact point = {n}")


@attack("E03", "primary_email always equals the primary contact point")
def e03(db: str) -> Result:
    c = connect(db)
    n = scalar(c, """select count(*) from lead l where primary_email is distinct from
                     (select value_norm from contact_point where lead_id=l.id and kind='email' order by is_primary desc, id limit 1)""")
    return (n == 0, f"leads whose primary_email is stale = {n}")


@attack("E04", "A lead never ends up with two 'primary' emails or phones")
def e04(db: str) -> Result:
    c = connect(db)
    n = scalar(c, "select count(*) from (select lead_id, kind from contact_point where is_primary group by 1,2 having count(*)>1) t")
    return (n == 0, f"leads with 2+ primaries = {n}")


# =================================================================== F: scale
@attack("F01", "Scale test: 200,000 leads, then the 8 hot queries, each under 150 ms")
def f01(db: str) -> Result:
    c = connect(db)
    t0 = time.time()
    c.execute("set app.bulk = 'on'")
    c.execute("""insert into lead (lead_type, full_name, display_name, country_iso2, owner_user_id, overall_status_id, primary_email, next_follow_up_on, flags, last_activity_at)
                 select 'person', 'Scale Person ' || g, 'Scale Person ' || g, (array['US','GB','AE','PK','SA','CA','AU'])[1 + g % 7],
                        (select id from app_user where role='manager'), (select id from status order by id offset g % 9 limit 1), 'scale' || g || '@scale.test',
                        case when g % 20 = 0 then current_date + (g % 14) end, case when g % 50 = 0 then array['email_generic'] else '{}' end, now() - (g || ' minutes')::interval
                 from generate_series(1, 200000) g""")
    c.execute("""insert into lead_channel (lead_id, channel, status_id, date_contacted)
                 select id, 'linkedin', overall_status_id, current_date - (id % 60)::int from lead where full_name like 'Scale Person %'""")
    c.execute("""insert into contact_point (lead_id, kind, value_norm, value_raw, is_primary, is_strong)
                 select id, 'email', primary_email, primary_email, true, true from lead where full_name like 'Scale Person %'""")
    c.execute("insert into activity_log (user_id, lead_id, event_type, sentence) select 1, id, 'x', 'Scale test sentence' from lead where full_name like 'Scale Person %' limit 200000")
    c.execute("analyze")
    load = time.time() - t0
    queries = {
        "list page 50 (status+country, newest)": "select id, display_name, primary_email from lead where deleted_at is null and overall_status_id = 3 and country_iso2='AE' order by last_activity_at desc limit 50",
        "search by name fragment": "select id from lead where full_name_norm like '%person1234%' and deleted_at is null limit 50",
        "search by email fragment": "select lead_id from contact_point where kind='email' and value_norm like '%scale1999%' limit 50",
        "follow-ups due this week": "select id from lead where next_follow_up_on <= current_date + 7 and deleted_at is null order by next_follow_up_on limit 50",
        "inbox: replied (per channel)": "select l.id from lead_channel lc join lead l on l.id=lc.lead_id where lc.channel='linkedin' and lc.status_id=(select id from status where code='replied') and l.deleted_at is null limit 50",
        "dashboard: counts by status": "select overall_status_id, count(*) from lead where deleted_at is null group by 1",
        "lead timeline (log by lead)": "select sentence from activity_log where lead_id = 777 order by at desc limit 50",
        "account day counts": "select date_contacted, count(*) from lead_channel where channel='linkedin' and date_contacted >= current_date - 7 group by 1",
    }
    slow = []
    out = []
    for name, sql in queries.items():
        c.execute(sql).fetchall()  # warm
        t = time.perf_counter()
        c.execute(sql).fetchall()
        ms = (time.perf_counter() - t) * 1000
        out.append(f"{name}: {ms:.0f} ms")
        if ms > 150:
            slow.append(name)
    return (not slow, f"load {load:.1f}s | " + " | ".join(out))


@attack("F02", "At 200k leads a 200-row batch upsert stays under 2 seconds")
def f02(db: str) -> Result:
    c = connect(db)
    uid = scalar(c, "select id from app_user where role='manager'")
    b = new_batch(c, "f02")
    rows = [mk(f"Fresh Person {i}", email=f"fresh{i}@f02.test", slug=f"fresh-{i}-f02", row=i + 1) for i in range(200)]
    t = time.perf_counter()
    res = c.execute("select import_apply_batch(%s,%s,%s)", (b, Jsonb(rows), uid)).fetchone()[0]
    sec = time.perf_counter() - t
    return (sec < 2 and res["added"] == 200, f"{sec:.2f}s result={res}")


# =================================================================== G: round 2 (against the v2 fixes)
@attack("G01", "A row that bridges two existing leads of the same person merges them into one")
def g01(db: str) -> Result:
    c = connect(db)
    upsert(c, mk("Bridge Person", email="bridge.a@g01.test"))
    upsert(c, mk("Bridge Person", slug="bridge-person-g01"))
    _, act = upsert(c, mk("Bridge Person", email="bridge.a@g01.test", slug="bridge-person-g01"))
    n = scalar(c, "select count(*) from lead where linkedin_slug = 'bridge-person-g01' and deleted_at is null")
    return (n == 1, f"action={act} active leads={n}")


@attack("G02", "Soft-deleting a lead frees its email key; a new lead may use it")
def g02(db: str) -> Result:
    c = connect(db)
    lid, _ = upsert(c, mk("Gone Person", email="gone@g02.test"))
    c.execute("update lead set deleted_at = now() where id = %s", (lid,))
    lid2, act = upsert(c, mk("Gone Person", email="gone@g02.test"))
    return (lid2 != lid and act == "added", f"old={lid} new={lid2} action={act}")


@attack("G03", "8 threads upserting the same email at once produce exactly one lead")
def g03(db: str) -> Result:
    errs: list[str] = []

    def work() -> None:
        try:
            with connect(db) as c:
                upsert(c, mk("Race Person", email="race@g03.test"))
        except psycopg.Error as e:
            errs.append(str(e).splitlines()[0])

    ts = [threading.Thread(target=work) for _ in range(8)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    n = scalar(connect(db), "select count(*) from lead where primary_email='race@g03.test' and deleted_at is null")
    return (n == 1 and not errs, f"leads={n} errors={errs}")


@attack("G04", "One bad row (unknown status) fails alone; the rest of the batch commits")
def g04(db: str) -> Result:
    c = connect(db)
    uid = scalar(c, "select id from app_user where role='manager'")
    b = new_batch(c, "g04")
    c.execute("update import_batch set state='committing' where id=%s", (b,))
    rows = [mk("Good One", email="g1@g04.test"), mk("Bad One", email="g2@g04.test", status="nonsense"), mk("Good Two", email="g3@g04.test")]
    res = c.execute("select import_apply_batch(%s,%s,%s)", (b, Jsonb(rows), uid)).fetchone()[0]
    return (res["added"] == 2 and res["failed"] == 1, f"result={res}")


@attack("G05", "Undoing the same batch twice is refused")
def g05(db: str) -> Result:
    c = connect(db)
    uid = scalar(c, "select id from app_user where role='manager'")
    b = new_batch(c, "g05")
    c.execute("update import_batch set state='committing' where id=%s", (b,))
    c.execute("select import_apply_batch(%s,%s,%s)", (b, Jsonb([mk("Undo Twice", email="ut@g05.test")]), uid))
    c.execute("select import_undo(%s,%s)", (b, uid))
    err = expect_error(c, "select import_undo(%s,%s)", b, uid)
    return (err is not None, f"second undo: {err}")


@attack("G06", "A do-not-contact lead cannot receive a ready draft")
def g06(db: str) -> Result:
    c = connect(db)
    lid, _ = upsert(c, mk("No Contact", email="dnc@g06.test"))
    c.execute("update lead set do_not_contact = true where id = %s", (lid,))
    err = expect_error(c, "insert into draft (lead_id, channel, body, state) values (%s,'linkedin','Hi','ready')", lid)
    return (err is not None, f"error={err}")


@attack("G07", "An outgoing 'reply' and an account of the wrong platform are rejected")
def g07(db: str) -> Result:
    c = connect(db)
    lid, _ = upsert(c, mk("Wrong Plat", email="wp@g07.test"))
    e1 = expect_error(c, "insert into interaction (lead_id, channel, kind, direction) values (%s,'linkedin','reply','out')", lid)
    c.execute("insert into account (name, platform) values ('mailbox g07','email') on conflict do nothing")
    e2 = expect_error(c, "insert into lead_channel (lead_id, channel, account_id) values (%s,'linkedin',(select id from account where name='mailbox g07'))", lid)
    return (e1 is not None and e2 is not None, f"reply/out={bool(e1)} wrong-platform account={bool(e2)}")


@attack("G08", "Merging two leads keeps every contact and leaves one active lead")
def g08(db: str) -> Result:
    c = connect(db)
    a, _ = upsert(c, mk("Merge Me", email="m1@g08.test"))
    b, _ = upsert(c, mk("Merge Me Too", email="m2@g08.test"))
    c.execute("select lead_merge(%s,%s)", (a, b))
    n = scalar(c, "select count(*) from contact_point where lead_id=%s", a)
    act = scalar(c, "select count(*) from lead where id in (%s,%s) and deleted_at is null", a, b)
    return (n == 2 and act == 1, f"contacts on kept lead={n} active={act}")



def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("db")
    ap.add_argument("--only", default="")
    ap.add_argument("--skip-clone", action="store_true")
    args = ap.parse_args()
    admin = connect("postgres")
    work = args.db + "_attack"
    if not args.skip_clone:
        admin.execute(f'drop database if exists "{work}" with (force)')
        admin.execute(f'create database "{work}" template "{args.db}"')
    passed = failed = 0
    for code, title, fn in ATTACKS:
        if args.only and not code.startswith(args.only):
            continue
        try:
            ok, detail = fn(work)
        except Exception as e:  # an attack that crashes counts as a failure of the schema or of the function under test
            ok, detail = False, f"CRASH {type(e).__name__}: {str(e).splitlines()[0][:160]}"
        passed += ok
        failed += not ok
        print(f"{'PASS' if ok else 'FAIL'} {code} {title}\n       {detail}")
    print(f"\n{passed} passed, {failed} failed of {passed + failed}")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
