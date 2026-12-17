import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Deck, Slide } from "../lib/model";
import { themeOf } from "../lib/model";
import { drawSlide, orderedAnimated } from "../lib/render";
import type { PresenterPayload } from "../lib/presenter";

type Props = { deck: Deck; start: number; presenterLabel: string | null; rehearse?: boolean; onClose: () => void; onShowPresenter: () => void };

function visibleElements(slide: Slide, step: number) {
  const rank = new Map(orderedAnimated(slide).map((element, index) => [element.id, index + 1]));
  return slide.elements.filter((element) => {
    if (!element.animation) return true;
    return (rank.get(element.id) ?? 0) <= step;
  });
}

function animatedCount(slide: Slide): number {
  return slide.elements.filter((element) => element.animation).length;
}

/** 放映里的视频层：带一个大播放键，点一下就播，播起来按钮自己消失。 */
function VideoLayer({ src, poster, style, autoplay = false }: { src: string; poster?: string; style: CSSProperties; autoplay?: boolean }) {
  const [playing, setPlaying] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!autoplay) return;
    const video = ref.current;
    if (!video) return;
    video.play().catch(() => undefined);
  }, [autoplay, src]);
  return (
    <div className="present-video-wrap" style={style} onClick={(event) => event.stopPropagation()}>
      <video
        ref={ref}
        className="present-video"
        src={src}
        poster={poster}
        controls
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      {!playing && (
        <button
          className="present-video-play"
          title="播放"
          onClick={() => {
            const video = ref.current;
            if (!video) return;
            video.play().catch(() => undefined);
          }}
        >
          ▶
        </button>
      )}
    </div>
  );
}

