import { useEffect, useMemo, useState } from "react";
import type { Deck } from "../lib/model";
import { findMatches } from "../lib/search";
import type { SearchOptions, TextMatch } from "../lib/search";

type Props = {
  deck: Deck;
  onClose: () => void;
  onGo: (slide: number, elementId: string | null) => void;
  onReplaceAll: (query: string, replacement: string, options: SearchOptions) => number;
  onReplaceMatch: (match: TextMatch, replacement: string) => void;
};

export function FindPanel({ deck, onClose, onGo, onReplaceAll, onReplaceMatch }: Props) {
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [includeNotes, setIncludeNotes] = useState(true);
  const [at, setAt] = useState(0);
  const [status, setStatus] = useState("");
  const matches = useMemo(() => findMatches(deck, query, { caseSensitive, includeNotes }), [deck, query, caseSensitive, includeNotes]);

  useEffect(() => setAt(0), [query, caseSensitive, includeNotes]);
  useEffect(() => { setStatus(""); }, [query, replacement]);

  const jump = (direction: 1 | -1) => {
    if (!matches.length) return;
    const next = (at + direction + matches.length) % matches.length;
    setAt(next);
    const match = matches[next];
    onGo(match.slide, match.elementId);
  };

  return (
    <div className="find-panel" role="dialog" aria-label="查找与替换">
      <header>
        <b>查找与替换</b>
        <span className="find-count">{query ? `${matches.length} 处` : "输入关键词"}</span>
        <button className="find-close" onClick={onClose}>关闭</button>
      </header>
      <div className="find-fields">
        <input
          autoFocus
          className="find-query"
          value={query}
          placeholder="查找内容，支持跨页、表格与备注"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") { event.preventDefault(); jump(event.shiftKey ? -1 : 1); }
            if (event.key === "Escape") { event.preventDefault(); onClose(); }
          }}
        />
        <input
          className="find-replace"
          value={replacement}
          placeholder="替换为"
          onChange={(event) => setReplacement(event.target.value)}
        />
      </div>
      <div className="find-options">
        <label><input type="checkbox" checked={caseSensitive} onChange={(event) => setCaseSensitive(event.target.checked)} />区分大小写</label>
        <label><input type="checkbox" checked={includeNotes} onChange={(event) => setIncludeNotes(event.target.checked)} />包含备注</label>
        <span className="find-status">{status}</span>
      </div>
      <div className="find-actions">
        <button onClick={() => jump(-1)} disabled={!matches.length}>上一处</button>
        <button onClick={() => jump(1)} disabled={!matches.length}>下一处</button>
        <button
          className="strong"
          disabled={!matches.length}
          onClick={() => {
            const match = matches[at] ?? matches[0];
            if (!match) return;
            onReplaceMatch(match, replacement);
            setStatus("已替换当前一处");
          }}
        >替换当前</button>
        <button
          className="strong"
          disabled={!matches.length}
          onClick={() => {
            const count = onReplaceAll(query, replacement, { caseSensitive, includeNotes });
            setStatus(count ? `已替换 ${count} 处` : "没有可替换内容");
          }}
        >全部替换</button>
      </div>
      {query && (
        <div className="find-list">
          {matches.slice(0, 6).map((match, index) => (
            <button
              key={`${match.slide}-${match.elementId}-${match.field}-${match.row}-${match.col}-${match.start}`}
              className={index === at ? "active" : ""}
              onClick={() => { setAt(index); onGo(match.slide, match.elementId); }}
            >
              <span className="find-page">第 {match.slide + 1} 页</span>
              <span className="find-context">{context(match)}</span>
            </button>
          ))}
          {matches.length > 6 && <span className="find-more">还有 {matches.length - 6} 处，用「下一处」继续</span>}
        </div>
      )}
    </div>
  );
}

function context(match: TextMatch): string {
  const text = match.text;
  const from = Math.max(0, match.start - 10);
  const to = Math.min(text.length, match.start + match.length + 12);
  const snippet = text.slice(from, to).replace(/\s+/g, " ").trim();
  return `${from > 0 ? "…" : ""}${snippet}${to < text.length ? "…" : ""}`;
}
