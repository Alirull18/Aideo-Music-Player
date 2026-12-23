import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store';
import { invoke } from '@tauri-apps/api/core';

// Views that select primitives (not `s.playback`) must not re-render on position ticks.
describe('playback clock isolation', () => {
  it('50 position ticks re-render the clock leaf but not a primitive-selector view', () => {
    let viewRenders = 0;
    let leafRenders = 0;

    renderHook(() => {
      viewRenders += 1;
      return useStore(
        useShallow((s) => ({
          status: s.playback.status,
          exclusive: s.playback.exclusive,
          path: s.playback.effective_audio_path,
        })),
      );
    });
    renderHook(() => {
      leafRenders += 1;
      return useStore((s) => s.playback.position_secs);
    });

    const viewBefore = viewRenders;
    const leafBefore = leafRenders;
    for (let i = 1; i <= 50; i++) {
      act(() => {
        useStore.setState((s) => ({ playback: { ...s.playback, position_secs: i * 0.1 } }));
      });
    }

    expect(viewRenders - viewBefore).toBe(0);
    expect(leafRenders - leafBefore).toBe(50);
  });
});

describe('native playback telemetry', () => {
  const saved = useStore.getState();
  const url = 'http://127.0.0.1:58131/audio.wav';
  beforeEach(() => {
    useStore.setState({
      chromecast_connected: false, upnp_connected: false, currentAttemptId: 'current', playbackError: null,
      currentHistoryId: null, scrobbleEnabled: false, listenbrainzEnabled: false,
      currentTrack: { id: 1, path: 'addon:fixture:tone', title: 'Tone', artist: 'Fixture', duration: 30, format: 'WAV', lyric_offset: 0 },
      playback: { ...saved.playback, status: 'Playing', current_track: url, attempt_id: 'current',
        position_secs: 1.5, backend_position_secs: 0, is_buffering: true, volume: 0, last_stop_time: 0 },
    });
  });
  afterEach(() => { useStore.setState(saved, true); vi.mocked(invoke).mockReset(); });

  function nativeStatus(overrides: Record<string, unknown> = {}) {
    return { ...useStore.getState().playback, position_secs: 0, attempt_id: 'current', is_buffering: false, ...overrides };
  }

  it('accepts readiness at zero without retaining an interpolated position', async () => {
    vi.mocked(invoke).mockResolvedValue(nativeStatus());
    await useStore.getState().pollStatus();
    expect(useStore.getState().playback).toMatchObject({ is_buffering: false, position_secs: 0, backend_position_secs: 0, volume: 0 });
  });

  it('does not accept same-path status belonging to a previous attempt', async () => {
    vi.mocked(invoke).mockResolvedValue(nativeStatus({ attempt_id: 'old', position_secs: 9 }));
    await useStore.getState().pollStatus();
    expect(useStore.getState().playback).toMatchObject({ is_buffering: true, position_secs: 1.5, attempt_id: 'current' });
  });

  it('publishes native clock changes smaller than the old display threshold while muted', async () => {
    useStore.setState(s => ({ playback: { ...s.playback, position_secs: 0, is_buffering: false } }));
    vi.mocked(invoke).mockResolvedValue(nativeStatus({ position_secs: 0.04 }));
    await useStore.getState().pollStatus();
    expect(useStore.getState().playback).toMatchObject({ position_secs: 0.04, backend_position_secs: 0.04, volume: 0 });
  });
});
