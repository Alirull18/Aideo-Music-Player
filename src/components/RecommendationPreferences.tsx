import { useEffect, useState, useMemo } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { Search, X, ShieldX, RotateCcw, AlertCircle, CheckCircle2 } from 'lucide-react';
import type { Track } from '../store/types';
import { collectBackupSettings } from '../utils/localBackup';
import { quiesceLibrary, finishLibraryMaintenance } from '../utils/libraryMaintenance';
import { invalidateRecommendationPreferences, searchExcludedRecordings, type ExcludedRecording, type ResetPreview, type ResetSelection } from '../utils/recommendations';

export function RecommendationPreferences({ onAllow, onChanged }: { onAllow: (track: Track) => Promise<void>; onChanged: () => Promise<void> }) {
  const [excluded, setExcluded] = useState<ExcludedRecording[]>([]);
  const [recordings, setRecordings] = useState<ExcludedRecording[]>([]);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'recordings' | 'dates' | 'all'>('recordings');
  const [selected, setSelected] = useState<string[]>([]);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [preview, setPreview] = useState<{ selection: ResetSelection; result: ResetPreview } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function load() {
    try {
      const [a, b] = await Promise.all([
        invoke<ExcludedRecording[]>('get_recommendation_exclusions'),
        invoke<ExcludedRecording[]>('get_recommendation_recordings')
      ]);
      setExcluded(a);
      setRecordings(b);
    } catch {
      throw new Error('Could not load recommendation preferences. Try again in the desktop app.');
    }
  }

  useEffect(() => {
    void load().catch(e => setError(String(e)));
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function changed() {
    invalidateRecommendationPreferences();
    await onChanged();
    await load();
  }

  async function makePreview() {
    const selection: ResetSelection = {
      all: scope === 'all',
      recording_ids: scope === 'recordings' ? selected : [],
      start: scope === 'dates' && start ? Date.parse(`${start}T00:00:00Z`) / 1000 : null,
      end: scope === 'dates' && end ? Date.parse(`${end}T23:59:59Z`) / 1000 : null
    };
    setPreview(null);
    setPreview({ selection, result: await invoke<ResetPreview>('preview_recommendation_reset', { selection }) });
  }

  async function applyReset() {
    if (!preview) return;
    const rollbackPath = await save({
      defaultPath: 'Aideo-before-taste-reset.json',
      filters: [{ name: 'Rollback backup', extensions: ['json'] }]
    });
    if (!rollbackPath) return;
    await quiesceLibrary();
    try {
      const count = await invoke<number>('apply_recommendation_reset', {
        selection: preview.selection,
        token: preview.result.token,
        rollbackPath,
        settings: collectBackupSettings()
      });
      setPreview(null);
      setMessage(`${count} listens removed from learned taste. Listening history, favorites and exclusions remain.`);
      await changed();
    } finally {
      finishLibraryMaintenance(false);
    }
  }

  const filteredExcluded = useMemo(() => searchExcludedRecordings(excluded, query), [excluded, query]);
  const filteredRecordings = useMemo(() => searchExcludedRecordings(recordings, query), [recordings, query]);

  const selectAll = () => {
    setSelected(filteredRecordings.map(r => r.recording_id));
    setPreview(null);
  };

  const clearSelection = () => {
    setSelected([]);
    setPreview(null);
  };

  return (
    <section className="settings-ctrl-card" aria-labelledby="recommendation-preferences-title" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header and Search Filter */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="settings-ctrl-header-row">
          <div>
            <div id="recommendation-preferences-title" className="settings-ctrl-title" style={{ fontSize: 14, fontWeight: 700 }}>
              Recommendation Preferences
            </div>
            <div className="settings-ctrl-desc">
              Manage recording exclusions and tune your personalized taste profile.
            </div>
          </div>
        </div>

        {/* Search input with clean styling */}
        <div style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          background: 'rgba(0, 0, 0, 0.25)',
          border: '1px solid var(--glass-border)',
          borderRadius: 10,
          padding: '0 12px',
          height: 38,
          gap: 8
        }}>
          <Search size={15} style={{ color: 'var(--text-dim)', flexShrink: 0 }} />
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search recordings, artists, or provider references…"
            aria-label="Search recordings and provider references"
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: 'var(--text)',
              fontSize: 12,
              fontFamily: 'inherit'
            }}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-dim)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                padding: 2
              }}
              title="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Section 1: Excluded Recordings */}
      <div style={{
        background: 'rgba(255, 255, 255, 0.02)',
        border: '1px solid var(--glass-border)',
        borderRadius: 12,
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 12
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldX size={16} style={{ color: '#f87171' }} />
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Excluded Recordings</span>
            <span style={{
              fontSize: 10,
              fontWeight: 700,
              padding: '2px 7px',
              borderRadius: 6,
              background: filteredExcluded.length ? 'rgba(239, 68, 68, 0.15)' : 'var(--glass-h)',
              color: filteredExcluded.length ? '#f87171' : 'var(--text-dim)'
            }}>
              {filteredExcluded.length}
            </span>
          </div>
        </div>

        {/* Scrollable constrained list */}
        <div style={{
          maxHeight: 260,
          overflowY: 'auto',
          borderRadius: 8,
          background: 'rgba(0, 0, 0, 0.2)',
          border: '1px solid rgba(255, 255, 255, 0.04)',
          display: 'flex',
          flexDirection: 'column'
        }}>
          {filteredExcluded.map(r => (
            <div
              key={r.recording_id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.04)',
                gap: 12
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {r.track.title || 'Unknown title'}
                  <span style={{ fontWeight: 400, color: 'var(--text-dim)' }}> — {r.track.artist || 'Unknown artist'}</span>
                  {r.version && (
                    <span style={{ marginLeft: 6, fontSize: 10, padding: '1px 5px', borderRadius: 4, background: 'var(--glass-h)', color: 'var(--text-dim)' }}>
                      {r.version}
                    </span>
                  )}
                </div>
                {r.sources && r.sources.length > 0 && (
                  <div style={{ fontSize: 10, color: 'var(--text-dim)', marginTop: 2 }}>
                    Sources: {r.sources.join(', ')}
                  </div>
                )}
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => void run(async () => { await onAllow(r.track); await changed(); })}
                style={{ fontSize: 11, padding: '5px 12px', flexShrink: 0 }}
              >
                Allow Again
              </button>
            </div>
          ))}

          {!filteredExcluded.length && !error && (
            <div style={{ padding: '24px 16px', textAlign: 'center', color: 'var(--text-dim)', fontSize: 12 }}>
              {query ? 'No matching excluded recordings found.' : 'No recordings are currently excluded.'}
            </div>
          )}
        </div>
      </div>

      {/* Section 2: Reset Learned Taste */}
      <div style={{
        background: 'rgba(255, 255, 255, 0.02)',
        border: '1px solid var(--glass-border)',
        borderRadius: 12,
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 14
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <RotateCcw size={16} style={{ color: 'var(--accent, var(--studio-cyan))' }} />
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>Reset Learned Taste</span>
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.45 }}>
            Existing listens stop training recommendations. New listens can teach again. Visible history, favorites and exclusions stay intact.
          </div>
        </div>

        {/* Scope selector */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: 0.5 }}>
              Reset Scope
            </span>
          </div>
          <div className="theme-mode-segmented" style={{ width: 'fit-content' }}>
            <button
              type="button"
              className={`theme-mode-option ${scope === 'recordings' ? 'active' : ''}`}
              disabled={busy}
              onClick={() => { setScope('recordings'); setPreview(null); }}
            >
              <span>Selected recordings</span>
            </button>
            <button
              type="button"
              className={`theme-mode-option ${scope === 'dates' ? 'active' : ''}`}
              disabled={busy}
              onClick={() => { setScope('dates'); setPreview(null); }}
            >
              <span>Date range (UTC)</span>
            </button>
            <button
              type="button"
              className={`theme-mode-option ${scope === 'all' ? 'active' : ''}`}
              disabled={busy}
              onClick={() => { setScope('all'); setPreview(null); }}
            >
              <span>All learned history</span>
            </button>
          </div>
        </div>

        {/* Scope: recordings */}
        {scope === 'recordings' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy || !filteredRecordings.length}
                  onClick={selectAll}
                  style={{ fontSize: 11, padding: '4px 10px' }}
                >
                  Select All
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy || !selected.length}
                  onClick={clearSelection}
                  style={{ fontSize: 11, padding: '4px 10px' }}
                >
                  Clear
                </button>
              </div>
              <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                {selected.length} of {filteredRecordings.length} selected
              </span>
            </div>

            {/* Constrained scrollable list */}
            <div style={{
              maxHeight: 260,
              overflowY: 'auto',
              borderRadius: 8,
              background: 'rgba(0, 0, 0, 0.2)',
              border: '1px solid rgba(255, 255, 255, 0.04)',
              display: 'flex',
              flexDirection: 'column'
            }}>
              {filteredRecordings.map(r => {
                const isChecked = selected.includes(r.recording_id);
                return (
                  <label
                    key={r.recording_id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 12px',
                      borderBottom: '1px solid rgba(255, 255, 255, 0.03)',
                      cursor: 'pointer',
                      userSelect: 'none',
                      background: isChecked ? 'rgba(var(--accent-rgb), 0.06)' : 'transparent',
                      transition: 'background 0.15s ease'
                    }}
                  >
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={isChecked}
                      onChange={e => {
                        setSelected(e.target.checked ? [...selected, r.recording_id] : selected.filter(id => id !== r.recording_id));
                        setPreview(null);
                      }}
                      style={{ accentColor: 'var(--accent, var(--studio-cyan))', cursor: 'pointer' }}
                    />
                    <div style={{ minWidth: 0, flex: 1, fontSize: 12 }}>
                      <span style={{ fontWeight: 600, color: 'var(--text)' }}>{r.track.title || 'Unknown title'}</span>
                      <span style={{ color: 'var(--text-dim)' }}> — {r.track.artist || 'Unknown artist'}</span>
                      {r.version && (
                        <span style={{ marginLeft: 6, fontSize: 10, padding: '1px 4px', borderRadius: 4, background: 'var(--glass-h)', color: 'var(--text-dim)' }}>
                          {r.version}
                        </span>
                      )}
                      {r.sources && r.sources.length > 0 && (
                        <span style={{ marginLeft: 6, fontSize: 10, color: 'var(--text-dim)', opacity: 0.7 }}>
                          ({r.sources.join(', ')})
                        </span>
                      )}
                    </div>
                  </label>
                );
              })}

              {!filteredRecordings.length && (
                <div style={{ padding: '24px 16px', textAlign: 'center', color: 'var(--text-dim)', fontSize: 12 }}>
                  {query ? 'No matching recordings found.' : 'No recommendation recordings available.'}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Scope: dates */}
        {scope === 'dates' && (
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--text-dim)' }}>
              From (UTC)
              <input
                type="date"
                disabled={busy}
                value={start}
                onChange={e => { setStart(e.target.value); setPreview(null); }}
                style={{
                  background: 'rgba(0, 0, 0, 0.25)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--text)',
                  padding: '6px 10px',
                  borderRadius: 8,
                  fontSize: 12,
                  fontFamily: 'inherit'
                }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--text-dim)' }}>
              Through (UTC)
              <input
                type="date"
                disabled={busy}
                value={end}
                onChange={e => { setEnd(e.target.value); setPreview(null); }}
                style={{
                  background: 'rgba(0, 0, 0, 0.25)',
                  border: '1px solid var(--glass-border)',
                  color: 'var(--text)',
                  padding: '6px 10px',
                  borderRadius: 8,
                  fontSize: 12,
                  fontFamily: 'inherit'
                }}
              />
            </label>
          </div>
        )}

        {/* Action Button: Preview */}
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 4 }}>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || (scope === 'recordings' && selected.length === 0)}
            onClick={() => void run(makePreview)}
            style={{ fontSize: 12, padding: '7px 16px' }}
          >
            Preview Affected Listens
          </button>
        </div>

        {/* Preview Callout & Reset Confirmation */}
        {preview && (
          <div style={{
            background: 'rgba(var(--accent-rgb), 0.08)',
            border: '1px solid rgba(var(--accent-rgb), 0.25)',
            borderRadius: 10,
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            flexWrap: 'wrap'
          }}>
            <div style={{ fontSize: 12, color: 'var(--text)' }}>
              <strong>{preview.result.count}</strong> listens will be removed from learned taste. A rollback backup is required before applying.
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy || !preview.result.count}
              onClick={() => void run(applyReset)}
              style={{
                fontSize: 12,
                padding: '6px 14px',
                borderColor: 'var(--accent)',
                color: 'var(--text)'
              }}
            >
              Save Rollback & Reset Taste
            </button>
          </div>
        )}
      </div>

      {/* Notifications / Alerts */}
      {error && (
        <div role="alert" style={{
          background: 'rgba(239, 68, 68, 0.1)',
          border: '1px solid rgba(239, 68, 68, 0.3)',
          borderRadius: 10,
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          color: '#f87171',
          fontSize: 12,
          gap: 12
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={() => void run(load)}
            style={{ fontSize: 11, padding: '3px 10px', color: '#f87171', borderColor: 'rgba(239, 68, 68, 0.4)' }}
          >
            Retry
          </button>
        </div>
      )}

      {message && (
        <div role="status" style={{
          background: 'rgba(16, 185, 129, 0.1)',
          border: '1px solid rgba(16, 185, 129, 0.3)',
          borderRadius: 10,
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          color: '#34d399',
          fontSize: 12
        }}>
          <CheckCircle2 size={16} />
          <span>{message}</span>
        </div>
      )}
    </section>
  );
}
