import electron from 'electron';
import * as os from 'os';
import { getDeviceId, getOsInfo, getSmbiosUuid, getSystemProbeInfo } from '../core/device-id';
import { handleResult } from './ipc-result';

const { ipcMain, app, shell } = electron;

interface ProcessMemorySample {
  type: string;
  pid: number;
  workingSetSize: number; // KB
  peakWorkingSetSize: number; // KB
}

/**
 * 「关于」页系统信息（system:info）。
 * - Windows：复用 device-id 的单次异步 PowerShell 探测
 *   - bios_id   ：BIOS 序列号（Win32_BIOS.SerialNumber）
 *   - os_version：[System.Environment]::OSVersion.VersionString
 *   - os_name   ：Win32_OperatingSystem.Caption
 * - macOS：因隐私限制禁止读取硬件标识，bios_id 返回 OpenUDID（应用自生成并持久化的 UUID）；
 *   系统名称/版本来自 sw_vers（复用 device-id 本次启动的探测结果）
 * - 其他平台：Node os 模块
 */
async function getSystemInfoFields(): Promise<{ bios_id: string; os_version: string; os_name: string }> {
  if (process.platform === 'darwin') {
    const [smbios, osInfo] = await Promise.all([getSmbiosUuid(), getOsInfo()]);
    return {
      bios_id: smbios.uuid || 'Unknown',
      os_version: osInfo.version || os.release(),
      os_name: osInfo.name || 'macOS',
    };
  }
  if (process.platform !== 'win32') {
    return { bios_id: 'N/A (non-Windows)', os_version: os.release(), os_name: os.type() };
  }
  const info = await getSystemProbeInfo();
  return {
    bios_id: info.bios || 'Unknown',
    os_version: info.osVersionString || 'Unknown',
    os_name: info.osName || 'Unknown',
  };
}

export function registerSystemHandlers() {
  handleResult('system:info', async () => {
    const { bios_id, os_version, os_name } = await getSystemInfoFields();
    return { app_version: app.getVersion(), bios_id, os_version, os_name };
  }, String);

  // 设备唯一标识：
  // - smbiosUuid：原始 SMBIOS UUID（Account API 设备上报/追踪用的 uuid）
  // - deviceId  ：组合指纹哈希（主板/硬盘/BIOS → 回退 MachineGuid），SMBIOS 缺失时的兜底
  // 进程内缓存，首次调用探测一次
  handleResult('system:deviceId', async () => {
    const [identity, smbios] = await Promise.all([getDeviceId(), getSmbiosUuid()]);
    return {
        ...identity,
        smbiosUuid: smbios.uuid || null,
        smbiosSource: smbios.source,
      };
  }, String);

  // 进程内存快照（资源/内存调试面板使用；纯读取，无副作用）
  handleResult('system:memory', async () => {
    const metrics: ProcessMemorySample[] = app.getAppMetrics().map((m) => ({
      type: String(m.type),
      pid: m.pid,
      workingSetSize: m.memory?.workingSetSize ?? 0,
      peakWorkingSetSize: m.memory?.peakWorkingSetSize ?? 0,
    }));
    let mainProcess: { workingSetSize: number; privateBytes: number } | null = null;
    try {
      const info = await process.getProcessMemoryInfo();
      mainProcess = {
        workingSetSize: info.residentSet ?? 0,
        privateBytes: info.private ?? 0,
      };
    } catch {
      // 个别平台不支持 getProcessMemoryInfo，忽略
    }
    return {
        app_version: app.getVersion(),
        timestamp: Date.now(),
        metrics,
        mainProcess,
      };
  }, String);

  // 在系统文件管理器中打开指定路径（用于"打开游戏目录"等操作）
  ipcMain.handle('system:open-path', async (_event, payload: { path: string }) => {
    try {
      const error = await shell.openPath(payload.path);
      return { success: !error, data: { error }, error: error || null };
    } catch (e: unknown) {
      return { success: false, data: null, error: String(e) };
    }
  });
}
