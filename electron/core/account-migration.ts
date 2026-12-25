/**
 * 账户数据迁移（进程启动时执行一次，失败不阻塞启动）。
 *
 * 解决三个历史问题：
 * 1. Koring Account 登录曾写进 `koring-auth.json` 与 `Koring.yml` 的 `koringUser`，
 *    与游戏账户共用存储；
 * 2. 旧逻辑会把 `koring-auth.json` 迁移成一条 `type: 'microsoft'` 的游戏账户，
 *    导致「游戏账户里多出一个微软正版账户」；
 * 3. 账户文件长期明文落盘。
 *
 * 迁移目标：
 * - Koring Account → 独立、加密的 `koring-account.json`；
 * - 游戏账户 → 加密的 `koring-accounts.json`，并删除其中的伪 Koring 账户；
 * - 清掉旧 `koring-auth.json` 中的 Koring 数据与 `Koring.yml` 的 `koringUser`。
 */
import { isSecureEnvelopeFile } from './secure-store';
import {
  accountsPath,
  readAuth,
  deleteAuth,
  readAuthStore,
  writeAuthStore,
  looksLikeKoringAuthData,
  looksLikeKoringAccount,
  type AuthAccount,
} from '../auth';
import { readKoringAuth, saveRecoveredKoringAuth, type KoringUser } from './koring-auth';
import { getConfig, deleteConfigKey, flushConfig } from '../config';
import { createLogger } from './logger';

const log = createLogger('core/account-migration');

/** 旧配置 `koringUser` 的形状（不在 AppConfig 类型里，属于历史遗留键） */
interface LegacyConfigKoringUser {
  sub?: string;
  name?: string;
  username?: string;
  email?: string;
  picture?: string;
  accessToken?: string;
  refreshToken?: string;
}

function toKoringUser(raw: Partial<KoringUser> | null | undefined): KoringUser | null {
  if (!raw?.sub) return null;
  return {
    sub: raw.sub,
    name: raw.name ?? '',
    username: raw.username ?? raw.name ?? '',
    email: raw.email ?? '',
    picture: raw.picture ?? '',
  };
}

function parseKoringUser(raw?: string): KoringUser | null {
  if (!raw) return null;
  try {
    return toKoringUser(JSON.parse(raw) as Partial<KoringUser>);
  } catch {
    return null;
  }
}

/** 从一条伪微软账户恢复 Koring 会话 */
async function recoverFromAccount(account: AuthAccount): Promise<boolean> {
  const user = parseKoringUser(account.xboxProfile);
  if (!user) return false;
  await saveRecoveredKoringAuth({
    user,
    access_token: account.accessToken,
    refresh_token: account.refreshToken,
  });
  return true;
}

export async function migrateAccountStorage(): Promise<void> {
  try {
    await migrateKoringAccount();
    await migrateGameAccounts();
    await cleanupLegacyConfig();
    log.info('[account-migration] 账户数据迁移完成');
  } catch (e) {
    log.warn(
      `[account-migration] 迁移失败（保留原文件，下次启动重试）：${
        e instanceof Error ? e.message : String(e)
      }`,
    );
  }
}

/** 1) Koring Account：新文件不存在时，从旧文件 / 配置 / 伪账户恢复 */
async function migrateKoringAccount(): Promise<void> {
  const hasKoringAuth = (await readKoringAuth()) !== null;

  // 旧版 koring-auth.json（Koring 特征）→ 新文件
  const legacy = await readAuth();
  const legacyIsKoring = looksLikeKoringAuthData(legacy);
  let recoveredFromLegacy = false;
  if (!hasKoringAuth && legacyIsKoring) {
    const user = parseKoringUser(legacy.xboxProfile);
    if (user) {
      await saveRecoveredKoringAuth({
        user,
        access_token: legacy.accessToken,
        refresh_token: legacy.refreshToken,
      });
      recoveredFromLegacy = true;
      log.info('[account-migration] 已从 koring-auth.json 恢复 Koring Account');
    }
  }
  if (legacyIsKoring && (hasKoringAuth || recoveredFromLegacy)) {
    // Koring 数据不应再留在游戏账户文件里；删除后 readAuthStore 不会再生出伪微软账户
    deleteAuth();
    log.info('[account-migration] 已清理旧版 Koring 凭据文件 koring-auth.json');
  } else if (legacyIsKoring) {
    log.warn('[account-migration] koring-auth.json 像 Koring 数据但无法恢复，已保留原文件');
  }
}

/** 2) 游戏账户：删除伪 Koring 账户，并把旧版明文重写为加密信封 */
async function migrateGameAccounts(): Promise<void> {
  const store = await readAuthStore();
  const phantoms = store.accounts.filter(looksLikeKoringAccount);

  // 若 Koring 新文件仍不存在，从第一条伪账户里恢复会话（尽力而为）
  if ((await readKoringAuth()) === null && phantoms.length > 0) {
    if (await recoverFromAccount(phantoms[0])) {
      log.info('[account-migration] 已从游戏账户中的伪 Koring 账户恢复登录态');
    }
  }

  if (phantoms.length === 0) {
    // 没有伪账户：只确保旧版明文文件被重写为加密信封
    if (store.accounts.length > 0 && !isSecureEnvelopeFile(accountsPath())) {
      await writeAuthStore(store);
      log.info('[account-migration] 已将游戏账户文件重写为加密存储');
    }
    return;
  }

  const accounts = store.accounts.filter((account) => !looksLikeKoringAccount(account));
  const activeAccountId = accounts.some((account) => account.id === store.activeAccountId)
    ? store.activeAccountId
    : (accounts[0]?.id ?? null);
  await writeAuthStore({ ...store, accounts, activeAccountId });
  log.info(`[account-migration] 已从游戏账户移除 ${phantoms.length} 个伪 Koring 账户`);
}

/** 3) 清理 Koring.yml 里的历史 koringUser（含明文 token） */
async function cleanupLegacyConfig(): Promise<void> {
  try {
    const config = getConfig() as unknown as { koringUser?: LegacyConfigKoringUser };
    if (!config.koringUser) return;

    // 如果新 Koring 文件仍不存在，先用配置里的资料尽力恢复
    if ((await readKoringAuth()) === null && config.koringUser.sub) {
      const user = toKoringUser(config.koringUser);
      if (user) {
        await saveRecoveredKoringAuth({
          user,
          access_token: config.koringUser.accessToken,
          refresh_token: config.koringUser.refreshToken,
        });
        log.info('[account-migration] 已从 Koring.yml 的 koringUser 恢复 Koring Account');
      }
    }

    deleteConfigKey('koringUser');
    flushConfig();
    log.info('[account-migration] 已从 Koring.yml 移除 koringUser（含历史明文 token）');
  } catch (e) {
    log.warn(
      `[account-migration] 清理 Koring.yml koringUser 失败：${
        e instanceof Error ? e.message : String(e)
      }`,
    );
  }
}
