<script lang="ts">
  import { onMount } from 'svelte';
  import Icon, { type IconName } from '../lib/Icon.svelte';
  import Logo from '../lib/Logo.svelte';
  import { t } from '../lib/ui.svelte';
  import { moveShape } from './doc';
  import type { Host, Item } from './host';
  import Roll from './Roll.svelte';
  import Side from './Side.svelte';
  import Stage, { type Dragged } from './Stage.svelte';
  import { Editor, type Tool } from './state.svelte';
  import Strip from './Strip.svelte';

  let { host, id, ready }: { host: Host; id: string | null; ready?: (ed: Editor) => void } = $props();
  // svelte-ignore state_referenced_locally
  const ed = new Editor(host);
  let stage = $state<Stage>(), dragged = $state<Dragged | null>(null), panKey = $state(false), menu = $state(false), files = $state<HTMLInputElement>();
  let menuBox = $state<HTMLDivElement>();

  const groups: Tool[][] = [
    ['cursor', 'select'],
    ['arrow', 'rect', 'ellipse', 'text', 'bubble', 'step', 'stamp', 'hi', 'pen', 'spot', 'cover'],
    ['crop', 'band', 'size', 'fx'],
  ];
  const mac = navigator.platform.startsWith('Mac');
  const key = (k: string, shift = false) => (mac ? `${shift ? '⇧' : ''}⌘${k}` : `Ctrl+${shift ? 'Shift+' : ''}${k}`);

  onMount(() => {
    void ed.start(id).then(() => ready?.(ed));
    const off = host.onRecentChange(() => void ed.refresh());
    const leave = () => void ed.flush();
    addEventListener('pagehide', leave);
    addEventListener('blur', leave);
    return () => {
      off();
      leave();
      removeEventListener('pagehide', leave);
      removeEventListener('blur', leave);
    };
  });

  const inField = (e: Event) => (e.target as HTMLElement).closest?.('input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select');

  async function keydown(e: KeyboardEvent) {
    const cmd = mac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase();
    if (menu && k === 'escape') return (menu = false);
    if (inField(e)) return;
    if (cmd && !e.altKey) {
      const act = ({
        z: () => (e.shiftKey ? ed.redo() : ed.undo()),
        y: () => ed.redo(),
        s: () => ed.save(undefined, e.shiftKey),
        p: () => ed.print(),
        d: () => ed.duplicate(),
        c: () => (ed.area ? ed.copyArea() : ed.shape ? ed.copyShape() : ed.copy()),
        x: () => (ed.area ? ed.cutArea() : ed.shape && (ed.copyShape(), ed.remove())),
        a: () => ed.selectAll(),
        '0': () => stage?.setZoom(null),
        '1': () => stage?.actual(),
        '+': () => stage?.step(1),
        '=': () => stage?.step(1),
        '-': () => stage?.step(-1),
      } as Record<string, () => unknown>)[k];
      if (act) {
        e.preventDefault();
        act();
      } else if (k === 'v' && host.readClipboard) {
        e.preventDefault();
        const c = await host.readClipboard();
        await ed.paste(c.text, c.picture);
      }
      return;
    }
    if (k === ' ' && !(e.target as HTMLElement).closest('button')) {
      e.preventDefault();
      panKey = true;
    } else if (k === 'escape' && ed.writing) ed.stopWriting();
    else if (k === 'escape') ed.sel || ed.area ? (ed.sel = ed.area = null) : ed.pick('cursor');
    else if ((k === 'delete' || k === 'backspace') && (ed.shape || ed.area) && !ed.writing) {
      e.preventDefault();
      ed.area ? ed.erase() : ed.remove();
    } else if (k === 'enter' && ed.shape && ['text', 'bubble'].includes(ed.shape.k) && !(e.target as HTMLElement).closest('button')) {
      e.preventDefault();
      stage?.write(ed.shape.id);
    } else if (k.startsWith('arrow') && ed.shape && ed.doc && (e.target as HTMLElement).tagName !== 'INPUT') {
      e.preventDefault();
      const n = (e.shiftKey ? 10 : 1) * ed.doc.unit, d = { arrowleft: [-n, 0], arrowright: [n, 0], arrowup: [0, -n], arrowdown: [0, n] }[k];
      if (d) ed.reshape(ed.shape.id, (s) => moveShape(s, d[0], d[1]), 'nudge');
    }
  }

  /** Something was set in the side panel while a text is written: the writing goes on, unless another field is being used. */
  function settled() {
    if (!ed.setting) return;
    setTimeout(() => {
      ed.setting = false;
      if (ed.writing && !document.activeElement?.matches('input:not([type=range]), textarea')) stage?.goOn();
    });
  }

  async function paste(e: ClipboardEvent) {
    if (inField(e) || host.readClipboard) return;
    e.preventDefault();
    const picture = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
    await ed.paste(e.clipboardData?.getData('text/plain'), picture);
  }

  // ---- Files dragged in, and the pictures of the strip

  const place = (x: number, y: number, label: string, size?: Dragged['size']) => (dragged = { x, y, label, size, zone: stage?.zoneAt(x, y) });
  function over(e: DragEvent) {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    if (ed.doc) place(e.clientX, e.clientY, '');
  }
  async function drop(e: DragEvent) {
    e.preventDefault();
    dragged = null;
    const f = [...(e.dataTransfer?.files ?? [])].find((q) => q.type.startsWith('image/'));
    if (!f) return;
    const zone = stage?.zoneAt(e.clientX, e.clientY);
    if (ed.doc && zone) await ed.putFile(f, zone, stage!.contentAt(e.clientX, e.clientY));
    else await ed.openFile(f, f.name.replace(/\.\w+$/, ''));
  }
  async function dropItem(item: Item | null, x: number, y: number) {
    const zone = dragged?.zone;
    dragged = null;
    if (item && zone) await ed.putItem(item.id, zone, stage!.contentAt(x, y));
  }
  async function chosen() {
    const f = files?.files?.[0];
    if (f) await ed.openFile(f, f.name.replace(/\.\w+$/, ''));
    if (files) files.value = '';
  }

  const formats: [string, IconName, () => unknown][] = $derived([
    [t('asPng'), 'img', () => ed.save('png', true)],
    [t('asJpg'), 'img', () => ed.save('jpg', true)],
    [t('asWebp'), 'img', () => ed.save('webp', true)],
    [t('asPdf'), 'page', () => ed.save('pdf', true, 'one')],
    [t('asA4'), 'page', () => ed.save('pdf', true, 'a4')],
    [`${t('print')}  ${key('P')}`, 'print', () => ed.print()],
  ]);
