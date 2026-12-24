/* Ultima field types (supertags, part A).
   The 8 approved types, their icons, their empty value, the filter operators each one supports,
   and how a value is shown as short text. Shared by the tag page, the item page and the filters.
   Everything visual is a class in css/app.css; values are set as text, never as HTML. */
(function () {
  'use strict';
  var U = window.Ultima;

  /* 24x24 stroke icons, one per type plus the chrome icons the views use. */
  var I = {
    /* The selection toolbar keeps its original glyphs, separate from other chrome variants. */
    selectionMove: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
    selectionTrash: '<path d="M4 7h16M9 7V4h6v3M6 7l1.2 13h9.6L18 7M10 11v6M14 11v6"/>',
    selectionLeft: '<path d="M12.5 6l-6 6 6 6M19 6l-6 6 6 6"/>',
    selectionRight: '<path d="M11.5 6l6 6-6 6M5 6l6 6-6 6"/>',
    selectionUp: '<path d="M12 20V5M6 11l6-6 6 6"/>',
    selectionDown: '<path d="M12 4v15M6 13l6 6 6-6"/>',
    selectionTag: '<path d="M3 12.5V4h8.5L21 13.5 13.5 21 3 12.5z"/><circle cx="7.6" cy="8.6" r="1.3"/>',

    sync: '<path d="M3 10a9 9 0 0 1 15-5l3 3m0-5v5h-5m5 6a9 9 0 0 1-15 5l-3-3m0 5v-5h5"/>',
    sliders: '<path d="M4 7h7m4 0h5M4 17h11m4 0h1M11 4v6m4 4v6"/>',
    backup: '<path d="M4 11v9h16v-9m-8 5V4m-4 4 4-4 4 4"/>',
    download: '<path d="M4 15v5h16v-5m-8-12v12m-4-4 4 4 4-4"/>',
    center: '<path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6m-3-13v8m-4-4h8"/>',

    text: '<path d="M4 5h16M12 5v14m-4 0h8"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="9" y1="21" x2="15" y2="21"/>',
    play: '<polygon points="7 4 20 12 7 20" fill="currentColor" stroke="none"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
    number: '<line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/>',
    date: '<path d="M5 6h14v15H5zM8 3v6m8-6v6M5 11h14"/>',
    clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/>',
    bell: '<path d="M4 17h16l-2-3V9a6 6 0 1 0-12 0v5zM10 21h4"/>',
    repeat: '<path d="M5 7h15l-3-3m3 3-3 3M19 17H4l3 3m-3-3 3-3"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    oled: '<circle cx="12" cy="12" r="7" fill="currentColor" stroke="none"/>',
    night: '<path d="M11 3a6.5 6.5 0 1 0 8 10M17 3v6m-3-3h6"/>',
    options: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
    checkbox: '<path d="M20 12v8H4V4h12m-8 8 4 4 9-10"/>',
    node: '<path d="m10 13 4-4m-6 6-2 2a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m4 0 2-2a3 3 0 0 1 4 4l-4 4a3 3 0 0 1-4 0"/>',
    url: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    file: '<path d="M8 13l6-6a2 2 0 0 1 3 3l-7 7a3.5 3.5 0 0 1-5-5l8-8a5 5 0 0 1 7 7l-7 7"/>',
    filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
    dots: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    chevr: '<path d="m9 6 6 6-6 6"/>',
    chevd: '<path d="m6 9 6 6 6-6"/>',
    chevu: '<path d="m6 15 6-6 6 6"/>',
    chevl: '<path d="m15 6-6 6 6 6"/>',
    trash: '<path d="M3 6h18M6 6l1 14h10l1-14M9 6V3h6v3m-5 4v6m4-6v6"/>',
    undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    outd: '<polyline points="11 17 6 12 11 7"/><polyline points="18 17 13 12 18 7"/>',
    ind: '<polyline points="6 17 11 12 6 7"/><polyline points="13 17 18 12 13 7"/>',
    up: '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>',
    down: '<line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>',
    at: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94"/>',
    attach: '<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
    img: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
    head: '<path d="M6 4v16M18 4v16M6 12h12"/>',
    call: '<rect x="3" y="4" width="18" height="16" rx="3"/><line x1="7" y1="9" x2="17" y2="9"/><line x1="7" y1="13" x2="17" y2="13"/>',
    olist: '<text x="2" y="8" font-size="7" fill="currentColor" stroke="none">1</text><line x1="11" y1="6" x2="20" y2="6"/><text x="2" y="15" font-size="7" fill="currentColor" stroke="none">2</text><line x1="11" y1="12" x2="20" y2="12"/><text x="2" y="22" font-size="7" fill="currentColor" stroke="none">3</text><line x1="11" y1="18" x2="20" y2="18"/>',
    bull: '<line x1="9" y1="6" x2="20" y2="6"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="18" x2="20" y2="18"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    home: '<path d="M3 11l9-7 9 7M6 10v10h4v-5h4v5h4V10"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',
    list: '<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/>',
    cards: '<rect x="3" y="4" width="7" height="16" rx="2"/><rect x="14" y="4" width="7" height="16" rx="2"/>',
    tiles: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    imagezoom: '<circle cx="10" cy="10" r="6"/><path d="m14.5 14.5 5 5M7.5 10h5m-2.5-2.5v5"/>',
    pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    hash: '<path d="M9 3 6 21m12-18-3 18M4 9h17M3 15h17"/>',
    briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    cart: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
    tag: '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
    folder: '<path d="M3 6h7l2 2h9v11H3z"/>',
    gift: '<polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>',
    camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    plane: '<path d="M17.8 19.2L16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
    car: '<path d="M3 17v-4l2-6h14l2 6v4z"/><line x1="3" y1="13" x2="21" y2="13"/><circle cx="7.5" cy="17.5" r="1.5"/><circle cx="16.5" cy="17.5" r="1.5"/>',
    bulb: '<path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2V18h6v-1.3c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z"/>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M21 2l-9.6 9.6"/><path d="M15.5 7.5l3 3L22 7l-3-3"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    mail: '<path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><polyline points="22 6 12 13 2 6"/>',
    pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    coffee: '<path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/>',
    wallet: '<path d="M3 7a2 2 0 0 1 2-2h14v4"/><path d="M3 7v12a2 2 0 0 0 2 2h16V9H5a2 2 0 0 1-2-2z"/><circle cx="17" cy="15" r="1"/>',
    leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>',
    cloud: '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
    bolt: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2z"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    pie: '<path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>',
    cap: '<path d="M22 10L12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/><line x1="22" y1="10" x2="22" y2="16"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    smile: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>',
    dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11"/>',
    bed: '<path d="M3 20V8M3 14h18v6M21 14v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="11" r="1.5"/>',
    bag: '<path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/>',
    chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
    laptop: '<rect x="3" y="4" width="18" height="12" rx="2"/><line x1="2" y1="20" x2="22" y2="20"/>',
    bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
    dropbox: '<path d="M3 8l9-5 9 5-9 5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
    onedrive: '<path d="M18 10a5 5 0 0 0-9.9-1A4 4 0 0 0 7 17h11a3.5 3.5 0 0 0 0-7z"/>'
  };

  /* Fixed provider and cloud action paths keep their original appearance. */
  var cloudIcons = {
    od: '<path fill="#0364b8" d="M8 7a5.4 5.4 0 0 1 10.3 1.3l-5.2 6L8 7Z"/><path fill="#0078d4" d="M5.1 9.4a4.1 4.1 0 0 1 4.8-2.7l5.9 5 4-1.4A4.6 4.6 0 0 1 19.5 19H6z"/><path fill="#28a8ea" d="M4.8 8.9c2.3 0 4 1.1 5.3 2l4.2 3.2L7 19H5a5 5 0 1 1-.2-10.1Z"/><path fill="#50c9f5" d="M9.9 13.9 16.6 9a4.9 4.9 0 1 1 2.7 10H5z"/>',
    dbx: '<path class="cl-dbmark" fill="#0061ff" d="m6 3 6 3.8L6 10.6 0 6.8zm12 0 6 3.8-6 3.8-6-3.8zM6 10.6l6 3.8-6 3.8-6-3.8zm12 0 6 3.8-6 3.8-6-3.8zm-6 5 6 3.8-6 3.8-6-3.8z"/>',
    dl: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
    upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
    edit: '<path d="M4 16.5V20h3.5L18.6 8.9l-3.5-3.5L4 16.5z"/><path d="m13.8 6.7 3.5 3.5"/>',
    cloud: '<path d="M6.6 19a4.4 4.4 0 0 1-.9-8.7 6 6 0 0 1 11.6-1.5A3.8 3.8 0 0 1 17.8 19z"/>',
    pc: '<rect x="3" y="4.5" width="18" height="12" rx="1.6"/><path d="M9 20.5h6m-3-4v4"/>'
  };

  function drawGlyph(path, cls, stroke) {
    var host = document.createElement('span');
    host.innerHTML = '<svg' + (cls ? ' class="' + cls + '"' : '') + ' viewBox="0 0 24 24" fill="none"' + (stroke ? ' stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"' : '') + ' aria-hidden="true">' + path + '</svg>';
    return host.firstElementChild;
  }

  function cloudGlyph(name, knownOnly) {
    var known = Object.prototype.hasOwnProperty.call(cloudIcons, name);
    if (!known && knownOnly) return null;
    var mark = name === 'od' || name === 'dbx';
    return drawGlyph(known ? cloudIcons[name] : '', 'ic cl-icon' + (mark ? ' cl-mark' : ''), !mark);
  }

  /* svg('date') returns a stroke icon; name only selects a fixed literal. */
  function svg(name, cls) {
    var el = (name === 'od' || name === 'dbx') && U.cloudUI ? cloudGlyph(name) : drawGlyph(Object.prototype.hasOwnProperty.call(I, name) ? I[name] : '', '', true);
    if (cls) el.setAttribute('class', cls);
    return el;
  }

  /* Filled markers share one SVG builder. Callers keep their original color and fallback rules. */
  function filledMarker(shape, attrs, color, cls) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg'), part = document.createElementNS(ns, shape);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    Object.keys(attrs).forEach(function (name) { part.setAttribute(name, attrs[name]); });
    part.setAttribute('fill', color);
    svg.appendChild(part);
    svg.setAttribute('class', cls);
    return svg;
  }

  /* Shared name controls only. Callers retain naming rules, review, and writes
     for their own records and providers. */
  function nameInput(spec) {
    var input = U.el('input', null, spec.cls);
    input.type = 'text'; input.value = spec.value;
    input.setAttribute('aria-label', spec.label);
    if (spec.dir) input.dir = spec.dir;
    if (spec.maxLength) input.maxLength = spec.maxLength;
    if (spec.spellcheck === false) input.spellcheck = false;
    return input;
  }
  function renameActions(form) {
    var bar = U.el('div', null, 'bar'), cancel = U.el('button', 'Cancel', 'ubtn'), rename = U.el('button', 'Rename', 'ubtn pri');
    cancel.type = 'button'; rename.type = form ? 'submit' : 'button';
    bar.appendChild(cancel); bar.appendChild(rename);
    return { bar: bar, cancel: cancel, rename: rename };
  }

  function renameField(input, label) {
    var field = U.el('label', null, 'rename-field');
    field.appendChild(U.el('span', label, 'rename-label'));
    field.appendChild(input);
    return field;
  }
  function renameText(spec) {
    var input = nameInput({ cls: 'rename-input', label: spec.label, value: spec.value,
      dir: 'auto', maxLength: spec.maxLength, spellcheck: false });
    return new Promise(function (resolve) {
      var form = U.el('form', null, 'rename-form'), actions = renameActions(true);
      actions.cancel.onclick = function () { U.modal.close(); };
      form.onsubmit = function (e) { e.preventDefault(); resolve(input.value.trim()); U.modal.close(); };
      form.append(renameField(input, spec.label), actions.bar);
      U.modal.open(spec.title, form, { cls: 'rename-dialog', onClose: function () { resolve(null); } });
      if (!matchMedia('(pointer: coarse)').matches) { input.focus(); input.select(); }
    });
  }

  /* Semantic notice wrapper; placement, timeout and actions belong to caller. */
  function liveNote(tag, text, cls, kind) {
    var note = U.el(tag, text, cls);
    note.setAttribute('role', kind === 'alert' ? 'alert' : 'status');
    return note;
  }
  function replaceInlineAlert(host, selector, message, cls) {
    var old = host.querySelector(selector);
    if (old) old.remove();
    if (message) host.prepend(liveNote('p', message, cls, 'alert'));
  }

  /* Reader-facing names follow the browser locale. Never use this for stored IDs, paths or revision order. */
  function compareDisplayName(a, b) { return a.localeCompare(b); }

  function dot(color, cls) {
    var c = /^#[0-9a-f]{3,8}$/i.test(color || '') ? color : '#9aa0a6';
    return filledMarker('circle', { cx: '12', cy: '12', r: '9' }, c, cls || 'dot');
  }

  function tagMark(color) {
    var c = /^#[0-9a-f]{6}$/i.test(color) ? color : '#34a46c';
    return filledMarker('rect', { x: '1', y: '1', width: '22', height: '22', rx: '6' }, c, 'thashdot');
  }

  /* A Tag's text and color come from its definition. Interactive surfaces
     attach their own existing name/remove controls to the same chip shell. */
  function tagAppearance(node, color, strong) {
    var c = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#9aa0a6';
    node.style.setProperty('--c', c);
    node.style.setProperty('--cb', c + '22');
    if (strong) node.style.setProperty('--cs', c + '2e');
  }
  function tagLabel(node, name) {
    node.append(document.createTextNode('# '), U.el('bdi', name));
    return node;
  }
  function tagChip(tag, opts) {
    var chip = U.el('span', null, 'chip');
    tagAppearance(chip, tag.color, opts && opts.strong);
    if (!opts || !opts.interactive) chip.appendChild(tagLabel(U.el('span'), tag.name));
    return chip;
  }

  /* Shared pick rows for Search, Tasks and Graph. Each view keeps its own
     option state, click actions, focus behavior and menu placement. */
  function filterPickRow(spec) {
    var el = U.el, radio = spec.radio === true;
    var row = el(radio ? 'button' : 'div', null, 'abp-row' + (radio ? ' gtopt' : spec.selected ? ' on' : ''));
    if (radio) { row.type = 'button'; row.tabIndex = -1; }
    row.setAttribute('role', radio ? 'menuitemradio' : 'option');
    if (!radio) row.setAttribute('aria-selected', spec.selected ? 'true' : 'false');
    row.appendChild(el('span', null, 'abp-dot'));
    var label = el('span', spec.label, 'abp-lab');
    if (spec.autoDir) label.dir = 'auto';
    row.appendChild(label);
    if (!radio) row.appendChild(el('span', spec.hint, 'abp-tag'));
    return row;
  }

  /* The three headers use the same chip structure, while the owning view
     retains its own saved state and decides how each chip works. */
  function filterChip(spec) {
    var el = U.el, b = el('button', null, 'tkfbtn' + (spec.extraClass ? ' ' + spec.extraClass : '') + (spec.active ? ' on' : ''));
    b.type = 'button';
    if (spec.disabled) b.disabled = true;
    b.title = spec.label;
    b.setAttribute('aria-label', spec.label);
    if (spec.popup) {
      b.setAttribute('aria-haspopup', spec.popup);
      b.setAttribute('aria-expanded', spec.expanded ? 'true' : 'false');
    } else {
      b.setAttribute('aria-pressed', spec.active ? 'true' : 'false');
    }
    if (spec.icon) b.appendChild(U.fields.svg(spec.icon));
    b.appendChild(el('span', spec.text, 'tkflab'));
    if (spec.popup) b.appendChild(U.fields.svg('chevd', 'tkfchev'));
    return b;
  }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  /* Wraps display text in Unicode LTR isolate marks so dates always read day-month-year
     left to right, even inside RTL (Arabic) text around them. */
  var LRI = '\u2066', PDI = '\u2069';
  function ltr(s) { return LRI + s + PDI; }

  /* '2026-12-06' -> '6 Dec 26'. Anything else comes back as-is. */
  function dateText(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return iso || '';
    return ltr(+m[3] + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1].slice(2));
  }
  /* '2026-12-10' -> 'Thursday' */
  function dayName(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? DAYS[new Date(+m[1], +m[2] - 1, +m[3]).getDay()] : '';
  }

  /* A clickable link element for a url value. Only http and https are ever linked. */
  function link(value, cls) {
    var v = String(value || '').trim();
    if (!/^https?:\/\//i.test(v)) v = /^[\w-]+(\.[\w-]+)+/.test(v) ? 'https://' + v : '';
    if (!v) return el0('span', String(value || ''), cls);
    var a = document.createElement('a');
    a.href = v;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = String(value);
    a.className = 'ulink' + (cls ? ' ' + cls : '');
    a.addEventListener('click', function (e) { e.stopPropagation(); });
    return a;
  }
  function el0(tag, text, cls) { var e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; }

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function addDays(iso, n) {
    var d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  /* The 8 types in the approved order. */
  var TYPES = [
    { id: 'text', label: 'Text' },
    { id: 'number', label: 'Number' },
    { id: 'date', label: 'Date' },
    { id: 'options', label: 'Options' },
    { id: 'checkbox', label: 'Checkbox' },
    { id: 'node', label: 'Link to node' },
    { id: 'url', label: 'URL' },
    { id: 'file', label: 'Attach file' },
    { id: 'od', label: 'OneDrive' },
    { id: 'dbx', label: 'Dropbox' }
  ];

  function def(type) {
    for (var i = 0; i < TYPES.length; i++) if (TYPES[i].id === type) return TYPES[i];
    return TYPES[0];
  }

  /* The empty value a field starts with (the template default applied when a tag is added). */
  function empty(type) {
    return type === 'checkbox' ? false : type === 'number' ? null : type === 'options' || type === 'node' || type === 'file' || type === 'od' || type === 'dbx' ? null : '';
  }

  /* Filter operators per type. node and file fields cannot be filtered yet. */
  var OPS = {
    text: [{ id: 'contains', label: 'contains' }],
    url: [{ id: 'contains', label: 'contains' }],
    number: [{ id: 'is', label: 'is' }, { id: 'over', label: 'over' }, { id: 'under', label: 'under' }],
    date: [{ id: 'within', label: 'within' }, { id: 'before', label: 'before' }, { id: 'after', label: 'after' }, { id: 'is', label: 'is' }],
    options: [{ id: 'is', label: 'is' }],
    checkbox: [{ id: 'is', label: 'is' }],
    node: [],
    file: [],
    od: [],
    dbx: []
  };

  /* Arabic-aware text folding shared by Search and tag filters: hamza/alef
     variants, taa marbuta, alef maksura, diacritics, tatweel, Arabic digits. */
  var FOLD = { '\u0622': '\u0627', '\u0623': '\u0627', '\u0625': '\u0627', '\u0671': '\u0627',
    '\u0624': '\u0648', '\u0626': '\u064a', '\u0629': '\u0647', '\u0649': '\u064a' };
  function foldChar(c) {
    var code = c.charCodeAt(0);
    if ((code >= 0x064b && code <= 0x0652) || code === 0x0670 || code === 0x0640) return '';
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
    return FOLD[c] || c;
  }
  function normText(s, withOffsets) {
    var raw = String(s == null ? '' : s), low = raw.toLowerCase(), out = '';
    if (withOffsets !== true) {
      for (var i = 0; i < low.length; i++) out += foldChar(low[i]);
      return out;
    }
    var from = [], to = [], pos = 0, offset = 0;
    /* Use the actual lowercased string (context matters for final sigma) and
       take widths from each source code point. An expanded character such as
       İ still maps back to its one source position, not the following letter. */
    for (var source of raw) {
      var next = pos + source.length;
      for (var n = source.toLowerCase().length; n > 0; n--) {
        var folded = foldChar(low[offset++]);
        if (!folded) continue;
        out += folded; from.push(pos); to.push(next);
      }
      pos = next;
    }
    return { text: out, from: from, to: to };
  }

  /* Does a stored value pass one filter? filter = { field, op, value }. fieldDef = the tag's field. */
  function match(fieldDef, filter, value) {
    var t = fieldDef.type, op = filter.op, want = filter.value;
    if (t === 'text' || t === 'url') return normText(value).indexOf(normText(want)) >= 0;
    if (t === 'number') {
      var n = value == null || value === '' ? null : +value, w = +want;
      if (n == null || !isFinite(n) || !isFinite(w)) return false;
      return op === 'over' ? n > w : op === 'under' ? n < w : n === w;
    }
    if (t === 'date') {
      if (!value) return false;
      value = dpart(value);
      if (op === 'within') { var days = +want || 7, t0 = today(); return value >= t0 && value <= addDays(t0, days); }
      if (op === 'before') return value < want;
      if (op === 'after') return value > want;
      return value === want;
    }
    if (t === 'options') return value === want;
    if (t === 'checkbox') return !!value === (want === 'checked');
    return true;
  }

  /* Short display text for one value ('Dec 12', an option label, 'Yes'). */
  function text(fieldDef, value, nodeTitle) {
    if (value == null || value === '') return '';
    var t = fieldDef.type;
    if (t === 'date') return dateTimeText(value);
    if (t === 'checkbox') return value ? 'Yes' : '';
    if (t === 'options') {
      var os = fieldDef.options || [];
      for (var i = 0; i < os.length; i++) if (os[i].id === value) return os[i].label;
      return '';
    }
    if (t === 'node') return nodeTitle || '';
    if (t === 'od' || t === 'dbx') return value && typeof value === 'object' ? String(value.name || '') : '';
    return String(value);
  }

  /* A Date field stores 'YYYY-MM-DD', or 'YYYY-MM-DDTHH:MM' when a time is set. Two extra keys sit next to it in the page's
     values: <field id>~r = 'at' (Reminder on) and <field id>~p = 'day' | 'week' | 'month' | 'year' (Repeat). */
  function dpart(v) { return typeof v === 'string' ? v.slice(0, 10) : ''; }
  function tpart(v) { return typeof v === 'string' && /T\d{2}:\d{2}$/.test(v) ? v.slice(11, 16) : ''; }
  function remKey(f) { return f.id + '~r'; }
  function repKey(f) { return f.id + '~p'; }
  /* A line's own Date field uses the same picker but stores the options beside its value. */
  function inlineDate(f) { return { value: f.value || '', reminder: f.reminder || '', repeat: f.repeat || '' }; }
  function inlineDateContext(f, setDate, done) {
    var vals = {};
    vals[remKey(f)] = f.reminder;
    vals[repKey(f)] = f.repeat;
    return { vals: vals, setDate: setDate, done: done };
  }
  /* '22:05' -> '10:05 PM'. Anything else comes back as-is. */
  function timeText(t) {
    var m = /^(\d{2}):(\d{2})$/.exec(t || '');
    if (!m) return t || '';
    var h = +m[1], ap = h >= 12 ? 'PM' : 'AM';
    return (h % 12 || 12) + ':' + m[2] + ' ' + ap;
  }
  function dateTimeText(v) { var t = tpart(v); return dateText(dpart(v)) + (t ? ', ' + timeText(t) : ''); }

  /* A page counts as done when its own checkbox (the one a task tag gives a line) is checked, or any Checkbox field of the same tag is. */
  function isDone(def0, vals, node) {
    if (node && node.cb === 2) return true;
    return (def0.fields || []).some(function (f) { return f.type === 'checkbox' && vals && vals[f.id]; });
  }
  /* The date a repeating Date shows now: the stored day, moved forward by its repeat until it is today or later. */
  function nextDay(iso, rep) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m || !rep) return iso;
    var t0 = today(), y = +m[1], mo = +m[2] - 1, d = +m[3], n = 0;
    var cm = /^(\d{1,3}):(day|week|month|year)$/.exec(rep), step = cm ? Math.max(1, +cm[1]) : 1, unit = cm ? cm[2] : rep;
    if (!/^(day|week|month|year)$/.test(unit)) return iso;
    function mk() {
      var k = n * step, x;
      if (unit === 'day') x = new Date(y, mo, d + k);
      else if (unit === 'week') x = new Date(y, mo, d + 7 * k);
      else {
        /* Clamp to the target month's last day, anchored on the original day:
           Jan 31 monthly -> Feb 28/29 -> Mar 31 (never Mar 3 drift). */
        var ty = unit === 'month' ? y + Math.floor((mo + k) / 12) : y + k;
        var tm = unit === 'month' ? (mo + k) % 12 : mo;
        var last = new Date(ty, tm + 1, 0).getDate();
        x = new Date(ty, tm, Math.min(d, last));
      }
      return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2);
    }
    var cur = mk();
    while (cur < t0 && n < 20000) { n++; cur = mk(); }
    return cur;
  }
  /* 'overdue' before today, 'today' on today, '' otherwise or when done. */
  function dateState(iso, done) {
    if (done || !/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return '';
    var t0 = today();
    return iso < t0 ? 'overdue' : iso === t0 ? 'today' : '';
  }
  /* The thin outline line only accents dates with a one-off reminder. */
  function outlineDateState(day, reminder, repeat, done) {
    return reminder && !repeat ? dateState(day, done) : '';
  }
  /* The first Date field of a tag: the one rows, tiles and the calendar show. */
  function dateField(def0) {
    var fs = def0.fields || [];
    for (var i = 0; i < fs.length; i++) if (fs[i].type === 'date') return fs[i];
    return null;
  }
  /* The date to show for one page (first filled Date field).
     -> { f, v, day, eff, time, rem, rep, state } or null. eff = the day after Repeat is applied; state is overdue / today / ''. */
  function pickDate(def0, vals, node) {
    var fs = def0.fields || [], f = null, i;
    for (i = 0; i < fs.length; i++) if (fs[i].type === 'date' && dpart(vals[fs[i].id])) { f = fs[i]; break; }
    if (!f) return null;
    for (i = 0; i < fs.length; i++) if (fs[i].type === 'date' && dpart(vals[fs[i].id]) && (vals[remKey(fs[i])] === 'at' || vals[repKey(fs[i])])) { f = fs[i]; break; }
    var v = vals[f.id], rep = vals[repKey(f)] || '', rem = vals[remKey(f)] === 'at', eff = nextDay(dpart(v), rep);
    return { f: f, v: v, day: dpart(v), eff: eff, time: tpart(v), rem: rem, rep: rep, state: rem || rep ? dateState(eff, isDone(def0, vals, node)) : '' };
  }

  U.fields = {
    TYPES: TYPES, OPS: OPS,
    svg: svg, dot: dot, tagMark: tagMark, cloudGlyph: cloudGlyph, filterPickRow: filterPickRow, filterChip: filterChip,
    nameInput: nameInput, renameActions: renameActions, renameField: renameField, renameText: renameText,
    liveNote: liveNote, replaceInlineAlert: replaceInlineAlert,
    compareDisplayName: compareDisplayName,
    tagAppearance: tagAppearance, tagLabel: tagLabel, tagChip: tagChip,
    def: def, empty: empty, match: match, text: text,
    dpart: dpart, tpart: tpart, remKey: remKey, repKey: repKey, inlineDate: inlineDate, inlineDateContext: inlineDateContext, dateTimeText: dateTimeText, timeText: timeText, isDone: isDone, nextDay: nextDay, dateState: dateState, outlineDateState: outlineDateState, dateField: dateField, pickDate: pickDate,
    dateText: dateText, dayName: dayName, normText: normText, link: link, today: today, addDays: addDays, MONTHS: MONTHS, ltr: ltr
  };
})();
