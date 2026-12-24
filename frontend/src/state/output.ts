/** Named log channels shown in the Output view. */
import { create } from 'zustand';

const MAX_LINES = 2000;

interface OutputState {
  channels: Record<string, string[]>;
  active: string;
}

export const useOutput = create<OutputState>(() => ({ channels: {}, active: 'Purrsmith' }));

export function log(channel: string, text: string): void {
  useOutput.setState((state) => {
    const lines = [...(state.channels[channel] ?? []), ...text.replace(/\n$/, '').split('\n')];
    return { channels: { ...state.channels, [channel]: lines.slice(-MAX_LINES) } };
  });
}

export function showChannel(channel: string): void {
  useOutput.setState({ active: channel });
}

export function clearChannel(channel: string): void {
  useOutput.setState((state) => ({ channels: { ...state.channels, [channel]: [] } }));
}
