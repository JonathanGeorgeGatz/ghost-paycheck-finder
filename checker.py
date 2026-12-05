#!/usr/bin/env python3
"""THE GHOST PAYCHECK FINDER — independent rival implementation, written from SPEC.md.
usage: checker.py roster.csv payroll.csv [finalDays tolCents spotCents]
prints the cmp JSON (the cross-impl comparison shape)."""
import sys, json, re, csv, io, datetime as dt

AMT = re.compile(r"^\$?\s*(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{1,2}))?$")
HRS = re.compile(r"^(\d{1,3})(?:\.(\d{1,2}))?$")

def amount(s):
    m = AMT.match(s.strip())
    if not m: return None
    cents = int(m.group(1).replace(",", "")) * 100 + int(((m.group(2) or "") + "00")[:2])
    return cents if cents > 0 else None

def hours(s, mx):
    m = HRS.match(s.strip())
    if not m: return None
    h = int(m.group(1)) * 100 + int(((m.group(2) or "") + "00")[:2])
    return h if 0 <= h <= mx else None

def date(s):
    s = s.strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", s): return None
    try: d = dt.date.fromisoformat(s)
    except ValueError: return None
    return d.toordinal()

def acct(s):
    s = s.strip()
    return s if re.match(r"^\d{4}$", s) else None

def egross(h, ot, rate):
    W = 2 * h + 3 * ot
    return (W * rate + 100) // 200

def rows_of(text):
    out = []
    phys = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    for i, raw in enumerate(phys, start=1):
        if raw.strip() == "": continue
        rec = next(csv.reader(io.StringIO(raw)))
        out.append((i, rec))
    return out

def read_table(text, wanted, file, refusals):
    rows = rows_of(text)
    if not rows: return [], 0
    header = [h.strip().lower() for h in rows[0][1]]
    idx = {}
    for name in wanted:
        if name.lower() not in header:
            refusals.append((file, rows[0][0], "header is missing required columns")); return [], 0
        idx[name] = header.index(name.lower())
    kept, total = [], 0
    for lineno, rec in rows[1:]:
        total += 1
        if len(rec) != len(rows[0][1]):
            refusals.append((file, lineno, "field count mismatch")); continue
        kept.append((lineno, [rec[idx[n]] for n in wanted]))
    return kept, total

def pct4(leak, gross):
    if gross == 0: return 0.0
    num = leak * 1000000
    q, r = divmod(num, gross)
    if 2 * r >= gross: q += 1
    return q / 10000.0

LEAK_TYPES = ("GHOST", "DOUBLE PAID", "PAID AFTER END", "PAID BEFORE HIRE", "RATE UP", "MATH UP")
SHELF_TYPES = ("RATE DOWN", "MATH DOWN")

