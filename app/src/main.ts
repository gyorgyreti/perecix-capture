// Every window of the app loads this page; its label tells what to show.
import { getCurrentWindow } from '@tauri-apps/api/window';
import 'perecix-common/base.css';
import TabStrip from 'perecix-common/TabStrip.svelte';
import { mount, type Component } from 'svelte';
import './lib/base.css';
import { startInfo } from './lib/info.svelte';
import Countdown from './views/Countdown.svelte';
import Main from './views/Main.svelte';
import Overlay from './views/Overlay.svelte';
import Preview from './views/Preview.svelte';
import RecBar from './views/RecBar.svelte';
import RecFrame from './views/RecFrame.svelte';
import Tab from './views/Tab.svelte';
import TabPanel from './views/TabPanel.svelte';

const { label } = getCurrentWindow(), target = document.getElementById('app')!;
if (label !== 'main') document.documentElement.dataset.clear = '';

// Drawn first when the language and the theme are known, so that it does not flash in another language.
startInfo().then(() => {
  if (label.startsWith('overlay-')) mount(Overlay, { target, props: { index: Number(label.slice(8)) } });
  else mount(({ countdown: Countdown, preview: Preview, 'rec-bar': RecBar, 'rec-frame': RecFrame, tab: Tab, 'tab-panel': TabPanel, 'tab-strip': TabStrip } as Record<string, Component>)[label] ?? Main, { target });
});

addEventListener('contextmenu', (e) => {
  if (!(e.target as HTMLElement).closest('input, textarea')) e.preventDefault();
});
