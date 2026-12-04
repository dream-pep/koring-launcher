/**
 * KoringDevice 服务开关（主进程侧唯一读取点）。
 *
 * 语义（与 OOBE 提示文案保持一致）：
 * - enabled=true  ：启动/校验时查询 /device/status（含黑名单），并保留设备上报与心跳；
 * - enabled=false ：**不再请求 /device/status、不再校验黑名单**；但 /device/report、
 *                   /device/notifications 与 2 分钟心跳仍然保留。
 *
 * 默认开启；配置异常时按开启兜底，避免把用户锁在不可用状态。
 */
import { getConfig } from '../config';

/** 依赖 KoringDevice 服务但服务未开启时，对用户展示的统一提示 */
export const KORING_DEVICE_REQUIRED_MESSAGE =
  '该功能需要依赖 KoringDevice 服务，请打开后再试';

export function isKoringDeviceServiceEnabled(): boolean {
  try {
    return getConfig().koringDevice?.enabled !== false;
  } catch {
    return true;
  }
}
