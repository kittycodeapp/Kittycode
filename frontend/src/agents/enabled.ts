import { useExtensions } from '../extensions/store';
import { useSetting } from '../settings/store';
import { enabledIn } from './catalog';

export function useAgentsEnabled(): boolean {
  const installed = useExtensions((state) => enabledIn(state.installed));
  const allowed = useSetting<boolean>('extensions.enabled');
  return installed && allowed;
}
