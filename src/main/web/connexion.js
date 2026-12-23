// Pairing page: sends the code shown on the PC; on success the PC sets this device's cookie.
const form = document.getElementById('form');
const errorBox = document.getElementById('erreur');
const button = document.getElementById('ok');
const nameInput = document.getElementById('nom');
nameInput.value = /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Tablette Android' : '';

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorBox.textContent = '';
  button.disabled = true;
  try {
    const res = await fetch('/api/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Brique': '1' },
      body: JSON.stringify({ code: document.getElementById('code').value, name: nameInput.value }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || 'Connexion impossible.');
    location.href = '/src/renderer/index.html';
  } catch (err) {
    errorBox.textContent = err.message;
  } finally {
    button.disabled = false;
  }
});