</script>

<svelte:window
  onkeydown={keydown} onkeyup={(e) => e.key === ' ' && (panKey = false)} onpaste={paste}
  onpointerup={settled} onpointercancel={settled}
  onpointerdown={(e) => menu && !menuBox?.contains(e.target as Node) && (menu = false)}
/>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="editor" ondragover={over} ondragleave={(e) => !e.relatedTarget && (dragged = null)} ondrop={drop}>
  <header>
    <Logo />
    <h1>{ed.item?.name ?? ''}</h1>
    <button type="button" class="icon-btn" disabled={!ed.canUndo} title="{t('undo')} ({key('Z')})" aria-label={t('undo')} onclick={() => ed.undo()}><Icon name="undo" size={18} /></button>
    <button type="button" class="icon-btn" disabled={!ed.canRedo} title="{t('redo')} ({key('Z', true)})" aria-label={t('redo')} onclick={() => ed.redo()}><Icon name="redo" size={18} /></button>
    <button type="button" class="btn" disabled={!ed.doc || ed.busy} title={key('C')} onclick={() => ed.copy()}><Icon name="copy" />{t('copy')}</button>
    <div class="save" bind:this={menuBox}>
      <button type="button" class="btn primary" disabled={!ed.doc || ed.busy} title={key('S')} onclick={() => ed.save()}><Icon name="save" />{t('save')}</button><button
        type="button" class="btn primary more" disabled={!ed.doc || ed.busy} aria-label={t('more')} title={t('more')} aria-expanded={menu} onclick={() => (menu = !menu)}><Icon name="down" size={14} /></button>
      {#if menu}
        <div class="menu">
          {#each formats as [name, icon, run] (name)}<button type="button" onclick={() => { menu = false; void run(); }}><Icon name={icon} />{name}</button>{/each}
          <label><input type="checkbox" checked={ed.settings.pdfNotes} onchange={(e) => { const pdfNotes = e.currentTarget.checked; ed.settings = { ...ed.settings, pdfNotes }; void host.keep({ pdfNotes }); }} />{t('pdfNotes')}</label>
        </div>
      {/if}
    </div>
  </header>
  <div class="body">
    <Roll><div class="tools" role="toolbar" aria-label={t('tools')} aria-orientation="vertical">
      {#each groups as g, i (i)}
        {#if i}<hr />{/if}
        {#each g as k (k)}<button type="button" aria-pressed={ed.tool === k} disabled={!ed.doc} onclick={() => ed.pick(k)}><Icon name={k} size={18} />{t(k)}</button>{/each}
      {/each}
    </div></Roll>
    <div class="middle">
      <main>
        <Stage bind:this={stage} {ed} {dragged} {panKey} />
        {#if ed.doc && stage}
          <div class="zoom">
            <button type="button" class="icon-btn" aria-label={t('zoomOut')} title={t('zoomOut')} onclick={() => stage!.step(-1)}><Icon name="minus" size={14} /></button>
            <button type="button" class="percent" title="100%" onclick={() => stage!.actual()}>{stage.percent()}%</button>
            <button type="button" class="icon-btn" aria-label={t('zoomIn')} title={t('zoomIn')} onclick={() => stage!.step(1)}><Icon name="plus" size={14} /></button>
            <button type="button" class="percent" onclick={() => stage!.setZoom(null)}>{t('fit')}</button>
          </div>
        {/if}
        {#if ed.note}<div class={["note", ed.note.bad && "bad"]} role="status">{ed.note.text}</div>{/if}
      </main>
      <Strip {ed} onmove={(item, x, y) => place(x, y, host.thumb(item), item)} ondrop={dropItem} choose={() => files?.click()} />
    </div>
    <Roll><aside aria-label={t('toolSettings')} onpointerdown={() => (ed.setting = !!ed.writing)}
      onfocusout={(e) => ed.setting || !ed.writing || (e.relatedTarget as Element | null)?.closest('aside, .stage textarea') || ed.stopWriting()}>
      {#if ed.doc}<Side {ed} write={(s) => stage?.write(s)} />{/if}
    </aside></Roll>
  </div>
  <input bind:this={files} type="file" accept="image/*" hidden onchange={chosen} />
  {#if dragged?.label}<img class="ghost" src={dragged.label} alt="" style="left: {dragged.x + 10}px; top: {dragged.y + 10}px" />{/if}
</div>

<style>
  .editor {
    height: 100vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 9px 16px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
  }
  h1 {
    flex: 1;
    min-width: 0;
    margin: 0 8px 0 16px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted);
    font-size: 14px;
    font-weight: 400;
  }
  .icon-btn:disabled {
    opacity: 0.35;
    cursor: default;
  }
  header .btn {
    margin-left: 4px;
  }
  .save {
    position: relative;
    display: flex;
  }
  .save .btn:first-child {
    border-radius: 9px 0 0 9px;
  }
  .save .more {
    margin: 0;
    padding: 0 8px;
    border-left-color: rgba(255, 255, 255, 0.35);
    border-radius: 0 9px 9px 0;
  }
  .menu {
    position: absolute;
    z-index: 10;
    right: 0;
    top: 42px;
    min-width: 230px;
    padding: 6px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface);
    box-shadow: var(--shadow);
  }
  .menu button,
  .menu label {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    min-height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    text-align: left;
    white-space: pre;
  }
  .menu button:hover {
    background: var(--surface-2);
  }
  .menu label {
    margin-top: 5px;
    border-top: 1px solid var(--border);
    border-radius: 0;
    padding-top: 5px;
    font-size: 13px;
  }
  .body {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .tools {
    width: 92px;
    min-height: 100%;
    padding: 8px 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1px;
    border-right: 1px solid var(--border);
    background: var(--surface);
  }
  .tools button {
    width: 78px;
    height: 42px;
    flex: none;
    padding: 0;
    border: 0;
    border-radius: 9px;
    background: transparent;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    font-size: 11.5px;
    line-height: 1.2;
  }
  /* On a lower window everything still fits; on an even lower one it can be scrolled, and Roll shows that. */
  @media (max-height: 840px) {
    .tools button {
      height: 36px;
      font-size: 11px;
    }
    .tools {
      padding: 4px 0;
    }
  }
  .tools button:hover:enabled {
    background: var(--surface-2);
  }
  .tools button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .tools button[aria-pressed='true'] {
    background: var(--accent-soft);
    color: var(--accent-ink);
  }
  hr {
    width: 44px;
    margin: 3px 0;
    border: 0;
    border-top: 1px solid var(--border);
  }
  .middle {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  main {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
  }
  aside {
    width: 236px;
    min-height: 100%;
    padding: 18px 16px;
    display: flex;
    flex-direction: column;
    gap: 20px;
    border-left: 1px solid var(--border);
    background: var(--surface);
  }
  .zoom {
    position: absolute;
    right: 12px;
    bottom: 10px;
    display: flex;
    align-items: center;
    padding: 2px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--surface);
  }
  .zoom .icon-btn {
    width: 28px;
    height: 28px;
  }
  .percent {
    height: 28px;
    min-width: 46px;
    padding: 0 6px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
  }
  .percent:hover {
    background: var(--surface-2);
  }
  .note {
    position: absolute;
    left: 50%;
    bottom: 14px;
    max-width: 70%;
    padding: 8px 14px;
    border-radius: 9px;
    transform: translateX(-50%);
    background: #20262a;
    color: #ffffff;
    font-size: 13px;
    pointer-events: none;
  }
  .note.bad {
    background: #b91c1c;
  }
  .ghost {
    position: fixed;
    z-index: 20;
    width: 120px;
    max-height: 90px;
    border-radius: 6px;
    object-fit: cover;
    object-position: top;
    box-shadow: var(--shadow);
    pointer-events: none;
  }
</style>
