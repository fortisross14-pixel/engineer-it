// All sound is synthesised, so there is nothing to download.
let ac: AudioContext | null = null, fx: GainNode, amb: GainNode, noise: AudioBuffer; let vf = 0.7, va = 0.4, bed: { stop(): void } | null = null, bedKind = '', loop: { g: GainNode; f: BiquadFilterNode; kind: string } | null = null; const lastAt: Record<string, number> = {};
const gain = (v: number) => v <= 0 ? 0 : Math.pow(10, (v - 1) * 36 / 20);
export function wake() { if (ac) { if (ac.state === 'suspended') void ac.resume(); return; } try { ac = new AudioContext(); } catch { return; } const lim = ac.createDynamicsCompressor(); lim.threshold.value = -8; lim.ratio.value = 8; lim.connect(ac.destination); fx = ac.createGain(); amb = ac.createGain(); fx.connect(lim); amb.connect(lim); fx.gain.value = gain(vf); amb.gain.value = gain(va); noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; if (bedKind) ambience(bedKind); }
export function volumes(f: number, a: number) { vf = f; va = a; if (ac) { fx.gain.setTargetAtTime(gain(f), ac.currentTime, 0.05); amb.gain.setTargetAtTime(gain(a), ac.currentTime, 0.1); } }
document.addEventListener('visibilitychange', () => { if (ac) { if (document.hidden) void ac.suspend(); else void ac.resume(); } });
function tone(f: number, dur: number, v: number, type: OscillatorType = 'sine', at = 0, slide = 1) { if (!ac) return; const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (slide !== 1) o.frequency.exponentialRampToValueAtTime(f * slide, t + dur); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(fx); o.start(t); o.stop(t + dur + 0.02); }
function hiss(f: number, q: number, dur: number, v: number, at = 0, type: BiquadFilterType = 'bandpass') { if (!ac) return; const t = ac.currentTime + at, s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(b).connect(g).connect(fx); s.start(t, Math.random()); s.stop(t + dur + 0.02); }
const often = (k: string, gap: number) => { const n = performance.now(); if (n - (lastAt[k] ?? 0) < gap) return false; lastAt[k] = n; return true; };
export function play(k: string, v = 1) {
  if (!ac) return; const r = 0.94 + Math.random() * 0.12;
  switch (k) {
    case 'tap': if (often(k, 30)) { hiss(2600 * r, 2, 0.035, 0.18); } break;
    case 'tick': if (often(k, 45)) tone(1500 * r, 0.03, 0.05, 'triangle'); break;
    case 'pencil': if (often(k, 90)) { hiss(4200 * r, 1.2, 0.09, 0.09); hiss(3500 * r, 1.4, 0.07, 0.07, 0.08); } break;
    case 'open': hiss(1700, 0.8, 0.13, 0.13); break;
    case 'ok': tone(523, 0.16, 0.12, 'triangle'); tone(784, 0.26, 0.12, 'triangle', 0.09); break;
    case 'no': tone(196, 0.2, 0.14, 'triangle'); tone(165, 0.28, 0.13, 'triangle', 0.11); break;
    case 'stamp': tone(92 * r, 0.16, 0.6, 'sine', 0, 0.55); hiss(420, 0.7, 0.09, 0.5); break;
    case 'learn': [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.4, 0.1, 'triangle', i * 0.075)); break;
    case 'win': [392, 523, 659, 784, 1047].forEach((f, i) => { tone(f, 0.7, 0.11, 'triangle', i * 0.1); tone(f / 2, 0.8, 0.06, 'sine', i * 0.1); }); break;
    case 'clank': if (often(k, 70)) { const f = 620 * r * (1 - v * 0.25); for (const [m, a] of [[1, 0.09], [2.76, 0.05], [5.4, 0.026]]) tone(f * m, 0.22 + 0.1 * v, a * (0.5 + v * 0.6), 'sine'); hiss(2400, 1.4, 0.03, 0.12 * v); } break;
    case 'snap': tone(1900 * r, 0.09, 0.3 * v, 'square', 0, 0.2); hiss(3000, 0.6, 0.14, 0.6 * v); tone(130, 0.35, 0.4 * v, 'sine', 0, 0.5); break;
    case 'strain': if (often(k, 900 - 600 * v) && v > 0.35) { tone((70 + 90 * v) * r, 0.5, 0.1 * v, 'sawtooth', 0, 1.25); hiss(380, 5, 0.4, 0.12 * v); } break;
    case 'crash': hiss(300, 0.5, 1.9, 1, 0, 'lowpass'); hiss(1500, 0.6, 1.1, 0.35, 0.08); tone(52, 1.3, 0.7, 'sine', 0, 0.6); for (let i = 0; i < 8; i++) tone(300 + Math.random() * 900, 0.4, 0.06, 'sine', 0.15 + i * 0.13); break;
    case 'rumble': case 'wind': case 'snow': case 'quake': case 'crowd': hold(k, v); break;
  }
}
function hold(k: string, v: number) { if (!ac) return; if (!loop || loop.kind !== k) { hush(); const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; s.loop = true; f.type = k === 'wind' || k === 'crowd' ? 'bandpass' : 'lowpass'; f.frequency.value = k === 'wind' ? 480 : k === 'crowd' ? 700 : k === 'snow' ? 900 : k === 'quake' ? 90 : 170; f.Q.value = k === 'wind' ? 1.6 : 0.6; g.gain.value = 0; s.connect(f).connect(g).connect(fx); s.start(); loop = { g, f, kind: k }; } const t = ac.currentTime; loop.g.gain.setTargetAtTime(v * ({ wind: 0.45, crowd: 0.1, snow: 0.07, quake: 1.1, rumble: 0.7 }[k] ?? 0.3), t, 0.15); if (k === 'wind') loop.f.frequency.setTargetAtTime(380 + 260 * v + 120 * Math.sin(t * 1.3), t, 0.2); if (k === 'crowd' && often('step', 130)) hiss(900 + Math.random() * 700, 1.5, 0.04, 0.1 * v); }
export function hush() { if (loop && ac) { const l = loop; l.g.gain.setTargetAtTime(0, ac.currentTime, 0.2); setTimeout(() => l.g.disconnect(), 1200); loop = null; } }
/** quiet background of the place */
export function ambience(kind: string) {
  if (kind === bedKind && bed) return; bedKind = kind; bed?.stop(); bed = null; if (!ac || !kind) return; const c = ac, out = c.createGain(); out.gain.value = 0; out.connect(amb); out.gain.setTargetAtTime(1, c.currentTime, 1.2); const water = ['park', 'canal', 'river', 'gorge', 'harbour', 'estuary', 'strait'].includes(kind), town = ['city', 'plaza', 'canal', 'arena'].includes(kind), birds = ['park', 'field', 'river', 'campus', 'gorge', 'arena'].includes(kind), gulls = ['harbour', 'estuary', 'strait'].includes(kind);
  const layer = (f: number, q: number, v: number, type: BiquadFilterType, sway: number) => { const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain(); s.buffer = noise; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = v; l.frequency.value = sway; lg.gain.value = v * 0.5; l.connect(lg).connect(g.gain); s.connect(b).connect(g).connect(out); s.start(); l.start(); return () => { s.stop(); l.stop(); }; };
  const stops = [layer(kind === 'office' ? 240 : 420, 0.6, kind === 'office' ? 0.05 : 0.09, 'lowpass', 0.07)]; if (water) stops.push(layer(1100, 0.5, 0.05, 'bandpass', 0.19)); if (town) stops.push(layer(130, 0.7, 0.4, 'lowpass', 0.05));
  const id = setInterval(() => { if (document.hidden || c.state !== 'running') return; if (birds && Math.random() < 0.5) { const f = 2300 + Math.random() * 1700, n = 2 + Math.floor(Math.random() * 4); for (let i = 0; i < n; i++) chirp(f * (1 + 0.12 * (i % 2)), i * 0.13, 0.03, 1.25); } if (gulls && Math.random() < 0.28) for (let i = 0; i < 3; i++) chirp(1150, i * 0.33, 0.028, 0.72, 0.26); }, 2600);
  const chirp = (f: number, at: number, v: number, sl: number, d = 0.08) => { const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * sl, t + d); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + d * 0.2); g.gain.linearRampToValueAtTime(0, t + d); o.connect(g).connect(out); o.start(t); o.stop(t + d + 0.02); };
  bed = { stop() { clearInterval(id); out.gain.setTargetAtTime(0, c.currentTime, 0.4); setTimeout(() => { stops.forEach(s => s()); out.disconnect(); }, 1800); } };
}
