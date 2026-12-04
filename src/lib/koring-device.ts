import { useConfigStore } from "@/stores/configStore";

/**
 * KoringDevice 服务开关（渲染端常量与选择器）。
 *
 * 与主进程 electron/core/koring-device.ts 的消息保持完全一致：
 * - 关闭后不再请求 /device/status、不再校验黑名单；
 * - /device/report、/device/notifications 与 2 分钟心跳仍然保留。
 */
export const KORING_DEVICE_REQUIRED_MESSAGE =
  "该功能需要依赖 KoringDevice 服务，请打开后再试";

/** OOBE「是否开启 KoringDevice 服务」步骤的小字说明（用户指定原文） */
export const KORING_DEVICE_NOTICE =
  "KoringDevice 服务不开启的情况下，Koring Launcher 仍然会向 KoringDevice 提交设备信息用于上报错误日志，Koring Team 不会将数据提供给第三方。";

/** OOBE「是否开启 KoringDevice 服务」步骤的功能说明（用户指定原文） */
export const KORING_DEVICE_BENEFIT =
  "开启 KoringDevice 将可以使用 Koring Link 联机服务与 Koring Account。";

/** 当前是否启用 KoringDevice 服务（配置缺失时按开启兜底） */
export function useKoringDeviceEnabled(): boolean {
  return useConfigStore((s) => s.config.koringDevice?.enabled !== false);
}
