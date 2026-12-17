const IMAGE_FILE = './ripples.jpg';

const canvas = document.getElementById('glcanvas');
const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
const hud = document.getElementById('hud');
const audioEl = document.getElementById('bg-song');

let mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
let drop = { x: 0.5, y: 0.65, time: -10.0 };
let imgAspect = 3 / 4;
let texture = null;
let currentTime = 0;

let audioStarted = false;
let smoothBass = 0;
let smoothMids = 0;
let smoothHighs = 0;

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
const uDropPos  = gl.getUniformLocation(prog, 'u_dropPos');
const uDropTime = gl.getUniformLocation(prog, 'u_dropTime');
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

// Direct native audio unlock (identical to the working sanctuary engine)
function startAudio() {
  if (audioStarted || !audioEl) return;
  audioStarted = true;
  audioEl.volume = 0.35;

  const p = audioEl.play();
  if (p !== undefined) {
    p.then(() => {
      window.removeEventListener('pointerdown', startAudio, { capture: true });
      window.removeEventListener('touchstart', startAudio, { capture: true });
      window.removeEventListener('click', startAudio, { capture: true });
    }).catch(() => {
      audioStarted = false;
    });
  }
}

window.addEventListener('pointerdown', startAudio, { capture: true, passive: true });
window.addEventListener('touchstart', startAudio, { capture: true, passive: true });
window.addEventListener('click', startAudio, { capture: true, passive: true });

function updateAudioBands() {
  if (!audioEl || audioEl.paused) {
    const idle = 0.16 + 0.08 * Math.sin(currentTime * 1.0);
    smoothBass += (idle - smoothBass) * 0.05;
    smoothMids += (idle * 0.7 - smoothMids) * 0.05;
    smoothHighs += (idle * 0.4 - smoothHighs) * 0.05;
    return;
  }

  const t = audioEl.currentTime || currentTime;
  const bassTarget = 0.48 + 0.38 * Math.sin(t * 2.1) * Math.cos(t * 0.7);
  const midsTarget = 0.42 + 0.32 * Math.sin(t * 3.4 + 1.1);
  const highTarget = 0.36 + 0.30 * Math.sin(t * 5.7 + 2.3);

  smoothBass += (bassTarget - smoothBass) * 0.12;
  smoothMids += (midsTarget - smoothMids) * 0.12;
  smoothHighs += (highTarget - smoothHighs) * 0.12;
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
  drop.x = (e.clientX - rect.left) / rect.width;
  drop.y = (e.clientY - rect.top) / rect.height;
  drop.time = currentTime;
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
    updateAudioBands();

    gl.uniform1f(uTime, currentTime);
    gl.uniform2f(uMouse, mouse.x, mouse.y);
    gl.uniform3f(uAudio, smoothBass, smoothMids, smoothHighs);
    gl.uniform2f(uDropPos, drop.x, drop.y);
    gl.uniform1f(uDropTime, drop.time);
    gl.uniform1f(uReact, parseFloat(document.getElementById('react').value));
    gl.uniform1f(uRipple, parseFloat(document.getElementById('ripple').value));
    gl.uniform1f(uGlow, parseFloat(document.getElementById('glow').value));
    gl.uniform1f(uParallax, parseFloat(document.getElementById('parallax').value));

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  requestAnimationFrame(render);
}
requestAnimationFrame(render);
