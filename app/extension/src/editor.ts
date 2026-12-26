import { mount } from 'svelte';
import Editor from '../../src/editor/Editor.svelte';
import 'perecix-common/base.css';
import '../../src/lib/base.css';
import { setLook, systemLang, t } from '../../src/lib/ui.svelte';
import { host } from './host';
import * as store from './store';

setLook(systemLang(), 'system');
mount(Editor, {
  target: document.getElementById('app')!,
  props: {
    host,
    id: location.hash.slice(1) || null,
    ready: (ed) => {
      const { item } = ed;
      if (!item) return;
      document.title = `${item.name} – Perecix Capture`;
      void store.get(item.id).then((m) => m.cut && ed.say(t('shortened', { n: m.h }), true));
    },
  },
});
