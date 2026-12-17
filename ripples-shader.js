const VERTEX_SHADER = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() {
    v_uv = a_pos * 0.5 + 0.5;
    v_uv.y = 1.0 - v_uv.y;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  precision highp float;
  varying vec2 v_uv;
  uniform sampler2D u_tex;
  uniform float u_time;
  uniform vec2 u_mouse;
  uniform vec3 u_audio;      // x: bass, y: mids, z: highs
  uniform vec2 u_dropPos;
  uniform float u_dropTime;
  uniform float u_react;
  uniform float u_ripple;
  uniform float u_glow;
  uniform float u_parallax;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      v += amp * noise(p);
      p = rot * p * 2.02;
      amp *= 0.5;
    }
    return v;
  }

  float lumaOf(vec3 c) {
    return dot(c, vec3(0.299, 0.587, 0.114));
  }

  void main() {
    float bass = u_audio.x * u_react;
    float mids = u_audio.y * u_react;
    float highs = u_audio.z * u_react;

    // 1. Subtle basin depth parallax
    vec2 drift = vec2(sin(u_time * 0.16), cos(u_time * 0.12)) * 0.002;
    vec2 camOffset = (u_mouse - 0.5) * 0.014 * u_parallax + drift;
    vec2 uv = (v_uv - 0.5) * 0.968 + 0.5 + camOffset;

    // 2. Pond water mask (lower ~48% of the composition, foreshortened perspective)
    float waterMask = smoothstep(0.49, 0.56, uv.y);

    // Origin point of influence: the solitary figure standing on the central stone
    vec2 origin = vec2(0.50, 0.65);
    vec2 waterVec = (uv - origin) * vec2(1.0, 2.35); // elliptical perspective foreshortening
    float distFromOrigin = length(waterVec);

    // 3. Concentric audio-reactive ripples radiating outward across the pond
    float wavePhase = distFromOrigin * 46.0 - u_time * (2.2 + bass * 1.4);
    float ringEnvelope = exp(-distFromOrigin * 2.2) * smoothstep(0.01, 0.06, distFromOrigin);
    float primaryWave = sin(wavePhase) * ringEnvelope * (0.35 + bass * 1.35) * u_ripple;

    // Secondary harmonic ring driven by midrange frequencies
    float harmonicWave = sin(distFromOrigin * 82.0 - u_time * 3.4) * ringEnvelope * mids * 0.65 * u_ripple;

    // Interactive click/tap stone drop ripple
    float dropWave = 0.0;
    float age = u_time - u_dropTime;
    if (age > 0.0 && age < 5.0) {
      vec2 dVec = (uv - u_dropPos) * vec2(1.0, 2.35);
      float dDist = length(dVec);
      float radius = age * 0.28;
      float ring = exp(-pow((dDist - radius) * 28.0, 2.0)) * exp(-age * 0.65);
      dropWave = ring * sin((dDist - radius) * 95.0) * waterMask;
    }

    float totalWave = (primaryWave + harmonicWave) * waterMask + dropWave;

    // Displace water reflection coordinates along radial direction
    vec2 radialDir = normalize(waterVec + vec2(0.0001));
    vec2 sampleUV = uv + radialDir * totalWave * 0.0065;

    vec4 base = texture2D(u_tex, sampleUV);
    float luma = lumaOf(base.rgb);

    // 4. Preserve thick charcoal ink linework
    float inkMask = smoothstep(0.11, 0.27, luma);
    float greenBias = base.g - max(base.r * 0.90, base.b * 0.72);
    float tealBias  = (base.g + base.b) * 0.52 - base.r * 1.12;
    float bioMask   = clamp(max(greenBias * 3.4, tealBias * 2.5), 0.0, 1.0) * inkMask;

    // 5. Sky & nebula slow celestial drift above the horizon
    float skyMask = 1.0 - smoothstep(0.32, 0.52, uv.y);
    float t = u_time * 0.18;
    vec2 nebShift = vec2(fbm(uv * 4.5 + vec2(t, -t * 0.4)), fbm(uv * 4.5 + vec2(-t * 0.5, t * 0.6))) - 0.5;
    vec3 skyColor = texture2D(u_tex, sampleUV + nebShift * 0.009 * skyMask).rgb;
    vec3 color = mix(base.rgb, skyColor, skyMask * bioMask * 0.85);

    vec3 astralTeal   = vec3(0.22, 0.86, 0.80);
    vec3 phosphorLime = vec3(0.68, 0.96, 0.28);
    vec3 deepPlum     = vec3(0.22, 0.11, 0.30);

    // 6. Luminous crest highlights along expanding ripples (reacts to bass & mids)
    float crest = smoothstep(0.15, 0.85, totalWave) * waterMask * inkMask;
    color += mix(astralTeal, phosphorLime, 0.58) * crest * (0.28 + bass * 0.45) * u_glow;

    // 7. Bioluminescent lantern, crystal & nebula pulse (reacts to mids & highs)
    float ambientBreath = 0.5 + 0.5 * sin(u_time * 0.8 + distFromOrigin * 6.0);
    float bioEnergy = mix(ambientBreath * 0.5, 0.35 + mids * 0.65 + highs * 0.45, clamp(u_react, 0.0, 1.0));
    vec3 bioTint = mix(astralTeal, phosphorLime, clamp(greenBias * 4.2, 0.0, 1.0));
    color += bioTint * bioMask * bioEnergy * 0.34 * u_glow;

    // 8. Rising firefly spores & mist motes (sparkle on high frequencies)
    float motes = 0.0;
    for (float i = 1.0; i <= 3.0; i++) {
      vec2 grid = uv * (12.0 + i * 8.5);
      grid.y += u_time * (0.14 + i * 0.07);
      grid.x += sin(u_time * 0.3 + i * 2.0 + grid.y * 0.35) * 0.3;
      vec2 id = floor(grid);
      vec2 f = fract(grid) - 0.5;
      float rnd = hash(id + i * 29.3);
      if (rnd > 0.90) {
        vec2 pos = (vec2(hash(id), hash(id + 6.1)) - 0.5) * 0.52;
        float d = length(f - pos);
        float twinkle = 0.5 + 0.5 * sin(u_time * 1.8 + rnd * 48.0);
        motes += smoothstep(0.055, 0.0, d) * twinkle * (0.35 / i);
      }
    }
    color += mix(astralTeal, phosphorLime, 0.72) * motes * (0.65 + highs * 1.1) * u_glow;

    // 9. Print grain & plum-charcoal vignette
    float grain = (hash(v_uv * 920.0 + fract(u_time * 10.0)) - 0.5) * 0.016;
    color += grain;

    float vig = smoothstep(1.2, 0.44, length((v_uv - 0.5) * vec2(1.06, 1.0)));
    color = mix(color * deepPlum * 1.5, color, mix(0.7, 1.0, vig));

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  }
`;
