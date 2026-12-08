(function () {
  'use strict';
  var C = window.Core, W = C.W, H = C.H, LV = C.LEVELS;
  var $ = function (id) { return document.getElementById(id); };
  var NAVY = '#00245D', RED = '#CD0E2C', GOLD = '#F2C14E';

  /* ---------- player state ---------- */
  var KEY = 'rlb-sleigh-run-v1';
  var me = { name: '', best: {}, st: {} };
  function loadLocal() { try { var j = JSON.parse(localStorage.getItem(KEY) || 'null'); if (j && typeof j === 'object') { me.name = String(j.name || ''); me.best = j.best || {}; me.st = j.st || {}; if (j.v) me.v = String(j.v); } } catch (e) {} }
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
        rows = snap.docs.map(function (d) { var x = d.data() || {}; return { id: d.id, name: String(x.name || 'Mystery Elf').slice(0, 20), total: +x.total || 0, stars: +x.stars || 0, done: +x.done || 0, v: x.v ? String(x.v) : '' }; });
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
    return p && typeof p === 'object' ? { best: p.best || {}, st: p.st || {}, v: p.v ? String(p.v) : '' } : null;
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
    if (!me.v && p && p.v) { me.v = p.v; changed = true; }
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
    if (me.v && r.progress.v !== me.v) return true;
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
      rows.forEach(function (r) { r.v = r.progress && r.progress.v; });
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
        ? fetch(save + (save.indexOf('?') < 0 ? '?' : '&') + ['id=' + encodeURIComponent(uid), 'name=' + encodeURIComponent(me.name), 'total=' + t0.total, 'stars=' + t0.stars, 'done=' + t0.done, 'progress=' + encodeURIComponent(JSON.stringify({ best: me.best, st: me.st, v: me.v || 'classic' }))].join('&'), { cache: 'no-store' })
        : fetch(scoresUrl(), { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ id: uid, name: me.name, total: t0.total, stars: t0.stars, done: t0.done, best: me.best, st: me.st, v: me.v || 'classic' }) });
      req
        .then(function () { return restLoad(); }).catch(function () {})
        .then(function () { saving = false; if (dirty) pushScore(); });
      return;
    }
    if (!db || !uid || !cloudWrite || !me.name) return;
    if (saving) { dirty = true; return; }
    saving = true; dirty = false;
    var t = totals(me);
    db.doc('scores/' + uid).set({ name: me.name, total: t.total, stars: t.stars, done: t.done, best: me.best, st: me.st, v: me.v || 'classic', at: Date.now() })
      .catch(function (e) { if (e && e.code === 'invalid_argument') { cloudWrite = false; renderBoard(); } })
      .then(function () { saving = false; if (dirty) pushScore(); });
  }

  /* ---------- Santa's Wishes, modals, confetti, toasts ---------- */
  var WISHES = [
    'Santa wishes you an inbox that empties itself by Friday.',
    'May every meeting this December finish five minutes early.',
    'A warm mince pie appears whenever you open a spreadsheet.',
    'May your Wi-Fi be strong and your coffee stronger.',
    'May every deployment go green on the very first try.',
    'Santa grants you one full year free of accidental reply-alls.',
    'Your out-of-office message will be the best thing you write all year.',
    'May your passwords never expire at the worst possible moment.',
    'Every train home this Christmas runs on time. Santa checked.',
    'A Golden Star by your name, and a very Merry Christmas from all of us at RLB Digital!'
  ];
  function wishCount() { var n = 0; for (var i = 1; i <= LV.length; i++) if ((me.st['l' + i] || 0) >= 3) n++; return n; }
  function golden() { return wishCount() >= LV.length; }

  var mq = [], mOpen = false;
  // queue a modal: build(card, close) fills the card; modals show one after another
  function modal(build) { mq.push(build); if (!mOpen) nextModal(); }
  function nextModal() {
    var b = mq.shift(); if (!b) { mOpen = false; $('modal').classList.remove('on'); return; }
    mOpen = true; var c = $('mcard'); c.textContent = ''; c.style.animation = 'none'; void c.offsetWidth; c.style.animation = '';
    b(c, nextModal); $('modal').classList.add('on');
  }
  function mk(parent, tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; parent.appendChild(e); return e; }

  var fx = $('fx'), fctx = fx.getContext('2d'), conf = [], fxRun = false;
  function fxSize() { var l = $('layer'), d = Math.min(window.devicePixelRatio || 1, 2); fx.width = l.clientWidth * d; fx.height = l.clientHeight * d; fctx.setTransform(d, 0, 0, d, 0, 0); }
  function confetti(n, colors) {
    fxSize(); var w = $('layer').clientWidth;
    colors = colors || [RED, GOLD, '#ffffff', '#1F7A4D', '#9CC7F0'];
    for (var i = 0; i < n; i++) conf.push({ x: Math.random() * w, y: -20 - Math.random() * 260, vx: (Math.random() - 0.5) * 90, vy: 90 + Math.random() * 160,
      r: Math.random() * 6, vr: (Math.random() - 0.5) * 10, s: 5 + Math.random() * 6, c: colors[i % colors.length], ph: Math.random() * 6 });
    if (!fxRun) { fxRun = true; var last = performance.now(); requestAnimationFrame(function step(t) {
      var dt = Math.min(0.05, (t - last) / 1000); last = t; var h = $('layer').clientHeight;
      fctx.clearRect(0, 0, fx.width, fx.height);
      conf = conf.filter(function (p) { return p.y < h + 30; });
      conf.forEach(function (p) {
        p.ph += dt * 4; p.x += (p.vx + Math.sin(p.ph) * 40) * dt; p.y += p.vy * dt; p.r += p.vr * dt;
        fctx.save(); fctx.translate(p.x, p.y); fctx.rotate(p.r); fctx.scale(1, Math.abs(Math.cos(p.ph))); fctx.fillStyle = p.c; fctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); fctx.restore();
      });
      if (conf.length) requestAnimationFrame(step); else { fxRun = false; fctx.clearRect(0, 0, fx.width, fx.height); }
    }); }
  }
  var toastT = 0;
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('on'); }, 3800); }

  function howToPlay() {
    modal(function (c, close) {
      mk(c, 'h2', 'xmas', 'How to play');
      var ul = mk(c, 'ul', 'how');
      [['', '✏️', 'Draw a road in snow from the van to the tree. Snow is limited, so watch the bar at the top.'],
       ['', '▶', 'Hit GO and watch the van drive. Crashed or stuck? Fix your road and go again.'],
       ['star', '★', 'Star 1: deliver the parcel to the tree.'],
       ['star', '★', 'Star 2: collect every 🎁 present on the way.'],
       ['star', '★', 'Star 3: use less snow than the gold mark on the snow bar.'],
       ['prize', '🎁', 'Get all 3 stars on a delivery to unwrap one of Santa’s Wishes. Collect all 10 for a 🌟 Golden Star by your name on the leaderboard.'],
       ['prize', '🏆', 'Your best score on each delivery counts. Reach the top 3 to take your place on the podium.']
      ].forEach(function (x) { var li = mk(ul, 'li', x[0]); mk(li, 'b', 'i', x[1]); mk(li, 'span', '', x[2]); });
      mk(c, 'p', '', 'Tip: the chips at the top of each level light up as you earn each star.');
      var b = mk(c, 'button', 'primary go', 'Let’s deliver! 🎅'); b.onclick = function () { try { localStorage.setItem(KEY + '-intro', '1'); } catch (e) {} close(); };
    });
  }
  function introSeen() { try { return localStorage.getItem(KEY + '-intro') === '1'; } catch (e) { return true; } }

  function wishAlbum() {
    modal(function (c, close) {
      mk(c, 'h2', 'xmas', 'Santa’s Wishes');
      mk(c, 'p', '', wishCount() + ' of 10 unwrapped. Every ★★★ delivery unwraps one.' + (golden() ? ' Your 🌟 Golden Star is on the leaderboard!' : ' Unwrap all 10 for a 🌟 Golden Star on the leaderboard.'));
      var gd = mk(c, 'div', 'wishgrid');
      LV.forEach(function (L2, i) {
        var got = (me.st['l' + (i + 1)] || 0) >= 3, d = mk(gd, 'div', got ? 'got' : 'locked');
        mk(d, 'b', '', 'Delivery ' + (i + 1) + ' · ' + L2.name);
        mk(d, 'span', '', got ? WISHES[i] : '🎁 Get ★★★ here to unwrap');
      });
      var b = mk(c, 'button', 'primary go', 'Close'); b.onclick = close;
    });
  }
  function revealWish(i) {
    modal(function (c, close) {
      mk(c, 'h2', 'xmas', 'A wish from Santa!');
      mk(c, 'p', '', 'Three stars on “' + LV[i].name + '”. You unwrapped a wish:');
      var box = mk(c, 'div', 'box', '🎁'), card = mk(c, 'div', 'wishcard', WISHES[i]);
      var n = wishCount(), done = n >= LV.length;
      var note = mk(c, 'p', '', done ? '🌟 All 10 wishes collected. You’ve earned a Golden Star by your name on the leaderboard!' : n + ' of 10 wishes collected. ' + (LV.length - n) + ' to go for the 🌟 Golden Star.');
      note.style.display = 'none';
      var b = mk(c, 'button', 'primary go', 'Unwrap it!');
      function open() {
        if (box.classList.contains('open')) return close();
        box.classList.add('open'); box.textContent = done ? '🌟' : '✨'; card.classList.add('on'); note.style.display = '';
        SFX.wish(); confetti(done ? 160 : 70, done ? [GOLD, '#fff3c4', '#e0b24a', RED] : null);
        b.textContent = done ? 'Shine on! 🌟' : 'Lovely, thanks Santa!';
      }
      b.onclick = open; box.onclick = open;
    });
  }
  function podium(rank) {
    modal(function (c, close) {
      mk(c, 'div', 'medal', ['🥇', '🥈', '🥉'][rank - 1]);
      mk(c, 'h2', 'xmas', rank === 1 ? 'Top of the leaderboard!' : 'You’re on the podium!');
      mk(c, 'p', '', rank === 1 ? 'You’re #1 at RLB Digital. Everyone can see it, so defend that spot!' : 'You’re #' + rank + ' on the team leaderboard. ' + (rank === 2 ? 'One more push for the crown.' : 'The top two are within reach.'));
      var b = mk(c, 'button', 'primary go', rank === 1 ? 'Ho ho ho! 👑' : 'Bring it on!'); b.onclick = close;
      SFX.podium(); confetti(rank === 1 ? 200 : 120, [GOLD, '#fff3c4', '#e0b24a', '#ffffff']);
    });
  }

  /* ---------- screens ---------- */
  function show(id) { ['login', 'menu', 'play', 'lobby'].forEach(function (s) { $(s).classList.toggle('on', s === id); }); document.body.classList.toggle('inlobby', id === 'lobby'); if (id === 'menu') renderMenu(); resize(); }
  function stars(n) { var s = ''; for (var i = 0; i < 3; i++) s += i < n ? '★' : '<i>★</i>'; return s; }
  function unlocked(i) { return i === 0 || (me.best['l' + i] > 0); }
  function renderMenu() {
    var t = totals(me);
    $('who').textContent = me.name ? me.name : '';
    $('title').textContent = titleFor(t.stars);
    $('total').textContent = t.total.toLocaleString();
    $('starsTot').textContent = '★ ' + t.stars + '/30';
    var wc = wishCount();
    $('wishcount').textContent = wc + '/10';
    $('wishsub').textContent = golden() ? 'All 10 unwrapped. Your 🌟 Golden Star is on the leaderboard!' : wc ? (10 - wc) + ' left to unwrap. Tap to read yours.' : 'Get ★★★ on a delivery to unwrap a wish';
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
  function boardList() {
    var t = totals(me), list;
    if (boardState === 'live' && rows) {
      // one row per player name (older saves can leave a duplicate under a random id)
      var seen = {};
      list = rows.filter(function (r) { return !isMine(r); }).sort(function (a, b) { return b.total - a.total; }).filter(function (r) {
        var k = rest ? nameId(r.name) : r.id; if (seen[k]) return false; seen[k] = 1; return true;
      });
      if (me.name && (t.done || uid)) list.push({ id: uid || 'me', name: me.name, total: t.total, stars: t.stars, v: me.v, me: true });
    } else list = me.name ? [{ id: 'me', name: me.name, total: t.total, stars: t.stars, v: me.v, me: true }] : [];
    list.sort(function (a, b) { return b.total - a.total || b.stars - a.stars; });
    return list;
  }
  // my position on the live board (null when there is no shared board or nobody else on it)
  function myRank(list) {
    if (boardState !== 'live' || !rows) return null;
    list = list || boardList(); if (list.length < 2) return null;
    for (var i = 0; i < list.length; i++) if (list[i].me) return i + 1;
    return null;
  }
  var lastRank = null, lastAbove = [], quietRank = false;
  function renderBoard() {
    var tb = $('rows'); if (!tb) return; tb.textContent = '';
    var list = boardList();
    // someone else's score pushed me down: tell me who
    var rk = myRank(list), aboveNow = rk ? list.slice(0, rk - 1).map(function (r) { return r.name; }) : [];
    if (rk && lastRank && rk > lastRank && !quietRank && totals(me).total > 0) {
      var newcomers = aboveNow.filter(function (n) { return lastAbove.indexOf(n) < 0; });
      toast('😱 ' + (newcomers.length ? newcomers.join(' & ') : 'Someone') + ' just overtook you. You’re #' + rk + ' now!');
    }
    if (rk) { lastRank = rk; lastAbove = aboveNow; }
    list.slice(0, 100).forEach(function (r, i) {
      var tr = document.createElement('tr'); tr.className = (r.me ? 'me ' : '') + (i < 3 && r.total > 0 ? 'p' + (i + 1) : '');
      var medal = ['🥇', '🥈', '🥉'][i] || String(i + 1);
      [medal, null, '★ ' + r.stars, r.total.toLocaleString()].forEach(function (v, c) {
        var td = document.createElement('td');
        if (c === 1) { td.textContent = vanById(r.v).emoji + ' ' + r.name + (r.stars >= 30 ? ' 🌟' : '') + (r.me ? ' (you)' : ''); var s = document.createElement('span'); s.className = 'ttl'; s.textContent = titleFor(r.stars); td.appendChild(s); }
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
  var SFX = { star: function (i) { beep([880 + i * 220, 1320 + i * 220], 0.06, 'triangle', 0.1); }, wish: function () { beep([1568, 1319, 1568, 2093, 2637], 0.07, 'sine', 0.1); },
    podium: function () { beep([523, 659, 784, 1047, 784, 1047], 0.12, 'triangle', 0.13); }, gift: function () { beep([1319, 1760], 0.07); }, boing: function () { beep([220, 440, 660], 0.05, 'sine', 0.16); }, go: function () { beep([392, 523], 0.07); },
    win: function () { beep([659, 659, 659, 0, 659, 659, 659, 0, 659, 784, 523, 587, 659], 0.11); }, fail: function () { beep([196, 147], 0.14, 'sawtooth', 0.07); } };

  /* ---------- game ---------- */
  var cv = $('cv'), ctx = cv.getContext('2d'), scale = 1;
  var li = 0, L = LV[0], strokes = [], cur = null, mode = 'draw', sim = null, acc = 0, last = 0, wheelSpin = 0, shake = 0, blocked = 0, clock = 0;
  var flakes = []; for (var f = 0; f < 70; f++) flakes.push({ x: Math.random() * W, y: Math.random() * H, r: 0.6 + Math.random() * 1.8, s: 12 + Math.random() * 30, p: Math.random() * 6 });
  var sparks = [], floats = [];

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
      var ly = $('layer'); ly.style.width = w + 'px'; ly.style.height = h + 'px'; ly.style.transform = play.style.transform;
      var cw = cell.clientWidth, ch = cell.clientHeight, sw = Math.min(cw, ch * W / H);
      stage.style.width = Math.floor(sw) + 'px'; stage.style.height = Math.floor(sw * H / W) + 'px';
    } else {
      play.style.width = play.style.height = play.style.transform = '';
      stage.style.width = stage.style.height = '';
      var ly2 = $('layer'); ly2.style.width = ly2.style.height = ly2.style.transform = '';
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
    var n = (L.gifts || []).length, got = sim ? sim.got : 0;
    $('gcount').textContent = '🎁 ' + got + '/' + n;
    $('gcount').className = got >= n ? 'ok' : '';
    $('gDel').className = sim && sim.state === 'win' ? 'ok' : '';
    var under = C.strokesLength(strokes) + (cur ? C.strokesLength([cur]) : 0) <= L.par;
    $('gInk').className = strokes.length || cur ? (under ? 'ok' : 'bad') : '';
    $('undo').disabled = mode !== 'draw' || !strokes.length; $('clear').disabled = mode !== 'draw' || !strokes.length;
    $('go').textContent = mode === 'draw' ? 'GO ▶' : 'Stop ■';
  }
  function startLevel(i) {
    li = i; L = LV[i]; strokes = []; cur = null; mode = 'draw'; sim = null; sparks = []; floats = [];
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
      var isBest = sc.total > prev, rankBefore = myRank(), newWish = sc.stars >= 3 && (me.st[k] || 0) < 3;
      if (isBest) me.best[k] = sc.total;
      if (sc.stars > (me.st[k] || 0)) me.st[k] = sc.stars;
      saveLocal(); quietRank = true; pushScore(); setTimeout(function () { quietRank = false; }, 5000);
      var rankAfter = myRank(), list2 = rankAfter ? boardList() : null;
      if (rankAfter) lastRank = rankAfter;
      floats.push({ x: L.goal.x, y: L.goal.y - 78, t: sc.stars === 3 ? 'Ho ho ho!' : pick(['Ho ho!', 'Delivered!', 'Jingle!']), life: 1.8 });
      setTimeout(function () { confetti(sc.stars === 3 ? 140 : sc.stars === 2 ? 70 : 35); }, 250);
      [0, 1, 2].forEach(function (s) { if (s < sc.stars) setTimeout(SFX.star.bind(null, s), 380 + s * 350); });
      // after the result card: unwrap a wish, then celebrate a podium place or a climb
      setTimeout(function () {
        if (newWish) revealWish(li);
        if (rankAfter && rankAfter <= 3 && (rankBefore == null || rankAfter < rankBefore)) podium(rankAfter);
        else if (rankAfter && rankBefore && rankAfter < rankBefore) {
          var passed = list2[rankAfter]; toast('⬆ Up to #' + rankAfter + (passed ? '. You overtook ' + passed.name + '!' : '!'));
        }
      }, 1900);
      for (var i = 0; i < 40; i++) sparks.push({ x: L.goal.x, y: L.goal.y - 40, vx: (Math.random() - 0.5) * 300, vy: -Math.random() * 320, c: [RED, GOLD, '#fff', '#1F7A4D'][i % 4], life: 1.4 });
      SFX.win();
      el('h2', 'xmas', li === LV.length - 1 && sc.stars === 3 ? 'Christmas is saved!' : sc.stars === 3 ? pick(['Perfect delivery!', 'Santa is impressed!', 'Sleigh-tastic!']) : sc.stars === 2 ? pick(['Delivered!', 'Special delivery!', 'Signed for!']) : pick(['Made it!', 'Delivered… just!', 'Phew, delivered!']));
      el('div', 'stars').innerHTML = [0, 1, 2].map(function (s) { return s < sc.stars ? '<b>★</b>' : '<b><i>★</i></b>'; }).join('');
      if (sc.stars === 3) { var stp = document.createElement('span'); stp.className = 'stamp'; stp.textContent = 'PERFECT'; p.querySelector('.stars').appendChild(stp); }
      var r = el('div', 'rows');
      [['Delivery', sc.base], ['Presents ×' + sim.got, sc.gifts], ['Snow saved', sc.ink], ['Speed', sc.time]].concat(sc.perfect ? [['Perfect run', sc.perfect]] : []).forEach(function (x) {
        var d = document.createElement('div'), a = document.createElement('span'), b = document.createElement('span'); a.textContent = x[0]; b.textContent = '+' + x[1]; d.appendChild(a); d.appendChild(b); r.appendChild(d);
      });
      var tot = document.createElement('div'); tot.className = 'tot'; var a2 = document.createElement('span'), b2 = document.createElement('span'); a2.textContent = isBest ? (prev ? 'New best!' : 'Score') : 'Score (best ' + prev + ')'; b2.textContent = '0'; tot.appendChild(a2); tot.appendChild(b2); r.appendChild(tot);
      (function countUp(t0) { requestAnimationFrame(function f(t) { var q = Math.min(1, (t - t0) / 900); b2.textContent = Math.round(sc.total * (1 - Math.pow(1 - q, 3))); if (q < 1) requestAnimationFrame(f); }); })(performance.now());
      if (sc.stars < 3) {
        var miss = [];
        if (sim.got < (L.gifts || []).length) miss.push('collect every 🎁 present');
        if (used > L.par) miss.push('use less snow (stay left of the gold mark)');
        el('p', '', 'For ★★★ and a Santa’s Wish: ' + miss.join(' and ') + '.');
      } else if (newWish) el('p', '', '🎁 Three stars! You’ve unwrapped a Santa’s Wish…');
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
  // The header's white logo, reused on the side of the van.
  var logoW = null, logoN = null;
  function vanLogo(navy) {
    var im = document.getElementById('logo');
    if (!im || !im.complete || !im.naturalWidth) return null;
    if (!navy) return im;
    if (!logoN) {
      logoN = document.createElement('canvas'); logoN.width = im.naturalWidth; logoN.height = im.naturalHeight;
      var c2 = logoN.getContext('2d'); c2.drawImage(im, 0, 0); c2.globalCompositeOperation = 'source-in'; c2.fillStyle = NAVY; c2.fillRect(0, 0, logoN.width, logoN.height);
    }
    return logoN;
  }
  /* ---------- the seven sleighs ---------- */
  var VANS = [
    { id: 'classic', name: 'Ho-Ho Express', emoji: '🎅', driver: 'santa', body: '#CD0E2C', band: '#a00a22', lights: ['#fff6d5', '#ffe9a8'], deco: null,
      line: 'The big man himself. Still refuses to use the sat nav.' },
    { id: 'dasher', name: 'Dasher’s Day Off', emoji: '🦌', driver: 'reindeer', body: '#1d3f8f', band: '#132c66', lights: ['#ff3b3b', '#3bd16f', '#ffd23b', '#3bb3ff', '#ff7ad9'], deco: 'holly',
      line: 'Off sleigh duty, driving himself for once. Hooves on the wheel.' },
    { id: 'melty', name: 'Melty Mike', emoji: '⛄', driver: 'snowman', body: '#0f7c8c', band: '#0a5a66', lights: ['#bfe8ff', '#ffffff', '#7cc8ff'], deco: 'snow',
      line: 'Put the heater on full. Big mistake.' },
    { id: 'waddles', name: 'Waddles McFlipper', emoji: '🐧', driver: 'penguin', body: '#5b2a86', band: '#41196a', lights: ['#ffd23b', '#fff2b0'], deco: 'tinsel',
      line: 'Can’t fly. Can’t really drive either. Very confident though.' },
    { id: 'crumbs', name: 'Crumbs', emoji: '🍪', driver: 'ginger', body: '#7a3f1d', band: '#5a2c12', lights: null, deco: 'icing',
      line: 'Slightly nibbled. Please don’t ask about the left ear.' },
    { id: 'elf', name: 'Overtime Elf', emoji: '🧝', driver: 'elf', body: '#1F7A4D', band: '#145536', lights: ['#ff3b3b', '#3bd16f'], deco: 'candy',
      line: 'Third double shift this week. Running purely on mince pies.' },
    { id: 'sprout', name: 'The Sprout Nobody Ordered', emoji: '🥬', driver: 'sprout', body: '#33373f', band: '#22252b', lights: ['#7bd36b'], deco: 'holly',
      line: 'Turned up uninvited. Like every Christmas dinner.' }
  ];
  function vanById(id) { for (var i = 0; i < VANS.length; i++) if (VANS[i].id === id) return VANS[i]; return VANS[0]; }
  function myVan() { return vanById(me.v); }

  // The header's white logo, reused on the side of every van.
  function vanLogo() { var im = document.getElementById('logo'); return im && im.complete && im.naturalWidth ? im : null; }
  function rrc(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function circ(c, x, y, r, col) { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }

  // Driver pops out of the sunroof: head centred at (hx, hy).
  function paintDriver(c, kind, t) {
    var hx = 12, hy = -29 + Math.sin(t * 3) * 0.6, skin = '#f6c9a8';
    c.lineCap = 'round'; c.lineJoin = 'round';
    function eyes(col, dx) { circ(c, hx + 1.2 + (dx || 0), hy - 0.8, 0.85, col || '#1b1b1b'); circ(c, hx + 4 + (dx || 0), hy - 0.8, 0.85, col || '#1b1b1b'); }
    if (kind === 'santa') {
      circ(c, hx, hy, 5.4, skin);
      c.fillStyle = '#fff'; c.beginPath(); c.arc(hx + 0.5, hy + 0.8, 6.2, 0.05, Math.PI - 0.05); c.fill();     // beard
      circ(c, hx + 1.4, hy + 0.9, 1.6, '#fff'); circ(c, hx + 3.8, hy + 0.9, 1.6, '#fff');                       // moustache
      circ(c, hx + 4.6, hy - 0.1, 1, '#e98f8f'); eyes();
      c.fillStyle = RED; c.beginPath(); c.moveTo(hx - 6, hy - 3); c.lineTo(hx + 6, hy - 3); c.quadraticCurveTo(hx + 3, hy - 13, hx - 4, hy - 11); c.closePath(); c.fill();
      c.fillStyle = '#fff'; rrc(c, hx - 6.5, hy - 4.6, 13, 2.8, 1.4); c.fill(); circ(c, hx - 4.5, hy - 11.2, 1.9, '#fff');
    } else if (kind === 'reindeer') {
      c.strokeStyle = '#7a5030'; c.lineWidth = 1.3;                                                              // antlers
      c.beginPath(); c.moveTo(hx - 2, hy - 4); c.lineTo(hx - 5, hy - 11); c.moveTo(hx - 3.6, hy - 7.5); c.lineTo(hx - 7.5, hy - 8.5); c.moveTo(hx - 4.4, hy - 9.6); c.lineTo(hx - 2.4, hy - 12);
      c.moveTo(hx + 2.5, hy - 4); c.lineTo(hx + 5, hy - 11.5); c.moveTo(hx + 3.8, hy - 7.6); c.lineTo(hx + 7.8, hy - 8.4); c.moveTo(hx + 4.5, hy - 9.8); c.lineTo(hx + 2.6, hy - 12.4); c.stroke();
      c.fillStyle = '#8a5a35'; c.beginPath(); c.ellipse(hx - 5.6, hy - 2.6, 2.4, 1.2, -0.5, 0, 7); c.fill();          // ear
      c.beginPath(); c.ellipse(hx + 0.6, hy, 5.2, 5.6, 0, 0, 7); c.fill();
      c.fillStyle = '#c9986a'; c.beginPath(); c.ellipse(hx + 3.4, hy + 2.4, 3.2, 2.4, 0, 0, 7); c.fill();               // muzzle
      circ(c, hx + 5.6, hy + 1.6, 1.4, '#2a1a12'); eyes();
      c.fillStyle = '#3bd16f'; rrc(c, hx - 4.5, hy + 4.4, 10, 2.2, 1); c.fill();                                       // scarf
    } else if (kind === 'snowman') {
      circ(c, hx, hy, 5.8, '#ffffff'); c.strokeStyle = '#cfe3f5'; c.lineWidth = 0.6; c.beginPath(); c.arc(hx, hy, 5.8, 0, 7); c.stroke();
      eyes(); c.fillStyle = '#ff8a1f'; c.beginPath(); c.moveTo(hx + 2.2, hy + 0.6); c.lineTo(hx + 9, hy + 1.6); c.lineTo(hx + 2.2, hy + 2.2); c.fill();   // carrot
      [[-1, 3.2], [1, 3.9], [3, 3.6]].forEach(function (m) { circ(c, hx + m[0], hy + m[1], 0.55, '#1b1b1b'); });          // coal smile
      var d = (t * 0.8) % 1; c.fillStyle = '#7cc8ff'; c.beginPath(); c.arc(hx - 6, hy - 1 + d * 6, 1.1, 0, 7); c.fill();    // sweat drip
      c.fillStyle = '#2b6cb0'; c.beginPath(); c.arc(hx, hy - 3, 6, Math.PI, 0); c.fill(); circ(c, hx, hy - 9.4, 1.8, '#fff'); // beanie
      c.fillStyle = '#fff'; c.fillRect(hx - 6, hy - 3.6, 12, 1.6);
    } else if (kind === 'penguin') {
      circ(c, hx, hy, 5.8, '#16181d');
      c.fillStyle = '#fff'; c.beginPath(); c.ellipse(hx + 1.6, hy + 0.6, 3.6, 4.2, 0, 0, 7); c.fill();
      eyes(); c.fillStyle = '#ff9a1f'; c.beginPath(); c.moveTo(hx + 3.2, hy + 0.8); c.lineTo(hx + 8, hy + 1.8); c.lineTo(hx + 3.2, hy + 2.8); c.fill();
      c.fillStyle = RED; rrc(c, hx - 5.4, hy + 4.2, 11, 2.4, 1.2); c.fill(); c.fillRect(hx - 4.5, hy + 5, 2.4, 4.6);           // scarf
      c.fillStyle = '#ffd23b'; c.beginPath(); c.moveTo(hx - 4, hy - 4.6); c.lineTo(hx + 4, hy - 4.6); c.lineTo(hx, hy - 11); c.fill(); // party hat
    } else if (kind === 'ginger') {
      c.fillStyle = '#c0712f'; c.beginPath(); c.arc(hx, hy, 5.8, 0, 7); c.arc(hx - 5.6, hy - 2.8, 2.6, 0, 7, true); c.fill('evenodd'); // nibbled ear
      c.strokeStyle = '#fff'; c.lineWidth = 0.9; c.beginPath(); c.arc(hx + 1.6, hy + 1, 2.6, 0.25, Math.PI - 0.25); c.stroke();
      circ(c, hx + 0.4, hy - 1.6, 0.95, '#fff'); circ(c, hx + 3.6, hy - 1.6, 0.95, '#fff');
      c.beginPath(); c.moveTo(hx - 3.4, hy - 4.6); for (var k = 0; k <= 6; k++) c.lineTo(hx - 3.4 + k * 1.3, hy - 4.6 + (k % 2 ? -0.9 : 0)); c.stroke(); // icing hairline
    } else if (kind === 'elf') {
      c.fillStyle = skin; c.beginPath(); c.moveTo(hx - 4.6, hy - 1); c.lineTo(hx - 9, hy - 4.5); c.lineTo(hx - 4.4, hy + 1.6); c.fill();   // pointy ear
      circ(c, hx, hy, 5.2, skin);
      c.strokeStyle = '#1b1b1b'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(hx + 0.4, hy - 0.6); c.lineTo(hx + 2.2, hy - 0.6); c.moveTo(hx + 3.2, hy - 0.6); c.lineTo(hx + 5, hy - 0.6); c.stroke(); // sleepy eyes
      c.strokeStyle = '#a98bb5'; c.lineWidth = 0.6; c.beginPath(); c.arc(hx + 1.3, hy + 0.4, 0.9, 0.2, Math.PI - 0.2); c.arc(hx + 4.1, hy + 0.4, 0.9, 0.2, Math.PI - 0.2); c.stroke(); // eye bags
      c.strokeStyle = '#a0522d'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(hx + 1.5, hy + 3); c.lineTo(hx + 4, hy + 2.8); c.stroke();
      c.fillStyle = '#1F7A4D'; c.beginPath(); c.moveTo(hx - 5.6, hy - 2.6); c.lineTo(hx + 5.6, hy - 2.6); c.quadraticCurveTo(hx + 8, hy - 12, hx + 13, hy - 10); c.closePath(); c.fill();
      c.fillStyle = RED; c.fillRect(hx - 5.8, hy - 3.8, 11.6, 1.8); circ(c, hx + 13, hy - 10, 1.6, '#ffd23b');
    } else if (kind === 'sprout') {
      circ(c, hx, hy, 5.8, '#6aa84f');
      c.strokeStyle = '#3f7a2c'; c.lineWidth = 0.8; c.beginPath(); c.arc(hx - 3, hy, 5, -1.1, 1.1); c.moveTo(hx + 5, hy - 4); c.arc(hx + 3, hy, 4.4, -1.2, 1.2); c.stroke();
      circ(c, hx + 0.8, hy - 0.4, 0.85, '#1b1b1b'); circ(c, hx + 3.8, hy - 0.4, 0.85, '#1b1b1b');
      c.strokeStyle = '#1b1b1b'; c.lineWidth = 0.8; c.beginPath(); c.arc(hx + 2.3, hy + 3.8, 1.8, Math.PI + 0.4, -0.4); c.stroke();   // sad mouth
      circ(c, hx + 4.8, hy + 1.6 + ((t * 0.6) % 1) * 3, 0.7, '#7cc8ff');                                                             // single tear
      c.fillStyle = '#ffd23b'; c.beginPath(); c.moveTo(hx - 3.6, hy - 4.6); c.lineTo(hx + 3.6, hy - 4.6); c.lineTo(hx - 0.5, hy - 12); c.fill();
      circ(c, hx - 1.2, hy - 7, 0.6, RED); circ(c, hx + 0.8, hy - 5.6, 0.6, '#3bb3ff');
    }
  }

  // Draw a whole van at the origin (axle line), facing right.
  function paintVan(c, van, spin, t, mir) {
    // body + band
    c.fillStyle = van.body; rrc(c, -23, -24, 46, 22, 6); c.fill();
    c.fillStyle = van.band; c.fillRect(-23, -6, 46, 4);
    c.save(); rrc(c, -23, -24, 46, 22, 6); c.clip();
    if (van.deco === 'candy') { c.fillStyle = '#fff'; for (var x = -30; x < 26; x += 6) { c.beginPath(); c.moveTo(x, -2); c.lineTo(x + 3, -2); c.lineTo(x + 7, -6); c.lineTo(x + 4, -6); c.fill(); } }
    if (van.deco === 'tinsel') { c.strokeStyle = '#ffd23b'; c.lineWidth = 1.2; c.beginPath(); for (var x2 = -23; x2 <= 23; x2 += 2) c.lineTo(x2, x2 % 4 ? -5.6 : -2.6); c.stroke(); }
    if (van.deco === 'icing') { c.strokeStyle = '#fff'; c.lineWidth = 1.4; c.beginPath(); for (var x3 = -23; x3 <= 23; x3 += 1) c.lineTo(x3, -21.6 + Math.sin(x3 * 0.9) * 1.1); c.stroke();
      c.beginPath(); for (var x4 = -23; x4 <= 23; x4 += 1) c.lineTo(x4, -4 + Math.sin(x4 * 0.9) * 1.1); c.stroke(); }
    if (van.deco === 'snow') { c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 0.7; [[13, -8], [19, -5], [-19, -4.2]].forEach(function (s) {
      c.beginPath(); for (var k = 0; k < 3; k++) { var an = k * Math.PI / 3; c.moveTo(s[0] - Math.cos(an) * 1.8, s[1] - Math.sin(an) * 1.8); c.lineTo(s[0] + Math.cos(an) * 1.8, s[1] + Math.sin(an) * 1.8); } c.stroke(); }); }
    c.restore();
    // window + logo
    c.fillStyle = '#cfe8ff'; rrc(c, 9, -20, 10, 9, 2); c.fill();
    var lg = vanLogo();
    if (lg) { if (mir) { c.save(); c.translate(-13.5, 0); c.scale(-1, 1); c.drawImage(lg, -21, -19.8, 28.5, 13.3); c.restore(); } else c.drawImage(lg, -21, -19.8, 28.5, 13.3); }
    else { c.fillStyle = '#fff'; c.font = '800 8px system-ui'; c.textAlign = 'left'; c.fillText('RLB', -19, -9); }
    // present on the roof
    c.fillStyle = GOLD; c.fillRect(-17, -33, 13, 9); c.fillStyle = '#1F7A4D'; c.fillRect(-12, -33, 3, 9); c.fillRect(-17, -30, 13, 2.5);
    if (van.deco === 'holly') { c.fillStyle = '#2e8b57'; c.beginPath(); c.ellipse(-0.5, -25.2, 3, 1.3, -0.4, 0, 7); c.ellipse(3.6, -25.2, 3, 1.3, 0.4, 0, 7); c.fill(); circ(c, 1.5, -25.8, 1.2, RED); circ(c, 2.9, -24.8, 1.1, RED); }
    paintDriver(c, van.driver, t);
    // fairy lights along the roof line
    if (van.lights) {
      c.strokeStyle = 'rgba(20,20,20,.55)'; c.lineWidth = 0.6; c.beginPath(); c.moveTo(-21, -23.4);
      for (var xl = -21; xl <= 21; xl += 3) c.lineTo(xl, -23.4 + (Math.abs(xl) % 6 === 3 ? 1.4 : 0)); c.stroke();
      for (var b = 0, xb = -19.5; xb <= 20; xb += 6, b++) {
        var on = 0.55 + 0.45 * Math.sin(t * 5 + b * 1.7), col = van.lights[b % van.lights.length];
        c.globalAlpha = on; c.shadowColor = col; c.shadowBlur = 5; circ(c, xb, -21.8, 1.35, col); c.shadowBlur = 0; c.globalAlpha = 1;
      }
    }
    circ(c, 22, -10, 2, GOLD);                                                   // headlight
    [-15, 15].forEach(function (x) {
      circ(c, x, 0, 9, '#0b1830');
      c.strokeStyle = '#9CC7F0'; c.lineWidth = 2; c.beginPath();
      for (var k = 0; k < 3; k++) { var an = spin + k * Math.PI * 2 / 3; c.moveTo(x, 0); c.lineTo(x + Math.cos(an) * 6, Math.sin(an) * 6); } c.stroke();
    });
  }

  function drawCar(parts) {
    var a = parts[0], b = parts[1], cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, ang = Math.atan2(b.y - a.y, b.x - a.x);
    var up = ((parts[2].x - cx) * -Math.sin(ang) + (parts[2].y - cy) * Math.cos(ang)) < 0 ? 1 : -1;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(ang); ctx.scale(1, up);
    paintVan(ctx, myVan(), wheelSpin * up, clock);
    ctx.restore();
  }

  /* ---------- sleigh picker (name screen + settings) ---------- */
  var previews = [];
  function vanCard(van, onPick) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'vcard'; b.dataset.v = van.id;
    var cv2 = document.createElement('canvas'); cv2.className = 'vprev'; b.appendChild(cv2);
    var n = document.createElement('b'); n.textContent = van.emoji + ' ' + van.name; b.appendChild(n);
    var s = document.createElement('small'); s.textContent = van.line; b.appendChild(s);
    b.onclick = function () { onPick(van); };
    previews.push({ cv: cv2, van: van });
    return b;
  }
  function markPicked(root) { [].forEach.call(root.querySelectorAll('.vcard'), function (x) { x.classList.toggle('on', x.dataset.v === myVan().id); }); }
  function pickVan(van, root, quiet) {
    if (me.v === van.id) return;
    me.v = van.id; saveLocal(); markPicked(root);
    if (!quiet) toast(van.emoji + ' ' + van.name + ' is at the wheel!');
    SFX.go(); if (me.name) pushScore(); renderBoard(); if (lob.net) lob.net.patch({ v: me.v });
  }
  function fillPicker(root) {
    root.textContent = '';
    previews = previews.filter(function (p) { return document.body.contains(p.cv); });
    VANS.forEach(function (v) { root.appendChild(vanCard(v, function (van) { pickVan(van, root); })); });
    markPicked(root);
  }
  // animate the little previews that are on screen
  (function previewLoop(t0) {
    requestAnimationFrame(function step(now) {
      var t = (now - t0) / 1000;
      previews = previews.filter(function (p) { return document.body.contains(p.cv); });
      previews.forEach(function (p) {
        var c = p.cv, w = c.clientWidth, h = c.clientHeight; if (!w || !h) return;
        var d = Math.min(window.devicePixelRatio || 1, 2); if (c.width !== Math.round(w * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
        var x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height);
        var s = Math.min(w / 64, h / 58) * d; x.setTransform(s, 0, 0, s, c.width / 2 - 1 * s, c.height - 11 * s);
        x.fillStyle = 'rgba(255,255,255,.9)'; x.fillRect(-40, 9, 80, 3);
        x.translate(0, -Math.abs(Math.sin(t * 4 + p.van.id.length)) * 0.8);
        paintVan(x, p.van, t * 3, t + p.van.id.length);
      });
      requestAnimationFrame(step);
    });
  })(performance.now());
  function settings() {
    modal(function (c, close) {
      mk(c, 'h2', 'xmas', 'Settings');
      mk(c, 'p', '', 'Choose your sleigh. Your driver shows next to your name on the leaderboard.');
      var grid = mk(c, 'div', 'vgrid'); fillPicker(grid);
      var row = mk(c, 'div', 'setrow');
      var snd = mk(row, 'button', '', muted ? '🔇 Sound off' : '🔊 Sound on');
      snd.onclick = function () { muted = !muted; snd.textContent = muted ? '🔇 Sound off' : '🔊 Sound on'; try { localStorage.setItem(KEY + '-mute', muted ? '1' : '0'); } catch (e) {} };
      var nm = mk(row, 'button', '', '✏️ Change name'); nm.onclick = function () { close(); $('name').value = me.name; show('login'); };
      var hp = mk(row, 'button', '', '❓ How to play'); hp.onclick = function () { close(); howToPlay(); };
      var b = mk(c, 'button', 'primary go', 'Done'); b.onclick = close;
    });
  }
  function firstPick() {
    modal(function (c, close) {
      mk(c, 'h2', 'xmas', 'Pick your sleigh!');
      mk(c, 'p', '', 'Seven festive rides, each with its own driver. You can switch any time in ⚙ Settings.');
      var grid = mk(c, 'div', 'vgrid'); fillPicker(grid);
      var b = mk(c, 'button', 'primary go', 'Let’s go!'); b.onclick = function () { if (!me.v) { me.v = 'classic'; saveLocal(); } close(); };
    });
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
    for (var j = floats.length - 1; j >= 0; j--) {
      var fl = floats[j]; fl.life -= dt; if (fl.life <= 0) { floats.splice(j, 1); continue; }
      fl.y -= 22 * dt; ctx.globalAlpha = Math.min(1, fl.life * 1.5); ctx.font = '700 26px "Mountains of Christmas", Georgia, serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 5; ctx.strokeStyle = NAVY; ctx.strokeText(fl.t, fl.x, fl.y); ctx.fillStyle = GOLD; ctx.fillText(fl.t, fl.x, fl.y);
    }
    ctx.globalAlpha = 1;
    if (!L.engine) { ctx.fillStyle = 'rgba(156,199,240,.95)'; ctx.font = '700 12px system-ui'; ctx.textAlign = 'left'; ctx.fillText('❄ ENGINE FROZEN', 12, H - 12); }
    if (blocked > 0) { blocked -= dt; ctx.strokeStyle = 'rgba(205,14,44,' + Math.min(1, blocked * 3) + ')'; ctx.lineWidth = 6; ctx.strokeRect(3, 3, W - 6, H - 6); }
  }

  /* =====================================================================
     CHRISTMAS MARKET LOBBY — live, shared, Firebase Realtime Database
     ===================================================================== */
  var LOBBY_ON = !!window.SLEIGH_FIREBASE;
  var WW = 2000, WH = 1300;
  var EMOTES = ['👋', '😂', '🎄', '❤️', '🎅', '🔥'];
  var lob = { started: false, net: null, me: null, others: {}, keys: {}, joy: { x: 0, y: 0, on: false }, cam: { x: 1000, y: 1100, z: 1 },
    chatOpen: false, log: [], lastSend: 0, lastBeat: 0, lastSay: 0, lastThrow: -9, t: 0, snow: [], ground: null, atDoor: false, joinedAt: 0,
    tracks: [], puffs: [], balls: [], splats: [], floats: [], glows: [], baubles: [], music: false, npc: null, emoteOpen: false };
  var lcv = null, lctx = null, dark = null, dctx = null;

  // ---- the market layout -------------------------------------------------
  var STALLS = [
    { x: 300, y: 210, name: 'Hot Chocolate', ic: '☕', a: '#CD0E2C' }, { x: 560, y: 210, name: 'Mince Pies', ic: '🥧', a: '#1F7A4D' },
    { x: 1340, y: 210, name: 'Gingerbread', ic: '🍪', a: '#CD0E2C' }, { x: 1600, y: 210, name: 'Chestnuts', ic: '🌰', a: '#1F7A4D' },
    { x: 560, y: 1000, name: 'Gift Shop', ic: '🎁', a: '#1F7A4D' }, { x: 300, y: 1000, name: 'Santa’s Grotto', ic: '🎅', a: '#CD0E2C' }
  ];
  var TREE = { x: 1000, y: 600 };
  var RINK = { x: 330, y: 610, rx: 220, ry: 140 };
  var WHEEL = { x: 1640, y: 560 };
  var CAROUSEL = { x: 820, y: 1120 };
  var DEPOT = { x: 1420, y: 960, w: 340, h: 190 };
  var LAMPS = [[760, 420], [1240, 420], [760, 800], [1240, 800], [1000, 300], [1000, 1080], [180, 420], [1850, 420], [180, 850], [1850, 850]];
  var SNOWMEN = [[140, 620], [1880, 640], [1170, 1150], [700, 600]];
  var CANES = [[860, 330], [1140, 330], [860, 910], [1140, 910], [420, 330], [1560, 330], [420, 910], [1560, 910]];
  var GIFTS = [[880, 650], [1120, 660], [1060, 700]];
  var STRINGS = [[[760, 312], [1240, 312]], [[760, 692], [1240, 692]], [[180, 312], [760, 312]], [[1240, 312], [1850, 312]], [[180, 742], [760, 692]], [[1240, 692], [1850, 742]]];
  var PINES = (function () { var p = [], i; for (i = 0; i < 26; i++) p.push([30 + i * 78 + (i % 3) * 9, 70 + (i % 2) * 22, 0.8 + (i * 7 % 5) / 10]);
    for (i = 0; i < 12; i++) { p.push([22 + (i % 2) * 14, 230 + i * 92, 0.75 + (i % 3) / 8]); p.push([WW - 24 - (i % 2) * 14, 230 + i * 92, 0.75 + (i % 4) / 10]); } return p; })();
  function solids() {
    var s = [];
    STALLS.forEach(function (st) { s.push({ x: st.x - 85, y: st.y - 70, w: 170, h: 100 }); });
    s.push({ x: DEPOT.x - DEPOT.w / 2, y: DEPOT.y - DEPOT.h, w: DEPOT.w, h: DEPOT.h - 20 });
    s.push({ x: WHEEL.x - 120, y: WHEEL.y - 30, w: 240, h: 60 });
    return s;
  }
  var SOLIDS = solids();
  var ROUND = [[TREE.x, TREE.y + 40, 75], [CAROUSEL.x, CAROUSEL.y, 95]].concat(SNOWMEN.map(function (s) { return [s[0], s[1], 26]; }));
  function doorZone(x, y) { return Math.abs(x - DEPOT.x) < 70 && y > DEPOT.y - 30 && y < DEPOT.y + 70; }
  function onIce(x, y) { var dx = (x - RINK.x) / RINK.rx, dy = (y - RINK.y) / RINK.ry; return dx * dx + dy * dy < 1; }
  function isBlocked(x, y) {
    if (x < 70 || x > WW - 70 || y < 160 || y > WH - 50) return true;
    for (var i = 0; i < SOLIDS.length; i++) { var s = SOLIDS[i]; if (x > s.x - 20 && x < s.x + s.w + 20 && y > s.y - 10 && y < s.y + s.h + 20) return true; }
    for (var j = 0; j < ROUND.length; j++) if (Math.hypot(x - ROUND[j][0], y - ROUND[j][1]) < ROUND[j][2] + 20) return true;
    return false;
  }

  // ---- golden baubles: a personal treasure hunt ------------------------------
  function bbCount() { return +me.bb || 0; }
  function spawnBauble(b) {
    for (var k = 0; k < 40; k++) { var x = 100 + Math.random() * (WW - 200), y = 180 + Math.random() * (WH - 260); if (!isBlocked(x, y)) { b.x = x; b.y = y; b.on = true; return; } }
  }
  function initBaubles() { lob.baubles = []; for (var i = 0; i < 12; i++) { var b = { on: false, back: 0, ph: Math.random() * 6 }; spawnBauble(b); lob.baubles.push(b); } }

  // ---- networking: Firebase (or a test stand-in that exposes the same API) ----
  function loadScript(src) { return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
  function loadFirebase() {
    if (window.firebase && window.firebase.database) return Promise.resolve();
    var v = 'https://www.gstatic.com/firebasejs/10.12.2/';
    return loadScript(v + 'firebase-app-compat.js').then(function () { return loadScript(v + 'firebase-database-compat.js'); });
  }
  function clean(s, n) { return String(s || '').replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n); }
  function startNet() {
    return loadFirebase().then(function () {
      var fb = window.firebase;
      if (!fb.apps || !fb.apps.length) fb.initializeApp(window.SLEIGH_FIREBASE);
      var db = fb.database(), TS = fb.database.ServerValue.TIMESTAMP, off = 0;
      db.ref('.info/serverTimeOffset').on('value', function (s) { off = +s.val() || 0; });
      var id = (nameId(me.name) || 'elf') + '-' + Math.random().toString(36).slice(2, 7);
      var mine = db.ref('lobby/players/' + id), list = db.ref('lobby/players');
      mine.onDisconnect().remove();
      function upsert(key, v) {
        if (key === id || !v || typeof v !== 'object') return;
        var o = lob.others[key], fresh = !o;
        if (!o) o = lob.others[key] = { x: +v.x || 1000, y: +v.y || 1100, dist: 0, id: key, spin: 0 };
        o.n = clean(v.n, 20) || 'Elf'; o.v = clean(v.v, 20); o.tx = +v.x || o.x; o.ty = +v.y || o.y; o.d = v.d === -1 ? -1 : 1; o.p = !!v.p; o.ts = +v.ts || 0; o.b = +v.b || 0;
        // events carry a server timestamp: play anything recent, skip old ones replayed when we join
        var nowS = Date.now() + off, recent = function (ts) { return nowS - ts < 6000; };
        if (v.m && v.mt && v.mt !== o.mt) { o.m = clean(v.m, 80); o.mt = v.mt; if (recent(v.mt)) { o.mshow = lob.t; addLog(o.n, o.m); } }
        if (v.e && v.et && v.et !== o.et) { o.et = v.et; if (recent(v.et) && EMOTES.indexOf(v.e) >= 0) lob.floats.push({ who: o, e: v.e, t: lob.t }); }
        if (v.sb && v.sbt && v.sbt !== o.sbt) { o.sbt = v.sbt; if (recent(v.sbt)) throwBall(+v.sb.x, +v.sb.y, +v.sb.dx, +v.sb.dy, key); }
        if (v.h && v.ht && v.ht !== o.ht) { o.ht = v.ht; if (recent(v.ht)) { o.spin = 1; splat(o.x, o.y - 20); } }
        if (fresh && lob.t - lob.joinedAt > 3) toast(vanById(o.v).emoji + ' ' + o.n + ' arrived at the market');
      }
      list.on('child_added', function (s) { upsert(s.key, s.val()); });
      list.on('child_changed', function (s) { upsert(s.key, s.val()); });
      list.on('child_removed', function (s) { delete lob.others[s.key]; });
      return {
        id: id,
        now: function () { return Date.now() + off; },
        send: function (st) { return mine.set({ n: me.name.slice(0, 20), v: me.v || 'classic', x: Math.round(st.x), y: Math.round(st.y), d: st.d, p: !!st.p, b: bbCount(), m: '', mt: 0, ts: TS }).catch(function () {}); },
        move: function (st) { return mine.update({ x: Math.round(st.x), y: Math.round(st.y), d: st.d, ts: TS }).catch(function () {}); },
        patch: function (o) { o.ts = TS; return mine.update(o).catch(function () {}); },
        say: function (m) { return mine.update({ m: m, mt: TS, ts: TS }).catch(function () {}); },
        TS: TS
      };
    });
  }

  // ---- entering / leaving --------------------------------------------------
  function enterLobby() {
    show('lobby');
    if (!lob.started) {
      lob.started = true; lob.joinedAt = lob.t; initBaubles();
      lob.me = { x: 1000 + (Math.random() - 0.5) * 120, y: 1150, vx: 0, vy: 0, d: 1, ax: 0, ay: -1, dist: 0, p: false, spin: 0, id: 'me' };
      lob.npc = { x: 1250, y: 560, tx: 1250, ty: 560, d: -1, wait: 0, line: '', lineT: -99, lastLine: -99 };
      $('lobbyStatus').textContent = 'Connecting to the market…';
      startNet().then(function (n) {
        lob.net = n; n.send(lob.me); $('lobbyStatus').textContent = '';
        addLog('🎄', 'Welcome, ' + me.name + '! Drive with the arrow keys or joystick. ❄ throw snowballs, ✨ hunt golden baubles, 💬 chat.');
      }).catch(function () { $('lobbyStatus').textContent = 'Couldn’t reach the market. You can still play Sleigh Run.'; });
    } else if (lob.net) { lob.me.p = false; lob.net.patch({ p: false, v: me.v || 'classic', n: me.name.slice(0, 20) }); }
    if (lob.music) startMusic();
    $('bbPill').textContent = '✨ ' + bbCount();
    lobResize();
  }
  function leaveLobbyToGame() {
    closeChat(); stopMusic();
    if (lob.net) { lob.me.p = true; lob.net.patch({ p: true }); }
    show('menu');
  }
  function addLog(who, text) { lob.log.push({ who: who, text: text, t: lob.t }); if (lob.log.length > 6) lob.log.shift(); renderLog(); }
  function renderLog() {
    var box = $('lobbyLog'); if (!box) return; box.textContent = '';
    lob.log.forEach(function (l) { var d = document.createElement('div'); var b = document.createElement('b'); b.textContent = l.who + ' '; d.appendChild(b); d.appendChild(document.createTextNode(l.text)); box.appendChild(d); });
  }
  function openChat() { lob.chatOpen = true; $('chatbar').classList.add('on'); var i = $('chatin'); i.value = ''; i.focus(); setTimeout(function () { i.focus(); }, 30); }
  function closeChat() { lob.chatOpen = false; var cb = $('chatbar'); if (cb) cb.classList.remove('on'); var i = $('chatin'); if (i) i.blur(); }
  function say(text) {
    text = clean(text, 80); if (!text) return;
    if (lob.t - lob.lastSay < 1.2) { toast('Slow down, Santa’s still reading the last one 😄'); return; }
    lob.lastSay = lob.t; lob.me.m = text; lob.me.mshow = lob.t; addLog(me.name, text);
    if (lob.net) lob.net.say(text);
  }
  function emote(e) {
    if (EMOTES.indexOf(e) < 0) return;
    lob.floats.push({ who: lob.me, e: e, t: lob.t }); toggleEmotes(false);
    if (lob.net) lob.net.patch({ e: e, et: lob.net.TS });
  }
  function toggleEmotes(on) { lob.emoteOpen = on == null ? !lob.emoteOpen : on; $('emoteRow').classList.toggle('on', lob.emoteOpen); }

  // ---- snowballs -----------------------------------------------------------
  function throwBall(x, y, dx, dy, owner) {
    var l = Math.hypot(dx, dy) || 1; lob.balls.push({ x: x, y: y, dx: dx / l, dy: dy / l, t: 0, owner: owner });
    beep([660, 440], 0.04, 'sine', 0.05);
  }
  function myThrow() {
    var m = lob.me; if (!m || lob.t - lob.lastThrow < 0.55) return;
    lob.lastThrow = lob.t;
    var dx = m.ax, dy = m.ay; if (!dx && !dy) { dx = m.d; dy = 0; }
    throwBall(m.x + dx * 30, m.y - 24 + dy * 14, dx, dy, 'me');
    if (lob.net) lob.net.patch({ sb: { x: Math.round(m.x + dx * 30), y: Math.round(m.y - 24 + dy * 14), dx: +dx.toFixed(3), dy: +dy.toFixed(3) }, sbt: lob.net.TS });
  }
  function splat(x, y) {
    for (var i = 0; i < 14; i++) { var a = Math.random() * 6.28, s = 60 + Math.random() * 140; lob.splats.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life: 0.6 + Math.random() * 0.4 }); }
    beep([220, 180], 0.05, 'triangle', 0.06);
  }
  function stepBalls(dt) {
    var all = [lob.me].concat(Object.keys(lob.others).map(function (k) { return lob.others[k]; }));
    lob.balls = lob.balls.filter(function (b) {
      b.t += dt; b.x += b.dx * 520 * dt; b.y += b.dy * 520 * dt;
      if (b.t > 0.95 || isBlocked(b.x, b.y + 20)) { splat(b.x, b.y); return false; }
      for (var i = 0; i < all.length; i++) {
        var p = all[i]; if (!p || (b.owner === 'me' && p === lob.me) || (b.owner !== 'me' && p.id === b.owner)) continue;
        if (Math.hypot(p.x - b.x, (p.y - 20) - b.y) < 36) {
          splat(p.x, p.y - 22);
          if (p === lob.me && b.owner !== 'me') {           // I got hit: spin, and tell everyone
            var by = lob.others[b.owner]; p.spin = 1; p.vx += b.dx * 260; p.vy += b.dy * 260;
            lob.me.m = '❄ Splat! ' + (by ? by.n + ' got me!' : ''); lob.me.mshow = lob.t;
            if (lob.net) lob.net.patch({ h: by ? by.n : '?', ht: lob.net.TS });
          } else if (b.owner === 'me') { p.spin = 1; toast('❄ Direct hit on ' + (p.n || 'someone') + '!'); }
          return false;
        }
      }
      return true;
    });
  }

  // ---- Comet the reindeer --------------------------------------------------
  var COMET = ['Have you tried the ice rink? I can’t stop on it either.', 'The Depot is that way. Drive in and press Enter to deliver presents!',
    'Golden baubles are hidden all over the market ✨', 'Snowball fight? Press Space, or tap ❄. Aim by driving!', 'I’m not Rudolph. People ask a lot.',
    'Mince pies eaten today: 14. Don’t tell Santa.', 'Three stars on a delivery unwraps one of Santa’s Wishes 🎁', 'Lovely sleigh! Very aerodynamic.'];
  function stepNpc(dt) {
    var n = lob.npc; if (!n) return;
    var dx = n.tx - n.x, dy = n.ty - n.y, d = Math.hypot(dx, dy);
    if (d < 6) { n.wait -= dt; if (n.wait <= 0) { for (var k = 0; k < 30; k++) { var x = 200 + Math.random() * 1600, y = 360 + Math.random() * 700; if (!isBlocked(x, y)) { n.tx = x; n.ty = y; break; } } n.wait = 2 + Math.random() * 3; } }
    else { var sp = 70; n.x += dx / d * sp * dt; n.y += dy / d * sp * dt; n.d = dx < 0 ? -1 : 1; n.walk = (n.walk || 0) + dt * 9; }
    var me2 = lob.me; if (me2 && Math.hypot(me2.x - n.x, me2.y - n.y) < 150 && lob.t - n.lastLine > 9) { n.lastLine = lob.t; n.line = COMET[Math.floor(Math.random() * COMET.length)]; n.lineT = lob.t; }
  }

  // ---- update --------------------------------------------------------------
  function lobStep(dt) {
    var m = lob.me; if (!m) return;
    var ix = 0, iy = 0;
    if (!lob.chatOpen) {
      if (lob.keys.ArrowLeft || lob.keys.a) ix -= 1; if (lob.keys.ArrowRight || lob.keys.d) ix += 1;
      if (lob.keys.ArrowUp || lob.keys.w) iy -= 1; if (lob.keys.ArrowDown || lob.keys.s) iy += 1;
    }
    if (lob.joy.on) { ix = lob.joy.x; iy = lob.joy.y; }
    var il = Math.hypot(ix, iy); if (il > 1) { ix /= il; iy /= il; il = 1; }
    if (il > 0.2) { m.ax = ix / il; m.ay = iy / il; }
    if (m.spin > 0) { m.spin -= dt; ix = iy = 0; }
    var ice = onIce(m.x, m.y), acc = ice ? 260 : 1400, top = ice ? 330 : 250, fr = ice ? 0.4 : 9;
    m.vx += ix * acc * dt; m.vy += iy * acc * dt;
    if (!il || m.spin > 0) { m.vx -= m.vx * Math.min(1, fr * dt); m.vy -= m.vy * Math.min(1, fr * dt); }
    var sp = Math.hypot(m.vx, m.vy); if (sp > top) { m.vx *= top / sp; m.vy *= top / sp; }
    var nx = m.x + m.vx * dt, ny = m.y + m.vy * dt, R = 26;
    ROUND.forEach(function (r) { var dx = nx - r[0], dy = ny - r[1], dd = Math.hypot(dx, dy); if (dd < r[2]) { nx = r[0] + dx / dd * r[2]; ny = r[1] + dy / dd * r[2]; } });
    nx = Math.max(70, Math.min(WW - 70, nx)); ny = Math.max(160, Math.min(WH - 50, ny));
    SOLIDS.forEach(function (s) {
      if (nx + R > s.x && nx - R < s.x + s.w && ny > s.y && ny - 10 < s.y + s.h) {
        var l = nx + R - s.x, r = s.x + s.w - (nx - R), u = ny - s.y, dn = s.y + s.h - (ny - 10), mn = Math.min(l, r, u, dn);
        if (mn === l) { nx = s.x - R; m.vx = 0; } else if (mn === r) { nx = s.x + s.w + R; m.vx = 0; } else if (mn === u) { ny = s.y; m.vy = 0; } else { ny = s.y + s.h + 10; m.vy = 0; }
      }
    });
    var moved = Math.hypot(nx - m.x, ny - m.y); m.dist += moved; m.x = nx; m.y = ny;
    if (Math.abs(m.vx) > 8) m.d = m.vx < 0 ? -1 : 1;
    // golden baubles
    lob.baubles.forEach(function (b) {
      if (!b.on) { b.back -= dt; if (b.back <= 0) spawnBauble(b); return; }
      if (Math.hypot(b.x - m.x, b.y - (m.y - 10)) < 40) {
        b.on = false; b.back = 25 + Math.random() * 20; me.bb = bbCount() + 1; saveLocal();
        $('bbPill').textContent = '✨ ' + me.bb; beep([1568, 2093, 2637], 0.05, 'sine', 0.09);
        for (var i = 0; i < 16; i++) { var a = i / 16 * 6.28; lob.puffs.push({ x: b.x, y: b.y, vx: Math.cos(a) * 120, vy: Math.sin(a) * 120, r: 3, life: 0.7, gold: true }); }
        if ([10, 25, 50, 100].indexOf(me.bb) >= 0) { toast('✨ ' + me.bb + ' golden baubles! Santa is impressed.'); confetti(80, [GOLD, '#fff3c4', '#ffffff']); }
        if (lob.net) lob.net.patch({ b: me.bb });
      }
    });
    // network: positions a few times a second while moving, heartbeat otherwise
    if (lob.net && ((sp > 6 && lob.t - lob.lastSend > 0.14) || lob.t - lob.lastBeat > 12)) { lob.lastSend = lob.lastBeat = lob.t; lob.net.move(m); }
    // everyone: glide, spin, leave tracks and kick up snow
    var now = lob.net ? lob.net.now() : 0;
    Object.keys(lob.others).forEach(function (k) {
      var o = lob.others[k]; if (o.ts && now - o.ts > 60000) { delete lob.others[k]; return; }
      var px = o.x, py = o.y, f = Math.min(1, dt * 8); o.x += (o.tx - o.x) * f; o.y += (o.ty - o.y) * f;
      o.sp = Math.hypot(o.x - px, o.y - py) / Math.max(dt, 0.001); o.dist += Math.hypot(o.x - px, o.y - py); if (o.spin > 0) o.spin -= dt;
    });
    m.sp = sp;
    [m].concat(Object.keys(lob.others).map(function (k) { return lob.others[k]; })).forEach(function (p) {
      if (!p.lt || Math.hypot(p.x - p.lt[0], p.y - p.lt[1]) > 12) {
        if (p.lt && !p.p) lob.tracks.push({ x1: p.lt[0], y1: p.lt[1], x2: p.x, y2: p.y, t: lob.t, ice: onIce(p.x, p.y) });
        p.lt = [p.x, p.y];
      }
      if (p.sp > 140 && Math.random() < dt * 30) lob.puffs.push({ x: p.x - p.d * 22 + (Math.random() - 0.5) * 10, y: p.y + 6, vx: -p.d * 30, vy: -20 - Math.random() * 30, r: 3 + Math.random() * 3, life: 0.6 });
    });
    if (lob.tracks.length > 900) lob.tracks.splice(0, lob.tracks.length - 900);
    lob.tracks = lob.tracks.filter(function (tr) { return lob.t - tr.t < 14; });
    lob.puffs = lob.puffs.filter(function (q) { q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 40 * dt; q.r += dt * 6; return q.life > 0; });
    lob.splats = lob.splats.filter(function (q) { q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 400 * dt; return q.life > 0; });
    lob.floats = lob.floats.filter(function (f2) { return lob.t - f2.t < 2.2; });
    stepBalls(dt); stepNpc(dt);
    // the Delivery Depot door
    var at = doorZone(m.x, m.y);
    if (at !== lob.atDoor) { lob.atDoor = at; $('doorHint').classList.toggle('on', at); }
    // camera
    var z = lob.cam.z, vw = lcv.clientWidth / z, vh = lcv.clientHeight / z;
    lob.cam.x += (Math.max(vw / 2, Math.min(WW - vw / 2, m.x)) - lob.cam.x) * Math.min(1, dt * 6);
    lob.cam.y += (Math.max(vh / 2, Math.min(WH - vh / 2, m.y - 30)) - lob.cam.y) * Math.min(1, dt * 6);
    $('lobbyCount').textContent = '🎄 ' + (Object.keys(lob.others).length + 1) + (lcv.clientWidth < 520 ? ' here' : ' in the market');
  }

  // ---- drawing helpers -------------------------------------------------------
  function glow(x, y, r, col, a) { lob.glows.push([x, y, r, col, a == null ? 1 : a]); }
  function bulbs(c, pts, t, cols) {
    for (var i = 0; i < pts.length; i++) {
      var col = cols[i % cols.length], on = 0.5 + 0.5 * Math.sin(t * 4 + i * 1.3);
      circ(c, pts[i][0], pts[i][1], 3.6, col); glow(pts[i][0], pts[i][1], 9 + on * 7, col, 0.5 + on * 0.5);
    }
  }
  function buildGround() {
    var g = document.createElement('canvas'); g.width = WW; g.height = WH; var c = g.getContext('2d');
    var gr = c.createLinearGradient(0, 0, 0, WH); gr.addColorStop(0, '#dfe9f6'); gr.addColorStop(1, '#f4f8fd'); c.fillStyle = gr; c.fillRect(0, 0, WW, WH);
    for (var i = 0; i < 160; i++) { var x = Math.random() * WW, y = Math.random() * WH, r = 40 + Math.random() * 120; var sg = c.createRadialGradient(x, y, 0, x, y, r);
      sg.addColorStop(0, 'rgba(255,255,255,.55)'); sg.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = sg; c.fillRect(x - r, y - r, r * 2, r * 2); }
    for (var j = 0; j < 3200; j++) { c.fillStyle = 'rgba(150,175,210,' + (Math.random() * 0.16) + ')'; c.fillRect(Math.random() * WW, Math.random() * WH, 2, 2); }
    function cobble(path) { c.save(); path(); c.clip(); c.fillStyle = '#cfc7bb'; c.fillRect(0, 0, WW, WH);
      for (var y = 0; y < WH; y += 16) for (var x = (y / 16 % 2) * 12; x < WW; x += 24) { var sh = 190 + Math.random() * 30 | 0; c.fillStyle = 'rgb(' + sh + ',' + (sh - 8) + ',' + (sh - 20) + ')'; rrc(c, x + 1, y + 1, 21, 13, 4); c.fill();
        c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(x + 3, y + 2, 15, 2); if (Math.random() < 0.25) { c.fillStyle = 'rgba(255,255,255,.75)'; rrc(c, x + 2, y + 1, 10 + Math.random() * 10, 6, 3); c.fill(); } }
      c.restore(); }
    cobble(function () { c.beginPath(); c.rect(80, 330, WW - 160, 160); c.rect(80, 760, WW - 160, 160); c.rect(920, 150, 160, WH - 150); c.arc(TREE.x, TREE.y + 40, 230, 0, 7); });
    // soft snow banks along the path edges
    c.fillStyle = 'rgba(255,255,255,.9)';
    [[80, 330, WW - 160], [80, 490, WW - 160], [80, 760, WW - 160], [80, 920, WW - 160]].forEach(function (e) { for (var x = e[0]; x < e[0] + e[2]; x += 26) { if (x > 900 && x < 1100) continue; c.beginPath(); c.arc(x, e[1], 7 + (x * 13 % 7), 0, 7); c.fill(); } });
    // ice rink
    c.save(); c.beginPath(); c.ellipse(RINK.x, RINK.y, RINK.rx, RINK.ry, 0, 0, 7); var ig = c.createRadialGradient(RINK.x - 60, RINK.y - 50, 20, RINK.x, RINK.y, RINK.rx);
    ig.addColorStop(0, '#f4fcff'); ig.addColorStop(1, '#8fc6ec'); c.fillStyle = ig; c.fill(); c.clip();
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 2; for (var k = 0; k < 18; k++) { c.beginPath(); c.ellipse(RINK.x + (k * 37 % 160) - 80, RINK.y + (k * 23 % 110) - 55, 60, 18, 0.3, 0.4, 2.2); c.stroke(); }
    c.restore(); c.strokeStyle = '#ffffff'; c.lineWidth = 10; c.beginPath(); c.ellipse(RINK.x, RINK.y, RINK.rx, RINK.ry, 0, 0, 7); c.stroke();
    c.strokeStyle = '#CD0E2C'; c.lineWidth = 4; c.setLineDash([14, 14]); c.stroke(); c.setLineDash([]);
    c.fillStyle = '#00245D'; c.font = '800 22px system-ui'; c.textAlign = 'center'; c.fillText('⛸ ICE RINK · slippery!', RINK.x, RINK.y + RINK.ry + 36);
    c.fillStyle = 'rgba(0,36,93,.5)'; c.font = '900 28px system-ui'; c.fillText('RLB DIGITAL CHRISTMAS MARKET', 1000, 1262);
    lob.ground = g;
  }
  function drawPine(c, x, y, s) {
    c.fillStyle = 'rgba(0,0,0,.12)'; c.beginPath(); c.ellipse(x, y + 4, 30 * s, 8 * s, 0, 0, 7); c.fill();
    c.fillStyle = '#5a3a22'; c.fillRect(x - 5 * s, y - 14 * s, 10 * s, 16 * s);
    [[0, 64, 50], [34, 50, 42], [64, 34, 34]].forEach(function (tr, i) { var by = y - 10 * s - tr[0] * s;
      c.fillStyle = i % 2 ? '#1b5e3f' : '#1f6e48'; c.beginPath(); c.moveTo(x - tr[1] / 2 * s, by); c.lineTo(x, by - tr[2] * s); c.lineTo(x + tr[1] / 2 * s, by); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.moveTo(x - tr[1] / 2 * s, by); c.quadraticCurveTo(x, by - 9 * s, x + tr[1] / 2 * s, by); c.quadraticCurveTo(x, by - 3 * s, x - tr[1] / 2 * s, by); c.fill(); });
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(x - 7 * s, y - 112 * s); c.lineTo(x, y - 124 * s); c.lineTo(x + 7 * s, y - 112 * s); c.fill();
  }
  function drawStall(c, s, t) {
    var x = s.x - 85, y = s.y - 70;
    c.fillStyle = 'rgba(0,0,0,.14)'; c.beginPath(); c.ellipse(s.x, s.y + 32, 98, 16, 0, 0, 7); c.fill();
    var wg = c.createLinearGradient(0, y + 20, 0, y + 130); wg.addColorStop(0, '#9a6640'); wg.addColorStop(1, '#6e4529'); c.fillStyle = wg; c.fillRect(x + 6, y + 20, 158, 110);
    c.fillStyle = 'rgba(0,0,0,.18)'; for (var i = 0; i < 6; i++) c.fillRect(x + 6, y + 30 + i * 18, 158, 2);
    var ig = c.createLinearGradient(0, y + 50, 0, y + 94); ig.addColorStop(0, '#ffe7b0'); ig.addColorStop(1, '#f6c978'); c.fillStyle = ig; c.fillRect(x + 20, y + 50, 130, 44);
    c.fillStyle = '#d9b98a'; c.fillRect(x + 14, y + 92, 142, 10);
    for (var k = 0; k < 8; k++) { c.fillStyle = k % 2 ? '#ffffff' : s.a; c.beginPath(); c.moveTo(x + k * 21.25, y + 14); c.lineTo(x + (k + 1) * 21.25, y + 14); c.lineTo(x + (k + 1) * 21.25, y + 40); c.arc(x + (k + 0.5) * 21.25, y + 40, 10.6, 0, Math.PI); c.closePath(); c.fill(); }
    c.fillStyle = '#5a3a22'; c.beginPath(); c.moveTo(x - 6, y + 16); c.lineTo(s.x, y - 30); c.lineTo(x + 176, y + 16); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(x - 10, y + 14); c.lineTo(s.x, y - 36); c.lineTo(x + 180, y + 14); c.lineTo(x + 170, y + 20); c.lineTo(s.x, y - 25); c.lineTo(x, y + 20); c.fill();
    for (var d2 = 0; d2 < 7; d2++) { c.beginPath(); c.moveTo(x + 4 + d2 * 26, y + 18); c.lineTo(x + 10 + d2 * 26, y + 18); c.lineTo(x + 7 + d2 * 26, y + 27 + (d2 % 2) * 5); c.fill(); }   // icicles
    c.font = '26px system-ui'; c.textAlign = 'center'; c.fillText(s.ic + ' ' + s.ic, s.x, y + 82);
    c.fillStyle = '#00245D'; rrc(c, s.x - 72, y - 6, 144, 26, 7); c.fill(); c.strokeStyle = GOLD; c.lineWidth = 1.5; c.stroke(); c.fillStyle = '#fff'; c.font = '800 14px system-ui'; c.fillText(s.name, s.x, y + 12);
    var pts = []; for (var j = 0; j <= 10; j++) pts.push([x - 6 + j * 18.2, y + 16 + Math.sin(j / 10 * Math.PI) * 8]);
    bulbs(c, pts, t + s.x, ['#ffd23b', '#ff3b3b', '#3bd16f', '#3bb3ff']);
    glow(s.x, y + 72, 120, '#ffcf73', 0.55);
  }
  function drawTree(c, t) {
    var x = TREE.x, y = TREE.y + 40;
    c.fillStyle = 'rgba(0,0,0,.18)'; c.beginPath(); c.ellipse(x, y + 4, 95, 22, 0, 0, 7); c.fill();
    c.fillStyle = '#6b4226'; c.fillRect(x - 14, y - 40, 28, 44);
    [[0, 170, 95], [60, 140, 75], [115, 108, 58], [165, 74, 42]].forEach(function (tier, i) {
      var by = y - 30 - tier[0], tg = c.createLinearGradient(x - tier[1] / 2, 0, x + tier[1] / 2, 0); tg.addColorStop(0, '#1a6a43'); tg.addColorStop(0.5, '#23875a'); tg.addColorStop(1, '#165a39'); c.fillStyle = tg;
      c.beginPath(); c.moveTo(x - tier[1] / 2 - 10, by); c.lineTo(x, by - tier[2] - 30); c.lineTo(x + tier[1] / 2 + 10, by); c.closePath(); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.moveTo(x - tier[1] / 2 - 10, by); c.quadraticCurveTo(x, by - 14, x + tier[1] / 2 + 10, by); c.lineTo(x + tier[1] / 2 + 2, by + 4); c.quadraticCurveTo(x, by - 6, x - tier[1] / 2 - 2, by + 4); c.fill();
    });
    [[-40, -70, RED], [36, -90, GOLD], [-20, -140, '#3bb3ff'], [24, -170, RED], [-8, -210, GOLD], [52, -40, '#3bb3ff'], [-58, -36, GOLD]].forEach(function (b) { circ(c, x + b[0], y + b[1], 6, b[2]); circ(c, x + b[0] - 2, y + b[1] - 2, 2, 'rgba(255,255,255,.7)'); });
    var pts = []; for (var i = 0; i < 40; i++) { var h = (i * 0.618) % 1, yy = y - 40 - h * 230, w = (1 - h) * 85 + 8; pts.push([x + Math.sin(i * 2.4) * w * 0.9, yy]); }
    bulbs(c, pts, t, ['#ff3b3b', '#ffd23b', '#3bb3ff', '#ffffff', '#ff7ad9']);
    c.fillStyle = GOLD; c.beginPath();
    for (var k = 0; k < 10; k++) { var an = -Math.PI / 2 + k * Math.PI / 5, rad = k % 2 ? 9 : 22; c.lineTo(x + Math.cos(an) * rad, y - 300 + Math.sin(an) * rad); } c.fill();
    glow(x, y - 300, 70 + 10 * Math.sin(t * 2), GOLD, 0.9); glow(x, y - 120, 260, '#ffe2a8', 0.5);
  }
  function drawWheel(c, t) {
    var x = WHEEL.x, y = WHEEL.y - 170, r = 150;
    c.strokeStyle = '#6d7f9f'; c.lineWidth = 9; c.beginPath(); c.moveTo(x - 90, WHEEL.y + 10); c.lineTo(x, y); c.lineTo(x + 90, WHEEL.y + 10); c.stroke();
    c.strokeStyle = '#c8d3e6'; c.lineWidth = 5; c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); c.lineWidth = 2; c.beginPath(); c.arc(x, y, r - 18, 0, 7); c.stroke();
    var rot = t * 0.25, pts = [];
    for (var i = 0; i < 12; i++) { var a = rot + i * Math.PI / 6, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      c.strokeStyle = 'rgba(200,211,230,.8)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y); c.lineTo(px, py); c.stroke(); pts.push([px, py]);
      c.fillStyle = ['#CD0E2C', '#1F7A4D', '#00245D', '#F2C14E'][i % 4]; rrc(c, px - 15, py + 4, 30, 24, 7); c.fill(); c.fillStyle = 'rgba(255,240,200,.85)'; c.fillRect(px - 10, py + 9, 20, 7); c.fillStyle = '#7a8ba8'; c.fillRect(px - 1, py, 2, 6); }
    bulbs(c, pts, t, ['#ffd23b', '#ffffff', '#ff7ad9']); circ(c, x, y, 12, '#7a8ba8'); glow(x, y, 230, '#ffd9a0', 0.35);
  }
  function drawCarousel(c, t) {
    var x = CAROUSEL.x, y = CAROUSEL.y;
    c.fillStyle = 'rgba(0,0,0,.16)'; c.beginPath(); c.ellipse(x, y + 6, 100, 24, 0, 0, 7); c.fill();
    c.fillStyle = '#efe3c8'; c.beginPath(); c.ellipse(x, y, 92, 20, 0, 0, 7); c.fill(); c.fillStyle = '#c9a86a'; c.fillRect(x - 92, y - 4, 184, 8);
    for (var i = 0; i < 6; i++) { var a = t * 0.8 + i * Math.PI / 3, px = x + Math.cos(a) * 70, py = y + Math.sin(a) * 14, bob = Math.sin(t * 3 + i) * 6;
      c.fillStyle = '#d8d0bf'; c.fillRect(px - 1.5, y - 110, 3, 110 - (y - py));
      c.fillStyle = ['#ffffff', '#CD0E2C', '#F2C14E'][i % 3]; c.beginPath(); c.ellipse(px, py - 40 + bob, 16, 9, 0, 0, 7); c.fill(); circ(c, px + 14 * Math.sign(Math.cos(a + 1.57) || 1), py - 50 + bob, 6, c.fillStyle); }
    c.fillStyle = '#CD0E2C'; c.beginPath(); c.moveTo(x - 100, y - 108); c.lineTo(x, y - 160); c.lineTo(x + 100, y - 108); c.fill();
    for (var k = 0; k < 10; k++) { c.fillStyle = k % 2 ? '#fff' : '#CD0E2C'; c.beginPath(); c.arc(x - 90 + k * 20, y - 108, 10, 0, Math.PI); c.fill(); }
    var pts = []; for (var j = 0; j <= 10; j++) pts.push([x - 100 + j * 20, y - 106]); bulbs(c, pts, t, ['#ffd23b', '#ffffff']); circ(c, x, y - 162, 6, GOLD); glow(x, y - 70, 150, '#ffd9a0', 0.45);
  }
  function drawDepot(c, t) {
    var x = DEPOT.x - DEPOT.w / 2, y = DEPOT.y - DEPOT.h, w = DEPOT.w, h = DEPOT.h;
    c.fillStyle = 'rgba(0,0,0,.18)'; c.beginPath(); c.ellipse(DEPOT.x, DEPOT.y + 6, w / 2 + 20, 22, 0, 0, 7); c.fill();
    var bg = c.createLinearGradient(0, y + 30, 0, y + h); bg.addColorStop(0, '#0b3478'); bg.addColorStop(1, '#00245D'); c.fillStyle = bg; c.fillRect(x, y + 30, w, h - 30);
    c.fillStyle = '#fff'; c.fillRect(x - 10, y + 18, w + 20, 16); c.fillStyle = '#CD0E2C'; c.fillRect(x - 10, y + 30, w + 20, 6);
    var lg = vanLogo(); if (lg) c.drawImage(lg, DEPOT.x - 75, y + 46, 150, 70);
    [[x + 30, y + 60], [x + w - 80, y + 60]].forEach(function (wn) { c.fillStyle = '#ffd98a'; rrc(c, wn[0], wn[1], 50, 36, 4); c.fill(); c.fillStyle = '#00245D'; c.fillRect(wn[0] + 24, wn[1], 2, 36); glow(wn[0] + 25, wn[1] + 18, 60, '#ffcf73', 0.6); });
    var open = lob.atDoor ? 1 : 0; c.fillStyle = '#ffcf73'; c.fillRect(DEPOT.x - 60, DEPOT.y - 74, 120, 74);
    c.fillStyle = '#c8d3e6'; var dh = 74 * (1 - open * 0.8); c.fillRect(DEPOT.x - 60, DEPOT.y - 74, 120, dh);
    c.fillStyle = '#9fb0cc'; for (var i = 1; i < 6; i++) if (i * 13 < dh) c.fillRect(DEPOT.x - 60, DEPOT.y - 74 + i * 13, 120, 2);
    if (open) glow(DEPOT.x, DEPOT.y - 30, 110, '#ffcf73', 0.9);
    c.fillStyle = GOLD; c.font = '900 15px system-ui'; c.textAlign = 'center'; c.fillText('🎮 SLEIGH RUN · DELIVERIES', DEPOT.x, y + 132);
    var pts = []; for (var j = 0; j <= 18; j++) pts.push([x - 10 + j * (w + 20) / 18, y + 16]); bulbs(c, pts, t, ['#ff3b3b', '#3bd16f', '#ffd23b']);
    c.fillStyle = '#fff'; rrc(c, x - 14, y + 6, w + 28, 14, 7); c.fill();
    var bob = Math.sin(t * 4) * 5; c.fillStyle = GOLD; c.beginPath(); c.moveTo(DEPOT.x - 12, DEPOT.y + 34 + bob); c.lineTo(DEPOT.x + 12, DEPOT.y + 34 + bob); c.lineTo(DEPOT.x, DEPOT.y + 18 + bob); c.fill();
    glow(DEPOT.x, DEPOT.y + 26 + bob, 30, GOLD, 0.8);
  }
  function drawLamp(c, l) {
    var x = l[0], y = l[1];
    c.fillStyle = 'rgba(0,0,0,.14)'; c.beginPath(); c.ellipse(x, y, 14, 5, 0, 0, 7); c.fill();
    c.fillStyle = '#1b2433'; c.fillRect(x - 3, y - 90, 6, 90); c.fillRect(x - 6, y - 4, 12, 6);
    c.fillStyle = '#1F7A4D'; c.beginPath(); c.arc(x, y - 60, 12, 0, 7); c.fill(); circ(c, x - 5, y - 64, 3, RED); circ(c, x + 5, y - 58, 3, RED);
    c.fillStyle = RED; c.beginPath(); c.moveTo(x, y - 48); c.lineTo(x - 6, y - 40); c.lineTo(x + 6, y - 40); c.fill();
    c.fillStyle = '#ffe9a8'; rrc(c, x - 9, y - 108, 18, 20, 4); c.fill();
    c.fillStyle = '#1b2433'; c.fillRect(x - 12, y - 112, 24, 5); c.fillStyle = '#fff'; rrc(c, x - 13, y - 116, 26, 5, 2.5); c.fill();
    glow(x, y - 98, 26, '#fff1c2', 1); glow(x, y - 20, 150, '#ffd98a', 0.55);
  }
  function drawSnowman(c, s, t) {
    var x = s[0], y = s[1];
    c.fillStyle = 'rgba(0,0,0,.14)'; c.beginPath(); c.ellipse(x, y + 4, 26, 7, 0, 0, 7); c.fill();
    circ(c, x, y - 16, 22, '#ffffff'); circ(c, x, y - 48, 16, '#ffffff'); circ(c, x, y - 74, 12, '#ffffff');
    c.strokeStyle = '#d4e3f3'; c.lineWidth = 1; [[y - 16, 22], [y - 48, 16], [y - 74, 12]].forEach(function (b) { c.beginPath(); c.arc(x, b[0], b[1], 0.3, 2.8); c.stroke(); });
    circ(c, x - 4, y - 77, 1.8, '#1b1b1b'); circ(c, x + 4, y - 77, 1.8, '#1b1b1b');
    c.fillStyle = '#ff8a1f'; c.beginPath(); c.moveTo(x, y - 73); c.lineTo(x + 13, y - 71); c.lineTo(x, y - 70); c.fill();
    circ(c, x, y - 52, 2, '#1b1b1b'); circ(c, x, y - 42, 2, '#1b1b1b');
    c.fillStyle = RED; c.fillRect(x - 14, y - 64, 28, 6); c.fillRect(x + 6, y - 62, 6, 16);
    c.fillStyle = '#1b1b1b'; c.fillRect(x - 11, y - 88, 22, 3); c.fillRect(x - 7, y - 102, 14, 15);
    c.strokeStyle = '#6b4226'; c.lineWidth = 2; c.beginPath(); c.moveTo(x - 14, y - 50); c.lineTo(x - 32, y - 62 + Math.sin(t * 2 + x) * 3); c.moveTo(x + 14, y - 50); c.lineTo(x + 30, y - 60); c.stroke();
  }
  function drawCane(c, k) {
    var x = k[0], y = k[1];
    c.save(); c.lineCap = 'round'; c.lineWidth = 7; c.strokeStyle = '#fff'; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - 46); c.arc(x + 9, y - 46, 9, Math.PI, 0); c.stroke();
    c.strokeStyle = RED; c.lineWidth = 7; c.setLineDash([5, 6]); c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - 46); c.arc(x + 9, y - 46, 9, Math.PI, 0); c.stroke(); c.restore();
  }
  function drawGifts(c, g) {
    var x = g[0], y = g[1];
    [[-14, 0, 26, 20, RED, GOLD], [10, 0, 22, 16, '#1F7A4D', RED], [-2, -18, 18, 16, GOLD, '#1F7A4D']].forEach(function (b) {
      c.fillStyle = b[4]; c.fillRect(x + b[0], y + b[1] - b[3], b[2], b[3]); c.fillStyle = b[5]; c.fillRect(x + b[0] + b[2] / 2 - 2, y + b[1] - b[3], 4, b[3]); c.fillRect(x + b[0], y + b[1] - b[3] / 2 - 2, b[2], 4); });
  }
  function drawComet(c, n, t) {
    var x = n.x, y = n.y, d = n.d, w = n.walk || 0;
    c.save(); c.translate(x, y); c.scale(d, 1);
    c.fillStyle = 'rgba(0,0,0,.16)'; c.beginPath(); c.ellipse(0, 4, 30, 7, 0, 0, 7); c.fill();
    c.strokeStyle = '#6b4226'; c.lineWidth = 4; c.lineCap = 'round';
    [[-16, 0], [-10, 3.1], [12, 1.5], [18, 4.6]].forEach(function (l) { c.beginPath(); c.moveTo(l[0], -22); c.lineTo(l[0] + Math.sin(w + l[1]) * 5, 0); c.stroke(); });
    c.fillStyle = '#9a6640'; c.beginPath(); c.ellipse(0, -28, 26, 13, 0, 0, 7); c.fill();
    c.fillStyle = '#e8d2b5'; c.beginPath(); c.ellipse(-2, -22, 16, 6, 0, 0, 7); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(-26, -32, 5, 0, 7); c.fill();
    c.fillStyle = '#9a6640'; c.beginPath(); c.moveTo(18, -34); c.lineTo(26, -52); c.lineTo(32, -48); c.lineTo(26, -32); c.fill();
    c.beginPath(); c.ellipse(32, -56, 11, 9, 0.3, 0, 7); c.fill();
    c.fillStyle = '#c9986a'; c.beginPath(); c.ellipse(40, -53, 6, 5, 0, 0, 7); c.fill(); circ(c, 45, -54, 3, '#2a1a12');
    circ(c, 33, -60, 1.8, '#1b1b1b');
    c.strokeStyle = '#7a5030'; c.lineWidth = 2.2; c.beginPath(); c.moveTo(28, -64); c.lineTo(22, -80); c.moveTo(24, -74); c.lineTo(16, -78); c.moveTo(33, -64); c.lineTo(38, -82); c.moveTo(36, -75); c.lineTo(44, -79); c.stroke();
    c.fillStyle = '#3bd16f'; rrc(c, 20, -46, 14, 5, 2); c.fill(); circ(c, 27, -41, 3, GOLD);
    c.restore();
  }
  function wrap(c, text, maxW) {
    var words = text.split(' '), lines = [], line = '';
    words.forEach(function (w) { var test = line ? line + ' ' + w : w; if (c.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test; });
    if (line) lines.push(line); return lines.slice(0, 3);
  }
  function bubble(c, x, y, text, alpha) {
    c.globalAlpha = alpha; c.font = '600 15px system-ui'; c.textAlign = 'center';
    var lines = wrap(c, text, 210), bw = 0; lines.forEach(function (l) { bw = Math.max(bw, c.measureText(l).width); }); bw += 22; var bh = lines.length * 19 + 14, by = y - bh;
    c.fillStyle = '#fff'; c.shadowColor = 'rgba(0,0,0,.3)'; c.shadowBlur = 10; rrc(c, x - bw / 2, by, bw, bh, 12); c.fill(); c.shadowBlur = 0;
    c.beginPath(); c.moveTo(x - 8, by + bh - 1); c.lineTo(x + 8, by + bh - 1); c.lineTo(x, by + bh + 10); c.fill();
    c.fillStyle = '#00245D'; lines.forEach(function (l, i) { c.fillText(l, x, by + 24 + i * 19); }); c.globalAlpha = 1;
  }
  function drawVanAt(c, p, isMe, t) {
    c.save(); c.translate(p.x, p.y);
    c.fillStyle = 'rgba(0,0,0,.2)'; c.beginPath(); c.ellipse(0, 12, 42, 9, 0, 0, 7); c.fill();
    if (p.p) c.globalAlpha = 0.5;
    var spin = p.spin > 0 ? Math.sin(p.spin * 18) * 0.35 : 0, bounce = p.sp > 30 ? Math.abs(Math.sin(p.dist / 14)) * 1.5 : 0;
    c.save(); c.translate(0, 2 - bounce); c.rotate(spin); c.scale(1.7 * (p.d === -1 ? -1 : 1), 1.7); paintVan(c, vanById(isMe ? me.v : p.v), p.dist / 9, t + (p.x % 7), p.d === -1); c.restore();
    c.globalAlpha = 1; c.restore();
    if (!p.p) { glow(p.x + p.d * 40, p.y - 14, 46, '#fff4c8', 0.7); glow(p.x + p.d * 90, p.y - 6, 70, '#fff4c8', 0.35); glow(p.x - p.d * 39, p.y - 12, 14, '#ff3b3b', 0.7); }
  }
  // name tags, bubbles and emotes sit above the evening light
  function drawLabels(c, p, isMe, t) {
    var tag = vanById(isMe ? me.v : p.v).emoji + ' ' + (isMe ? me.name : p.n) + ((isMe ? bbCount() : p.b) ? ' ✨' + (isMe ? bbCount() : p.b) : '') + (p.p ? ' · 🎮 delivering' : '');
    c.font = '700 14px system-ui'; c.textAlign = 'center'; var tw = c.measureText(tag).width + 16;
    c.fillStyle = isMe ? 'rgba(205,14,44,.95)' : 'rgba(0,36,93,.9)'; rrc(c, p.x - tw / 2, p.y + 24, tw, 22, 11); c.fill(); c.fillStyle = '#fff'; c.fillText(tag, p.x, p.y + 40);
    if (p.m && p.mshow != null && t - p.mshow < 7) bubble(c, p.x, p.y - 96, p.m, Math.min(1, (7 - (t - p.mshow)) / 0.8));
  }
  function lobDraw() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2), c = lctx, z = lob.cam.z, W2 = lcv.clientWidth, H2 = lcv.clientHeight, t = lob.t;
    var ox = W2 / 2 - lob.cam.x * z, oy = H2 / 2 - lob.cam.y * z;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = '#dfe9f6'; c.fillRect(0, 0, W2, H2);
    c.setTransform(dpr * z, 0, 0, dpr * z, dpr * ox, dpr * oy);
    if (!lob.ground) buildGround();
    c.drawImage(lob.ground, 0, 0);
    lob.glows = [];
    // tyre tracks
    c.lineCap = 'round';
    lob.tracks.forEach(function (tr) { var a = Math.max(0, 1 - (t - tr.t) / 14) * (tr.ice ? 0.35 : 0.22); c.strokeStyle = 'rgba(90,110,140,' + a + ')'; c.lineWidth = 4;
      c.beginPath(); c.moveTo(tr.x1 - 14, tr.y1 + 9); c.lineTo(tr.x2 - 14, tr.y2 + 9); c.moveTo(tr.x1 + 14, tr.y1 + 9); c.lineTo(tr.x2 + 14, tr.y2 + 9); c.stroke(); });
    // golden baubles
    lob.baubles.forEach(function (b) { if (!b.on) return; var by = b.y + Math.sin(t * 3 + b.ph) * 4;
      c.fillStyle = 'rgba(0,0,0,.12)'; c.beginPath(); c.ellipse(b.x, b.y + 14, 9, 3, 0, 0, 7); c.fill();
      var bgr = c.createRadialGradient(b.x - 3, by - 3, 1, b.x, by, 10); bgr.addColorStop(0, '#fff6c4'); bgr.addColorStop(1, '#d99a12'); c.fillStyle = bgr; c.beginPath(); c.arc(b.x, by, 10, 0, 7); c.fill();
      c.fillStyle = '#b8891c'; c.fillRect(b.x - 3, by - 13, 6, 4); glow(b.x, by, 30 + Math.sin(t * 5 + b.ph) * 6, GOLD, 0.9); });
    // everything that stands up, sorted by depth
    var items = [];
    PINES.forEach(function (p) { items.push({ y: p[1], f: function () { drawPine(c, p[0], p[1], p[2]); } }); });
    items.push({ y: WHEEL.y, f: function () { drawWheel(c, t); } });
    items.push({ y: CAROUSEL.y, f: function () { drawCarousel(c, t); } });
    STALLS.forEach(function (s) { items.push({ y: s.y + 30, f: function () { drawStall(c, s, t); } }); });
    items.push({ y: TREE.y + 40, f: function () { drawTree(c, t); } });
    items.push({ y: DEPOT.y, f: function () { drawDepot(c, t); } });
    LAMPS.forEach(function (l) { items.push({ y: l[1], f: function () { drawLamp(c, l); } }); });
    SNOWMEN.forEach(function (s) { items.push({ y: s[1], f: function () { drawSnowman(c, s, t); } }); });
    CANES.forEach(function (k) { items.push({ y: k[1], f: function () { drawCane(c, k); } }); });
    GIFTS.forEach(function (g) { items.push({ y: g[1], f: function () { drawGifts(c, g); } }); });
    if (lob.npc) items.push({ y: lob.npc.y, f: function () { drawComet(c, lob.npc, t); } });
    Object.keys(lob.others).forEach(function (k) { var o = lob.others[k]; items.push({ y: o.y + 10, f: function () { drawVanAt(c, o, false, t); } }); });
    if (lob.me) items.push({ y: lob.me.y + 10, f: function () { drawVanAt(c, lob.me, true, t); } });
    items.sort(function (a, b) { return a.y - b.y; }).forEach(function (it) { it.f(); });
    // fairy-light strings across the streets
    STRINGS.forEach(function (s, si) { var a = s[0], b = s[1], pts = [];
      c.strokeStyle = 'rgba(30,30,40,.6)'; c.lineWidth = 1.2; c.beginPath();
      for (var k2 = 0; k2 <= 20; k2++) { var u = k2 / 20, x = a[0] + (b[0] - a[0]) * u, y = a[1] + (b[1] - a[1]) * u + Math.sin(u * Math.PI) * 38; if (k2) c.lineTo(x, y); else c.moveTo(x, y); if (k2 % 2) pts.push([x, y + 3]); }
      c.stroke(); bulbs(c, pts, t + si, ['#ff3b3b', '#ffd23b', '#3bd16f', '#3bb3ff', '#ff7ad9']); });
    // snowballs, puffs, splats
    lob.balls.forEach(function (b) { var h = Math.sin(Math.min(1, b.t / 0.95) * Math.PI) * 26;
      c.fillStyle = 'rgba(0,0,0,.15)'; c.beginPath(); c.ellipse(b.x, b.y + 24, 6, 2.5, 0, 0, 7); c.fill(); circ(c, b.x, b.y - h, 7, '#ffffff'); circ(c, b.x - 2, b.y - h - 2, 2.5, '#e4eefa'); });
    lob.puffs.forEach(function (q) { c.globalAlpha = Math.min(1, q.life * 1.6) * 0.8; circ(c, q.x, q.y, q.r, q.gold ? GOLD : '#ffffff'); if (q.gold) glow(q.x, q.y, 10, GOLD, q.life); });
    lob.splats.forEach(function (q) { c.globalAlpha = Math.min(1, q.life * 2); circ(c, q.x, q.y, 3.5, '#ffffff'); }); c.globalAlpha = 1;
    // evening light: darken the scene, then cut warm pools of light into the dark
    if (!dark) { dark = document.createElement('canvas'); dctx = dark.getContext('2d'); }
    var dw = Math.ceil(W2 / 2), dh = Math.ceil(H2 / 2); if (dark.width !== dw || dark.height !== dh) { dark.width = dw; dark.height = dh; }
    // a blue twilight tint (multiplied, so snow turns dusky blue rather than grey) with warm light pools added in
    dctx.globalCompositeOperation = 'source-over'; dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.fillStyle = '#6f84c4'; dctx.fillRect(0, 0, dw, dh);
    dctx.globalCompositeOperation = 'lighter'; dctx.setTransform(z / 2, 0, 0, z / 2, ox / 2, oy / 2);
    lob.glows.forEach(function (g) { if (g[2] < 40) return; var gr = dctx.createRadialGradient(g[0], g[1], 0, g[0], g[1], g[2]);
      gr.addColorStop(0, 'rgba(255,226,170,' + (0.8 * g[4]) + ')'); gr.addColorStop(0.55, 'rgba(255,214,150,' + (0.3 * g[4]) + ')'); gr.addColorStop(1, 'rgba(255,214,150,0)');
      dctx.fillStyle = gr; dctx.fillRect(g[0] - g[2], g[1] - g[2], g[2] * 2, g[2] * 2); });
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'multiply'; c.drawImage(dark, 0, 0, lcv.width, lcv.height); c.globalCompositeOperation = 'source-over';
    // glowing bulbs on top
    c.setTransform(dpr * z, 0, 0, dpr * z, dpr * ox, dpr * oy); c.globalCompositeOperation = 'lighter';
    lob.glows.forEach(function (g) { var r = g[2] < 40 ? g[2] : g[2] * 0.35; var gr = c.createRadialGradient(g[0], g[1], 0, g[0], g[1], r); gr.addColorStop(0, g[3]); gr.addColorStop(1, 'rgba(0,0,0,0)');
      c.globalAlpha = (g[2] < 40 ? 0.55 : 0.18) * g[4]; c.fillStyle = gr; c.fillRect(g[0] - r, g[1] - r, r * 2, r * 2); });
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    // labels, bubbles and floating emotes
    Object.keys(lob.others).forEach(function (k) { drawLabels(c, lob.others[k], false, t); });
    if (lob.me) drawLabels(c, lob.me, true, t);
    if (lob.npc) { c.font = '700 13px system-ui'; c.textAlign = 'center'; c.fillStyle = 'rgba(31,122,77,.95)'; rrc(c, lob.npc.x - 62, lob.npc.y + 12, 124, 20, 10); c.fill(); c.fillStyle = '#fff'; c.fillText('🦌 Comet the reindeer', lob.npc.x, lob.npc.y + 26);
      if (t - lob.npc.lineT < 6) bubble(c, lob.npc.x + lob.npc.d * 30, lob.npc.y - 92, lob.npc.line, Math.min(1, (6 - (t - lob.npc.lineT)) / 0.8)); }
    lob.floats.forEach(function (f2) { var a = (t - f2.t) / 2.2; c.globalAlpha = 1 - a; c.font = (34 + a * 12) + 'px system-ui'; c.textAlign = 'center'; c.fillText(f2.e, f2.who.x + Math.sin(a * 9) * 8, f2.who.y - 80 - a * 70); }); c.globalAlpha = 1;
    // falling snow (screen space)
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = 'rgba(255,255,255,.95)';
    if (!lob.snow.length) for (var i = 0; i < 110; i++) lob.snow.push({ x: Math.random(), y: Math.random(), r: 0.8 + Math.random() * 2.4, s: 0.03 + Math.random() * 0.06, p: Math.random() * 6 });
    lob.snow.forEach(function (f) { var y = (f.y + t * f.s) % 1, x = (f.x + Math.sin(t + f.p) * 0.01 + 1) % 1; c.beginPath(); c.arc(x * W2, y * H2, f.r, 0, 7); c.fill(); });
    // soft vignette
    var vg = c.createRadialGradient(W2 / 2, H2 / 2, Math.min(W2, H2) * 0.45, W2 / 2, H2 / 2, Math.max(W2, H2) * 0.75); vg.addColorStop(0, 'rgba(0,10,40,0)'); vg.addColorStop(1, 'rgba(0,10,40,.35)'); c.fillStyle = vg; c.fillRect(0, 0, W2, H2);
  }
  function lobResize() {
    if (!lcv) return; var dpr = Math.min(window.devicePixelRatio || 1, 2);
    lcv.width = Math.round(lcv.clientWidth * dpr); lcv.height = Math.round(lcv.clientHeight * dpr);
    var z = Math.max(0.5, Math.min(1.15, Math.min(lcv.clientWidth / 900, lcv.clientHeight / 560)));
    lob.cam.z = Math.max(z, lcv.clientWidth / WW, lcv.clientHeight / WH);   // never show past the market's edges
  }

  // ---- Jingle Bells (1857, public domain) — optional, off by default -------------
  var mus = { on: false, timer: 0, ctx: null };
  var JB = (function () { var E = 329.63, F = 349.23, G = 392, C = 261.63, D = 293.66, C5 = 523.25, B = [];
    function n(f, d) { B.push([f, d]); }
    [[E, 1], [E, 1], [E, 2], [E, 1], [E, 1], [E, 2], [E, 1], [G, 1], [C, 1.5], [D, 0.5], [E, 4], [F, 1], [F, 1], [F, 1.5], [F, 0.5], [F, 1], [E, 1], [E, 1], [E, 0.5], [E, 0.5],
     [E, 1], [D, 1], [D, 1], [E, 1], [D, 2], [G, 2], [E, 1], [E, 1], [E, 2], [E, 1], [E, 1], [E, 2], [E, 1], [G, 1], [C, 1.5], [D, 0.5], [E, 4], [F, 1], [F, 1], [F, 1.5], [F, 0.5],
     [F, 1], [E, 1], [E, 1], [E, 0.5], [E, 0.5], [G, 1], [G, 1], [F, 1], [D, 1], [C, 4], [0, 4]].forEach(function (x) { n(x[0], x[1]); }); return B; })();
  function startMusic() {
    if (mus.on || muted) return; mus.on = true;
    try { mus.ctx = mus.ctx || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    var ac = mus.ctx, beat = 0.27, i = 0, tNext = ac.currentTime + 0.1;
    (function sched() {
      if (!mus.on) return;
      while (tNext < ac.currentTime + 0.6) {
        var note = JB[i % JB.length], f = note[0], d = note[1] * beat;
        if (f) [[f, 'triangle', 0.035], [f / 2, 'sine', 0.025]].forEach(function (v) { var o = ac.createOscillator(), g = ac.createGain(); o.type = v[1]; o.frequency.value = v[0];
          g.gain.setValueAtTime(0, tNext); g.gain.linearRampToValueAtTime(v[2], tNext + 0.02); g.gain.exponentialRampToValueAtTime(0.0008, tNext + d * 0.95); o.connect(g); g.connect(ac.destination); o.start(tNext); o.stop(tNext + d); });
        if (i % 2 === 0) { var o2 = ac.createOscillator(), g2 = ac.createGain(); o2.type = 'square'; o2.frequency.value = 2600; g2.gain.setValueAtTime(0.006, tNext); g2.gain.exponentialRampToValueAtTime(0.0001, tNext + 0.05); o2.connect(g2); g2.connect(ac.destination); o2.start(tNext); o2.stop(tNext + 0.06); } // sleigh bell tick
        tNext += d; i++;
      }
      mus.timer = setTimeout(sched, 150);
    })();
  }
  function stopMusic() { mus.on = false; clearTimeout(mus.timer); }

  var lobLast = 0;
  function lobFrame(now) {
    requestAnimationFrame(lobFrame);
    var dt = Math.min(0.05, (now - lobLast) / 1000 || 0); lobLast = now; lob.t += dt;
    if (!$('lobby').classList.contains('on')) return;
    if (lcv.width !== Math.round(lcv.clientWidth * Math.min(window.devicePixelRatio || 1, 2))) lobResize();
    lobStep(dt); lobDraw();
    var n0 = lob.log.length; lob.log = lob.log.filter(function (l) { return lob.t - l.t < 15; }); if (lob.log.length !== n0) renderLog();
  }

  // ---- controls: keyboard, joystick, chat, buttons ----------------------------
  function lobbyWire() {
    lcv = $('lcv'); lctx = lcv.getContext('2d');
    try { lob.music = localStorage.getItem(KEY + '-music') === '1'; } catch (e) {}
    $('musicBtn').textContent = lob.music ? '🎵' : '🔇'; $('musicBtn').title = 'Music';
    window.addEventListener('keydown', function (e) {
      if (!$('lobby').classList.contains('on') || $('modal').classList.contains('on')) return;
      if (lob.chatOpen) { if (e.key === 'Escape') closeChat(); else if (document.activeElement !== $('chatin')) { $('chatin').focus(); } return; }
      var k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd'].indexOf(k) >= 0) { lob.keys[k] = true; e.preventDefault(); }
      else if (e.key === ' ') { e.preventDefault(); myThrow(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (lob.atDoor) leaveLobbyToGame(); else openChat(); }
      else if (k === 't') { e.preventDefault(); openChat(); }
      else if (k === 'm') $('musicBtn').click();
      else if (/^[1-6]$/.test(k)) emote(EMOTES[+k - 1]);
    });
    window.addEventListener('keyup', function (e) { var k = e.key.length === 1 ? e.key.toLowerCase() : e.key; lob.keys[k] = false; });
    window.addEventListener('blur', function () { lob.keys = {}; });
    var base = $('joy'), knob = $('joyk'), jid = null;
    function joyMove(e) {
      var r = base.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, R = r.width / 2;
      var dx = e.clientX - cx, dy = e.clientY - cy, d = Math.hypot(dx, dy); if (d > R) { dx *= R / d; dy *= R / d; }
      knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; lob.joy.x = dx / R; lob.joy.y = dy / R; lob.joy.on = true;
    }
    base.addEventListener('pointerdown', function (e) { jid = e.pointerId; try { base.setPointerCapture(jid); } catch (x) {} joyMove(e); e.preventDefault(); });
    base.addEventListener('pointermove', function (e) { if (e.pointerId === jid) joyMove(e); });
    function joyEnd(e) { if (e.pointerId !== jid) return; jid = null; lob.joy = { x: 0, y: 0, on: false }; knob.style.transform = ''; }
    base.addEventListener('pointerup', joyEnd); base.addEventListener('pointercancel', joyEnd);
    $('chatBtn').onclick = function () { lob.chatOpen ? closeChat() : openChat(); };
    $('ballBtn').onclick = myThrow;
    $('emoteBtn').onclick = function () { toggleEmotes(); };
    EMOTES.forEach(function (e) { var b = document.createElement('button'); b.textContent = e; b.onclick = function () { emote(e); }; $('emoteRow').appendChild(b); });
    $('musicBtn').onclick = function () { lob.music = !lob.music; this.textContent = lob.music ? '🎵' : '🔇'; try { localStorage.setItem(KEY + '-music', lob.music ? '1' : '0'); } catch (x) {} if (lob.music) { if (muted) toast('Sound is off in ⚙ Settings'); startMusic(); } else stopMusic(); };
    $('chatform').addEventListener('submit', function (e) { e.preventDefault(); say($('chatin').value); closeChat(); });
    $('playBtn').onclick = leaveLobbyToGame;
    $('doorHint').onclick = leaveLobbyToGame;
    $('lobbySettings').onclick = settings;
    $('marketBtn').onclick = enterLobby;
    window.addEventListener('resize', function () { setTimeout(lobResize, 60); });
    requestAnimationFrame(lobFrame);
  }

  /* ---------- wiring ---------- */
  function tab(board) { $('board').hidden = !board; $('levels').hidden = board; $('tabB').classList.toggle('on', board); $('tabL').classList.toggle('on', !board); }
  $('tabL').onclick = function () { tab(false); }; $('tabB').onclick = function () { tab(true); renderBoard(); };
  $('back').onclick = function () { show('menu'); };
  $('help').onclick = howToPlay;
  $('wishbar').onclick = wishAlbum;
  $('go').onclick = go;
  $('undo').onclick = function () { if (mode === 'draw') { strokes.pop(); hud(); } };
  $('clear').onclick = function () { if (mode === 'draw') { strokes = []; hud(); } };
  $('settings').onclick = settings;
  $('who').onclick = function () { $('name').value = me.name; show('login'); };
  var pickedOnLogin = '';
  (function () {
    var root = $('vpick'); previews = previews.filter(function (p) { return document.body.contains(p.cv); });
    VANS.forEach(function (v) { root.appendChild(vanCard(v, function (van) { pickedOnLogin = van.id; me.v = van.id; markPicked(root); SFX.go(); })); });
    markPicked(root);
  })();
  $('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var n = $('name').value.replace(/\s+/g, ' ').trim().slice(0, 20);
    if (!n) { $('name').focus(); return; }
    var switching = me.name && (rest ? nameId(n) !== nameId(me.name) : n.toLowerCase() !== me.name.toLowerCase());
    if (switching) { me.best = {}; me.st = {}; }
    me.name = n; if (!me.v && pickedOnLogin) me.v = pickedOnLogin; saveLocal(); show('menu'); tab(false); if (LOBBY_ON) enterLobby();
    if (!introSeen()) howToPlay();
    if (rest) syncMe(); else pushScore();
  });
  document.addEventListener('keydown', function (e) {
    if (!$('play').classList.contains('on') || e.target.tagName === 'INPUT') return;
    if (e.code === 'Space') { e.preventDefault(); if ($('over').classList.contains('on')) startLevelKeep(); else go(); }
    else if (e.key === 'z' || e.key === 'Z') $('undo').click();
    else if (e.key === 'r' || e.key === 'R') startLevelKeep();
  });

  loadLocal();
  lobbyWire(); $('marketBtn').hidden = !LOBBY_ON;
  if (me.name) { $('name').value = me.name; show('menu'); if (LOBBY_ON) enterLobby(); if (!introSeen()) howToPlay(); if (!me.v) firstPick(); }
  initCloud(4);
  requestAnimationFrame(frame);
  window.__lobby = lob;
  window.__game = { startLevel: startLevel, go: go, state: function () { return { mode: mode, sim: sim && sim.state, strokes: strokes.length, me: me }; }, setStrokes: function (s) { strokes = s.map(function (x) { return C.smooth(C.anchor(L, x)); }); hud(); } };
})();
