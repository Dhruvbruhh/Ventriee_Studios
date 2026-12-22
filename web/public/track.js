/* Ventriee visitor tracking snippet.
 *
 * Copy the ready-made line from the client's page in the dashboard:
 *   <script async src="https://<your-host>/track.js"
 *     data-company="<company-uuid>" data-endpoint="<supabase-url>/functions/v1/track-visit"></script>
 *
 * It sends one privacy-friendly page-view event to the track-visit Edge
 * Function. No cookies, IPs or query strings: country/device are derived in the
 * browser and sent as fields. See supabase/functions/track-visit/index.ts + STATUS.md.
 */
(function () {
  var tag = document.currentScript;
  var company = tag && tag.getAttribute('data-company');
  var ENDPOINT = tag && tag.getAttribute('data-endpoint');
  if (!company || !ENDPOINT) return;

  function deviceType() {
    var m = navigator.userAgent.match(/Android|iPhone|iPad|iPod|Mobile/i);
    if (!m) return 'desktop';
    return /iPad|Tablet/i.test(navigator.userAgent) ? 'tablet' : 'mobile';
  }
  function country() {
    var lang = navigator.language || 'en';
    return lang.split('-')[1] ? lang.split('-')[1].toLowerCase() : '';
  }
  function refDomain() {
    var r = document.referrer;
    if (!r) return '';
    try { return new URL(r).hostname; } catch (e) { return ''; }
  }

  var payload = {
    company_id: company,
    path: location.pathname,
    ref_domain: refDomain(),
    country: country(),
    device_type: deviceType(),
  };

  try {
    // text/plain needs no CORS preflight. sendBeacon survives page unload; fall back to fetch.
    if (navigator.sendBeacon) {
      var ok = navigator.sendBeacon(ENDPOINT, new Blob([JSON.stringify(payload)], { type: 'text/plain' }));
      if (ok) return;
    }
    fetch(ENDPOINT, {
      method: 'POST',
      mode: 'no-cors',
      body: JSON.stringify(payload),
    }).catch(function () {});
  } catch (e) { /* tracking must never break the host site */ }
})();
