/* THE GHOST PAYCHECK FINDER — engine (EP50). Pure function, no DOM, no network.
   window.ENGINE.audit(rosterCsv, payrollCsv, dials) -> report  (also exports for node). */
(function (root) {
  "use strict";

  var AMT = /^\$?\s*(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{1,2}))?$/;
  var HRS = /^(\d{1,3})(?:\.(\d{1,2}))?$/;

  function parseAmount(s) {
    var m = AMT.exec(String(s).trim());
    if (!m) return null;
    var cents = parseInt(m[1].replace(/,/g, ""), 10) * 100 + parseInt(((m[2] || "") + "00").slice(0, 2), 10);
    return cents > 0 ? cents : null;
  }
  function parseHours(s, max100) {
    var m = HRS.exec(String(s).trim());
    if (!m) return null;
    var h = parseInt(m[1], 10) * 100 + parseInt(((m[2] || "") + "00").slice(0, 2), 10);
    return (h >= 0 && h <= max100) ? h : null;
  }
  function parseDate(s) {
    s = String(s).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    var y = +s.slice(0, 4), mo = +s.slice(5, 7), d = +s.slice(8, 10);
    if (mo < 1 || mo > 12) return null;
    var dim = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
    if (d < 1 || d > dim) return null;
    return Math.round(Date.UTC(y, mo - 1, d) / 86400000);
  }
  function parseAcct(s) {
    s = String(s).trim();
    return /^\d{4}$/.test(s) ? s : null;
  }
  function expectedGross(h100, ot100, rateC) {
    var W = 2 * h100 + 3 * ot100;
    return Math.floor((W * rateC + 100) / 200);
  }
  function rateDiffMoney(h100, ot100, diffC) {
    var W = 2 * h100 + 3 * ot100;
    return Math.floor((W * diffC + 100) / 200);
  }
  function parseCsvLine(line) {
    var out = [], cur = "", inQ = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (inQ) {
        if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
        else cur += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ",") { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  }
  function readTable(text, wanted, file, refusals) {
    var lines = String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    var rows = [], header = null, headerLen = 0, idx = {}, dataRows = 0;
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].trim() === "") continue;
      var rec = parseCsvLine(lines[i]);
      if (!header) {
        header = rec.map(function (h) { return h.trim().toLowerCase(); });
        headerLen = rec.length;
        for (var w = 0; w < wanted.length; w++) {
          var at = header.indexOf(wanted[w].toLowerCase());
          if (at < 0) { refusals.push([file, i + 1, "header is missing required columns"]); return { rows: [], dataRows: 0 }; }
          idx[wanted[w]] = at;
        }
        continue;
      }
      dataRows++;
      if (rec.length !== headerLen) { refusals.push([file, i + 1, "field count mismatch"]); continue; }
      var picked = {};
      for (var w2 = 0; w2 < wanted.length; w2++) picked[wanted[w2]] = rec[idx[wanted[w2]]];
      rows.push({ line: i + 1, f: picked });
    }
    return { rows: rows, dataRows: dataRows };
  }
  function roundPct4(leak, gross) {
    if (gross === 0) return 0;
    var num = leak * 1000000, q = Math.floor(num / gross), r = num - q * gross;
    if (2 * r >= gross) q += 1;
    return q / 10000;
  }

  function audit(rosterCsv, payrollCsv, dials) {
    dials = dials || {};
    var finalDays = "finalDays" in dials ? dials.finalDays : 7;
    var tol = "tolCents" in dials ? dials.tolCents : 25;
    var spot = "spotCents" in dials ? dials.spotCents : 25000;

    var refusals = [];
    var rt = readTable(rosterCsv, ["Employee", "Name", "Role", "Hired", "Ended", "Rate", "Account"], "roster", refusals);
    var pt = readTable(payrollCsv, ["Check", "Pay Date", "Period End", "Employee", "Name", "Hours", "OT", "Rate", "Gross", "Account"], "payroll", refusals);

    // ---- roster: validate ----
    var validR = [];
    rt.rows.forEach(function (r) {
      var f = r.f;
      var id = f["Employee"].trim(), name = f["Name"].trim(), role = f["Role"].trim();
      var hired = parseDate(f["Hired"]);
      var endedRaw = f["Ended"].trim();
      var ended = endedRaw === "" ? null : parseDate(endedRaw);
      var rate = parseAmount(f["Rate"]);
      var acct = parseAcct(f["Account"]);
      if (!id) return refusals.push(["roster", r.line, "blank employee id"]);
      if (!name) return refusals.push(["roster", r.line, "blank name"]);
      if (!role) return refusals.push(["roster", r.line, "blank role"]);
      if (hired === null) return refusals.push(["roster", r.line, "bad hired date"]);
      if (endedRaw !== "" && ended === null) return refusals.push(["roster", r.line, "bad ended date"]);
      if (ended !== null && ended < hired) return refusals.push(["roster", r.line, "ended before hired"]);
      if (rate === null) return refusals.push(["roster", r.line, "bad rate"]);
      if (acct === null) return refusals.push(["roster", r.line, "account is not 4 digits"]);
      validR.push({ id: id, name: name, role: role, hired: hired, ended: ended, rate: rate, acct: acct, line: r.line });
    });
    var byId = {};
    validR.forEach(function (e) { (byId[e.id] = byId[e.id] || []).push(e); });
    var keptR = [], heldR = [];
    Object.keys(byId).forEach(function (id) {
      var g = byId[id];
      g.sort(function (a, b) {
        if (a.hired !== b.hired) return a.hired - b.hired;
        if (a.name !== b.name) return a.name < b.name ? -1 : 1;
        if (a.rate !== b.rate) return a.rate - b.rate;
        return a.acct < b.acct ? -1 : a.acct > b.acct ? 1 : 0;
      });
      keptR.push(g[0]);
      for (var i = 1; i < g.length; i++) heldR.push(g[i]);
    });
    keptR.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
    var roster = {};
    keptR.forEach(function (e) { roster[e.id] = e; });

    // ---- payroll: validate ----
    var validP = [];
    pt.rows.forEach(function (r) {
      var f = r.f;
      var id = f["Check"].trim(), emp = f["Employee"].trim(), name = f["Name"].trim();
      var payd = parseDate(f["Pay Date"]), pend = parseDate(f["Period End"]);
      var h = parseHours(f["Hours"], 12000), ot = parseHours(f["OT"], 6000);
      var rate = parseAmount(f["Rate"]), gross = parseAmount(f["Gross"]);
      var acct = parseAcct(f["Account"]);
      if (!id) return refusals.push(["payroll", r.line, "blank check id"]);
      if (payd === null) return refusals.push(["payroll", r.line, "bad pay date"]);
      if (pend === null) return refusals.push(["payroll", r.line, "bad period end"]);
      if (!emp) return refusals.push(["payroll", r.line, "blank employee id"]);
      if (!name) return refusals.push(["payroll", r.line, "blank name"]);
      if (h === null) return refusals.push(["payroll", r.line, "bad hours"]);
      if (ot === null) return refusals.push(["payroll", r.line, "bad overtime hours"]);
      if (h + ot === 0) return refusals.push(["payroll", r.line, "a paycheck with no hours"]);
      if (rate === null) return refusals.push(["payroll", r.line, "bad rate"]);
      if (gross === null) return refusals.push(["payroll", r.line, "bad gross"]);
      if (acct === null) return refusals.push(["payroll", r.line, "account is not 4 digits"]);
      validP.push({ id: id, payd: payd, pend: pend, emp: emp, name: name, h: h, ot: ot, rate: rate, gross: gross, acct: acct, line: r.line });
    });
    var pById = {};
    validP.forEach(function (p) { (pById[p.id] = pById[p.id] || []).push(p); });
    var keptP = [], heldP = [];
    Object.keys(pById).forEach(function (id) {
      var g = pById[id];
      g.sort(function (a, b) {
        if (a.payd !== b.payd) return a.payd - b.payd;
        if (a.pend !== b.pend) return a.pend - b.pend;
        if (a.emp !== b.emp) return a.emp < b.emp ? -1 : 1;
        if (a.gross !== b.gross) return a.gross - b.gross;
        return a.acct < b.acct ? -1 : a.acct > b.acct ? 1 : 0;
      });
      keptP.push(g[0]);
      for (var i = 1; i < g.length; i++) heldP.push(g[i]);
    });
    keptP.sort(function (a, b) {
      if (a.payd !== b.payd) return a.payd - b.payd;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    }); // canonical check order

    // duplicate periods: same employee + same period end — first in canonical order survives
    var seenPeriod = {}, dupFlag = {};
    keptP.forEach(function (p) {
      var key = p.emp + "|" + p.pend;
      if (seenPeriod[key]) dupFlag[p.id] = true;
      else seenPeriod[key] = true;
    });

    // ---- ladder ----
    var findings = [];
    var ghost = 0, afterEnd = 0, beforeHire = 0, doublePaid = 0, rateUp = 0, mathUp = 0, owedStaff = 0;
    var cnt = { ghost: 0, doublepaid: 0, afterend: 0, beforehire: 0, rateup: 0, ratedown: 0,
                mathup: 0, mathdown: 0, acctchanged: 0, sharedaccounts: 0, spotlit: 0 };
    var acctEmps = {};

    keptP.forEach(function (p) {
      (acctEmps[p.acct] = acctEmps[p.acct] || {})[p.emp] = true;
      var e = roster[p.emp];
      if (!e) {
        ghost += p.gross; cnt.ghost++;
        findings.push(["GHOST", p.id, p.emp, p.name, p.gross, {}]);
        return;
      }
      if (dupFlag[p.id]) {
        doublePaid += p.gross; cnt.doublepaid++;
        findings.push(["DOUBLE PAID", p.id, p.emp, p.name, p.gross, {}]);
        return;
      }
      if (e.ended !== null && p.pend > e.ended + finalDays) {
        afterEnd += p.gross; cnt.afterend++;
        findings.push(["PAID AFTER END", p.id, p.emp, p.name, p.gross, { daysAfter: p.pend - e.ended }]);
        return;
      }
      if (p.pend < e.hired) {
        beforeHire += p.gross; cnt.beforehire++;
        findings.push(["PAID BEFORE HIRE", p.id, p.emp, p.name, p.gross, {}]);
        return;
      }
      if (p.rate > e.rate + tol) {
        var up = rateDiffMoney(p.h, p.ot, p.rate - e.rate);
        rateUp += up; cnt.rateup++;
        findings.push(["RATE UP", p.id, p.emp, p.name, up, { reg: p.rate, roster: e.rate }]);
        return;
      }
      if (p.rate < e.rate - tol) {
        var down = rateDiffMoney(p.h, p.ot, e.rate - p.rate);
        owedStaff += down; cnt.ratedown++;
        findings.push(["RATE DOWN", p.id, p.emp, p.name, down, { reg: p.rate, roster: e.rate }]);
        return;
      }
      var exp = expectedGross(p.h, p.ot, p.rate);
      if (p.gross > exp) {
        var m = p.gross - exp;
        mathUp += m; cnt.mathup++;
        findings.push(["MATH UP", p.id, p.emp, p.name, m, {}]);
        return;
      }
      if (p.gross < exp) {
        var m2 = exp - p.gross;
        owedStaff += m2; cnt.mathdown++;
        findings.push(["MATH DOWN", p.id, p.emp, p.name, m2, {}]);
        return;
      }
      if (p.acct !== e.acct) {
        cnt.acctchanged++;
        findings.push(["ACCOUNT CHANGED", p.id, p.emp, p.name, 0, { to: p.acct, roster: e.acct }]);
      }
    });

    var shared = [];
    Object.keys(acctEmps).sort().forEach(function (a) {
      var emps = Object.keys(acctEmps[a]).sort();
      if (emps.length >= 2) shared.push({ acct: a, emps: emps });
    });
    cnt.sharedaccounts = shared.length;

    var spotTypes = { "GHOST": 1, "DOUBLE PAID": 1, "PAID AFTER END": 1, "PAID BEFORE HIRE": 1,
                      "RATE UP": 1, "RATE DOWN": 1, "MATH UP": 1, "MATH DOWN": 1 };
    findings.forEach(function (f) { if (spotTypes[f[0]] && f[4] >= spot) cnt.spotlit++; });

    var grossPaid = 0;
    keptP.forEach(function (p) { grossPaid += p.gross; });
    var leak = ghost + afterEnd + beforeHire + doublePaid + rateUp + mathUp;
    var leakPct = roundPct4(leak, grossPaid);
    var banner = leak === 0 ? "GREEN" : (leakPct > 2.0 ? "RED" : "AMBER");

    // ---- self-audit ----
    var refR = refusals.filter(function (r) { return r[0] === "roster"; }).length;
    var refP = refusals.filter(function (r) { return r[0] === "payroll"; }).length;
    var refusalShareOk = (rt.dataRows === 0 || refR <= rt.dataRows * 0.10) &&
                         (pt.dataRows === 0 || refP <= pt.dataRows * 0.10);
    var leakSum = 0, shelfSum = 0;
    findings.forEach(function (f) {
      if (f[0] === "GHOST" || f[0] === "DOUBLE PAID" || f[0] === "PAID AFTER END" ||
          f[0] === "PAID BEFORE HIRE" || f[0] === "RATE UP" || f[0] === "MATH UP") leakSum += f[4];
      if (f[0] === "RATE DOWN" || f[0] === "MATH DOWN") shelfSum += f[4];
    });
    var tiesOk = leakSum === leak && shelfSum === owedStaff;
    var conservationOk = (keptR.length + heldR.length + refR === rt.dataRows) &&
                         (keptP.length + heldP.length + refP === pt.dataRows);
    var shuffleOk = true;
    if (!dials.__noShuffle) {
      var sh = audit(shuffleCsv(rosterCsv, 7), shuffleCsv(payrollCsv, 11),
                     { finalDays: finalDays, tolCents: tol, spotCents: spot, __noShuffle: true });
      shuffleOk = sh.grossPaid === grossPaid && sh.leak === leak && sh.owedStaff === owedStaff &&
                  sh.counts.ghost === cnt.ghost && sh.counts.doublepaid === cnt.doublepaid &&
                  sh.counts.afterend === cnt.afterend && sh.counts.beforehire === cnt.beforehire &&
                  sh.counts.rateup === cnt.rateup && sh.counts.ratedown === cnt.ratedown &&
                  sh.counts.mathup === cnt.mathup && sh.counts.mathdown === cnt.mathdown &&
                  sh.counts.spotlit === cnt.spotlit;
    }
    var trusted = refusalShareOk && tiesOk && conservationOk && shuffleOk;

    var outFindings = findings.map(function (f) { return [f[0], f[1], f[2], f[3], f[4]]; });
    outFindings.sort(function (a, b) {
      if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
      return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0;
    });

    return {
      grossPaid: grossPaid, leak: leak, leakPct: leakPct,
      ghost: ghost, afterEnd: afterEnd, beforeHire: beforeHire, doublePaid: doublePaid,
      rateUp: rateUp, mathUp: mathUp, owedStaff: owedStaff,
      banner: trusted ? banner : "WITHHELD",
      counts: { ghost: cnt.ghost, doublepaid: cnt.doublepaid, afterend: cnt.afterend,
                beforehire: cnt.beforehire, rateup: cnt.rateup, ratedown: cnt.ratedown,
                mathup: cnt.mathup, mathdown: cnt.mathdown, acctchanged: cnt.acctchanged,
                sharedaccounts: cnt.sharedaccounts, spotlit: cnt.spotlit,
                refusedRoster: refR, refusedPayroll: refP, heldRoster: heldR.length,
                heldPayroll: heldP.length, keptRoster: keptR.length, keptPayroll: keptP.length },
      findings: trusted ? outFindings : [],
      audit: { refusalShareOk: refusalShareOk, tiesOk: tiesOk, conservationOk: conservationOk,
               shuffleOk: shuffleOk, trusted: trusted },
      _detail: trusted ? { findings: findings, shared: shared, refusals: refusals,
                           held: { roster: heldR.map(function (e) { return e.id; }),
                                   payroll: heldP.map(function (p) { return p.id; }) },
                           roster: keptR.map(function (e) { return [e.id, e.name, e.role, e.hired, e.ended, e.rate, e.acct]; }) }
                         : { findings: [], shared: [], refusals: refusals, held: { roster: [], payroll: [] }, roster: [] }
    };
  }

  function shuffleCsv(text, seed) {
    var lines = String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n")
      .filter(function (l) { return l.trim() !== ""; });
    if (lines.length < 3) return text;
    var head = lines[0], rows = lines.slice(1);
    var s = seed >>> 0;
    function rnd() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }
    for (var i = rows.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var t = rows[i]; rows[i] = rows[j]; rows[j] = t;
    }
    return [head].concat(rows).join("\n");
  }

  var ENGINE = { audit: audit, version: "1.0.0" };
  if (typeof module !== "undefined" && module.exports) module.exports = ENGINE;
  root.ENGINE = ENGINE;
})(typeof window !== "undefined" ? window : globalThis);
