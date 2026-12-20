// 主进程与渲染端共用的类型（纯类型，编译后不产生运行时代码）。
// 渲染端通过 `@shared/*` 别名以 `import type` 引用。

export interface AuthData {
  username: string;
  uuid: string;
  accessToken: string;
  refreshToken: string;
  xboxProfile: string;
}

// 账号类型：offline 离线 / microsoft 微软 / littleskin 皮肤站
export type AccountType = 'offline' | 'microsoft' | 'littleskin';

// 单个游戏账号
export interface AuthAccount {
  /** 唯一标识（crypto.randomUUID） */
  id: string;
  type: AccountType;
  /** 游戏内昵称 */
  username: string;
  /** 带横线的 36 位 UUID */
  uuid: string;
  /** 访问令牌（LittleSkin / 微软） */
  accessToken?: string;
  /** 刷新令牌（微软 / Koring） */
  refreshToken?: string;
  /** LittleSkin Yggdrasil clientToken */
  clientToken?: string;
  /** 微软 Xbox 档案（JSON 字符串） */
  xboxProfile?: string;
  /** 头像地址（可空，前端有兜底） */
  avatarUrl?: string;
  addedAt: number;
  lastLoginAt: number;
}

// 多账号注册表（游戏账号独立文件，避免与 Koring 启动器账号文件争用）
export interface AuthStore {
  version: 2;
  activeAccountId: string | null;
  accounts: AuthAccount[];
}
