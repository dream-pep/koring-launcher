import { useEffect, useRef } from "react";

/**
 * 丝绸背景（原生 WebGL2 实现）。
 *
 * 原版基于 three.js + @react-three/fiber：一个铺满视口的平面 + ShaderMaterial，
 * 两个库合计约 900 kB 且启动即加载。这里只保留真正用到的部分：一个全屏四边形、
 * 完全相同的 GLSL 与 uniform（含默认值、uTime 的 0.1 倍时间缩放），因此画面一致：
 * - three 对 ShaderMaterial 不做色彩空间/色调映射转换（着色器里没有对应 include），输出即原始值；
 * - new Color(r, g, b) 在工作色彩空间下不做转换，uniform 就是 hex 归一化后的原值；
 * - dpr 固定为 1（与原 Canvas 的 dpr={[1, 1]} 一致），gl_FragCoord 与噪声取值相同；
 * - three 在 WebGL2 下把 ShaderMaterial 编译为 GLSL ES 3.00 + highp，这里同样如此。
 */

const hexToNormalizedRGB = (hex: string) => {
  hex = hex.replace("#", "");
  return [
    parseInt(hex.slice(0, 2), 16) / 255,
    parseInt(hex.slice(2, 4), 16) / 255,
    parseInt(hex.slice(4, 6), 16) / 255,
  ];
};

// 平面几何的 uv 在四个角上正好是 0/1，这里由裁剪空间坐标直接换算
const vertexShader = `#version 300 es
precision highp float;
in vec2 position;
out vec2 vUv;

void main() {
  vUv = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

// 与原版逐字相同的片元着色器主体（仅把 varying/gl_FragColor 换成 GLSL ES 3.00 写法）
const fragmentShader = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
out highp vec4 fragColor;

uniform float uTime;
uniform vec3  uColor;
uniform float uSpeed;
uniform float uScale;
uniform float uRotation;
uniform float uNoiseIntensity;

const float e = 2.71828182845904523536;

float noise(vec2 texCoord) {
  float G = e;
  vec2  r = (G * sin(G * texCoord));
  return fract(r.x * r.y * (1.0 + texCoord.x));
}

vec2 rotateUvs(vec2 uv, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  mat2  rot = mat2(c, -s, s, c);
  return rot * uv;
}

void main() {
  float rnd        = noise(gl_FragCoord.xy);
  vec2  uv         = rotateUvs(vUv * uScale, uRotation);
  vec2  tex        = uv * uScale;
  float tOffset    = uSpeed * uTime;

  tex.y += 0.03 * sin(8.0 * tex.x - tOffset);

  float pattern = 0.6 +
                  0.4 * sin(5.0 * (tex.x + tex.y +
                                   cos(3.0 * tex.x + 5.0 * tex.y) +
                                   0.02 * tOffset) +
                           sin(20.0 * (tex.x + tex.y - 0.1 * tOffset)));

  vec4 col = vec4(uColor, 1.0) * vec4(pattern) - rnd / 15.0 * uNoiseIntensity;
  col.a = 1.0;
  fragColor = col;
}
`;

/**
 * 帧率上限 30：uTime 每秒只推进 0.1（tOffset 每秒约 0.3），丝绸流动极慢，
 * 30 帧与 60 帧之间每帧颜色差不到 1/255（再经 60% 不透明度的柔光混合），肉眼无差别，
 * 但 GPU 绘制与合成次数减半。
 */
const FRAME_INTERVAL = 1000 / 30;
/** 静态帧抓取时机：第 2 / 8 / 30 帧依次尝试，拿到足够大的图就停 */
const SNAPSHOT_MARKS = [2, 8, 30];

interface SilkProps {
  speed?: number;
  scale?: number;
  color?: string;
  noiseIntensity?: number;
  rotation?: number;
  /** 画面稳定后回调一帧静态图；用于在 View Transition 快照里保留丝绸质感 */
  onSnapshot?: (dataUrl: string) => void;
}

type UniformName = "uTime" | "uColor" | "uSpeed" | "uScale" | "uRotation" | "uNoiseIntensity";

interface GlState {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  buffer: WebGLBuffer;
  vao: WebGLVertexArrayObject;
  loc: Record<UniformName, WebGLUniformLocation | null>;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    if (!gl.isContextLost()) console.error("[Silk] shader compile failed:", gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function setup(gl: WebGL2RenderingContext): GlState | null {
  const vs = compile(gl, gl.VERTEX_SHADER, vertexShader);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragmentShader);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.bindAttribLocation(program, 0, "position");
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) console.error("[Silk] program link failed:", gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }

  // 两个三角形组成的全屏四边形
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  if (!vao || !buffer) return null;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const u = (name: UniformName) => gl.getUniformLocation(program, name);
  return {
    gl,
    program,
    buffer,
    vao,
    loc: {
      uTime: u("uTime"),
      uColor: u("uColor"),
      uSpeed: u("uSpeed"),
      uScale: u("uScale"),
      uRotation: u("uRotation"),
      uNoiseIntensity: u("uNoiseIntensity"),
    },
  };
}

