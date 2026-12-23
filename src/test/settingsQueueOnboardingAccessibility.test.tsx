import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsView } from '../components/SettingsView';
import { QueueView } from '../components/QueueView';
import { OnboardingWizard } from '../components/OnboardingWizard';
import { useStore } from '../store';
import type { Track } from '../store/types';

const initialState = useStore.getState();
const track: Track = { id: 1, path: 'C:/Music/keyboard.flac', title: 'Keyboard Song', artist: 'Test Artist', album: 'Test Album', duration: 120, format: 'FLAC', lyric_offset: 0 };

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  useStore.setState({ pendingSettingsTab: null, appMode: 'local', notificationsEnabled: false, osTrackNotificationsEnabled: false, canvasEnabled: true, scanDirs: [] });
});
afterEach(() => { cleanup(); useStore.setState(initialState); vi.unstubAllGlobals(); });

describe('Settings native controls', () => {
  it('exposes every layout card as a named button with selected state', () => {
    const view = render(<SettingsView />);
    expect(view.container.querySelectorAll('.settings-design-card').length).toBeGreaterThan(0);
    for (const card of view.container.querySelectorAll('.settings-design-card')) {
      expect(card.tagName).toBe('BUTTON');
      expect(card).toHaveAccessibleName();
      expect(card).toHaveAttribute('aria-pressed');
    }
    fireEvent.click(screen.getByRole('button', { name: 'Zen Mode' }));
    expect(useStore.getState().theaterModeDesign).toBe('zen');
    const expanded = screen.getByRole('switch', { name: 'Expanded Now Playing Canvas' });
    expect(expanded.tagName).toBe('BUTTON');
    fireEvent.click(expanded);
    expect(useStore.getState().visualizerExpanded).toBe(!initialState.visualizerExpanded);
    expect(screen.getByRole('switch', { name: 'Developer Diagnostics Mode' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Only When in Background or Minimized' })).toBeDisabled();
  });

  it('names every settings slider across tabs and preserves value changes', async () => {
    useStore.setState({ lastfmSessionKey: 'test-session' });
    const view = render(<SettingsView />);
    const tabs = within(view.container.querySelector('.settings-tabs-list') as HTMLElement);
    for (const tab of ['Appearance', 'Scrobbling', 'Audio Engine', 'System']) {
      fireEvent.click(tabs.getByRole('button', { name: tab }));
      await screen.findByRole('button', { name: `Reset ${tab === 'Audio Engine' ? 'audio' : tab.toLowerCase()} to Defaults` });
      for (const slider of screen.queryAllByRole('slider')) expect(slider).toHaveAccessibleName();
    }
    const cache = await screen.findByRole('slider', { name: 'Local Stream Cache Limit' });
    fireEvent.change(cache, { target: { value: '5' } });
    expect(cache).toHaveValue('5');
    fireEvent.click(screen.getByRole('button', { name: 'Library' }));
    const hybrid = await screen.findByRole('button', { name: 'Hybrid Mode' });
    expect(hybrid.tagName).toBe('BUTTON');
    fireEvent.click(hybrid);
    expect(useStore.getState().appMode).toBe('hybrid');
    expect(hybrid).toHaveAttribute('aria-pressed', 'true');
  });

  it.each([
    ['Backup Local to Cloud', 'Confirm Backup to Cloud'],
    ['Restore Cloud to Local', 'Restore Cloud Backup'],
  ])('opens %s as an isolated native modal and restores focus on cancel', async (action, name) => {
    const syncToCloud = vi.fn();
    const syncFromCloud = vi.fn();
    useStore.setState({ user: { id: 'keyboard-test', email: 'keyboard@example.invalid' }, syncing: false, syncToCloud, syncFromCloud });
    render(<SettingsView />);
    fireEvent.click(screen.getByRole('button', { name: 'Account & Sync' }));
    const opener = await screen.findByRole('button', { name: action });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name });
    expect(dialog.tagName).toBe('DIALOG');
    expect(dialog).toHaveAttribute('open');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    if (name === 'Restore Cloud Backup') {
      const liked = within(dialog).getByRole('switch', { name: 'Liked Songs & Streams' });
      fireEvent.click(liked);
      expect(liked).toHaveAttribute('aria-checked', 'false');
    }
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name })).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
    expect(syncToCloud).not.toHaveBeenCalled();
    expect(syncFromCloud).not.toHaveBeenCalled();
  });
});

describe('Queue keyboard playback', () => {
  it.each(['Enter', ' '])('plays the focused row using %j without invoking playback for child controls', key => {
    const playFromQueue = vi.fn();
    const removeFromQueue = vi.fn();
    useStore.setState({ showQueue: true, queue: [track], playFromQueue, removeFromQueue, albumSession: null });
    const view = render(<QueueView />);
    const row = view.container.querySelector<HTMLElement>('[data-queue-index="0"]');
    expect(row).not.toBeNull();
    row?.focus();
    if (!row) throw new Error('Queue row is missing');
    expect(fireEvent.keyDown(row, { key })).toBe(false);
    expect(playFromQueue).toHaveBeenCalledExactlyOnceWith(0);
    const remove = within(row).getByTitle('Remove from queue');
    fireEvent.keyDown(remove, { key });
    expect(playFromQueue).toHaveBeenCalledTimes(1);
    fireEvent.click(remove);
    expect(removeFromQueue).toHaveBeenCalledExactlyOnceWith(0);
  });
});

describe('Onboarding modal keyboard access', () => {
  it('uses a named native modal, native selection controls, and restores the opener', async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function (this: HTMLDialogElement) { this.open = true; });
    const close = vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (this: HTMLDialogElement) { this.open = false; });
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const view = render(<OnboardingWizard />);
    const dialog = screen.getByRole('dialog', { name: 'Set up Aideo' });
    expect(dialog.tagName).toBe('DIALOG');
    expect(showModal).toHaveBeenCalledTimes(1);
    const local = within(dialog).getByRole('button', { name: 'Local File Only Mode' });
    expect(local.tagName).toBe('BUTTON');
    fireEvent.click(local);
    expect(local).toHaveAttribute('aria-pressed', 'true');
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' })); });
    const discord = await within(dialog).findByRole('switch', { name: 'Discord Rich Presence (RPC)' });
    expect(discord.tagName).toBe('BUTTON');
    const checked = discord.getAttribute('aria-checked');
    fireEvent.click(discord);
    expect(discord.getAttribute('aria-checked')).not.toBe(checked);
    expect(dialog.querySelector('button button')).toBeNull();
    expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(false);
    view.unmount();
    expect(close).toHaveBeenCalled();
    expect(opener).toHaveFocus();
    opener.remove();
    showModal.mockRestore();
    close.mockRestore();
  });
});
