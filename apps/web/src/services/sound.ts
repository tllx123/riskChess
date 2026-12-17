// 基于 Web Audio API 合成轻量奇幻桌游音效（无外部音频资源依赖）

class SoundService {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) this.ctx = new Ctx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private playTone(freq: number, duration: number, type: OscillatorType = 'sine', gainVal = 0.08, delay = 0) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playBuy() {
    this.playTone(587, 0.09, 'triangle', 0.08, 0);
    this.playTone(880, 0.14, 'triangle', 0.08, 0.07);
  }

  playDice() {
    this.playTone(320, 0.05, 'square', 0.04, 0);
    this.playTone(440, 0.05, 'square', 0.04, 0.06);
    this.playTone(520, 0.08, 'triangle', 0.06, 0.12);
  }

  playStep(stepIndex = 0) {
    // 音高随连续步数微升的扎实木块落子声，踏步节奏感更明显
    const baseFreq = 320 + Math.min(stepIndex, 10) * 24;
    this.playTone(baseFreq, 0.06, 'triangle', 0.065, 0);
    this.playTone(baseFreq * 0.55, 0.05, 'sine', 0.05, 0.015);
  }

  playCardFlip() {
    this.playTone(440, 0.08, 'sine', 0.05, 0);
    this.playTone(660, 0.12, 'triangle', 0.06, 0.06);
  }

  playSuccess() {
    this.playTone(523, 0.1, 'triangle', 0.08, 0);
    this.playTone(659, 0.1, 'triangle', 0.08, 0.08);
    this.playTone(784, 0.18, 'triangle', 0.09, 0.16);
  }

  playSlideOrFail() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(540, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.42);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.45);
  }

  playVictory() {
    [523, 659, 784, 1046].forEach((f, idx) => {
      this.playTone(f, 0.24, 'triangle', 0.09, idx * 0.11);
    });
  }
}

export const sound = new SoundService();
