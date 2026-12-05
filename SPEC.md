# THE GHOST PAYCHECK FINDER — engine specification (EP50, frozen 2026-12-05)

Audits the payroll register against the employee roster and answers one question: how much
of this payroll went to people it shouldn't have — ghosts who aren't on the roster, checks
cut after someone left, pay-period dates before someone was hired, the same period paid
twice, rates quietly above the roster, and grosses that don't match their own hours. All
money in INTEGER CENTS; hours in INTEGER HUNDREDTHS of an hour. The engine is a pure
function: `audit(rosterCsv, payrollCsv, dials) → report`. It judges by Employee id, never
by name, and it never reads the wall clock.

## Input files

### 1. roster.csv — header exactly these 7 names (any order, case-insensitive, trimmed)
`Employee, Name, Role, Hired, Ended, Rate, Account`
- **Employee**: the id (e.g. E-001). A repeated Employee id → the row sorting first by
  (Hired, Name, Rate, Account) is kept and the rest are **HELD** (shown, excluded from
  everything).
- **Name**, **Role**: non-empty after trim → else refusal.
- **Hired**: strict `YYYY-MM-DD`, a real calendar date → else refusal.
- **Ended**: blank (still employed) or a strict date. `Ended < Hired` → refusal
  (`ended before hired`).
- **Rate**: the agreed hourly rate — optional `$`, optional thousands commas, 0–2
  decimals, strictly > 0 → else refusal. Parse to cents.
- **Account**: the deposit account tail — exactly 4 digits after trim → else refusal.

### 2. payroll.csv — header `Check, Pay Date, Period End, Employee, Name, Hours, OT, Rate, Gross, Account`
- **Check**: unique id (e.g. K-0001). Repeated id → the row sorting first by
  (Pay Date, Period End, Employee, Gross, Account) is kept, the rest **HELD**.
- **Pay Date**, **Period End**: strict dates as above.
- **Employee**, **Name**: non-empty.
- **Hours**: 0 to 120, up to 2 decimals → hundredths. **OT**: 0 to 60, same parse.
  `Hours + OT = 0` → refusal (`a paycheck with no hours`).
- **Rate**, **Gross**: as the roster's Rate (strictly > 0) → cents.
- **Account**: exactly 4 digits.

General CSV: RFC-ish quoted CSV, `\r\n` or `\n`. A row whose parsed field count differs
from the header's → refusal. Refusals carry file + 1-based line number + reason, and join
no total. Blank lines are skipped silently.

**Expected gross** for a check = half-up( W × Rate / 200 ) cents, where
W = 2 × Hours_hundredths + 3 × OT_hundredths and Rate is in cents (overtime at exactly
1.5×; W/200 = hours with OT weighted 1.5).

**Canonical check order** = Pay Date ascending, then Check id ascending. Wherever this
spec says "first" or "later" about checks, it means this order, never storage order.

## Dials
- `finalDays` ∈ {0, 7, 14}, default 7 — a period may end up to this many days after an
  employee's Ended date and still be a clean final check.
- `tolCents` ∈ {0, 25, 100}, default 25 — the register's rate may differ from the
  roster's by up to this much before it is flagged.
- `spotCents` ∈ {10000, 25000, 50000}, default 25000 — a finding carrying at least this
  much money joins the SPOTLIGHT list (counted as `spotlit`).

## Findings — each KEPT check gets AT MOST ONE flag, tested in this order:
1. **GHOST**: the check's Employee id is not on the kept roster. Money = Gross. Leak.
2. **DOUBLE PAID**: another kept check for the same Employee id and the same Period End
   sorts earlier in canonical order. The later check(s) take this flag; the first one
   continues down the ladder. Money = Gross. Leak.
3. **PAID AFTER END**: the roster row has an Ended date and
   Period End > Ended + finalDays. Money = Gross. Leak.
4. **PAID BEFORE HIRE**: Period End < Hired. Money = Gross. Leak.
5. **RATE UP**: register Rate > roster Rate + tolCents.
   Money = half-up( W × (register Rate − roster Rate) / 200 ). Leak.
6. **RATE DOWN**: register Rate < roster Rate − tolCents. Money = the same formula on the
   shortfall, on the **owed-to-your-people shelf**, never in the leak.
7. **MATH UP**: Gross > expected gross (register's own Hours, OT, Rate).
   Money = the difference. Leak.
8. **MATH DOWN**: Gross < expected gross. Money = the difference, owed shelf.
9. **ACCOUNT CHANGED**: the check's Account ≠ the roster's Account. Money = 0 — it is
   EVIDENCE (a new bank account is often legitimate), listed per check.

Outside the per-check ladder:
- **SHARED ACCOUNT**: a 4-digit Account that receives kept checks for 2 or more distinct
  Employee ids. Evidence, money = 0; one entry per account, employee ids listed sorted.
  (`sharedaccounts` = the number of such accounts.)

## Totals, banner, self-audit
- `grossPaid` = Σ kept check Gross.
- `ghost` / `afterEnd` / `beforeHire` / `doublePaid` / `rateUp` / `mathUp` = Σ money of
  that finding type. `leak` = the sum of all six.
- `owedStaff` = Σ RATE DOWN + MATH DOWN money.
- `leakPct` = leak / grossPaid as a percentage, 4 dp half-up (0 when grossPaid = 0).
- `spotlit` = the number of findings (leak and shelf types; evidence never) whose money
  ≥ spotCents.
- **Banner**: leak = 0 → GREEN; leakPct > 2.0% → RED `FREEZE THIS PAYROLL`;
  otherwise AMBER.
- **Self-audit** (all must pass or the verdict becomes `DO NOT TRUST THIS AUDIT` and
  every finding is WITHHELD): (a) per file, refusals ≤ 10% of its data rows; (b) the leak
  recomputed from the findings list equals the headline leak to the cent, and the shelf
  re-adds the same way; (c) kept + refused + held = rows in, per file; (d) the whole
  audit re-run with each file's data rows order-shuffled (deterministic shuffle)
  reproduces every headline number.

## Output (the shape both implementations must agree on, compared as JSON)
`{ grossPaid, leak, leakPct, ghost, afterEnd, beforeHire, doublePaid, rateUp, mathUp,
   owedStaff, banner,
   counts: { ghost, doublepaid, afterend, beforehire, rateup, ratedown, mathup, mathdown,
   acctchanged, sharedaccounts, spotlit, refusedRoster, refusedPayroll, heldRoster,
   heldPayroll, keptRoster, keptPayroll },
   findings: sorted list [type, checkId, employeeId, name, cents] (sort: type, then
   checkId — types: ACCOUNT CHANGED, DOUBLE PAID, GHOST, MATH DOWN, MATH UP,
   PAID AFTER END, PAID BEFORE HIRE, RATE DOWN, RATE UP; `name` is the check row's own
   Name field, trimmed at the ends only),
   audit: { refusalShareOk, tiesOk, conservationOk, shuffleOk, trusted } }`
