import electron from 'electron';
import { updateService } from '../updater';
import { handleResult } from './ipc-result';

/**
 * 更新 IPC handler。
 * - 主进程更新服务初始化后，状态变化广播到所有窗口（update:status）
 * - 渲染进程通过 update:check / update:download / update:quitAndInstall / update:getState 交互
 */
export function registerUpdateHandlers() {
  updateService.init((payload) => {
    for (const win of electron.BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('update:status', payload);
      }
    }
  });

  handleResult('update:check', async (payload?: { manual?: boolean; targetVersion?: string }) => {
    return await updateService.check(payload?.manual === true, payload?.targetVersion);
  }, String);

  handleResult('update:download', async () => {
    await updateService.download();
    return null;
  }, String);

  handleResult('update:pause', () => {
    updateService.pause();
    return null;
  }, String);

  handleResult('update:resume', async () => {
    await updateService.download(); // paused → download() 即继续
    return null;
  }, String);

  handleResult('update:cancel', () => {
    updateService.cancel();
    return null;
  }, String);

  handleResult('update:quitAndInstall', async () => {
    // 未核验通过时内部会先弹确认框（继续安装 / 取消并删除安装包）
    await updateService.quitAndInstall();
    return null;
  }, String);

  handleResult('update:getState', () => updateService.getState(), String);

  // 读取发布说明（release-notes.md 附件，原始 Markdown；GitHub 优先 + 加速源兜底）
  handleResult('update:getReleaseNotes', async (payload?: { tag?: string }) => {
    return await updateService.getReleaseNotes(payload?.tag);
  }, String);

  // 更新通道定义列表（woker/runner…，UI 动态渲染）
  handleResult('update:getChannels', () => updateService.getChannels(), String);

  // 切换更新通道（持久化并立即生效）
  handleResult('update:setChannel', (payload?: { channel?: string }) => {
    return updateService.setChannel(payload?.channel ?? '');
  }, String);

  // 更新来源偏好：account（Account 优先，失败回落 GitHub）/ github
  handleResult('update:getSourcePreference', () => updateService.getSourcePreference(), String);

  handleResult('update:setSourcePreference', (payload?: { preference?: string }) => {
    return updateService.setSourcePreference(payload?.preference ?? '');
  }, String);

  // 开发者工具：设置测试版本号（覆盖当前识别版本）
  handleResult('update:setTestVersion', (payload?: { version?: string }) => {
    return updateService.setTestVersion(payload?.version ?? '');
  }, String);

  // 开发者工具：版本比对（semver）
  handleResult('update:compareVersions', (payload?: { a?: string; b?: string }) => {
    return updateService.compareVersions(payload?.a ?? '', payload?.b ?? '');
  }, String);
}
