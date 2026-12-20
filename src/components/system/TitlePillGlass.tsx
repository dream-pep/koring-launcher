import { GlassContent, GlassScene, GlassSurface } from "@glass-sdk/liquid-glass";

/**
 * 顶栏胶囊指示条的液态玻璃层（GlassScene/GlassSurface 负责折射与边缘光学；
 * GlassContent 不再铺任何底色，透出标题栏/壁纸）。
 *
 * 单独成块、由 TitleBar 按需加载：玻璃层平时完全透明（只在按住/拖动时淡入），
 * 没必要在启动时就加载 SDK、创建 WebGPU 设备与 worker。
 */
export default function TitlePillGlass({ isDark }: { isDark: boolean }) {
  return (
    <GlassScene
      material="clear"
      appearance={isDark ? "dark" : "light"}
      style={{ position: "absolute", inset: 0 }}
    >
      <GlassContent />
      <GlassSurface
        material="clear"
        appearance={isDark ? "dark" : "light"}
        radius="capsule"
        interactive={false}
        refraction={12}
        style={{ position: "absolute", inset: 0 }}
      />
    </GlassScene>
  );
}
