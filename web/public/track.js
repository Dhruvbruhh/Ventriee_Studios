/* Ventriee visitor tracking snippet.
 *
 * Embed on a client's website (one line, no build step):
 *   <script async defer src="https://<your-host>/track.js"></script>
 * and tell it which workspace/company this site belongs to with meta tags:
 *   <meta name="ventriee-org" content="<org-uuid>">
 *   <meta name="ventriee-company" content="<company-uuid>">
 *
 * It sends one privacy-friendly page-view event to the track-visit Edge
 * Function. No IPs are stored: country/device are derived in the browser and
 * sent as fields. See supabase/functions/track-visit/index.ts + STATUS.md.
 */
(function () {
  var org = (document.querySelector('meta[name="ventriee-org"]') || {}).content;
  var company = (document.querySelector('meta[name="ventriee-company"]') || {}).content;
  if (!org || !company) return;

  var ENDPOINT = '<SUPABASE_URL>/functions/v1/track-visit';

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
    org_id: org,
    company_id: company,
    path: location.pathname + location.search,
    ref_domain: refDomain(),
    country: country(),
    device_type: deviceType(),
  };

  try {
    // sendBeacon survives page unload; fall back to fetch.
    if (navigator.sendBeacon) {
      var ok = navigator.sendBeacon(ENDPOINT, new Blob([JSON.stringify(payload)], { type: 'application/json' }));
      if (ok) return;
    }
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (e) { /* tracking must never break the host site */ }
})();
