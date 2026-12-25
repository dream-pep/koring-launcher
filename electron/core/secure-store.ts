/**
 * 账户凭据的安全落盘工具。
 *
 * - 使用 Electron `safeStorage` 异步 API（同步 API 已在 Electron 45 弃用、46 移除；
 *   Windows 为 DPAPI；macOS Keychain；Linux 视 keyring 而定）
 *   加密整个 JSON；渲染端永远拿不到明文凭据。
 * - 文件格式：
 *   `{ "v": 1, "enc": "safeStorage" | "none", "data": "<base64 或 JSON 字符串>" }`
 * - 兼容旧版「裸 JSON」文件：直接按对象读取，下一次写入时自动变成加密信封。
 * - 解密/解析失败：把原文件重命名为 `.corrupt-<timestamp>` 备份，返回 null，
 *   避免静默覆盖用户数据。
 */
import * as fs from 'fs';
import * as path from 'path';
import electron from 'electron';
import { createLogger } from './logger';

const { app, safeStorage } = electron;

const log = createLogger('core/secure-store');

const ENVELOPE_VERSION = 1;

interface SecureEnvelope {
  v: number;
  enc: 'safeStorage' | 'none';
  data: string;
}

function isEnvelope(value: unknown): value is SecureEnvelope {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.v === ENVELOPE_VERSION &&
    (candidate.enc === 'safeStorage' || candidate.enc === 'none') &&
    typeof candidate.data === 'string'
  );
}

/** 当前环境是否真的能加密（未 ready / Linux 无 keyring 时可能为 false） */
export async function isSecureStorageAvailable(): Promise<boolean> {
  try {
    return app.isReady() && (await safeStorage.isAsyncEncryptionAvailable());
  } catch {
    return false;
  }
}

let warnedUnavailable = false;

function warnUnavailable(): void {
  if (warnedUnavailable) return;
  warnedUnavailable = true;
  log.warn('[secure-store] safeStorage 不可用，账户文件将以明文信封保存（enc="none"）');
}

function backupCorrupt(file: string, reason: string): null {
  const backup = `${file}.corrupt-${Date.now()}`;
  try {
    fs.renameSync(file, backup);
    log.error(`[secure-store] ${path.basename(file)} ${reason}，已备份为 ${path.basename(backup)}`);
  } catch (e) {
    log.error(
      `[secure-store] ${path.basename(file)} ${reason}，备份失败：${e instanceof Error ? e.message : String(e)}`,
    );
  }
  return null;
}

/** 文件是否已经是安全信封（用于迁移时判断要不要重写） */
export function isSecureEnvelopeFile(file: string): boolean {
  try {
    if (!fs.existsSync(file)) return false;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as unknown;
    return isEnvelope(parsed);
  } catch {
    return false;
  }
}

/** 写入安全 JSON（临时文件 + 替换；权限尽量收紧到 0600） */
export async function writeSecureJson(file: string, value: unknown): Promise<void> {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const json = JSON.stringify(value);

  let envelope: SecureEnvelope;
  if (await isSecureStorageAvailable()) {
    try {
      envelope = {
        v: ENVELOPE_VERSION,
        enc: 'safeStorage',
        data: (await safeStorage.encryptStringAsync(json)).toString('base64'),
      };
    } catch (e) {
      log.warn(
        `[secure-store] 加密失败，降级为明文信封：${e instanceof Error ? e.message : String(e)}`,
      );
      envelope = { v: ENVELOPE_VERSION, enc: 'none', data: json };
    }
  } else {
    warnUnavailable();
    envelope = { v: ENVELOPE_VERSION, enc: 'none', data: json };
  }

  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(envelope), { encoding: 'utf-8', mode: 0o600 });
  try {
    fs.renameSync(tmp, file);
  } catch {
    // Windows 上目标已存在时 rename 可能失败：先删再改名（极短的窗口期）
    try {
      fs.rmSync(file, { force: true });
    } catch {
      /* ignore */
    }
    fs.renameSync(tmp, file);
  }
}

/**
 * 读取安全 JSON。
 * - 文件不存在 / 空文件 → null；
 * - 加密信封 → 解密后 JSON.parse；
 * - 旧版裸 JSON → 原样返回对象；
 * - 损坏/解密失败 → 备份后返回 null。
 */
export async function readSecureJson<T>(file: string): Promise<T | null> {
  if (!fs.existsSync(file)) return null;

  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf-8');
  } catch (e) {
    log.warn(`[secure-store] 读取 ${path.basename(file)} 失败：${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
  if (!raw.trim()) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return backupCorrupt(file, 'JSON 解析失败');
  }

  if (isEnvelope(parsed)) {
    try {
      if (parsed.enc !== 'safeStorage') {
        return JSON.parse(parsed.data) as T;
      }
      // 旧版同步 encryptString 的密文可被 decryptStringAsync 直接解开，信封格式不变
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(
        Buffer.from(parsed.data, 'base64'),
      );
      const value = JSON.parse(result) as T;
      if (shouldReEncrypt) {
        // 密钥已轮换：用新密钥重写一次；失败不影响本次读取
        try {
          await writeSecureJson(file, value);
        } catch (e) {
          log.warn(
            `[secure-store] 密钥轮换后重写 ${path.basename(file)} 失败：${e instanceof Error ? e.message : String(e)}`,
          );
        }
      }
      return value;
    } catch (e) {
      return backupCorrupt(
        file,
        `解密失败（${e instanceof Error ? e.message : String(e)}）`,
      );
    }
  }

  // 旧版裸 JSON：直接返回，调用方写回时会自动加密
  return parsed as T;
}
