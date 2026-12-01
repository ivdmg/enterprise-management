const motion = gsap.matchMedia();
const map = document.querySelector('.route-map');
const canvas = map.querySelector('canvas');
const nodes = [...map.querySelectorAll('li')];
const context = canvas.getContext('2d');
const signal = { progress: 0, running: false };
let wire = [];

function drawRoute() {
  const width = map.clientWidth;
  const height = map.clientHeight;
  if (!wire.length) return;
  context.clearRect(0, 0, width, height);
  context.beginPath();
  for (const point of wire) context.lineTo(point.x, point.y);
  context.strokeStyle = getComputedStyle(map).getPropertyValue('--wire');
  context.lineWidth = 1.5;
  context.stroke();

  const index = Math.min(Math.floor(signal.progress * (wire.length - 1)), wire.length - 1);
  const point = wire[index];
  if (signal.running) {
    const glow = context.createRadialGradient(point.x, point.y, 1, point.x, point.y, 18);
    glow.addColorStop(0, '#ffc193');
    glow.addColorStop(0.18, '#ff7936');
    glow.addColorStop(1, '#ff793600');
    context.fillStyle = glow;
    context.fillRect(point.x - 18, point.y - 18, 36, 36);
  }
  nodes.forEach((node, position) => {
    const checkpoint = position * (wire.length - 1) / 2;
    node.classList.toggle('is-live', signal.running && Math.abs(index - checkpoint) < 14);
  });
}

function layoutRoute() {
  const rect = map.getBoundingClientRect();
  const density = window.devicePixelRatio || 1;
  canvas.width = Math.round(map.clientWidth * density);
  canvas.height = Math.round(map.clientHeight * density);
  context.setTransform(density, 0, 0, density, 0, 0);
  const centers = nodes.map(node => {
    const box = node.getBoundingClientRect();
    return { x: box.left - rect.left + box.width / 2, y: box.top - rect.top + box.height / 2 };
  });

  wire = centers.slice(1).flatMap((end, index) => {
    const start = centers[index];
    return Array.from({ length: 100 }, (_, step) => {
      const t = step / 99;
      const curve = t * t * (3 - 2 * t);
      return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * curve };
    });
  });
  drawRoute();
}

new ResizeObserver(layoutRoute).observe(map);
new MutationObserver(drawRoute).observe(document.documentElement, { attributeFilter: ['data-theme'] });

motion.add('(prefers-reduced-motion: no-preference)', () => {
  gsap.from('.hero-copy > *', { y: 16, opacity: 0.75, duration: 0.72, stagger: 0.09, ease: 'power3.out', clearProps: 'transform,opacity' });

  gsap.utils.toArray('.hero-glass').forEach((plate, index) => {
    gsap.timeline({ repeat: -1, delay: index * 1.25 })
      .fromTo(plate, { xPercent: -55, yPercent: 36, opacity: 0 }, { xPercent: -22, yPercent: 12, opacity: 0.78, duration: 0.85, ease: 'sine.in' })
      .to(plate, { xPercent: 52, yPercent: -52, duration: 1.8, ease: 'none' })
      .to(plate, { xPercent: 80, yPercent: -76, opacity: 0, duration: 0.85, ease: 'sine.out' });
  });

  signal.running = true;
  gsap.to(signal, { progress: 1, repeat: -1, repeatDelay: 0.7, duration: 4.6, ease: 'none', onUpdate: drawRoute });

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      gsap.from(entry.target, { y: 24, opacity: 0.48, duration: 0.7, ease: 'power3.out', clearProps: 'transform,opacity' });
      observer.unobserve(entry.target);
    }
  }, { threshold: 0.12 });
  document.querySelectorAll('.band h2, .features article, .workspace-preview img, .plans article, .folder').forEach(element => observer.observe(element));

  return () => {
    observer.disconnect();
    signal.running = false;
    drawRoute();
  };
});

const pixels = document.querySelector('.closing-pixels');
const pixelContext = pixels.getContext('2d');
const pointer = { x: -1000, y: -1000 };
const pixelPositions = Array.from({ length: 19 * 13 }, (_, index) => ({
  x: (index % 19 - 9) * 8,
  y: (Math.floor(index / 19) - 6) * 8,
})).filter(({ x, y }) => Math.abs(x) + Math.abs(y) * 0.7 < 73);

function drawPixels() {
  pixelContext.clearRect(0, 0, pixels.width, pixels.height);
  pixelContext.fillStyle = '#d9541e';
  for (const point of pixelPositions) {
    const x = point.x + pixels.width / 2;
    const y = point.y + pixels.height / 2;
    const dx = x - pointer.x;
    const dy = y - pointer.y;
    const distance = Math.max(1, Math.hypot(dx, dy));
    const force = Math.max(0, 1 - distance / 49) * 27;
    pixelContext.globalAlpha = 0.35 + (1 - Math.abs(point.x) / 80) * 0.48;
    pixelContext.fillRect(x + dx / distance * force, y + dy / distance * force, 2.4, 2.4);
  }
}
pixels.width = 190;
pixels.height = 125;
drawPixels();

motion.add('(prefers-reduced-motion: no-preference) and (pointer: fine)', () => {
  const move = event => {
    const bounds = pixels.getBoundingClientRect();
    gsap.to(pointer, { x: event.clientX - bounds.left, y: event.clientY - bounds.top, duration: 0.18, overwrite: true, onUpdate: drawPixels });
  };
  const leave = () => {
    gsap.killTweensOf(pointer);
    pointer.x = pointer.y = -1000;
    drawPixels();
  };
  pixels.addEventListener('pointermove', move);
  pixels.addEventListener('pointerleave', leave);
  return () => {
    pixels.removeEventListener('pointermove', move);
    pixels.removeEventListener('pointerleave', leave);
    leave();
  };
});
