import type { Recent } from "../lib/tauri";
import { THEMES } from "../lib/model";

type Props = {
  recents: Recent[];
  onNew: (theme?: string) => void;
  onOpen: () => void;
  onOpenRecent: (path: string) => void;
  onRemoveRecent: (path: string) => void;
};

const themeOf = (id: string) => THEMES.find((theme) => theme.id === id) ?? THEMES[0];

export function Welcome({ recents, onNew, onOpen, onOpenRecent, onRemoveRecent }: Props) {
  return (
    <div className="welcome">
      <header className="welcome-nav">
        <div className="brand">
          <span className="brand-mark"><i /><i /></span>
          <span className="brand-name">Lanterna</span>
          <span className="brand-tag">演示</span>
        </div>
        <div className="nav-right">
          <span className="version">v1.27.0</span>
          <button className="nav-button" onClick={onOpen}>打开演示</button>
        </div>
      </header>

      <main className="welcome-main">
        <section className="welcome-hero">
          <p className="eyebrow">PAPYRA SUITE · 演示文稿</p>
          <h1>让想法<br />站上舞台。</h1>
          <p className="hero-sub">画布、版式、主题、动画与放映，一条链路做完。原生 <b>.pptx</b>，台下也能接着改。</p>
          <div className="hero-actions">
            <button className="primary-button" onClick={() => onNew()}>新建演示<span>→</span></button>
            <button className="secondary-button" onClick={onOpen}>打开 .pptx</button>
          </div>
          <div className="hero-meta">
            <span><b>01</b> 画布与吸附</span>
            <span><b>06</b> 主题母版</span>
            <span><b>05</b> 切换方式</span>
            <span><b>PPTX</b> 原生读写</span>
          </div>
          <div className="hero-stage" aria-hidden="true">
            <div className="stage-card back" />
            <div className="stage-card mid" />
            <div className="stage-card front">
              <span className="stage-kicker">Lanterna</span>
              <span className="stage-title">一页<br />一件事</span>
              <span className="stage-rule" />
              <span className="stage-dots"><i /><i /><i /></span>
            </div>
            <span className="stage-light" />
          </div>
        </section>

        <section className="template-panel">
          <div className="section-head">
            <div>
              <p className="eyebrow">从一套版式开始</p>
              <h2>模板</h2>
            </div>
            <span className="section-note">6 套主题 · 可随时换肤</span>
          </div>
          <div className="template-grid">
            {THEMES.map((theme, index) => (
              <button key={theme.id} className="template-card" onClick={() => onNew(theme.id)}>
                <span className="template-preview" style={{ background: theme.bg, color: theme.text }}>
                  <span className="tp-top" style={{ borderColor: theme.decor }}>
                    <i style={{ background: theme.accent }} />
                    <i style={{ background: theme.muted }} />
                  </span>
                  {index === 0 && <><span className="tp-title" style={{ color: theme.text }}>让想法<br />站上舞台</span><span className="tp-rule" style={{ background: theme.accent }} /><span className="tp-body" style={{ background: theme.muted }} /></>}
                  {index === 1 && <><span className="tp-title small" style={{ color: theme.text }}>夜色里的<br />清晰表达</span><span className="tp-grid"><i style={{ background: theme.accent }} /><i style={{ background: theme.decor }} /><i style={{ background: theme.muted }} /></span></>}
                  {index === 2 && <><span className="tp-title" style={{ color: theme.text }}>一页<br />一件事</span><span className="tp-rule" style={{ background: theme.accent }} /><span className="tp-quote" style={{ color: theme.muted }}>“留白也是内容”</span></>}
                  {index === 3 && <><span className="tp-title small" style={{ color: theme.text }}>把复杂<br />讲简单</span><span className="tp-bars"><i style={{ background: theme.accent, height: "38%" }} /><i style={{ background: theme.decor, height: "62%" }} /><i style={{ background: theme.muted, height: "84%" }} /></span></>}
                  {index === 4 && <><span className="tp-title" style={{ color: theme.text }}>从清晨<br />讲到日落</span><span className="tp-rule" style={{ background: theme.accent }} /><span className="tp-circle" style={{ borderColor: theme.accent }} /></>}
                  {index === 5 && <><span className="tp-title mono" style={{ color: theme.text }}>BLACK<br />& WHITE</span><span className="tp-grid mono"><i style={{ background: theme.text }} /><i style={{ background: theme.muted }} /><i style={{ background: theme.decor }} /></span></>}
                </span>
                <span className="template-caption">
                  <span>{theme.name}</span>
                  <span className="template-dots"><i style={{ background: theme.accent }} /><i style={{ background: theme.text }} /></span>
                </span>
              </button>
            ))}
          </div>
        </section>
      </main>

      {recents.length > 0 && (
        <section className="recent-section">
          <div className="section-head">
            <div><p className="eyebrow">接着上次</p><h2>最近打开</h2></div>
            <span className="section-note">{recents.length} 个演示</span>
          </div>
          <div className="recent-grid">
            {recents.map((recent) => {
              const theme = themeOf(recent.theme);
              return (
                <div key={recent.path} className="recent-card" onClick={() => onOpenRecent(recent.path)}>
                  <span className="recent-thumb" style={{ background: theme.bg }}>
                    <span className="recent-mini-title" style={{ color: theme.text }}>{recent.title.slice(0, 18)}</span>
                    <span className="recent-mini-rule" style={{ background: theme.accent }} />
                  </span>
                  <span className="recent-info">
                    <span className="recent-title">{recent.title}</span>
                    <span className="recent-meta">{recent.slides} 页 · {theme.name}</span>
                  </span>
                  <button className="recent-remove" title="从最近移除" onClick={(event) => { event.stopPropagation(); onRemoveRecent(recent.path); }}>×</button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <footer className="welcome-footer">
        <span>小方工作室 · Papyra Suite</span>
        <span>原生格式 .pptx · 不锁定你的内容</span>
      </footer>
    </div>
  );
}

