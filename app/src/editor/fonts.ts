// Which fonts can be chosen.

/** Looked for where the program can't list them (the Chrome extension): the ones that come with Windows, macOS and Office. */
const WELL_KNOWN = [
  'American Typewriter', 'Arial', 'Arial Black', 'Arial Narrow', 'Avenir', 'Avenir Next', 'Bahnschrift', 'Baskerville', 'Book Antiqua', 'Bradley Hand', 'Bradley Hand ITC', 'Brush Script MT',
  'Calibri', 'Cambria', 'Candara', 'Cascadia Code', 'Century Gothic', 'Chalkboard SE', 'Chalkduster', 'Cochin', 'Comic Sans MS', 'Consolas', 'Constantia', 'Copperplate', 'Corbel', 'Courier New',
  'DejaVu Sans', 'DejaVu Serif', 'Didot', 'Futura', 'Franklin Gothic Medium', 'Gabriola', 'Garamond', 'Georgia', 'Gill Sans', 'Helvetica', 'Helvetica Neue', 'Hoefler Text', 'Impact', 'Ink Free',
  'Liberation Sans', 'Liberation Serif', 'Lucida Console', 'Lucida Grande', 'Lucida Handwriting', 'Marker Felt', 'Menlo', 'Monaco', 'Noteworthy', 'Noto Sans', 'Noto Serif', 'Optima', 'Palatino',
  'Palatino Linotype', 'Papyrus', 'Phosphate', 'Rockwell', 'Savoye LET', 'Segoe Print', 'Segoe Script', 'Segoe UI', 'SignPainter', 'Sitka Text', 'Snell Roundhand', 'Tahoma', 'Times New Roman',
  'Trattatello', 'Trebuchet MS', 'Ubuntu', 'Verdana',
];

/** The names in order; without a list the well-known ones that are here, told by the width of their letters. */
export function usable(names?: string[]): string[] {
  const order = new Intl.Collator().compare;
  if (names?.length) return [...new Set(names)].filter((n) => n && !/^[.@]/.test(n)).sort(order);
  const ctx = document.createElement('canvas').getContext('2d')!;
  const width = (font: string) => {
    ctx.font = `72px ${font}`;
    return ctx.measureText('mmMWlli10@Qgy').width;
  };
  const plain = { serif: width('serif'), monospace: width('monospace') };
  return WELL_KNOWN.filter((n) => (['serif', 'monospace'] as const).some((k) => width(`"${n}", ${k}`) !== plain[k]));
}
