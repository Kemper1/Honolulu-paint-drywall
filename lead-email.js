/* ================================================================
   WHERE WEBSITE LEADS GO
   Every quote / estimate form on the site sends to this one address.
   To change it, edit this line only.

   Delivery is handled by FormSubmit (formsubmit.co, free, no account).
   The first time a form is sent to a NEW address, FormSubmit emails that
   address a one-time "Activate Form" link. Click it once and every lead
   after that arrives as a normal email.
   ================================================================ */
window.HPD_LEAD_EMAIL = 'chad@honolulupaintanddrywall.com';

/* Sends a lead without photos, using FormSubmit's documented AJAX call
   (JSON in, JSON out). `fields` is a plain object of label -> value.
   Resolves on success, rejects on failure, so a form never shows
   "received" unless the lead really went out. */
window.hpdSendLead = function (fields) {
  var payload = { _template: 'table', _captcha: 'false' };
  Object.keys(fields).forEach(function (k) { payload[k] = fields[k]; });

  return fetch('https://formsubmit.co/ajax/' + window.HPD_LEAD_EMAIL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify(payload)
  }).then(function (r) {
    return r.text().then(function (t) {
      if (!r.ok) throw new Error('status ' + r.status + ': ' + t.slice(0, 200));
      try { return JSON.parse(t); } catch (e) { return {}; }
    });
  }).then(function (json) {
    if (json && (json.success === false || json.success === 'false')) {
      throw new Error(json.message || 'Lead not sent');
    }
    return json;
  });
};

/* Sends a lead WITH photos. FormSubmit only supports file attachments on a
   normal (full page) form post, so this posts the form itself and FormSubmit
   sends the visitor back to /thanks. `fields` become hidden inputs; the
   photo input must be inside the form. Total photo size must stay under
   10MB (check with hpdPhotosFit first). */
window.hpdSubmitWithPhotos = function (form, fields, photoInput) {
  var hidden = {
    _template: 'table',
    _captcha: 'false',
    _next: location.origin + '/thanks'
  };
  Object.keys(fields).forEach(function (k) { hidden[k] = fields[k]; });
  // Use only our own named fields, so nothing is sent twice.
  Array.prototype.forEach.call(form.elements, function (el) {
    if (el.name && el.name !== '_honey' && el !== photoInput) el.removeAttribute('name');
  });
  Object.keys(hidden).forEach(function (k) {
    var input = document.createElement('input');
    input.type = 'hidden';
    input.name = k;
    input.value = hidden[k];
    form.appendChild(input);
  });
  photoInput.name = 'attachment';
  form.action = 'https://formsubmit.co/' + window.HPD_LEAD_EMAIL;
  form.method = 'POST';
  form.enctype = 'multipart/form-data';
  HTMLFormElement.prototype.submit.call(form);
};

window.hpdPhotosFit = function (files) {
  var total = 0;
  for (var i = 0; i < files.length; i++) total += files[i].size || 0;
  return total <= 9.5 * 1024 * 1024; // FormSubmit's limit is 10MB per submission
};
