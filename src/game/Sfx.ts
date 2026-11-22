/**
 * 音效引擎 v2：sfxr 风格程序化合成（零素材依赖）。
 * - 预设音色在首次解锁时一次性烘焙为 AudioBuffer，播放零合成开销；
 * - 播放时随机 ±6% 微变调 + 按 key 限频，消除高频重复的"机关枪感"；
 * - sfx / music 双总线；单例共享：菜单与战斗共用同一 AudioContext，
 *   BGM 跨场景连续，不再因每个场景各持实例而静音/双播。
 * 合成参数受开源 sfxr/jsfxr 算法启发（经典像素游戏音效生成器）：
 * 波形 + 指数滑音 + 起音尖峰 + 一阶低通，多层叠加出爆炸/激光/拾取等质感。
 */
type Wave = "square" | "saw" | "triangle" | "sine" | "noise";

interface ToneSpec {
  wave: Wave;
  freq: number;
  /** 结束频率（指数滑音到该值） */
  slideTo?: number;
  dur: number;
  vol: number;
  /** 起音时长（秒），默认 0.005 短起音 */
  attack?: number;
  /** 起音尖峰：起始瞬时增益倍率（sfxr punch），默认 0 */
  punch?: number;
  /** 方波占空比，默认 0.5 */
  duty?: number;
  /** 一阶低通截止频率（软化噪声），默认不过滤 */
  filter?: number;
  /** 该层延迟开始（秒），用于和弦/错拍 */
  delay?: number;
}

const SR = 44100;

interface Preset {
  layers: ToneSpec[];
  /** 同名音效两次播放的最小间隔（毫秒），防止糊成一团 */
  throttle?: number;
  /** 是否随机 ±6% 变调（和弦/长音不变调） */
  detune?: boolean;
}

function renderTone(spec: ToneSpec, out: Float32Array, sampleRate: number): void {
  const dur = spec.dur;
  const start = Math.floor((spec.delay ?? 0) * sampleRate);
  const n = Math.min(Math.floor(dur * sampleRate), out.length - start);
  if (n <= 0) return;
  const attack = spec.attack ?? 0.005;
  const punch = spec.punch ?? 0;
  const duty = spec.duty ?? 0.5;
  const slideTo = spec.slideTo ?? spec.freq;
  let phase = 0;
  let phase2 = 0;
  let phase3 = 0;
  let lp = 0;
  const k = spec.filter ? 1 - Math.exp((-2 * Math.PI * spec.filter) / sampleRate) : 1;
  for (let i = 0; i < n; i++) {
    const p = i / n;
    const freq = spec.freq * Math.pow(slideTo / spec.freq, p);
    phase = (phase + freq / sampleRate) % 1;
    let v: number;
    switch (spec.wave) {
      case "noise":
        v = Math.random() * 2 - 1;
        break;
      case "square":
        v = phase < duty ? 1 : -1;
        break;
      case "saw":
        v = 2 * phase - 1;
        break;
      case "triangle":
        v = phase < 0.5 ? phase * 4 - 1 : 3 - phase * 4;
        break;
      default:
        v = Math.sin(phase * Math.PI * 2);
    }
    // 谐波：给方波/锯齿加一层八度与十二度，音色更厚
    if (spec.wave === "square" || spec.wave === "saw") {
      phase2 = (phase2 + (freq * 2) / sampleRate) % 1;
      phase3 = (phase3 + (freq * 3) / sampleRate) % 1;
      v = v * 0.62 + (phase2 < duty ? 0.22 : -0.22) + (phase3 < 0.5 ? 0.1 : -0.1);
    }
    if (spec.filter) {
      lp += (v - lp) * k;
      v = lp;
    }
    // 包络：短起音 + 起音尖峰衰减 + 主体缓释
    const amp =
      (p < attack ? p / attack : Math.pow(1 - (p - attack) / (1 - attack), 1.4)) *
      (1 + punch * Math.max(0, 1 - p / 0.03));
    out[start + i] += v * spec.vol * amp;
  }
}

