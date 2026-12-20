import { ipcInvoke, onIpcEvent } from './ipc';
import type { AppConfig } from '@shared/config';
export type {
  A11yConfig, ActivationConfig, AdvancedConfig, AppConfig, AppInfoConfig, BackgroundConfig,
  BackgroundMode, DownloadConfig, GameConfig, GameIsolation, InstanceMeta, JavaConfig,
  KoringDeviceConfig, NetworkConfig, SecurityIdConfig, ServerConfig, TerracottaConfig,
  ThemeConfig, UiConfig, UpdateConfig, WidgetPermission, WidgetPlacement, WidgetSize,
  WidgetsConfig,
} from '@shared/config';

export async function getConfig(): Promise<AppConfig> {
  const result = await ipcInvoke<AppConfig>('config:get');
  return result;
}

export async function saveConfig(config: AppConfig): Promise<void> {
  await ipcInvoke('config:save', config);
}

/**
 * 主进程权威更新配置：提交 { section, patch } 补丁，
 * 主进程深度合并、debounce 稀疏写盘并广播 config:changed。
 * 返回合并后的完整配置。
 */
export async function updateConfig(section: string, patch: unknown): Promise<AppConfig> {
  return ipcInvoke<AppConfig>('config:update', { section, patch });
}

/** 监听主进程广播的配置变更（完整配置） */
export function onConfigChanged(callback: (config: AppConfig) => void): () => void {
  return onIpcEvent<AppConfig>('config:changed', callback);
}
