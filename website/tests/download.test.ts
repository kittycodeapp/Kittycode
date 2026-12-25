import { describe, expect, it } from 'vitest';
import { addressOf, detect, DOWNLOADS, type Browser } from '../src/download';
import workflow from '../../.github/workflows/package.yml?raw';

const browser = (userAgent: string, more: Partial<Browser> = {}): Browser => ({
  userAgent,
  maxTouchPoints: 0,
  ...more,
});
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';
const chip = (architecture: string): Partial<Browser> => ({
  userAgentData: { getHighEntropyValues: async () => ({ architecture }) },
});

describe('detect', () => {
  it.each([
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'windows'],
    ['Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:140.0)', 'deb'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'appimage'],
    [MAC, 'mac-arm'],
  ])('offers the right file to %s', async (agent, target) => {
    expect(await detect(browser(agent))).toEqual({ kind: 'desktop', target });
  });

  it('asks Chromium which chip a Mac has', async () => {
    expect(await detect(browser(MAC, chip('x86')))).toMatchObject({ target: 'mac-intel' });
    expect(await detect(browser(MAC, chip('arm')))).toMatchObject({ target: 'mac-arm' });
  });

  it('offers no file to phones and tablets', async () => {
    const phones = [
      browser('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Mobile/15E148'),
      browser('Mozilla/5.0 (Linux; Android 16) Mobile Safari/537.36'),
      // An iPad introduces itself as a Mac.
      browser(MAC, { maxTouchPoints: 5 }),
    ];
    for (const phone of phones) expect(await detect(phone)).toEqual({ kind: 'mobile' });
  });

  it('does not guess for unknown systems', async () => {
    expect(await detect(browser('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)'))).toEqual({
      kind: 'unknown',
    });
    expect(await detect(browser('curl/8.0'))).toEqual({ kind: 'unknown' });
  });
});

describe('downloads', () => {
  it('are the files the release workflow builds', () => {
    for (const download of DOWNLOADS) {
      // The workflow builds both macOS files from one job with a matrix.
      const name = download.file.replace(/macos-(arm64|x64)/, 'macos-${{ matrix.arch }}');
      expect(workflow).toContain(name);
      expect(addressOf(download)).toMatch(/releases\/latest\/download\/Purrsmith-/);
    }
  });
});
