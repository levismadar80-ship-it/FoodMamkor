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
    var today = new Date();
    today.setHours(23, 59, 59, 0);
    var due = [];
    for (var r = 1; r < values.length; r++) {
      var row = values[r];
      var status = String(row[10] || '').trim();   // K
      var next = row[12];                          // M
      if (QUEUE_STATUSES.indexOf(status) === -1 || !(next instanceof Date)) continue;
      if (next <= today) {
        due.push('שורה ' + (r + 1) + ' · ' + row[0] + ' · ' + status + ' · מועד ' +
          Utilities.formatDate(next, 'Asia/Jerusalem', 'dd/MM') + ' · אחרון: ' + String(row[11] || '').slice(0, 80));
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
