//  __         __     __   __     ______     __  __     ______        __   __     ______     ______
// /\ \       /\ \   /\ "-.\ \   /\  ___\   /\ \/ /    /\  ___\      /\ "-.\ \   /\  ___\   /\__  _\
// \ \ \____  \ \ \  \ \ \-.  \  \ \ \__ \  \ \  _"-.  \ \  __\      \ \ \-.  \  \ \  __\   \/_/\ \/
//  \ \_____\  \ \_\  \ \_\\"\_\  \ \_____\  \ \_\ \_\  \ \_____\     \ \_\\"\_\  \ \_____\    \ \_\
//   \/_____/   \/_/   \/_/ \/_/   \/_____/   \/_/\/_/   \/_____/      \/_/ \/_/   \/_____/     \/_/
//
// 所有权利归Lingke Network (china)所有 | dream_pep拥有其艺术改变权力
// 未经允许的情况下删除此版权头可能会受到民事指控
// 请勿在未经Lingke Network (china)允许的范围内修改代码并分发

import electron from 'electron';
import { CancelledError, type Task } from '@xmcl/task';
import { createXmclTask, stageFromPath, type TaskHooks } from '../core/task';
import { handleResult } from './ipc-result';

const { ipcMain } = electron;

// 运行中的任务映射：taskId → @xmcl/task 实例
const runningTasks = new Map<string, Task<unknown>>();

interface WinRef {
  mainWindow: electron.BrowserWindow | null;
}

// 向渲染进程广播任务事件（统一走 task:progress 通道）
function emit(win: WinRef, taskId: string, payload: Record<string, unknown>) {
  win.mainWindow?.webContents.send('task:progress', { taskId, ...payload });
}

/** 进度广播节流（毫秒）：下载时 onUpdate 每秒可达数百次，合并为每任务约 10 次/秒 */
const PROGRESS_THROTTLE_MS = 100;

/**
 * 单个任务的进度合并器。
 * - 进度事件只保留最新一条，距上次发送不足 100ms 时延后发送；
 * - 阶段（stage）变化时先送出上一阶段的最后一条，再立即发送新阶段，不会被合并掉；
 * - 其他事件（开始 / 日志 / 暂停 / 恢复 / 取消 / 完成 / 失败）发送前先冲刷待发进度，
 *   保证渲染端看到的事件顺序与原来一致，且最后一条进度一定送达。
 */
function createProgressEmitter(win: WinRef, taskId: string) {
  let pending: Record<string, unknown> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastSentAt = 0;
  let lastStage: unknown;

  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!pending) return;
    const payload = pending;
    pending = null;
    lastSentAt = Date.now();
    lastStage = payload.stage;
    emit(win, taskId, payload);
  };

  return {
    progress(payload: Record<string, unknown>) {
      const previousStage = pending ? pending.stage : lastStage;
      if (payload.stage !== previousStage) {
        // 阶段切换：先送出上一阶段的最后一条，再立即送出新阶段的第一条
        flush();
        pending = payload;
        flush();
        return;
      }
      pending = payload;
      const wait = PROGRESS_THROTTLE_MS - (Date.now() - lastSentAt);
      if (wait <= 0) {
        flush();
      } else if (!timer) {
        timer = setTimeout(flush, wait);
      }
    },
    event(payload: Record<string, unknown>) {
      flush();
      emit(win, taskId, payload);
    },
    /** 任务结束：冲刷并释放定时器 */
    dispose() {
      flush();
    },
  };
}

export function registerTaskHandlers(win: WinRef) {
  // 启动任务：创建 @xmcl/task 任务并通过 startAndWait 回调广播事件
  ipcMain.handle('task:start', async (_event, payload: {
    taskId: string;
    type: string;
    title: string;
    description?: string;
    executorName: string;
    params?: Record<string, unknown>;
  }) => {
    const events = createProgressEmitter(win, payload.taskId);
    // 任务钩子：日志广播到渲染进程
    const hooks: TaskHooks = {
      log: (level, message) => events.event({ event: 'task:log', level, message }),
    };

    // 从执行器注册表创建 @xmcl/task 任务
    const xmclTask = createXmclTask(payload.executorName, payload.params ?? {}, hooks);
    if (!xmclTask) {
      return { success: false, data: null, error: `未知执行器: ${payload.executorName}` };
    }

    runningTasks.set(payload.taskId, xmclTask);

    try {
      // 使用 @xmcl/task 的任务上下文回调驱动事件广播
      await xmclTask.startAndWait({
        onStart: (t) => events.event({ event: 'task:started', xmclPath: t.path }),
        onUpdate: (t) => events.progress({
          event: 'task:progress',
          current: t.progress,
          total: t.total,
          stage: stageFromPath(t.path),
          xmclPath: t.path,
        }),
        onPaused: () => events.event({ event: 'task:paused' }),
        onResumed: () => events.event({ event: 'task:resumed' }),
        onCancelled: () => events.event({ event: 'task:cancelled' }),
        onSucceed: () => events.event({ event: 'task:completed' }),
        onFailed: (t, error) => events.event({ event: 'task:failed', error: String(error) }),
      });
      events.dispose();
      runningTasks.delete(payload.taskId);
      return { success: true, data: null, error: null };
    } catch (e: unknown) {
      events.dispose();
      runningTasks.delete(payload.taskId);
      // 取消不是错误：状态已通过 task:cancelled 事件广播
      if (e instanceof CancelledError) {
        return { success: true, data: null, error: null };
      }
      return { success: false, data: null, error: e instanceof Error ? e.message : String(e) };
    }
  });

  // 取消任务：调用 @xmcl/task 的 cancel()，取消信号沿任务树向下传播
  handleResult('task:cancel', async (payload: { taskId: string }) => {
    const xmclTask = runningTasks.get(payload.taskId);
    if (xmclTask) {
      await xmclTask.cancel();
    }
    return null;
  }, String);

  // 暂停任务：@xmcl/task 原生 Paused 状态
  handleResult('task:pause', async (payload: { taskId: string }) => {
    const xmclTask = runningTasks.get(payload.taskId);
    if (xmclTask) {
      await xmclTask.pause();
    }
    return null;
  }, String);

  // 恢复任务：从 Paused 状态恢复
  handleResult('task:resume', async (payload: { taskId: string }) => {
    const xmclTask = runningTasks.get(payload.taskId);
    if (xmclTask) {
      await xmclTask.resume();
    }
    return null;
  }, String);
}
