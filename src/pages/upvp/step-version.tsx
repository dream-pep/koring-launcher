import { VersionStep } from "../oobe/step-version";

/** 第二步：版本展示（与 OOBE 版本页一致，纯展示版本卡片；检查在下一步） */
export function UpvpVersion() {
  return <VersionStep next="upvp/about-version" />;
}
