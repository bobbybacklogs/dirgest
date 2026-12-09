import { useState, useCallback, useMemo, useEffect } from 'react';
import type { Suggestion, SuggestionMode, Recommendation } from '../types';

interface Props {
  modes: SuggestionMode[];
  suggestions: Array<Suggestion | Recommendation>;
  activeMode: SuggestionMode;
  mock: boolean;
  generating: boolean;
  savedTitles: Set<string>;
  onGenerate: (mode: SuggestionMode) => void;
  onRecommend: (count: number, focus?: 'game') => void;
  source: 'suggest' | 'recommend';
  onExport: (ideas: Array<Suggestion | Recommendation>) => void;
  onRecord: (mode: string, title: string, extras?: { verdict?: string; prompt?: string; source?: string }) => void;
}

export function SuggestionPanel({
  modes,
  suggestions,
  activeMode,
  mock,
  generating,
  savedTitles,
  onGenerate,
  onRecommend,
  source,
  onExport,
  onRecord,
}: Props) {
  const [count, setCount] = useState(10);
  const [focus, setFocus] = useState<'' | 'game'>('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  useEffect(() => { setSelected(new Set()); setExpanded(null); }, [suggestions]);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [copied, setCopied] = useState<number | null>(null);

  const handleCopy = useCallback(async (text: string, index: number) => {
    await navigator.clipboard.writeText(text);
    setCopied(index);
    setTimeout(() => setCopied(null), 1500);
  }, []);

  const counts = useMemo(
    () => ({
      saved: suggestions.filter((s) => savedTitles.has(s.title.trim().toLowerCase())).length,
    }),
    [suggestions, savedTitles],
  );

  return (
    <div>
      <div className="panel-toolbar">
        <div className="mode-selector">
          {modes.map((mode) => (
            <button
              key={mode}
              className={`mode-btn ${mode === activeMode ? 'active' : ''}`}
              disabled={generating}
              onClick={() => onGenerate(mode)}
            >
              {mode}
            </button>
          ))}
        </div>
        <button className="btn btn-sm" disabled={generating} onClick={() => onGenerate(activeMode)}>
          Generate {activeMode}
        </button>
        <label>Count <input aria-label="Recommendation count" type="number" min={5} max={20} step={1} value={count} disabled={generating} onChange={(event) => setCount(Number(event.target.value))} /></label>
        <label>Focus <select aria-label="Recommendation focus" value={focus} disabled={generating} onChange={(event) => setFocus(event.target.value as '' | 'game')}>
          <option value="">All categories</option><option value="game">Game</option>
        </select></label>
        <button className="btn btn-sm" disabled={generating || !Number.isInteger(count) || count < 5 || count > 20} onClick={() => onRecommend(count, focus || undefined)}>
          Recommend top {count}
        </button>
      </div>
      {suggestions.length > 0 && (
        <p className="card-subtitle">
          {suggestions.length} {source === 'recommend' ? 'recommendations' : `ideas in ${activeMode}`}
          {mock ? ' · mock placeholders' : ' · live model'}
          {counts.saved > 0 ? ` · ${counts.saved} already saved` : ''}
        </p>
      )}

      {suggestions.length === 0 && (
        <div className="empty-state">
          <p>Pick a mode to generate suggestions for this project.</p>
        </div>
      )}

      {suggestions.length > 0 && <div className="panel-toolbar">
        <button className="btn btn-sm" disabled={generating} onClick={() => setSelected(new Set(suggestions.map((_, i) => i)))}>Select all</button>
        <button className="btn btn-sm" disabled={generating} onClick={() => setSelected(new Set())}>Clear selection</button>
        <button className="btn btn-sm" disabled={generating || selected.size === 0} onClick={() => onExport(suggestions.filter((_, i) => selected.has(i)))}>Download backlog ({selected.size})</button>
      </div>}
      {suggestions.map((s, i) => {
        const recorded = savedTitles.has(s.title.trim().toLowerCase());
        const itemMode = 'mode' in s && s.mode ? s.mode : activeMode;
        return (
          <div
            key={`${s.title}-${i}`}
            className={`suggestion-card ${expanded === i ? 'expanded' : ''} ${recorded ? 'recorded' : ''}`}
            onClick={() => setExpanded(expanded === i ? null : i)}
          >
            <div className="suggestion-title">
              <input type="checkbox" aria-label={`Include ${s.title} in backlog`} checked={selected.has(i)} disabled={generating}
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => setSelected((current) => { const next = new Set(current); if (event.target.checked) next.add(i); else next.delete(i); return next; })} />
              {s.title}
              {'mode' in s && s.mode ? <span className="chip">{s.mode}</span> : null}
              {recorded && <span className="chip">Saved</span>}
            </div>
            {expanded === i && (
              <div className="suggestion-prompt" onClick={(e) => e.stopPropagation()}>
                <button
                  className="btn btn-sm btn-copy"
                  onClick={() => handleCopy(s.prompt, i)}
                >
                  {copied === i ? 'Copied' : 'Copy'}
                </button>
                {s.prompt}
                <div className="prompt-actions">
                  <button
                    className="btn btn-sm"
                    disabled={recorded}
                    onClick={() => onRecord(itemMode, s.title, {
                      prompt: s.prompt,
                      ...('mode' in s && s.mode ? { source: 'recommend' } : {}),
                    })}
                  >
                    {recorded ? 'Already saved' : 'Save prompt'}
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() => onRecord(itemMode, s.title, { verdict: 'excluded' })}
                  >
                    Exclude
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
