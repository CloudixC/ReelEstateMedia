/* Reel Estate Media · nightly pipeline status.
   Read-only. Loaded into a thecontenthub.ca tab by the scheduled "Nightly pipeline status email" job; it reads the Command
   Centre data kept in this browser, asks the inbox what has come in since, and builds a plain-text report.
   It changes nothing, sends nothing, and its output carries names, titles, dates and short notes only (no keys, no links).
   window.remPipelineStatus()      → JSON {ok, parts, chars, inProgress, needsYou, asOf, inbox}
   window.remPipelineStatusPart(i) → part i (0-based) of the report text; parts break at line ends, join them with a new line */
(function () {
  var TZ = 'America/Toronto', CHUNK = 900;
  var ms = function (v) { var n = new Date(v).getTime(); return isNaN(n) ? 0 : n; };
  var ymd = function (t) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t)); };
  var nice = function (d) { if (!d) return ''; var x = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T12:00:00Z') : new Date(d); return isNaN(x) ? '' : new Intl.DateTimeFormat('en-US', { timeZone: /^\d{4}-\d{2}-\d{2}$/.test(d) ? 'UTC' : TZ, month: 'short', day: 'numeric' }).format(x); };
  var dayNum = function (s) { return Math.round(new Date(s + 'T12:00:00Z').getTime() / 864e5); };
  var clean = function (s) { return String(s == null ? '' : s).replace(/https?:\/\/\S+/g, '[link]').replace(/[=<>]/g, ' ').replace(/\s+/g, ' ').trim(); };
  var REVIEW = ['Client Review', 'Review 2', 'Review 3'];
  /* the comment itself, out of the feedback sheet ("=== FEEDBACK … ===", "From:", "Version 1:", "[file @ 0:29] words", "=== END ===") */
  var saidOf = function (raw) {
    return String(raw || '').split(/\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l && !/^===/.test(l) && !/^From:/i.test(l) && !/^Version\s+\d+\s*:?$/i.test(l) && l.indexOf('\u2713 APPROVED') < 0; })
      .map(function (l) { return clean(l.replace(/^\[[^\]@]*@\s*([\d:.]+)\s*\]\s*/, '$1 ').replace(/^\[[^\]]*\]\s*/, '')); }).filter(Boolean).join(' / ');
  };

  function build(rows) {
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
    var total = 0, delivered = 0;
    db.deliverables.forEach(function (d) {
      var o = orders[d.orderId] || {}, c = clients[o.clientId] || {};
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
    // one line per project inside a section; "Reel 2 of 10, Reel 3 of 10" reads "Reels 2, 3 of 10"
    var lines = function (items, countOnly) {
      var by = {}, order = [];
      items.slice().sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); }).forEach(function (it) { if (!by[it.head]) { by[it.head] = []; order.push(it.head); } by[it.head].push(it); });
      return order.map(function (h) {
        var g = by[h];
        if (countOnly) return '  • ' + h + ': ' + g.length + (g.length === 1 ? ' piece' : ' pieces');
        var byNote = {}, nOrder = [];
        g.forEach(function (it) { if (!byNote[it.note]) { byNote[it.note] = []; nOrder.push(it.note); } byNote[it.note].push(it); });
        return nOrder.map(function (note) {
          var k = byNote[note], reels = k.map(function (it) { return it.title.match(/^Reel\s+#?(\d+)\s+of\s+(\d+)$/i); });
          var names = k.length > 1 && reels.every(function (m) { return m && m[2] === reels[0][2]; })
            ? 'Reels ' + reels.map(function (m) { return +m[1]; }).sort(function (x, y) { return x - y; }).join(', ') + ' of ' + reels[0][2]
            : k.map(function (it) { return it.title; }).join('; ');
          return '  • ' + h + ': ' + names + (note ? ' (' + note + ')' : '');
        }).join('\n');
      }).join('\n');
    };
    var sec = function (title, items, countOnly) { return items.length ? '\n' + title + ' (' + items.length + ')\n' + lines(items, countOnly) + '\n' : ''; };
    var projects = {}; ['approved', 'changes', 'review', 'editing', 'shot', 'scheduled', 'booked'].forEach(function (k) { buckets[k].forEach(function (it) { projects[it.head] = 1; }); });
    var needs = buckets.approved.length + buckets.changes.length;
    var stamp = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date());
    var text = 'PIPELINE STATUS · ' + stamp + '\n' +
      total + ' pieces in progress across ' + Object.keys(projects).length + ' projects. ' + (needs ? needs + (needs === 1 ? ' needs you.' : ' need you.') : 'Nothing is waiting on you.') + '\n' +
      sec('APPROVED, NOT YET DELIVERED', buckets.approved) +
      sec('CHANGES REQUESTED', buckets.changes) +
      sec('WITH THE CLIENT FOR REVIEW', buckets.review) +
      sec('IN EDITING', buckets.editing) +
      sec('SHOT, WAITING TO BE EDITED', buckets.shot) +
      sec('SCHEDULED TO SHOOT', buckets.scheduled) +
      sec('STILL TO SCHEDULE', buckets.booked, true) +
      sec('DELIVERED IN THE LAST 7 DAYS', buckets.done) +
      '\n' + delivered + ' delivered in total.' + (rows ? '' : '\nThe inbox could not be read, so an approval or comment from the last few hours may be missing.');
    return { text: text, inProgress: total, needsYou: needs };
  }

  window.remPipelineStatus = async function () {
    try {
      var db = JSON.parse(localStorage.getItem('rem_pipeline_v1') || 'null');
      if (!db || !db.deliverables) return JSON.stringify({ ok: false, why: 'no Command Centre data in this browser' });
      var rows = null, st = db.settings || {};
      if (st.inboxUrl && st.inboxToken) {
        try { var j = await (await fetch(st.inboxUrl + '?token=' + encodeURIComponent(st.inboxToken))).json(); if (j && j.ok) rows = j.rows || []; } catch (e) {}
      }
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
