// Physical sound for the live arm, synthesized from simulation signals only.
// Every voice is built once in start(); update() only moves AudioParams with
// setTargetAtTime, so levels and pitches glide (no zipper noise) and nothing is
// allocated per frame. Signal path: voices → glue compressor → master (volume,
// mute) → soft clipper pinned under -1 dBFS → speakers.

const TAU = 0.045;                  // s, glide time constant for continuous sounds
const CEIL = 0.88;                  // soft-clip ceiling, ≈ -1.1 dBFS
const VOLUME = 0.035;               // quiet even when explicitly enabled
const HUM_HZ = [58, 46, 74];        // gearbox base pitch per joint: yaw, shoulder, elbow
const HUM_PER_RAD = [34, 26, 42];   // Hz per rad/s: motors spin up with the joint
const HUM_LVL = [0.05, 0.06, 0.045];
const DEADBAND = 0.4;               // |torque| a still arm uses to hold itself up: silent
// Impacts: body = pitched sine that sags (mass, wood), knock = band of noise (surface).
const HIT = {
  'tower-floor': {body: 92, drop: 0.62, bodyDecay: 0.09, knock: 640, q: 2.2, knockDecay: 0.025, b: 0.9, k: 0.35, gap: 0.07},
  'tower-tower': {body: 210, drop: 0.8, bodyDecay: 0.05, knock: 1500, q: 4, knockDecay: 0.02, b: 0.35, k: 0.4, gap: 0.06},
  'arm-tower':   {body: 150, drop: 0.75, bodyDecay: 0.05, knock: 1050, q: 5, knockDecay: 0.03, b: 0.35, k: 0.45, gap: 0.08},
  'pen-down':    {body: 0, drop: 1, bodyDecay: 0.01, knock: 3800, q: 1.6, knockDecay: 0.006, b: 0, k: 0.10, gap: 0.05},
  'pen-up':      {body: 0, drop: 1, bodyDecay: 0.01, knock: 5600, q: 1.6, knockDecay: 0.004, b: 0, k: 0.05, gap: 0.05},
};

const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;

