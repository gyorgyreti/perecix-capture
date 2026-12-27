// The few parts of Chrome's extension API used here.
declare namespace chrome {
  interface Tab { id?: number; windowId: number; active: boolean; url?: string; title?: string }
  interface Event<F> { addListener(f: F): void; removeListener(f: F): void }
  const runtime: {
    getURL(path: string): string;
    getManifest(): { version: string };
    getContexts(filter: { contextTypes: ('TAB' | 'POPUP')[] }): Promise<unknown[]>;
    reload(): void;
    connect(): unknown;
    onConnect: Event<(port: { onDisconnect: Event<() => void> }) => void>;
    sendMessage(message: unknown): Promise<any>;
    onMessage: Event<(message: any, sender: { tab?: Tab }, answer: (a: unknown) => void) => void | boolean>;
  };
  const tabs: {
    query(q: { active: boolean; currentWindow?: boolean; lastFocusedWindow?: boolean }): Promise<Tab[]>;
    get(id: number): Promise<Tab>;
    create(t: { url: string; index?: number }): Promise<Tab>;
    captureVisibleTab(windowId: number, options: { format: 'png' }): Promise<string>;
  };
  const scripting: {
    executeScript<A extends unknown[], R>(s: { target: { tabId: number }; func: (...args: A) => R; args?: A }): Promise<{ result: Awaited<R> }[]>;
  };
  const action: { setBadgeText(b: { text: string }): Promise<void>; setBadgeBackgroundColor(b: { color: string }): Promise<void> };
  const commands: { onCommand: Event<(command: string, tab?: Tab) => void> };
  const storage: { local: { get(keys: string): Promise<Record<string, any>>; set(items: Record<string, unknown>): Promise<void> } };
}
