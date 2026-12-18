// One name for the WebExtension API in Firefox (browser.*, promises) and
// Chrome (chrome.*, promises in MV3). Only the calls Foxdive uses are typed.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Listener = (...args: any[]) => any;
interface Ev { addListener(l: Listener): void; removeListener(l: Listener): void }
export interface Tab { id?: number; url?: string; title?: string; active: boolean; windowId: number; status?: string; openerTabId?: number }

export interface Api {
  runtime: {
    sendMessage(m: unknown): Promise<any>;
    onMessage: Ev;
    onConnect: Ev;
    connect(o?: { name?: string }): any;
    getURL(p: string): string;
    openOptionsPage(): Promise<void>;
    id: string;
    getContexts?(o: unknown): Promise<unknown[]>;
  };
  tabs: {
    query(q: object): Promise<Tab[]>;
    get(id: number): Promise<Tab>;
    create(o: object): Promise<Tab>;
    update(id: number, o: object): Promise<Tab>;
    remove(id: number): Promise<void>;
    sendMessage(id: number, m: unknown, o?: object): Promise<any>;
    onUpdated: Ev;
    onRemoved: Ev;
  };
  scripting: { executeScript(o: object): Promise<unknown[]> };
  storage: { local: { get(k?: string | string[] | null): Promise<Record<string, any>>; set(o: object): Promise<void> }; onChanged: Ev };
  action: { onClicked: Ev };
  commands?: { onCommand: Ev };
  /** Missing on Firefox for Android. */
  windows?: { create(o: object): Promise<{ id?: number; tabs?: Tab[] }>; update(id: number, o: object): Promise<unknown>; remove(id: number): Promise<void>; onRemoved: Ev };
  offscreen?: { createDocument(o: object): Promise<void>; closeDocument(): Promise<void> };
  permissions?: { request(p: object): Promise<boolean>; contains(p: object): Promise<boolean> };
}

const g = globalThis as unknown as { browser?: Api; chrome?: Api };
export const api: Api = (g.browser ?? g.chrome) as Api;
export const isFirefox = typeof g.browser !== "undefined" && typeof (g.browser as any).runtime?.getBrowserInfo === "function";
