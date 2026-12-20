import { getConfig } from '../config';

let active = 0;
const queue: Array<() => void> = [];

function configuredLimit(): number {
  try {
    const value = Number(getConfig().download?.maxConcurrentWrites);
    if (Number.isFinite(value) && value > 0) return Math.min(50, Math.max(1, Math.floor(value)));
  } catch {
    /* fall through to default */
  }
  return 10;
}

function release(): void {
  const next = queue.shift();
  if (next) next();
  else active = Math.max(0, active - 1);
}

async function acquire(): Promise<void> {
  if (active < configuredLimit()) {
    active += 1;
    return;
  }
  await new Promise<void>((resolve) => queue.push(resolve));
}

/** 限制同时进行的文件写入数量（下载器写盘、解压覆盖等）。 */
export async function withWriteLimit<T>(task: () => Promise<T> | T): Promise<T> {
  await acquire();
  try {
    return await task();
  } finally {
    release();
  }
}
