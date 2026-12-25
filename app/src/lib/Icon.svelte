<script lang="ts" module>
  export const paths = {
    cursor: 'M5 3l6 16 2.4-6.6L20 10z',
    arrow: 'M5 19 19 5M9 5h10v10',
    line: 'M5 19 19 5',
    rect: 'M5 5h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
    ellipse: 'M12 5c5 0 9 3.1 9 7s-4 7-9 7-9-3.1-9-7 4-7 9-7z',
    pen: 'M4 17c3-9 6-11 7-9s-4 8-1 8 4-6 6-6 0 5 4 4',
    hi: 'M4 20h16M7 16l-1-4 9-9 4 4-9 9z',
    spot: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19',
    text: 'M5 7V5h14v2M12 5v14M9 19h6',
    bubble: 'M5 4h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-5 4v-4H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z',
    step: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM10 9l2.5-1.5V16',
    stamp: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12.5l3 3 5.5-6.5',
    cover: 'M4 7h16v10H4zM8 7v10M12 7v10M16 7v10',
    crop: 'M7 2v15h15M2 7h15v15',
    band: 'M4 4h16v5l-4 2-4-2-4 2-4-2zM4 20h16v-5l-4 2-4-2-4 2-4-2z',
    size: 'M9 4H4v5M4 4l7 7M15 20h5v-5M20 20l-7-7',
    fx: 'M11 3l1.9 5.6L18.5 10.5l-5.6 1.9L11 18l-1.9-5.6L3.5 10.5l5.6-1.9zM19 15v5M16.5 17.5h5',
    img: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01',
    undo: 'M9 7H15a5 5 0 0 1 0 10H8M8 3.5 4.5 7 8 10.5M9 7H5',
    redo: 'M15 7H9a5 5 0 0 0 0 10h7M16 3.5 19.5 7 16 10.5M15 7h4',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    save: 'M12 4v11M7 11l5 5 5-5M5 20h14',
    print: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z',
    down: 'm6 9 6 6 6-6',
    trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    check: 'm5 12 5 5 9-10',
    x: 'M6 6l12 12M18 6 6 18',
    folder: 'M3 6h6l2 2h10v11H3z',
    again: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
    left: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
    right: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
    mirror: 'M12 3v18M8 7v10L3 17zM16 7v10l5 0z',
    area: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4',
    window: 'M4 5h16v14H4zM4 9h16',
    screen: 'M3 5h18v11H3zM9 20h6M12 16v4',
    clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
    grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 4 6 4 9s-1 6-4 9c-3-3-4-6-4-9s1-6 4-9z',
    settings: 'M4 6h10M18 6h2M16 4v4M4 12h2M10 12h10M8 10v4M4 18h8M16 18h4M14 16v4',
    camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    clipboard: 'M8 5H5v16h14V5h-3M9 3h6v4H9z',
    dots: 'M5 12h.01M12 12h.01M19 12h.01',
    edit: 'M4 20l1-4L16 5l3 3L8 19z',
    page: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h4',
    element: 'M4 4h6v6H4zM14 6h6M14 9h4M4 15h16M4 19h10',
  };
  export type IconName = keyof typeof paths;
</script>

<script lang="ts">
  let { name, size = 16 }: { name: IconName; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={name === 'dots' ? 3 : 2} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
