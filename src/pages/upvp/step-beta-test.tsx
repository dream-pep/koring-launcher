import { BetaTestStep } from "../oobe/step-beta-test";

/** 第三步：Beta 测试协议（仅测试版更新需要同意；框架与 OOBE 一致） */
export function UpvpBetaTest() {
  return <BetaTestStep next="upvp/finish" />;
}
