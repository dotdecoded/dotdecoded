// Attach the company-name autocomplete only when someone starts using the box (first focus or touch),
// so a page opened from a link (check.html?dot=…, compare.html?a=…&b=…) doesn't download it.
// Text typed while the module loads is picked up: once attached, a focused box is replayed as input.

export function lazyAutocomplete(input, opts) {
  let started = false;
  const events = ['focus', 'pointerdown', 'input'];
  const load = () => {
    if (started) return;
    started = true;
    for (const ev of events) input.removeEventListener(ev, load);
    import('./autocomplete.js')
      .then(({ attachAutocomplete }) => {
        attachAutocomplete(input, opts);
        if (document.activeElement === input && input.value.trim()) input.dispatchEvent(new Event('input'));
      })
      .catch(() => { started = false; for (const ev of events) input.addEventListener(ev, load); });
  };
  for (const ev of events) input.addEventListener(ev, load);
  if (document.activeElement === input) load();
}
