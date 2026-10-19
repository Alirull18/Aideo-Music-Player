import { describe, it, expect, beforeEach } from 'vitest';
import { useStore } from '../store';
import { safeGetStorage } from '../utils/storage';
import { matchesSourceFilter } from '../components/aideo/LiquidGlassHome';

describe('Legacy UI Mode & Liquid Glass Suite', () => {
  beforeEach(() => {
    localStorage.clear();
    // Reset store to default state
    useStore.getState().setLegacyUiMode(false);
  });

  it('defaults to modern Liquid Glass mode when no storage exists', () => {
    const state = useStore.getState();
    expect(state.legacyUiMode).toBe(false);
    expect(state.aideoPageDesign).toBe('liquid');
    expect(state.theaterModeDesign).toBe('liquid');
    expect(state.playerBarDesign).toBe('liquid');
    expect(state.libraryDesign).toBe('liquid');
  });

  it('switches to legacy mode and restores classic layouts', () => {
    const { setLegacyUiMode } = useStore.getState();

    setLegacyUiMode(true);
    const state = useStore.getState();
    expect(state.legacyUiMode).toBe(true);
    expect(safeGetStorage('aideo-legacy-ui-mode')).toBe('true');
    expect(state.aideoPageDesign).toBe('classic');
    expect(state.theaterModeDesign).toBe('stage');
    expect(state.playerBarDesign).toBe('classic');
    expect(state.libraryDesign).toBe('classic');
  });

  it('preserves user custom classic selections when switching between modern and legacy modes', () => {
    const store = useStore.getState();

    // Enable legacy mode first
    store.setLegacyUiMode(true);

    // Customize legacy designs
    store.setAideoPageDesign('editorial');
    store.setTheaterModeDesign('zen');
    store.setPlayerBarDesign('waveform');
    store.setLibraryDesign('crate');

    expect(useStore.getState().aideoPageDesign).toBe('editorial');
    expect(useStore.getState().theaterModeDesign).toBe('zen');
    expect(useStore.getState().playerBarDesign).toBe('waveform');
    expect(useStore.getState().libraryDesign).toBe('crate');

    // Switch back to modern Liquid Glass
    store.setLegacyUiMode(false);
    const modernState = useStore.getState();
    expect(modernState.legacyUiMode).toBe(false);
    expect(modernState.aideoPageDesign).toBe('liquid');
    expect(modernState.theaterModeDesign).toBe('liquid');
    expect(modernState.playerBarDesign).toBe('liquid');
    expect(modernState.libraryDesign).toBe('liquid');

    // Re-enable legacy mode: custom classic layouts should be restored
    store.setLegacyUiMode(true);
    const restoredState = useStore.getState();
    expect(restoredState.legacyUiMode).toBe(true);
    expect(restoredState.aideoPageDesign).toBe('editorial');
    expect(restoredState.theaterModeDesign).toBe('zen');
    expect(restoredState.playerBarDesign).toBe('waveform');
    expect(restoredState.libraryDesign).toBe('crate');
  });

  describe('Source Filtering (matchesSourceFilter)', () => {
    it('accurately matches local hi-res tracks and excludes external streaming services', () => {
      const localTrack = {
        id: 'loc-1',
        title: 'Local Symphony',
        artist: 'Orchestra',
        path: 'C:\\Music\\symphony.flac',
        is_local: true,
        format: 'FLAC',
      };
      expect(matchesSourceFilter(localTrack, 'all')).toBe(true);
      expect(matchesSourceFilter(localTrack, 'local')).toBe(true);
      expect(matchesSourceFilter(localTrack, 'tidal')).toBe(false);
      expect(matchesSourceFilter(localTrack, 'qobuz')).toBe(false);
      expect(matchesSourceFilter(localTrack, 'youtube')).toBe(false);
    });

    it('accurately matches Tidal FLAC tracks and does not misclassify them as local', () => {
      const tidalTrack = {
        id: 'tidal-12345',
        title: 'Tidal Stream',
        artist: 'Artist',
        provider: 'tidal',
        format: 'FLAC',
        url: 'https://tidal.com/track/12345',
      };
      expect(matchesSourceFilter(tidalTrack, 'all')).toBe(true);
      expect(matchesSourceFilter(tidalTrack, 'tidal')).toBe(true);
      expect(matchesSourceFilter(tidalTrack, 'local')).toBe(false);
      expect(matchesSourceFilter(tidalTrack, 'youtube')).toBe(false);
    });

    it('accurately matches Qobuz tracks and does not misclassify them as local', () => {
      const qobuzTrack = {
        id: 'qobuz-67890',
        title: 'Qobuz Hi-Res',
        artist: 'Virtuoso',
        provider: 'qobuz',
        format: '24-Bit FLAC',
        url: 'https://qobuz.com/track/67890',
      };
      expect(matchesSourceFilter(qobuzTrack, 'all')).toBe(true);
      expect(matchesSourceFilter(qobuzTrack, 'qobuz')).toBe(true);
      expect(matchesSourceFilter(qobuzTrack, 'local')).toBe(false);
      expect(matchesSourceFilter(qobuzTrack, 'tidal')).toBe(false);
    });

    it('accurately matches YouTube web tracks', () => {
      const ytTrack = {
        id: 'yt-abcde',
        title: 'YouTube Live',
        artist: 'Creator',
        provider: 'youtube',
        url: 'https://www.youtube.com/watch?v=abcde',
      };
      expect(matchesSourceFilter(ytTrack, 'all')).toBe(true);
      expect(matchesSourceFilter(ytTrack, 'youtube')).toBe(true);
      expect(matchesSourceFilter(ytTrack, 'local')).toBe(false);
      expect(matchesSourceFilter(ytTrack, 'tidal')).toBe(false);
    });
  });
});
