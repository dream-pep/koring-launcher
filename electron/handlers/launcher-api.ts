/**
 * Koring Account 启动器 API 的 IPC handler。
 *
 * 渲染端只通过这些通道消费结果，API KEY 与网络请求全部留在主进程
 * （打包后渲染进程 origin 为 file://，直连会被 CORS 拦截）。
 */
import electron from 'electron';
import {
  accountNotifications,
  apiBase,
  deviceCheck,
  deviceNotifications,
  deviceReport,
  deviceStatus,
  heartbeatInfo,
  startupCheck,
  versionPolicy,
} from '../core/launcher-api';
import { getSmbiosUuid } from '../core/device-id';
import { createLogger } from '../core/logger';
import { errorText, handleResult } from './ipc-result';

const { app } = electron;

const log = createLogger('launcher-api');

/** 错误文本同时记一条 warn，渲染端拿到的 error 与原来一致（取 message） */
function failText(e: unknown): string {
  const message = errorText(e);
  log.warn(`[launcher-api] handler 失败：${message}`);
  return message;
}

export function registerLauncherApiHandlers() {
  /**
   * 环境信息（不发起网络请求）：
   * enforced=false 表示开发模式（未打包）——校验服务不可用时允许在 UI 上跳过，
   * 避免后端异常把开发环境锁死在 OOBE（打包产物恒为 true，只有重试）。
   */
  handleResult('launcher-api:env-info', () => ({ enforced: app.isPackaged, api_base: apiBase() }), failText);

  /** 设备校验（未登记则上报一次；verifyStatus=false 时跳过 /device/status，只上报+通知） */
  handleResult('launcher-api:device-check', (payload?: { verifyStatus?: boolean }) =>
    deviceCheck({ verifyStatus: payload?.verifyStatus }), failText);

  /** 版本策略查询（默认当前程序版本） */
  handleResult('launcher-api:version-policy', (payload?: { version?: string }) =>
    versionPolicy(payload?.version), failText);

  /** 启动检查（设备 + 版本，用于启动通知与激活门禁） */
  handleResult('launcher-api:startup-check', (payload?: { force?: boolean; verifyStatus?: boolean }) =>
    startupCheck(payload?.force === true, payload?.verifyStatus), failText);

  /** 本机设备标识（调试/展示用；uuid 与服务端规范化前的原值） */
  handleResult('launcher-api:device-uuid', () => getSmbiosUuid(), failText);

  /** 原始设备状态查询（调试用，不做上报） */
  handleResult('launcher-api:device-status', async () => deviceStatus((await getSmbiosUuid()).uuid), failText);

  /** 强制上报一次设备信息（调试用） */
  handleResult('launcher-api:device-report', async () => deviceReport((await getSmbiosUuid()).uuid), failText);

  /** 设备维度通知（调试用） */
  handleResult('launcher-api:device-notifications', async () =>
    deviceNotifications((await getSmbiosUuid()).uuid), failText);

  /** 当前登录账号的通知箱（通知 v2 的 account 类别） */
  handleResult('launcher-api:account-notifications', (payload?: { limit?: number }) =>
    accountNotifications(Math.max(1, Math.min(200, Number(payload?.limit) || 50))), failText);

  /** 设备心跳运行信息（每 2 分钟一次 POST /device/report） */
  handleResult('launcher-api:heartbeat-info', () => heartbeatInfo(), failText);
}
