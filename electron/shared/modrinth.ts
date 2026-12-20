// 主进程与渲染端共用的类型（纯类型，编译后不产生运行时代码）。
// 渲染端通过 `@shared/*` 别名以 `import type` 引用。

/** Modrinth 搜索排序方式 */
export type ModSearchIndex = 'relevance' | 'downloads' | 'follows' | 'newest' | 'updated';

export interface ModVersionFile {
  filename: string;
  url: string;
  size: number;
  primary: boolean;
  hashes?: {
    sha1?: string;
    sha512?: string;
  };
}

export interface ModVersionDependency {
  versionId?: string | null;
  projectId?: string | null;
  dependencyType?: string;
}

export interface ModVersionResult {
  id: string;
  name: string;
  versionNumber: string;
  gameVersions: string[];
  loaders: string[];
  files: ModVersionFile[];
  dependencies?: ModVersionDependency[];
}
