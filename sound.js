// sound.js — Web Audio API sound effects (no external files needed)
window.SoundFX = (function () {
  let ctx = null;

  function getCtx() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function playTone(options) {
    try {
      const ac = getCtx();
      const { type='sine', freq=440, freq2, duration=0.12, gain=0.18, attack=0.005, decay=0.08 } = options;
      const osc = ac.createOscillator();
      const gainNode = ac.createGain();
      osc.connect(gainNode);
      gainNode.connect(ac.destination);
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ac.currentTime);
      if (freq2) osc.frequency.linearRampToValueAtTime(freq2, ac.currentTime + duration);
      gainNode.gain.setValueAtTime(0, ac.currentTime);
      gainNode.gain.linearRampToValueAtTime(gain, ac.currentTime + attack);
      gainNode.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration);
      osc.start(ac.currentTime);
      osc.stop(ac.currentTime + duration + 0.02);
    } catch (e) {}
  }

  function playNoise(duration, gain) {
    try {
      const ac = getCtx();
      const bufSize = ac.sampleRate * duration;
      const buf = ac.createBuffer(1, bufSize, ac.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = (Math.random() * 2 - 1);
      const src = ac.createBufferSource();
      src.buffer = buf;
      const gainNode = ac.createGain();
      const filter = ac.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 3000;
      src.connect(filter);
      filter.connect(gainNode);
      gainNode.connect(ac.destination);
      gainNode.gain.setValueAtTime(gain, ac.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration);
      src.start();
      src.stop(ac.currentTime + duration);
    } catch(e) {}
  }

  return {
    move() {
      playTone({ type:'triangle', freq:520, freq2:480, duration:0.08, gain:0.12 });
      playNoise(0.04, 0.06);
    },
    capture() {
      playTone({ type:'sawtooth', freq:280, freq2:180, duration:0.15, gain:0.14 });
      playNoise(0.06, 0.12);
    },
    check() {
      playTone({ type:'square', freq:660, duration:0.07, gain:0.1 });
      setTimeout(() => playTone({ type:'square', freq:880, duration:0.07, gain:0.1 }), 80);
    },
    castle() {
      playTone({ type:'triangle', freq:440, duration:0.06, gain:0.12 });
      setTimeout(() => playTone({ type:'triangle', freq:660, duration:0.1, gain:0.12 }), 70);
    },
    gameStart() {
      [440,550,660,880].forEach((f,i) =>
        setTimeout(() => playTone({ type:'sine', freq:f, duration:0.15, gain:0.12 }), i*80)
      );
    },
    gameOver() {
      [660,550,440,330].forEach((f,i) =>
        setTimeout(() => playTone({ type:'triangle', freq:f, duration:0.2, gain:0.15 }), i*120)
      );
    },
    clock() {
      playTone({ type:'sine', freq:800, duration:0.04, gain:0.06 });
    },
    notification() {
      playTone({ type:'sine', freq:600, duration:0.08, gain:0.1 });
      setTimeout(() => playTone({ type:'sine', freq:800, duration:0.1, gain:0.1 }), 90);
    }
  };
})();
