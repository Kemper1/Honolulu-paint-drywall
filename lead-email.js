/* ================================================================
   WEBSITE LEADS
   Every quote / estimate form on the site sends to /api/lead, which
   emails the lead from the business mailbox. Where leads go is set in
   the Vercel project's settings (LEAD_TO_EMAIL), not in this file.
   ================================================================ */

(function () {
  var MAX_PHOTOS = 5;
  var PHOTO_BUDGET = 3 * 1024 * 1024; // keeps the request under Vercel's 4.5MB cap
  var MAX_SIDE = 1600;                // phone photos are shrunk to this size

  function readAsDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = reject;
      fr.readAsDataURL(blob);
    });
  }

  // Shrink a photo to a JPEG no wider/taller than MAX_SIDE. Resolves null if
  // the browser can't read the image (the lead still goes without it).
  function shrink(file) {
    return new Promise(function (resolve) {
      if (!/^image\//.test(file.type || '')) return resolve(null);
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * scale));
        c.height = Math.max(1, Math.round(img.naturalHeight * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (blob) { resolve(blob); }, 'image/jpeg', 0.82);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  }

  function preparePhotos(files) {
    files = Array.prototype.slice.call(files || [], 0, MAX_PHOTOS);
    var out = [];
    var used = 0;
    var skipped = Math.max(0, (files.length || 0) - MAX_PHOTOS);
    return files.reduce(function (chain, file, i) {
      return chain.then(function () {
        return shrink(file).then(function (blob) {
          if (!blob || used + blob.size > PHOTO_BUDGET) { skipped++; return; }
          used += blob.size;
          return readAsDataUrl(blob).then(function (dataUrl) {
            var base = (file.name || 'photo').replace(/\.[^.]*$/, '') || 'photo';
            out.push({ filename: (i + 1) + '-' + base + '.jpg', contentType: 'image/jpeg', content: dataUrl.split(',')[1] });
          });
        });
      });
    }, Promise.resolve()).then(function () { return { photos: out, skipped: skipped }; });
  }

  /* Sends a lead. `lead` is { source, name, phone, email, job, area, details,
     cameFrom, _honey }. `files` is an optional FileList/array of photos.
     Resolves { photosAttached, photosSkipped } on success and rejects on
     failure, so a form never shows "received" unless the lead went out. */
  window.hpdSendLead = function (lead, files) {
    return preparePhotos(files).then(function (prepared) {
      var body = Object.assign({}, lead, { photos: prepared.photos });
      var ctrl = window.AbortController ? new AbortController() : null;
      var timer = ctrl && setTimeout(function () { ctrl.abort(); }, 45000);
      return fetch('/api/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (json) {
          if (timer) clearTimeout(timer);
          if (!r.ok || !json.ok) throw new Error('status ' + r.status + ': ' + (json.error || 'unknown'));
          return {
            photosAttached: json.photosAttached || 0,
            photosSkipped: (json.photosSkipped || 0) + prepared.skipped
          };
        });
      }, function (err) {
        if (timer) clearTimeout(timer);
        throw err;
      });
    });
  };
})();
