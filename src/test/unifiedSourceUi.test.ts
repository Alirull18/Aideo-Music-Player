import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { SourceMenu } from '../components/SourceMenu';
import { UnifiedSearchResults } from '../components/UnifiedSearchResults';
import { AideoView } from '../components/AideoView';
import { useStore, type Track } from '../store';
import { groupRecordings } from '../utils/unifiedSources';

const ADDON = 'com.test.mock';
const addonInfo = { id: ADDON, name: 'Mock', version: '1.0.0', origin: 'https://example.com', resources: ['search', 'stream'] };
const track: Track = { id: 1, path: `${ADDON}:123`, title: 'Song', artist: 'Artist', duration: 180, format: 'Addon', lyric_offset: 0,
  playlist_entry_id: 12, source_context: { recording_id: 'recording', sources: [{ provider: 'addon', id: `${ADDON}:123` }, { provider: 'youtube', id: 'abcdefghijk' }], selection: { mode: 'auto' } } };
const localTrack: Track = { id: 2, path: 'C:/Music/song.flac', title: 'Song', artist: 'Artist', album: 'Album', duration: 180, format: 'FLAC', lyric_offset: 0 };
const youtubeTrack: Track = { id: -1, path: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Song (Official Audio)', artist: 'Artist', duration: 181, format: 'YouTube Direct', lyric_offset: 0 };

const sourceSearchResult = (cmd: string) => {
  if (cmd === 'search_local_sources') return [localTrack];
  if (cmd === 'search_youtube') return [{ id: 'abcdefghijk', url: youtubeTrack.path, title: youtubeTrack.title, artist: youtubeTrack.artist, duration: youtubeTrack.duration }];
  if (cmd === 'addon_search') return [{ id: `${ADDON}:123`, title: 'Song', artist: 'Artist', album: 'Album', duration: 180, recording_evidence: { isrc: 'USAAA2600001', upc: '0123456789012' }, catalog_quality: { lossless: true } }];
  return null;
};

describe('Unified source controls', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(invoke).mockReset().mockImplementation(async cmd => String(cmd).includes('search') ? [] : null);
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    useStore.setState({ tracks: [track], queue: [], currentTrack: null, addons: [addonInfo] });
  });
  afterEach(cleanup);

  it('saves an explicit source by entry ID and supports returning to Auto', async () => {
    render(createElement(SourceMenu, { track }));
    fireEvent.click(screen.getByRole('button', { name: 'Other sources' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Webstream/ })).toBeEnabled());
    expect(screen.getByRole('dialog')).toHaveAttribute('open');
    fireEvent.click(screen.getByRole('button', { name: /^Webstream/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(invoke).toHaveBeenCalledWith('update_playlist_source', expect.objectContaining({ entryId: 12, sourceContext: expect.objectContaining({ selection: { mode: 'explicit', source: { provider: 'youtube', id: 'abcdefghijk' } } }) }));
    cleanup();
    render(createElement(SourceMenu, { track: useStore.getState().tracks[0] }));
    fireEvent.click(screen.getByRole('button', { name: 'Other sources' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Auto/ })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /Auto/ }));
    await waitFor(() => expect(useStore.getState().tracks[0].source_context?.selection.mode).toBe('auto'));
  });

  it('switches the playing recording to the selected source at the current position', async () => {
    const current = { ...track, active_source: track.source_context!.sources[0] };
    const play = vi.spyOn(useStore.getState(), 'playTrack').mockResolvedValue(undefined);
    useStore.setState({
      currentTrack: current,
      playback: { ...useStore.getState().playback, status: 'Playing', position_secs: 83 },
    });

    render(createElement(SourceMenu, { track: current }));
    fireEvent.click(screen.getByRole('button', { name: 'Other sources' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Webstream/ })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /^Webstream/ }));

    await waitFor(() => expect(play).toHaveBeenCalledWith(
      expect.objectContaining({ source_context: expect.objectContaining({ selection: { mode: 'explicit', source: { provider: 'youtube', id: 'abcdefghijk' } } }) }),
      true,
      false,
      undefined,
      83,
      true,
    ));
    play.mockRestore();
  });

  it('does not restart an old track if playback changes while the source choice is saving', async () => {
    let finishSave!: () => void;
    vi.mocked(invoke).mockImplementation(async cmd => {
      if (cmd === 'update_playlist_source') return new Promise<void>(resolve => { finishSave = resolve; });
      return sourceSearchResult(String(cmd));
    });
    const current = { ...track, active_source: track.source_context!.sources[0] };
    const play = vi.spyOn(useStore.getState(), 'playTrack').mockResolvedValue(undefined);
    useStore.setState({ currentTrack: current, playback: { ...useStore.getState().playback, status: 'Playing', position_secs: 83 } });

    render(createElement(SourceMenu, { track: current }));
    fireEvent.click(screen.getByRole('button', { name: 'Other sources' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Webstream/ })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /^Webstream/ }));
    await waitFor(() => expect(finishSave).toBeTypeOf('function'));
    useStore.setState({ currentTrack: localTrack, playback: { ...useStore.getState().playback, position_secs: 91 } });
    finishSave();

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(play).not.toHaveBeenCalled();
    play.mockRestore();
  });

  it('keeps the dialog open with an actionable error when persistence fails', async () => {
    vi.mocked(invoke).mockImplementation(async cmd => {
      if (cmd === 'update_playlist_source') throw new Error('Database unavailable');
      return [];
    });
    render(createElement(SourceMenu, { track }));
    fireEvent.click(screen.getByRole('button', { name: 'Other sources' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Webstream/ })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /^Webstream/ }));
    expect(await screen.findByText(/Could not save source choice/)).toBeVisible();
    expect(useStore.getState().tracks[0].source_context?.selection.mode).toBe('auto');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    ['local file', localTrack, /^Webstream/],
    ['web stream', youtubeTrack, /^Local file/],
  ])('discovers other sources when opened from a %s', async (_name, sourceTrack, expectedSource) => {
    vi.mocked(invoke).mockImplementation(async cmd => sourceSearchResult(String(cmd)));
    useStore.setState({ tracks: [sourceTrack], appMode: 'hybrid' });
    render(createElement(SourceMenu, { track: sourceTrack }));
    fireEvent.click(screen.getByRole('button', { name: 'Other sources' }));
    await waitFor(() => expect(screen.getByRole('button', { name: expectedSource })).toBeEnabled());
  });

  it.each([
    [localTrack, /^Local file/],
    [youtubeTrack, /^Webstream/],
    [{ ...track, source_context: undefined }, /^Addon/],
  ])(
    'offers local and Webstream copies plus its own source from $format across album releases', async (sourceTrack, ownSource) => {
      vi.mocked(invoke).mockImplementation(async cmd => {
        const result = sourceSearchResult(String(cmd));
        return cmd === 'search_local_sources' ? (result as Track[]).map(copy => ({ ...copy, album: 'Another album' })) : result;
      });
      useStore.setState({ appMode: 'hybrid' });
      render(createElement(SourceMenu, { track: sourceTrack }));
      fireEvent.click(screen.getByRole('button', { name: 'Other sources' }));
      await waitFor(() => expect(screen.queryByText('Checking available copies...')).toBeNull());
      for (const name of [/^Local file/, ownSource, /^Webstream/]) {
        expect(screen.getByRole('button', { name })).toBeEnabled();
      }
    },
  );

  it('shows completed results alongside pending and failed sources', () => {
    const play = vi.spyOn(useStore.getState(), 'playTrack').mockResolvedValue(undefined);
    render(createElement(UnifiedSearchResults, { result: { tracks: [track], pending: ['youtube'], errors: { local: 'Offline' } } }));
    expect(screen.getByText('Searching youtube...')).toBeVisible();
    expect(screen.getByText(/Could not search local/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Play Song by Artist' }));
    expect(play).toHaveBeenCalledWith(track);
    play.mockRestore();
  });

  it('keeps one row and all source names when a later provider arrives during playback', () => {
    const local = groupRecordings([localTrack], 'Song')[0];
    useStore.setState({ currentTrack: { ...local, active_source: local.source_context!.sources[0] } });
    const { rerender } = render(createElement(UnifiedSearchResults, {
      result: { tracks: [local], pending: ['youtube'], errors: {} },
    }));
    const tracks = groupRecordings([localTrack, { ...youtubeTrack, duration: 195 }], 'Song');
    rerender(createElement(UnifiedSearchResults, { result: { tracks, pending: [], errors: {} } }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('Local file / Webstream')).toBeVisible();
    expect(screen.getByText('Playing from Local file')).toBeVisible();
  });

  it.each(['classic', 'command', 'editorial', 'stage'] as const)('unifies home sources without provider shelves or artwork outlines in %s', async aideoPageDesign => {
    const hub = {
      recommendations: [{ id: 'abcdefghijk', url: youtubeTrack.path, title: 'Song', artist: 'Artist', cover_url: null, duration_raw: '3:01' }],
      global_charts: [], mixed_for_you: [],
    };
    vi.mocked(invoke).mockImplementation(async (cmd, args: any) => {
      if (cmd === 'get_cached_discovery_hub' || cmd === 'get_personalized_discovery_hub') return hub;
      if (cmd === 'get_recommendations') {
        const chosen = args.request.candidates.find((candidate: Track) => candidate.path === youtubeTrack.path);
        return { tracks: chosen ? [{ ...chosen, source_context: undefined }] : [], generation: args.request.generation, reasons: {} };
      }
      return String(cmd).includes('search') ? [] : null;
    });
    useStore.setState({ tracks: [localTrack], discoveryData: hub, aideoPageDesign, appMode: 'hybrid', isLoadingRecs: false });
    const play = vi.spyOn(useStore.getState(), 'playTrack').mockResolvedValue(undefined);
    const { container } = render(createElement(AideoView));
    await waitFor(() => expect(container.querySelector('.discovery-grid-play-circle, .discovery-play-circle, .ah-play-btn')).not.toBeNull());
    expect(vi.mocked(invoke).mock.calls.some(([cmd]) => String(cmd).includes('tidal'))).toBe(false);
    expect(screen.queryByText('Tidal HiFi')).toBeNull();
    expect(screen.queryByText('Lossless Picks')).toBeNull();
    expect(container.querySelector('[style*="0 0 0 2px"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change source for Song' })).toBeNull();
    expect(container.querySelector('.home-song-sources')).toBeNull();
    expect(play).not.toHaveBeenCalled();
    const playButton = container.querySelector('.discovery-grid-play-circle, .discovery-play-circle, .ah-play-btn');
    expect(playButton).not.toBeNull();
    fireEvent.click(playButton!);
    await waitFor(() => expect(play).toHaveBeenCalledWith(expect.objectContaining({ source_context: expect.objectContaining({ sources: expect.arrayContaining([expect.objectContaining({ provider: 'youtube' }), expect.objectContaining({ provider: 'local' })]) }) })));
    play.mockRestore();
  });

  it('connects the classic All sources search to unified provider results', async () => {
    vi.mocked(invoke).mockImplementation(async cmd => sourceSearchResult(String(cmd)));
    useStore.setState({
      tracks: [localTrack],
      aideoPageDesign: 'classic',
      appMode: 'hybrid',
      addons: [addonInfo],
    });

    render(createElement(AideoView));
    fireEvent.click(screen.getByText('Source filter: All sources'));
    expect(screen.getByRole('button', { name: 'All sources' })).toBeVisible();
    const input = screen.getByPlaceholderText('Search songs, artists, or paste a link...');
    fireEvent.change(input, { target: { value: 'Song Artist' } });
    fireEvent.submit(input.closest('form')!);

    expect(await screen.findByRole('region', { name: 'Unified search results' })).toBeVisible();
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('search_local_sources', { query: 'Song Artist' }));
    expect(invoke).toHaveBeenCalledWith('search_youtube', { query: 'Song Artist' });
    expect(invoke).toHaveBeenCalledWith('addon_search', { addonId: ADDON, query: 'Song Artist' });
  });

  it('full search skips internal addons instead of reporting them as unsearchable', async () => {
    const internal = (id: string, resources: string[]) => ({ id, name: id, version: '1', origin: 'internal', resources, builtin: true, enabled: true });
    vi.mocked(invoke).mockImplementation(async (cmd, args: any) => {
      if (cmd === 'addon_search' && args.addonId.startsWith('org.aideo.')) throw 'Addon is not installed';
      return sourceSearchResult(String(cmd));
    });
    useStore.setState({
      tracks: [localTrack],
      aideoPageDesign: 'classic',
      appMode: 'hybrid',
      addons: [internal('org.aideo.youtube', ['search', 'stream']), internal('org.aideo.lyrics', ['lyrics']), internal('org.aideo.translation', ['translate']), addonInfo],
    });

    render(createElement(AideoView));
    const input = screen.getByPlaceholderText('Search songs, artists, or paste a link...');
    fireEvent.change(input, { target: { value: 'Song Artist' } });
    fireEvent.submit(input.closest('form')!);

    expect(await screen.findByRole('region', { name: 'Unified search results' })).toBeVisible();
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('addon_search', { addonId: ADDON, query: 'Song Artist' }));
    const searched = vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === 'addon_search').map(([, args]: any) => args.addonId);
    expect(searched).not.toContain('org.aideo.youtube');
    expect(searched).not.toContain('org.aideo.lyrics');
    expect(searched).not.toContain('org.aideo.translation');
    expect(screen.queryByText(/Could not search/)).toBeNull();
  });

  it('SourceMenu uses sourceRegistry immediately without dispatching duplicate searches', async () => {
    const testTrack: Track = {
      id: 55,
      path: 'C:/music/test.flac',
      title: 'Known Song',
      artist: 'Known Artist',
      duration: 180,
      format: 'FLAC',
      lyric_offset: 0,
      source_context: {
        recording_id: 'rec_known_55',
        sources: [
          { provider: 'local', id: 'C:/music/test.flac' },
          { provider: 'addon', id: `${ADDON}:55` },
        ],
        selection: { mode: 'auto' },
      },
    };

    useStore.setState({
      sourceRegistry: {
        rec_known_55: testTrack.source_context!,
      },
    });

    const searchSpy = vi.fn();
    vi.mocked(invoke).mockImplementation(async cmd => {
      if (String(cmd).includes('search')) searchSpy(cmd);
      return [];
    });

    render(createElement(SourceMenu, { track: testTrack, compact: true }));
    const btn = screen.getByRole('button', { name: 'Change source for Known Song' });
    fireEvent.click(btn);

    // Dialog should open immediately with options populated
    expect(await screen.findByRole('dialog')).toBeVisible();
    expect(screen.getByRole('button', { name: /^Addon/ })).toBeVisible();
    expect(screen.getByRole('button', { name: /Local file/ })).toBeVisible();

    // No background provider search was dispatched
    expect(searchSpy).not.toHaveBeenCalled();
  });

  it('Quick search unifies local and web providers and handles quick track playback', async () => {
    vi.mocked(invoke).mockImplementation(async cmd => sourceSearchResult(String(cmd)));
    const play = vi.spyOn(useStore.getState(), 'playTrack').mockResolvedValue(undefined);

    useStore.setState({
      tracks: [localTrack],
      aideoPageDesign: 'classic',
      appMode: 'hybrid',
    });

    render(createElement(AideoView));
    const input = screen.getByPlaceholderText('Search songs, artists, or paste a link...');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Song' } });

    // Quick search dropdown should appear with unified results
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('search_local_sources', { query: 'Song' });
      expect(invoke).toHaveBeenCalledWith('search_youtube', { query: 'Song' });
    });

    const quickItems = await screen.findAllByText('Song');
    fireEvent.click(quickItems[0]);

    await waitFor(() => {
      expect(play).toHaveBeenCalledWith(expect.objectContaining({
        title: expect.stringContaining('Song'),
      }));
    });

    play.mockRestore();
  });

  it('SourceMenu displays album metadata and collapses duplicate releases for the same provider', async () => {
    const multiReleaseTrack: Track = {
      id: 99,
      path: `${ADDON}:std_1`,
      title: 'Levitating',
      artist: 'Dua Lipa',
      duration: 203,
      format: 'Addon',
      lyric_offset: 0,
      source_context: {
        recording_id: 'rec_levitating',
        sources: [
          {
            provider: 'addon',
            id: `${ADDON}:std_1`,
            metadata: { title: 'Levitating', artist: 'Dua Lipa', album: 'Future Nostalgia', duration: 203 },
            catalog_quality: { lossless: true },
          },
          {
            provider: 'addon',
            id: `${ADDON}:std_2`,
            metadata: { title: 'Levitating', artist: 'Dua Lipa', album: 'Future Nostalgia', duration: 203 },
            catalog_quality: { lossless: true },
          },
          {
            provider: 'addon',
            id: `${ADDON}:moonlight`,
            metadata: { title: 'Levitating', artist: 'Dua Lipa', album: 'Future Nostalgia (Moonlight Edition)', duration: 203 },
            catalog_quality: { lossless: true },
          },
          {
            provider: 'youtube',
            id: 'yt_mv',
            metadata: { title: 'Dua Lipa - Levitating (Official Music Video)', artist: 'Dua Lipa', duration: 203 },
            catalog_quality: { lossless: false },
          },
        ],
        selection: { mode: 'auto' },
      },
    };

    useStore.setState({
      sourceRegistry: {
        rec_levitating: multiReleaseTrack.source_context!,
      },
    });

    render(createElement(SourceMenu, { track: multiReleaseTrack }));
    fireEvent.click(screen.getByRole('button', { name: 'Other sources' }));

    expect(await screen.findByRole('dialog')).toBeVisible();

    // The two identical Future Nostalgia addon releases should be collapsed into 1
    // Plus 1 Moonlight Edition addon release
    const addonButtons = screen.getAllByRole('button', { name: /^Addon/ });
    expect(addonButtons).toHaveLength(2);

    // Verify album titles are rendered
    expect(screen.getByText('Future Nostalgia')).toBeVisible();
    expect(screen.getByText('Future Nostalgia (Moonlight Edition)')).toBeVisible();

    // Verify YouTube title is rendered
    expect(screen.getByText('Dua Lipa - Levitating (Official Music Video)')).toBeVisible();
  });

  it('supports initialOpen without rendering trigger button and fires onClose when dismissed', async () => {
    const onClose = vi.fn();
    render(createElement(SourceMenu, { track, initialOpen: true, onClose }));

    // Should not render the inline trigger button
    expect(screen.queryByRole('button', { name: 'Other sources' })).toBeNull();

    // Dialog should open automatically
    expect(await screen.findByRole('dialog')).toBeVisible();

    // Clicking close should call onClose
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
