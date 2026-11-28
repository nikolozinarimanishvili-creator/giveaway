const form = document.querySelector('#signup-form');
const message = document.querySelector('#form-message');
form.addEventListener('submit', async event => {
  event.preventDefault();
  message.textContent = '';
  const data = Object.fromEntries(new FormData(form));
  data.consent = form.elements.consent.checked;
  try {
    const response = await fetch('/api/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not submit your entry.');
    message.className = 'form-message success'; message.textContent = result.message; form.reset();
  } catch (error) { message.className = 'form-message error'; message.textContent = error.message || 'Connection issue. Please try again.'; }
});
