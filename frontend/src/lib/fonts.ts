/**
 * The editor and the terminal measure one character and place their cursor by it. A font that
 * arrives afterwards leaves the cursor inside the letters, on Windows for good.
 */
import * as monaco from 'monaco-editor';

/** Waits for the faces of a `font-family` value, but never holds the start up for long. */
export async function loadFont(family: string): Promise<void> {
  const faces = ['', 'italic ', 'bold '].map((style) =>
    document.fonts.load(`${style}14px ${family}`),
  );
  const patience = new Promise((resolve) => setTimeout(resolve, 3000));
  // A font that cannot be loaded leaves its fallback, which is then what gets measured.
  await Promise.race([Promise.allSettled(faces), patience]);
}

/** Measures again whenever a font arrives late: another script's letters, or a new setting. */
export function remeasureWhenFontsLoad(): void {
  document.fonts.addEventListener('loadingdone', () => monaco.editor.remeasureFonts());
}
