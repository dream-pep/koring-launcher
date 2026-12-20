import * as fs from 'fs';
import * as path from 'path';
import { scanLocalJava, resolveJava } from '@xmcl/installer';
import { planJavaForVersion } from '../core/launch-options';
import { handleResult } from './ipc-result';

// 常见 Java 安装目录（Windows），按一层子目录枚举 bin/java.exe
function scanCommonJavaDirs(): string[] {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java';
  const roots = [
    'C:\\Program Files\\Java',
    'C:\\Program Files (x86)\\Java',
    'C:\\Program Files\\Eclipse Adoptium',
    'C:\\Program Files\\Microsoft',
    'C:\\Program Files\\Zulu',
    'C:\\Program Files\\Amazon Corretto',
  ];
  const out: string[] = [];
  for (const root of roots) {
    try {
      const entries = fs.readdirSync(root);
      for (const e of entries) {
        out.push(path.join(root, e, 'bin', exe));
      }
    } catch {
      // 目录不存在则跳过
    }
    out.push(path.join(root, 'bin', exe));
  }
  return out;
}

export function registerJavaHandlers() {
  // 扫描系统已安装的 Java（JAVA_HOME / PATH / 常见安装目录）
  handleResult('java:scan', async () => {
    const candidates = scanCommonJavaDirs();
    const list = await scanLocalJava(candidates);
    // 按路径去重（同一安装可能被多个来源发现）
    const seen = new Set<string>();
    const javaList = list.filter((j) => {
      if (seen.has(j.path)) return false;
      seen.add(j.path);
      return true;
    });
    return { javaList };
  }, String);

  // 校验指定路径是否为可用的 Java 可执行文件
  handleResult('java:resolve', async (payload: { path: string }) => {
    const java = await resolveJava(payload.path);
    return { java: java ?? null };
  }, String);

  // Java 自动匹配方案：该 MC 版本要求的主版本 + 本机候选 + 自动选中的路径
  handleResult('java:plan', async (payload: { minecraftVersion?: string }) => {
    return await planJavaForVersion(payload?.minecraftVersion?.trim() || '1.21');
  }, String);
}
