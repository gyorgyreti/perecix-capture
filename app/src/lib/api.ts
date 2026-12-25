// The Rust side's commands (app/src-tauri/src/commands.rs).
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import type { Doc } from '../editor/doc';
import type { Item, Settings as EditorSettings } from '../editor/host';

export interface AppItem extends Item {
  /** Changes with every saving. */
  version: number;
}

export type Action = 'area' | 'window' | 'screen' | 'again' | 'bar' | 'clipboard';
export type Kind = 'area' | 'window' | 'screen';

export interface AppSettings {
  language: 'system' | 'hu' | 'en';
  theme: 'system' | 'light' | 'dark';
  hotkeys: Record<Action, string>;
  format: EditorSettings['format'];
  pattern: string;
  after: 'preview' | 'editor' | 'copy';
  also_copy: boolean;
  quick: boolean;
  delay: number;
  pdf_notes: boolean;
  leave_notes: boolean;
  tab: { visible: boolean; edge: Edge; monitor: string; ratio: number; moved: number };
}

export type Edge = 'left' | 'right' | 'top' | 'bottom';

export interface Info {
  version: string;
  platform: 'macos' | 'windows' | 'linux';
  lang: 'hu' | 'en';
  taken: Action[];
  folder: string;
  settings: AppSettings;
  allowed: boolean;
  /** Perecix Notes is on this computer. */
  notes: boolean;
}

export interface Box { x: number; y: number; w: number; h: number }

export interface Begin {
  index: number;
  kind: Kind;
  bar: boolean;
  w: number;
  h: number;
  zoom: number;
  windows: { id: string; name: string; rect: Box }[];
  last: Box | null;
  again: boolean;
  quick: boolean;
  delay: number;
  active: boolean;
}

export interface Choice {
  index: number;
  kind: Kind;
  rect?: Box;
  window?: string;
  action: 'done' | 'edit' | 'copy';
}

export interface View { name: 'library' | 'settings' | 'editor'; id: string | null }

/** Bytes go as they are, with their description in the headers. */
async function send<T>(command: string, body: Blob, about: Record<string, string> = {}): Promise<T> {
  const headers = Object.fromEntries(Object.entries(about).map(([k, v]) => [k, encodeURIComponent(v)]));
  return invoke<T>(command, new Uint8Array(await body.arrayBuffer()), { headers });
}

export const api = {
  info: () => invoke<Info>('get_info'),
  set: (patch: Partial<AppSettings>) => invoke<Info>('set_settings', { patch }),
  hotkeyOk: (combo: string) => invoke<boolean>('hotkey_ok', { combo }),
  pauseHotkeys: (on: boolean) => invoke<void>('pause_hotkeys', { on }),
  chooseFolder: () => invoke<Info>('choose_folder'),
  openFolder: () => invoke<void>('open_folder'),
  sampleName: (pattern: string) => invoke<string>('sample_name', { pattern }),
  autostart: () => invoke<boolean>('get_autostart'),
  setAutostart: (on: boolean) => invoke<boolean>('set_autostart', { on }),
  allowed: () => invoke<boolean>('permission'),
  fonts: () => invoke<string[]>('fonts'),
  permissionSettings: () => invoke<void>('permission_settings'),
  permissionRepair: () => invoke<void>('permission_repair'),
  restart: () => invoke<void>('restart'),
  quit: () => invoke<void>('quit'),

  capture: (kind: Action, delay = 0, hide = false) => invoke<void>('capture', { kind, delay, hide }),
  begin: (index: number) => invoke<Begin | null>('capture_begin', { index }),
  frame: (index: number) => invoke<ArrayBuffer>('capture_frame', { index }),
  painted: (index: number) => invoke<void>('capture_painted', { index }),
  choose: (choice: Choice) => invoke<void>('capture_choose', { choice }),
  cancel: () => invoke<void>('capture_cancel'),
  countdownLeft: () => invoke<number>('countdown_left'),

  startView: () => invoke<View>('start_view'),
  ready: () => invoke<void>('ready'),
  openView: (name: View['name'], id: string | null = null) => invoke<void>('open_view', { name, id }),
  previewItem: () => invoke<AppItem>('preview_item'),
  previewClose: () => invoke<void>('preview_close'),

  notesPage: () => invoke<void>('notes_page'),

  tabLook: () => invoke<{ edge: Edge; dragging: boolean }>('tab_look'),
  tabDragStart: () => invoke<void>('tab_drag_start'),
  tabDragEnd: () => invoke<void>('tab_drag_end'),
  tabToggle: () => invoke<void>('tab_toggle'),
  tabClose: () => invoke<void>('tab_close'),
  tabHeight: (h: number) => invoke<void>('tab_height', { h }),
  tabCapture: (kind: Action) => invoke<void>('tab_capture', { kind }),

  items: () => invoke<AppItem[]>('items'),
  open: (id: string) => invoke<AppItem & { doc: Doc; assets: string[] }>('item_open', { id }),
  asset: (id: string, name: string) => invoke<ArrayBuffer>('item_asset', { id, name }),
  thumb: (i: AppItem) => `${convertFileSrc(i.id, 'capture')}?v=${i.version}`,
  add: (png: Blob, name: string) => send<AppItem>('item_add', png, { name }),
  part: (id: string, name: string, data: Blob) => send<void>('item_part', data, { id, name }),
  store: (id: string, doc: Doc, used: string[], size: [number, number]) => invoke<AppItem>('item_store', { id, doc, used, size }),
  rename: (id: string, name: string) => invoke<AppItem>('item_rename', { id, name }),
  trash: (id: string) => invoke<void>('item_trash', { id }),
  show: (id: string) => invoke<void>('item_show', { id }),

  save: (file: Blob, id: string, format: string, ask: boolean) => send<string | null>('save_file', file, { id, format, ask: ask ? '1' : '' }),
  copy: (png: Blob) => send<void>('copy_picture', png),
  copyText: (text: string) => invoke<void>('copy_text', { text }),
  pasted: () => invoke<{ text: string | null; picture: boolean }>('pasted'),
  pastedPicture: () => invoke<ArrayBuffer>('pasted_picture'),
  print: () => invoke<void>('print'),
  dragPrepare: (png: Blob, id: string) => send<void>('drag_prepare', png, { id }),
  dragOut: (id: string) => invoke<void>('drag_out', { id }),

  updateCheck: () => invoke<{ version: string } | null>('update_check'),
  updatePending: () => invoke<{ version: string } | null>('update_pending'),
  updateInstall: () => invoke<void>('update_install'),
};
