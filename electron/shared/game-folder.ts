// 主进程与渲染端共用的类型（纯类型，编译后不产生运行时代码）。
// 渲染端通过 `@shared/*` 别名以 `import type` 引用。

export type GameFolderKind = 'game-root' | 'versions-dir' | 'version-dir' | 'instance' | 'unknown';

export type LauncherKind = 'koring' | 'official' | 'pcl' | 'hmcl' | 'prism' | 'multimc' | 'unknown';

export interface VersionSummary {
  total: number;
  healthy: number;
  broken: number;
  loaders: Record<string, number>;
}

export interface GameFolderCandidate {
  path: string;
  label: string;
  launcher: LauncherKind;
  versionCount: number;
  healthyCount: number;
}

export interface DiscoveryResult {
  candidates: GameFolderCandidate[];
  scanned: number;
}
