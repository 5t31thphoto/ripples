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
  uniform vec3 u_audio;        // x: bass, y: mids, z: highs
  uniform vec4 u_rings[8];     // xy: origin, z: birthTime, w: strength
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
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0, amp = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      v += amp * noise(p);
      p = rot * p * 2.02;
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    float bass  = u_audio.x * u_react;
    float mids  = u_audio.y * u_react;
    float highs = u_audio.z * u_react;

    // 1. Subtle basin depth parallax
    vec2 drift = vec2(sin(u_time * 0.16), cos(u_time * 0.12)) * 0.002;
    vec2 uv = (v_uv - 0.5) * 0.968 + 0.5 + (u_mouse - 0.5) * 0.014 * u_parallax + drift;

    // 2. Pond water mask (lower half of the landscape)
    float waterMask = smoothstep(0.49, 0.56, uv.y);

    // 3. Sum all 8 discrete audio-spawned & tap-spawned expanding rings
    float totalWave = 0.0;
    vec2 totalDisplace = vec2(0.0);

    for (int i = 0; i < 8; i++) {
      vec4 ringData = u_rings[i];
      float age = u_time - ringData.z;
      float strength = ringData.w;

      if (strength > 0.001 && age > 0.0 && age < 5.5) {
        vec2 diff = (uv - ringData.xy) * vec2(1.0, 2.35); // elliptical pond perspective
        float dist = length(diff);
        float radius = age * 0.24;

        // Multi-crest realistic water packet (a main crest + 2 trailing sub-ripples)
        float envelope = exp(-pow((dist - radius) * 20.0, 2.0)) * exp(-age * 0.58) * strength;
        float packet = sin((dist - radius) * 78.0) * envelope;

        totalWave += packet;
        vec2 dir = diff / max(dist, 0.0001);
        totalDisplace += dir * packet;
      }
    }

    totalWave *= waterMask * u_ripple;
    vec2 sampleUV = uv + totalDisplace * waterMask * u_ripple * 0.0065;

    vec4 base = texture2D(u_tex, sampleUV);
    float luma = dot(base.rgb, vec3(0.299, 0.587, 0.114));

    // 4. Preserve thick charcoal ink linework
    float inkMask = smoothstep(0.11, 0.27, luma);
    float greenBias = base.g - max(base.r * 0.90, base.b * 0.72);
    float tealBias  = (base.g + base.b) * 0.52 - base.r * 1.12;
    float bioMask   = clamp(max(greenBias * 3.4, tealBias * 2.5), 0.0, 1.0) * inkMask;

    // 5. Sky & clouds slow drift
    float skyMask = 1.0 - smoothstep(0.32, 0.52, uv.y);
    float t = u_time * 0.15;
    vec2 skyShift = vec2(fbm(uv * 4.0 + vec2(t, 0.0)), fbm(uv * 4.0 + vec2(0.0, t * 0.5))) - 0.5;
    vec3 color = mix(base.rgb, texture2D(u_tex, sampleUV + skyShift * 0.006 * skyMask).rgb, skyMask * 0.5);

    vec3 astralTeal   = vec3(0.22, 0.86, 0.80);
    vec3 phosphorLime = vec3(0.68, 0.96, 0.28);
    vec3 deepPlum     = vec3(0.22, 0.11, 0.30);

    // 6. Soft luminous sheen along the actual wave crests
    float crest = smoothstep(0.12, 0.85, totalWave) * inkMask;
    color += mix(astralTeal, phosphorLime, 0.52) * crest * (0.35 + bass * 0.35) * u_glow;

    // 7. Shoreline bioluminescent flowers & mist respond to mids/highs
    float bioEnergy = 0.22 + mids * 0.65 + highs * 0.45;
    vec3 bioTint = mix(astralTeal, phosphorLime, clamp(greenBias * 4.2, 0.0, 1.0));
    color += bioTint * bioMask * bioEnergy * 0.32 * u_glow;

    // 8. Rising firefly spores on high notes
    float motes = 0.0;
    for (float i = 1.0; i <= 3.0; i++) {
      vec2 g = uv * (12.0 + i * 8.5) + vec2(sin(u_time * 0.3 + i) * 0.3, u_time * (0.14 + i * 0.07));
      vec2 id = floor(g), f = fract(g) - 0.5;
      float rnd = hash(id + i * 29.3);
      if (rnd > 0.90) {
        float d = length(f - (vec2(hash(id), hash(id + 6.1)) - 0.5) * 0.52);
        motes += smoothstep(0.055, 0.0, d) * (0.5 + 0.5 * sin(u_time * 1.8 + rnd * 48.0)) * (0.35 / i);
      }
    }
    color += mix(astralTeal, phosphorLime, 0.72) * motes * (0.5 + highs * 1.2) * u_glow;

    // 9. Print grain & plum-charcoal vignette
    float grain = (hash(v_uv * 920.0 + fract(u_time * 10.0)) - 0.5) * 0.015;
    color += grain;

    float vig = smoothstep(1.2, 0.44, length((v_uv - 0.5) * vec2(1.06, 1.0)));
    color = mix(color * deepPlum * 1.5, color, mix(0.7, 1.0, vig));

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  }
`;
