/* Reel Estate Media · nightly pipeline status.
   Loaded into a thecontenthub.ca tab by the scheduled "Nightly pipeline status email" job. It reads the Command Centre data
   kept in this browser, asks the inbox what has come in since, and builds the report. It changes nothing in the Command Centre.
   The report carries names, titles, dates and short notes only (no keys, no links).
   window.remPipelineStatusSend()  → has the studio's own backend email the reports to the two studio inboxes (the backend holds
                                     the addresses): one summary of all projects, then one each for Royal LePage Pinnacle,
                                     RE/MAX Skyway and clients outside both (a group with nothing in progress and nothing delivered
                                     this week is skipped). Returns JSON {ok, sent, emails:[{name,inProgress,needsYou}], skipped, failed, inbox}
   window.remPipelineStatus()      → builds it without sending. JSON {ok, parts, chars, inProgress, needsYou, inbox}
   window.remPipelineStatusPart(i) → part i (0-based) of the report text; parts break at line ends, join them with a new line */
(function () {
  var TZ = 'America/Toronto', CHUNK = 900;
  var ms = function (v) { var n = new Date(v).getTime(); return isNaN(n) ? 0 : n; };
  var ymd = function (t) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t)); };
  var nice = function (d) { if (!d) return ''; var x = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T12:00:00Z') : new Date(d); return isNaN(x) ? '' : new Intl.DateTimeFormat('en-US', { timeZone: /^\d{4}-\d{2}-\d{2}$/.test(d) ? 'UTC' : TZ, month: 'short', day: 'numeric' }).format(x); };
  var dayNum = function (s) { return Math.round(new Date(s + 'T12:00:00Z').getTime() / 864e5); };
  var clean = function (s) { return String(s == null ? '' : s).replace(/https?:\/\/\S+/g, '[link]').replace(/[=<>]/g, ' ').replace(/\s+/g, ' ').trim(); };
  var REVIEW = ['Client Review', 'Review 2', 'Review 3'];
  /* which brokerage a client belongs to (same reading as the Command Centre's rate cards): RE/MAX Skyway by company name,
     Royal LePage Pinnacle by partner / internal tier or company name, everyone else is outside both */
  var GROUPS = [['pin', 'Royal LePage Pinnacle'], ['remax', 'RE/MAX Skyway'], ['out', 'Outside both brokerages']];
  var groupOf = function (c) {
    var co = String(c && c.company || '');
    if (/sky\s*-?\s*way/i.test(co)) return 'remax';
    if (c && (c.tier === 'partner' || c.tier === 'internal') || /pinnacle/i.test(co)) return 'pin';
    return 'out';
  };
  /* the comment itself, out of the feedback sheet ("=== FEEDBACK … ===", "From:", "Version 1:", "[file @ 0:29] words", "=== END ===") */
  var saidOf = function (raw) {
    return String(raw || '').split(/\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l && !/^===/.test(l) && !/^From:/i.test(l) && !/^Version\s+\d+\s*:?$/i.test(l) && l.indexOf('\u2713 APPROVED') < 0; })
      .map(function (l) { return clean(l.replace(/^\[[^\]@]*@\s*([\d:.]+)\s*\]\s*/, '$1 ').replace(/^\[[^\]]*\]\s*/, '')); }).filter(Boolean).join(' / ');
  };

  function build(rows, only) {
    var db = JSON.parse(localStorage.getItem('rem_pipeline_v1') || 'null');
    if (!db || !db.deliverables) return null;
    var today = ymd(Date.now()), tn = dayNum(today);
    var ago = function (d) { if (!d) return ''; var k = tn - dayNum(/^\d{4}-\d{2}-\d{2}$/.test(d) ? d : ymd(d)); return k <= 0 ? 'today' : k === 1 ? 'yesterday' : k + ' days ago'; };
    var orders = {}, clients = {};
    (db.orders || []).forEach(function (o) { orders[o.id] = o; });
    (db.clients || []).forEach(function (c) { clients[c.id] = c; });
    // what the inbox holds that the Command Centre has not picked up yet
    var latest = {};
    (rows || []).forEach(function (r) { if (r && r.kind === 'feedback' && r.ref) latest[r.ref] = r; });
    var out = function (d) { return REVIEW.indexOf(d.status) > -1 || ['Shot', 'Editing', 'Changes', 'Changes 2'].indexOf(d.status) > -1 && !!d.reviewUrl && (d.reviewVersions || []).length > 0; };
    var after = function (d, t) { return d.stAt ? ms(t) > ms(d.stAt) : !(d.reviewDate && ms(t) < ms(d.reviewDate + 'T00:00')); };
    var buckets = { approved: [], changes: [], review: [], editing: [], shot: [], scheduled: [], booked: [], done: [] };
    var total = 0, delivered = 0, split = { pin: 0, remax: 0, out: 0 };
    db.deliverables.forEach(function (d) {
      var o = orders[d.orderId] || {}, c = clients[o.clientId] || {};
      var grp = groupOf(c);
      if (d.status !== 'Delivered') split[grp]++;
      if (only && grp !== only) return;
      var who = clean(c.name) || 'Client', proj = clean(o.project) || clean(d.group);
      var first = who.split(' ')[0].toLowerCase();
      var head = proj && proj.toLowerCase().indexOf(first) > -1 ? proj : who + (proj ? ' · ' + proj : '');
      var title = clean((d.brief && d.brief.topic) || d.name) || 'Piece';
      var it = { head: head, title: title, note: '' };
      if (d.status === 'Delivered') {
        delivered++;
        var dd = d.deliveredDate || (d.stAt ? ymd(d.stAt) : '');
        if (dd && tn - dayNum(dd) <= 6 && tn - dayNum(dd) >= 0) { it.note = 'delivered ' + ago(dd); it.sort = -dayNum(dd); buckets.done.push(it); }
        return;
      }
      total++;
      var fb = latest[d.id], isAp = false, isCm = false;
      if (fb && out(d) && after(d, fb.ts)) {
        var body = String(fb.body || '');
        if (body.indexOf('✓ APPROVED') > -1) isAp = !(d.approved && ms(d.approved.ts) >= ms(fb.ts));
        else isCm = !(d.changeReq && String(d.changeReq.ts || '') >= String(fb.ts || '')) && !(body.length < 220 && /\b(all good|looks? (great|good|perfect)|love (it|them)|perfect|approved?|no changes|good to go|send (the )?finals?)\b/i.test(body));
      }
      if (isCm) { it.note = 'new comment ' + ago(fb.ts) + ', not yet on the card'; buckets.changes.push(it); return; }
      if (isAp || d.approved) { var at = isAp ? fb.ts : d.approved.ts; it.note = 'approved ' + ago(at) + (isAp ? ', moves to Delivered when the Command Centre is next open' : d.dlvFolder || String(d.linkHQ || '').trim() ? '' : ', no full-quality file on it yet'); buckets.approved.push(it); return; }
      if (/^Changes/.test(d.status)) { var cr = d.changeReq || {}; var said = saidOf(cr.t); it.note = (cr.ts ? 'asked ' + ago(cr.ts) : 'changes') + (said ? ': "' + said.slice(0, 110) + (said.length > 110 ? '…' : '') + '"' : ''); buckets.changes.push(it); return; }
      if (REVIEW.indexOf(d.status) > -1) { var sent = d.stAt || d.reviewDate; it.note = (d.status === 'Client Review' ? '' : d.status.toLowerCase().replace('review', 'round') + ', ') + (sent ? 'sent ' + ago(sent) : 'sent'); it.sort = sent ? ms(/^\d{4}/.test(sent) && sent.length === 10 ? sent + 'T12:00:00Z' : sent) : 0; buckets.review.push(it); return; }
      if (d.status === 'Editing') { it.note = (d.stAt ? 'editing since ' + nice(d.stAt) : 'editing') + (d.reviewUrl ? ', review link out' : ''); buckets.editing.push(it); return; }
      if (d.status === 'Shot') { it.note = d.shootDate ? 'shot ' + nice(d.shootDate) + ', ' + ago(d.shootDate) : 'shot'; it.sort = d.shootDate ? dayNum(d.shootDate) : 0; buckets.shot.push(it); return; }
      if (d.status === 'Scheduled') { it.note = d.shootDate ? 'shoot ' + nice(d.shootDate) + (d.shootTime ? ' at ' + clean(d.shootTime) : '') + (dayNum(d.shootDate) < tn ? ' (date has passed)' : '') : 'no date'; it.sort = d.shootDate ? dayNum(d.shootDate) : 9e9; buckets.scheduled.push(it); return; }
      buckets.booked.push(it);
    });
    // one row per project and note inside a section; "Reel 2 of 10, Reel 3 of 10" reads "Reels 2, 3 of 10"
    var rowsOf = function (items, countOnly) {
      var by = {}, order = [], res = [];
      items.slice().sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); }).forEach(function (it) { if (!by[it.head]) { by[it.head] = []; order.push(it.head); } by[it.head].push(it); });
      order.forEach(function (h) {
        var g = by[h];
        if (countOnly) { res.push({ head: h, names: g.length + (g.length === 1 ? ' piece' : ' pieces'), note: '' }); return; }
        var byNote = {}, nOrder = [];
        g.forEach(function (it) { if (!byNote[it.note]) { byNote[it.note] = []; nOrder.push(it.note); } byNote[it.note].push(it); });
        nOrder.forEach(function (note) {
          var k = byNote[note], reels = k.map(function (it) { return it.title.match(/^Reel\s+#?(\d+)\s+of\s+(\d+)$/i); });
          var names = k.length > 1 && reels.every(function (m) { return m && m[2] === reels[0][2]; })
            ? 'Reels ' + reels.map(function (m) { return +m[1]; }).sort(function (x, y) { return x - y; }).join(', ') + ' of ' + reels[0][2]
            : k.map(function (it) { return it.title; }).join('; ');
          res.push({ head: h, names: names, note: note });
        });
      });
      return res;
    };
    var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;'); };
    var SECS = [['APPROVED, NOT YET DELIVERED', 'approved', 0, '#b45309'], ['CHANGES REQUESTED', 'changes', 0, '#b91c1c'], ['WITH THE CLIENT FOR REVIEW', 'review', 0, '#1d4ed8'], ['IN EDITING', 'editing', 0, '#444'],
      ['SHOT, WAITING TO BE EDITED', 'shot', 0, '#444'], ['SCHEDULED TO SHOOT', 'scheduled', 0, '#444'], ['STILL TO SCHEDULE', 'booked', 1, '#444'], ['DELIVERED IN THE LAST 7 DAYS', 'done', 0, '#15803d']];
    var secText = '', secHtml = '';
    SECS.forEach(function (s) {
      var items = buckets[s[1]]; if (!items.length) return;
      var rs = rowsOf(items, !!s[2]);
      secText += '\n' + s[0] + ' (' + items.length + ')\n' + rs.map(function (r) { return '  • ' + r.head + ': ' + r.names + (r.note ? ' (' + r.note + ')' : ''); }).join('\n') + '\n';
      secHtml += '<div style="font-size:12px;font-weight:700;letter-spacing:.06em;color:' + s[3] + ';border-bottom:1px solid #e3e3e3;padding-bottom:5px;margin:24px 0 10px">' + s[0] + ' · ' + items.length + '</div>' +
        rs.map(function (r, i) { var first = !i || rs[i - 1].head !== r.head; return '<div style="margin:' + (first && i ? '10px' : '0') + ' 0 2px">' + (first ? '<div style="font-weight:600">' + esc(r.head) + '</div>' : '') + '<div>' + esc(r.names) + (r.note ? ' <span style="color:#777">· ' + esc(r.note) + '</span>' : '') + '</div></div>'; }).join('');
    });
    var projects = {}; ['approved', 'changes', 'review', 'editing', 'shot', 'scheduled', 'booked'].forEach(function (k) { buckets[k].forEach(function (it) { projects[it.head] = 1; }); });
    var needs = buckets.approved.length + buckets.changes.length;
    var stamp = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date());
    var dayOnly = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
    var gname = ''; GROUPS.forEach(function (g) { if (g[0] === only) gname = g[1]; });
    var lead = total + (total === 1 ? ' piece' : ' pieces') + ' in progress across ' + Object.keys(projects).length + (Object.keys(projects).length === 1 ? ' project. ' : ' projects. ') + (needs ? needs + (needs === 1 ? ' needs you.' : ' need you.') : 'Nothing is waiting on you.');
    var splitLine = only ? '' : GROUPS.map(function (g) { return g[1] + ' ' + split[g[0]]; }).join(' · ');
    var foot = delivered + ' delivered in total.' + (rows ? '' : ' The inbox could not be read, so an approval or comment from the last few hours may be missing.');
    var text = 'PIPELINE STATUS · ' + (gname ? gname.toUpperCase() + ' · ' : '') + stamp + '\n' + lead + '\n' + (splitLine ? splitLine + '\n' : '') + secText + '\n' + foot;
    var html = '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif;max-width:640px;margin:0 auto;padding:8px 4px;color:#1a1a1a;font-size:15px;line-height:1.45">' +
      '<div style="font-size:12px;letter-spacing:.1em;color:#888">PIPELINE STATUS' + (gname ? ' · ' + esc(gname.toUpperCase()) : ' · ALL PROJECTS') + '</div><div style="font-size:22px;font-weight:700;margin:2px 0 6px">' + esc(dayOnly) + '</div>' +
      '<div style="color:#444">' + esc(lead) + '</div>' + (splitLine ? '<div style="color:#777;font-size:13px;margin-top:4px">' + esc(splitLine) + '</div>' : '') + secHtml +
      '<div style="color:#777;font-size:13px;border-top:1px solid #e3e3e3;margin-top:24px;padding-top:10px">' + esc(foot) + ' Read from the Command Centre at ' + esc(stamp.split(', ').pop()) + '.</div></div>';
    var subject = 'Pipeline status' + (gname ? ' · ' + gname : '') + ', ' + stamp.split(', ').slice(0, 2).join(' ') + ': ' + total + ' in progress' + (needs ? ', ' + needs + (needs === 1 ? ' needs you' : ' need you') : '');
    return { text: text, html: html, subject: subject, inProgress: total, needsYou: needs, recent: buckets.done.length, name: gname || 'All projects' };
  }

  async function readRows(st) {
    if (!st.inboxUrl || !st.inboxToken) return null;
    try { var j = await (await fetch(st.inboxUrl + '?token=' + encodeURIComponent(st.inboxToken))).json(); return j && j.ok ? (j.rows || []) : null; } catch (e) { return null; }
  }

  /* Sends the summary of everything, then one email per brokerage group that has anything in progress or delivered this week.
     opt.groupsOnly = true leaves the all-projects summary out. */
  window.remPipelineStatusSend = async function (opt) {
    try {
      opt = opt || {};
      var db = JSON.parse(localStorage.getItem('rem_pipeline_v1') || 'null');
      if (!db || !db.deliverables) return JSON.stringify({ ok: false, why: 'no Command Centre data in this browser' });
      var st = db.settings || {};
      if (!st.inboxUrl || !st.inboxToken) return JSON.stringify({ ok: false, why: 'the inbox is not set up in this browser' });
      if (window.__rpsSentAt && Date.now() - window.__rpsSentAt < 600000) return JSON.stringify({ ok: false, why: 'already sent from this tab a few minutes ago' });
      var rows = await readRows(st);
      var list = (opt.groupsOnly ? [] : [build(rows)]).concat(GROUPS.map(function (g) { return build(rows, g[0]); }));
      var emails = [], skipped = [], failed = [];
      window.__rpsSentAt = Date.now();
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        if (r.name !== 'All projects' && !r.inProgress && !r.recent) { skipped.push(r.name); continue; }
        try {
          var j = await (await fetch(st.inboxUrl, { method: 'POST', body: JSON.stringify({ kind: 'statusmail', token: st.inboxToken, subject: r.subject, body: r.text, html: r.html }) })).json();
          if (j && j.ok) emails.push({ name: r.name, inProgress: r.inProgress, needsYou: r.needsYou }); else failed.push(r.name + ': ' + String(j && j.error || 'no answer').slice(0, 80));
        } catch (e) { failed.push(r.name + ': ' + String(e && e.message || e).slice(0, 80)); }
      }
      return JSON.stringify({ ok: !failed.length && emails.length > 0, sent: emails.length, emails: emails, skipped: skipped, failed: failed, inbox: rows ? 'read' : 'not read' });
    } catch (e) { return JSON.stringify({ ok: false, why: String(e && e.message || e).slice(0, 120) }); }
  };

  window.remPipelineStatus = async function () {
    try {
      var db = JSON.parse(localStorage.getItem('rem_pipeline_v1') || 'null');
      if (!db || !db.deliverables) return JSON.stringify({ ok: false, why: 'no Command Centre data in this browser' });
      var rows = await readRows(db.settings || {});
      var r = build(rows);
      var parts = [], cur = '';
      r.text.split('\n').forEach(function (ln) { if (cur && (cur + '\n' + ln).length > CHUNK) { parts.push(cur); cur = ln; } else cur = cur ? cur + '\n' + ln : ln; });
      if (cur) parts.push(cur);
      window.__rps = parts;
      return JSON.stringify({ ok: true, parts: parts.length, chars: r.text.length, inProgress: r.inProgress, needsYou: r.needsYou, inbox: rows ? 'read' : 'not read' });
    } catch (e) { return JSON.stringify({ ok: false, why: String(e && e.message || e).slice(0, 120) }); }
  };
  window.remPipelineStatusPart = function (i) { return String((window.__rps || [])[i] || ''); };
})();
