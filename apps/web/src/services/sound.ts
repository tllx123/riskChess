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

  /** 防住/格挡音效：清脆金属共鸣 + 护盾回响 */
  playGuardBlock() {
    this.playTone(784, 0.09, 'triangle', 0.09, 0);
    this.playTone(1046, 0.16, 'sine', 0.08, 0.05);
    this.playTone(1318, 0.22, 'triangle', 0.06, 0.1);
  }

  /** 未防住/破财买命音效：低沉闷击 + 失重下滑 */
  playGuardBreak() {
    this.playTone(220, 0.18, 'sawtooth', 0.08, 0);
    this.playTone(155, 0.28, 'triangle', 0.09, 0.08);
    this.playTone(110, 0.34, 'sawtooth', 0.06, 0.16);
  }

  /** 生死骰慢放刹停心跳滴答音 */
  playGambleSlowTick(step = 0) {
    const freq = 420 + Math.min(step, 6) * 45;
    this.playTone(freq, 0.055, 'triangle', 0.075, 0);
  }

  /** 生死骰硬闯大胜爆金光欢呼和弦 */
  playGambleJackpot() {
    [523, 659, 784, 1046, 1318].forEach((f, idx) => {
      this.playTone(f, 0.22, 'triangle', 0.095, idx * 0.055);
    });
  }

  /** 生死骰差 1 点惜败吐槽音效 */
  playGambleNearMiss() {
    this.playTone(587, 0.12, 'triangle', 0.08, 0);
    this.playTone(554, 0.16, 'triangle', 0.08, 0.11);
    this.playTone(392, 0.28, 'sawtooth', 0.07, 0.24);
  }

  /** 奇遇转盘指针拨片滴答音 */
  playWheelTick(step = 0) {
    const freq = 520 + (step % 6) * 55;
    this.playTone(freq, 0.038, 'triangle', 0.055, 0);
  }

  /** 奇遇大类落定并揭晓具体事件音效 */
  playFateReveal(isBad = false) {
    if (isBad) {
      this.playTone(330, 0.14, 'sawtooth', 0.065, 0);
      this.playTone(247, 0.24, 'triangle', 0.075, 0.1);
      return;
    }
    this.playTone(587, 0.1, 'triangle', 0.08, 0);
    this.playTone(784, 0.12, 'triangle', 0.085, 0.07);
    this.playTone(1046, 0.22, 'sine', 0.085, 0.15);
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
