// Stand-in for the Files host: local state in localStorage, owner context, route hash.
// First script in the page: catch extension messages before the app starts, queue them, the app drains the queue.
window.__opQ = [];
window.addEventListener('message', function (e) {
  if (window.__opLive) return;
  var d = e.data;
  if (d && d.source === 'opera-ext' && e.origin === location.origin) window.__opQ.push({ data: d, origin: e.origin, source: e.source, t0: performance.now() });
});
(function () {
  var P = 'hub.state.';
  // OPERA fallback payload: keep it, then clear the fragment so it never stays in the address bar or router.
  var __h = location.hash;
  if (/^#d=/.test(__h)) { window.__dHash = __h.slice(3); try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} }
  window.instinctFile = Object.freeze({
    initialRoute: decodeURIComponent((/^#d=/.test(__h) ? '' : location.hash.slice(1)) || '/'),
    route: function () {},
    asset: function (v) { return v; },
    live: undefined,
    request: function (method, params) {
      try {
        if (method === 'context') return Promise.resolve({ isOwnerUser: true });
        if (method === 'local.read') { var v = localStorage.getItem(P + params.key); return Promise.resolve(v === null ? { status: 'saved' } : { status: 'saved', value: v }); }
        if (method === 'local.write') { localStorage.setItem(P + params.key, params.value); try { window.dispatchEvent(new CustomEvent('hub-write', { detail: params.key })); } catch (e) {} return Promise.resolve({ status: 'saved' }); }
      } catch (e) { return Promise.resolve({ status: 'unavailable' }); }
      return Promise.resolve({ status: 'unavailable' });
    }
  });
})();

if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      var announce = function () { window.__hubUpdate = { reg: reg }; try { window.dispatchEvent(new Event('hub-update')); } catch (e) {} };
      if (reg.waiting && navigator.serviceWorker.controller) announce();
      reg.addEventListener('updatefound', function () {
        var nw = reg.installing; if (!nw) return;
        nw.addEventListener('statechange', function () { if (nw.state === 'installed' && navigator.serviceWorker.controller) announce(); });
      });
      // Long-open desk tabs: check for a new build every 15 minutes and whenever the tab comes back.
      setInterval(function () { try { reg.update(); } catch (e) {} }, 15 * 60 * 1000);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) { try { reg.update(); } catch (e) {} } });
    }).catch(function () {});
    var reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      // A new service worker took over: reload once so the page runs the new files.
      if (reloaded) return; reloaded = true; location.reload();
    });
  });
}
