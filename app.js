const form = document.querySelector('#signup-form');
const message = document.querySelector('#form-message');
const locationMessage = document.querySelector('#location-message');
let coordinates = null;
let locationState = 'pending';
const locationPromise = new Promise(resolve => {
  if (!navigator.geolocation) {
    locationState = 'unavailable';
    if (locationMessage) locationMessage.textContent = 'This browser cannot provide location. Location will not be attached.';
    resolve(null);
    return;
  }
  navigator.geolocation.getCurrentPosition(position => {
    const { latitude, longitude, accuracy } = position.coords;
    coordinates = `GPS: ${latitude.toFixed(6)}, ${longitude.toFixed(6)} (±${Math.round(accuracy)} m)`;
    locationState = 'allowed';
    if (locationMessage) locationMessage.textContent = 'Location permission granted. Coordinates will be shared with the demo admin when you submit.';
    resolve(coordinates);
  }, error => {
    locationState = error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable';
    if (locationMessage) locationMessage.textContent = locationState === 'denied'
      ? 'Location permission was declined. You can still submit your name and email; location will not be included.'
      : 'Location could not be retrieved. You can still submit your name and email; location will not be included.';
    resolve(null);
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  message.textContent = '';
  const data = Object.fromEntries(new FormData(form));
  if (locationState === 'pending') {
    if (locationMessage) locationMessage.textContent = 'Please respond to your browser’s location request first.';
    await locationPromise;
  }
  data.location = coordinates || 'Location not shared';
  try {
    const response = await fetch('/api/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not submit your entry.');
    message.className = 'form-message success'; message.textContent = result.message; form.reset();
  } catch (error) { message.className = 'form-message error'; message.textContent = error.message || 'Connection issue. Please try again.'; }
});
