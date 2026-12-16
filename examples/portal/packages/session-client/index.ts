import { useCallback, useEffect, useRef, useState } from 'react';
import createClient from 'openapi-fetch';
import type { components, paths } from './schema';
import type { routes } from './policy';

export const api = createClient<paths>({ cache: 'no-store', credentials: 'same-origin', redirect: 'error' });
export const mutation = { header: { 'X-Pyahu-Request': '1' } } as const;
type Session = components['schemas']['Session'];
type Status =
  | Session
  | 'loading'
  | 'guest'
  | 'expired'
  | 'denied'
  | 'unavailable'
  | 'failed'
  | 'leaving'
  | 'signed-out'
  | 'logout-failed'
  | 'redirecting';
const channelName = 'portal-session';
export function useSession(path: (typeof routes)[number]) {
  const [state, setState] = useState<Status>('loading');
  const epoch = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);
  const known = useRef(false);
  const blocked = useRef(false);
  const invalidate = useCallback(() => {
    ++epoch.current;
  }, []);
  const check = useCallback(async () => {
    if (blocked.current) return;
    const id = ++epoch.current;
    let next: Status = 'unavailable';
    try {
      const { data, response } = await api.GET('/api/platform/session');
      if (id !== epoch.current) return;
      if (response.status === 401) {
        next = known.current ? 'expired' : location.search === '?login=failed' ? 'failed' : 'guest';
      } else if (response.status === 403) next = 'denied';
      else if (
        data &&
        Array.isArray(data.access?.applications) &&
        typeof data.access.administrator === 'boolean' &&
        typeof data.userId === 'string' &&
        typeof data.displayName === 'string'
      ) {
        known.current = true;
        next = data;
      }
    } catch {
      /* The portal must not keep showing stale account information. */
    }
    if (id === epoch.current) setState(next);
  }, []);
  useEffect(() => {
    const bus = new BroadcastChannel(channelName);
    channel.current = bus;
    bus.onmessage = ({ data }) => {
      if (data === 'signed-out') {
        ++epoch.current;
        known.current = false;
        blocked.current = true;
        setState('signed-out');
      } else if (data === 'signed-in' && !(blocked.current && known.current)) {
        blocked.current = false;
        void check();
      }
    };
    const hide = () => {
      ++epoch.current;
      document.body.inert = true;
      document.body.hidden = true;
    };
    const show = (event: PageTransitionEvent) => {
      if (event.persisted) return location.reload();
      document.body.hidden = false;
      document.body.inert = false;
    };
    const visible = () => {
      if (!document.hidden) void check();
    };
    const timer = setInterval(visible, 60000);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    void check().then(() => {
      if (known.current && channel.current === bus) bus.postMessage('signed-in');
    });
    return () => {
      invalidate();
      bus.close();
      channel.current = null;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
    };
  }, [check, invalidate]);
  async function signIn() {
    const id = ++epoch.current;
    blocked.current = true;
    setState('redirecting');
    try {
      const { data } = await api.POST('/api/platform/login', { params: mutation, body: { returnTo: path } });
      if (id !== epoch.current) return;
      if (data) {
        location.assign(data.authorizationUrl);
        return;
      }
    } catch {
      /* Show an explicit retry. */
    }
    if (id === epoch.current) setState('failed');
  }
  async function signOut() {
    const id = ++epoch.current;
    blocked.current = true;
    setState('leaving');
    try {
      const { response } = await api.POST('/api/platform/logout', { params: mutation });
      if (id !== epoch.current) return;
      if (response.status === 204) {
        known.current = false;
        channel.current?.postMessage('signed-out');
        setState('signed-out');
        return;
      }
    } catch {
      /* Keep the retry visible until the server confirms logout. */
    }
    if (id === epoch.current) setState('logout-failed');
  }
  return { state, signIn, signOut, check };
}
