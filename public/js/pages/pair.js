/* pair.js — External script for /pair (zero inline script / onclick) */

(function () {
  const form = document.getElementById('pair-form');
  const input = document.getElementById('pair-code');
  const errEl = document.getElementById('pair-err');
  const submitBtn = document.getElementById('pair-submit');

  if (!form || !input || !errEl || !submitBtn) return;

  function showError(msg) {
    errEl.textContent = msg;
    errEl.classList.remove('hidden');
  }

  function clearError() {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }

  input.addEventListener('input', () => {
    const cleaned = input.value.replace(/\D+/g, '').slice(0, 6);
    if (input.value !== cleaned) input.value = cleaned;
    clearError();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = input.value.replace(/\D+/g, '').slice(0, 6);
    const redirectField = form.querySelector('input[name="redirect"]');
    const redirect = redirectField ? redirectField.value : '/deck.html';

    if (code.length !== 6) {
      showError('Masukkan 6 digit angka kode pairing dari PC.');
      input.focus();
      return;
    }

    clearError();
    submitBtn.disabled = true;
    submitBtn.classList.add('btn-loading');

    try {
      const res = await fetch('/pair', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({ code, redirect })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showError(data.error || 'Kode pairing gagal diverifikasi.');
        input.select();
        return;
      }
      location.replace(data.redirect || '/deck.html');
    } catch {
      showError('Tidak dapat terhubung ke PC. Pastikan Wi-Fi sama dan akses LAN aktif.');
    } finally {
      submitBtn.disabled = false;
      submitBtn.classList.remove('btn-loading');
    }
  });
})();
