import type { FeatureBundle } from "motion/react";

/**
 * motion 动画特性的按需加载（配合 <LazyMotion> + m 组件）。
 *
 * 用到 motion 的组件（通知中心 TaskPanel、OOBE/UPVP 结束页的 hello 动画）都不在首屏出现：
 * 根布局用 <LazyMotion features={loadMotionFeatures}> 在首次渲染后异步加载特性包，
 * 等这些组件真正出现时早已加载完毕，动画行为与直接使用 motion 组件一致。
 */

let loaded: FeatureBundle | null = null;
let pending: Promise<FeatureBundle> | null = null;

export function loadMotionFeatures(): Promise<FeatureBundle> {
  pending ??= import("./motion-dom-max").then((mod) => (loaded = mod.domMax));
  return pending;
}

/** 已加载则同步返回特性包（LazyMotion 当帧即可动画），否则返回异步加载函数 */
export function motionFeatures(): FeatureBundle | (() => Promise<FeatureBundle>) {
  return loaded ?? loadMotionFeatures;
}
