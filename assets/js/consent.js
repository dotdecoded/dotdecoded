// Cookie banner for Google Analytics (sent by the light sender ga.js).
// Loaded only when no choice is saved, or when "Cookie settings" is clicked in the footer.
// The choice is kept in localStorage ('dd-consent') and read by ga.js on every page.
import { track } from './core.js';
import { setConsent } from './ga.js';

export function showConsentBanner() {
  if (document.getElementById('consent')) { document.querySelector('#consent button')?.focus(); return; }
  document.body.insertAdjacentHTML('beforeend', `
    <section id="consent" class="consent" role="region" aria-label="Cookie choice">
      <div class="wrap">
        <p>We use Google Analytics cookies to count visits and see which pages help drivers.
          <a href="/about/#privacy">How we use data</a></p>
        <div class="consent-actions">
          <button class="btn secondary" type="button" data-choice="denied">Decline</button>
          <button class="btn" type="button" data-choice="granted">Accept</button>
        </div>
      </div>
    </section>`);
  document.body.classList.add('consent-open');
  const box = document.getElementById('consent');
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-choice]');
    if (!b) return;
    const choice = b.dataset.choice;
    try { localStorage.setItem('dd-consent', choice); } catch { /* storage blocked: applies to this page only */ }
    setConsent(choice);
    track('dd_consent', { consent_choice: choice });
    box.remove();
    document.body.classList.remove('consent-open');
  });
}
