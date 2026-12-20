/**
 * Morning outreach queue, Sunday–Thursday 08:45 Israel, as one email.
 * Replaces the Claude scheduled task «בוקר פניות» (workflow rule 49).
 *
 * Add it as another file in the Apps Script project of the leads sheet
 * (Extensions → Apps Script), next to the existing site sync. Reads tab
 * «לידים» only; writes nothing. Columns, per the sheet's legend:
 *   A name · K status (8 fixed values) · L what was sent last · M next check date
 * Lists every row whose status is waiting on us and whose next check date is
 * today or earlier. Sends nothing when the list is empty.
 */
var QUEUE_STATUSES = ['פנייה ראשונה', 'בשיחה', 'אישרה'];

function outreachQueue() {
  var day = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'u'); // 1=Mon … 7=Sun
  if (day === '5' || day === '6') return; // Friday, Saturday: no outreach (Sapir 27/11)
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('לידים');
    if (!sheet) throw new Error('tab «לידים» not found');
    var values = sheet.getDataRange().getValues();
    // Compare Israel calendar days as yyyy-MM-dd, whatever the project's
    // time zone is.
    var today = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM-dd');
    var due = [];
    for (var r = 1; r < values.length; r++) {
      var row = values[r];
      var status = String(row[10] || '').trim();   // K
      if (QUEUE_STATUSES.indexOf(status) === -1) continue;
      var next = dayOf(row[12]);                   // M
      if (next === null) {
        due.push('שורה ' + (r + 1) + ' · ' + row[0] + ' · ' + status + ' · אין מועד בעמודה M');
        continue;
      }
      if (next <= today) {
        due.push('שורה ' + (r + 1) + ' · ' + row[0] + ' · ' + status + ' · מועד ' +
          next.slice(8, 10) + '/' + next.slice(5, 7) + ' · אחרון: ' + String(row[11] || '').slice(0, 80));
      }
    }
    if (due.length === 0) return;
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(),
      'תור פניות להיום: ' + due.length + ' בתי עסק',
      due.join('\n') + '\n\nניסוח ההודעות: בשיחה בפרויקט, לפי הנוסחים המאושרים.');
  } catch (e) {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'תור הפניות נכשל', String(e));
  }
}

/** Column M as yyyy-MM-dd: a date cell, or text written dd/MM/yyyy or dd.MM.yy. */
function dayOf(cell) {
  if (cell instanceof Date) return Utilities.formatDate(cell, 'Asia/Jerusalem', 'yyyy-MM-dd');
  var m = String(cell || '').trim().match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{2,4})$/);
  if (!m) return null;
  var y = m[3].length === 2 ? '20' + m[3] : m[3];
  return y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
}
