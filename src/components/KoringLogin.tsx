import { useState, useEffect, useRef, useCallback } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  requestDeviceCode,
  pollForToken,
  type KoringUser,
} from "@/api/koring-auth";
import { useKoringAuthStore } from "@/stores/koringAuthStore";
import { useKoringDeviceEnabled } from "@/lib/koring-device";
import { KoringDeviceRequired } from "@/components/KoringDeviceRequired";
import { Loader2, CheckCircle2, Copy, ExternalLink } from "lucide-react";

type Step = "loading" | "scan" | "polling" | "success" | "error";

interface KoringLoginProps {
  onLoginSuccess?: (user: KoringUser) => void;
}

export function KoringLogin({ onLoginSuccess }: KoringLoginProps) {
  const [step, setStep] = useState<Step>("loading");
  const [userCode, setUserCode] = useState("");
  const [verifyUri, setVerifyUri] = useState("");
  const [verifyUriComplete, setVerifyUriComplete] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 每次开始 / 取消登录流程都会加一；异步回调发现编号变了就作废，不再改界面 */
  const sessionRef = useRef(0);
  /** 已自动打开过的授权链接，避免重复拉起浏览器（StrictMode 双挂载 / 重复渲染） */
  const autoOpenedRef = useRef("");
  const setUser = useKoringAuthStore((s) => s.setUser);
  const deviceEnabled = useKoringDeviceEnabled();

  /**
   * 进入登录页 / 重新获取设备码后，直接打开浏览器授权页
   * （形如 `https://account.koring.space/device?code=1234-1234`，带上用户码省一次手输）。
   */
  const autoOpenVerify = useCallback((url: string) => {
    if (!url || autoOpenedRef.current === url) return;
    autoOpenedRef.current = url;
    window.electronAPI?.openExternal(url);
  }, []);

  /** 停止轮询并作废进行中的请求（卸载、重试时调用） */
  const cleanup = useCallback(() => {
    sessionRef.current += 1;
    if (pollRef.current) {
      clearTimeout(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => cleanup, [cleanup]);

  /**
   * 串行轮询：上一次请求返回后才排下一次，慢网络下不会叠请求；
   * 服务端回 slow_down 时按 RFC 8628 把间隔加 5 秒。
   */
  const startPolling = (deviceCode: string, expires: number, interval: number | undefined, session: number) => {
    setStep("polling");
    const deadline = Date.now() + expires * 1000;
    let delay = Math.max(5, interval ?? 5) * 1000;
    const tick = async () => {
      pollRef.current = null;
      if (session !== sessionRef.current) return;
      if (Date.now() > deadline) {
        setError("二维码已过期，请重新获取");
        setStep("error");
        return;
      }
      try {
        const result = await pollForToken(deviceCode);
        if (session !== sessionRef.current) return;
        setUser(result.user);
        setStep("success");
        onLoginSuccess?.(result.user);
        return;
      } catch (e: any) {
        if (session !== sessionRef.current) return;
        if (e.message === "slow_down") {
          delay += 5000;
        } else if (e.message !== "authorization_pending") {
          setError(e.message || "验证失败");
          setStep("error");
          return;
        }
      }
      pollRef.current = setTimeout(tick, delay);
    };
    pollRef.current = setTimeout(tick, delay);
  };

  /** 申请设备码并开始轮询；会先取消上一轮（重试、重新挂载都走这里） */
  const begin = async () => {
    cleanup();
    const session = sessionRef.current;
    setStep("loading");
    setError("");
    try {
      const res = await requestDeviceCode();
      if (session !== sessionRef.current) return;
      setUserCode(res.user_code);
      setVerifyUri(res.verification_uri);
      setVerifyUriComplete(res.verification_uri_complete);
      setStep("scan");
      autoOpenVerify(res.verification_uri_complete || res.verification_uri);
      startPolling(res.device_code, res.expires_in, res.interval, session);
    } catch (e: any) {
      if (session !== sessionRef.current) return;
      setError(e.message || "请求设备码失败");
      setStep("error");
    }
  };

  // Auto-start on mount（设备服务关闭时不请求设备码、不轮询）
  useEffect(() => {
    if (!deviceEnabled) return;
    void begin();
    return cleanup;
  }, [deviceEnabled]);

  const retry = () => {
    void begin();
  };

  const copyCode = () => {
    navigator.clipboard.writeText(userCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const openVerify = () => {
    window.electronAPI?.openExternal(verifyUriComplete || verifyUri);
  };

  if (!deviceEnabled) {
    return <KoringDeviceRequired />;
  }

  if (step === "loading") {
    return (
      <div className="flex flex-col items-center gap-3 py-6">
        <Loader2 className="w-6 h-6 animate-spin text-foreground/40" />
        <span className="text-sm text-muted-foreground">正在获取设备码...</span>
      </div>
    );
  }

  if (step === "error") {
    return (
      <div className="flex flex-col items-center gap-3 py-4">
        <p className="text-sm text-red-500">{error}</p>
        <button
          onClick={retry}
          className="px-4 py-1.5 rounded-md text-[13px] font-medium bg-foreground/[0.06] hover:bg-foreground/[0.12] text-foreground/60 hover:text-foreground transition-colors"
        >
          重试
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-4">
      {/* QR Code */}
      <div className="p-3 bg-white rounded-xl">
        <QRCodeSVG value={verifyUriComplete} size={160} level="M" />
      </div>

      {/* 提示文字 */}
      <p className="text-sm text-muted-foreground text-center leading-relaxed">
        已自动在浏览器中打开授权页面
        <br />
        也可以扫描二维码，或点下方链接手动打开
      </p>

      {/* 验证链接 */}
      <button
        onClick={openVerify}
        className="inline-flex items-center gap-1.5 text-[13px] text-primary hover:underline"
      >
        {verifyUriComplete || verifyUri}
        <ExternalLink className="w-3 h-3" />
      </button>

      {/* 用户码 */}
      <div className="flex items-center gap-2">
        <span className="text-2xl font-mono font-bold tracking-[0.3em] text-foreground">
          {userCode}
        </span>
        <button
          onClick={copyCode}
          className="p-1.5 rounded-md hover:bg-foreground/[0.06] transition-colors"
          title="复制验证码"
        >
          {copied ? (
            <CheckCircle2 className="w-4 h-4 text-green-500" />
          ) : (
            <Copy className="w-4 h-4 text-foreground/40" />
          )}
        </button>
      </div>

      {/* 轮询状态 */}
      {step === "polling" && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="w-3 h-3 animate-spin" />
          等待验证中...
        </div>
      )}

      {step === "success" && (
        <div className="flex items-center gap-2 text-sm text-green-600 dark:text-green-400">
          <CheckCircle2 className="w-4 h-4" />
          登录成功
        </div>
      )}
    </div>
  );
}
