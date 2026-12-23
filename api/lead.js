// Website lead sender (Vercel serverless function, POST /api/lead).
//
// Every quote / estimate form on the site posts here. This function emails
// the lead through Hostinger's Mail API, from the business mailbox, so no
// outside form service is involved.
//
// Settings live in the Vercel project's environment variables, never here:
//   HOSTINGER_MAIL_API_TOKEN  Mail API token (scoped to the sending mailbox)
//   LEAD_FROM_EMAIL           mailbox that sends the lead
//   LEAD_TO_EMAIL             where leads are delivered

const API = 'https://api.mail.hostinger.com/api/v1';

const ALLOWED_HOSTS = [
  'honolulupaintanddrywall.com',
  'www.honolulupaintanddrywall.com',
];
// Vercel preview copies of this project
const PREVIEW_HOST = /^honolulu-paint-drywall[a-z0-9-]*\.vercel\.app$/;

const MAX_PHOTOS = 5;
const MAX_PHOTO_BYTES_TOTAL = 3.2 * 1024 * 1024; // base64 adds a third; Vercel caps a request at 4.5MB

const SOURCES = {
  home: 'Home page quote form',
  gallery: 'Gallery page form',
  'free-estimate': 'Free estimate page (/free-estimate)',
};

let cachedMailboxId = null;

