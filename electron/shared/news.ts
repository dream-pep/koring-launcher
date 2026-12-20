// 主进程与渲染端共用的类型（纯类型，编译后不产生运行时代码）。
// 渲染端通过 `@shared/*` 别名以 `import type` 引用。

/** 单条资讯（已归一化，供渲染端直接展示） */
export interface NewsEntry {
  /** 官方内容 id（sha256） */
  id: string;
  title: string;
  /** 纯文本摘要（已压缩空白） */
  summary: string;
  /** 归属分类，如 "Minecraft for Windows" / "Minecraft: Java Edition" */
  category: string;
  /** 归属平台：Java / Bedrock / Dungeons / DungeonsII / Legends / News page */
  newsType: string[];
  /** 发布日期 YYYY-MM-DD */
  date: string;
  /** 官方标签（可能为 null），如 "news" / "New" / "Java Realms" */
  tag: string | null;
  /** 资讯页卡片图（772x350）绝对地址 */
  imageUrl: string | null;
  /** 首页大图（700x466）绝对地址 */
  heroImageUrl: string | null;
  /** 「阅读全文」外链（minecraft.net） */
  readMoreLink: string | null;
  /** 官方是否要求卡片描边 */
  cardBorder: boolean;
}

export interface NewsListResult {
  entries: NewsEntry[];
  /** 过滤前的总条数 */
  total: number;
  /** 数据抓取时间戳（ms） */
  fetchedAt: number;
  /** 本次结果是否来自缓存 */
  cached: boolean;
}
