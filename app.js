(function () {
  'use strict';

  var DATA = window.MAP_DATA;
  var SHORT = { 1: 'Milk', 2: 'Eggs', 3: 'Peanuts', 4: 'Tree nuts', 5: 'Wheat', 6: 'Soy', 7: 'Fish',
    8: 'Shellfish', 9: 'Sesame', 10: 'Mollusks', 11: 'Mustard', 12: 'Celery', 13: 'Lupin', 14: 'Sulfites' };
  var MAJOR = [1, 2, 5, 6, 7, 8, 4, 3, 9];
  var EXTRA = [10, 11, 12, 13, 14];

  var state = { avoid: [], q: '', hideNone: false, open: null, tab: 'you' };
  try { state.avoid = JSON.parse(localStorage.getItem('adAvoid') || '[]').filter(function (x) { return SHORT[x]; }); } catch (e) {}

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function has(id) { return state.avoid.indexOf(id) !== -1; }
  function names(ids) { return ids.map(function (i) { return SHORT[i]; }); }
  function joinNames(ids) {
    var n = names(ids);
    if (n.length <= 2) return n.join(' and ');
    return n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1];
  }

  /* ---------- scoring ---------- */
  function dishStatus(d) {
    if (d.a.some(has)) return 'bad';
    if ((d.m || []).some(has)) return 'warn';
    return 'ok';
  }
  function stats(r) {
    if (!r.items) return { kind: 'none', ok: 0, warn: 0, total: 0 };
    var ok = 0, warn = 0;
    r.items.forEach(function (d) { var s = dishStatus(d); if (s === 'ok') ok++; else if (s === 'warn') warn++; });
    var kind = !state.avoid.length ? 'all' : ok ? 'ok' : warn ? 'warn' : 'bad';
    return { kind: kind, ok: ok, warn: warn, total: r.items.length };
  }
  function matchesQuery(r) {
    var q = state.q.trim().toLowerCase();
    if (!q) return true;
    if ((r.name + ' ' + r.address).toLowerCase().indexOf(q) !== -1) return true;
    return (r.items || []).some(function (d) { return d.n.toLowerCase().indexOf(q) !== -1; });
  }
  function visible(r, st) {
    if (!matchesQuery(r)) return false;
    if (state.hideNone && state.avoid.length && (st.kind === 'bad' || st.kind === 'none')) return false;
    return true;
  }

  /* ---------- chips ---------- */
  function buildChips() {
    var html = MAJOR.map(function (id) { return chip(id, false); }).join('') +
      EXTRA.map(function (id) { return chip(id, true); }).join('');
    $('chips').innerHTML = html;
    var anyExtra = EXTRA.some(has);
    if (anyExtra) showExtra();
  }
  function chip(id, extra) {
    return '<button class="chip' + (extra ? ' extra' : '') + '" data-id="' + id + '" aria-pressed="' + has(id) + '"' +
      (extra ? ' hidden' : '') + '>' + SHORT[id] + '</button>';
  }
  function showExtra() {
    Array.prototype.forEach.call(document.querySelectorAll('.chip.extra'), function (b) { b.hidden = false; });
    $('moreBtn').hidden = true;
  }
  $('chips').addEventListener('click', function (e) {
    var b = e.target.closest('.chip'); if (!b) return;
    var id = +b.dataset.id;
    state.avoid = has(id) ? state.avoid.filter(function (x) { return x !== id; }) : state.avoid.concat(id);
    b.setAttribute('aria-pressed', has(id));
    save(); render();
  });
  $('moreBtn').addEventListener('click', showExtra);
  $('clearBtn').addEventListener('click', function () {
    state.avoid = []; save();
    Array.prototype.forEach.call(document.querySelectorAll('.chip'), function (b) { b.setAttribute('aria-pressed', 'false'); });
    render();
  });
  $('search').addEventListener('input', function (e) { state.q = e.target.value; render(); });
  $('hideNone').addEventListener('change', function (e) { state.hideNone = e.target.checked; render(); });
  function save() { try { localStorage.setItem('adAvoid', JSON.stringify(state.avoid)); } catch (e) {} }

  /* ---------- map ---------- */
  var map = L.map('map', { zoomControl: true, attributionControl: true, zoomSnap: 0.25 });
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19,
    attribution: 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, USGS, NGA, EPA, USDA, NPS &middot; Campus &copy; OpenStreetMap'
  }).addTo(map);
  if (window.CSUN_CAMPUS) {
    L.geoJSON(window.CSUN_CAMPUS, {
      interactive: false,
      style: { color: '#0f8a6c', weight: 2, dashArray: '6 5', fillColor: '#0f8a6c', fillOpacity: 0.07 }
    }).addTo(map);
  }
  /* Pins closer than ~60 m overlap at street zoom, so fan them out sideways by a few pixels. */
  var fan = {};
  (function () {
    var rs = DATA.restaurants, parent = {};
    function find(i) { return parent[i] === i ? i : (parent[i] = find(parent[i])); }
    rs.forEach(function (r) { parent[r.id] = r.id; });
    for (var i = 0; i < rs.length; i++) for (var j = i + 1; j < rs.length; j++) {
      var dy = (rs[i].lat - rs[j].lat) * 111000, dx = (rs[i].lng - rs[j].lng) * 92000;
      if (Math.sqrt(dx * dx + dy * dy) < 60) parent[find(rs[i].id)] = find(rs[j].id);
    }
    var groups = {};
    rs.forEach(function (r) { (groups[find(r.id)] = groups[find(r.id)] || []).push(r); });
    Object.keys(groups).forEach(function (k) {
      var g = groups[k].sort(function (a, b) { return b.lat - a.lat; });
      g.forEach(function (r, i) { fan[r.id] = g.length < 2 ? 0 : Math.round((i - (g.length - 1) / 2) * 26); });
    });
  })();
  var markers = {};
  var bounds = L.latLngBounds([]);
  DATA.restaurants.forEach(function (r) {
    var m = L.marker([r.lat, r.lng], { riseOnHover: true, keyboard: true, title: r.name });
    m.on('click', function () { openSheet(r.id); });
    m.bindTooltip(esc(r.name), { direction: 'top', offset: [0, -16], className: 'pin-tip' });
    m.addTo(map);
    markers[r.id] = m;
    if (r.lng > -118.55) bounds.extend([r.lat, r.lng]);   /* start on the campus + Reseda Blvd cluster */
  });
  map.fitBounds(bounds, { padding: [18, 18] });
  window.addEventListener('resize', function () { map.invalidateSize(); });

  var meMarker = null;
  $('locateBtn').addEventListener('click', function () {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(function (p) {
      var ll = [p.coords.latitude, p.coords.longitude];
      if (meMarker) meMarker.setLatLng(ll);
      else meMarker = L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [16, 16] }), interactive: false }).addTo(map);
      map.flyTo(ll, 15);
    }, function () {}, { enableHighAccuracy: true, timeout: 10000 });
  });

  /* ---------- list + pins ---------- */
  var BARCOL = { ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)' };
  function render() {
    $('clearBtn').hidden = !state.avoid.length;
    $('legend').hidden = !state.avoid.length;
    var rows = DATA.restaurants.map(function (r) { return { r: r, st: stats(r) }; });
    var shown = rows.filter(function (x) { return visible(x.r, x.st); });

    shown.sort(function (a, b) { return (a.st.kind === 'none') - (b.st.kind === 'none'); });
    if (state.avoid.length) {
      var rank = { ok: 0, warn: 1, bad: 2, none: 3 };
      shown.sort(function (a, b) {
        return rank[a.st.kind] - rank[b.st.kind] || b.st.ok - a.st.ok || a.r.name.localeCompare(b.r.name);
      });
    }

    rows.forEach(function (x) {
      var m = markers[x.r.id];
      var label = x.st.kind === 'none' ? '' : (state.avoid.length ? x.st.ok : x.st.total);
      var dim = shown.indexOf(x) === -1;
      m.setIcon(L.divIcon({
        className: '', iconSize: [28, 28], iconAnchor: [14 - fan[x.r.id], 14],
        html: '<div class="pin ' + x.st.kind + (dim ? ' dim' : '') + '">' + label + '</div>'
      }));
      m.setZIndexOffset(dim ? -500 : (x.st.kind === 'ok' ? 300 : 0));
    });

    var withFood = rows.filter(function (x) { return x.st.kind === 'ok'; }).length;
    var withData = rows.filter(function (x) { return x.st.kind !== 'none'; }).length;
    if (state.avoid.length) {
      $('summary').innerHTML = '<b>' + withFood + ' of ' + withData + '</b> places have dishes without ' + esc(joinNames(state.avoid)) + '.';
    } else {
      $('summary').innerHTML = '<b>' + DATA.restaurants.length + ' places</b> around CSUN · tap one to see every dish and its allergens.';
    }

    $('list').innerHTML = shown.length ? shown.map(function (x) {
      var r = x.r, st = x.st, line;
      if (st.kind === 'none') line = '<span>Allergen details coming soon</span>';
      else if (!state.avoid.length) line = '<span>' + st.total + ' dishes with allergen info</span>';
      else {
        var pct = Math.round(100 * st.ok / st.total);
        line = '<span class="bar"><i style="width:' + Math.max(pct, st.ok ? 6 : 0) + '%;background:' + BARCOL[st.kind] + '"></i></span>' +
          '<span><b style="color:var(--ink)">' + st.ok + '</b> of ' + st.total + ' dishes for you' +
          (st.warn ? ' · ' + st.warn + ' may contain' : '') + '</span>';
      }
      return '<li><button class="card" data-id="' + r.id + '">' +
        '<div class="card-top"><span class="card-name">' + esc(r.name) + '</span>' +
        (r.campus ? '<span class="badge">On campus</span>' : '') + '</div>' +
        '<div class="card-addr">' + esc(r.address) + '</div>' +
        '<div class="card-stat">' + line + '</div></button></li>';
    }).join('') : '<li class="empty">No places match. Try clearing the search or the filter.</li>';

    if (state.open) renderSheet();
  }
  $('list').addEventListener('click', function (e) {
    var c = e.target.closest('.card'); if (!c) return;
    var id = +c.dataset.id;
    openSheet(id);
  });

  /* ---------- sheet ---------- */
  function byId(id) { for (var i = 0; i < DATA.restaurants.length; i++) if (DATA.restaurants[i].id === id) return DATA.restaurants[i]; }
  function openSheet(id) {
    state.open = id; state.tab = state.avoid.length ? 'you' : 'all';
    var r = byId(id);
    map.panTo([r.lat, r.lng]);
    renderSheet();
    $('sheet').hidden = false; $('backdrop').hidden = false;
    $('sheet').scrollTop = 0;
    $('closeBtn').focus({ preventScroll: true });
  }
  function closeSheet() { state.open = null; $('sheet').hidden = true; $('backdrop').hidden = true; }
  $('closeBtn').addEventListener('click', closeSheet);
  $('backdrop').addEventListener('click', closeSheet);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSheet(); });

  function renderSheet() {
    var r = byId(state.open), st = stats(r), html = '';
    html += '<h2 class="sh-name" id="sheetTitle">' + esc(r.name) + '</h2>';
    html += '<div class="sh-addr">' + esc(r.address) + (r.campus ? ' · <span class="badge">On campus</span>' : '') + '</div>';
    if (!r.items) {
      html += '<p class="sh-note">We have this place on the map, but its allergen details weren\'t in this snapshot yet.</p>';
      $('sheetBody').innerHTML = html; return;
    }
    if (r.note) html += '<p class="sh-note">' + esc(r.note) + '</p>';

    var groups = { ok: [], warn: [], bad: [] };
    r.items.forEach(function (d) { groups[dishStatus(d)].push(d); });
    var list;
    if (state.avoid.length) {
      var tabs = [['you', 'For you', groups.ok.length]];
      if (groups.warn.length) tabs.push(['warn', 'May contain', groups.warn.length]);
      tabs.push(['avoid', 'Avoid', groups.bad.length], ['all', 'All', r.items.length]);
      if (!tabs.some(function (t) { return t[0] === state.tab; })) state.tab = 'you';
      html += '<div class="tabs" role="tablist">' + tabs.map(function (t) {
        return '<button class="tab" role="tab" data-tab="' + t[0] + '" aria-selected="' + (state.tab === t[0]) + '">' + t[1] + ' · ' + t[2] + '</button>';
      }).join('') + '</div>';
      list = state.tab === 'you' ? groups.ok : state.tab === 'warn' ? groups.warn : state.tab === 'avoid' ? groups.bad : r.items;
    } else {
      html += '<p class="sh-note">Tip: pick the allergens you avoid to see which of these ' + r.items.length + ' dishes work for you.</p>';
      html += '<div class="tabs"><span class="label">All ' + r.items.length + ' dishes</span></div>';
      list = r.items;
    }

    if (!list.length) {
      html += '<p class="empty">' + (state.tab === 'you' ? 'No dishes here skip ' + esc(joinNames(state.avoid)) + '.' : 'Nothing in this group.') + '</p>';
    }
    html += '<ul class="dishes">' + list.map(function (d, i) {
      var s = state.avoid.length ? dishStatus(d) : 'plain';
      var mark = { ok: '✓', warn: '!', bad: '✕', plain: '' }[s];
      var tags = d.a.map(function (a) { return '<span class="tag' + (has(a) ? ' hit' : '') + '">' + SHORT[a] + '</span>'; })
        .concat((d.m || []).map(function (a) { return '<span class="tag may' + '">May contain ' + SHORT[a].toLowerCase() + '</span>'; }));
      if (!tags.length) tags = ['<span class="tag free">No allergens recorded</span>'];
      return '<li class="dish"><button data-i="' + i + '"><div class="dish-row"><span class="mark ' + s + '">' + mark + '</span><div>' +
        '<div class="dish-name">' + esc(d.n) + '</div><div class="tags">' + tags.join('') + '</div>' +
        (d.d ? '<div class="dish-src">' + esc(d.d) + '</div>' : '') + '</div></div></button></li>';
    }).join('') + '</ul>';
    html += '<p class="sh-foot">Tap a dish for its source. Only verified allergens are recorded and kitchens are shared, so always check with staff.</p>';
    $('sheetBody').innerHTML = html;
  }
  $('sheetBody').addEventListener('click', function (e) {
    var t = e.target.closest('.tab');
    if (t) { state.tab = t.dataset.tab; renderSheet(); return; }
    var d = e.target.closest('.dish');
    if (d) d.classList.toggle('open');
  });

  buildChips();
  render();
})();
