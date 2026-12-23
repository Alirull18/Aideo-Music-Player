import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { useStore } from '../store';

const TRACK_PATH = 'C:/Music/test-song.flac';

describe('Smooth playback position and snap-back prevention in pollStatus', () => {
  beforeEach(() => {
    localStorage.clear();
    useStore.setState({
      currentTrack: {
        id: 1,
        path: TRACK_PATH,
        title: 'Test Song',
        artist: 'Test Artist',
        duration: 240,
      } as any,
      playback: {
        ...useStore.getState().playback,
        status: 'Playing',
        current_track: TRACK_PATH,
        position_secs: 114.0, // 1:54
        last_seek_time: 0,
        last_skip_time: 0,
      },
    });
  });

  afterEach(() => {
    const m = vi.mocked(invoke);
    m.mockReset();
    m.mockResolvedValue(null);
  });

  it('reconciles an ahead-of-backend display to the native audio clock', async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === 'get_playback_status') {
        return {
          status: 'Playing',
          current_track: TRACK_PATH,
          position_secs: 113.2,
          volume: 1,
        };
      }
      return null;
    });

    await useStore.getState().pollStatus();

    const s = useStore.getState();
    expect(s.playback.position_secs).toBe(113.2);
  });

  it('reconciles accumulated display drift instead of retaining unplayed time', async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === 'get_playback_status') {
        return {
          status: 'Playing',
          current_track: TRACK_PATH,
          position_secs: 112.0,
          volume: 1,
        };
      }
      return null;
    });

    await useStore.getState().pollStatus();

    const s = useStore.getState();
    expect(s.playback.position_secs).toBe(112.0);
  });

  it('immediately accepts backward seek when user explicitly seeks', async () => {
    useStore.setState({
      playback: {
        ...useStore.getState().playback,
        last_seek_time: Date.now(),
        position_secs: 50.0,
      }
    });

    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === 'get_playback_status') {
        return {
          status: 'Playing',
          current_track: TRACK_PATH,
          position_secs: 50.0,
          volume: 1,
        };
      }
      return null;
    });

    await useStore.getState().pollStatus();

    const s = useStore.getState();
    expect(s.playback.position_secs).toBe(50.0);
  });

  it('correctly accepts genuine large seeks (e.g. jumped from 114s to 30s)', async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === 'get_playback_status') {
        return {
          status: 'Playing',
          current_track: TRACK_PATH,
          position_secs: 30.0,
          volume: 1,
        };
      }
      return null;
    });

    await useStore.getState().pollStatus();

    const s = useStore.getState();
    expect(s.playback.position_secs).toBe(30.0);
  });

  it('correctly accepts forward jumps (e.g. skipped forward to 150s)', async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === 'get_playback_status') {
        return {
          status: 'Playing',
          current_track: TRACK_PATH,
          position_secs: 150.0,
          volume: 1,
        };
      }
      return null;
    });

    await useStore.getState().pollStatus();

    const s = useStore.getState();
    expect(s.playback.position_secs).toBe(150.0);
  });
});
