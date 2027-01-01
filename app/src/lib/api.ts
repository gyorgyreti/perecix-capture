// The Rust side's commands (app/src-tauri/src/commands.rs).
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import type { Drawn } from '../cutter/draws';
import type { Laid } from '../cutter/layers';
import type { Doc } from '../editor/doc';
import type { Item, Settings as EditorSettings } from '../editor/host';

export interface AppItem extends Item {
  /** Changes with every saving. */
  version: number;
  /** It is a video: 30 pictures in every second. */
  film?: { pictures: number; sound: boolean; size: number };
}

/** `area` is the one for everything: a window, the whole screen or an area. */
export type Action = 'area' | 'window' | 'screen' | 'again' | 'bar' | 'clipboard' | 'video';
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
  video: { microphone: boolean; sound: boolean; clicks: boolean; count: boolean };
  film: { gif: boolean; small: boolean; sound: boolean };
  tab: { visible: boolean; edge: Edge; monitor: string; ratio: number; moved: number };
}

export type Edge = 'left' | 'right' | 'top' | 'bottom';

export interface Info {
  version: string;
  platform: 'macos' | 'windows' | 'linux';
  lang: 'hu' | 'en';
  taken: Action[];
  /** Windows may open its own Snipping Tool with Print Screen. */
  snipping: boolean;
  /** This starts a picture too. */
  spare: string | null;
  folder: string;
  settings: AppSettings;
  allowed: boolean;
  /** Perecix Notes is on this computer. */
  notes: boolean;
  /** Where the finished videos are saved. */
  films: string;
}

/** The Chrome extension: `ready` when it is unpacked into its folder. */
export interface Extension { folder: string; ready: boolean }

export interface Box { x: number; y: number; w: number; h: number }

export interface Begin {
  index: number;
  /** any: a click takes a window or the screen, dragging takes an area. */
  kind: 'any' | 'window' | 'screen';
  bar: boolean;
  video: boolean;
  w: number;
  h: number;
  zoom: number;
  /** How many there are. */
  screens: number;
  windows: { id: string; name: string; rect: Box }[];
  last: Box | null;
  again: boolean;
  quick: boolean;
  delay: number;
  active: boolean;
  /** Where the mouse is, in the pixels of the picture. */
  pointer: [number, number] | null;
}

export interface Choice {
  index: number;
  kind: Kind;
  rect?: Box;
  window?: string;
  action: 'done' | 'edit' | 'copy' | 'record';
}

/** A video being recorded. */
export interface Recording {
  stage: '' | 'setup' | 'count' | 'busy' | 'live';
  microphone: '' | 'none' | 'denied' | 'ask' | 'ready';
  window: boolean;
  hole: Box;
}

/** What is kept of a video: the first picture of each part, and the one after its last. */
export type Part = [number, number];

export interface FilmDoc {
  v: 1;
  zoom: number;
  cuts: Part[];
  splits: number[];
  /** Missing if it was saved before 1.1. */
  draws?: Drawn[];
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
  keyboardSettings: () => invoke<void>('keyboard_settings'),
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

  video: () => invoke<Recording>('video_view'),
  videoLevel: () => invoke<{ seconds: number; level: number; paused: boolean }>('video_level'),
  videoFit: (w: number, h: number) => invoke<void>('video_fit', { w, h }),
  videoMicrophone: () => invoke<boolean>('video_microphone'),
  videoBegin: () => invoke<void>('video_begin'),
  videoPause: (on: boolean) => invoke<void>('video_pause', { on }),
  videoFinish: () => invoke<void>('video_finish'),
  videoDiscard: () => invoke<void>('video_discard'),
  videoCancel: () => invoke<void>('video_cancel'),

  film: (id: string) => convertFileSrc(`@film/${id}`, 'capture'),
  filmFrame: (id: string, n: number, h: number) => convertFileSrc(`@frame/${n}/${h}/${id}`, 'capture'),
  filmStore: (id: string, doc: FilmDoc) => invoke<AppItem>('film_store', { id, doc }),
  filmSave: (order: { id: string; keep: Part[]; gif: boolean; small: boolean; sound: boolean; name: string; over?: Laid[] }) => invoke<{ name: string; size: number }>('film_save', { order }),
  filmStop: (id: string) => invoke<void>('film_stop', { id }),
  filmShow: (id: string) => invoke<void>('film_show', { id }),
  /** `saved`: what was saved last, otherwise the recording itself. */
  filmCopy: (id: string, saved: boolean) => invoke<void>('film_copy', { id, saved }),
  filmOpen: (id: string) => invoke<void>('film_open', { id }),
  filmPicture: (id: string, n: number) => invoke<AppItem>('film_picture', { id, n }),
  filmFolder: () => invoke<Info>('film_folder'),

  startView: () => invoke<View>('start_view'),
  ready: () => invoke<void>('ready'),
  openView: (name: View['name'], id: string | null = null) => invoke<void>('open_view', { name, id }),
  previewItem: () => invoke<AppItem>('preview_item'),
  previewClose: () => invoke<void>('preview_close'),

  notesPage: () => invoke<void>('notes_page'),

  extension: () => invoke<Extension>('extension'),
  extensionUnpack: () => invoke<Extension>('extension_unpack'),
  extensionShow: () => invoke<void>('extension_show'),

  tabLook: () => invoke<{ edge: Edge; dragging: boolean }>('tab_look'),
  tabDragStart: () => invoke<void>('tab_drag_start'),
  tabDragEnd: () => invoke<void>('tab_drag_end'),
  tabToggle: () => invoke<void>('tab_toggle'),
  tabClose: () => invoke<void>('tab_close'),
  tabHeight: (h: number) => invoke<void>('tab_height', { h }),
  tabCapture: (kind: Action) => invoke<void>('tab_capture', { kind }),

  items: () => invoke<AppItem[]>('items'),
  item: (id: string) => invoke<AppItem>('item_get', { id }),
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
