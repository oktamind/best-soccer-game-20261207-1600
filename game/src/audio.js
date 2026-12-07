// Synthesised sound, no audio files: the Web Audio API builds every effect from oscillators
// and filtered noise. The context is created on the first user gesture (browsers block audio
// before one) and stays muted until then; M toggles mute at any time.

export function createAudio() {
  let ctx = null;
  let muted = false;
  let noiseBuffer = null;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') void ctx.resume();
      return ctx;
    }
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    ctx = new AudioContext();
    const length = ctx.sampleRate;
    noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let index = 0; index < length; index += 1) data[index] = Math.random() * 2 - 1;
    return ctx;
  }

  function tone(freq, duration, type, gain, when = 0) {
    const audio = ensure();
    if (!audio || muted) return;
    const osc = audio.createOscillator();
    const amp = audio.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    amp.gain.setValueAtTime(gain, audio.currentTime + when);
    amp.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + when + duration);
    osc.connect(amp);
    amp.connect(audio.destination);
    osc.start(audio.currentTime + when);
    osc.stop(audio.currentTime + when + duration + 0.02);
  }

  function noise(duration, gain, filterFreq, when = 0) {
    const audio = ensure();
    if (!audio || muted || !noiseBuffer) return;
    const source = audio.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    const amp = audio.createGain();
    amp.gain.setValueAtTime(gain, audio.currentTime + when);
    amp.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + when + duration);
    source.connect(filter);
    filter.connect(amp);
    amp.connect(audio.destination);
    source.start(audio.currentTime + when);
    source.stop(audio.currentTime + when + duration + 0.02);
  }

  return {
    unlock() {
      ensure();
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    isMuted() {
      return muted;
    },
    /** A soft thump when a foot meets the ball. */
    kick() {
      tone(140, 0.09, 'sine', 0.5);
      noise(0.06, 0.25, 900);
    },
    /** The referee's whistle: two short blasts, or one long one at full time. */
    whistle(long) {
      tone(2350, long ? 0.9 : 0.16, 'square', 0.12);
      tone(2480, long ? 0.9 : 0.16, 'square', 0.08);
      if (!long) {
        tone(2350, 0.16, 'square', 0.12, 0.22);
        tone(2480, 0.16, 'square', 0.08, 0.22);
      }
    },
    /** The crowd erupts: a noise swell under a rising arpeggio. */
    cheer() {
      noise(1.4, 0.5, 1400);
      const notes = [523, 659, 784, 1047];
      notes.forEach((freq, index) => tone(freq, 0.28, 'triangle', 0.22, index * 0.09));
    },
    /** A save: a short gasp of noise, then a low thud. */
    save() {
      noise(0.25, 0.3, 2000);
      tone(90, 0.14, 'sine', 0.4, 0.05);
    },
    /** A quiet click for starting and pausing. */
    click() {
      tone(660, 0.06, 'triangle', 0.18);
    },
  };
}
