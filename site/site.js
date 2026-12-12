const select = (selector) => document.querySelector(selector);
const lowMotion = matchMedia('(prefers-reduced-motion: reduce)');
const food = select('#food');
food.oninput = () => {
  const amount = Number(food.value);
  select('#amount').textContent = '−$' + amount;
  select('#left').textContent = (amount > 600 ? '−' : '') + '$' + Math.abs(600 - amount);
  select('.bars i:last-child').style.transform = 'scaleX(' + amount / 800 + ')';
  select('#left').style.color = amount > 600 ? '#ad3500' : '';
};
const track = select('.track');
new ResizeObserver(() =>
  track.style.setProperty(
    '--travel',
    Math.max(0, track.clientWidth - track.firstElementChild.offsetWidth) + 'px',
  ),
).observe(track);
let moved = false;
let transferFrame;
let currentDelta = 0;
select('#move').onclick = () => {
  moved = !moved;
  select('.transfer').classList.toggle('moved', moved);
  select('#move').textContent = moved ? 'Reset example' : 'Move $300';
  cancelAnimationFrame(transferFrame);
  const initial = currentDelta;
  const start = performance.now();
  function update(now) {
    const t = lowMotion.matches ? 1 : Math.min(1, (now - start) / 800);
    const delta = Math.round(initial + ((moved ? 300 : 0) - initial) * t);
    currentDelta = delta;
    select('#cheque').textContent = '$' + (950 - delta);
    select('#saving').textContent = '$' + (150 + delta);
    if (t < 1) transferFrame = requestAnimationFrame(update);
  }
  transferFrame = requestAnimationFrame(update);
};
const observer = new IntersectionObserver((entries) => {
  for (const entry of entries)
    if (entry.isIntersecting) {
      if (!lowMotion.matches)
        entry.target.animate(
          [
            { opacity: 0, translate: '0 45px' },
            { opacity: 1, translate: '0 0' },
          ],
          { duration: 800, easing: 'cubic-bezier(.15,.8,.2,1)' },
        );
      observer.unobserve(entry.target);
    }
});
document.querySelectorAll('.reveal').forEach((el) => observer.observe(el));
const art = select('#art');
const button = select('#motion');
let paused = false;
button.onclick = () => {
  paused = !paused;
  button.textContent = paused ? '▶' : 'Ⅱ';
  button.setAttribute('aria-label', paused ? 'Play motion' : 'Pause motion');
};
async function paper() {
  const T = await import('./three.js');
  const renderer = new T.WebGLRenderer({ canvas: select('canvas'), alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.8));
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-3, 3, 3, -3, 0.1, 50);
  camera.position.z = 12;
  const stack = new T.Group();
  scene.add(stack);
  const light = new T.DirectionalLight(0xfff6ed, 2.7);
  light.position.set(-3, 6, 5);
  scene.add(light, new T.HemisphereLight(0xffede3, 0xff9252, 1.65));
  const rim = new T.DirectionalLight(0xffe9c1, 2.1);
  rim.position.set(4, -1, -2);
  scene.add(rim);
  const paper = new T.MeshStandardMaterial({
    color: 0xff5805,
    roughness: 0.48,
    side: T.DoubleSide,
  });
  const edge = new T.MeshStandardMaterial({ color: 0xff7c30, roughness: 0.55, side: T.DoubleSide });
  // Sweep a stack of individual paper sheets around a twisting circular spine.
  const count = 44,
    steps = 220;
  for (let layer = 0; layer < count; layer++) {
    const height = (layer / (count - 1) - 0.5) * 1.12;
    const vertices = [],
      indices = [];
    for (let i = 0; i <= steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      const roll = angle * 1.5 + 0.35;
      const radius = 1.53 + 0.17 * Math.sin(3 * angle);
      for (const [w, h] of [
        [-0.69, height],
        [0.69, height],
        [0.69, height + 0.018],
        [-0.69, height + 0.018],
      ]) {
        const r = radius + w * Math.cos(roll) - h * Math.sin(roll);
        vertices.push(
          r * Math.cos(angle),
          r * Math.sin(angle),
          0.46 * Math.sin(3 * angle) + w * Math.sin(roll) + h * Math.cos(roll),
        );
      }
      if (i < steps)
        for (let face = 0; face < 4; face++) {
          const a = i * 4 + face,
            b = i * 4 + ((face + 1) % 4);
          indices.push(a, b, b + 4, a, b + 4, a + 4);
        }
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    stack.add(new T.Mesh(geometry, layer % 9 === 0 ? edge : paper));
  }
  let needsFrame = true;
  function resize() {
    needsFrame = true;
    const { clientWidth: w, clientHeight: h } = art;
    const unit = Math.min(w, h) / 5.15;
    camera.right = w / (2 * unit);
    camera.left = -camera.right;
    camera.top = h / (2 * unit);
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  new ResizeObserver(resize).observe(art);
  resize();
  let x = 0,
    y = 0,
    elapsed = 0,
    last = 0;
  window.addEventListener('pointermove', (e) => {
    x = e.clientX / innerWidth - 0.5;
    y = e.clientY / innerHeight - 0.5;
  });
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden || art.getBoundingClientRect().bottom < 0 || now - last < 30) return;
    if ((paused || lowMotion.matches) && !needsFrame) return;
    needsFrame = false;
    elapsed += Math.min(50, now - last) / 1000;
    last = now;
    const t = lowMotion.matches ? 0 : elapsed;
    stack.rotation.x += (0.55 + 0.16 * Math.sin(t * 0.62) + y * 0.55 - stack.rotation.x) * 0.09;
    stack.rotation.y += (-0.42 + 0.16 * Math.cos(t * 0.5) + x * 0.7 - stack.rotation.y) * 0.09;
    stack.rotation.z = -0.34 + t * 0.12 + (scrollY / innerHeight) * 1.4;
    if (lowMotion.matches) stack.rotation.set(0.55, -0.42, -0.34);
    renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);
}
paper().catch(() => {
  button.hidden = true;
  art.style.backgroundImage = 'url(/paper.png)';
});

const platforms = [...document.querySelectorAll('#install details')];
const platformIndex = /Android/i.test(navigator.userAgent)
  ? 1
  : /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    ? 0
    : 2;
if (platforms[platformIndex]) {
  platforms.forEach((item, i) => (item.open = i === platformIndex));
  platforms[0].parentNode.prepend(platforms[platformIndex]);
  const windowsLink = document.querySelector('.windows');
  if (windowsLink && platformIndex !== 2) platforms[2].append(windowsLink);
}

function showHostingGuide() {
  const guide = document.getElementById('self-host');
  if (guide && location.hash === '#self-host') guide.open = true;
}
window.addEventListener('hashchange', showHostingGuide);
showHostingGuide();
