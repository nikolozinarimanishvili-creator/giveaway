const form = document.querySelector('#signup-form');
const message = document.querySelector('#form-message');
const locationInput = document.querySelector('#location');
const locationMessage = document.querySelector('#location-message');
document.querySelector('#share-location').addEventListener('click', () => {
  if (!navigator.geolocation) {
    locationMessage.textContent = 'Location sharing is unavailable in this browser. You can type a city instead.';
    return;
  }
  locationMessage.textContent = 'Waiting for your browser’s location permission…';
  navigator.geolocation.getCurrentPosition(position => {
    const { latitude, longitude, accuracy } = position.coords;
    locationInput.value = `GPS: ${latitude.toFixed(6)}, ${longitude.toFixed(6)} (±${Math.round(accuracy)} m)`;
    locationMessage.textContent = 'Location added to the form. It will be shared with the demo admin when you submit.';
  }, error => {
    const reason = error.code === error.PERMISSION_DENIED ? 'You denied location access.' : 'Your location could not be retrieved.';
    locationMessage.textContent = `${reason} You can type a city instead.`;
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
});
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
    locationMessage.textContent = 'Optional. Your browser will ask before sharing.';
  } catch (error) { message.className = 'form-message error'; message.textContent = error.message || 'Connection issue. Please try again.'; }
});
