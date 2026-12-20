// motion 的完整动画特性包（含 layout 动画所需的投影）。只通过 motion-features.ts 动态导入，
// 让这部分代码单独成块，不进入启动包。
export { domMax } from "motion/react";
