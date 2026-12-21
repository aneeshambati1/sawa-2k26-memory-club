/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   AnimationManager: Central registry for synchronized per-frame updatables
   (environment shaders, banners, water, museum dust motes, lighting, etc.).
   ========================================================================== */

export type AnimationTickFn = (elapsed: number, dt: number) => void;

export class AnimationManager {
  private tasks = new Map<string, AnimationTickFn>();

  register(id: string, fn: AnimationTickFn): void {
    this.tasks.set(id, fn);
  }

  unregister(id: string): void {
    this.tasks.delete(id);
  }

  clearPrefix(prefix: string): void {
    for (const key of this.tasks.keys()) {
      if (key.startsWith(prefix)) this.tasks.delete(key);
    }
  }

  update(elapsed: number, dt: number): void {
    for (const fn of this.tasks.values()) {
      fn(elapsed, dt);
    }
  }

  clear(): void {
    this.tasks.clear();
  }
}
