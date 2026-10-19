import { useState, useEffect, useCallback } from 'react';
import { useStore } from '../store';
import { useShallow } from 'zustand/react/shallow';
import { motion, AnimatePresence } from 'framer-motion';
import { invoke } from '@tauri-apps/api/core';
import { 
  DownloadCloud, 
  FolderOpen, 
  Trash2, 
  Play, 
  RefreshCw, 
  HardDrive, 
  ListPlus, 
  Search,
  Music,
  Sparkles
} from 'lucide-react';
import { Track } from '../store/types';
import defaultCover from '../assets/default_cover.png';
import { fmt } from '../utils';
import { useDownloadStore } from '../store/downloadStore';
import { DownloadProgress } from './DownloadManager';
import { TrackContextMenu } from './TrackContextMenu';
import { LiquidPageHeader } from './common/LiquidPageHeader';

interface CacheSizeInfo {
  bytes?: number;
  total_bytes?: number;
  mb?: number;
  total_mb?: number;
  formatted?: string;
  count?: number;
  file_count?: number;
  limit_gb?: number;
}

export function DownloadedView() {
  const downloadJobs = useDownloadStore(s => s.jobs);
  const downloadedPaths = useDownloadStore(s => s.paths);
  const [trackMenu, setTrackMenu] = useState<{ track: Track; anchor: { x: number; y: number } } | null>(null);
  const { 
    tracks, 
    playTrack, 
    addToQueue, 
    cachedCloudHashes, 
    fetchCachedCloudHashes,
    batchDownloadProgress,
    loadLibrary
  } = useStore(useShallow(s => ({
    tracks: s.tracks,
    playTrack: s.playTrack,
    addToQueue: s.addToQueue,
    cachedCloudHashes: s.cachedCloudHashes,
    fetchCachedCloudHashes: s.fetchCachedCloudHashes,
    batchDownloadProgress: s.batchDownloadProgress,
    loadLibrary: s.loadLibrary,
  })));

  const uiVersion = useStore((state) => state.uiVersion);
  const legacyUiMode = useStore((state) => state.legacyUiMode);
  const isV2 = uiVersion === 'v2' || (!legacyUiMode && uiVersion !== 'v1-legacy');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'subsonic' | 'downloaded' | 'cached'>('all');
  const [cleaningMissing, setCleaningMissing] = useState(false);

  const [cacheInfo, setCacheInfo] = useState<CacheSizeInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [pruning, setPruning] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const handleCleanMissingTracks = async () => {
    try {
      setCleaningMissing(true);
      const count = await invoke<number>('clean_missing_tracks');
      if (loadLibrary) {
        await loadLibrary();
      }
      await loadCacheInfo();
      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: {
          message: count > 0 ? `Cleaned ${count} missing track${count === 1 ? '' : 's'}` : 'No missing files detected in library',
          type: count > 0 ? 'success' : 'info',
        }
      }));
    } catch (err: any) {
      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: `Clean missing files failed: ${err}`, type: 'error' }
      }));
    } finally {
      setCleaningMissing(false);
    }
  };

  const loadCacheInfo = useCallback(async () => {
    try {
      setLoading(true);
      const info = await invoke<CacheSizeInfo>('get_cache_size_info');
      setCacheInfo(info);
      if (fetchCachedCloudHashes) {
        await fetchCachedCloudHashes();
      }
      if (loadLibrary) {
        await loadLibrary();
      }
    } catch (err) {
      console.error('Failed to load cache info:', err);
    } finally {
      setLoading(false);
    }
  }, [fetchCachedCloudHashes, loadLibrary]);

  useEffect(() => {
    loadCacheInfo();
  }, [loadCacheInfo]);

  const handleOpenFolder = async () => {
    try {
      await invoke('open_cache_folder');
    } catch (err: any) {
      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: `Failed to open folder: ${err}`, type: 'error' }
      }));
    }
  };

  const handlePruneCache = async () => {
    try {
      setPruning(true);
      const info = await invoke<CacheSizeInfo>('get_cache_size_info');
      const limitGb = info.limit_gb;
      if (typeof limitGb !== 'number' || !Number.isFinite(limitGb) || limitGb <= 0) {
        throw new Error('Configured cache limit is unavailable');
      }
      await invoke('prune_cache_to_limit', { limitGb });
      await loadCacheInfo();
      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: `Cache pruned to configured ${limitGb.toFixed(1)} GB limit`, type: 'success' }
      }));
    } catch (err: any) {
      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: `Prune failed: ${err}`, type: 'error' }
      }));
    } finally {
      setPruning(false);
    }
  };

  const handleClearCache = async () => {
    if (!window.confirm("Are you sure you want to delete all cached tracks? This will free disk space but require re-streaming.")) {
      return;
    }
    try {
      setLoading(true);
      await invoke('clear_application_cache');
      await loadCacheInfo();
      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: 'All application cache cleared', type: 'success' }
      }));
    } catch (err: any) {
      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: `Clear failed: ${err}`, type: 'error' }
      }));
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteCachedTrack = async (streamUrl: string) => {
    try {
      await invoke('delete_cached_track', { streamUrl });
      await loadCacheInfo();
      if (loadLibrary) {
        await loadLibrary();
      }
      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: 'Removed track from offline cache', type: 'info' }
      }));
    } catch (err: any) {
      window.dispatchEvent(new CustomEvent('ui-toast', {
        detail: { message: `Delete failed: ${err}`, type: 'error' }
      }));
    }
  };

  // Filter downloaded & cached tracks
  const cachedTracks = (tracks || []).filter((t: Track) => {
    if (!t || !t.path) return false;
    const isLocalDownloaded = /aideo[ _\\/]downloads/i.test(t.path);
    const isStream = t.path.startsWith('http://') || t.path.startsWith('https://') || t.path.startsWith('subsonic:') || t.path.startsWith('jellyfin:');
    const hashes = cachedCloudHashes || [];
    const isCachedStream = isStream && (t.path_hash ? hashes.includes(t.path_hash) : false);
    const isDirectlyCached = Boolean(t.path_hash && hashes.includes(t.path_hash));
    return downloadedPaths.includes(t.path) || isLocalDownloaded || isCachedStream || isDirectlyCached;
  });

  const sourceFilteredTracks = cachedTracks.filter((t: Track) => {
    if (sourceFilter === 'all') return true;
    if (sourceFilter === 'subsonic') return t.path.startsWith('subsonic:') || t.format === 'SUBSONIC';
    if (sourceFilter === 'downloaded') return /aideo[ _\\/]downloads/i.test(t.path) || downloadedPaths.includes(t.path);
    if (sourceFilter === 'cached') return Boolean(t.path_hash && cachedCloudHashes?.includes(t.path_hash));
    return true;
  });

  const filteredTracks = (isV2 ? sourceFilteredTracks : cachedTracks).filter((t: Track) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      (t.title || '').toLowerCase().includes(q) ||
      (t.artist || '').toLowerCase().includes(q) ||
      (t.album || '').toLowerCase().includes(q)
    );
  });

  const maxQuotaMb = (cacheInfo?.limit_gb ?? 0) * 1024;
  const usedMb = cacheInfo 
    ? (cacheInfo.total_mb ?? cacheInfo.mb ?? (cacheInfo.bytes ? cacheInfo.bytes / (1024 * 1024) : (cacheInfo.total_bytes ? cacheInfo.total_bytes / (1024 * 1024) : 0))) 
    : 0;
  const fileCount = cacheInfo ? (cacheInfo.file_count ?? cacheInfo.count ?? 0) : 0;
  const percentUsed = maxQuotaMb > 0 ? Math.min(100, Math.max(0, (usedMb / maxQuotaMb) * 100)) : 0;

  if (!isV2) {
    return (
      <motion.div 
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        transition={{ duration: 0.2 }}
        className="downloaded-view"
        data-scroll-container="true"
        style={{
          height: '100%',
          maxHeight: '100%',
          boxSizing: 'border-box',
          padding: '24px 32px calc(var(--player-h, 90px) + 40px) 32px',
          overflowY: 'auto',
          color: '#fff',
          display: 'flex',
          flexDirection: 'column',
          gap: 24
        }}
      >
        {/* Header Banner */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: 16
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 6 }}>
              <div style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 4px 16px rgba(16, 185, 129, 0.3)'
              }}>
                <DownloadCloud size={22} color="#fff" />
              </div>
              <div>
                <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, letterSpacing: -0.5 }}>
                  Downloaded & Offline Cache
                </h1>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--text-dim)' }}>
                  Downloaded audio files and cached tracks available offline
                </p>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button 
              className="btn btn-secondary" 
              onClick={loadCacheInfo} 
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '8px 14px' }}
            >
              <RefreshCw size={14} className={loading ? 'downloaded-spinner' : ''} />
              Refresh
            </button>
            <button 
              className="btn btn-secondary" 
              onClick={handleOpenFolder}
              style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '8px 14px' }}
            >
              <FolderOpen size={14} />
              Open Cache Folder
            </button>
            <button 
              className="btn btn-secondary" 
              onClick={handlePruneCache}
              disabled={pruning}
              style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '8px 14px' }}
            >
              <HardDrive size={14} />
              Prune to {cacheInfo?.limit_gb?.toFixed(1) ?? 'configured'} GB
            </button>
            <button 
              className="btn" 
              onClick={handleClearCache}
              style={{ 
                display: 'flex', 
                alignItems: 'center', 
                gap: 6, 
                fontSize: 12, 
                padding: '8px 14px',
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#ef4444'
              }}
            >
              <Trash2 size={14} />
              Clear Cache
            </button>
          </div>
        </div>

        {/* Active Batch Download Banner */}
        {downloadJobs.length > 0 && <section className="download-jobs" aria-label="Track downloads">
          <h2>Track downloads</h2>
          {downloadJobs.map(job => <DownloadProgress key={job.id} job={job} />)}
        </section>}
        {trackMenu && <TrackContextMenu track={trackMenu.track} anchor={trackMenu.anchor} onClose={() => setTrackMenu(null)} />}
        <AnimatePresence>
          {batchDownloadProgress && !batchDownloadProgress.is_done && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              style={{
                background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.15) 0%, rgba(6, 182, 212, 0.15) 100%)',
                border: '1px solid rgba(16, 185, 129, 0.4)',
                borderRadius: 16,
                padding: '16px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.2)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <RefreshCw size={18} className="downloaded-spinner" style={{ color: '#10b981' }} />
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>
                      Downloading Album / Playlist ({batchDownloadProgress.completed + 1}/{batchDownloadProgress.total})
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>
                      Current: <strong style={{ color: 'var(--text-main)' }}>{batchDownloadProgress.current_title}</strong>
                    </div>
                  </div>
                </div>
                <span style={{ fontSize: 13, fontWeight: 700, color: '#10b981' }}>
                  {Math.round(batchDownloadProgress.percent)}%
                </span>
              </div>

              <div style={{ width: '100%', height: 6, borderRadius: 3, background: 'rgba(255, 255, 255, 0.1)', overflow: 'hidden' }}>
                <motion.div
                  style={{
                    height: '100%',
                    borderRadius: 3,
                    background: 'linear-gradient(90deg, #10b981, #06b6d4)',
                    width: `${batchDownloadProgress.percent}%`
                  }}
                  transition={{ duration: 0.3 }}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Storage Gauge Card */}
        <div style={{
          background: 'rgba(255, 255, 255, 0.03)',
          border: '1px solid var(--glass-border)',
          borderRadius: 16,
          padding: '20px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <HardDrive size={18} style={{ color: '#10b981' }} />
              <span style={{ fontSize: 14, fontWeight: 600 }}>Storage Utilization</span>
            </div>
            <span style={{ fontSize: 13, color: 'var(--text-dim)' }}>
              {cacheInfo ? `${fileCount} cached audio files (${(usedMb || 0).toFixed(1)} MB)` : 'Scanning cache...'}
            </span>
          </div>

          {/* Progress Bar */}
          <div style={{
            width: '100%',
            height: 8,
            borderRadius: 4,
            background: 'rgba(255, 255, 255, 0.06)',
            overflow: 'hidden'
          }}>
            <motion.div 
              initial={{ width: 0 }}
              animate={{ width: `${percentUsed}%` }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
              style={{
                height: '100%',
                borderRadius: 4,
                background: percentUsed > 80 ? '#ef4444' : 'linear-gradient(90deg, #10b981, #06b6d4)'
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-dim)' }}>
            <span>Used: {usedMb > 1024 ? `${(usedMb / 1024).toFixed(2)} GB` : `${(usedMb || 0).toFixed(1)} MB`}</span>
            <span>Target Quota: {cacheInfo?.limit_gb?.toFixed(1) ?? 'unavailable'} GB</span>
          </div>
        </div>

        {/* Track List Section */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Music size={18} style={{ color: 'var(--accent)' }} />
              <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>
                Available Offline Tracks ({filteredTracks.length})
              </h2>
            </div>

            {/* Search Filter */}
            <div style={{
              position: 'relative',
              width: 260
            }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)' }} />
              <input 
                type="text"
                placeholder="Search downloaded tracks..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{
                  width: '100%',
                  padding: '6px 12px 6px 32px',
                  borderRadius: 8,
                  border: '1px solid var(--glass-border)',
                  background: 'rgba(0, 0, 0, 0.2)',
                  color: '#fff',
                  fontSize: 12,
                  outline: 'none'
                }}
              />
            </div>
          </div>

          {filteredTracks.length === 0 ? (
            <div style={{
              textAlign: 'center',
              padding: '48px 24px',
              background: 'rgba(255, 255, 255, 0.02)',
              borderRadius: 16,
              border: '1px dashed var(--glass-border)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 12
            }}>
              <DownloadCloud size={40} style={{ color: 'var(--text-dim)', opacity: 0.4 }} />
              <div style={{ fontSize: 15, fontWeight: 600 }}>No downloaded tracks found</div>
              <p style={{ fontSize: 12, color: 'var(--text-dim)', maxWidth: 400, margin: 0 }}>
                Play music from Subsonic, Webstream, Tidal, or Qobuz, or use the download button to save it for offline playback.
              </p>
            </div>
          ) : (
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 4
            }}>
              <AnimatePresence>
                {filteredTracks.map((t: Track, idx: number) => (
                  <motion.div
                    key={t.path || t.id || idx}
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: 0.15 }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 16px',
                      borderRadius: 10,
                      border: '1px solid rgba(255, 255, 255, 0.04)',
                      gap: 14
                    }}
                    className="downloaded-row"
                    tabIndex={0}
                    onKeyDown={event => {
                      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                        event.preventDefault(); setTrackMenu({ track: t, anchor: event.currentTarget.getBoundingClientRect() });
                      }
                    }}
                    onContextMenu={event => { event.preventDefault(); setTrackMenu({ track: t, anchor: { x: event.clientX, y: event.clientY } }); }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                      <div style={{
                        width: 40,
                        height: 40,
                        borderRadius: 6,
                        overflow: 'hidden',
                        flexShrink: 0,
                        background: 'rgba(0,0,0,0.3)',
                        position: 'relative'
                      }}>
                        <img 
                          src={t.cover_url || defaultCover} 
                          alt={t.title || 'Track'} 
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          onError={(e) => { (e.target as HTMLImageElement).src = defaultCover; }}
                        />
                      </div>

                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{
                          fontSize: 13,
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          color: '#fff'
                        }}>
                          {t.title || 'Untitled'}
                        </div>
                        <div style={{
                          fontSize: 11,
                          color: 'var(--text-dim)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8
                        }}>
                          <span>{t.artist || 'Unknown Artist'}</span>
                          {t.album && <span>• {t.album}</span>}
                          {t.format && (
                            <span style={{
                              padding: '1px 5px',
                              borderRadius: 4,
                              background: 'rgba(16, 185, 129, 0.15)',
                              color: '#10b981',
                              fontSize: 9,
                              fontWeight: 700
                            }}>
                              {t.format}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 11, color: 'var(--text-dim)', fontVariantNumeric: 'tabular-nums', marginRight: 8 }}>
                        {t.duration ? fmt(t.duration) : '--:--'}
                      </span>
                      <button
                        className="icon-btn"
                        onClick={() => playTrack(t)}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 8,
                          background: 'var(--accent)',
                          border: 'none',
                          color: '#fff',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                        title="Play Track"
                      >
                        <Play size={14} fill="#fff" />
                      </button>
                      <button
                        className="icon-btn"
                        onClick={() => {
                          addToQueue(t);
                          window.dispatchEvent(new CustomEvent('ui-toast', {
                            detail: { message: 'Added to queue', type: 'info' }
                          }));
                        }}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 8,
                          background: 'rgba(255, 255, 255, 0.06)',
                          border: 'none',
                          color: 'var(--text-dim)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                        title="Add to Queue"
                      >
                        <ListPlus size={14} />
                      </button>
                      {!downloadedPaths.includes(t.path) && <button
                        className="icon-btn"
                        onClick={() => handleDeleteCachedTrack(t.path)}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 8,
                          background: 'rgba(239, 68, 68, 0.1)',
                          border: 'none',
                          color: '#ef4444',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                        title="Remove from Cache"
                      >
                        <Trash2 size={14} />
                      </button>}
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>
      </motion.div>
    );
  }

  return (
    <div
      className="downloaded-view v2-downloaded-view"
      data-scroll-container="true"
      style={{
        height: '100%',
        maxHeight: '100%',
        boxSizing: 'border-box',
        overflowY: 'auto',
        color: '#fff',
        display: 'flex',
        flexDirection: 'column',
        paddingBottom: 'calc(var(--player-h, 90px) + 40px)',
      }}
    >
      <LiquidPageHeader
        title="Downloaded & Offline Cache"
        subtitle="Downloaded audio files and cached tracks available offline"
        search={{
          value: searchQuery,
          onChange: setSearchQuery,
          placeholder: 'Search downloaded tracks...',
        }}
        filterChips={[
          { id: 'all', label: 'All Files', count: cachedTracks.length },
          { id: 'subsonic', label: 'Subsonic', count: cachedTracks.filter(t => t.path.startsWith('subsonic:') || t.format === 'SUBSONIC').length },
          { id: 'downloaded', label: 'Local Downloads', count: cachedTracks.filter(t => /aideo[ _\\/]downloads/i.test(t.path) || downloadedPaths.includes(t.path)).length },
          { id: 'cached', label: 'Cached Offline', count: cachedTracks.filter(t => Boolean(t.path_hash && cachedCloudHashes?.includes(t.path_hash))).length },
        ]}
        activeFilter={sourceFilter}
        onFilterChange={(f) => setSourceFilter(f as any)}
        rightActions={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              className="btn btn-secondary v2-pill-button"
              type="button"
              onClick={loadCacheInfo}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, borderRadius: 999, padding: '7px 14px' }}
            >
              <RefreshCw size={13} className={loading ? 'downloaded-spinner' : ''} />
              Refresh
            </button>
            <button
              className="btn btn-secondary v2-pill-button"
              type="button"
              onClick={handleOpenFolder}
              style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, borderRadius: 999, padding: '7px 14px' }}
            >
              <FolderOpen size={13} />
              Open Folder
            </button>
            <button
              className="btn v2-pill-button"
              type="button"
              onClick={handleClearCache}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12.5,
                borderRadius: 999,
                padding: '7px 14px',
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#ef4444',
                cursor: 'pointer',
              }}
            >
              <Trash2 size={13} />
              Clear Cache
            </button>
          </div>
        }
      />

      <div style={{ padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: 24 }}>
        {/* Active Batch Download Banner */}
        {downloadJobs.length > 0 && (
          <section className="download-jobs" aria-label="Track downloads">
            <h2>Track downloads</h2>
            {downloadJobs.map(job => <DownloadProgress key={job.id} job={job} />)}
          </section>
        )}
        {trackMenu && <TrackContextMenu track={trackMenu.track} anchor={trackMenu.anchor} onClose={() => setTrackMenu(null)} />}
        <AnimatePresence>
          {batchDownloadProgress && !batchDownloadProgress.is_done && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              style={{
                background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.15) 0%, rgba(6, 182, 212, 0.15) 100%)',
                border: '1px solid rgba(16, 185, 129, 0.4)',
                borderRadius: 16,
                padding: '16px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.2)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <RefreshCw size={18} className="downloaded-spinner" style={{ color: '#10b981' }} />
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>
                      Downloading Album / Playlist ({batchDownloadProgress.completed + 1}/{batchDownloadProgress.total})
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>
                      Current: <strong style={{ color: 'var(--text-main)' }}>{batchDownloadProgress.current_title}</strong>
                    </div>
                  </div>
                </div>
                <span style={{ fontSize: 13, fontWeight: 700, color: '#10b981' }}>
                  {Math.round(batchDownloadProgress.percent)}%
                </span>
              </div>

              <div style={{ width: '100%', height: 6, borderRadius: 3, background: 'rgba(255, 255, 255, 0.1)', overflow: 'hidden' }}>
                <motion.div
                  style={{
                    height: '100%',
                    borderRadius: 3,
                    background: 'linear-gradient(90deg, #10b981, #06b6d4)',
                    width: `${batchDownloadProgress.percent}%`
                  }}
                  transition={{ duration: 0.3 }}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Storage Summary Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: 16,
          }}
        >
          {/* Card 1: Storage Utilization */}
          <div
            className="v2-surface-card"
            style={{
              padding: '20px 24px',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <HardDrive size={18} style={{ color: '#10b981' }} />
                <span style={{ fontSize: 14, fontWeight: 700 }}>Storage Utilization</span>
              </div>
              <span style={{ fontSize: 12, color: 'var(--text-dim)', fontFamily: "'JetBrains Mono', ui-monospace, monospace" }}>
                {usedMb > 1024 ? `${(usedMb / 1024).toFixed(2)} GB` : `${(usedMb || 0).toFixed(1)} MB`}
              </span>
            </div>

            <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>
              {cacheInfo ? `${fileCount} cached audio files (${(usedMb || 0).toFixed(1)} MB)` : 'Scanning cache...'}
            </div>

            {/* Gauge progress */}
            <div style={{ width: '100%', height: 8, borderRadius: 4, background: 'rgba(255, 255, 255, 0.06)', overflow: 'hidden' }}>
              <motion.div 
                initial={{ width: 0 }}
                animate={{ width: `${percentUsed}%` }}
                transition={{ duration: 0.5, ease: 'easeOut' }}
                style={{
                  height: '100%',
                  borderRadius: 4,
                  background: percentUsed > 80 ? '#ef4444' : 'linear-gradient(90deg, #10b981, #06b6d4)',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-dim)' }}>
              <span>Used: {usedMb > 1024 ? `${(usedMb / 1024).toFixed(2)} GB` : `${(usedMb || 0).toFixed(1)} MB`}</span>
              <span>Quota: {cacheInfo?.limit_gb?.toFixed(1) ?? 'unavailable'} GB</span>
            </div>
          </div>

          {/* Card 2: Cache Policy & Pruning */}
          <div
            className="v2-surface-card"
            style={{
              padding: '20px 24px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <FolderOpen size={18} style={{ color: 'var(--accent, #8b5cf6)' }} />
              <span style={{ fontSize: 14, fontWeight: 700 }}>Cache Policy</span>
            </div>

            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-dim)', lineHeight: 1.5 }}>
              Automatically manages cached streaming files within the configured limit of {cacheInfo?.limit_gb?.toFixed(1) ?? '2.5'} GB.
            </p>

            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <button
                className="btn btn-secondary"
                type="button"
                onClick={handlePruneCache}
                disabled={pruning}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12.5,
                  padding: '8px 14px',
                  borderRadius: 999,
                  fontWeight: 600,
                }}
              >
                <HardDrive size={14} />
                Prune to {cacheInfo?.limit_gb?.toFixed(1) ?? 'configured'} GB
              </button>
            </div>
          </div>

          {/* Card 3: Library Maintenance */}
          <div
            className="v2-surface-card"
            style={{
              padding: '20px 24px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={18} style={{ color: '#06b6d4' }} />
              <span style={{ fontSize: 14, fontWeight: 700 }}>Library Maintenance</span>
            </div>

            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-dim)', lineHeight: 1.5 }}>
              Scan local storage paths and purge database entries for deleted or moved files in 1 click.
            </p>

            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <button
                className="btn btn-secondary"
                type="button"
                onClick={handleCleanMissingTracks}
                disabled={cleaningMissing}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12.5,
                  padding: '8px 14px',
                  borderRadius: 999,
                  fontWeight: 600,
                }}
              >
                <Sparkles size={14} className={cleaningMissing ? 'downloaded-spinner' : ''} />
                {cleaningMissing ? 'Cleaning Missing Files...' : 'Clean Missing Files'}
              </button>
            </div>
          </div>
        </div>

        {/* Track List Section */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Music size={18} style={{ color: 'var(--accent)' }} />
              <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>
                Available Offline Tracks ({filteredTracks.length})
              </h2>
            </div>
          </div>

          {filteredTracks.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '48px 24px',
                background: 'rgba(255, 255, 255, 0.02)',
                borderRadius: 18,
                border: '1px dashed rgba(255, 255, 255, 0.1)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <DownloadCloud size={40} style={{ color: 'var(--text-dim)', opacity: 0.4 }} />
              <div style={{ fontSize: 15, fontWeight: 600 }}>No downloaded tracks found</div>
              <p style={{ fontSize: 12, color: 'var(--text-dim)', maxWidth: 400, margin: 0 }}>
                Play music from Subsonic, Webstream, Tidal, or Qobuz, or use the download button to save it for offline playback.
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <AnimatePresence>
                {filteredTracks.map((t: Track, idx: number) => (
                  <motion.div
                    key={t.path || t.id || idx}
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: 0.15 }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 16px',
                      borderRadius: 12,
                      border: '1px solid rgba(255, 255, 255, 0.04)',
                      gap: 14,
                      background: 'rgba(255, 255, 255, 0.02)',
                      transition: 'all 0.2s cubic-bezier(0.2, 0, 0, 1)',
                    }}
                    className="downloaded-row v2-hover-pill-row"
                    tabIndex={0}
                    onKeyDown={(event) => {
                      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                        event.preventDefault();
                        setTrackMenu({ track: t, anchor: event.currentTarget.getBoundingClientRect() });
                      }
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setTrackMenu({ track: t, anchor: { x: event.clientX, y: event.clientY } });
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          width: 42,
                          height: 42,
                          borderRadius: 10,
                          overflow: 'hidden',
                          flexShrink: 0,
                          background: 'rgba(0,0,0,0.3)',
                          position: 'relative',
                        }}
                      >
                        <img
                          src={t.cover_url || defaultCover}
                          alt={t.title || 'Track'}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          onError={(e) => { (e.target as HTMLImageElement).src = defaultCover; }}
                        />
                      </div>

                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontSize: 13.5,
                            fontWeight: 600,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            color: '#fff',
                          }}
                        >
                          {t.title || 'Untitled'}
                        </div>
                        <div
                          style={{
                            fontSize: 11.5,
                            color: 'var(--text-dim)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                          }}
                        >
                          <span>{t.artist || 'Unknown Artist'}</span>
                          {t.album && <span>• {t.album}</span>}
                          {t.format && (
                            <span
                              style={{
                                padding: '1px 5px',
                                borderRadius: 4,
                                background: 'rgba(16, 185, 129, 0.15)',
                                color: '#10b981',
                                fontSize: 9.5,
                                fontWeight: 700,
                              }}
                            >
                              {t.format}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span
                        style={{
                          fontSize: 11.5,
                          color: 'var(--text-dim)',
                          fontFamily: "'JetBrains Mono', ui-monospace, monospace",
                          fontVariantNumeric: 'tabular-nums',
                          marginRight: 8,
                        }}
                      >
                        {t.duration ? fmt(t.duration) : '--:--'}
                      </span>
                      <button
                        className="icon-btn"
                        onClick={() => playTrack(t)}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 8,
                          background: 'var(--accent, #8b5cf6)',
                          border: 'none',
                          color: '#fff',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                        title="Play Track"
                      >
                        <Play size={14} fill="#fff" />
                      </button>
                      <button
                        className="icon-btn"
                        onClick={() => {
                          addToQueue(t);
                          window.dispatchEvent(new CustomEvent('ui-toast', {
                            detail: { message: 'Added to queue', type: 'info' }
                          }));
                        }}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 8,
                          background: 'rgba(255, 255, 255, 0.06)',
                          border: 'none',
                          color: 'var(--text-dim)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                        title="Add to Queue"
                      >
                        <ListPlus size={14} />
                      </button>
                      {!downloadedPaths.includes(t.path) && (
                        <button
                          className="icon-btn"
                          onClick={() => handleDeleteCachedTrack(t.path)}
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 8,
                            background: 'rgba(239, 68, 68, 0.1)',
                            border: 'none',
                            color: '#ef4444',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                          title="Remove from Cache"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
