/**
 * Sleigh Run leaderboard — paste into a Google Sheet's Apps Script editor
 * (Extensions → Apps Script), then Deploy → New deployment → Web app,
 * Execute as: Me, Who has access: Anyone.
 * Scores land in a "Scores" tab you can read, sort or tidy by hand.
 */
var LEVELS = 10, MAX_LEVEL = 2200;
var HEAD = ['id', 'name', 'total', 'stars', 'done', 'updated'];

function sheet_() {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName('Scores');
  if (!sh) { sh = ss.insertSheet('Scores'); sh.appendRow(HEAD); sh.setFrozenRows(1); }
  return sh;
}
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  var v = sheet_().getDataRange().getValues(), out = [];
  for (var i = 1; i < v.length; i++) if (v[i][0]) out.push({ id: String(v[i][0]), name: String(v[i][1]), total: +v[i][2] || 0, stars: +v[i][3] || 0, done: +v[i][4] || 0 });
  out.sort(function (a, b) { return b.total - a.total || b.stars - a.stars; });
  return json_(out.slice(0, 200));
}

function doPost(e) {
  var b; try { b = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false }); }
  var id = String(b.id || ''), name = String(b.name || '').replace(/[\u0000-\u001f<>=+@]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
  if (!/^[a-f0-9]{32}$/.test(id) || !name) return json_({ ok: false });
  // Recompute from per-level bests so nobody can post an impossible total.
  var total = 0, stars = 0, done = 0;
  for (var i = 1; i <= LEVELS; i++) {
    var s = Math.max(0, Math.min(MAX_LEVEL, Math.round(+((b.best || {})['l' + i]) || 0)));
    var st = Math.max(0, Math.min(3, Math.round(+((b.st || {})['l' + i]) || 0)));
    if (s > 0) { total += s; done++; }
    stars += st;
  }
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    var sh = sheet_(), v = sh.getDataRange().getValues(), row = -1;
    for (var r = 1; r < v.length; r++) if (String(v[r][0]) === id) { row = r + 1; break; }
    if (row > 0) { // scores never go down
      var prev = v[row - 1];
      if ((+prev[2] || 0) > total) { total = +prev[2]; stars = Math.max(stars, +prev[3] || 0); done = Math.max(done, +prev[4] || 0); }
      sh.getRange(row, 1, 1, 6).setValues([[id, name, total, stars, done, new Date()]]);
    } else sh.appendRow([id, name, total, stars, done, new Date()]);
  } finally { lock.releaseLock(); }
  return json_({ ok: true });
}
