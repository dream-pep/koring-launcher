import electron from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { finished } from 'node:stream/promises';

import {
  getModVersions,
  type ContentProjectType,
  type ModVersionFile,
  type ModVersionResult,
} from './modrinth';
import { withWriteLimit } from './write-limiter';

const { net } = electron;
const MODRINTH_API = 'https://api.modrinth.com/v2';

const CONTENT_FOLDERS: Record<'mod' | 'resourcepack' | 'shader', string> = {
  mod: 'mods',
  resourcepack: 'resourcepacks',
  shader: 'shaderpacks',
};

export interface ContentInstallOptions {
  signal?: AbortSignal;
  onProgress?: (current: number, total: number) => void;
}

export interface ContentInstallResult {
  projectId: string;
  versionId: string;
  filename: string;
  path: string;
  projectType: ContentProjectType;
  installedDependencies: number;
}

function abortError(): Error {
  const error = new Error('已取消');
  error.name = 'AbortError';
  return error;
}

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

async function hashFile(filePath: string, algorithm: 'sha1' | 'sha512'): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash(algorithm);
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export async function fileMatches(filePath: string, file: ModVersionFile): Promise<boolean> {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (file.size > 0 && stat.size !== file.size) return false;
    if (file.hashes?.sha512) {
      return (await hashFile(filePath, 'sha512')).toLowerCase() === file.hashes.sha512.toLowerCase();
    }
    if (file.hashes?.sha1) {
      return (await hashFile(filePath, 'sha1')).toLowerCase() === file.hashes.sha1.toLowerCase();
    }
    return file.size > 0 ? stat.size === file.size : true;
  } catch {
    return false;
  }
}

async function verifyDownloadedFile(filePath: string, file: ModVersionFile): Promise<void> {
  const stat = fs.statSync(filePath);
  if (file.size > 0 && stat.size !== file.size) {
    throw new Error('文件大小校验失败，请重试');
  }
  if (file.hashes?.sha512) {
    const actual = await hashFile(filePath, 'sha512');
    if (actual.toLowerCase() !== file.hashes.sha512.toLowerCase()) {
      throw new Error('文件校验失败，请重试');
    }
  }
  if (file.hashes?.sha1) {
    const actual = await hashFile(filePath, 'sha1');
    if (actual.toLowerCase() !== file.hashes.sha1.toLowerCase()) {
      throw new Error('文件校验失败，请重试');
    }
  }
}

async function downloadFile(
  url: string,
  destDir: string,
  filename: string,
  file: ModVersionFile,
  signal?: AbortSignal
): Promise<void> {
  checkAborted(signal);
  fs.mkdirSync(destDir, { recursive: true });
  const targetPath = path.join(destDir, filename);
  const tempPath = path.join(destDir, `.${filename}.${randomUUID()}.part`);
  const response = await net.fetch(url, { signal });
  if (!response.ok) throw new Error(`下载失败（HTTP ${response.status}），请稍后重试`);

  const expectedTotal = Number(response.headers.get('content-length')) || file.size || 0;
  const output = fs.createWriteStream(tempPath, { flags: 'wx' });
  const outputError = new Promise<never>((_resolve, reject) => {
    output.once('error', reject);
  });
  void outputError.catch(() => {});

  const writeChunk = (chunk: Buffer) =>
    Promise.race([
      new Promise<void>((resolve, reject) => {
        output.write(chunk, (error) => (error ? reject(error) : resolve()));
      }),
      outputError,
    ]);

  try {
    let downloaded = 0;
    if (response.body) {
      const reader = response.body.getReader();
      try {
        while (true) {
          checkAborted(signal);
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = Buffer.from(value);
          await writeChunk(chunk);
          downloaded += chunk.length;
        }
      } finally {
        reader.releaseLock();
      }
    } else {
      const chunk = Buffer.from(await response.arrayBuffer());
      await writeChunk(chunk);
      downloaded = chunk.length;
    }

    checkAborted(signal);
    const outputFinished = finished(output);
    output.end();
    await Promise.race([outputFinished, outputError]);

    if (expectedTotal > 0 && downloaded !== expectedTotal) {
      throw new Error('文件大小校验失败，请重试');
    }
    await verifyDownloadedFile(tempPath, file);
    fs.renameSync(tempPath, targetPath);
  } catch (error) {
    output.destroy();
    fs.rmSync(tempPath, { force: true });
    throw error;
  }
}

export async function downloadFileWithRetry(
  url: string,
  destDir: string,
  filename: string,
  file: ModVersionFile,
  signal?: AbortSignal
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await withWriteLimit(() => downloadFile(url, destDir, filename, file, signal));
      return;
    } catch (error) {
      if (signal?.aborted) throw error;
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('下载失败，请稍后重试');
}

function mapRawVersion(v: {
  id: string;
  name?: string;
  version_number?: string;
  game_versions?: string[];
  loaders?: string[];
  files?: Array<{
    filename: string;
    url: string;
    size: number;
    primary: boolean;
    hashes?: { sha1?: string; sha512?: string };
  }>;
  dependencies?: Array<{
    version_id?: string | null;
    project_id?: string | null;
    dependency_type?: string;
  }>;
}): ModVersionResult {
  return {
    id: v.id,
    name: v.name ?? v.version_number ?? v.id,
    versionNumber: v.version_number ?? v.id,
    gameVersions: v.game_versions ?? [],
    loaders: v.loaders ?? [],
    files: (v.files ?? []).map((f) => ({
      filename: f.filename,
      url: f.url,
      size: f.size,
      primary: f.primary,
      hashes: f.hashes,
    })),
    dependencies: (v.dependencies ?? []).map((d) => ({
      versionId: d.version_id,
      projectId: d.project_id,
      dependencyType: d.dependency_type,
    })),
  };
}

