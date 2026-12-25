// What the editor needs from the program it runs in: the desktop app (src/lib/app-host.ts) or the Chrome extension
// (extension/host.ts). The editor itself knows neither.

import type { Doc } from './doc';
import type { Format, PdfKind } from './export';

export interface Item {
  id: string;
  name: string;
  /** When it was taken (ms). */
  at: number;
  w: number;
  h: number;
  app?: string;
  /** Title of the window or the page. */
  title?: string;
  url?: string;
}

export interface Opened extends Item {
  doc: Doc;
  assets: Map<string, Blob>;
}

export interface Settings {
  format: Format;
  pdfNotes: boolean;
}

export interface Host {
  settings(): Promise<Settings>;
  keep(change: Partial<Settings>): Promise<void>;
  /** The latest pictures, newest first. */
  recent(): Promise<Item[]>;
  /** Address of the small picture of an item. */
  thumb(item: Item): string;
  load(id: string): Promise<Opened>;
  /** A picture that came from outside becomes an item of its own. */
  add(picture: Blob, name: string): Promise<Item>;
  /** Saves the editable document; `assets` has only the pictures that are not in it yet. */
  store(id: string, doc: Doc, assets: Map<string, Blob>, thumb: Blob, size: [number, number]): Promise<void>;
  /** Writes the finished picture; asks where if `ask`. The answer is the file's name, or null if it was cancelled. */
  save(item: Item, file: Blob, format: Format, ask: boolean): Promise<string | null>;
  copy(png: Blob): Promise<void>;
  print(pages: HTMLCanvasElement[], title: string): Promise<void>;
  /** For copying a drawing between two windows, and for pasting a picture where the page can't read the clipboard. */
  writeText(text: string): Promise<void>;
  readClipboard?(): Promise<{ text?: string; picture?: Blob }>;
  /** Names of the fonts of this computer; without it the well-known ones are looked for. */
  fonts?(): Promise<string[]>;
  /** Opens the library, where there is one. */
  library?(): void;
  /** Deletes a picture for good; only where there is no library to do it in. */
  remove?(item: Item): Promise<void>;
  onRecentChange(f: () => void): () => void;
}

export type { Format, PdfKind };
