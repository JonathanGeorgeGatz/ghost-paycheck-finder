/* EP50 v1 — the FIRST build (prompt 1). WRONG ON PURPOSE; kept runnable so you can see it lie.
   Every lie is annotated with  <-- LIE  comments. */
(function (root) {
  function parse(text) {
    // LIE: naive split — a quoted comma would shear a row apart (sample has none, your file might)
    var lines = String(text).replace(/\r\n/g, "\n").split("\n").filter(function (l) { return l.trim(); });
    var head = lines[0].split(",");
    return lines.slice(1).map(function (l) {
      var c = l.split(","), o = {};
      head.forEach(function (h, i) { o[h.trim()] = (c[i] || "").trim(); });
      return o;
    });
  }
  function review(rosterCsv, payrollCsv) {
    var roster = parse(rosterCsv), checks = parse(payrollCsv);
    var byName = {};
    roster.forEach(function (e) { byName[e["Name"]] = e; });   // LIE: joins people by NAME, not id
    var gross = 0, covered = 0, people = {}, dupes = 0, seenRow = {};
    checks.forEach(function (c) {
      var amt = parseFloat(String(c["Gross"]).replace(/[$,]/g, "")) || 0;  // LIE: float money
      gross += amt;                        // LIE: a duplicated check id is counted twice
      people[c["Name"]] = true;            // LIE: the ghost becomes a "steady earner" by having a name
      var key = JSON.stringify(c);
      if (seenRow[key]) dupes++; seenRow[key] = true;   // LIE: only an EXACT repeat row counts as a duplicate
      var e = byName[c["Name"]];
      if (!e) return;                      // LIE: a name that matches no roster row is SKIPPED, not flagged
      var base = (parseFloat(c["Hours"]) || 0) * (parseFloat(c["Rate"]) || 0);
      if (amt >= base * 0.9) covered++;    // LIE: "the math checks out" = gross within 10% "for rounding"
      // LIE by omission: Hired and Ended are never read — a check after someone left looks like any other
    });
    return {
      checksSeen: checks.length, grossTotal: Math.round(gross * 100) / 100,
      peoplePaid: Object.keys(people).length, duplicateRows: dupes,
      checksCoveringHours: covered,
      verdict: "Payroll looks tight — " + Object.keys(people).length +
               " steady earners, " + dupes + " duplicates, every check covers its hours."
    };
  }
  var E = { review: review };
  if (typeof module !== "undefined" && module.exports) module.exports = E;
  root.V1 = E;
})(typeof window !== "undefined" ? window : globalThis);
