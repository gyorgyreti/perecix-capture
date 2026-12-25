// The language and the theme, for every window of the app and for the extension.
import { translate, type Key, type Lang } from './messages';

export const ui = $state<{ lang: Lang }>({ lang: 'en' });
export const t = (key: Key, values?: Record<string, string | number>) => translate(ui.lang, key, values);

const dark = matchMedia('(prefers-color-scheme: dark)');
let theme = 'system';
const apply = () => {
  document.documentElement.dataset.theme = theme === 'system' ? (dark.matches ? 'dark' : 'light') : theme;
};
dark.addEventListener('change', apply);

export function setLook(lang: Lang, wanted: string) {
  ui.lang = lang;
  theme = wanted;
  document.documentElement.lang = lang;
  apply();
}

export const systemLang = (): Lang => (navigator.language.toLowerCase().startsWith('hu') ? 'hu' : 'en');
