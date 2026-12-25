/** What the About window says, and whether it is up. */
import { create } from 'zustand';
import type { AppInfo } from '../ipc';

export const useAbout = create<{ info: AppInfo | null; open: boolean }>(() => ({
  info: null,
  open: false,
}));

export const showAbout = (): void => useAbout.setState({ open: true });
export const closeAbout = (): void => useAbout.setState({ open: false });

/** "macOS, Apple silicon". The demo in the browser has no processor to speak of. */
export function systemName({ platform, arch }: Pick<AppInfo, 'platform' | 'arch'>): string {
  const system = { macos: 'macOS', windows: 'Windows', linux: 'Linux' }[platform];
  if (!arch) return system;
  const processor =
    arch === 'aarch64'
      ? platform === 'macos'
        ? 'Apple silicon'
        : 'Arm'
      : arch === 'x86_64'
        ? platform === 'macos'
          ? 'Intel'
          : 'x64'
        : arch;
  return `${system}, ${processor}`;
}

/** Name and value, only for what is known. Also what "Copy info" puts on the clipboard. */
export function facts(info: AppInfo): [string, string][] {
  const all: [string, string][] = [
    ['Version', info.version],
    ['System', systemName(info)],
    ['Tauri', info.tauri],
    ['Web view', info.webview],
  ];
  return all.filter(([, value]) => value);
}