export function Present({ deck, start, presenterLabel, rehearse = false, onClose, onShowPresenter }: Props) {
  const [index, setIndex] = useState(start);
  const [step, setStep] = useState(animatedCount(deck.slides[start]) ? 0 : 0);
  const [phase, setPhase] = useState<"run" | "black" | "white">("run");
  const [now, setNow] = useState(Date.now());
  const [anim, setAnim] = useState<{ id: string; progress: number } | null>(null);
  const [laser, setLaser] = useState(false);
  const [dot, setDot] = useState<{ x: number; y: number } | null>(null);
  const [paused, setPaused] = useState(false);
  const [cursorHidden, setCursorHidden] = useState(false);
  const [barColor, setBarColor] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const backdropRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [canvasBox, setCanvasBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [fitMode, setFitMode] = useState<"cover" | "contain" | "stretch">(() =>
    (typeof localStorage !== "undefined" && ["cover","stretch"].includes(localStorage.getItem("lanterna.presentFit") || "") ? (localStorage.getItem("lanterna.presentFit") as "cover" | "stretch") : "contain"),
  );
  const stepRef = useRef(0);
  const indexRef = useRef(start);
  const pausedRef = useRef(false);
  const slideMsRef = useRef<number[]>(deck.slides.map(() => 0));
  const lastRef = useRef(Date.now());
  const totalMs = () => slideMsRef.current.reduce((sum, ms) => sum + ms, 0);
  const slide = deck.slides[index];
  const theme = themeOf(deck);

  useEffect(() => { indexRef.current = index; }, [index]);

  // 鼠标停 2.5 秒就把箭头藏起来，一动就回来（否则点视频控件时看不到光标）
  useEffect(() => {
    let timer = 0;
    const wake = () => {
      setCursorHidden(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setCursorHidden(true), 2500);
    };
    window.addEventListener("mousemove", wake);
    wake();
    return () => { window.removeEventListener("mousemove", wake); window.clearTimeout(timer); };
  }, []);

  // 放映要占满真块屏：先把窗口切全屏（WebView 自带的 requestFullscreen 在 WebView2 里经常被拒），退出时还原
  useEffect(() => {
    let restore = false;
    const win = getCurrentWindow();
    win.isFullscreen().then((on) => {
      restore = !on;
      return win.setFullscreen(true);
    }).catch(() => {
      document.documentElement.requestFullscreen?.().catch(() => undefined);
    });
    return () => {
      if (restore) void win.setFullscreen(false).catch(() => undefined);
      document.exitFullscreen?.().catch(() => undefined);
    };
  }, []);

  useLayoutEffect(() => {
    const measure = () => {
      const canvas = canvasRef.current;
      const frame = wrapRef.current;
      if (!canvas || !frame) return;
      const c = canvas.getBoundingClientRect();
      const f = frame.getBoundingClientRect();
      setCanvasBox({ left: c.left - f.left, top: c.top - f.top, width: c.width, height: c.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (wrapRef.current) observer.observe(wrapRef.current);
    if (canvasRef.current) observer.observe(canvasRef.current);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [index, deck.width, deck.height, fitMode]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (!pausedRef.current) {
        const delta = now - lastRef.current;
        lastRef.current = now;
        slideMsRef.current[indexRef.current] = (slideMsRef.current[indexRef.current] ?? 0) + delta;
      } else {
        lastRef.current = now;
      }
      setNow(now);
    }, 100);
    return () => window.clearInterval(timer);
  }, []);

  const pause = () => { pausedRef.current = true; lastRef.current = Date.now(); setPaused(true); };
  const resume = () => { lastRef.current = Date.now(); pausedRef.current = false; setPaused(false); };
  const togglePause = () => (pausedRef.current ? resume() : pause());

  const finishSummary = () => {
    const ms = slideMsRef.current.slice();
    const total = ms.reduce((sum, value) => sum + value, 0);
    return {
      totalSec: Math.floor(total / 1000),
      perSlide: ms.map((value) => Math.floor(value / 1000)),
      totalMs: total,
      perSlideMs: ms,
      index: indexRef.current,
    };
  };

  const closeAll = () => {
    (window as unknown as { __presenterSummary?: unknown }).__presenterSummary = finishSummary();
    document.exitFullscreen?.().catch(() => undefined);
    onClose();
  };

  const nextVisible = (from: number): number => {
    for (let i = from + 1; i < deck.slides.length; i += 1) if (!deck.slides[i].hidden) return i;
    return -1;
  };
  const prevVisible = (from: number): number => {
    for (let i = from - 1; i >= 0; i -= 1) if (!deck.slides[i].hidden) return i;
    return -1;
  };
  const firstVisible = () => deck.slides.findIndex((s) => !s.hidden);

  const advance = () => {
    if (step < animatedCount(slide)) { setStep(step + 1); return; }
    const next = nextVisible(index);
    if (next >= 0) { setIndex(next); setStep(0); setPhase("run"); }
    else if (deck.loop) { const first = firstVisible(); if (first >= 0) { setIndex(first); setStep(0); setPhase("run"); } }
  };
  const back = () => {
    if (step > 0) { setStep(step - 1); return; }
    const prev = prevVisible(index);
    if (prev >= 0) {
      const previous = deck.slides[prev];
      setIndex(prev);
      setStep(animatedCount(previous));
      setPhase("run");
    }
  };

  const actionRef = useRef({ advance, back, closeAll, pause, resume, togglePause });
  actionRef.current = { advance, back, closeAll, pause, resume, togglePause };

  useEffect(() => {
    if (rehearse || !deck.useTimings) return;
    const seconds = deck.slides[indexRef.current]?.durationSec ?? 0;
    if (!seconds) return;
    const timer = window.setInterval(() => {
      if (pausedRef.current) return;
      const used = (slideMsRef.current[indexRef.current] ?? 0) / 1000;
      if (used >= seconds) actionRef.current.advance();
    }, 250);
    return () => window.clearInterval(timer);
  }, [index, deck.useTimings, rehearse, deck.slides]);

  useEffect(() => {
    let alive = true;
    const unlisten = listen<{ action: string }>("lanterna:presenter-action", (event) => {
      if (!alive) return;
      const handlers = actionRef.current;
      switch (event.payload.action) {
        case "prev": handlers.back(); break;
        case "next": handlers.advance(); break;
        case "pause": handlers.pause(); break;
        case "resume": handlers.resume(); break;
        case "toggle": handlers.togglePause(); break;
        case "end": handlers.closeAll(); break;
        default: break;
      }
    });
    return () => { alive = false; void unlisten.then((fn) => fn()); };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight" || event.key === "ArrowDown" || event.key === "PageDown" || event.key === " ") {
        event.preventDefault();
        advance();
      } else if (event.key === "ArrowLeft" || event.key === "ArrowUp" || event.key === "PageUp") {
        event.preventDefault();
        back();
      } else if (event.key === "Escape") {
        if (phase !== "run") setPhase("run");
        else if (laser) {
          setLaser(false);
          setDot(null);
        } else {
          closeAll();
        }
      } else if (event.key === "f" || event.key === "F") {
        cycleFit();
      } else if (event.key === "b" || event.key === "B") {
        setPhase(phase === "black" ? "run" : "black");
      } else if (event.key === "w" || event.key === "W") {
        setPhase(phase === "white" ? "run" : "white");
      } else if (event.key === "l" || event.key === "L") {
        setLaser((on) => {
          if (on) setDot(null);
          return !on;
        });
      } else if (event.key === "s" || event.key === "S") {
        onShowPresenter();
      } else if (event.key === "Home") {
        const first = deck.slides.findIndex((s) => !s.hidden);
        setIndex(first >= 0 ? first : 0); setStep(0);
      } else if (event.key === "End") {
        let last = deck.slides.length - 1;
        while (last > 0 && deck.slides[last].hidden) last -= 1;
        setIndex(last); setStep(0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, step, phase, laser, deck.slides.length, onClose, onShowPresenter]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawSlide(ctx, { ...slide, elements: visibleElements(slide, step) }, theme, {
      animId: anim?.id,
      animProgress: anim?.progress,
      width: deck.width,
      height: deck.height,
      pageNumber: index + 1,
      totalPages: deck.slides.length,
      showSlideNumber: deck.showSlideNumber,
      footer: deck.footer,
    });
    // 适应模式：把这一页放大模糊后铺满整屏当背景，投影出来没有黑边，也没有接缝
    const backdrop = backdropRef.current;
    if (backdrop && fitMode === "contain") {
      const bw = 240;
      const bh = 135;
      if (backdrop.width !== bw || backdrop.height !== bh) { backdrop.width = bw; backdrop.height = bh; }
      const bctx = backdrop.getContext("2d");
      if (bctx) {
        bctx.clearRect(0, 0, bw, bh);
        const scale = Math.max(bw / canvas.width, bh / canvas.height);
        const dw = canvas.width * scale;
        const dh = canvas.height * scale;
        bctx.drawImage(canvas, (bw - dw) / 2, (bh - dh) / 2, dw, dh);
      }
    }
    // 兜底：页边平均色（模糊背景不可用时也不会露出突兀的底色）
    if (fitMode === "contain" && !slide.backgroundGradient && !slide.backgroundImage) {
      const w = canvas.width;
      const h = canvas.height;
      const strips: [number, number, number, number][] = [[0, 0, w, 3], [0, h - 3, w, 3], [0, 0, 3, h], [w - 3, 0, 3, h]];
      let r = 0; let g = 0; let b = 0; let n = 0;
      for (const [sx, sy, sw, sh] of strips) {
        const data = ctx.getImageData(sx, sy, sw, sh).data;
        for (let i = 0; i < data.length; i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; n += 1; }
      }
      if (n) {
        const next = "rgb(" + Math.round(r / n) + ", " + Math.round(g / n) + ", " + Math.round(b / n) + ")";
        setBarColor((prev) => (prev === next ? prev : next));
      }
    }
  }, [slide, step, anim, theme, now, deck.width, deck.height, deck.slides.length, deck.showSlideNumber, deck.footer, index, fitMode]);

  useEffect(() => {
    const fit = () => {
      const wrap = wrapRef.current;
      const canvas = canvasRef.current;
      if (!wrap || !canvas) return;
      // 铺满：按屏幕较宽的一边放大，宁可裁掉一点边；适应：整页都露出来，两边留黑
      if (fitMode === "stretch") { canvas.style.width = `${wrap.clientWidth}px`; canvas.style.height = `${wrap.clientHeight}px`; return; }
      const ratio = fitMode === "cover"
        ? Math.max(wrap.clientWidth / deck.width, wrap.clientHeight / deck.height)
        : Math.min(wrap.clientWidth / deck.width, wrap.clientHeight / deck.height);
      canvas.style.width = `${deck.width * ratio}px`;
      canvas.style.height = `${deck.height * ratio}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    if (wrapRef.current) observer.observe(wrapRef.current);
    document.addEventListener("fullscreenchange", fit);
    return () => {
      observer.disconnect();
      document.removeEventListener("fullscreenchange", fit);
    };
  }, [deck.width, deck.height, fitMode]);

  const cycleFit = () => {
    setFitMode((mode) => {
      const next = mode === "contain" ? "cover" : mode === "cover" ? "stretch" : "contain";
      try { localStorage.setItem("lanterna.presentFit", next); } catch { /* 忽略 */ }
      return next;
    });
  };

  useEffect(() => {
    if (!slide) return;
    let cancelled = false;
    const previousStep = stepRef.current;
    stepRef.current = step;
    if (step <= previousStep) { setAnim(null); return; }
    const last = orderedAnimated(slide)[step - 1];
    if (!last?.animation) { setAnim(null); return; }
    const animation = last.animation;
    let started = false;
    let raf = 0;
    const run = () => {
      const t0 = performance.now();
      const tick = (time: number) => {
        if (cancelled) return;
        const progress = Math.min(1, (time - t0) / Math.max(80, animation.duration));
        setAnim({ id: last.id, progress });
        if (progress < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    const delay = window.setTimeout(() => { started = true; run(); }, Math.max(0, animation.delay));
    return () => { cancelled = true; window.clearTimeout(delay); cancelAnimationFrame(raf); };
  }, [slide, step]);

  useEffect(() => {
    const redraw = () => setNow((value) => value + 1);
    window.addEventListener("lanterna:image", redraw);
    return () => window.removeEventListener("lanterna:image", redraw);
  }, []);

  // 放映时也要让 GIF 动起来，否则原稿里的动图到我们这儿就成了静止图

  const totalNowMs = totalMs();
  const elapsed = Math.floor(totalNowMs / 1000);
  const pvElapsedMs = totalNowMs;
  const clock = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
  const totalStep = animatedCount(slide);

  useEffect(() => {
    if (!presenterLabel) return;
    let alive = true;
    const send = () => {
      const payload: PresenterPayload = {
        deck,
        index,
        total: deck.slides.length,
        step,
        steps: animatedCount(slide),
        elapsed,
        phase,
        paused: pausedRef.current,
        slideTimes: slideMsRef.current.map((ms) => Math.floor(ms / 1000)),
        currentSlideSec: Math.floor((slideMsRef.current[index] ?? 0) / 1000),
        elapsedMs: totalNowMs,
        slideTimesMs: slideMsRef.current.slice(),
      };
      (window as unknown as { __presenter?: unknown }).__presenter = payload;
      void invoke("presenter_state", { label: presenterLabel, payload }).catch((error) => {
        (window as unknown as { __presenterError?: string }).__presenterError = String(error);
      });
    };
    send();
    const timer = window.setInterval(() => {
      if (!alive) return;
      send();
    }, 1000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [deck, index, step, phase, slide, presenterLabel, elapsed, paused, pvElapsedMs]);

  // 适应模式下，把幻灯片外的留白画成这一页自己的底（纯色/渐变/底图），投影出去就是一整屏
  const gradient = slide.backgroundGradient;
  const stageBackdrop: CSSProperties | undefined = fitMode !== "contain" ? undefined
    : gradient
      ? { background: `linear-gradient(${gradient.angle}deg, ${gradient.stops.map((stop) => `${stop.color} ${stop.pos}%`).join(", ")})` }
      : slide.backgroundImage
        ? { backgroundImage: `url(${slide.backgroundImage})`, backgroundSize: "cover", backgroundPosition: "center" }
        : { background: barColor || slide.background || theme.bg };

  return (
    <div
      className={`present-stage phase-${phase}${laser ? " laser-on" : ""}${cursorHidden ? " cursor-hidden" : ""}`}
      data-step={step}
      data-steps={totalStep}
      data-fit={fitMode}
      style={stageBackdrop}
      onClick={() => {
        if (!laser) advance();
      }}
      onPointerMove={(event) => {
        if (laser) setDot({ x: event.clientX, y: event.clientY });
      }}
      onPointerLeave={() => {
        if (laser) setDot(null);
      }}
    >
      {fitMode === "contain" && !gradient && !slide.backgroundImage ? (
        <canvas className="present-backdrop" ref={backdropRef} aria-hidden="true" />
      ) : null}
      <div className="present-frame" ref={wrapRef}>
        <canvas
          key={`${slide.id}-${index}`}
          ref={canvasRef}
          width={deck.width}
          height={deck.height}
          className={`present-canvas transition-${slide.transition}`}
          data-dir={slide.transitionDir ?? "right"}
        />
        {phase === "run" && canvasBox && visibleElements(slide, step).filter((element) => element.video).map((element) => (
          <VideoLayer
            key={`${slide.id}-${element.id}`}
            src={element.video as string}
            poster={element.src}
            autoplay={element.autoplay}
            style={{
              left: canvasBox.left + (element.x / deck.width) * canvasBox.width,
              top: canvasBox.top + (element.y / deck.height) * canvasBox.height,
              width: (element.w / deck.width) * canvasBox.width,
              height: (element.h / deck.height) * canvasBox.height,
            }}
          />
        ))}
        {phase === "run" && canvasBox && visibleElements(slide, step).filter((element) => element.audio).map((element) => (
          <audio
            key={`${slide.id}-${element.id}-audio`}
            className="present-audio"
            src={element.audio}
            controls
            preload="metadata"
            onClick={(event) => event.stopPropagation()}
            style={{
              left: canvasBox.left + (element.x / deck.width) * canvasBox.width,
              top: canvasBox.top + ((element.y + element.h) / deck.height) * canvasBox.height + 4,
              width: Math.max(180, (element.w / deck.width) * canvasBox.width),
            }}
          />
        ))}
        {phase === "run" && canvasBox && visibleElements(slide, step)
          .filter((element) => element.type === "image" && (element.src ?? "").startsWith("data:image/gif"))
          .map((element) => (
            <img
              key={`${slide.id}-${element.id}-gif`}
              className="present-gif"
              src={element.src}
              alt=""
              onClick={(event) => event.stopPropagation()}
              style={{
                left: canvasBox.left + (element.x / deck.width) * canvasBox.width,
                top: canvasBox.top + (element.y / deck.height) * canvasBox.height,
                width: (element.w / deck.width) * canvasBox.width,
                height: (element.h / deck.height) * canvasBox.height,
                opacity: element.opacity === undefined ? 1 : Math.max(0, Math.min(1, element.opacity / 100)),
                objectFit: element.fit === "cover" ? "cover" : "fill",
                transform:
                  [
                    element.rotation ? `rotate(${element.rotation}deg)` : "",
                    element.flipH ? "scaleX(-1)" : "",
                    element.flipV ? "scaleY(-1)" : "",
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined,
              }}
            />
          ))}
      </div>
      {phase === "black" && <div className="blank black" />}
      {phase === "white" && <div className="blank white" />}
      {laser && dot && <div className="laser-dot" style={{ left: dot.x, top: dot.y }} />}
      <div className="present-progress"><span style={{ width: `${((index + 1) / deck.slides.length) * 100}%` }} /></div>
      <div className="present-hud" onClick={(event) => event.stopPropagation()}>
        <span>{index + 1} / {deck.slides.length}</span>
        <span className="hud-sep">·</span>
        <span>{clock}</span>
        {rehearse ? <><span className="hud-sep">·</span><span className="hud-rec">排练中</span></> : null}
        {!rehearse && deck.useTimings && slide.durationSec ? <><span className="hud-sep">·</span><span>本页 {slide.durationSec}s</span></> : null}
        <button className={laser ? "active" : ""} onClick={() => { setLaser(!laser); setDot(null); }}>
          激光笔 <kbd>L</kbd>
        </button>
        <button onClick={onShowPresenter}>讲者窗口</button>
        <button onClick={togglePause}>{paused ? "继续" : "暂停"}</button>
        <button onClick={cycleFit}>{fitMode === "cover" ? "铺满" : fitMode === "stretch" ? "拉伸" : "适应"} <kbd>F</kbd></button>
        <button onClick={() => setPhase(phase === "black" ? "run" : "black")}>黑屏</button>
        <button onClick={() => setPhase(phase === "white" ? "run" : "white")}>白屏</button>
        <button onClick={closeAll}>退出</button>
      </div>
    </div>
  );
}
