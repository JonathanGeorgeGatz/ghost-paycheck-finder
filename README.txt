THE GHOST PAYCHECK FINDER — free giveaway from Build It With AI, Episode 50
https://www.youtube.com/@jonathangatz

WHAT IT IS
One self-contained HTML page that reads your employee roster and your payroll register
and totals what this payroll paid where it shouldn't: ghost paychecks for ids on no
roster, checks cut after someone left or before they were hired, the same period paid
twice, rates quietly above the agreed number, and grosses that beat their own hours.
It also keeps a separate shelf for the other direction — people paid under their rate or
under their math — and lists quiet evidence: changed deposit accounts, and one account
collecting two people's pay. Everything runs in your browser. Nothing is uploaded.

FILES
  tool.html        the real tool (open it, press "Try the sample business")
  index.html       the landing page
  PROMPTS.txt      the three exact prompts from the episode
  v1.html + v1_engine.js   the first build — WRONG ON PURPOSE, kept runnable, lies annotated
  v2.html + v2_engine.js   the ruthless rebuild — WRONG the other way, kept runnable
  SPEC.md          the written contract both implementations were built from
  checker.py       an independent Python implementation of the same spec
                   (python3 checker.py roster.csv payroll.csv)
  sample/          Owlcrest Janitorial Services — a fictional company, a year of biweekly
                   payroll, every error planted on purpose (incl. a wrecked export)
  ghost-paycheck-finder-kit.zip   all of the above in one download

YOUR OWN FILES
Export your roster and your payroll register as CSV. Retitle your columns to match the
headers printed on each drop zone. Dates are YYYY-MM-DD; Rate is the agreed hourly rate
in dollars; OT is overtime hours, paid at exactly 1.5x; Account is the deposit account's
last four digits. The three dials — final-check window, rate tolerance, spotlight size —
are yours to set. A flag is a question for your bookkeeper or payroll provider, never an
accusation of a person. Names prove nothing — talk first.

Fictional sample data. Not legal or accounting advice.
