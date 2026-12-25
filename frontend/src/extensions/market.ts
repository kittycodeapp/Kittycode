/** "Add to KittyCode": what a marketplace link asks for is shown here and installed once agreed. */
import { openUrl } from '@tauri-apps/plugin-opener';
import { create } from 'zustand';
import { api, type MarketListed, type MarketOffer } from '../ipc';
import { errorKind, errorMessage } from '../lib/errors';
import { confirm, notify, reportError, useUi } from '../state/ui';
import { PERMISSIONS } from './manifest';
import { refreshExtensions } from './store';

export const MARKETPLACE = 'https://marketplace.kittycode.dev/';

export function openMarketplace(): void {
  void openUrl(MARKETPLACE).catch(reportError);
}

interface MarketState {
  /** `null` until it was asked for: nothing is loaded before somebody looks. */
  listed: MarketListed[] | null;
  loading: boolean;
  error: string | null;
  /** Whether asking again could help: in the web demo it cannot. */
  retry: boolean;
  /** What is being added right now. */
  adding: string[];
}

export const useMarket = create<MarketState>(() => ({
  listed: null,
  loading: false,
  error: null,
  retry: true,
  adding: [],
}));

export async function loadMarket(): Promise<void> {
  if (useMarket.getState().loading) return;
  useMarket.setState({ loading: true, error: null });
  try {
    useMarket.setState({ listed: await api.market.list(), loading: false });
  } catch (error) {
    useMarket.setState({
      error: errorMessage(error),
      retry: errorKind(error) !== 'demo',
      loading: false,
    });
  }
}

/** A question that is open, about trusting a folder for example, is answered first. */
function noDialog(): Promise<void> {
  if (!useUi.getState().dialog) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = useUi.subscribe((state) => {
      if (state.dialog) return;
      stop();
      resolve();
    });
  });
}

/** What the user agrees to by adding the extension. */
export function describeOffer({ entry, status }: MarketOffer): {
  title: string;
  message: string;
  button: string;
} {
  const update = status === 'update';
  const asks = entry.permissions.length
    ? `It will be able to:\n${entry.permissions.map((p) => `• ${PERMISSIONS[p]}`).join('\n')}`
    : 'It asks for no permissions.';
  const about = [
    `Version ${entry.version} by ${entry.publisher}, from the KittyCode marketplace.`,
    entry.description,
    asks,
  ];
  return {
    title: update
      ? `Update ${entry.displayName} to ${entry.version}?`
      : `Add ${entry.displayName}?`,
    message: about.filter(Boolean).join('\n\n'),
    button: update ? 'Update' : 'Add',
  };
}

async function offer(id: string): Promise<void> {
  const found = await api.market.offer(id);
  const { entry } = found;
  if (found.status === 'installed') {
    notify(`${entry.displayName} is already installed.`);
    return;
  }
  const { title, message, button } = describeOffer(found);
  await noDialog();
  if (!(await confirm(title, message, button))) return;
  await api.market.install(entry.id, entry.sha256);
  await refreshExtensions();
  notify(`${entry.displayName} ${entry.version} was added to KittyCode.`, 'success');
}

let queue = Promise.resolve();

/** "Install" or "Update" in the app: the same question as for a link, after the ones before it. */
export function addFromMarket(id: string): Promise<void> {
  if (useMarket.getState().adding.includes(id)) return queue;
  useMarket.setState((s) => ({ adding: [...s.adding, id] }));
  queue = queue
    .then(() => offer(id))
    .catch((error: unknown) => reportError(error, 'Marketplace'))
    .finally(() =>
      useMarket.setState((s) => ({ adding: s.adding.filter((other) => other !== id) })),
    );
  return queue;
}

/** Shows what links have asked for since the last time, one after the other. */
export function takeMarketRequests(): void {
  queue = queue
    .then(async () => {
      for (const id of await api.market.requests())
        await offer(id).catch((error: unknown) => reportError(error, 'Marketplace'));
    })
    .catch((error: unknown) => reportError(error, 'Marketplace'));
}
