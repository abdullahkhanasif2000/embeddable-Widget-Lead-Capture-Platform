// A small read-only page: calendar, publish history and mock previews.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const link = (url) => (url && /^https?:\/\//.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener">open</a>` : '');
const badge = (s) => `<span class="b b-${esc(s)}">${esc(s)}</span>`;

const STYLE = `
body{font:14px/1.5 system-ui,sans-serif;margin:0;background:#f6f5f1;color:#1d1c1a}
main{max-width:1100px;margin:0 auto;padding:24px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:28px 0 8px;text-transform:uppercase;letter-spacing:.06em;color:#6b675f}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e3e0d8}
th,td{text-align:left;padding:7px 10px;border-bottom:1px solid #eeebe4;vertical-align:top}
th{font-size:12px;color:#6b675f;background:#fbfaf7}
td.text{max-width:380px;white-space:pre-wrap;word-break:break-word}
.b{display:inline-block;padding:1px 8px;border-radius:99px;font-size:12px;background:#e9e6de}
.b-published,.b-success{background:#d6f0dc;color:#17602b}.b-approved{background:#dbe7fb;color:#1c4a9c}
.b-failed,.b-rejected,.b-blocked{background:#f8dcd9;color:#96261c}.b-needs_review,.b-unknown{background:#fbe9c4;color:#7a5200}
.b-in_progress,.b-sending,.b-claimed{background:#e7defa;color:#4b2a94}
.muted{color:#8a857b}.card{background:#fff;border:1px solid #e3e0d8;border-radius:12px;padding:20px;max-width:560px;white-space:pre-wrap;word-break:break-word}
code{background:#eceae3;padding:1px 5px;border-radius:4px}`;

const page = (title, body, refresh) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">${refresh ? '<meta http-equiv="refresh" content="5">' : ''}
<title>${esc(title)}</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`;

const table = (head, rows) => (rows.length === 0 ? '<p class="muted">Nothing yet.</p>'
  : `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`);

export function renderDashboard({ routes, variants, slots, history }) {
  const body = `
<h1>Social Media Studio</h1>
<p class="muted">Read-only view, refreshes every 5 seconds. Routing: ${Object.entries(routes).map(([p, a]) => `<code>${esc(p)} → ${esc(a)}</code>`).join(' ')}</p>
<h2>Calendar</h2>
${table(['Slot', 'When (UTC)', 'Variant', 'Platform', 'Status', 'Attempts', 'Live post', 'Note'], slots.map((s) => `<tr>
<td>${s.id}</td><td>${esc(s.scheduled_at)}</td><td>${s.variant_id}</td><td>${esc(s.platform)}</td><td>${badge(s.status)}</td>
<td>${s.attempts}</td><td>${link(s.published_url)}</td><td>${esc(s.note)}</td></tr>`))}
<h2>Publish history</h2>
${table(['Attempt', 'Slot', 'Idempotency key', 'Adapter', 'Trigger', 'Result', 'Link', 'Started (UTC)', 'Detail'], history.map((a) => `<tr>
<td>${a.id}</td><td>${a.slot_id}</td><td><code>${esc(a.idempotency_key)}</code></td><td>${esc(a.adapter)}</td><td>${esc(a.trigger)}</td>
<td>${badge(a.status)}</td><td>${link(a.url)}</td><td>${esc(a.started_at)}</td><td>${esc(a.error)}</td></tr>`))}
<h2>Variants</h2>
${table(['Id', 'Post', 'Platform', 'Status', 'Text'], variants.map((v) => `<tr>
<td>${v.id}</td><td>${v.post_id}</td><td>${esc(v.platform)}</td><td>${badge(v.status)}</td><td class="text">${esc(v.text)}</td></tr>`))}`;
  return page('Social Media Studio', body, true);
}

export function renderMockPost(post) {
  return page(`Mock post ${post.id}`, `
<h1>Mock post preview</h1>
<p class="muted">Adapter <code>${esc(post.adapter)}</code> would have posted this at ${esc(post.created_at)}. Nothing was sent to a real platform.</p>
<div class="card">${esc(post.text)}</div>
<p class="muted">Idempotency key: <code>${esc(post.idempotency_key)}</code></p>`);
}
