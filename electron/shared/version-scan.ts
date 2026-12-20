// 主进程与渲染端共用的类型（纯类型，编译后不产生运行时代码）。
// 渲染端通过 `@shared/*` 别名以 `import type` 引用。

/** 扫描目录中已安装版本的信息 */
export interface ScannedVersion {
  id: string;
  type: string;
  releaseTime?: string;
  /** JAR 文件是否存在 */
  hasJar: boolean;
  /** JSON 文件是否存在 */
  hasJson: boolean;
  /** 检测到的 mod 加载器 */
  loaders: string[];
  /** 是否健康（JSON + JAR 都存在） */
  healthy: boolean;
}
