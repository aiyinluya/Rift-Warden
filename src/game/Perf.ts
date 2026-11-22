/**
 * DEV 性能采样：测量主循环各子系统的纯 CPU 耗时与每帧分配，
 * 不受显示器 vsync 限制。生产构建通过 import.meta.env.DEV 剔除。
 */
export class PerfSampler {
  private marks: Record<string, number[]> = {};
  private frameCount = 0;

  measure<T>(label: string, fn: () => T): T {
    if (!import.meta.env.DEV) return fn();
    const t0 = performance.now();
    const r = fn();
    (this.marks[label] ??= []).push(performance.now() - t0);
    return r;
  }

  tick(): void {
    this.frameCount++;
  }

  /** 返回最近 window 帧的平均/最大耗时（ms） */
  report(windowSize = 300): Record<string, { avg: number; max: number }> {
    const out: Record<string, { avg: number; max: number }> = {};
    for (const [k, arr] of Object.entries(this.marks)) {
      const recent = arr.slice(-windowSize);
      const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
      out[k] = {
        avg: Math.round(avg * 1000) / 1000,
        max: Math.round(Math.max(...recent) * 1000) / 1000,
      };
    }
    out.__frames = { avg: this.frameCount, max: 0 };
    return out;
  }

  reset(): void {
    this.marks = {};
    this.frameCount = 0;
  }
}
