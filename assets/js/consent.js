// Cookie banner for Google Analytics / Tag Manager (Consent Mode v2).
// Loaded only when no choice is saved, or when "Cookie settings" is clicked in the footer.
// The choice is kept in localStorage ('dd-consent') and read by the snippet in each page's <head>.
import { track } from './core.js';

const YES = { ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted', analytics_storage: 'granted' };
const NO = { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' };

export function showConsentBanner() {
  if (document.getElementById('consent')) { document.querySelector('#consent button')?.focus(); return; }
  document.body.insertAdjacentHTML('beforeend', `
    <section id="consent" class="consent" role="region" aria-label="Cookie choice">
      <div class="wrap">
        <p>We use Google Analytics cookies to count visits and see which pages help drivers.
          <a href="about.html#privacy">How we use data</a></p>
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
    window.gtag?.('consent', 'update', choice === 'granted' ? YES : NO);
    track('dd_consent', { consent_choice: choice });
    box.remove();
    document.body.classList.remove('consent-open');
  });
}
