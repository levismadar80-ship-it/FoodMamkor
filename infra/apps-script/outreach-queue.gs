/**
 * Morning outreach email, Sunday–Thursday ~08:45 Israel (MEH-4776).
 * Replaces the Claude scheduled task «בוקר פניות» (workflow rule 49).
 *
 * All top-level names start with OQ_/oq: the files of one Apps Script project
 * share a global scope with the site-sync code.
 *
 * Add it as a file in the Apps Script project of the leads sheet
 * (Extensions → Apps Script), next to the site sync. Reads tab «לידים»;
 * writes nothing. Columns, per the sheet's legend:
 *   A name · K status · L next action · N contacts sent · O last update
 *   AB page stage · AC channel
 *
 * Why it groups instead of listing every due row: column M (next check date)
 * is not moved forward after each touch, so on 22/12/2026 188 of 191 open
 * leads were «due» and the email said nothing. The groups follow the cadence
 * in .claude/skills/mehamakor-daily-outreach/references/sheet.md «רצף המעקב»:
 * first message → one reminder after 3 days → a phone call after 4 more →
 * after 3 contacts with no reply, dormant. Age is counted from O.
 * Big-tool pattern: Pipedrive «rotting» and Close smart views key on days
 * since the last touch per stage, not on a hand-set date; HubSpot's digest
 * shows only what needs action today and sends nothing when it is empty.
 */
var OQ_OPEN_STATUSES = ['פנייה ראשונה', 'בשיחה', 'אישרה'];
var OQ_COL = { name: 0, status: 10, next: 11, sent: 13, updated: 14, stage: 27, channel: 28 };
// Column L as the sheet writes it. A waiting word wins: «לבנות עמוד כשישלח פרטים»
// waits on them. Bare «ספיר» is not enough: «ספיר ענתה» is history.
var OQ_WAITING = /לחכות|מחכים|כשישלח|ממתינ/;
var OQ_OURS = /ספיר (להתקשר|לשוחח|מתקשרת|תתקשר)|להתקשר|לעדכן|לבנות|להוסיף|לאשר לה|לבקש|שיחה/;
var OQ_REMIND_MIN = 3, OQ_CALL_MIN = 4, OQ_STALE_AFTER = 21, OQ_LIST_MAX = 8, OQ_QUIET_AFTER = 4;

var OQ_GROUPS = [
  { key: 'yours', title: 'מחכים לך', hint: 'בשיחה, והצעד הבא אצלך', list: true, all: true },
  { key: 'almost', title: 'כמעט באתר', hint: 'נכנסו לעמוד, חסר להם צעד אחד', list: true },
  { key: 'call', title: 'להתקשר', hint: 'פנייה ותזכורת בלי תשובה. לפי רצף המעקב: שיחה, לא עוד הודעה', list: true },
  { key: 'remind', title: 'תזכורת אחת', hint: 'הודעה אחת בלי תשובה, לפני 3 עד 21 יום, הוותיקים קודם. התזכורת הראשונה מביאה הכי הרבה תשובות', list: true },
  { key: 'dormant', title: 'להעביר לרדום', hint: '3 פניות או יותר בלי תשובה', list: true },
  { key: 'waiting', title: 'מחכים להם', hint: 'בשיחה, הכדור אצל בית העסק', list: false },
  { key: 'stale', title: 'בלי תשובה מעל 3 שבועות', hint: 'פנייה אחת או שתיים, אין טעם בתזכורת עכשיו', list: false },
];

function outreachQueue() {
  var day = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'u'); // 1=Mon … 7=Sun
  if (day === '5' || day === '6') return; // Friday, Saturday: no outreach (Sapir 27/11)
  var me = Session.getEffectiveUser().getEmail();
  try {
    var book = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = book.getSheetByName('לידים');
    if (!sheet) throw new Error('tab «לידים» not found');
    var today = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM-dd');
    var groups = oqGroupLeads(sheet.getDataRange().getValues(), today);
    var total = OQ_GROUPS.reduce(function (n, g) { return n + groups[g.key].length; }, 0);
    if (total === 0) return;
    var rowUrl = book.getUrl() + '#gid=' + sheet.getSheetId() + '&range=A';
    var mail = oqRenderDigest(groups, rowUrl);
    MailApp.sendEmail({ to: me, subject: mail.subject, body: mail.text, htmlBody: mail.html });
  } catch (e) {
    MailApp.sendEmail(me, 'תור הפניות נכשל', String(e && e.stack || e));
  }
}