const PRESETS: Record<string, Preset> = {
  shoot_bolt: {
    layers: [
      { wave: "square", freq: 880, slideTo: 300, dur: 0.09, vol: 0.3, punch: 0.6, duty: 0.32 },
    ],
    throttle: 45,
    detune: true,
  },
  shoot_knife: {
    layers: [
      { wave: "saw", freq: 1200, slideTo: 480, dur: 0.07, vol: 0.2, punch: 0.5, filter: 3200 },
    ],
    throttle: 45,
    detune: true,
  },
  shoot_cross: {
    layers: [
      { wave: "triangle", freq: 640, slideTo: 1180, dur: 0.11, vol: 0.24, punch: 0.4 },
    ],
    throttle: 60,
    detune: true,
  },
  shoot_bomb: {
    layers: [
      { wave: "square", freq: 220, slideTo: 120, dur: 0.1, vol: 0.26, punch: 0.4 },
    ],
    throttle: 80,
    detune: true,
  },
  shoot_chain: {
    layers: [
      { wave: "noise", freq: 0, dur: 0.1, vol: 0.16, filter: 5200, punch: 0.5 },
      { wave: "saw", freq: 1500, slideTo: 260, dur: 0.09, vol: 0.16, punch: 0.6 },
    ],
    throttle: 70,
    detune: true,
  },
  nova: {
    layers: [
      { wave: "noise", freq: 0, dur: 0.36, vol: 0.32, filter: 520, punch: 0.8 },
      { wave: "sine", freq: 96, slideTo: 38, dur: 0.32, vol: 0.4, punch: 0.5 },
    ],
    throttle: 120,
  },
  explode: {
    layers: [
      { wave: "noise", freq: 0, dur: 0.3, vol: 0.4, filter: 760, punch: 0.9 },
      { wave: "sine", freq: 74, slideTo: 30, dur: 0.28, vol: 0.42 },
    ],
    throttle: 110,
  },
  hit: {
    layers: [
      { wave: "square", freq: 250, slideTo: 105, dur: 0.07, vol: 0.24, punch: 0.7 },
    ],
    throttle: 35,
    detune: true,
  },
  crit: {
    layers: [
      { wave: "square", freq: 990, slideTo: 1450, dur: 0.06, vol: 0.2, punch: 0.5 },
      { wave: "square", freq: 220, slideTo: 88, dur: 0.1, vol: 0.28, punch: 0.8 },
    ],
    throttle: 60,
    detune: true,
  },
  kill: {
    layers: [
      { wave: "noise", freq: 0, dur: 0.16, vol: 0.26, filter: 950, punch: 0.8 },
      { wave: "square", freq: 175, slideTo: 44, dur: 0.15, vol: 0.3, punch: 0.5 },
    ],
    throttle: 45,
    detune: true,
  },
  hurt: {
    layers: [
      { wave: "saw", freq: 165, slideTo: 52, dur: 0.24, vol: 0.42, punch: 0.5, filter: 1600 },
    ],
    throttle: 150,
  },
  pickup: {
    layers: [
      { wave: "triangle", freq: 760, slideTo: 1260, dur: 0.07, vol: 0.22, punch: 0.4 },
    ],
    throttle: 60,
    detune: true,
  },
  coin: {
    layers: [
      { wave: "square", freq: 1046, dur: 0.05, vol: 0.2, duty: 0.4 },
      { wave: "square", freq: 1568, dur: 0.08, vol: 0.2, duty: 0.4, delay: 0.05 },
    ],
    throttle: 60,
  },
  heal: {
    layers: [
      { wave: "sine", freq: 520, slideTo: 840, dur: 0.13, vol: 0.24 },
    ],
    throttle: 150,
  },
  levelUp: {
    layers: [523, 659, 784, 1046].map((f, i) => ({
      wave: "square" as Wave, freq: f, dur: 0.13, vol: 0.2, duty: 0.35, delay: i * 0.07,
    })),
  },
  evolve: {
    layers: [392, 523, 659, 784, 1046, 1318].map((f, i) => ({
      wave: "triangle" as Wave, freq: f, dur: 0.17, vol: 0.22, delay: i * 0.08,
    })),
  },
  uiClick: {
    layers: [{ wave: "square", freq: 660, slideTo: 880, dur: 0.045, vol: 0.18, duty: 0.4 }],
    throttle: 40,
  },
  uiHover: {
    layers: [{ wave: "triangle", freq: 440, slideTo: 540, dur: 0.03, vol: 0.07 }],
    throttle: 50,
  },
  bossRoar: {
    layers: [
      { wave: "saw", freq: 95, slideTo: 36, dur: 0.72, vol: 0.44, punch: 0.6, filter: 700 },
      { wave: "noise", freq: 0, dur: 0.4, vol: 0.2, filter: 320, punch: 0.6 },
    ],
  },
  victory: {
    layers: [523, 659, 784, 1046, 1318].map((f, i) => ({
      wave: "triangle" as Wave, freq: f, dur: 0.22, vol: 0.24, delay: i * 0.12,
    })),
  },
  defeat: {
    layers: [392, 311, 262, 196].map((f, i) => ({
      wave: "saw" as Wave, freq: f, slideTo: f * 0.82, dur: 0.26, vol: 0.22, filter: 1400, delay: i * 0.15,
    })),
  },
  combo_0: comboPreset(620),
  combo_1: comboPreset(760),
  combo_2: comboPreset(900),
  combo_3: comboPreset(1040),
  combo_4: comboPreset(1180),
};

function comboPreset(base: number): Preset {
  return {
    layers: [
      { wave: "square", freq: base, slideTo: base * 1.4, dur: 0.06, vol: 0.2, duty: 0.35 },
      { wave: "triangle", freq: base * 1.5, slideTo: base * 2, dur: 0.09, vol: 0.2, delay: 0.06 },
    ],
    throttle: 200,
  };
}

export class Sfx {
  private static shared: Sfx | null = null;