def run(roster_text, pay_text, final_days, tol, spot, _shuffled=False):
    refusals = []
    rraw, r_total = read_table(roster_text, ["Employee","Name","Role","Hired","Ended","Rate","Account"], "roster", refusals)
    praw, p_total = read_table(pay_text, ["Check","Pay Date","Period End","Employee","Name","Hours","OT","Rate","Gross","Account"], "payroll", refusals)

    valid_r = []
    for lineno, (eid, name, role, hired_s, ended_s, rate_s, acct_s) in rraw:
        eid, name, role, ended_s = eid.strip(), name.strip(), role.strip(), ended_s.strip()
        hired, rate, ac = date(hired_s), amount(rate_s), acct(acct_s)
        ended = None if ended_s == "" else date(ended_s)
        if not eid: refusals.append(("roster", lineno, "blank employee id")); continue
        if not name: refusals.append(("roster", lineno, "blank name")); continue
        if not role: refusals.append(("roster", lineno, "blank role")); continue
        if hired is None: refusals.append(("roster", lineno, "bad hired date")); continue
        if ended_s != "" and ended is None: refusals.append(("roster", lineno, "bad ended date")); continue
        if ended is not None and ended < hired: refusals.append(("roster", lineno, "ended before hired")); continue
        if rate is None: refusals.append(("roster", lineno, "bad rate")); continue
        if ac is None: refusals.append(("roster", lineno, "account is not 4 digits")); continue
        valid_r.append({"id": eid, "name": name, "hired": hired, "ended": ended, "rate": rate, "acct": ac})
    groups = {}
    for e in valid_r: groups.setdefault(e["id"], []).append(e)
    kept_r, held_r = [], []
    for eid, g in groups.items():
        g.sort(key=lambda e: (e["hired"], e["name"], e["rate"], e["acct"]))
        kept_r.append(g[0]); held_r.extend(g[1:])
    roster = {e["id"]: e for e in kept_r}

    valid_p = []
    for lineno, (cid, payd_s, pend_s, emp, name, h_s, ot_s, rate_s, gross_s, acct_s) in praw:
        cid, emp, name = cid.strip(), emp.strip(), name.strip()
        payd, pend = date(payd_s), date(pend_s)
        h, ot = hours(h_s, 12000), hours(ot_s, 6000)
        rate, gross, ac = amount(rate_s), amount(gross_s), acct(acct_s)
        if not cid: refusals.append(("payroll", lineno, "blank check id")); continue
        if payd is None: refusals.append(("payroll", lineno, "bad pay date")); continue
        if pend is None: refusals.append(("payroll", lineno, "bad period end")); continue
        if not emp: refusals.append(("payroll", lineno, "blank employee id")); continue
        if not name: refusals.append(("payroll", lineno, "blank name")); continue
        if h is None: refusals.append(("payroll", lineno, "bad hours")); continue
        if ot is None: refusals.append(("payroll", lineno, "bad overtime hours")); continue
        if h + ot == 0: refusals.append(("payroll", lineno, "a paycheck with no hours")); continue
        if rate is None: refusals.append(("payroll", lineno, "bad rate")); continue
        if gross is None: refusals.append(("payroll", lineno, "bad gross")); continue
        if ac is None: refusals.append(("payroll", lineno, "account is not 4 digits")); continue
        valid_p.append({"id": cid, "payd": payd, "pend": pend, "emp": emp, "name": name,
                        "h": h, "ot": ot, "rate": rate, "gross": gross, "acct": ac})
    pgroups = {}
    for p in valid_p: pgroups.setdefault(p["id"], []).append(p)
    kept_p, held_p = [], []
    for cid, g in pgroups.items():
        g.sort(key=lambda p: (p["payd"], p["pend"], p["emp"], p["gross"], p["acct"]))
        kept_p.append(g[0]); held_p.extend(g[1:])
    kept_p.sort(key=lambda p: (p["payd"], p["id"]))

    seen, dup = set(), set()
    for p in kept_p:
        key = (p["emp"], p["pend"])
        if key in seen: dup.add(p["id"])
        else: seen.add(key)

    findings = []
    ghost = after = before = double = rate_up = math_up = owed = 0
    cnt = dict(ghost=0, doublepaid=0, afterend=0, beforehire=0, rateup=0, ratedown=0,
               mathup=0, mathdown=0, acctchanged=0, sharedaccounts=0, spotlit=0)
    acct_emps = {}

    for p in kept_p:
        acct_emps.setdefault(p["acct"], set()).add(p["emp"])
        e = roster.get(p["emp"])
        if e is None:
            ghost += p["gross"]; cnt["ghost"] += 1
            findings.append(["GHOST", p["id"], p["emp"], p["name"], p["gross"]]); continue
        if p["id"] in dup:
            double += p["gross"]; cnt["doublepaid"] += 1
            findings.append(["DOUBLE PAID", p["id"], p["emp"], p["name"], p["gross"]]); continue
        if e["ended"] is not None and p["pend"] > e["ended"] + final_days:
            after += p["gross"]; cnt["afterend"] += 1
            findings.append(["PAID AFTER END", p["id"], p["emp"], p["name"], p["gross"]]); continue
        if p["pend"] < e["hired"]:
            before += p["gross"]; cnt["beforehire"] += 1
            findings.append(["PAID BEFORE HIRE", p["id"], p["emp"], p["name"], p["gross"]]); continue
        W = 2 * p["h"] + 3 * p["ot"]
        if p["rate"] > e["rate"] + tol:
            m = (W * (p["rate"] - e["rate"]) + 100) // 200
            rate_up += m; cnt["rateup"] += 1
            findings.append(["RATE UP", p["id"], p["emp"], p["name"], m]); continue
        if p["rate"] < e["rate"] - tol:
            m = (W * (e["rate"] - p["rate"]) + 100) // 200
            owed += m; cnt["ratedown"] += 1
            findings.append(["RATE DOWN", p["id"], p["emp"], p["name"], m]); continue
        exp = egross(p["h"], p["ot"], p["rate"])
        if p["gross"] > exp:
            m = p["gross"] - exp; math_up += m; cnt["mathup"] += 1
            findings.append(["MATH UP", p["id"], p["emp"], p["name"], m]); continue
        if p["gross"] < exp:
            m = exp - p["gross"]; owed += m; cnt["mathdown"] += 1
            findings.append(["MATH DOWN", p["id"], p["emp"], p["name"], m]); continue
        if p["acct"] != e["acct"]:
            cnt["acctchanged"] += 1
            findings.append(["ACCOUNT CHANGED", p["id"], p["emp"], p["name"], 0])

    cnt["sharedaccounts"] = sum(1 for a, es in acct_emps.items() if len(es) >= 2)
    cnt["spotlit"] = sum(1 for f in findings if f[0] in LEAK_TYPES + SHELF_TYPES and f[4] >= spot)

    gross_paid = sum(p["gross"] for p in kept_p)
    leak = ghost + after + before + double + rate_up + math_up
    leak_pct = pct4(leak, gross_paid)
    banner = "GREEN" if leak == 0 else ("RED" if leak_pct > 2.0 else "AMBER")

    ref_r = sum(1 for r in refusals if r[0] == "roster")
    ref_p = sum(1 for r in refusals if r[0] == "payroll")
    refusal_ok = (r_total == 0 or ref_r <= r_total * 0.10) and (p_total == 0 or ref_p <= p_total * 0.10)
    ties_ok = sum(f[4] for f in findings if f[0] in LEAK_TYPES) == leak and \
              sum(f[4] for f in findings if f[0] in SHELF_TYPES) == owed
    conservation_ok = (len(kept_r) + len(held_r) + ref_r == r_total) and \
                      (len(kept_p) + len(held_p) + ref_p == p_total)
    shuffle_ok = True
    if not _shuffled:
        s = run(shuffle_csv(roster_text, 13), shuffle_csv(pay_text, 17), final_days, tol, spot, _shuffled=True)
        shuffle_ok = (s["grossPaid"] == gross_paid and s["leak"] == leak and s["owedStaff"] == owed
                      and all(s["counts"][k] == cnt[k] for k in
                              ("ghost","doublepaid","afterend","beforehire","rateup","ratedown","mathup","mathdown","spotlit")))
    trusted = refusal_ok and ties_ok and conservation_ok and shuffle_ok

    out_findings = sorted(findings, key=lambda f: (f[0], f[1]))
    return {
        "grossPaid": gross_paid, "leak": leak, "leakPct": leak_pct,
        "ghost": ghost, "afterEnd": after, "beforeHire": before, "doublePaid": double,
        "rateUp": rate_up, "mathUp": math_up, "owedStaff": owed,
        "banner": banner if trusted else "WITHHELD",
        "counts": {"ghost": cnt["ghost"], "doublepaid": cnt["doublepaid"], "afterend": cnt["afterend"],
                   "beforehire": cnt["beforehire"], "rateup": cnt["rateup"], "ratedown": cnt["ratedown"],
                   "mathup": cnt["mathup"], "mathdown": cnt["mathdown"], "acctchanged": cnt["acctchanged"],
                   "sharedaccounts": cnt["sharedaccounts"], "spotlit": cnt["spotlit"],
                   "refusedRoster": ref_r, "refusedPayroll": ref_p, "heldRoster": len(held_r),
                   "heldPayroll": len(held_p), "keptRoster": len(kept_r), "keptPayroll": len(kept_p)},
        "findings": out_findings if trusted else [],
        "audit": {"refusalShareOk": refusal_ok, "tiesOk": ties_ok,
                  "conservationOk": conservation_ok, "shuffleOk": shuffle_ok, "trusted": trusted},
    }

def shuffle_csv(text, seed):
    lines = [l for l in text.replace("\r\n", "\n").replace("\r", "\n").split("\n") if l.strip() != ""]
    if len(lines) < 3: return text
    head, rows = lines[0], lines[1:]
    s = seed & 0xFFFFFFFF
    def rnd():
        nonlocal s
        s = (s * 1664525 + 1013904223) & 0xFFFFFFFF
        return s / 4294967296.0
    for i in range(len(rows) - 1, 0, -1):
        j = int(rnd() * (i + 1))
        rows[i], rows[j] = rows[j], rows[i]
    return "\n".join([head] + rows)

if __name__ == "__main__":
    roster = open(sys.argv[1]).read(); pays = open(sys.argv[2]).read()
    fd = int(sys.argv[3]) if len(sys.argv) > 3 else 7
    tl = int(sys.argv[4]) if len(sys.argv) > 4 else 25
    sp = int(sys.argv[5]) if len(sys.argv) > 5 else 25000
    print(json.dumps(run(roster, pays, fd, tl, sp), sort_keys=True))
