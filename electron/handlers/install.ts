import electron from 'electron';
import { installMinecraft, installModLoader, getVersionList, getForgeVersions, getFabricVersions } from '../core/installer';
import { handleResult } from './ipc-result';

interface WinRef {
  mainWindow: electron.BrowserWindow | null;
}

export function registerInstallHandlers(win: WinRef) {
  handleResult('install:version-list', async (payload: { type?: string }) => {
    return await getVersionList(payload.type);
  }, String);

  handleResult('install:forge-version-list', async (payload: { mcVersion?: string }) => {
    return await getForgeVersions(payload.mcVersion);
  }, String);

  handleResult('install:fabric-version-list', async (payload: { mcVersion?: string }) => {
    return await getFabricVersions(payload.mcVersion);
  }, String);

  handleResult('install:minecraft', async (payload: {
    version: string;
    gamePath: string;
    javaPath?: string;
    downloadThreads?: number;
  }) => {
    const requestId = `install-mc-${Date.now()}`;

    installMinecraft(payload.version, payload.gamePath, payload.javaPath, payload.downloadThreads, {
      onProgress: (progress) => {
        win.mainWindow?.webContents.send('install:progress', { requestId, ...progress });
      },
    }).then((result) => {
      win.mainWindow?.webContents.send('install:complete', { requestId, ...result });
    }).catch((err) => {
      win.mainWindow?.webContents.send('install:error', { requestId, error: String(err) });
    });

    return { requestId };
  }, String);

  handleResult('install:mod-loader', async (payload: {
    mcVersion: string;
    gamePath: string;
    loaderType: string;
    loaderVersion?: string;
    javaPath?: string;
  }) => {
    const requestId = `install-loader-${Date.now()}`;

    installModLoader(payload.mcVersion, payload.gamePath, payload.loaderType as 'forge' | 'fabric' | 'quilt' | 'neoforge', payload.loaderVersion, payload.javaPath, {
      onProgress: (progress) => {
        win.mainWindow?.webContents.send('install:progress', { requestId, ...progress });
      },
    }).then((result) => {
      win.mainWindow?.webContents.send('install:complete', { requestId, ...result });
    }).catch((err) => {
      win.mainWindow?.webContents.send('install:error', { requestId, error: String(err) });
    });

    return { requestId };
  }, String);
}
