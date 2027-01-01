import { useEffect, useRef } from 'react';

export type SyncScope = 'auction' | 'registrations' | 'all';

interface SyncMessage {
  scope: SyncScope;
  version: number;
  updatedAt: string;
}

type SyncListener = (msg: SyncMessage) => void;

const listeners = new Set<SyncListener>();
let sharedSource: EventSource | null = null;
let reconnectTimer: number | null = null;
let refCount = 0;

function notifyAll(msg: SyncMessage) {
  for (const listener of listeners) {
    listener(msg);
  }
}

function connectSharedStream() {
  if (typeof window === 'undefined' || sharedSource) return;
  try {
    const source = new EventSource('/api/events');
    sharedSource = source;

    source.addEventListener('sync', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as SyncMessage;
        notifyAll(parsed);
      } catch {
        // Ignore malformed event
      }
    });

    source.onerror = () => {
      source.close();
      sharedSource = null;
      if (refCount > 0 && reconnectTimer === null) {
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          connectSharedStream();
        }, 3000);
      }
    };
  } catch {
    sharedSource = null;
  }
}

function disconnectIfIdle() {
  if (refCount <= 0) {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (sharedSource) {
      sharedSource.close();
      sharedSource = null;
    }
  }
}

/**
 * Subscribes to the server's real-time SSE stream so all devices stay in sync
 * whenever registrations, admin updates, teams, rules, or auction bids change.
 * Also re-syncs when the tab regains focus or comes back online.
 */
export function useLiveSync(scopes: SyncScope[], onSync: () => void, enabled = true): void {
  const callbackRef = useRef(onSync);
  callbackRef.current = onSync;
  const scopeKey = scopes.join(',');

  useEffect(() => {
    if (!enabled) return;
    const allowed = new Set<SyncScope>(scopeKey.split(',') as SyncScope[]);

    const handleMsg: SyncListener = (msg) => {
      if (msg.scope === 'all' || allowed.has('all') || allowed.has(msg.scope)) {
        callbackRef.current();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        callbackRef.current();
      }
    };

    const handleOnline = () => {
      callbackRef.current();
      connectSharedStream();
    };

    refCount += 1;
    listeners.add(handleMsg);
    connectSharedStream();
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    return () => {
      refCount = Math.max(0, refCount - 1);
      listeners.delete(handleMsg);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      disconnectIfIdle();
    };
  }, [enabled, scopeKey]);
}
