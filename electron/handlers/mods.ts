import { searchMods, getModDetail, getModVersions, getCategories, getGameVersions } from '../core/modrinth';
import { installContent } from '../core/content-install';
import { resolveInstanceDataDir } from '../core/instance';
import { handleResult } from './ipc-result';

export function registerModsHandlers() {
  handleResult('mods:search', async (payload: {
    query?: string;
    gameVersion?: string;
    loader?: string;
    category?: string;
    projectType?: string;
    limit?: number;
    offset?: number;
    source: string;
    /** 排序方式：relevance / downloads / follows / newest / updated */
    index?: string;
  }) => {
    return await searchMods(
      payload.query,
      payload.gameVersion,
      payload.loader,
      payload.category,
      payload.projectType,
      payload.limit,
      payload.offset,
      payload.source as 'modrinth' | 'curseforge',
      (payload.index ?? 'relevance') as
        | 'relevance'
        | 'downloads'
        | 'follows'
        | 'newest'
        | 'updated'
    );
  }, String);

  handleResult('mods:categories', async (payload: { projectType?: string }) => {
    return await getCategories(payload.projectType);
  }, String);

  handleResult('mods:game-versions', async () => {
    return await getGameVersions();
  }, String);

  handleResult('mods:detail', async (payload: { projectId: string; source: string }) => {
    return await getModDetail(
      payload.projectId,
      payload.source as 'modrinth' | 'curseforge'
    );
  }, String);

  handleResult('mods:versions', async (payload: {
    projectId: string;
    gameVersion?: string;
    loader?: string;
    source: string;
  }) => {
    return await getModVersions(
      payload.projectId,
      payload.gameVersion,
      payload.loader,
      payload.source as 'modrinth' | 'curseforge'
    );
  }, String);

  handleResult('mods:install', async (payload: {
    projectId: string;
    versionId?: string;
    gamePath: string;
    source: string;
    projectType?: 'mod' | 'resourcepack' | 'shader';
  }) => {
    return await installContent(
      payload.projectId,
      payload.versionId,
      // 全局版本隔离下 mods 目录不在实例目录里
      resolveInstanceDataDir(payload.gamePath),
      payload.projectType ?? 'mod',
      payload.source as 'modrinth' | 'curseforge'
    );
  }, String);
}