/** Pure: sheet values (header row first) → { groupKey: [lead] }, each sorted newest first. */
function oqGroupLeads(values, today) {
  var groups = { lastTouch: null };
  OQ_GROUPS.forEach(function (g) { groups[g.key] = []; });
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var updated = oqDayOf(row[OQ_COL.updated]);
    if (updated !== null) {
      var touched = oqDaysBetween(updated, today);
      if (touched >= 0 && (groups.lastTouch === null || touched < groups.lastTouch)) groups.lastTouch = touched;
    }
    var status = String(row[OQ_COL.status] || '').trim();
    if (OQ_OPEN_STATUSES.indexOf(status) === -1) continue;
    var lead = {
      row: r + 1,
      name: String(row[OQ_COL.name] || '').trim(),
      channel: String(row[OQ_COL.channel] || '').trim(),
      next: String(row[OQ_COL.next] || '').trim(),
      sent: parseInt(row[OQ_COL.sent], 10) || 0,
      age: updated === null ? null : oqDaysBetween(updated, today),
    };
    var stage = String(row[OQ_COL.stage] || '').trim();
    var age = lead.age;
    var key;
    if (stage === 'בעלים נכנסו') key = 'almost';
    else if (lead.age === null) key = 'yours'; // no date in O: needs a look, never hidden in a count
    else if (status !== 'פנייה ראשונה') key = !OQ_WAITING.test(lead.next) && OQ_OURS.test(lead.next) ? 'yours' : 'waiting';
    else if (lead.sent >= 3) key = 'dormant';
    else if (age > OQ_STALE_AFTER) key = 'stale';
    else if (lead.sent <= 1 && age >= OQ_REMIND_MIN) key = 'remind';
    else if (lead.sent === 2 && age >= OQ_CALL_MIN) key = 'call';
    else continue; // sent in the last few days: nothing to do yet
    groups[key].push(lead);
  }
  // Oldest first: the lead closest to going cold is the one to act on today.
  OQ_GROUPS.forEach(function (g) {
    groups[g.key].sort(function (a, b) { return (b.age === null ? 1e9 : b.age) - (a.age === null ? 1e9 : a.age); });
  });
  return groups;
}

/** Pure: groups → { subject, text, html }. */
function oqRenderDigest(groups, rowUrl) {
  var counts = OQ_GROUPS.filter(function (g) { return g.list && groups[g.key].length; })
    .map(function (g) { return groups[g.key].length + ' ' + g.title; });
  var subject = 'פניות היום: ' + (counts.length ? counts.join(' · ') : 'אין פעולות');
  var text = [], html = ['<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#222">'];
  // A quiet sheet is the first thing to know: every age below grows from it.
  if (groups.lastTouch !== null && groups.lastTouch >= OQ_QUIET_AFTER) {
    var quiet = 'העדכון האחרון בגיליון היה ' + oqAgo(groups.lastTouch) + '.';
    text.push(quiet);
    html.push('<p style="margin:0 0 8px;font-weight:bold">' + oqEsc(quiet) + '</p>');
  }
  OQ_GROUPS.forEach(function (g) {
    var leads = groups[g.key];
    if (!leads.length) return;
    text.push('', g.title + ' (' + leads.length + ') · ' + g.hint);
    html.push('<h3 style="margin:18px 0 2px;color:#2e6853">' + oqEsc(g.title) + ' (' + leads.length + ')</h3>' +
      '<div style="color:#666;font-size:13px">' + oqEsc(g.hint) + '</div>');
    if (!g.list) return;
    html.push('<ul style="margin:6px 0;padding-inline-start:18px">');
    var max = g.all ? leads.length : OQ_LIST_MAX;
    leads.slice(0, max).forEach(function (l) {
      var meta = [l.channel, l.age === null ? 'אין תאריך עדכון' : oqAgo(l.age)].filter(String).join(' · ');
      var step = oqShorten(l.next, 110);
      text.push('• ' + l.name + ' · ' + meta + (step ? ' · ' + step : '') + ' (שורה ' + l.row + ')');
      html.push('<li style="margin-bottom:6px"><a href="' + rowUrl + l.row + '" style="color:#2e6853;font-weight:bold">' +
        '<bdi>' + oqEsc(l.name) + '</bdi></a> <span style="color:#666">· ' + oqEsc(meta) + '</span>' +
        (step ? '<br><bdi>' + oqEsc(step) + '</bdi>' : '') + '</li>');
    });
    html.push('</ul>');
    if (leads.length > max) {
      text.push('ועוד ' + (leads.length - max) + ' בגיליון');
      html.push('<div style="color:#666;font-size:13px">ועוד ' + (leads.length - max) + ' בגיליון</div>');
    }
  });
  var footer = 'ניסוח ההודעות: בשיחה בפרויקט, לפי הנוסחים המאושרים. הגיל נספר מעמודה O (עדכון אחרון).';
  text.push('', footer);
  html.push('<p style="color:#666;font-size:13px;margin-top:20px">' + oqEsc(footer) + '</p></div>');
  return { subject: subject, text: text.join('\n').trim(), html: html.join('') };
}

function oqAgo(days) {
  if (days <= 0) return 'היום';
  if (days === 1) return 'אתמול';
  if (days === 2) return 'לפני יומיים';
  return 'לפני ' + days + ' ימים';
}

/** Cut at a word boundary so a step never ends mid-word. */
function oqShorten(s, max) {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  var cut = s.slice(0, max);
  var space = cut.lastIndexOf(' ');
  return (space > max * 0.6 ? cut.slice(0, space) : cut) + '…';
}

function oqEsc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function oqDaysBetween(fromYmd, toYmd) {
  return Math.round((Date.parse(toYmd + 'T00:00:00Z') - Date.parse(fromYmd + 'T00:00:00Z')) / 86400000);
}

/** A date cell, or text written dd/MM/yyyy or dd.MM.yy (anything after it, such as a time or a note, is ignored). */
function oqDayOf(cell) {
  if (cell instanceof Date) return Utilities.formatDate(cell, 'Asia/Jerusalem', 'yyyy-MM-dd');
  var m = String(cell || '').trim().match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{2,4})/);
  if (!m) return null;
  var y = m[3].length === 2 ? '20' + m[3] : m[3];
  return y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
}

if (typeof module !== 'undefined') module.exports = { groupLeads: oqGroupLeads, renderDigest: oqRenderDigest, shorten: oqShorten, dayOf: oqDayOf };
