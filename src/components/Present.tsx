import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Deck, Slide } from "../lib/model";
import { themeOf } from "../lib/model";
import { drawSlide, orderedAnimated } from "../lib/render";
import type { PresenterPayload } from "../lib/presenter";

type Props = { deck: Deck; start: number; presenterLabel: string | null; onClose: () => void; onShowPresenter: () => void };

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

export function Present({ deck, start, presenterLabel, onClose, onShowPresenter }: Props) {
  const [index, setIndex] = useState(start);
  const [step, setStep] = useState(animatedCount(deck.slides[start]) ? 0 : 0);
  const [phase, setPhase] = useState<"run" | "black" | "white">("run");
  const [now, setNow] = useState(Date.now());
  const [anim, setAnim] = useState<{ id: string; progress: number } | null>(null);
  const [laser, setLaser] = useState(false);
  const [dot, setDot] = useState<{ x: number; y: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const started = useRef(Date.now());
  const stepRef = useRef(0);
  const slide = deck.slides[index];
  const theme = themeOf(deck);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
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
          document.exitFullscreen?.().catch(() => undefined);
          onClose();
        }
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
        setIndex(0); setStep(0);
      } else if (event.key === "End") {
        setIndex(deck.slides.length - 1); setStep(0);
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
  }, [slide, step, anim, theme, now, deck.width, deck.height, deck.slides.length, deck.showSlideNumber, deck.footer, index]);

  useEffect(() => {
    const fit = () => {
      const wrap = wrapRef.current;
      const canvas = canvasRef.current;
      if (!wrap || !canvas) return;
      const ratio = Math.min(wrap.clientWidth / deck.width, wrap.clientHeight / deck.height);
      canvas.style.width = `${deck.width * ratio}px`;
      canvas.style.height = `${deck.height * ratio}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    if (wrapRef.current) observer.observe(wrapRef.current);
    return () => observer.disconnect();
  }, [deck.width, deck.height]);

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

  const advance = () => {
    if (step < animatedCount(slide)) { setStep(step + 1); return; }
    if (index < deck.slides.length - 1) { setIndex(index + 1); setStep(0); setPhase("run"); }
  };
  const back = () => {
    if (step > 0) { setStep(step - 1); return; }
    if (index > 0) {
      const previous = deck.slides[index - 1];
      setIndex(index - 1);
      setStep(animatedCount(previous));
      setPhase("run");
    }
  };

  const elapsed = Math.floor((now - started.current) / 1000);
  const clock = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
  const totalStep = animatedCount(slide);

  useEffect(() => {
    if (!presenterLabel) return;
    let alive = true;
    let ticks = 0;
    const send = () => {
      const payload: PresenterPayload = {
        deck,
        index,
        total: deck.slides.length,
        step,
        steps: animatedCount(slide),
        elapsed: Math.floor((Date.now() - started.current) / 1000),
        phase,
      };
      void invoke("presenter_state", { label: presenterLabel, payload }).catch((error) => {
        (window as unknown as { __presenterError?: string }).__presenterError = String(error);
      });
    };
    send();
    const timer = window.setInterval(() => {
      if (!alive) return;
      ticks += 1;
      send();
    }, 1000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [deck, index, step, phase, slide, presenterLabel]);

  return (
    <div
      className={`present-stage phase-${phase}${laser ? " laser-on" : ""}`}
      data-step={step}
      data-steps={totalStep}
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
      <div className="present-frame" ref={wrapRef}>
        <canvas
          key={`${slide.id}-${index}`}
          ref={canvasRef}
          width={deck.width}
          height={deck.height}
          className={`present-canvas transition-${slide.transition}`}
        />
      </div>
      {phase === "black" && <div className="blank black" />}
      {phase === "white" && <div className="blank white" />}
      {laser && dot && <div className="laser-dot" style={{ left: dot.x, top: dot.y }} />}
      <div className="present-progress"><span style={{ width: `${((index + 1) / deck.slides.length) * 100}%` }} /></div>
      <div className="present-hud" onClick={(event) => event.stopPropagation()}>
        <span>{index + 1} / {deck.slides.length}</span>
        <span className="hud-sep">·</span>
        <span>{clock}</span>
        <button className={laser ? "active" : ""} onClick={() => { setLaser(!laser); setDot(null); }}>
          激光笔 <kbd>L</kbd>
        </button>
        <button onClick={onShowPresenter}>讲者窗口</button>
        <button onClick={() => setPhase(phase === "black" ? "run" : "black")}>黑屏</button>
        <button onClick={() => setPhase(phase === "white" ? "run" : "white")}>白屏</button>
        <button onClick={onClose}>退出</button>
      </div>
    </div>
  );
}
