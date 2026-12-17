const IMAGE_FILE = './ripples.jpg';

const canvas = document.getElementById('glcanvas');
const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
const hud = document.getElementById('hud');
const audioEl = document.getElementById('bg-song');

let mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
let imgAspect = 3 / 4;
let texture = null;
let currentTime = 0;

// Ring pool: 8 slots of [x, y, birthTime, strength]
const MAX_RINGS = 8;
const ringData = new Float32Array(MAX_RINGS * 4);
let ringCursor = 0;
let lastAutoRingTime = -10;

// Real-time Web Audio analyzer + transient detector
let audioCtx = null;
let analyser = null;
let freqData = null;
let audioStarted = false;
let smoothBass = 0;
let smoothMids = 0;
let smoothHighs = 0;
let prevEnergy = 0;

function spawnRing(x, y, strength) {
  const idx = ringCursor * 4;
  ringData[idx]     = x;
  ringData[idx + 1] = y;
  ringData[idx + 2] = currentTime;
  ringData[idx + 3] = Math.min(Math.max(strength, 0.15), 1.4);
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
const uAudio    = gl.getUniformLocation(prog, 'u_audio');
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

// Unlock audio + initialize Web Audio FFT safely inside user gesture
function initAudio() {
  if (audioStarted || !audioEl) return;
  audioStarted = true;
  try { audioEl.volume = 0.35; } catch (_) {}

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (AudioContextClass && !audioCtx) {
    try {
      audioCtx = new AudioContextClass();
      const source = audioCtx.createMediaElementSource(audioEl);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      analyser.connect(audioCtx.destination);
      freqData = new Uint8Array(analyser.frequencyBinCount);
    } catch (_) {
      analyser = null;
    }
  }

  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }

  const p = audioEl.play();
  if (p && typeof p.then === 'function') {
    p.then(() => {
      window.removeEventListener('pointerdown', initAudio, { capture: true });
      window.removeEventListener('touchstart', initAudio, { capture: true });
      window.removeEventListener('click', initAudio, { capture: true });
    }).catch(() => {
      audioStarted = false;
    });
  }
}

window.addEventListener('pointerdown', initAudio, { capture: true, passive: true });
window.addEventListener('touchstart', initAudio, { capture: true, passive: true });
window.addEventListener('click', initAudio, { capture: true, passive: true });

function processAudioAndSpawnRipples() {
  if (!analyser || !freqData || audioEl.paused) {
    smoothBass *= 0.94;
    smoothMids *= 0.94;
    smoothHighs *= 0.94;
    return;
  }

  analyser.getByteFrequencyData(freqData);

  let bassSum = 0;
  for (let i = 1; i < 10; i++) bassSum += freqData[i];
  const bass = bassSum / (9 * 255);

  let midSum = 0;
  for (let i = 10; i < 42; i++) midSum += freqData[i];
  const mids = midSum / (32 * 255);

  let highSum = 0;
  for (let i = 42; i < 96; i++) highSum += freqData[i];
  const highs = highSum / (54 * 255);

  smoothBass  += (bass - smoothBass) * 0.22;
  smoothMids  += (mids - smoothMids) * 0.18;
  smoothHighs += (highs - smoothHighs) * 0.18;

  // Detect musical transients (notes/beats rising above recent energy)
  const combinedEnergy = bass * 0.65 + mids * 0.35;
  const delta = combinedEnergy - prevEnergy;
  prevEnergy += (combinedEnergy - prevEnergy) * 0.14;

  // Spawn an organic water ring on beats/swells (minimum 0.45s spacing so pond never crowds)
  if (delta > 0.035 && combinedEnergy > 0.18 && (currentTime - lastAutoRingTime) > 0.45) {
    lastAutoRingTime = currentTime;
    // Slight natural drift around the center of the pond (0.50, 0.64)
    const ox = 0.50 + (Math.random() - 0.5) * 0.06;
    const oy = 0.64 + (Math.random() - 0.5) * 0.03;
    spawnRing(ox, oy, 0.35 + delta * 3.8);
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

canvas.addEventListener('pointerdown', e => {
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) / rect.width;
  const y = (e.clientY - rect.top) / rect.height;
  spawnRing(x, y, 0.95);
});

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
    processAudioAndSpawnRipples();

    gl.uniform1f(uTime, currentTime);
    gl.uniform2f(uMouse, mouse.x, mouse.y);
    gl.uniform3f(uAudio, smoothBass, smoothMids, smoothHighs);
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
