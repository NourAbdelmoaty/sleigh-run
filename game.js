(function () {
  'use strict';
  var C = window.Core, W = C.W, H = C.H, LV = C.LEVELS;
  var $ = function (id) { return document.getElementById(id); };
  var NAVY = '#00245D', RED = '#CD0E2C', GOLD = '#F2C14E';

  /* ---------- player state ---------- */
  var KEY = 'rlb-sleigh-run-v1';
  var me = { name: '', best: {}, st: {} };
  function loadLocal() { try { var j = JSON.parse(localStorage.getItem(KEY) || 'null'); if (j && typeof j === 'object') { me.name = String(j.name || ''); me.best = j.best || {}; me.st = j.st || {}; } } catch (e) {} }
  function saveLocal() { try { localStorage.setItem(KEY, JSON.stringify(me)); } catch (e) {} }
  function totals(p) {
    var t = 0, s = 0, d = 0;
    for (var i = 1; i <= LV.length; i++) { if (p.best && p.best['l' + i] > 0) { t += +p.best['l' + i] || 0; d++; } s += +(p.st && p.st['l' + i]) || 0; }
    return { total: t, stars: s, done: d };
  }
  var TITLES = [[0, 'Trainee Elf'], [5, 'Wrapping Assistant'], [10, 'Reindeer Wrangler'], [16, 'Sleigh Mechanic'], [22, 'Chief Elf'], [27, 'Santa’s Right Hand'], [30, 'Legend of the North Pole']];
  function titleFor(stars) { var t = TITLES[0][1]; TITLES.forEach(function (x) { if (stars >= x[0]) t = x[1]; }); return t; }

  /* ---------- cloud leaderboard ---------- */
  var db = null, uid = null, cloudWrite = false, rows = null, boardState = 'local', saving = false, dirty = false;
  function initCloud(tries) {
    if (!window.claude || !window.claude.use) { if (tries > 0) setTimeout(function () { initCloud(tries - 1); }, 500); else initRest(); return; }
    Promise.all([window.claude.use('db'), window.claude.use('user')]).then(function (r) {
      db = r[0]; var user = r[1];
      if (!db) return;
      boardState = 'loading'; renderBoard();
      var timer = setTimeout(function () { if (boardState === 'loading') { boardState = 'slow'; renderBoard(); } }, 10000);
      db.collection('scores').orderBy('total', 'desc').limit(200).onSnapshot(function (snap) {
        clearTimeout(timer);
        rows = snap.docs.map(function (d) { var x = d.data() || {}; return { id: d.id, name: String(x.name || 'Mystery Elf').slice(0, 20), total: +x.total || 0, stars: +x.stars || 0, done: +x.done || 0 }; });
        boardState = 'live'; renderBoard();
      }, function () { clearTimeout(timer); boardState = 'local'; rows = null; renderBoard(); });
      return user ? user.id() : null;
    }).then(function (id) {
      if (!db || !id) return;
      uid = id; cloudWrite = true;
      return db.doc('scores/' + uid).get().then(function (snap) {
        if (snap.exists) {
          var x = snap.data() || {}, changed = false;
          for (var i = 1; i <= LV.length; i++) {
            var k = 'l' + i, b = +(x.best && x.best[k]) || 0, s = +(x.st && x.st[k]) || 0;
            if (b > (me.best[k] || 0)) me.best[k] = b; else if ((me.best[k] || 0) > b) changed = true;
            if (s > (me.st[k] || 0)) me.st[k] = s; else if ((me.st[k] || 0) > s) changed = true;
          }
          if (!me.name && x.name) { me.name = String(x.name).slice(0, 20); }
          saveLocal(); if (changed) pushScore();
          if (me.name && $('login').classList.contains('on')) show('menu');
          renderMenu();
        } else if (me.name && totals(me).done) pushScore();
      });
    }).catch(function () {});
  }
  /* ---------- self-hosted leaderboard (REST: GET/POST api/scores) ---------- */
  var rest = false;
  // Set in config.js (e.g. a Google Apps Script web-app URL); falls back to an api/scores endpoint on the same site.
  function scoresUrl() { return (typeof window.SLEIGH_SCORES_URL === 'string' && window.SLEIGH_SCORES_URL.trim()) || 'api/scores'; }
  // On the self-hosted leaderboard a player IS their name: the same name on any device or browser
  // picks up the same progress. "Nour A" and "nour a" are the same player.
  function nameId(n) {
    n = String(n || '').trim().toLowerCase();
    var s = n.normalize ? n.normalize('NFKD').replace(/[\u0300-\u036f]/g, '') : n;
    s = s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    if (s) return s;
    if (!n) return null;
    // names with no Latin letters (e.g. Arabic): use the hex of the UTF-8 bytes
    return 'u' + Array.from(new TextEncoder().encode(n)).map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('').slice(0, 78);
  }
  function parseProgress(p) {
    if (typeof p === 'string') {
      var t = p.indexOf('<') >= 0 ? (new DOMParser().parseFromString(p, 'text/html').body.textContent || '') : p;
      try { p = JSON.parse(t.trim() || 'null'); } catch (e) { p = null; }
    }
    return p && typeof p === 'object' ? { best: p.best || {}, st: p.st || {} } : null;
  }
  function isMine(r) { return !!uid && (r.id === uid || nameId(r.name) === uid); }
  function myRow() {
    if (!rows || !uid) return null;
    var best = null;
    rows.forEach(function (r) { if (isMine(r) && (!best || r.total > best.total || (r.total === best.total && r.progress && !best.progress))) best = r; });
    return best;
  }
  // Take the best of this device and the saved record, level by level.
  function mergeRemote() {
    var r = myRow(), changed = false;
    if (!r) return false;
    var p = r.progress, has = p && Object.keys(p.best).length;
    if (!has && r.done > 0 && r.total > 0) {
      var n = Math.min(LV.length, r.done), per = Math.round(r.total / n), sp = Math.min(3, Math.max(1, Math.round(r.stars / n)));
      p = { best: {}, st: {} };
      for (var j = 1; j <= n; j++) { p.best['l' + j] = per; p.st['l' + j] = sp; }
    }
    if (!p) return false;
    r = { progress: p };
    for (var i = 1; i <= LV.length; i++) {
      var k = 'l' + i, b = +r.progress.best[k] || 0, s = Math.min(3, +r.progress.st[k] || 0);
      if (b > (me.best[k] || 0)) { me.best[k] = b; changed = true; }
      if (s > (me.st[k] || 0)) { me.st[k] = s; changed = true; }
    }
    if (changed) { saveLocal(); if ($('menu').classList.contains('on')) renderMenu(); }
    return changed;
  }
  function localAhead() {
    var r = myRow();
    if (!r) return !!me.name;
    if (!r.progress || !Object.keys(r.progress.best).length || r.id !== uid) return totals(me).done > 0 || r.id !== uid;
    for (var i = 1; i <= LV.length; i++) {
      var k = 'l' + i;
      if ((me.best[k] || 0) > (+r.progress.best[k] || 0) || (me.st[k] || 0) > (+r.progress.st[k] || 0)) return true;
    }
    return false;
  }
  var lastRaw = '';
  function showDebug() {
    if (location.hash !== '#debug') return;
    var d = $('dbg'); if (!d) { d = document.createElement('pre'); d.id = 'dbg'; d.style.cssText = 'white-space:pre-wrap;word-break:break-all;font-size:11px;background:#000a;padding:8px;border-radius:8px;max-height:40vh;overflow:auto'; $('board').appendChild(d); }
    d.textContent = 'Scores URL set: ' + !!(window.SLEIGH_SCORES_URL || '').trim() + ' | Save URL set: ' + !!(window.SLEIGH_SAVE_URL || '').trim() + ' | my id: ' + uid + ' | matched row: ' + JSON.stringify(myRow()) + '\n\n' + lastRaw.slice(0, 3000);
  }
  function asList(x) {
    for (var i = 0; i < 3 && x && !Array.isArray(x); i++) {
      if (typeof x === 'string') { try { x = JSON.parse(x); } catch (e) { return []; } }
      else x = x.value || x.body || x.items || x.rows || null;
    }
    return Array.isArray(x) ? x : [];
  }
  function restLoad() {
    return fetch(scoresUrl(), { cache: 'no-store', redirect: 'follow' }).then(function (r) {
      return r.text().then(function (t) { lastRaw = 'HTTP ' + r.status + '\n' + t; showDebug(); if (!r.ok) throw r; return JSON.parse(t); });
    }, function (e) { lastRaw = 'Request failed: ' + e; showDebug(); throw e; }).then(function (list) {
      rows = asList(list).map(function (x) {
        function f(a, b) { return x[a] != null && x[a] !== '' ? x[a] : x[b]; }
        return { id: String(f('id', 'Title') || '').trim().toLowerCase(), name: String(f('name', 'PlayerName') || 'Mystery Elf').slice(0, 20),
          total: +f('total', 'Total') || 0, stars: +f('stars', 'Stars') || 0, done: +f('done', 'Done') || 0, progress: parseProgress(f('progress', 'Progress')) };
      }).filter(function (r) { return r.id; });
      boardState = 'live'; mergeRemote(); renderBoard(); showDebug();
    });
  }
  // Load the saved record for the current name, then save only if this device has something newer.
  function syncMe() {
    if (!rest) return;
    uid = nameId(me.name);
    restLoad().catch(function () {}).then(function () {
      var r = myRow(); if (r && r.name && r.name !== me.name) { me.name = r.name; saveLocal(); renderMenu(); } // keep the saved spelling
      if (me.name && localAhead()) pushScore();
    });
  }
  function initRest() {
    uid = nameId(me.name);
    rest = true; cloudWrite = true;
    boardState = 'loading'; renderBoard();
    restLoad().then(function () {
      uid = nameId(me.name);
      var r = myRow(); if (r && r.name && r.name !== me.name) { me.name = r.name; saveLocal(); }
      mergeRemote(); renderMenu();
      if (me.name && localAhead()) pushScore();
      setInterval(function () { if (!document.hidden && !saving) restLoad().catch(function () {}); }, 20000);
    }).catch(function () { rest = false; cloudWrite = false; boardState = 'local'; rows = null; renderBoard(); });
  }

  function pushScore() {
    if (rest) {
      uid = nameId(me.name);
      if (!me.name || !uid) return;
      if (saving) { dirty = true; return; }
      saving = true; dirty = false;
      var t0 = totals(me);
      var save = (typeof window.SLEIGH_SAVE_URL === 'string' && window.SLEIGH_SAVE_URL.trim()) || '';
      var req = save
        // Microsoft / Power Automate: save is a plain GET with the score in the query string (no CORS preflight).
        ? fetch(save + (save.indexOf('?') < 0 ? '?' : '&') + ['id=' + encodeURIComponent(uid), 'name=' + encodeURIComponent(me.name), 'total=' + t0.total, 'stars=' + t0.stars, 'done=' + t0.done, 'progress=' + encodeURIComponent(JSON.stringify({ best: me.best, st: me.st }))].join('&'), { cache: 'no-store' })
        : fetch(scoresUrl(), { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ id: uid, name: me.name, total: t0.total, stars: t0.stars, done: t0.done, best: me.best, st: me.st }) });
      req
        .then(function () { return restLoad(); }).catch(function () {})
        .then(function () { saving = false; if (dirty) pushScore(); });
      return;
    }
    if (!db || !uid || !cloudWrite || !me.name) return;
    if (saving) { dirty = true; return; }
    saving = true; dirty = false;
    var t = totals(me);
    db.doc('scores/' + uid).set({ name: me.name, total: t.total, stars: t.stars, done: t.done, best: me.best, st: me.st, at: Date.now() })
      .catch(function (e) { if (e && e.code === 'invalid_argument') { cloudWrite = false; renderBoard(); } })
      .then(function () { saving = false; if (dirty) pushScore(); });
  }

  /* ---------- screens ---------- */
  function show(id) { ['login', 'menu', 'play'].forEach(function (s) { $(s).classList.toggle('on', s === id); }); if (id === 'menu') renderMenu(); resize(); }
  function stars(n) { var s = ''; for (var i = 0; i < 3; i++) s += i < n ? '★' : '<i>★</i>'; return s; }
  function unlocked(i) { return i === 0 || (me.best['l' + i] > 0); }
  function renderMenu() {
    var t = totals(me);
    $('who').textContent = me.name ? me.name : '';
    $('title').textContent = titleFor(t.stars);
    $('total').textContent = t.total.toLocaleString();
    $('starsTot').textContent = '★ ' + t.stars + '/30';
    var box = $('levels'); box.textContent = '';
    var nextIdx = -1; for (var i = 0; i < LV.length; i++) if (unlocked(i) && !(me.best['l' + (i + 1)] > 0)) { nextIdx = i; break; }
    LV.forEach(function (L, i) {
      var b = document.createElement('button'), open = unlocked(i), k = 'l' + (i + 1);
      b.className = 'lv' + (open ? '' : ' locked') + (i === nextIdx ? ' next' : '');
      b.disabled = !open;
      b.innerHTML = '<div class="n">' + (i + 1) + '</div><div class="st">' + (open ? stars(me.st[k] || 0) : '🔒') + '</div><div class="nm"></div><div class="sc"></div>';
      b.querySelector('.nm').textContent = L.name + (L.engine ? '' : ' ❄');
      b.querySelector('.sc').textContent = me.best[k] ? 'Best ' + me.best[k].toLocaleString() : (open ? 'Not delivered yet' : 'Locked');
      b.onclick = function () { startLevel(i); };
      box.appendChild(b);
    });
    renderBoard();
  }
  function renderBoard() {
    var tb = $('rows'); if (!tb) return; tb.textContent = '';
    var t = totals(me), list;
    if (boardState === 'live' && rows) {
      // one row per player name (older saves can leave a duplicate under a random id)
      var seen = {};
      list = rows.filter(function (r) { return !isMine(r); }).sort(function (a, b) { return b.total - a.total; }).filter(function (r) {
        var k = rest ? nameId(r.name) : r.id; if (seen[k]) return false; seen[k] = 1; return true;
      });
      if (me.name && (t.done || uid)) list.push({ id: uid || 'me', name: me.name, total: t.total, stars: t.stars, me: true });
    } else list = me.name ? [{ id: 'me', name: me.name, total: t.total, stars: t.stars, me: true }] : [];
    list.sort(function (a, b) { return b.total - a.total || b.stars - a.stars; });
    list.slice(0, 100).forEach(function (r, i) {
      var tr = document.createElement('tr'); if (r.me) tr.className = 'me';
      var medal = ['🥇', '🥈', '🥉'][i] || String(i + 1);
      [medal, null, '★ ' + r.stars, r.total.toLocaleString()].forEach(function (v, c) {
        var td = document.createElement('td');
        if (c === 1) { td.textContent = r.name + (r.me ? ' (you)' : ''); var s = document.createElement('span'); s.className = 'ttl'; s.textContent = titleFor(r.stars); td.appendChild(s); }
        else { td.textContent = v; if (c > 1) td.className = 'r'; }
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    var n = $('boardNote');
    if (boardState === 'live' && cloudWrite) n.textContent = (rest ? 'Team leaderboard — refreshes every 20 seconds. ' : 'Live leaderboard — updates as colleagues play. ') + 'Your best score per delivery counts.';
    else if (boardState === 'live') n.textContent = 'You can see the live leaderboard, but your access is view-only so your score is saved on this device only. Ask the owner for Contributor access to appear here.';
    else if (boardState === 'loading') n.textContent = 'Fetching the leaderboard from the North Pole…';
    else if (boardState === 'slow') n.textContent = 'Can’t reach the leaderboard yet — showing your own score for now.';
    else n.textContent = 'Shared leaderboard isn’t available in this view, so scores are saved on this device only.';
  }

  /* ---------- sound ---------- */
  var actx = null, muted = false;
  try { muted = localStorage.getItem(KEY + '-mute') === '1'; } catch (e) {}
  function beep(freqs, dur, type, vol) {
    if (muted) return;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      var t0 = actx.currentTime;
      freqs.forEach(function (f, i) {
        var o = actx.createOscillator(), g = actx.createGain();
        o.type = type || 'triangle'; o.frequency.value = f;
        g.gain.setValueAtTime(0, t0 + i * dur); g.gain.linearRampToValueAtTime(vol || 0.12, t0 + i * dur + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t0 + i * dur + dur * 1.6);
        o.connect(g); g.connect(actx.destination); o.start(t0 + i * dur); o.stop(t0 + i * dur + dur * 1.7);
      });
    } catch (e) {}
  }
  var SFX = { gift: function () { beep([1319, 1760], 0.07); }, boing: function () { beep([220, 440, 660], 0.05, 'sine', 0.16); }, go: function () { beep([392, 523], 0.07); },
    win: function () { beep([659, 659, 659, 0, 659, 659, 659, 0, 659, 784, 523, 587, 659], 0.11); }, fail: function () { beep([196, 147], 0.14, 'sawtooth', 0.07); } };

  /* ---------- game ---------- */
  var cv = $('cv'), ctx = cv.getContext('2d'), scale = 1;
  var li = 0, L = LV[0], strokes = [], cur = null, mode = 'draw', sim = null, acc = 0, last = 0, wheelSpin = 0, shake = 0, blocked = 0, clock = 0;
  var flakes = []; for (var f = 0; f < 70; f++) flakes.push({ x: Math.random() * W, y: Math.random() * H, r: 0.6 + Math.random() * 1.8, s: 12 + Math.random() * 30, p: Math.random() * 6 });
  var sparks = [];

  var rotated = false;
  function vpW() { return document.documentElement.clientWidth || window.innerWidth; }
  function vpH() { return window.innerHeight || document.documentElement.clientHeight; }
  function isPhone() { return Math.min(vpW(), vpH()) <= 560 && (matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window); }
  function layout() {
    var play = $('play'), cell = $('stagecell'), stage = cell.firstElementChild;
    var on = play.classList.contains('on') && isPhone();
    document.body.classList.toggle('mplay', on); document.documentElement.classList.toggle('mplay', on);
    rotated = on && vpH() > vpW();
    // clear old sizes first so the page never briefly gets wider than the screen (iOS then zooms out and sticks)
    play.style.width = play.style.height = play.style.transform = ''; stage.style.width = stage.style.height = '';
    if (on) {
      var vw = vpW(), vh = vpH(), w = rotated ? vh : vw, h = rotated ? vw : vh;
      play.style.width = w + 'px'; play.style.height = h + 'px';
      play.style.transform = rotated ? 'translateX(' + vw + 'px) rotate(90deg)' : '';
      var cw = cell.clientWidth, ch = cell.clientHeight, sw = Math.min(cw, ch * W / H);
      stage.style.width = Math.floor(sw) + 'px'; stage.style.height = Math.floor(sw * H / W) + 'px';
    } else {
      play.style.width = play.style.height = play.style.transform = '';
      stage.style.width = stage.style.height = '';
    }
  }
  function resize() {
    layout();
    var w = cv.offsetWidth; if (!w) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    cv.width = Math.round(w * dpr); cv.height = Math.round(w * dpr * H / W); scale = cv.width / W;
  }
  var settleTimers = [];
  function settle() {
    resize();
    settleTimers.forEach(clearTimeout);
    settleTimers = [120, 350, 700, 1200].map(function (ms) { return setTimeout(function () { window.scrollTo(0, 0); resize(); }, ms); });
  }
  window.addEventListener('resize', settle);
  window.addEventListener('orientationchange', settle);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', settle);
  try { screen.orientation.addEventListener('change', settle); } catch (e) {}

  function inkUsed() { return C.strokesLength(strokes) + (cur ? C.strokesLength([cur]) : 0); }
  function hud() {
    var used = inkUsed();
    $('ink').style.width = Math.max(0, 100 * (1 - used / L.ink)) + '%';
    $('par').style.left = (100 * (1 - L.par / L.ink)) + '%';
    var n = (L.gifts || []).length; $('gcount').textContent = '🎁 ' + (sim ? sim.got : 0) + '/' + n;
    $('undo').disabled = mode !== 'draw' || !strokes.length; $('clear').disabled = mode !== 'draw' || !strokes.length;
    $('go').textContent = mode === 'draw' ? 'GO ▶' : 'Stop ■';
  }
  function startLevel(i) {
    li = i; L = LV[i]; strokes = []; cur = null; mode = 'draw'; sim = null; sparks = [];
    $('lname').textContent = (i + 1) + '. ' + L.name; $('tip').textContent = L.tip; $('tip').style.opacity = 1;
    $('over').classList.remove('on'); show('play'); hud();
  }
  function go() {
    if (mode === 'draw') { if (cur) endStroke(); sim = C.makeSim(L, strokes); mode = 'run'; acc = 0; $('tip').style.opacity = 0; SFX.go(); }
    else { mode = 'draw'; sim = null; $('over').classList.remove('on'); }
    hud();
  }
  var FAILS = {
    coal: ['Toasted! Santa does not deliver charcoal.', 'That’s one way to end up on the naughty list.'],
    fell: ['The van has left the building. And the map.', 'Somewhere, a reindeer is laughing.'],
    stuck: ['Stuck! The elves are sending a tow-sleigh.', 'Wheels spinning, presents waiting…'],
    time: ['Christmas came and went. Try a shorter route.']
  };
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function finish() {
    var p = $('panel'); p.textContent = '';
    function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; p.appendChild(e); return e; }
    function btn(wrap, txt, cls, fn) { var b = document.createElement('button'); b.textContent = txt; if (cls) b.className = cls; b.onclick = fn; wrap.appendChild(b); }
    if (sim.state === 'win') {
      var used = C.strokesLength(strokes), sc = C.score(L, used, sim.got, sim.t), k = 'l' + (li + 1), prev = me.best[k] || 0;
      var isBest = sc.total > prev;
      if (isBest) me.best[k] = sc.total;
      if (sc.stars > (me.st[k] || 0)) me.st[k] = sc.stars;
      saveLocal(); pushScore();
      for (var i = 0; i < 40; i++) sparks.push({ x: L.goal.x, y: L.goal.y - 40, vx: (Math.random() - 0.5) * 300, vy: -Math.random() * 320, c: [RED, GOLD, '#fff', '#1F7A4D'][i % 4], life: 1.4 });
      SFX.win();
      el('h2', 'xmas', li === LV.length - 1 ? 'Christmas is saved!' : pick(['Delivered!', 'Ho ho whoa!', 'Special delivery!', 'Signed for!']));
      el('div', 'stars').innerHTML = stars(sc.stars);
      var r = el('div', 'rows');
      [['Delivery', sc.base], ['Presents ×' + sim.got, sc.gifts], ['Snow saved', sc.ink], ['Speed', sc.time]].concat(sc.perfect ? [['Perfect run', sc.perfect]] : []).forEach(function (x) {
        var d = document.createElement('div'), a = document.createElement('span'), b = document.createElement('span'); a.textContent = x[0]; b.textContent = '+' + x[1]; d.appendChild(a); d.appendChild(b); r.appendChild(d);
      });
      var tot = document.createElement('div'); tot.className = 'tot'; var a2 = document.createElement('span'), b2 = document.createElement('span'); a2.textContent = isBest ? (prev ? 'New best!' : 'Score') : 'Score (best ' + prev + ')'; b2.textContent = sc.total; tot.appendChild(a2); tot.appendChild(b2); r.appendChild(tot);
      if (sc.stars < 3) el('p', '', sim.got < (L.gifts || []).length ? 'You left a present behind…' : 'Use less snow (gold mark) for the third star.');
      else if (li === LV.length - 1) el('p', '', 'Merry Christmas from RLB Digital, ' + me.name + '!');
      var w = el('div', 'btns');
      btn(w, 'Levels', '', function () { $('over').classList.remove('on'); show('menu'); });
      btn(w, 'Retry', '', function () { startLevelKeep(); });
      if (li < LV.length - 1) btn(w, 'Next ▶', 'primary', function () { startLevel(li + 1); });
      else btn(w, 'Leaderboard', 'primary', function () { show('menu'); tab(true); });
    } else {
      SFX.fail(); shake = 0.3;
      el('h2', 'xmas', 'Not delivered');
      el('p', '', pick(FAILS[sim.reason] || FAILS.stuck));
      var w2 = el('div', 'btns');
      btn(w2, 'Levels', '', function () { $('over').classList.remove('on'); show('menu'); });
      btn(w2, 'Fix my road', 'primary', function () { startLevelKeep(); });
    }
    $('over').classList.add('on'); hud();
  }
  function startLevelKeep() { mode = 'draw'; sim = null; $('over').classList.remove('on'); $('tip').style.opacity = 1; hud(); }

  /* ---------- drawing input ---------- */
  function pt(e) {
    var r = cv.getBoundingClientRect();
    // When the play screen is turned sideways, the canvas's x runs down the screen and its y runs right-to-left.
    if (rotated) return [(e.clientY - r.top) / r.height * W, (r.right - e.clientX) / r.width * H];
    return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H];
  }
  function endStroke() { if (cur && cur.length > 1 && C.strokesLength([cur]) > 8) strokes.push(C.smooth(C.anchor(L, cur))); cur = null; hud(); }
  cv.addEventListener('pointerdown', function (e) {
    if (mode !== 'draw') return; e.preventDefault();
    if (inkUsed() >= L.ink) { blocked = 0.35; return; }
    var p = pt(e);
    try { cv.setPointerCapture(e.pointerId); } catch (x) {}
    // Pressing on the van (or anywhere blocked) is fine: the line starts at the first spot you drag into.
    cur = C.canDraw(L, p[0], p[1]) ? [p] : [];
    $('tip').style.opacity = 0;
  });
  cv.addEventListener('pointermove', function (e) {
    if (!cur) return; e.preventDefault();
    var p = pt(e);
    if (!cur.length) { if (C.canDraw(L, p[0], p[1])) cur.push(p); return; }
    var a = cur[cur.length - 1], d = Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (d < 3) return;
    var left = L.ink - inkUsed(), n = Math.ceil(d / 3), lastOk = null;
    for (var i = 1; i <= n; i++) {
      var x = a[0] + (p[0] - a[0]) * i / n, y = a[1] + (p[1] - a[1]) * i / n;
      if (d * i / n > left || !C.canDraw(L, x, y)) { if (lastOk) cur.push(lastOk); blocked = 0.35; endStroke(); return; }
      lastOk = [x, y];
    }
    cur.push(lastOk); hud();
  });
  function up() { if (cur) endStroke(); }
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);

  /* ---------- rendering ---------- */
  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function drawBg(t) {
    var g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#001238'); g.addColorStop(0.7, NAVY); g.addColorStop(1, '#17468f');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.beginPath(); ctx.arc(690, 62, 26, 0, 7); ctx.fill();
    ctx.fillStyle = '#001a47'; ctx.beginPath(); ctx.arc(680, 56, 23, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.beginPath(); ctx.moveTo(0, H);
    for (var x = 0; x <= W; x += 40) ctx.lineTo(x, 370 + Math.sin(x / 90) * 22 + Math.sin(x / 37) * 8);
    ctx.lineTo(W, H); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    flakes.forEach(function (f) { var y = (f.y + t * f.s) % H, x = f.x + Math.sin(t * 0.8 + f.p) * 10; ctx.beginPath(); ctx.arc(x, y, f.r, 0, 7); ctx.fill(); });
  }
  function drawLevel(t) {
    var i;
    (L.nodraw || []).forEach(function (r) {
      ctx.save(); ctx.beginPath(); ctx.rect(r[0], r[1], r[2], r[3]); ctx.clip();
      ctx.fillStyle = 'rgba(190,220,255,.13)'; ctx.fillRect(r[0], r[1], r[2], r[3]);
      ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 2;
      var off = (t * 40) % 24;
      for (var x = r[0] - r[3] - 24; x < r[0] + r[2] + 24; x += 24) { ctx.beginPath(); ctx.moveTo(x + off + r[3], r[1]); ctx.lineTo(x + off, r[1] + r[3]); ctx.stroke(); }
      ctx.restore();
      ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 1.5; ctx.strokeRect(r[0], r[1], r[2], r[3]); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.font = '600 11px system-ui'; ctx.textAlign = 'center'; ctx.fillText('BLIZZARD — NO DRAWING', r[0] + r[2] / 2, r[1] + 44);
    });
    L.solids.forEach(function (p) {
      ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]); for (i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]); ctx.closePath();
      var g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#5f9bd8'); g.addColorStop(1, '#2b5ea8'); ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1.5; ctx.stroke();
      // snow cap on upward-facing edges
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      for (i = 0; i < p.length; i++) { var a = p[i], b = p[(i + 1) % p.length]; if (b[0] > a[0] && Math.abs(b[1] - a[1]) < (b[0] - a[0])) { ctx.beginPath(); ctx.moveTo(a[0] + 3, a[1] + 2); ctx.lineTo(b[0] - 3, b[1] + 2); ctx.stroke(); } }
      // icicles under hanging blocks
      var minY = Math.min.apply(null, p.map(function (q) { return q[1]; }));
      if (minY <= 0) { var x0 = p[0][0], x1 = p[1][0], yb = p[2][1]; ctx.fillStyle = '#d9ecff'; for (var x = x0 + 4; x < x1 - 4; x += 9) { ctx.beginPath(); ctx.moveTo(x, yb); ctx.lineTo(x + 7, yb); ctx.lineTo(x + 3.5, yb + 9); ctx.fill(); } }
    });
    (L.hazards || []).forEach(function (r) {
      ctx.fillStyle = '#1b1414'; rr(r[0], r[1], r[2], r[3], 6); ctx.fill();
      for (var k = 0; k < r[2] * r[3] / 500; k++) {
        var x = r[0] + 6 + ((k * 37) % (r[2] - 12)), y = r[1] + 6 + ((k * 53) % (r[3] - 12)), gl = 0.5 + 0.5 * Math.sin(t * 4 + k);
        ctx.fillStyle = 'rgba(255,' + Math.round(90 + 90 * gl) + ',20,' + (0.5 + 0.5 * gl) + ')'; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 7); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(255,120,30,.8)'; ctx.lineWidth = 2; rr(r[0], r[1], r[2], r[3], 6); ctx.stroke();
    });
    (L.springs || []).forEach(function (s) {
      var sq = sim ? sim.bounce * 6 : 0, y = s[1] + sq, w = s[2] - s[0];
      ctx.save(); rr(s[0], y - 4, w, 12 - sq, 6); ctx.clip();
      ctx.fillStyle = '#fff'; ctx.fillRect(s[0], y - 4, w, 12);
      ctx.fillStyle = RED; for (var x = s[0] - 12; x < s[2]; x += 20) { ctx.beginPath(); ctx.moveTo(x, y + 8); ctx.lineTo(x + 10, y - 4); ctx.lineTo(x + 20, y - 4); ctx.lineTo(x + 10, y + 8); ctx.fill(); }
      ctx.restore();
      ctx.fillStyle = '#7c8aa5'; ctx.fillRect(s[0] + 10, y + 8, 6, H - y); ctx.fillRect(s[2] - 16, y + 8, 6, H - y);
    });
    // goal tree
    var go = L.goal, won = sim && sim.state === 'win';
    ctx.save(); ctx.translate(go.x, go.y);
    ctx.fillStyle = '#6b4226'; ctx.fillRect(-4, -8, 8, 8);
    ctx.fillStyle = '#1F7A4D'; ctx.beginPath(); ctx.moveTo(0, -60); ctx.lineTo(15, -36); ctx.lineTo(8, -36); ctx.lineTo(20, -8); ctx.lineTo(-20, -8); ctx.lineTo(-8, -36); ctx.lineTo(-15, -36); ctx.closePath(); ctx.fill();
    [[-8, -16, RED], [7, -20, GOLD], [-2, -32, '#fff'], [4, -44, RED], [-5, -46, GOLD]].forEach(function (b, k) { ctx.globalAlpha = won ? 1 : 0.55 + 0.45 * Math.sin(t * 3 + k * 2); ctx.fillStyle = b[2]; ctx.beginPath(); ctx.arc(b[0], b[1], 2.6, 0, 7); ctx.fill(); });
    ctx.globalAlpha = 1; ctx.fillStyle = GOLD; ctx.shadowColor = GOLD; ctx.shadowBlur = won ? 24 : 10; ctx.beginPath();
    for (var k2 = 0; k2 < 10; k2++) { var an = -Math.PI / 2 + k2 * Math.PI / 5, rad = k2 % 2 ? 3 : 7; ctx.lineTo(Math.cos(an) * rad, -62 + Math.sin(an) * rad); } ctx.fill(); ctx.shadowBlur = 0;
    ctx.restore();
    // gifts
    (L.gifts || []).forEach(function (g, k) {
      if (sim && sim.gifts[k].got) return;
      var y = g[1] + Math.sin(t * 3 + k) * 2.5;
      ctx.fillStyle = k % 2 ? '#1F7A4D' : RED; rr(g[0] - 8, y - 7, 16, 14, 2); ctx.fill();
      ctx.fillStyle = GOLD; ctx.fillRect(g[0] - 1.5, y - 7, 3, 14); ctx.fillRect(g[0] - 8, y - 1.5, 16, 3);
      ctx.beginPath(); ctx.arc(g[0] - 3, y - 9, 3, 0, 7); ctx.arc(g[0] + 3, y - 9, 3, 0, 7); ctx.fill();
    });
  }
  function drawStrokes() {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    function path(s) { ctx.beginPath(); ctx.moveTo(s[0][0], s[0][1]); for (var i = 1; i < s.length; i++) ctx.lineTo(s[i][0], s[i][1]); }
    strokes.concat(cur ? [cur] : []).forEach(function (s) {
      if (s.length < 2) return;
      path(s); ctx.strokeStyle = 'rgba(120,170,230,.55)'; ctx.lineWidth = 8; ctx.stroke();
      path(s); ctx.strokeStyle = '#fff'; ctx.lineWidth = 4.5; ctx.stroke();
    });
  }
  function drawCar(parts) {
    var a = parts[0], b = parts[1], cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, ang = Math.atan2(b.y - a.y, b.x - a.x);
    var up = ((parts[2].x - cx) * -Math.sin(ang) + (parts[2].y - cy) * Math.cos(ang)) < 0 ? 1 : -1;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(ang); ctx.scale(1, up);
    ctx.fillStyle = RED; rr(-23, -24, 46, 22, 6); ctx.fill();
    ctx.fillStyle = '#a00a22'; ctx.fillRect(-23, -6, 46, 4);
    ctx.fillStyle = '#cfe8ff'; rr(6, -20, 13, 9, 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '800 8px system-ui'; ctx.textAlign = 'left'; ctx.fillText('RLB', -19, -9);
    ctx.fillStyle = GOLD; ctx.fillRect(-17, -33, 13, 9); ctx.fillStyle = '#1F7A4D'; ctx.fillRect(-12, -33, 3, 9); ctx.fillRect(-17, -30, 13, 2.5);
    ctx.fillStyle = '#fff'; ctx.fillRect(4, -26, 16, 3.5); ctx.fillStyle = RED; ctx.beginPath(); ctx.moveTo(6, -25); ctx.lineTo(18, -25); ctx.lineTo(9, -37); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(8.5, -37, 2.6, 0, 7); ctx.fill();
    ctx.fillStyle = GOLD; ctx.beginPath(); ctx.arc(22, -10, 2, 0, 7); ctx.fill();
    [-15, 15].forEach(function (x) {
      ctx.fillStyle = '#0b1830'; ctx.beginPath(); ctx.arc(x, 0, 9, 0, 7); ctx.fill();
      ctx.strokeStyle = '#9CC7F0'; ctx.lineWidth = 2; ctx.beginPath();
      for (var k = 0; k < 3; k++) { var an = wheelSpin * up + k * Math.PI * 2 / 3; ctx.moveTo(x, 0); ctx.lineTo(x + Math.cos(an) * 6, Math.sin(an) * 6); } ctx.stroke();
    });
    ctx.restore();
  }
  function frame(now) {
    requestAnimationFrame(frame);
    if (!$('play').classList.contains('on')) { last = now; return; }
    var dt = Math.min(0.05, (now - last) / 1000 || 0); last = now; clock += dt;
    if (mode === 'run' && sim && sim.state === 'run') {
      acc += dt;
      while (acc >= 1 / 60 && sim.state === 'run') {
        sim.step(); acc -= 1 / 60;
        wheelSpin += Math.hypot(sim.parts[0].vx, sim.parts[0].vy) / 60 / 9 * (sim.parts[0].vx >= 0 ? 1 : -1);
        while (sim.events.length) { var ev = sim.events.shift(); if (SFX[ev]) SFX[ev](); }
      }
      hud(); if (sim.state !== 'run') finish();
    }
    if (!cv.width) resize();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (shake > 0) { shake -= dt; ctx.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8); }
    drawBg(clock); drawLevel(clock); drawStrokes();
    drawCar(sim ? sim.parts : C.carParts(L));
    for (var i = sparks.length - 1; i >= 0; i--) {
      var s = sparks[i]; s.life -= dt; if (s.life <= 0) { sparks.splice(i, 1); continue; }
      s.vy += 500 * dt; s.x += s.vx * dt; s.y += s.vy * dt; ctx.globalAlpha = Math.min(1, s.life); ctx.fillStyle = s.c; ctx.fillRect(s.x, s.y, 4, 4);
    }
    ctx.globalAlpha = 1;
    if (!L.engine) { ctx.fillStyle = 'rgba(156,199,240,.95)'; ctx.font = '700 12px system-ui'; ctx.textAlign = 'left'; ctx.fillText('❄ ENGINE FROZEN', 12, H - 12); }
    if (blocked > 0) { blocked -= dt; ctx.strokeStyle = 'rgba(205,14,44,' + Math.min(1, blocked * 3) + ')'; ctx.lineWidth = 6; ctx.strokeRect(3, 3, W - 6, H - 6); }
  }

  /* ---------- wiring ---------- */
  function tab(board) { $('board').hidden = !board; $('levels').hidden = board; $('tabB').classList.toggle('on', board); $('tabL').classList.toggle('on', !board); }
  $('tabL').onclick = function () { tab(false); }; $('tabB').onclick = function () { tab(true); renderBoard(); };
  $('back').onclick = function () { show('menu'); };
  $('go').onclick = go;
  $('undo').onclick = function () { if (mode === 'draw') { strokes.pop(); hud(); } };
  $('clear').onclick = function () { if (mode === 'draw') { strokes = []; hud(); } };
  $('mute').textContent = muted ? '♪ Off' : '♪ On';
  $('mute').onclick = function () { muted = !muted; this.textContent = muted ? '♪ Off' : '♪ On'; try { localStorage.setItem(KEY + '-mute', muted ? '1' : '0'); } catch (e) {} };
  $('who').onclick = function () { $('name').value = me.name; show('login'); };
  $('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var n = $('name').value.replace(/\s+/g, ' ').trim().slice(0, 20);
    if (!n) { $('name').focus(); return; }
    var switching = me.name && (rest ? nameId(n) !== nameId(me.name) : n.toLowerCase() !== me.name.toLowerCase());
    if (switching) { me.best = {}; me.st = {}; }
    me.name = n; saveLocal(); show('menu'); tab(false);
    if (rest) syncMe(); else pushScore();
  });
  document.addEventListener('keydown', function (e) {
    if (!$('play').classList.contains('on') || e.target.tagName === 'INPUT') return;
    if (e.code === 'Space') { e.preventDefault(); if ($('over').classList.contains('on')) startLevelKeep(); else go(); }
    else if (e.key === 'z' || e.key === 'Z') $('undo').click();
    else if (e.key === 'r' || e.key === 'R') startLevelKeep();
  });

  loadLocal();
  if (me.name) { $('name').value = me.name; show('menu'); }
  initCloud(4);
  requestAnimationFrame(frame);
  window.__game = { startLevel: startLevel, go: go, state: function () { return { mode: mode, sim: sim && sim.state, strokes: strokes.length, me: me }; }, setStrokes: function (s) { strokes = s.map(function (x) { return C.smooth(C.anchor(L, x)); }); hud(); } };
})();
