import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import type { Deck } from "../lib/model";
import { themeOf } from "../lib/model";
import { drawSlide } from "../lib/render";
import type { PresenterPayload } from "../lib/presenter";

const MINI_SCALE = 0.375;

function MiniSlide({ deck, index }: { deck: Deck; index: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const draw = () => {
      const ctx = ref.current?.getContext("2d");
      if (!ctx || !deck.slides[index]) return;
      ctx.setTransform(MINI_SCALE, 0, 0, MINI_SCALE, 0, 0);
      drawSlide(ctx, deck.slides[index], themeOf(deck), {
        width: deck.width, height: deck.height, pageNumber: index + 1, totalPages: deck.slides.length,
        showSlideNumber: deck.showSlideNumber, footer: deck.footer,
      });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    };
    draw();
    window.addEventListener("lanterna:image", draw);
    return () => window.removeEventListener("lanterna:image", draw);
  }, [deck, index]);
  return <canvas ref={ref} width={deck.width * MINI_SCALE} height={deck.height * MINI_SCALE} className="pv-canvas" style={{ aspectRatio: `${deck.width} / ${deck.height}` }} />;
}

const fmt = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

export function PresenterView() {
  const [payload, setPayload] = useState<PresenterPayload | null>(null);

  useEffect(() => {
    let alive = true;
    const unlisten = listen<PresenterPayload>("lanterna:presenter", (event) => {
      if (!alive) return;
      setPayload(event.payload);
      (window as unknown as { __pv?: PresenterPayload }).__pv = event.payload;
    });
    return () => { alive = false; void unlisten.then((fn) => fn()); };
  }, []);

  const deck = payload?.deck;
  const index = payload?.index ?? 0;
  const total = payload?.total ?? 0;
  const notes = deck?.slides[index]?.notes ?? "";
  const next = deck?.slides[index + 1];
  const nextTitle = next?.elements.find((element) => element.type === "text")?.text ?? "";
  const nextNotes = next?.notes ?? "";
  const elapsed = payload?.elapsed ?? 0;
  const paused = payload?.paused ?? false;
  const slideTimes = payload?.slideTimes ?? [];
  const currentSlideSec = payload?.currentSlideSec ?? 0;
  const phase = payload?.phase === "black" ? "黑屏" : payload?.phase === "white" ? "白屏" : "";

  const act = (action: string) => void invoke("presenter_action", { action }).catch(() => undefined);

  return (
    <div className="presenter-view">
      <header className="pv-head">
        <div className="pv-brand">
          <span className="brand-mark"><i /><i /></span>
          <b>Lanterna</b>
          <span>讲者视图</span>
        </div>
        <div className="pv-status"><span className={`pv-dot${paused ? " paused" : ""}`} />{paused ? "已暂停" : "放映中"}{phase ? ` · ${phase}` : ""}</div>
        <div className="pv-page">{total ? `${index + 1} / ${total}` : "待机"}</div>
      </header>
      <main className="pv-grid">
        <section className="pv-notes">
          <span className="pv-label">本页备注</span>
          <div className="pv-notes-text">{notes || "这一页还没有备注。"}</div>
          <div className="pv-keys">上一页 / 下一页 / 暂停继续 / 结束放映均在此面板操作，主投屏同步响应</div>
        </section>
        <section className="pv-current">
          <span className="pv-label">当前画面 · 动画 {payload?.step ?? 0}/{payload?.steps ?? 0}</span>
          {deck ? <div className="pv-frame" style={{ aspectRatio: `${deck.width} / ${deck.height}` }}><MiniSlide deck={deck} index={index} /></div> : <div className="pv-wait">等待放映开始…</div>}
          <div className="pv-controls">
            <button onClick={() => act("prev")} disabled={index <= 0}>上一页</button>
            <button className="pv-toggle" onClick={() => act("toggle")}>{paused ? "继续" : "暂停"}</button>
            <button onClick={() => act("next")} disabled={index >= total - 1}>下一页</button>
            <button className="pv-end-btn" onClick={() => act("end")}>结束放映</button>
          </div>
        </section>
        <section className="pv-side">
          <span className="pv-label">总计时</span>
          <div className="pv-clock">{fmt(elapsed)}</div>
          <div className="pv-slide-clock">本页 {fmt(currentSlideSec)}</div>
          <div className="pv-timings">
            {slideTimes.map((sec, i) => (
              <div key={i} className={`pv-timing${i === index ? " active" : ""}`}>
                <span>第 {i + 1} 页</span><span>{fmt(sec)}</span>
              </div>
            ))}
          </div>
          <span className="pv-label pv-next-label">下一页</span>
          {next ? (
            <>
              <div className="pv-next-frame" style={{ aspectRatio: `${deck!.width} / ${deck!.height}` }}><MiniSlide deck={deck!} index={index + 1} /></div>
              <div className="pv-next-title">{nextTitle || "（无标题）"}</div>
              {nextNotes && <div className="pv-next-notes">{nextNotes}</div>}
            </>
          ) : <div className="pv-end">演示结束 · 可以收尾了</div>}
        </section>
      </main>
    </div>
  );
}
