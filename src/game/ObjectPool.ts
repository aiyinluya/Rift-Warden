/**
 * 轻量通用对象池：消除高频 spawn/destroy 造成的 GC 压力。
 * 池化对象需实现 Poolable 接口，由工厂创建、reset 复用到初始状态。
 */
export interface Poolable {
  active: boolean;
  /** 回收到池时的清理逻辑（停用事件、速度、tween 等） */
  onRecycle(): void;
}

export class ObjectPool<T extends Poolable> {
  private free: T[] = [];
  private activeItems = new Set<T>();

  constructor(
    private readonly factory: () => T,
    prewarm = 0,
  ) {
    for (let i = 0; i < prewarm; i++) {
      const item = factory();
      item.active = false;
      this.free.push(item);
    }
  }

  obtain(): T {
    const item = this.free.pop() ?? this.factory();
    item.active = true;
    this.activeItems.add(item);
    return item;
  }

  release(item: T): void {
    if (!this.activeItems.has(item)) return;
    item.onRecycle();
    item.active = false;
    this.activeItems.delete(item);
    // 限制池容量，避免异常峰值后长期占用
    if (this.free.length < 200) this.free.push(item);
  }

  /** 当前活跃对象，迭代时不分配新数组 */
  forEachActive(fn: (item: T) => void): void {
    this.activeItems.forEach(fn);
  }

  get activeCount(): number {
    return this.activeItems.size;
  }

  releaseAll(): void {
    this.activeItems.forEach((item) => {
      item.onRecycle();
      item.active = false;
      this.free.push(item);
    });
    this.activeItems.clear();
  }
}
