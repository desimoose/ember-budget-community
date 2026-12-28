import { native } from './platform.mjs';
const ios =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const android = /Android/.test(navigator.userAgent);
if (
  !native && !location.search.includes('demo=1') && (android || ios) &&
  !window.matchMedia('(display-mode: standalone)').matches &&
  !navigator.standalone &&
  !localStorage.getItem('ember-install-dismissed')
) {
  const box = document.createElement('aside');
  box.className = 'install-guide';
  box.innerHTML =
    '<div><strong>Install Ember Budget</strong><p></p></div><button type="button">Dismiss</button>';
  box.querySelector('p').textContent = ios
    ? 'In Safari, tap Share, then Add to Home Screen. Turn on Open as Web App if shown, then tap Add.'
    : 'In Chrome, tap ⋮, then Add to Home screen and Install.';
  box.querySelector('button').onclick = () => {
    localStorage.setItem('ember-install-dismissed', 'yes');
    box.remove();
  };
  document.body.append(box);
  window.addEventListener('appinstalled', () => box.remove());
}
