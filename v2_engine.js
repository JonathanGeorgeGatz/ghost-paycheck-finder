/* EP50 v2 — the STRICT rebuild (prompt 2). WRONG THE OTHER WAY; kept runnable.
   Every lie is annotated with  <-- LIE  comments. */
(function (root) {
  function parse(text) {
    var lines = String(text).replace(/\r\n/g, "\n").split("\n").filter(function (l) { return l.trim(); });
    var head = lines[0].split(",");
    return lines.slice(1).map(function (l) {
      var c = l.split(","), o = {};
      head.forEach(function (h, i) { o[h.trim()] = (c[i] || "").trim(); });
      return o;
    });
  }
  function crackdown(rosterCsv, payrollCsv) {
    var roster = parse(rosterCsv), checks = parse(payrollCsv);
    var byName = {};
    roster.forEach(function (e) { byName[e["Name"]] = e; });   // LIE: joins by the EXACT name string — a nickname
    var stolen = 0, items = 0, lines = [];                     //      or a stray space makes a "ghost"; and a
                                                               //      duplicated roster row silently OVERWRITES the
                                                               //      real one, so its stale rate convicts the person
    checks.forEach(function (c) {
      var amt = parseFloat(String(c["Gross"]).replace(/[$,]/g, "")) || 0;  // LIE: float money
      var h = parseFloat(c["Hours"]) || 0, ot = parseFloat(c["OT"]) || 0;
      var rate = parseFloat(c["Rate"]) || 0;
      var e = byName[c["Name"]];
      if (!e) {
        stolen += amt; items++;                                 // LIE: every unmatched NAME is a ghost,
        lines.push(["GHOST EMPLOYEE", c["Check"], c["Name"], amt]);  //      entire pay confiscated
        return;
      }
      if (e["Ended"] && c["Period End"] > e["Ended"]) {         // LIE: zero window — a final check two days
        stolen += amt; items++;                                 //      after someone's last day is "theft"
        lines.push(["PAID AFTER TERMINATION", c["Check"], c["Name"], amt]);
        return;
      }
      var honest = h * rate + ot * rate;                        // LIE: overtime recomputed at straight time —
      if (amt > honest + 0.01) {                                //      every legitimate 1.5x check is "inflated"
        var inf = Math.round((amt - honest) * 100) / 100;
        stolen += inf; items++;
        lines.push(["INFLATED GROSS", c["Check"], c["Name"], inf]);
      }
      var rosterRate = parseFloat(String(e["Rate"]).replace(/[$,]/g, "")) || 0;
      if (Math.abs(rate - rosterRate) > 0.001) {                // LIE: any difference in either direction is
        var tamper = Math.round(Math.abs(rate - rosterRate) * (h + ot) * 100) / 100;  // "tampering" — even
        stolen += tamper; items++;                              //      the man being UNDERPAID is accused
        lines.push(["RATE TAMPERING", c["Check"], c["Name"], tamper]);
      }
    });
    return {
      stolenTotal: Math.round(stolen * 100) / 100, itemsFlagged: items, lines: lines,
      advice: "Terminate the ghost employees above, dock the inflated overtime from the next run, and report the rate tampering to your CPA." // LIE: firing advice from bad math
    };
  }
  var E = { crackdown: crackdown };
  if (typeof module !== "undefined" && module.exports) module.exports = E;
  root.V2 = E;
})(typeof window !== "undefined" ? window : globalThis);
