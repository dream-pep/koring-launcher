import * as fs from 'fs';
import * as path from 'path';

/** 路径是否存在（权限等异常一律视为不存在） */
export function exists(target: string): boolean {
  try {
    return fs.existsSync(target);
  } catch {
    return false;
  }
}

/** 是否为目录（不存在或无法 stat 视为否） */
export function isDirectory(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/** 规范化路径用于比较：去尾部分隔符，Windows 下忽略大小写 */
export function normalizeForCompare(target: string): string {
  const resolved = path.resolve(target).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}
