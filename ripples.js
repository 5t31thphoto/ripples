const IMAGE_FILE = './ripples.jpg';

const canvas = document.getElementById('glcanvas');
const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
const hud = document.getElementById('hud');
const audioEl = document.getElementById('bg-song');

let mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
let imgAspect = 3 / 4;
let texture = null;
let currentTime = 0;

const MAX_RINGS = 10;
const ringData = new Float32Array(MAX_RINGS * 4);
let ringCursor = 0;
let lastAutoRingTime = -10;
let audioStarted = false;
let smoothEnergy = 0;

function spawnRing(x, y, strength) {
  const idx = ringCursor * 4;
  ringData[idx]     = x;
  ringData[idx + 1] = y;
  ringData[idx + 2] = currentTime;
  ringData[idx + 3] = Math.min(Math.max(strength, 0.25), 1.3);
  ringCursor = (ringCursor + 1) % MAX_RINGS;
}

function createShader(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  return s;
}

const prog = gl.createProgram();
gl.attachShader(prog, createShader(gl.VERTEX_SHADER, VERTEX_SHADER));
gl.attachShader(prog, createShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
gl.linkProgram(prog);
gl.useProgram(prog);

const buf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, buf);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

const aPos = gl.getAttribLocation(prog, 'a_pos');
gl.enableVertexAttribArray(aPos);
gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

const uTime     = gl.getUniformLocation(prog, 'u_time');
const uMouse    = gl.getUniformLocation(prog, 'u_mouse');
const uEnergy   = gl.getUniformLocation(prog, 'u_energy');
const uRings    = gl.getUniformLocation(prog, 'u_rings');
const uReact    = gl.getUniformLocation(prog, 'u_react');
const uRipple   = gl.getUniformLocation(prog, 'u_ripple');
const uGlow     = gl.getUniformLocation(prog, 'u_glow');
const uParallax = gl.getUniformLocation(prog, 'u_parallax');

function resize() {
  const winW = window.innerWidth;
  const winH = window.innerHeight;
  let w = winW;
  let h = winH;
  if (winW / winH > imgAspect) {
    w = winH * imgAspect;
  } else {
    h = winW / imgAspect;
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  gl.viewport(0, 0, canvas.width, canvas.height);
}
window.addEventListener('resize', resize);

function bindImage(img) {
  imgAspect = img.width / img.height;
  resize();

  if (texture) gl.deleteTexture(texture);
  texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);

  requestAnimationFrame(() => canvas.classList.add('ready'));
}

const img = new Image();
img.onload = () => bindImage(img);
img.src = IMAGE_FILE;

function handleInteract(e) {
  if (e && e.target && e.target.tagName === 'INPUT') return;

  if (!audioStarted && audioEl) {
    try { audioEl.volume = 0.35; } catch (_) {}
    const p = audioEl.play();
    if (p && typeof p.then === 'function') {
      p.then(() => { audioStarted = true; }).catch(() => {});
    }
  }

  const rect = canvas.getBoundingClientRect();
  const cx = (e.touches && e.touches[0]) ? e.touches[0].clientX : e.clientX;
  const cy = (e.touches && e.touches[0]) ? e.touches[0].clientY : e.clientY;
  if (cx !== undefined) {
    spawnRing((cx - rect.left) / rect.width, (cy - rect.top) / rect.height, 0.95);
  }
}

document.addEventListener('click', handleInteract);
document.addEventListener('touchend', handleInteract);

function updatePlaybackRipples() {
  if (!audioEl || audioEl.paused) {
    smoothEnergy *= 0.94;
    return;
  }

  const t = audioEl.currentTime;
  const wave = 0.5 + 0.5 * Math.sin(t * 2.4) * Math.cos(t * 0.9);
  smoothEnergy += (wave - smoothEnergy) * 0.12;

  const sens = parseFloat(document.getElementById('react').value);
  const interval = Math.max(0.75, 1.8 / Math.max(sens, 0.3));

  if ((currentTime - lastAutoRingTime) > interval && wave > 0.65) {
    lastAutoRingTime = currentTime;
    const ox = 0.50 + (Math.random() - 0.5) * 0.06;
    const oy = 0.64 + (Math.random() - 0.5) * 0.03;
    spawnRing(ox, oy, 0.55 + wave * 0.45);
  }
}

function updatePointer(x, y) {
  mouse.tx = x / window.innerWidth;
  mouse.ty = y / window.innerHeight;
}
window.addEventListener('mousemove', e => updatePointer(e.clientX, e.clientY));
window.addEventListener('touchmove', e => {
  if (e.touches && e.touches[0]) {
    updatePointer(e.touches[0].clientX, e.touches[0].clientY);
  }
}, { passive: true });

window.addEventListener('keydown', e => {
  const key = e.key.toLowerCase();
  if (key === 'h') hud.classList.toggle('visible');
  if (key === 'm' && audioEl) audioEl.muted = !audioEl.muted;
});

function render(now) {
  currentTime = now * 0.001;
  if (texture) {
    mouse.x += (mouse.tx - mouse.x) * 0.04;
    mouse.y += (mouse.ty - mouse.y) * 0.04;
    updatePlaybackRipples();

    gl.uniform1f(uTime, currentTime);
    gl.uniform2f(uMouse, mouse.x, mouse.y);
    gl.uniform1f(uEnergy, smoothEnergy);
    gl.uniform4fv(uRings, ringData);
    gl.uniform1f(uReact, parseFloat(document.getElementById('react').value));
    gl.uniform1f(uRipple, parseFloat(document.getElementById('ripple').value));
    gl.uniform1f(uGlow, parseFloat(document.getElementById('glow').value));
    gl.uniform1f(uParallax, parseFloat(document.getElementById('parallax').value));

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  requestAnimationFrame(render);
}
requestAnimationFrame(render);
