/** Which download fits the visitor's computer. */

export const REPOSITORY = 'https://github.com/realryz/purrsmith';
export const RELEASES = `${REPOSITORY}/releases`;

export type Target = 'windows' | 'mac-arm' | 'mac-intel' | 'appimage' | 'deb';
export type System = 'windows' | 'mac' | 'linux';

export interface Download {
  target: Target;
  system: System;
  /** The name of the file in every release; see `.github/workflows/package.yml`. */
  file: string;
  label: string;
  extension: string;
}

export const DOWNLOADS: Download[] = [
  {
    target: 'windows',
    system: 'windows',
    file: 'Purrsmith-windows-x64-setup.exe',
    label: 'Windows',
    extension: '.exe',
  },
  {
    target: 'mac-arm',
    system: 'mac',
    file: 'Purrsmith-macos-arm64.dmg',
    label: 'macOS · Apple silicon',
    extension: '.dmg',
  },
  {
    target: 'mac-intel',
    system: 'mac',
    file: 'Purrsmith-macos-x64.dmg',
    label: 'macOS · Intel',
    extension: '.dmg',
  },
  {
    target: 'appimage',
    system: 'linux',
    file: 'Purrsmith-linux-x86_64.AppImage',
    label: 'Linux · AppImage',
    extension: '.AppImage',
  },
  {
    target: 'deb',
    system: 'linux',
    file: 'Purrsmith-linux-amd64.deb',
    label: 'Linux · Debian/Ubuntu',
    extension: '.deb',
  },
];

export const addressOf = (download: Download): string =>
  `${RELEASES}/latest/download/${download.file}`;

/** What the browser says about the computer it runs on. */
export interface Browser {
  userAgent: string;
  maxTouchPoints: number;
  /** Only Chromium based browsers have this. */
  userAgentData?: {
    getHighEntropyValues: (hints: string[]) => Promise<{ architecture?: string }>;
  };
}

export type Detected =
  { kind: 'desktop'; target: Target } | { kind: 'mobile' } | { kind: 'unknown' };

export async function detect(browser: Browser): Promise<Detected> {
  const agent = browser.userAgent;
  // An iPad says it is a Mac, but Macs have no touch screen.
  if (
    /Android|iPhone|iPad|iPod|Mobile/.test(agent) ||
    (/Macintosh/.test(agent) && browser.maxTouchPoints > 1)
  )
    return { kind: 'mobile' };
  if (/Windows/.test(agent)) return { kind: 'desktop', target: 'windows' };
  if (/Macintosh|Mac OS X/.test(agent)) {
    // Safari and Firefox name every Mac "Intel". Without better information, assume Apple
    // silicon: every Mac sold since 2023 has it.
    const values = await browser.userAgentData
      ?.getHighEntropyValues(['architecture'])
      .catch(() => null);
    return { kind: 'desktop', target: values?.architecture === 'x86' ? 'mac-intel' : 'mac-arm' };
  }
  if (/CrOS/.test(agent)) return { kind: 'unknown' };
  if (/Linux|X11/.test(agent))
    return { kind: 'desktop', target: /Ubuntu|Debian/.test(agent) ? 'deb' : 'appimage' };
  return { kind: 'unknown' };
}
