import { listNews, getNewsTypes } from '../core/news';
import { handleResult } from './ipc-result';

export function registerNewsHandlers() {
  handleResult('news:list', async (payload?: {
    /** 精确匹配分类，"Minecraft: Java Edition" 等 */
    category?: string;
    /** 平台筛选：Java / Bedrock / Dungeons / DungeonsII / Legends */
    newsType?: string;
    /** 标题 + 摘要关键字（不区分大小写） */
    search?: string;
    limit?: number;
    offset?: number;
    /** true = 跳过 10 分钟缓存强制刷新 */
    refresh?: boolean;
  }) => {
    return await listNews(
      {
        category: payload?.category,
        newsType: payload?.newsType,
        search: payload?.search,
        limit: payload?.limit,
        offset: payload?.offset,
      },
      Boolean(payload?.refresh)
    );
  });

  handleResult('news:types', async (payload?: { refresh?: boolean }) => {
    return await getNewsTypes(Boolean(payload?.refresh));
  });
}
