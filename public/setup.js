const form = document.querySelector('#setup-form');
const message = document.querySelector('#setup-message');
form.addEventListener('submit', async event => {
  event.preventDefault(); message.textContent = '';
  const input = Object.fromEntries(new FormData(form));
  try {
    const response = await fetch('/api/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Setup could not be completed.');
    message.className = 'form-message success'; message.textContent = 'Setup complete. Taking you to the admin sign-in…';
    form.reset(); setTimeout(() => { location.href = '/admin'; }, 900);
  } catch (error) { message.className = 'form-message error'; message.textContent = error.message || 'Connection issue. Please try again.'; }
});
