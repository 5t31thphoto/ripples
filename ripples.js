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

// Web Audio API analyzer state
let audioCtx = null;
let analyser = null;
let freqData = null;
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
img.crossOrigin = 'anonymous';
img.onload = () => bindImage(img);
img.src = IMAGE_FILE;

// Unlock audio reliably on any touch or click
function initAudio() {
  if (audioStarted || !audioEl) return;
  audioStarted = true;
  audioEl.volume = 0.35;

  const playPromise = audioEl.play();
  if (playPromise !== undefined) {
    playPromise.then(() => {
      window.removeEventListener('pointerdown', initAudio, { capture: true });
      window.removeEventListener('touchstart', initAudio, { capture: true });
      window.removeEventListener('click', initAudio, { capture: true });

      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass && !audioCtx) {
        try {
          audioCtx = new AudioContextClass();
          if (audioCtx.state === 'suspended') audioCtx.resume();
          const source = audioCtx.createMediaElementSource(audioEl);
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.82;
          source.connect(analyser);
          analyser.connect(audioCtx.destination);
          freqData = new Uint8Array(analyser.frequencyBinCount);
        } catch (e) {
          console.warn('Running audio without FFT bands:', e);
        }
      }
    }).catch(() => {
      audioStarted = false;
    });
  }
}

window.addEventListener('pointerdown', initAudio, { capture: true, passive: true });
window.addEventListener('touchstart', initAudio, { capture: true, passive: true });
window.addEventListener('click', initAudio, { capture: true, passive: true });

function updateAudioBands() {
  if (!analyser || !freqData || audioEl.paused) {
    const idle = 0.22 + 0.12 * Math.sin(currentTime * 1.1);
    smoothBass += (idle - smoothBass) * 0.05;
    smoothMids += (idle * 0.8 - smoothMids) * 0.05;
    smoothHighs += (idle * 0.5 - smoothHighs) * 0.05;
    return;
  }

  analyser.getByteFrequencyData(freqData);

  let bassSum = 0;
  for (let i = 0; i < 8; i++) bassSum += freqData[i];
  const bass = bassSum / (8 * 255);

  let midSum = 0;
  for (let i = 8; i < 40; i++) midSum += freqData[i];
  const mids = midSum / (32 * 255);

  let highSum = 0;
  for (let i = 40; i < 96; i++) highSum += freqData[i];
  const highs = highSum / (56 * 255);

  smoothBass += (bass - smoothBass) * 0.18;
  smoothMids += (mids - smoothMids) * 0.15;
  smoothHighs += (highs - smoothHighs) * 0.15;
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
