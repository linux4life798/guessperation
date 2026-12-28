// Web Audio is optional. Create the context only on a user gesture.
export class Sounds {
  constructor(enabled) {
    this.enabled = enabled;
    this.context = null;
    this.nodes = new Set();
  }

  unlock() {
    if (!this.enabled()) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      this.context ||= new Audio();
      if (this.context.state !== 'running') this.context.resume().catch(() => {});
    } catch {
      /* Audio is an enhancement, never a requirement to play. */
    }
  }

  tone(frequency, duration, volume = 0.06, delay = 0, type = 'sine') {
    if (!this.enabled() || !this.context || this.context.state !== 'running') return;
    try {
      const context = this.context;
      const start = context.currentTime + delay;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(volume, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      oscillator.connect(gain).connect(context.destination);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
        this.nodes.delete(oscillator);
      };
      this.nodes.add(oscillator);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.02);
    } catch {
      /* Browsers may interrupt an audio context on backgrounding. */
    }
  }

  tick(urgent) {
    this.tone(urgent ? 1040 : 820, 0.045, urgent ? 0.085 : 0.055);
  }

  next() {
    this.tone(640, 0.05, 0.045);
  }

  buzzer() {
    this.stop();
    for (let i = 0; i < 3; i++) {
      this.tone(150, 0.25, 0.16, i * 0.32, 'sawtooth');
      this.tone(210, 0.25, 0.08, i * 0.32, 'triangle');
    }
  }

  stop() {
    for (const node of this.nodes) {
      try {
        node.stop();
      } catch {}
    }
    this.nodes.clear();
  }
}
