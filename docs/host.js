// Stand-in for the Files host: local state in localStorage, owner context, route hash.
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
  window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
}
