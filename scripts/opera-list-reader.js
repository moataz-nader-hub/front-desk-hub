// Reads an OPERA Cloud reservation list (Arrivals) from the open page by column header. Read-only, local.
function readResList(doc) {
  var HEAD = { 'confirmation number': 'conf', 'name': 'name', 'room': 'room', 'adults': 'adults', 'children': 'children', 'balance': 'balance', 'rate': 'rate', 'etd': 'etd', 'travel agent': 'agent', 'nights': 'nights', 'source': 'source', 'rate code': 'rateCode', 'reservation type': 'resType', 'company': 'company', 'arrival': 'arrival', 'departure': 'departure', 'property': 'property' };
  var clean = function (s) { return (typeof s === 'string' ? s : s && s.baseVal != null ? String(s.baseVal) : s == null ? '' : String(s)).replace(/\s+/g, ' ').trim(); };
  var out = { type: 'opera-reslist', listType: 'unknown', v: 1, warnings: [], rows: [], rowsRead: 0, totalResults: null };
  var m = (doc.body.innerText || '').match(/(\d[\d,]*)\s+results?/i); if (m) out.totalResults = +m[1].replace(/,/g, '');
  // ---- find the header row anywhere (th / columnheader / plain div cells; header and body may be separate tables)
  var CONF = /^\d{8,10}$/;
  var all = Array.prototype.slice.call(doc.querySelectorAll('th, [role=columnheader], td, div, span, a, label'));
  var hText = function (el) { var t = ''; (function w(n) { for (var c = n.firstChild; c; c = c.nextSibling) { if (c.nodeType === 3) t += c.nodeValue; else if (c.nodeType === 1) { if (c.tagName === 'BR') t += ' '; else w(c); } } })(el); return clean(t); };
  var onlyBr = function (el) { for (var i = 0; i < el.children.length; i++) if (el.children[i].tagName !== 'BR') return false; return true; };
  var leafText = function (el) { return (el.children.length === 0 || onlyBr(el)) ? hText(el) : (el.matches('th,[role=columnheader]') ? hText(el) : ''); };
  var ALIAS = { conf: ['confirmation number','confirmation no','confirmation','conf no','conf #','conf','resv no','res no','reservation no'], name: ['name','guest name','guest','primary guest','full name'], room: ['room','rm','room no','room number'], adults: ['adults','adult','adl'], children: ['children','child','chd'], balance: ['balance','bal','folio balance'], rate: ['rate','rate amount','daily rate'], etd: ['etd','departure time'], eta: ['eta','arrival time'], agent: ['travel agent','agent','ta'], nights: ['nights','nts','night','los'], source: ['source','business source'], rateCode: ['rate code','rate plan'], resType: ['reservation type','res type'], company: ['company','company name'], arrival: ['arrival','arr','arrival date','check in'], departure: ['departure','dep','departure date','check out'], property: ['property'], roomType: ['room type','rm type','rtc'], status: ['reservation status','res status','status'], email: ['email','e-mail','email address','guest email'], purposeOfStay: ['purpose of stay','purpose of visit','purpose of travel','reason for stay'], payment: ['payment method','payment type','payment','pay method'], phone: ['phone','phone number','mobile','mobile number'], specialRequests: ['special requests','special request','comments','comment','notes'], membership: ['membership','membership number','membership no','loyalty','loyalty number','membership type'], country: ['country','country code'], nat: ['nationality','nat'], vip: ['vip','vip code'], market: ['market','market code'], groupName: ['group','group name','block','block name'], altName: ['alternate name'], linkedName: ['linked name'], flights: ['flights','flight'], creditLimit: ['credit limit','cr limit','credit lmt','credit limit amount'], checkInBy: ['check in initiated by','checked in by','check in by'] };
  var SECRET = /(card|cvv|cvc|expir|password|passcode|\bpin\b|\bpan\b|auth(orization)? code)/i;
  var normHead = function (t) { return t.toLowerCase().replace(/#/g, ' no ').replace(/&/g, ' and ').replace(/\b(sort(ed)?|ascending|descending|sortable)\b/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(); };
  var colOfHeader = function (t) { if (SECRET.test(t)) return null; var n = normHead(t); if (!n || /^i want to/.test(n)) return null; for (var k in ALIAS) if (ALIAS[k].indexOf(n) >= 0) return k;
    if (HEAD[n]) return HEAD[n];
    if (n.indexOf('confirmation') === 0 && !/letter/.test(n)) return 'conf';
    if (/^(last room|previous room|queue priority|display colou?r|room type to charge|select all)/.test(n)) return null;
    var best = null, len = 0, w = ' ' + n + ' ';
    for (var k2 in ALIAS) ALIAS[k2].forEach(function (a) { if (a.length >= 3 && a.length > len && w.indexOf(' ' + a + ' ') >= 0) { best = k2; len = a.length; } });
    return best; };
  var leaves = function (root) { var r = []; var w = doc.createTreeWalker(root, 1, null), e; while ((e = w.nextNode())) { if (e.children.length === 0 && clean(e.textContent)) r.push(e); } return r; };
  var cellsOf = function (row) { var c = Array.prototype.slice.call(row.querySelectorAll('th, td, [role=columnheader], [role=gridcell], [role=cell]')).filter(function (x) { return x.closest('tr, [role=row]') === row; }); return c.length >= 5 ? c : null; };
  // every element that looks like a Confirmation Number header is a candidate; the real grid header is the candidate whose row holds the most known columns (the I Want To panel has a "Confirmation Letters" link that must not win)
  var headerInfo = function (el) {
    var hrow = el.closest('tr, [role=row]');
    if (!hrow || !cellsOf(hrow)) { hrow = el; for (var up = 0; up < 8 && hrow.parentElement; up++) { hrow = hrow.parentElement; var ls = leaves(hrow); if (ls.length >= 8 && !ls.some(function (e) { return CONF.test(clean(e.textContent)); })) break; } }
    var hcells = cellsOf(hrow) || (function () { var ch = Array.prototype.slice.call(hrow.children); return ch.length >= 5 ? ch : leaves(hrow); })();
    var htexts = hcells.map(function (c) { return hText(c); });
    var cols = htexts.map(function (t0) { var t = t0.toLowerCase(); if (/^i want to/.test(t)) return null; return colOfHeader(t); });
    return { el: el, hrow: hrow, hcells: hcells, htexts: htexts, cols: cols, confIdx: cols.indexOf('conf'), score: cols.filter(Boolean).length };
  };
  var best = null, bestInfo = null;
  for (var q = 0; q < all.length; q++) {
    var lt = leafText(all[q]).toLowerCase();
    if (!(lt && lt.length < 30 && colOfHeader(lt) === 'conf')) continue;
    var info = headerInfo(all[q]);
    if (info.confIdx < 0) continue;
    if (!bestInfo || info.score > bestInfo.score) { bestInfo = info; best = all[q]; }
  }
  if (!bestInfo || bestInfo.score < 3) { out.warnings.push('List header (Confirmation Number) not found. Open Front Desk > Arrivals / Departures / In House first.'); out.pageSignature = { breadcrumb: '', title: '', headers: [] }; return out; }
  var hrow = bestInfo.hrow, hcells = bestInfo.hcells, htexts = bestInfo.htexts, cols = bestInfo.cols, confIdx = bestInfo.confIdx;
  // ---- data rows: anchored on confirmation-number cells, wherever they are
  var anchors = leaves(doc.body).filter(function (e) { return CONF.test(clean(e.textContent)) && !hrow.contains(e); });
  var seenRows = [], rowEls = [];
  anchors.forEach(function (e) {
    var row = e.closest('tr, [role=row]');
    if (!row || !cellsOf(row)) { row = e; var lastGood = null, broke = false; for (var u = 0; u < 8 && row.parentElement; u++) { row = row.parentElement; var ls = leaves(row); if (ls.length >= 6 && ls.filter(function (x) { return CONF.test(clean(x.textContent)); }).length === 1) { lastGood = row; var ch = Array.prototype.slice.call(row.children); if (ch.length >= 5) { broke = true; break; } } } if (!broke && lastGood) row = lastGood; }
    if (rowEls.indexOf(row) < 0) rowEls.push(row);
  });
  // Fallback: read a row by what each value looks like (works when headers and cells can't be lined up).
  var shapeOf = function (t) { return !t ? 'empty' : /^\d{8,10}$/.test(t) ? 'conf' : /^\d{2}-\d{2}-\d{4}$/.test(t) ? 'date' : /^\d{1,2}:\d{2}$/.test(t) ? 'time' : /^-?[A-Za-z]{0,3}\s?-?[\d,]+\.\d{2}$/.test(t) ? 'amt' : /^\d{3,4}$/.test(t) ? 'int4' : /^\d{1,2}$/.test(t) ? 'int' : /^HC\d+$/i.test(t) ? 'prop' : /,/.test(t) && /[A-Za-z]/.test(t) ? 'name' : 'text'; };
  var rowTexts = function (r) {
    var el = r;
    for (var u = 0; u < 7 && el; u++) { var ls = leaves(el).map(function (x) { return clean(x.textContent); }); var nc = ls.filter(function (t) { return CONF.test(t); }).length; if (ls.length >= 8 && nc === 1) return ls; if (nc > 1) break; el = el.parentElement; }
    return null;
  };
  var LABELWORD = /^(status|room|balance|confirmation( number| no)?|name|rate|arrival|departure|nights|adults|children|company|source|etd|eta|guest|vip|in house|inhouse|checked in|checked out|reserved|due in|due out|departed|no show|cancelled|canceled|window|windows|date|code|description|amount)$/i;
  var fallbackRow = function (r) {
    var L = rowTexts(r); if (!L) return null; var o = { fallback: true }, ints = [], dates = [], amts = [];
    L.forEach(function (t) { var sh = shapeOf(t); if (sh === 'conf' && !o.conf) o.conf = t; else if (sh === 'date') dates.push(t); else if (sh === 'amt') amts.push(t); else if (sh === 'time' && !o.etd) o.etd = t; else if (sh === 'int4' && !o.room) o.room = t; else if (sh === 'int') ints.push(+t); else if (sh === 'prop' && !o.property) o.property = t; else if (sh === 'name' && !o.name && !LABELWORD.test(t)) o.name = t; });
    if (!o.conf) return null;
    if (!o.name) { var ci = L.indexOf(o.conf), cand = L.slice(ci + 1, ci + 4).filter(function (t) { return /[A-Za-z\u0600-\u06FF]{2}/.test(t) && t.length <= 60 && shapeOf(t) !== 'prop' && !LABELWORD.test(t) && !/^(no company|none|n\/a)$/i.test(t); })[0]; if (cand) o.name = cand; }
    if (dates[0]) o.arrival = dates[0]; if (dates[1]) o.departure = dates[1];
    if (amts[0]) { o.balance = amts[0]; o.balanceNum = parseFloat(amts[0].replace(/[^\d.\-]/g, '')); } if (amts[1]) { o.rate = amts[1]; o.rateNum = parseFloat(amts[1].replace(/[^\d.\-]/g, '')); }
    if (ints.length >= 2) { o.adults = ints[0]; o.children = ints[1]; } if (ints.length >= 3) o.nights = ints[2];
    return (o.name || o.room) ? o : null;
  };
  var rows = rowEls, rowElOf = [];
  var frozenSplit = rows.filter(function (r) { var k = r.getAttribute && r.getAttribute('_afrrk'); return k && doc.querySelectorAll('[_afrrk="' + k + '"]').length > 1; }).length;
  var layout = rows.length ? 'anchored' : 'none';
  rows.forEach(function (r) {
    var cells = cellsOf(r) || Array.prototype.slice.call(r.children);
    if (cells.length < 5) { var f0 = fallbackRow(r); if (f0) { out.rows.push(f0); rowElOf.push([f0, r]); } return; }
    var texts = cells.map(function (c) { return clean(c.textContent); });
    var off = null, tries = [cells.length - cols.length, 0, -1, 1, 2, -2, 3, -3];
    for (var tt = 0; tt < tries.length; tt++) { var ci = confIdx + tries[tt]; if (confIdx >= 0 && texts[ci] != null && CONF.test(texts[ci])) { off = tries[tt]; break; } }
    if (off == null) { var f1 = fallbackRow(r); if (f1) { out.rows.push(f1); rowElOf.push([f1, r]); } return; }
    var o = {};
    cells.forEach(function (c, i) { var k = cols[i - off] || null; if (!k) return; var v = clean(c.textContent); if (/(\.\.\.|\u2026)$/.test(v)) { var tt = c.getAttribute('title') || ''; Array.prototype.forEach.call(c.querySelectorAll('[title]'), function (te) { var t2 = te.getAttribute('title') || ''; if (t2.length > tt.length) tt = t2; }); tt = clean(tt); if (tt.length >= v.length - 3 && !/^\d+$/.test(tt)) { v = tt; o.truncatedFixed = (o.truncatedFixed || 0) + 1; } } if (k === 'room') { var HKW = ['inspected','clean','pickup','dirty','out of service','out of order']; var hk = null; Array.prototype.forEach.call(c.querySelectorAll('[title],[aria-label],[alt]'), function (te) { ['title','aria-label','alt'].forEach(function (a) { var tv = te.getAttribute(a); if (tv && !hk && HKW.indexOf(String(tv).toLowerCase().trim()) >= 0) hk = String(tv).toLowerCase().trim().toUpperCase(); }); }); var rm = c.innerHTML.match(/(?:aria-label|title)="([^"]*)"/i); o.roomStatus = hk || (rm ? rm[1] : undefined); o.locked = /lock/i.test(c.innerHTML); v = (v.match(/\d{3,4}/) || [''])[0]; } if (/^(adults|children|nights)$/.test(k)) v = +v || 0;
 if (k === 'rate') { var ic = c.querySelector('svg, img, [class*=icon i], [class*=Icon]'); o.rateIcon = !!ic; if (ic) o.rateIconHint = clean((ic.getAttribute('aria-label') || ic.getAttribute('title') || ic.getAttribute('alt') || ic.className && ic.className.baseVal || ic.className || '')).slice(0, 40); }
 if (k === 'balance' || k === 'rate' || k === 'creditLimit') { var n = parseFloat(v.replace(/[^\d.\-]/g, '')); o[k + 'Num'] = isNaN(n) ? null : n; } if (v === '' && o[k] != null && o[k] !== '') return; o[k] = v; });
    if (o.conf && !o.name) {
      var nIdx = -1; cols.forEach(function (k2, i2) { if (k2 === 'name') nIdx = i2 + off; });
      var nc = nIdx >= 0 ? cells[nIdx] : null, nm = '', nsrc = '';
      if (nc) { var tv = clean(nc.getAttribute('title') || nc.getAttribute('aria-label') || ''); if (!tv) Array.prototype.forEach.call(nc.querySelectorAll('[title],[aria-label],input[value]'), function (te) { if (!tv) tv = clean(te.getAttribute('title') || te.getAttribute('aria-label') || te.getAttribute('value') || ''); }); if (tv && /[A-Za-z\u0600-\u06FF]{2}/.test(tv) && !/^(sortable|click|no name)/i.test(tv)) { nm = tv; nsrc = 'title'; } }
      if (!nm && o.altName && /[A-Za-z\u0600-\u06FF]{2}/.test(o.altName)) { nm = o.altName; nsrc = 'altName'; }
      if (!nm && o.linkedName && /[A-Za-z\u0600-\u06FF]{2}/.test(o.linkedName)) { nm = o.linkedName; nsrc = 'linkedName'; }
      if (!nm && o.groupName && /[A-Za-z\u0600-\u06FF]{2}/.test(o.groupName)) { nm = o.groupName; nsrc = 'groupName'; }
      if (nm) { o.name = nm; o.nameFrom = nsrc; }
      else { out.nameMiss = out.nameMiss || []; if (out.nameMiss.length < 6) out.nameMiss.push({ nameCellFound: !!nc, nameRawLen: nc ? (nc.textContent || '').length : -1, nameChildTags: nc ? Array.prototype.slice.call(nc.querySelectorAll('*')).slice(0, 6).map(function (e) { return e.tagName.toLowerCase(); }).join(',') : '', hasTitle: !!(nc && (nc.querySelector('[title]') || nc.getAttribute('title'))), altLen: (o.altName || '').length, linkedLen: (o.linkedName || '').length, groupLen: (o.groupName || '').length, rateCode: o.rateCode || '', resType: o.resType || '', hasCompany: !!o.company, nonEmptyKeys: Object.keys(o).filter(function (k3) { return o[k3] !== '' && o[k3] != null && k3 !== 'conf'; }).slice(0, 24) }); }
    }
    if (o.conf && !o.name) { var f3 = fallbackRow(r); if (f3 && f3.name) o.name = f3.name; }
    if (o.conf && !o.name && !o.room) { var f2 = fallbackRow(r); if (f2) o = f2; }
    if (o.conf) { out.rows.push(o); rowElOf.push([o, r]); }
  });
  // Room (and other values) kept in a separate pinned/frozen table: join by row key, then by row position.
  try {
    var needRoom = rowElOf.filter(function (x) { return !x[0].room; });
    out.partnerJoin = { needRoom: needRoom.length, byKey: 0, byIndex: 0 };
    var int4 = function (els) { var t = []; els.forEach(function (el) { leaves(el).forEach(function (l) { t.push(clean(l.textContent)); }); }); return t.filter(function (x) { return /^\d{3,4}$/.test(x); })[0] || ''; };
    needRoom.forEach(function (x) { var k = x[1].getAttribute && x[1].getAttribute('_afrrk'); if (!k) return; var others = Array.prototype.filter.call(doc.querySelectorAll('[_afrrk="' + k + '"]'), function (el) { return el !== x[1] && !el.contains(x[1]) && !x[1].contains(el); }); var rm = int4(others); if (rm) { x[0].room = rm; out.partnerJoin.byKey++; } });
    needRoom = rowElOf.filter(function (x) { return !x[0].room; });
    if (needRoom.length && rowElOf.length > 1) {
      var groups = new Map();
      Array.prototype.forEach.call(doc.querySelectorAll('tr, [role=row]'), function (el) { if (rowElOf.some(function (x) { return x[1] === el || x[1].contains(el) || el.contains(x[1]); })) return; if (el.querySelector('th, [role=columnheader]')) return; var key = el.parentElement; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(el); });
      var best2 = null;
      groups.forEach(function (arr) { if (arr.length === rowElOf.length) { var hit = arr.filter(function (el) { return int4([el]); }).length; if (hit >= arr.length * 0.6 && (!best2 || hit > best2.hit)) best2 = { arr: arr, hit: hit }; } });
      if (best2) rowElOf.forEach(function (x, i) { if (!x[0].room) { var rm = int4([best2.arr[i]]); if (rm) { x[0].room = rm; out.partnerJoin.byIndex++; } } });
    }
    out.partnerJoin.stillMissing = rowElOf.filter(function (x) { return !x[0].room; }).length;
  } catch (e) { out.partnerJoin = { error: String(e).slice(0, 80) }; }
  try {
    var CI = /(checked[\s_-]*in|in[\s_-]*house|inhouse|check[\s_-]*in[\s_-]*complete|\bcheckedin\b)/i, NOTCI = /(not[\s_-]*checked|due[\s_-]*in|pre[\s_-]*arriv|expected)/i;
    var DEP = /(departed|checked[\s_-]*out|check[\s_-]*out[\s_-]*complete|\bcheckedout\b)/i, NOTDEP = /(due[\s_-]*out|expected[\s_-]*depart|not[\s_-]*departed)/i;
    var CAN = /cancel(l)?ed/i, NS = /no[\s_-]*show/i, WI = /walk[\s_-]*in/i, EXT = /exten(d|sion)/i, EARLY = /early[\s_-]*(dep|departure|out)/i;
    var ST = new RegExp('(' + CI.source + '|' + DEP.source + '|' + CAN.source + '|' + NS.source + '|' + WI.source + '|' + EXT.source + '|' + EARLY.source + ')', 'i');
    rowElOf.forEach(function (x) {
      var o2 = x[0], el = x[1], hint = '', src = '';
      if (o2.checkInBy) { src = 'checkInBy'; hint = 'initiated by ' + String(o2.checkInBy).slice(0, 30); }
      else if (o2.status) { src = 'status'; hint = o2.status; }
      else {
        var parts = [];
        Array.prototype.forEach.call(el.querySelectorAll('[title],[aria-label],[alt],svg,img,i,span,[class*=icon i],[class*=badge i],[class*=status i]'), function (n) {
          var cn = n.className && n.className.baseVal !== undefined ? n.className.baseVal : n.className;
          [n.getAttribute('title'), n.getAttribute('aria-label'), n.getAttribute('alt'), n.getAttribute('src') && String(n.getAttribute('src')).split('/').pop(), typeof cn === 'string' ? cn : ''].forEach(function (s) { if (s && ST.test(s)) parts.push(clean(s).slice(0, 40)); });
        });
        var rc = (el.getAttribute('class') || '') + ' ' + (el.getAttribute('title') || '') + ' ' + (el.getAttribute('aria-label') || '');
        if (ST.test(rc)) parts.push(clean(rc).slice(0, 40));
        if (parts.length) { src = 'badge'; hint = parts[0]; }
      }
      if (hint) { o2.statusHint = hint.slice(0, 40); o2.statusSource = src; o2.checkedIn = src === 'checkInBy' || (CI.test(hint) && !NOTCI.test(hint)); o2.departed = DEP.test(hint) && !NOTDEP.test(hint); o2.cancelled = CAN.test(hint); o2.noShow = NS.test(hint); o2.walkIn = WI.test(hint); o2.extended = EXT.test(hint); o2.earlyDeparture = EARLY.test(hint); }
    });
    out.statusFill = { statusText: rowElOf.filter(function (x) { return x[0].statusSource === 'status'; }).length, checkInBy: rowElOf.filter(function (x) { return x[0].statusSource === 'checkInBy'; }).length, badge: rowElOf.filter(function (x) { return x[0].statusSource === 'badge'; }).length, checkedIn: rowElOf.filter(function (x) { return x[0].checkedIn; }).length, departed: rowElOf.filter(function (x) { return x[0].departed; }).length, cancelled: rowElOf.filter(function (x) { return x[0].cancelled; }).length, noShow: rowElOf.filter(function (x) { return x[0].noShow; }).length, walkIn: rowElOf.filter(function (x) { return x[0].walkIn; }).length, extended: rowElOf.filter(function (x) { return x[0].extended; }).length, earlyDeparture: rowElOf.filter(function (x) { return x[0].earlyDeparture; }).length };
  } catch (e) { out.statusFill = { error: String(e).slice(0, 80) }; }
  try {
    var bd = { room: {}, want: {}, rowTitle: {} }, bump = function (g, s) { s = clean(s).slice(0, 50); if (s) bd[g][s] = (bd[g][s] || 0) + 1; };
    var CLS = /(check|house|occup|status|icon|done|ok|green|arriv|assign|ready|clean|dirty|inspect)/i;
    var scan = function (g, c) {
      if (!c) return;
      var seen = {};
      Array.prototype.concat.call([c], Array.prototype.slice.call(c.querySelectorAll('*'))).forEach(function (n) {
        ['title', 'aria-label', 'alt'].forEach(function (a) { var v = n.getAttribute && n.getAttribute(a); if (v && !/\d{5,}/.test(v) && !seen[a + v]) { seen[a + v] = 1; bump(g, a + ':' + v); } });
        var src = n.getAttribute && n.getAttribute('src'); if (src && !seen['s' + src]) { seen['s' + src] = 1; bump(g, 'src:' + String(src).split('/').pop().split('?')[0]); }
        var cn = n.className && n.className.baseVal !== undefined ? n.className.baseVal : n.className;
        if (typeof cn === 'string') cn.split(/\s+/).forEach(function (t) { if (t && t.length < 40 && CLS.test(t) && !seen['c' + t]) { seen['c' + t] = 1; bump(g, 'class:' + t); } });
      });
    };
    rowElOf.forEach(function (x) {
      var cs = cellsOf(x[1]) || []; var ci2 = -1, ri = -1;
      cs.forEach(function (c, i) { var t = clean(c.textContent); if (ci2 < 0 && x[0].conf && t.indexOf(x[0].conf) >= 0 && t.length < 40) ci2 = i; if (ri < 0 && x[0].room && new RegExp('(^|\\D)' + x[0].room + '(\\D|$)').test(t) && t.length < 30) ri = i; });
      if (ri >= 0) scan('room', cs[ri]);
      if (ci2 > 0) scan('want', cs[ci2 - 1]);
      var rt = x[1].getAttribute('title') || x[1].getAttribute('aria-label') || ''; if (rt) bump('rowTitle', rt);
    });
    var top = function (g) { return Object.keys(bd[g]).map(function (s) { return [s, bd[g][s]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 25); };
    out.badgeDiag = { rows: rowElOf.length, roomCell: top('room'), wantCell: top('want'), rowTitle: top('rowTitle'), roomBlank: rowElOf.filter(function (x) { return !x[0].room; }).length, roomAssigned: rowElOf.filter(function (x) { return x[0].room; }).length, roomStatusCounts: (function () { var m = {}; rowElOf.forEach(function (x) { var s = x[0].roomStatus || '(none)'; m[s] = (m[s] || 0) + 1; }); return m; })() };
  } catch (e) { out.badgeDiag = { error: String(e).slice(0, 80) }; }
  try {
    var shp = function (c) { var t = clean(c.textContent), ti = c.getAttribute('title') || (c.querySelector('[title]') && c.querySelector('[title]').getAttribute('title')) || ''; if (!t) return ti ? 'e+title' + ti.length : (c.querySelector('svg,img') ? 'icon' : 'e'); if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(t)) return 'date'; if (/^-?[A-Za-z]{0,3}\s?-?[\d,]+\.\d{2}$/.test(t)) return 'amt'; if (/^\d+$/.test(t)) return 'n' + t.length; if (/@/.test(t)) return 'at' + t.length; return 't' + t.length + (/[\u2026]|\.\.\.$/.test(t) ? '...' : '') + (ti ? '+title' : '') + (c.querySelector('svg,img') ? '+icon' : ''); };
    var shapes = [];
    rowElOf.slice(0, 5).forEach(function (x) { var cs = cellsOf(x[1]) || []; var cix = -1; cs.forEach(function (c, i) { if (cix < 0 && x[0].conf && clean(c.textContent) === x[0].conf) cix = i; }); shapes.push({ cells: cs.length, confCell: cix, shape: cs.map(shp).join(' ') }); });
    out.cellShapes = { headerCount: cols.length, confHeaderIdx: confIdx, cols: cols.map(function (c) { return c || '-'; }).join(','), rows: shapes };
  } catch (e) { out.cellShapes = { error: String(e).slice(0, 80) }; }
  var FILLKEYS = ['status', 'checkInBy', 'email', 'purposeOfStay', 'payment', 'nat', 'country', 'vip', 'market', 'specialRequests', 'membership', 'name', 'room', 'company', 'source', 'rateCode', 'agent', 'balance', 'rate', 'eta', 'etd', 'arrival', 'departure'];
  out.fill = { rows: out.rows.length }; FILLKEYS.forEach(function (k) { out.fill[k] = out.rows.filter(function (x) { return x[k] != null && x[k] !== ''; }).length; });
  if (!out.rows.length) {
    // structure report for tuning: tags/roles/classes only, no text
    var desc = function (n) { return n ? n.tagName.toLowerCase() + (n.getAttribute('role') ? '[role=' + n.getAttribute('role') + ']' : '') + (n.className && n.className.baseVal === undefined && n.className ? '.' + String(n.className).trim().split(/\s+/).slice(0, 2).join('.') : '') : ''; };
    var chain = [], cur0 = best; for (var z = 0; z < 8 && cur0; z++) { chain.push(desc(cur0)); cur0 = cur0.parentElement; }
    var achain = [], a0 = anchors[0]; for (var z2 = 0; z2 < 8 && a0; z2++) { achain.push(desc(a0)); a0 = a0.parentElement; }
    out.structure = { headerChain: chain, firstDataChain: achain, headerCells: hcells.length, anchors: anchors.length, rowsFound: rows.length };
    out.warnings.push('List found but rows could not be read. Open the extension options and send the structure report.');
  }
  // diagnostics for tuning: structure and value SHAPES only (no guest text)
  try {
    var dsc = function (n) { return n ? n.tagName.toLowerCase() + (n.getAttribute('role') ? '[role=' + n.getAttribute('role') + ']' : '') + (n.hasAttribute('_afrrk') ? '[_afrrk]' : '') + (typeof n.className === 'string' && n.className ? '.' + n.className.trim().split(/\s+/).slice(0, 3).join('.') : '') + '(' + n.children.length + ')' : ''; };
    var ch = function (n, k) { var a = []; for (var q2 = 0; q2 < k && n; q2++) { a.push(dsc(n)); n = n.parentElement; } return a; };
    var a1 = anchors[0], rowEl = a1 && (a1.closest('tr, [role=row]') || a1.parentElement);
    out.diag = { headerChain: ch(best, 10), anchorChain: ch(a1, 10), anchors: anchors.length, headerTexts: htexts, cols: cols,
      rowCells: rowEl ? Array.prototype.slice.call(rowEl.children).slice(0, 24).map(function (c) { return dsc(c) + ':' + shapeOf(clean(c.textContent)); }) : [],
      rowLeafShapes: rowEl ? leaves(rowEl).map(function (x) { return shapeOf(clean(x.textContent)); }).slice(0, 40) : [],
      sameRowKeyElements: rowEl && rowEl.getAttribute('_afrrk') ? doc.querySelectorAll('[_afrrk="' + rowEl.getAttribute('_afrrk') + '"]').length : 0,
      matchedHeaders: cols.filter(Boolean).length, headerCount: htexts.length, maxRowCells: rowEl ? (cellsOf(rowEl) || rowEl.children).length : 0, partnerJoin: out.partnerJoin, fill: out.fill, tablesOnPage: doc.querySelectorAll('table').length, gridsOnPage: doc.querySelectorAll('[role=grid],[role=treegrid],[role=table]').length, ojTables: doc.querySelectorAll('oj-table,oj-data-grid').length, usedFallback: out.rows.filter(function (x) { return x.fallback; }).length, nameMiss: out.nameMiss || [] };
  } catch (e) { out.diag = { error: String(e).slice(0, 80) }; }
  out.rowsRead = out.rows.length;
  // list type: breadcrumb, then page title (h1), then dates; records how it was decided
  var uniq = function (k) { var s = {}; out.rows.forEach(function (r) { if (r[k]) s[r[k]] = 1; }); return Object.keys(s); };
  var head = (doc.body.innerText || '').slice(0, 4000);
  var kindOfText = function (t) { return /in[- ]?house/i.test(t) ? 'inhouse' : /departure/i.test(t) ? 'departures' : /arrival/i.test(t) ? 'arrivals' : null; };
  var bc = head.match(/Dashboard\s*\/[^\n]{0,120}/), h1 = doc.querySelector('h1, [role=heading][aria-level="1"]');
  var byBc = bc && kindOfText(bc[0].replace(/Dashboard\s*\/\s*/i, '').split('/').pop());
  var byTitle = h1 && kindOfText(h1.textContent || '');
  var hk = null, hseen = [];
  doc.querySelectorAll('h1, h2, h3, [role=heading], [class*=title i], [class*=Title], [role=tab][aria-selected=true]').forEach(function (h) { var t = clean(h.textContent).slice(0, 60); if (!t) return; var m = t.toLowerCase().replace(/\d+/g, '#').match(/^(manage )?(arrivals?|departures?|in[- ]?house( guests?)?)\s*(\(#\))?$/); if (m && !hk) hk = /arriv/.test(m[2]) ? 'arrivals' : /depart/.test(m[2]) ? 'departures' : 'inhouse'; if (hseen.length < 8) hseen.push(t); });
  out.headingsSeen = hseen;
  if (hk) { out.listType = hk; out.detectedBy = 'heading'; }
  else if (byBc) { out.listType = byBc; out.detectedBy = 'breadcrumb'; }
  else if (byTitle) { out.listType = byTitle; out.detectedBy = 'title'; }
  else if (out.rows.length > 1 && uniq('arrival').length === 1 && uniq('departure').length > 1) { out.listType = 'arrivals'; out.detectedBy = 'dates'; }
  else if (out.rows.length > 1 && uniq('departure').length === 1 && uniq('arrival').length > 1) { out.listType = 'departures'; out.detectedBy = 'dates'; }
  else {
    var nowD = new Date(), pad = function (n) { return ('0' + n).slice(-2); }, today = pad(nowD.getDate()) + '-' + pad(nowD.getMonth() + 1) + '-' + nowD.getFullYear();
    var nA = out.rows.filter(function (r) { return r.arrival === today && r.departure !== today; }).length, nD = out.rows.filter(function (r) { return r.departure === today && r.arrival !== today; }).length, nH = out.rows.filter(function (r) { return r.arrival && r.departure && r.arrival !== today && r.departure !== today; }).length;
    if (out.rows.length && nA === out.rows.length) { out.listType = 'arrivals'; out.detectedBy = 'dates-today'; }
    else if (out.rows.length && nD === out.rows.length) { out.listType = 'departures'; out.detectedBy = 'dates-today'; }
    else if (out.rows.length && nH === out.rows.length) { out.listType = 'inhouse'; out.detectedBy = 'dates-today'; }
    else { out.listType = 'unknown'; out.unrecognised = true; }
  }
  out.pageSignature = { frozenSplit: frozenSplit, breadcrumb: bc ? bc[0].replace(/\s+/g, ' ').trim() : '', title: h1 ? clean(h1.textContent).slice(0, 80) : '', headers: htexts.map(function (c) { return c.slice(0, 40); }).slice(0, 30) };
  var COLS = { departures: ['room', 'roomStatus', 'balance', 'rate', 'etd', 'company', 'name', 'conf'], arrivals: ['room', 'roomStatus', 'name', 'conf', 'adults', 'children', 'rate', 'rateCode', 'company', 'agent', 'nights', 'arrival', 'departure', 'balance'], inhouse: ['room', 'roomStatus', 'name', 'conf', 'adults', 'children', 'rate', 'rateCode', 'company', 'agent', 'nights', 'arrival', 'departure', 'balance'], unknown: ['room', 'roomStatus', 'name', 'conf', 'rate', 'balance', 'arrival', 'departure'] };
  if (out.listType === 'arrivals') out.rows.forEach(function (r) { if (r.etd && !r.eta) r.eta = r.etd; });
  // Per-room review flags (values never sent, only booleans / a source type). null = the list has no such column.
  (function () {
    var R = out.rows, has = function (k) { return R.some(function (r) { return r[k] != null && r[k] !== ''; }); };
    var hasNat = has('nat') || has('country'), hasBal = has('balance') || R.some(function (r) { return r.balanceNum != null; }), hasSrc = has('source') || has('company') || has('agent') || has('rateCode'), hasType = has('resType');
    R.forEach(function (r) {
      var nat = String(r.nat || r.country || '').replace(/[\s\-]/g, ''), bal = r.balanceNum != null ? r.balanceNum : (r.balance ? parseFloat(String(r.balance).replace(/[^\d.\-]/g, '')) : NaN);
      var src = [r.source, r.company, r.agent, r.rateCode].join(' ');
      r.flags = {
        natOk: hasNat ? !!nat : null,
        settled: hasBal ? (isNaN(bal) ? null : Math.abs(bal) < 0.01) : null,
        sourceType: hasSrc ? (/agoda/i.test(src) ? 'Agoda' : /make\s*my\s*trip|\bmmt\b/i.test(src) ? 'MakeMyTrip' : /hotel\s*beds/i.test(src) ? 'HotelBeds' : /emirates/i.test(src) ? 'Emirates' : /booking/i.test(src) ? 'Booking.com' : 'other') : null,
        tourismFeeAED: hasSrc && /agoda|make\s*my\s*trip|\bmmt\b|hotel\s*beds|emirates/i.test(src) && +r.nights > 0 ? 15 * parseInt(r.nights, 10) : null,
        walkIn: /walk/i.test([r.resType, r.source].join(' ')) ? true : (hasType ? false : null)
      };
    });
  })();
  out.columns = COLS[out.listType];   // the columns the Hub should show, in this order
  out.rows.sort(function (x, y) { return String(x.room || '').localeCompare(String(y.room || ''), undefined, { numeric: true }); });
  out.todayGuess = out.listType === 'arrivals' ? uniq('arrival')[0] : out.listType === 'departures' ? uniq('departure')[0] : null;
  out.dayUse = out.rows.filter(function (r) { return /^9\d{3}$/.test(r.room || '') ; }).length;
  if (out.totalResults != null && out.rowsRead < out.totalResults) out.warnings.push('Partial: ' + out.rowsRead + ' of ' + out.totalResults + ' rows are loaded. Scroll the list or raise "Show" and run again.');
  return out;
}
