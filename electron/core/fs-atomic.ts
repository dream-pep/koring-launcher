/**
 * 原子写文件：先写同目录临时文件（尽量 fsync）再 rename 覆盖目标，
 * 避免写到一半崩溃/断电时目标文件被截断成空文件或半截内容。
 *
 * rename 失败（Windows 上目标被杀软/编辑器占用等）时回退为直接覆盖写入，
 * 与旧行为一致，保证配置仍能保存。
 */
import * as fs from 'fs';
import * as path from 'path';

export function writeFileAtomicSync(file: string, data: string, mode?: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  try {
    const fd = fs.openSync(tmp, 'w', mode);
    try {
      fs.writeFileSync(fd, data, 'utf-8');
      try {
        fs.fsyncSync(fd);
      } catch {
        // 个别文件系统不支持 fsync，忽略
      }
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
  } catch {
    // 临时文件写入或改名失败 → 直接覆盖写入（失败照常抛出），并清理临时文件
    try {
      fs.writeFileSync(file, data, { encoding: 'utf-8', mode });
    } finally {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        /* ignore */
      }
    }
  }
}
