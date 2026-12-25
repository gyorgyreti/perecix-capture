// Printing: the pages are put into the document, where only the printer sees them.

export async function printPages(pages: HTMLCanvasElement[], title: string, print: () => Promise<void> | void) {
  document.getElementById('pages')?.remove();
  const box = document.createElement('div');
  box.id = 'pages';
  for (const p of pages) {
    const i = new Image();
    i.src = p.toDataURL('image/png');
    await i.decode();
    box.append(i);
  }
  document.body.append(box);
  const before = document.title;
  document.title = title;
  await print();
  document.title = before;
}
