import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Sidebar } from '../components/Sidebar';
import { useStore } from '../store';

vi.mock('../components/SmartPlaylistBuilderModal', () => ({ SmartPlaylistBuilderModal: () => null }));

describe('Sidebar navigation accessibility', () => {
  beforeEach(() => {
    useStore.setState({
      view: 'library', appMode: 'hybrid', sidebarCollapsed: false,
      playlists: [], smartPlaylists: [], tracks: [], currentPlaylist: null,
      sidebarNavItems: [{ id: 'library', label: 'Library', visible: true }, { id: 'nowplaying', label: 'Now Playing', visible: true }],
    });
  });
  afterEach(cleanup);

  it('uses keyboard-focusable native buttons for navigation and settings', () => {
    render(<Sidebar />);
    const library = screen.getByRole('button', { name: 'Library' });
    expect(library.tagName).toBe('BUTTON');
    expect(library).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: 'Now Playing' }));
    expect(useStore.getState().view).toBe('nowplaying');
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(useStore.getState().view).toBe('settings');
    expect(screen.getByRole('button', { name: 'Play Stream URL' }).tagName).toBe('BUTTON');
  });

  it('keeps collapsed navigation buttons named', () => {
    useStore.setState({ sidebarCollapsed: true });
    render(<Sidebar />);
    expect(screen.getByRole('button', { name: 'Now Playing' })).toHaveAccessibleName('Now Playing');
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveAccessibleName('Settings');
  });
});