function clean(value, max) {
  if (typeof value !== 'string') return '';
  // strip control characters except newlines and tabs
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function originAllowed(req) {
  const origin = req.headers.origin || req.headers.referer || '';
  let host;
  try { host = new URL(origin).hostname; } catch (e) { return false; }
  return ALLOWED_HOSTS.includes(host) || PREVIEW_HOST.test(host);
}

async function mailboxId(token, address) {
  if (cachedMailboxId) return cachedMailboxId;
  const r = await fetch(API + '/me', {
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
  });
  if (!r.ok) throw new Error('mailbox lookup failed (' + r.status + ')');
  const json = await r.json();
  const boxes = (json && json.data && json.data.mailboxes) || [];
  const box = boxes.find((b) => (b.address || '').toLowerCase() === address.toLowerCase());
  if (!box) throw new Error('sending mailbox not available to this token');
  cachedMailboxId = box.resourceId;
  return cachedMailboxId;
}

function checkPhotos(list) {
  if (!Array.isArray(list)) return { photos: [], skipped: 0 };
  const photos = [];
  let total = 0;
  let skipped = 0;
  for (const p of list.slice(0, MAX_PHOTOS)) {
    const contentType = clean(p && p.contentType, 50).toLowerCase();
    const content = typeof (p && p.content) === 'string' ? p.content.replace(/\s/g, '') : '';
    if (!/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(contentType) || !/^[A-Za-z0-9+/]+=*$/.test(content)) {
      skipped++;
      continue;
    }
    const bytes = Math.floor((content.length * 3) / 4);
    if (total + bytes > MAX_PHOTO_BYTES_TOTAL) { skipped++; continue; }
    total += bytes;
    const ext = contentType.split('/')[1].replace('jpeg', 'jpg');
    const base = clean(p.filename, 80).replace(/[^A-Za-z0-9._-]/g, '_').replace(/\.[^.]*$/, '') || 'photo';
    photos.push({ filename: base + '.' + ext, contentType, content });
  }
  skipped += Math.max(0, list.length - MAX_PHOTOS);
  return { photos, skipped };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }
  if (!originAllowed(req)) return res.status(403).json({ ok: false, error: 'forbidden' });

  const body = req.body && typeof req.body === 'object' ? req.body : {};

  // Honeypot: real visitors never fill this hidden field. Pretend success.
  if (clean(body._honey, 200)) return res.status(200).json({ ok: true });

  const name = clean(body.name, 100);
  const phone = clean(body.phone, 40);
  const email = clean(body.email, 200);
  const job = clean(body.job, 60);
  const area = clean(body.area, 100);
  const details = clean(body.details, 5000);
  const cameFrom = clean(body.cameFrom, 300);
  const source = SOURCES[body.source] ? body.source : 'home';

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  if (!name) return res.status(400).json({ ok: false, error: 'name_required' });
  if (phone.replace(/\D/g, '').length < 7 && !emailOk) {
    return res.status(400).json({ ok: false, error: 'contact_required' });
  }

  const token = process.env.HOSTINGER_MAIL_API_TOKEN;
  const from = process.env.LEAD_FROM_EMAIL;
  const to = process.env.LEAD_TO_EMAIL;
  if (!token || !from || !to) {
    console.error('lead: missing HOSTINGER_MAIL_API_TOKEN, LEAD_FROM_EMAIL or LEAD_TO_EMAIL');
    return res.status(500).json({ ok: false, error: 'not_configured' });
  }

  const { photos, skipped } = checkPhotos(body.photos);

  const rows = [
    ['Name', name],
    ['Phone', phone || '-'],
    ['Email', emailOk ? email : (email || '-')],
    ['Job type', job || '-'],
    ['Neighborhood / ZIP', area],
    ['Details', details || '-'],
    ['Photos', photos.length ? photos.length + ' attached' : ''],
    ['Photos not attached', skipped ? skipped + ' (too large or not an image). Ask the customer to text them.' : ''],
    ['Came from', SOURCES[source] + (cameFrom ? ' (' + cameFrom + ')' : '')],
  ].filter(([, v]) => v);

  const subject = 'New quote request: ' + (job || 'Website') + ' (' + name + ')';
  const text = rows.map(([k, v]) => k + ': ' + v).join('\n') +
    (emailOk ? '\n\nTo reply, email ' + email : '') +
    (phone ? '\nTo call or text: ' + phone : '');

  const replyLinks = [];
  if (emailOk) {
    replyLinks.push('<a href="mailto:' + encodeURI(email) + '?subject=' +
      encodeURIComponent('Re: your ' + (job || 'quote') + ' request') + '">Reply by email</a>');
  }
  if (phone.replace(/\D/g, '').length >= 7) {
    const tel = phone.replace(/[^\d+]/g, '');
    replyLinks.push('<a href="tel:' + tel + '">Call</a>', '<a href="sms:' + tel + '">Text</a>');
  }
  const html =
    '<div style="font-family:Arial,sans-serif;font-size:15px;color:#1b1c1e">' +
    '<h2 style="margin:0 0 12px;font-size:18px">New quote request from the website</h2>' +
    '<table cellpadding="8" style="border-collapse:collapse">' +
    rows.map(([k, v]) =>
      '<tr><td style="border:1px solid #ddd;background:#f6f6f6;font-weight:bold;vertical-align:top">' + escapeHtml(k) +
      '</td><td style="border:1px solid #ddd;white-space:pre-wrap">' + escapeHtml(v) + '</td></tr>').join('') +
    '</table>' +
    (replyLinks.length ? '<p style="margin-top:16px">' + replyLinks.join(' &nbsp;·&nbsp; ') + '</p>' : '') +
    '</div>';

  try {
    const id = await mailboxId(token, from);
    const r = await fetch(API + '/mailboxes/' + encodeURIComponent(id) + '/send', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        to: [to],
        displayName: 'Website Lead',
        subject,
        text,
        html,
        attachments: photos.length ? photos : undefined,
      }),
    });
    if (!r.ok) {
      const detail = await r.text().catch(() => '');
      if (r.status === 401 || r.status === 403 || r.status === 404) cachedMailboxId = null;
      console.error('lead: send failed', r.status, detail.slice(0, 300));
      return res.status(502).json({ ok: false, error: 'send_failed' });
    }
    return res.status(200).json({ ok: true, photosAttached: photos.length, photosSkipped: skipped });
  } catch (err) {
    console.error('lead: error', err && err.message);
    return res.status(502).json({ ok: false, error: 'send_failed' });
  }
};