export function makeAudio(opts = {}) {
  let ctx = null, master = null, muted = !!opts.muted, hidden = false;
  const joints = [], voices = [], last = {};
  let pen = null, nextVoice = 0;
  const volume = opts.volume ?? VOLUME;

  const glide = (param, v, t, tau = TAU) => param.setTargetAtTime(v, t, tau);
  const gain = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const filter = (type, f, q = 0.7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
  const osc = (type, f) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; };

  function build() {
    ctx = opts.context || new (window.AudioContext || window.webkitAudioContext)({latencyHint: 'interactive'});
    // Output chain: gentle glue compression, then a tanh soft clip that can never exceed CEIL.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -24; comp.knee.value = 12; comp.ratio.value = 3;
    comp.attack.value = 0.004; comp.release.value = 0.18;
    master = gain(muted ? 0 : volume);
    const clip = ctx.createWaveShaper(), curve = new Float32Array(1025);
    for (let i = 0; i < curve.length; i++) { const x = (i / 512 - 1) * 2; curve[i] = CEIL * Math.tanh(x / CEIL); }
    clip.curve = curve;   // input range [-2, 2] maps through the curve
    const pre = gain(0.5); // compensates the shaper's ±2 input span
    comp.connect(master).connect(pre).connect(clip).connect(ctx.destination);

    // One shared looping noise buffer feeds every noisy voice (grit, paper, knocks).
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true; noise.start();

    // (1) Per joint: hum (saw at motor pitch) + edge (detuned 2nd saw, beats when
    // straining at the limit) → low-pass that opens with speed and strain; plus
    // gear grit (noise band near the 4th harmonic) that rises with |torque|.
    for (let j = 0; j < 3; j++) {
      const hum = osc('sawtooth', HUM_HZ[j]), edge = osc('sawtooth', HUM_HZ[j] * 2.02);
      const humG = gain(), edgeG = gain(), lp = filter('lowpass', 300, 0.9);
      const grit = filter('bandpass', HUM_HZ[j] * 4, 6), gritG = gain();
      hum.connect(humG).connect(lp); edge.connect(edgeG).connect(lp); lp.connect(comp);
      noise.connect(grit).connect(gritG).connect(comp);
      joints.push({hum, edge, humG, edgeG, lp, grit, gritG});
    }

    // (2) Pen on paper: band of noise whose centre rises with tip speed.
    const pBp = filter('bandpass', 2400, 0.8), pHp = filter('highpass', 700), pG = gain();
    noise.connect(pBp).connect(pHp).connect(pG).connect(comp);
    pen = {bp: pBp, g: pG};

    // (3)(4) Impact voices, round-robin: a sagging sine "body" + a noise "knock".
    for (let v = 0; v < 4; v++) {
      const body = osc('sine', 100), bodyG = gain(), knock = filter('bandpass', 1000, 3), knockG = gain();
      body.connect(bodyG).connect(comp); noise.connect(knock).connect(knockG).connect(comp);
      voices.push({body, bodyG, knock, knockG});
    }

    if (!opts.context && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => { hidden = document.hidden; sync(); });
      hidden = document.hidden;
    }
  }

  // Run the context only while audible: tab hidden or muted → suspend (no CPU, no sound).
  function sync() {
    if (!ctx || opts.context) return;
    if (hidden || muted) ctx.suspend(); else ctx.resume();
  }

  function strike(kind, strength, t) {
    const h = HIT[kind];
    if (!h || strength < 0.02 || t - (last[kind] ?? -1) < h.gap) return; // rate limit per kind
    last[kind] = t;
    const s = Math.pow(clamp01(strength), 1.3);   // perceptual: soft taps stay soft
    const v = voices[nextVoice]; nextVoice = (nextVoice + 1) % voices.length;
    if (h.b) {   // body pitch sags as the impact energy rings out; heavier hits ring lower
      const f = h.body * (1 - 0.15 * s);
      v.body.frequency.cancelScheduledValues(t); v.body.frequency.setValueAtTime(f, t);
      v.body.frequency.setTargetAtTime(f * h.drop, t, h.bodyDecay * 0.6);
      v.bodyG.gain.cancelScheduledValues(t);
      v.bodyG.gain.setTargetAtTime(h.b * s, t, 0.0015);           // 1.5 ms attack: no click
      v.bodyG.gain.setTargetAtTime(0, t + 0.006, h.bodyDecay);
    }
    v.knock.frequency.setValueAtTime(h.knock * (0.9 + 0.2 * Math.random()), t);
    v.knock.Q.setValueAtTime(h.q, t);
    v.knockG.gain.cancelScheduledValues(t);
    v.knockG.gain.setTargetAtTime(h.k * s * Math.sqrt(h.q), t, 0.0008);
    v.knockG.gain.setTargetAtTime(0, t + 0.003, h.knockDecay);
  }

  return {
    start() {
      if (!ctx) build();
      sync();
      return ctx;
    },

    update(s) {
      if (!ctx || muted || hidden) return;
      const t = ctx.currentTime;
      for (let j = 0; j < 3; j++) {
        const J = joints[j];
        const w = Math.abs(s.jointSpeed?.[j] || 0), tq = Math.abs(s.torque?.[j] || 0);
        const run = Math.pow(clamp01(w / 2.5), 0.7);                  // spin-up 0..1
        const strain = clamp01((tq - DEADBAND) / (1 - DEADBAND));     // effort beyond holding
        const edge = Math.max(s.saturated?.[j] ? 1 : 0, clamp01((tq - 0.85) / 0.15)); // at the limit
        const f = HUM_HZ[j] + HUM_PER_RAD[j] * Math.min(w, 5) + 18 * strain;
        glide(J.hum.frequency, f, t); glide(J.edge.frequency, f * 2.02, t);
        glide(J.humG.gain, HUM_LVL[j] * (run + 0.6 * strain), t);
        glide(J.edgeG.gain, 0.03 * edge * (0.4 + run), t, edge ? 0.03 : 0.08);
        glide(J.lp.frequency, 260 + 900 * run + 1400 * strain + 1800 * edge, t);
        glide(J.grit.frequency, f * 4, t);
        glide(J.gritG.gain, 0.05 * strain * strain + 0.012 * run, t);
      }
      // Paper scratch ∝ contact force × sliding speed; silent when the pen is lifted.
      const load = s.penLoad || 0, v = s.tipSpeed || 0;
      const rub = load > 0.02 ? Math.sqrt(Math.min(load, 2.5)) * Math.pow(clamp01(v / 0.15), 0.8) : 0;
      const grain = 1 + 0.25 * (Math.random() - 0.5);                // fibre texture
      glide(pen.g.gain, 0.1 * rub * grain, t, rub ? 0.025 : 0.015);
      glide(pen.bp.frequency, 1800 + 9000 * Math.min(v, 0.4), t);
      const hits = s.hits;
      if (hits) for (let i = 0; i < hits.length; i++) strike(hits[i].kind, hits[i].strength, t);
    },

    setMuted(m) {
      muted = !!m;
      if (!ctx) return;
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      glide(master.gain, muted ? 0 : volume, t, 0.03);
      if (muted) setTimeout(sync, 150); else sync();   // let the fade finish before suspending
    },

    get muted() { return muted; },
  };
}