async function fetchVersionById(versionId: string): Promise<ModVersionResult> {
  const response = await net.fetch(`${MODRINTH_API}/version/${encodeURIComponent(versionId)}`);
  if (!response.ok) throw new Error('无法获取资源版本信息，请稍后重试');
  return mapRawVersion((await response.json()) as Parameters<typeof mapRawVersion>[0]);
}

async function fetchVersionForProject(
  projectId: string,
  gameVersions: string[],
  loaders: string[]
): Promise<ModVersionResult | null> {
  const params = new URLSearchParams();
  if (gameVersions.length > 0) params.set('game_versions', JSON.stringify(gameVersions));
  const usableLoaders = loaders.filter((loader) => loader !== 'minecraft');
  if (usableLoaders.length > 0) params.set('loaders', JSON.stringify(usableLoaders));
  const response = await net.fetch(
    `${MODRINTH_API}/project/${encodeURIComponent(projectId)}/version?${params.toString()}`
  );
  if (!response.ok) return null;
  const data = (await response.json()) as Array<Parameters<typeof mapRawVersion>[0]>;
  return data.length > 0 ? mapRawVersion(data[0]) : null;
}

async function collectDownloadPlan(
  root: ModVersionResult,
  signal?: AbortSignal
): Promise<Array<{ version: ModVersionResult; file: ModVersionFile }>> {
  const entries: Array<{ version: ModVersionResult; file: ModVersionFile }> = [];
  const visited = new Set<string>();

  const visit = async (version: ModVersionResult): Promise<void> => {
    checkAborted(signal);
    if (visited.has(version.id)) return;
    visited.add(version.id);
    const file = version.files.find((item) => item.primary) ?? version.files[0];
    if (!file) return;
    entries.push({ version, file });

    for (const dependency of version.dependencies ?? []) {
      if (dependency.dependencyType !== 'required') continue;
      let dependencyVersion: ModVersionResult | null = null;
      if (dependency.versionId) {
        dependencyVersion = await fetchVersionById(dependency.versionId);
      } else if (dependency.projectId) {
        dependencyVersion = await fetchVersionForProject(
          dependency.projectId,
          version.gameVersions,
          version.loaders
        );
      }
      if (dependencyVersion) await visit(dependencyVersion);
    }
  };

  await visit(root);
  return entries;
}

function assertSafeFilename(filename: string): void {
  if (!filename || path.basename(filename) !== filename || filename === '.' || filename === '..') {
    throw new Error('资源文件名无效');
  }
}

/**
 * 下载并安装一个资源版本（模组 / 资源包 / 光影）。
 * 必需依赖会在同一任务中一并安装。
 */
export async function installContent(
  projectId: string,
  versionId: string | undefined,
  dataDir: string,
  projectType: ContentProjectType,
  source: 'modrinth' | 'curseforge' = 'modrinth',
  options: ContentInstallOptions = {}
): Promise<ContentInstallResult> {
  if (projectType === 'modpack') {
    throw new Error('整合包需要创建实例后安装');
  }
  if (source !== 'modrinth') throw new Error('当前仅支持 Modrinth 资源');
  const folder = CONTENT_FOLDERS[projectType];
  if (!folder) throw new Error('不支持的资源类型');

  const versions = await getModVersions(projectId, undefined, undefined, source);
  const root = versionId ? versions.find((v) => v.id === versionId) : versions[0];
  if (!root) throw new Error('未找到可用的资源版本');

  const plan = await collectDownloadPlan(root, options.signal);
  if (plan.length === 0) throw new Error('该版本没有可下载的文件');

  let total = 0;
  for (const entry of plan) total += entry.file.size;
  options.onProgress?.(0, total);

  let current = 0;
  let rootPath = '';
  const destDir = path.join(dataDir, folder);

  for (const entry of plan) {
    checkAborted(options.signal);
    assertSafeFilename(entry.file.filename);
    const targetPath = path.join(destDir, entry.file.filename);

    if (await fileMatches(targetPath, entry.file)) {
      if (entry.version.id === root.id) rootPath = targetPath;
    } else {
      await downloadFileWithRetry(entry.file.url, destDir, entry.file.filename, entry.file, options.signal);
      if (entry.version.id === root.id) rootPath = targetPath;
    }

    current += entry.file.size;
    options.onProgress?.(current, total);
  }

  return {
    projectId,
    versionId: root.id,
    filename: plan[0]?.file.filename ?? '',
    path: rootPath || path.join(destDir, plan[0]?.file.filename ?? ''),
    projectType,
    installedDependencies: Math.max(0, plan.length - 1),
  };
}

export async function installMod(
  projectId: string,
  versionId: string | undefined,
  gamePath: string,
  source: 'modrinth' | 'curseforge' = 'modrinth',
  options: ContentInstallOptions = {}
): Promise<ContentInstallResult> {
  return installContent(projectId, versionId, gamePath, 'mod', source, options);
}
