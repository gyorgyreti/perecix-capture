import { mount } from 'svelte';
import 'perecix-common/base.css';
import '../../src/lib/base.css';
import { setLook, systemLang } from '../../src/lib/ui.svelte';
import Popup from './Popup.svelte';

setLook(systemLang(), 'system');
mount(Popup, { target: document.getElementById('app')! });
