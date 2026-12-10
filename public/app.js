// Use the photo frame (public/sketchy-toy.jpg); ?frame=drawn forces the CSS-drawn frame.
if (new URLSearchParams(location.search).get('frame') !== 'drawn') {
  const photo = new Image();
  photo.onload = () => document.querySelector('.toy').classList.add('photo');
  photo.src = '/sketchy-toy.jpg';
}
const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d');
const status = document.querySelector('#status');
const horizontal = document.querySelector('#horizontal');
const vertical = document.querySelector('#vertical');
let ready = false;
const events = new EventSource('/events');
events.onmessage = ({data}) => {
  const {bitmap, x, y} = JSON.parse(data);
  horizontal.style.setProperty('--angle', (x - 160) * 4 + 'deg');
  vertical.style.setProperty('--angle', (y - 100) * 4 + 'deg');
  const bytes = atob(bitmap);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#343733';
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes.charCodeAt(i);
    if (!byte) continue;
    for (let bit = 0; bit < 8; bit++) {
      const p = i * 8 + bit;
      if (byte & (1 << bit)) ctx.fillRect(p % 320, Math.floor(p / 320),1,1);
    }
  }
  ready = true;
  status.value = 'Local · live';
};
events.onerror = () => { ready = false; status.value = 'Reconnecting…'; };
let queue = Promise.resolve();
function send(command) {
  if (!ready) return;
  queue = queue.then(async () => {
    const response = await fetch('/command',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(command)});
    if (!response.ok) throw new Error();
  }).catch(() => {status.value = 'Command failed';});
}
function turn(dx,dy) {
  if (dx || dy) send({action:'turn',steps:[{dx:Math.max(-319,Math.min(319,dx)),dy:Math.max(-199,Math.min(199,dy))}]});
}
document.querySelector('#clear').onclick = () => send({action:'clear'});
canvas.ondblclick = () => send({action:'clear'});
const arrows = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
window.onkeydown = event => {
  if (!(event.key in arrows) || event.metaKey || event.altKey || event.ctrlKey) return;
  event.preventDefault();
  const [dx,dy] = arrows[event.key], scale = event.shiftKey ? 10 : 1;
  turn(dx*scale,dy*scale);
};
const toy = document.querySelector('.toy');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
function resetTilt() {
  toy.style.removeProperty('--pitch');
  toy.style.removeProperty('--yaw');
}
window.addEventListener('pointermove', event => {
  if (event.buttons || !event.isPrimary || event.pointerType === 'touch' || reducedMotion.matches) return;
  const horizontal = 2 * event.clientX / innerWidth - 1;
  const vertical = 2 * event.clientY / innerHeight - 1;
  toy.style.setProperty('--yaw', horizontal * 18 + 'deg');
  toy.style.setProperty('--pitch', 6 - vertical * 13 + 'deg');
});
document.documentElement.addEventListener('pointerleave', event => {
  if (!event.buttons) resetTilt();
});
window.addEventListener('blur', resetTilt);
reducedMotion.addEventListener('change', resetTilt);

for (const control of [canvas, horizontal, vertical]) {
  let last, pointerId;
  function point(event) {
    if (control !== canvas) return { x: Math.round(event.clientX), y: Math.round(event.clientY) };
    // offsetX/Y are relative to the canvas in its untransformed coordinate system.
    const style = getComputedStyle(canvas);
    return {
      x: Math.max(0, Math.min(canvas.width - 1, Math.floor(event.offsetX * canvas.width / parseFloat(style.width)))),
      y: Math.max(0, Math.min(canvas.height - 1, Math.floor(event.offsetY * canvas.height / parseFloat(style.height))))
    };
  }
  control.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    pointerId = event.pointerId;
    control.setPointerCapture(pointerId);
    last = point(event);
    if (control === canvas) send({ action: 'stroke', to: last });
  };
  function extend(event) {
    if (!last || event.pointerId !== pointerId) return;
    const next = point(event);
    if (next.x === last.x && next.y === last.y) return;
    if (control === canvas) send({ action: 'stroke', to: next });
    else turn(control === horizontal ? next.x - last.x : 0, control === vertical ? next.y - last.y : 0);
    last = next;
  }
  control.onpointermove = extend;
  control.onpointerup = event => {
    if (event.pointerId !== pointerId) return;
    extend(event);
    last = null;
  };
  control.onpointercancel = () => { last = null; };
  control.onlostpointercapture = () => { last = null; };
}
