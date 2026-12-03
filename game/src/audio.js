// audio.js — all sound is synthesised with WebAudio: no audio files.
// Engine hum follows speed, skids are filtered noise, and the countdown,
// lap and finish cues are short oscillator phrases. Silent until the first
// key press, and M mutes everything.

export function makeAudio() {
  const audio = {
    ctx: null,
    master: null,
    engineOsc: null,
    engineOsc2: null,
    engineGain: null,
    skidNoise: null,
    skidGain: null,
    skidFilter: null,
    muted: false,
    enabled: false,
  };

  function ensure() {
    if (audio.ctx) {
      if (audio.ctx.state === 'suspended') audio.ctx.resume();
      return true;
    }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      const ctx = new Ctx();
      audio.ctx = ctx;
      audio.master = ctx.createGain();
      audio.master.gain.value = 0.5;
      audio.master.connect(ctx.destination);

      audio.engineOsc = ctx.createOscillator();
      audio.engineOsc.type = 'sawtooth';
      audio.engineOsc.frequency.value = 60;
      audio.engineOsc2 = ctx.createOscillator();
      audio.engineOsc2.type = 'square';
      audio.engineOsc2.frequency.value = 90;
      audio.engineGain = ctx.createGain();
      audio.engineGain.gain.value = 0;
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 900;
      audio.engineOsc.connect(engineFilter);
      audio.engineOsc2.connect(engineFilter);
      engineFilter.connect(audio.engineGain);
      audio.engineGain.connect(audio.master);
      audio.engineOsc.start();
      audio.engineOsc2.start();

      const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      audio.skidNoise = ctx.createBufferSource();
      audio.skidNoise.buffer = buffer;
      audio.skidNoise.loop = true;
      audio.skidFilter = ctx.createBiquadFilter();
      audio.skidFilter.type = 'bandpass';
      audio.skidFilter.frequency.value = 1100;
      audio.skidFilter.Q.value = 1.2;
      audio.skidGain = ctx.createGain();
      audio.skidGain.gain.value = 0;
      audio.skidNoise.connect(audio.skidFilter);
      audio.skidFilter.connect(audio.skidGain);
      audio.skidGain.connect(audio.master);
      audio.skidNoise.start();

      audio.enabled = true;
      return true;
    } catch {
      return false;
    }
  }

  audio.unlock = function unlock() {
    ensure();
  };

  audio.setMuted = function setMuted(muted) {
    audio.muted = muted;
    if (audio.master && audio.ctx) {
      audio.master.gain.setTargetAtTime(muted ? 0 : 0.5, audio.ctx.currentTime, 0.05);
    }
  };

  // Called every frame while racing: speed in px/s, 0..~750.
  audio.engine = function engine(speed, drifting, scraping) {
    if (!audio.enabled || !audio.ctx || audio.muted) return;
    const t = audio.ctx.currentTime;
    const f = 55 + (speed / 750) * 165;
    audio.engineOsc.frequency.setTargetAtTime(f, t, 0.06);
    audio.engineOsc2.frequency.setTargetAtTime(f * 1.5 + 4, t, 0.06);
    audio.engineGain.gain.setTargetAtTime(0.045 + (speed / 750) * 0.05, t, 0.08);
    const skid = drifting || scraping > 0.25 ? 0.09 : 0;
    audio.skidGain.gain.setTargetAtTime(skid, t, 0.05);
  };

  audio.idle = function idle() {
    if (!audio.enabled || !audio.ctx) return;
    const t = audio.ctx.currentTime;
    audio.engineGain.gain.setTargetAtTime(0, t, 0.1);
    audio.skidGain.gain.setTargetAtTime(0, t, 0.1);
  };

  function blip(freq, dur, type, vol, when) {
    if (!audio.enabled || !audio.ctx || audio.muted) return;
    const t = audio.ctx.currentTime + (when || 0);
    const osc = audio.ctx.createOscillator();
    const gain = audio.ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(vol || 0.22, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(audio.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  audio.countTick = function countTick() {
    blip(440, 0.14, 'sine', 0.25);
  };
  audio.countGo = function countGo() {
    blip(880, 0.4, 'sine', 0.3);
    blip(1320, 0.3, 'triangle', 0.12, 0.02);
  };
  audio.lapChime = function lapChime() {
    blip(660, 0.12, 'triangle', 0.2);
    blip(990, 0.2, 'triangle', 0.2, 0.1);
  };
  audio.bump = function bump() {
    blip(140, 0.1, 'square', 0.16);
  };
  audio.finish = function finish() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((n, i) => blip(n, 0.28, 'triangle', 0.24, i * 0.13));
  };
  return audio;
}
