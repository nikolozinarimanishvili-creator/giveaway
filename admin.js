const loginCard = document.querySelector('#login-card');
const dashboard = document.querySelector('#dashboard');
const actions = document.querySelector('#admin-actions');
const loginForm = document.querySelector('#login-form');
const loginMessage = document.querySelector('#login-message');
const dashboardMessage = document.querySelector('#dashboard-message');
const entriesBody = document.querySelector('#entries-body');
const search = document.querySelector('#search');
let debounce;

function esc(text) { return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
function dateLabel(value) { return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)); }
async function load(q = '') {
  const response = await fetch(`/api/admin/submissions?q=${encodeURIComponent(q)}`);
  if (response.status === 401) { showLogin(); throw new Error('Your session ended. Please sign in again.'); }
  const data = await response.json();
  document.querySelector('#count').textContent = data.total;
  entriesBody.innerHTML = data.entries.map(x => `<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.email)}</td><td>${esc(x.location)}</td><td>${esc(dateLabel(x.createdAt))}</td><td><button class="delete-button" data-id="${esc(x.id)}" aria-label="Delete ${esc(x.name)}">Delete</button></td></tr>`).join('');
  document.querySelector('#empty-state').hidden = data.entries.length !== 0;
}
function showDashboard() { loginCard.hidden = true; dashboard.hidden = false; actions.hidden = false; load().catch(e => dashboardMessage.textContent = e.message); }
function showLogin() { loginCard.hidden = false; dashboard.hidden = true; actions.hidden = true; }
loginForm.addEventListener('submit', async e => { e.preventDefault(); loginMessage.textContent = ''; try { const response = await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: document.querySelector('#password').value }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error); loginForm.reset(); showDashboard(); } catch (error) { loginMessage.className = 'form-message error'; loginMessage.textContent = error.message; } });
search.addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(() => load(search.value).catch(e => dashboardMessage.textContent = e.message), 180); });
entriesBody.addEventListener('click', async e => { const button = e.target.closest('[data-id]'); if (!button) return; if (!confirm('Delete this participant entry? This cannot be undone.')) return; const response = await fetch(`/api/admin/submissions/${encodeURIComponent(button.dataset.id)}`, { method: 'DELETE' }); if (response.ok) { dashboardMessage.textContent = 'Entry deleted.'; load(search.value); } else dashboardMessage.textContent = 'Could not delete that entry.'; });
document.querySelector('#export-btn').addEventListener('click', async () => { const response = await fetch(`/api/admin/submissions?format=csv&q=${encodeURIComponent(search.value)}`); if (!response.ok) return; const blob = await response.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'giveaway-demo-entries.csv'; a.click(); URL.revokeObjectURL(a.href); });
document.querySelector('#logout-btn').addEventListener('click', async () => { await fetch('/api/admin/logout', { method: 'POST' }); showLogin(); });
