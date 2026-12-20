/**
 * 存储占用扫描 API（设置 → 通用 → 存储）。
 * 类型与主进程 electron/core/storage.ts 保持一致（electron/ 与 src/ 无共享类型模块，需手动同步）。
 */
import { ipcInvoke, onIpcEvent } from './ipc';
import type { StorageReport, StorageScanProgress } from '@shared/storage';
export type {
  StorageEntry, StorageReport, StorageScanPhase, StorageScanProgress, StorageSection,
  StorageSlice, StorageTone,
} from '@shared/storage';

/** 触发一次存储统计（主进程对并发请求去重，共享同一次扫描结果） */
export async function scanStorage(): Promise<StorageReport> {
  return ipcInvoke<StorageReport>('storage:scan');
}

/** 订阅扫描进度（节流推送） */
export function onStorageProgress(handler: (progress: StorageScanProgress) => void): () => void {
  return onIpcEvent<StorageScanProgress>('storage:progress', handler);
}
