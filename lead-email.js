/* ================================================================
   WHERE WEBSITE LEADS GO
   Every quote / estimate form on the site sends to this one address.
   To change it, edit this line only.

   Delivery is handled by FormSubmit (formsubmit.co, free, no account).
   The first time a form is sent to a NEW address, FormSubmit emails that
   address a one-time "Activate Form" link. Click it once and every lead
   after that arrives as a normal email.
   ================================================================ */
window.HPD_LEAD_EMAIL = 'contact@honolulupaintanddrywall.com';

/* Sends a lead. `fields` is a plain object of label -> value.
   `files` is an optional array of File objects (photos).
   Returns a Promise that resolves on success and rejects on failure,
   so a form never shows "received" unless the lead really went out. */
window.hpdSendLead = function (fields, files) {
  var endpoint = 'https://formsubmit.co/ajax/' + window.HPD_LEAD_EMAIL;
  var MAX_TOTAL = 9.5 * 1024 * 1024; // FormSubmit's limit is 10MB per submission

  function post(withFiles) {
    var body = new FormData();
    Object.keys(fields).forEach(function (k) { body.append(k, fields[k]); });
    body.append('_template', 'table');
    body.append('_captcha', 'false');
    if (withFiles) {
      withFiles.forEach(function (f) { body.append('attachment', f, f.name); });
    }
    return fetch(endpoint, {
      method: 'POST',
      headers: { 'Accept': 'application/json' },
      body: body
    }).then(function (r) {
      if (!r.ok) throw new Error('Lead not sent (status ' + r.status + ')');
      return r.json().catch(function () { return {}; });
    }).then(function (json) {
      if (json && (json.success === false || json.success === 'false')) {
        throw new Error(json.message || 'Lead not sent');
      }
      return json;
    });
  }

  files = (files || []).filter(Boolean);
  var total = files.reduce(function (n, f) { return n + (f.size || 0); }, 0);
  var sendable = total <= MAX_TOTAL ? files : [];
  var skipped = files.length - sendable.length;

  function notePhotos(n) {
    if (n) fields['Photos'] = n + ' photo(s) were too large to attach. Ask the customer to text them.';
  }
  notePhotos(skipped);

  return post(sendable.length ? sendable : null).catch(function (err) {
    // If photos were the problem, still get the lead through without them.
    if (!sendable.length) throw err;
    skipped = files.length;
    notePhotos(skipped);
    return post(null);
  }).then(function () {
    return { photosSkipped: skipped };
  });
};