const Silk = ({
  speed = 5,
  scale = 1,
  color = "#7B7481",
  noiseIntensity = 1.5,
  rotation = 0,
  onSnapshot,
}: SilkProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;

  // 当前 uniform 值：渲染循环每帧读取。与原版一致，参数变化时 uTime 从 0 重新开始
  const paramsRef = useRef({ speed, scale, color, noiseIntensity, rotation, time: 0 });
  useEffect(() => {
    paramsRef.current = { speed, scale, color, noiseIntensity, rotation, time: 0 };
  }, [speed, scale, color, noiseIntensity, rotation]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let state: GlState | null = null;
    let raf = 0;
    let lastDraw = 0;
    let frameCount = 0;
    let attempts = 0;
    let captured = false;
    let onScreen = true;
    let disposed = false;

    const init = () => {
      const gl = canvas.getContext("webgl2", {
        alpha: true,
        antialias: false,
        premultipliedAlpha: true,
        depth: false,
        stencil: false,
        powerPreference: "high-performance",
      });
      if (!gl || gl.isContextLost()) return;
      state = setup(gl);
    };

    // 与原 Canvas 一致：dpr 固定为 1，缓冲区尺寸 = 布局尺寸向下取整
    const resize = () => {
      const w = Math.floor(canvas.clientWidth);
      const h = Math.floor(canvas.clientHeight);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
    };

    const draw = () => {
      if (!state || canvas.width === 0 || canvas.height === 0) return;
      const { gl, loc } = state;
      const p = paramsRef.current;
      const [r, g, b] = hexToNormalizedRGB(p.color);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(state.program);
      gl.bindVertexArray(state.vao);
      gl.uniform1f(loc.uTime, p.time);
      gl.uniform3f(loc.uColor, r, g, b);
      gl.uniform1f(loc.uSpeed, p.speed);
      gl.uniform1f(loc.uScale, p.scale);
      gl.uniform1f(loc.uRotation, p.rotation);
      gl.uniform1f(loc.uNoiseIntensity, p.noiseIntensity);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // 尽早抓一帧静态图：路由转场的快照在切换当帧就生成，越早拿到越能命中。
      // 在同一帧画完之后立即读取（缓冲区尚未被合成清空）。
      // JPEG 而非 PNG：丝绸是平滑渐变，画质无损感，但 base64 体积小一个数量级。
      frameCount += 1;
      if (
        !captured &&
        onSnapshotRef.current &&
        attempts < SNAPSHOT_MARKS.length &&
        frameCount >= SNAPSHOT_MARKS[attempts]
      ) {
        attempts += 1;
        try {
          const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
          if (dataUrl.length > 2000) {
            captured = true;
            onSnapshotRef.current(dataUrl);
          }
        } catch {
          // 拿不到像素（上下文丢失/隐私限制）就不提供静态帧，不影响正常渲染
        }
      }
    };

    // 窗口隐藏/最小化或画布不在视野内时停帧（无可见画面，零视觉影响）
    const shouldRun = () => !disposed && !document.hidden && onScreen && state !== null;

    const tick = (now: number) => {
      raf = 0;
      if (!shouldRun()) return;
      raf = requestAnimationFrame(tick);
      const elapsed = now - lastDraw;
      if (elapsed < FRAME_INTERVAL - 1) return;
      // 与原版相同的时间缩放：uTime 每秒推进 0.1
      paramsRef.current.time += 0.1 * (elapsed / 1000);
      lastDraw = now;
      draw();
    };

    const start = () => {
      if (raf || !shouldRun()) return;
      // 恢复时先立即画一帧，再从当前时刻继续计时（暂停期间不推进 uTime）
      lastDraw = performance.now();
      draw();
      raf = requestAnimationFrame(tick);
    };

    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };

    init();
    resize();

    const ro = new ResizeObserver(() => {
      resize();
      // 改尺寸会清空画布：立即重画，避免暂停状态下留下空白
      draw();
    });
    ro.observe(canvas);

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver((entries) => {
        for (const en of entries) onScreen = en.isIntersecting;
        if (onScreen) start();
        else stop();
      });
      io.observe(canvas);
    }

    const onVisibilityChange = () => {
      if (document.hidden) stop();
      else start();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    // 上下文丢失：阻止默认行为以便浏览器恢复；恢复后重建着色器与缓冲继续绘制
    const onContextLost = (e: Event) => {
      e.preventDefault();
      stop();
      state = null;
    };
    const onContextRestored = () => {
      init();
      start();
    };
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    start();

    return () => {
      disposed = true;
      stop();
      ro.disconnect();
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      const s = state as GlState | null;
      state = null;
      if (!s) return;
      // 卸载时主动释放资源并丢弃 WebGL 上下文：卡片会随路由反复挂载/卸载，
      // 只等浏览器自己回收时，GPU 进程里常会残留一批上下文（每个都占显存/内存）。
      try {
        s.gl.deleteBuffer(s.buffer);
        s.gl.deleteVertexArray(s.vao);
        s.gl.deleteProgram(s.program);
      } catch {
        // 上下文已丢失/已释放时忽略
      }
      // 延后一拍且只在画布真正离开文档时才丢弃：同一画布再次挂载（开发模式 StrictMode
      // 的二次执行）拿到的是同一个上下文，提前丢弃会让它再也画不出来。
      setTimeout(() => {
        if (canvas.isConnected) return;
        try {
          s.gl.getExtension("WEBGL_lose_context")?.loseContext();
        } catch {
          // 上下文已丢失/已释放时忽略
        }
      }, 0);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        display: "block",
        pointerEvents: "none",
      }}
    />
  );
};

export default Silk;
