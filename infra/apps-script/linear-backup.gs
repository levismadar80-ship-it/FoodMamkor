/**
 * Linear backup to Google Drive, twice a week (Tue + Sat night).
 * Replaces the Claude scheduled task «גיבוי כרטיסי Linear לדרייב» (workflow rule 49).
 *
 * Script properties (Project settings → Script properties), never in the repo:
 *   LINEAR_API_KEY   a personal Linear API key (read access is enough)
 *   DRIVE_FOLDER_ID  the Drive folder «כרטיסים לפי MEH»
 *
 * Writes one CSV of every issue of team Mehamakor updated in the last 5 days
 * (all states, archived included). Emails the owner only when it fails.
 * Safe to run twice: a second file of the same day is just a newer copy.
 */
function backupLinear() {
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty('LINEAR_API_KEY');
  const folderId = props.getProperty('DRIVE_FOLDER_ID');
  try {
    if (!key || !folderId) throw new Error('LINEAR_API_KEY or DRIVE_FOLDER_ID is not set');
    const since = new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString();
    const rows = [['ID', 'Title', 'Status', 'Labels', 'Priority', 'Created', 'Completed', 'Canceled', 'URL', 'Description']];
    let after = null;
    do {
      const q = `query($after:String,$since:DateTimeOrDuration){issues(first:100,after:$after,includeArchived:true,
        filter:{team:{name:{eq:"Mehamakor"}},updatedAt:{gte:$since}}){pageInfo{hasNextPage endCursor}
        nodes{identifier title state{name} labels{nodes{name}} priorityLabel createdAt completedAt canceledAt url description}}}`;
      const res = UrlFetchApp.fetch('https://api.linear.app/graphql', {
        method: 'post', contentType: 'application/json', headers: { Authorization: key },
        payload: JSON.stringify({ query: q, variables: { after: after, since: since } }), muteHttpExceptions: true,
      });
      const code = res.getResponseCode();
      if (code !== 200) throw new Error('Linear HTTP ' + code + ': ' + res.getContentText().slice(0, 300));
      const body = JSON.parse(res.getContentText());
      if (body.errors) throw new Error(JSON.stringify(body.errors).slice(0, 500));
      if (!body.data || !body.data.issues) throw new Error('Linear answered with no issues field');
      const page = body.data.issues;
      page.nodes.forEach(function (i) {
        rows.push([i.identifier, i.title, i.state.name, i.labels.nodes.map(function (l) { return l.name; }).join(', '),
          i.priorityLabel, i.createdAt, i.completedAt || '', i.canceledAt || '', i.url, (i.description || '').slice(0, 500)]);
      });
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);
    // The team changes cards every day, so 5 days with none means a wrong
    // filter or a key that sees nothing, not a quiet week: say so.
    if (rows.length === 1) throw new Error('0 cards updated in 5 days: check the team name and the key');
    const csv = '﻿' + rows.map(function (r) {
      return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\n');
    const day = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM-dd');
    DriveApp.getFolderById(folderId).createFile('Linear backup ' + day + ' (' + (rows.length - 1) + ' כרטיסים).csv', csv, MimeType.CSV);
  } catch (e) {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'גיבוי Linear נכשל', String(e));
  }
}