  /** 全局唯一实例：菜单与战斗共用 AudioContext，BGM 跨场景连续 */
  static get instance(): Sfx {
    if (!Sfx.shared) Sfx.shared = new Sfx();
    return Sfx.shared;
  }

  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private buffers = new Map<string, AudioBuffer>();
  private lastPlay = new Map<string, number>();
  private bgmTimer: number | null = null;
  private step = 0;
  private danger = false;
  muted = false;

  private constructor() {}

  unlock(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.85;
      this.sfxBus.connect(this.master);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.15;
      this.musicBus.connect(this.master);
      // 一次性烘焙全部预设：播放零合成开销
      for (const [key, preset] of Object.entries(PRESETS)) {
        this.buffers.set(key, this.bake(preset.layers));
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  private bake(layers: ToneSpec[]): AudioBuffer {
    const dur = Math.max(...layers.map((l) => (l.delay ?? 0) + l.dur)) + 0.02;
    const buffer = this.ctx!.createBuffer(1, Math.ceil(dur * SR), SR);
    const data = buffer.getChannelData(0);
    for (const layer of layers) renderTone(layer, data, SR);
    return buffer;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  play(key: string): void {
    if (!this.ctx || this.muted) return;
    const preset = PRESETS[key];
    const buffer = this.buffers.get(key);
    if (!preset || !buffer) return;
    const now = performance.now();
    if (preset.throttle && now - (this.lastPlay.get(key) ?? 0) < preset.throttle) return;
    this.lastPlay.set(key, now);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    if (preset.detune) src.playbackRate.value = 1 + (Math.random() * 0.12 - 0.06);
    src.connect(this.sfxBus);
    src.start();
  }

  /** BGM 危险层：Boss 战 / 低血量时切换到更紧张的音阶与密度 */
  setDanger(on: boolean): void {
    this.danger = on;
  }

  startBgm(): void {
    if (!this.ctx || this.bgmTimer !== null) return;
    const arpCalm = [220, 261.6, 329.6, 440, 329.6, 261.6];
    const arpDanger = [220, 261.6, 311.1, 415.3, 311.1, 246.9];
    const bassCalm = [110, 110, 87.3, 98];
    const bassDanger = [110, 110, 116.5, 103.8];
    const tick = () => {
      if (!this.ctx || this.muted) return;
      const t = this.ctx.currentTime;
      const step = this.step;
      const arp = (this.danger ? arpDanger : arpCalm)[step % 6];
      // 旋律层：短三角波琶音
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = arp;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.11, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      osc.connect(g).connect(this.musicBus);
      osc.start(t);
      osc.stop(t + 0.32);
      // 低音层：每 4 步一个脉冲
      if (step % 4 === 0) {
        const b = this.ctx.createOscillator();
        const bg = this.ctx.createGain();
        b.type = "sine";
        b.frequency.value = (this.danger ? bassDanger : bassCalm)[Math.floor(step / 4) % 4];
        bg.gain.setValueAtTime(0.17, t);
        bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
        b.connect(bg).connect(this.musicBus);
        b.start(t);
        b.stop(t + 0.58);
      }
      // 打点层：噪声 hi-hat，危险模式密度翻倍
      if (this.danger ? step % 2 === 1 : step % 4 === 2) {
        const n = this.ctx.createBufferSource();
        n.buffer = this.hatBuffer();
        const ng = this.ctx.createGain();
        ng.gain.value = this.danger ? 0.05 : 0.03;
        n.connect(ng).connect(this.musicBus);
        n.start(t);
      }
      this.step++;
    };
    this.bgmTimer = window.setInterval(tick, this.danger ? 300 : 360);
  }

  private hatBuffer(): AudioBuffer {
    const buffer = this.ctx!.createBuffer(1, SR * 0.04, SR);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2);
    }
    return buffer;
  }

  stopBgm(): void {
    if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  // ── 语义化音效入口（保持旧 API 兼容）──
  shoot(kind = "bolt"): void {
    this.play(`shoot_${kind}`);
  }
  nova(): void {
    this.play("nova");
  }
  explode(): void {
    this.play("explode");
  }
  hit(): void {
    this.play("hit");
  }
  crit(): void {
    this.play("crit");
  }
  kill(): void {
    this.play("kill");
  }
  hurt(): void {
    this.play("hurt");
  }
  pickup(): void {
    this.play("pickup");
  }
  coin(): void {
    this.play("coin");
  }
  heal(): void {
    this.play("heal");
  }
  levelUp(): void {
    this.play("levelUp");
  }
  evolve(): void {
    this.play("evolve");
  }
  uiClick(): void {
    this.play("uiClick");
  }
  uiHover(): void {
    this.play("uiHover");
  }
  bossRoar(): void {
    this.play("bossRoar");
  }
  victory(): void {
    this.play("victory");
  }
  defeat(): void {
    this.play("defeat");
  }
  combo(tier: number): void {
    this.play(`combo_${Math.max(0, Math.min(4, tier))}`);
  }
}
