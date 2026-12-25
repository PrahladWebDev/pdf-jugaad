// Every tool that needs only a short form. Panels, search and batch recipes all read this list.
const PG = { k: 'pages', label: 'Pages', type: 'pages', hint: 'All pages. Or 1-3, 5, odd, last' };
const COLOR = { k: 'color', label: 'Colour', type: 'color', def: '#2b2118' };
const num = (k, label, def, unit, x = {}) => ({ k, label, type: 'number', def, unit, ...x });
const sel = (k, label, options, def = options[0]?.v ?? options[0]) => ({ k, label, type: 'select', options, def });
const chk = (k, label, def = false) => ({ k, label, type: 'check', def });
const txt = (k, label, x = {}) => ({ k, label, type: 'text', def: '', ...x });
const WHERE = sel('where', 'Position', [['bottom center', 'Bottom centre'], ['bottom right', 'Bottom right'], ['bottom left', 'Bottom left'], ['top center', 'Top centre'], ['top right', 'Top right'], ['top left', 'Top left']].map(([v, t]) => ({ v, t })));
const SIZE = sel('size', 'Paper', ['A4', 'A3', 'A5', 'Letter', 'Legal']);

export const TASKS = [
  { id: 'read', name: 'Read', icon: 'PhBookOpen' }, { id: 'pages', name: 'Pages', icon: 'PhFiles' }, { id: 'sign', name: 'Fill & sign', icon: 'PhSignature' },
  { id: 'edit', name: 'Edit', icon: 'PhPencilSimple' }, { id: 'comment', name: 'Comment', icon: 'PhChatText' }, { id: 'stamp', name: 'Stamp', icon: 'PhStamp' },
  { id: 'size', name: 'Size & scan', icon: 'PhArrowsInSimple' }, { id: 'protect', name: 'Protect', icon: 'PhShieldCheck' }, { id: 'convert', name: 'Convert', icon: 'PhFileArrowDown' },
  { id: 'measure', name: 'Measure', icon: 'PhRuler' }, { id: 'compare', name: 'Compare', icon: 'PhColumns' }, { id: 'check', name: 'Check', icon: 'PhListChecks' }, { id: 'batch', name: 'Batch', icon: 'PhStack' },
];

// batch: can run on many files. words: extra search terms.
export const TOOLS = [
  { id: 'pages.rotate', task: 'pages', title: 'Rotate', done: 'Pages rotated', batch: 1, fields: [PG, sel('by', 'Turn', [{ v: 90, t: 'Right' }, { v: -90, t: 'Left' }, { v: 180, t: 'Upside down' }])] },
  { id: 'pages.delete', task: 'pages', title: 'Delete pages', done: 'Pages deleted', batch: 1, words: 'remove', fields: [{ ...PG, hint: 'For example 2, 5-7', need: 1 }] },
  { id: 'pages.keep', task: 'pages', title: 'Keep only some pages', done: 'Other pages removed', batch: 1, words: 'extract', fields: [{ ...PG, hint: 'For example 1-3', need: 1 }] },
  { id: 'pages.move', task: 'pages', title: 'Move pages', done: 'Pages moved', words: 'reorder arrange', fields: [{ ...PG, need: 1, hint: 'For example 4-6' }, num('to', 'Put them at position', 1)] },
  { id: 'pages.reverse', task: 'pages', title: 'Reverse the order', done: 'Order reversed', batch: 1, fields: [] },
  { id: 'pages.duplicate', task: 'pages', title: 'Duplicate pages', done: 'Pages duplicated', words: 'copy', fields: [{ ...PG, need: 1, hint: 'For example 1' }] },
  { id: 'pages.blank', task: 'pages', title: 'Insert blank pages', done: 'Blank pages added', fields: [num('after', 'After page', 0, '', { hint: '0 puts them first' }), num('count', 'How many', 1)] },
  { id: 'pages.insert', task: 'pages', title: 'Insert from another PDF', done: 'Pages inserted', words: 'add merge combine', fields: [{ k: 'file', label: 'PDF file', type: 'file', accept: '.pdf', need: 1 }, { ...PG, label: 'Its pages' }, num('after', 'After page', '', '', { hint: 'Empty puts them last' })] },
  { id: 'pages.crop', task: 'pages', title: 'Crop margins', done: 'Pages cropped', batch: 1, words: 'trim', note: 'Cropping hides the edges, it does not delete them. To remove private text, use Redact.', fields: [PG, num('top', 'Top', 10, 'mm'), num('bottom', 'Bottom', 10, 'mm'), num('left', 'Left', 10, 'mm'), num('right', 'Right', 10, 'mm')] },
  { id: 'pages.uncrop', task: 'pages', title: 'Undo cropping', done: 'Cropping removed', batch: 1, fields: [PG] },
  { id: 'pages.resize', task: 'pages', title: 'Change paper size', done: 'Paper size changed', batch: 1, words: 'a4 letter', fields: [PG, SIZE, sel('turn', 'Direction', [{ v: 'auto', t: 'Same as the page' }, { v: 'tall', t: 'Portrait' }, { v: 'wide', t: 'Landscape' }]), sel('fit', 'Content', [{ v: 'scale', t: 'Scale to fit' }, { v: 'page only', t: 'Keep its size' }])] },
  { id: 'pages.impose', task: 'pages', title: 'Several pages per sheet', done: 'Sheets made', batch: 1, words: 'n-up booklet print save paper', fields: [sel('per', 'Pages per sheet', [2, 4, 6, 9, 16]), SIZE, chk('border', 'Draw a border around each page'), chk('booklet', 'Order as a fold-over booklet')] },
  { id: 'pages.labels', task: 'pages', title: 'Page labels (i, ii, 1, 2)', done: 'Page labels set', words: 'roman numbering', fields: [num('from', 'From page', 1), sel('style', 'Style', [{ v: 'D', t: '1, 2, 3' }, { v: 'r', t: 'i, ii, iii' }, { v: 'R', t: 'I, II, III' }, { v: 'a', t: 'a, b, c' }, { v: 'A', t: 'A, B, C' }]), txt('prefix', 'Prefix'), num('start', 'Start at', 1)] },

  { id: 'stamp.numbers', task: 'stamp', title: 'Page numbers', done: 'Page numbers added', batch: 1, fields: [PG, sel('format', 'Format', ['1', '1 of 10', 'Page 1', '- 1 -', 'पृष्ठ 1']), WHERE, num('start', 'Start at', 1), num('size', 'Text size', 10, 'pt'), num('margin', 'From the edge', 10, 'mm'), COLOR] },
  { id: 'stamp.watermark', task: 'stamp', title: 'Watermark', done: 'Watermark added', batch: 1, words: 'confidential draft logo गोपनीय', fields: [PG, txt('text', 'Text', { def: 'CONFIDENTIAL' }), { k: 'file', label: 'Or a picture', type: 'file', accept: 'image/*', picture: 1 }, num('opacity', 'Strength', 18, '%'), num('angle', 'Angle', 45, '°'), chk('tile', 'Repeat across the page'), chk('under', 'Behind the text'), { ...COLOR, def: '#c22f1f' }] },
  { id: 'stamp.header', task: 'stamp', title: 'Header and footer', done: 'Header and footer added', batch: 1, note: 'Write {page}, {pages} or {date} to fill them in.', fields: [PG, txt('hl', 'Top left'), txt('hc', 'Top centre'), txt('hr', 'Top right'), txt('fl', 'Bottom left'), txt('fc', 'Bottom centre'), txt('fr', 'Bottom right'), num('size', 'Text size', 9, 'pt'), COLOR] },
  { id: 'stamp.bates', task: 'stamp', title: 'Bates numbers', done: 'Bates numbers added', batch: 1, words: 'legal court', fields: [PG, txt('prefix', 'Prefix'), num('start', 'Start at', 1), num('digits', 'Digits', 6), { ...WHERE, def: 'bottom right' }, COLOR] },
  { id: 'stamp.background', task: 'stamp', title: 'Page background', done: 'Background added', batch: 1, words: 'letterhead', fields: [PG, { ...COLOR, def: '#fff6e0' }, { k: 'file', label: 'Or a picture', type: 'file', accept: 'image/*', picture: 1 }, num('opacity', 'Strength', 100, '%')] },
  { id: 'stamp.marks', task: 'stamp', title: 'Printer’s marks', done: 'Printer’s marks added', batch: 1, words: 'crop registration press', fields: [PG] },
  { id: 'stamp.remove', task: 'stamp', title: 'Remove stamps', done: 'Stamps removed', batch: 1, note: 'Works on stamps added with PDF Jugaad.', fields: [sel('kind', 'Which', [{ v: 'all', t: 'All of them' }, { v: 'numbers', t: 'Page numbers' }, { v: 'watermark', t: 'Watermark' }, { v: 'header', t: 'Header and footer' }, { v: 'bates', t: 'Bates numbers' }, { v: 'background', t: 'Background' }, { v: 'marks', t: 'Printer’s marks' }])] },

  { id: 'edit.replace', task: 'edit', title: 'Find and replace', done: 'Text replaced', batch: 1, words: 'change words', fields: [txt('find', 'Find', { need: 1 }), txt('replace', 'Replace with'), PG, chk('matchCase', 'Match capitals'), chk('whole', 'Whole words only'), chk('regex', 'Use a pattern (regex)')] },
  { id: 'link.auto', task: 'edit', title: 'Turn web addresses into links', done: 'Links added', batch: 1, fields: [] },
  { id: 'link.clear', task: 'edit', title: 'Remove all links', done: 'Links removed', batch: 1, fields: [] },
  { id: 'doc.autoOutline', task: 'edit', title: 'Make bookmarks from headings', done: 'Bookmarks made', batch: 1, words: 'contents outline', fields: [] },
  { id: 'doc.info', task: 'edit', title: 'Title, author and keywords', done: 'Properties saved', batch: 1, words: 'metadata properties', fields: [txt('Title', 'Title', { from: 'info' }), txt('Author', 'Author', { from: 'info' }), txt('Subject', 'Subject', { from: 'info' }), txt('Keywords', 'Keywords', { from: 'info' })] },
  { id: 'doc.attach', task: 'edit', title: 'Attach a file', done: 'File attached', fields: [{ k: 'file', label: 'File', type: 'file', accept: '*/*', need: 1 }] },
  { id: 'doc.detach', task: 'edit', title: 'Remove attached files', done: 'Attachments removed', batch: 1, fields: [] },

  { id: 'mark.word', task: 'comment', title: 'Highlight every match', done: 'Matches highlighted', batch: 1, words: 'find word', fields: [txt('find', 'Word or phrase', { need: 1 }), { ...COLOR, def: '#ffc93c' }, chk('matchCase', 'Match capitals'), chk('whole', 'Whole words only')] },
  { id: 'mark.flatten', task: 'comment', title: 'Make comments permanent', done: 'Comments are now part of the page', batch: 1, words: 'flatten', fields: [] },
  { id: 'mark.clear', task: 'comment', title: 'Delete all comments', done: 'Comments deleted', batch: 1, fields: [PG] },

  { id: 'doc.compressTo', task: 'size', title: 'Compress to an exact size', done: 'File compressed', batch: 1, words: 'kb reduce 100 200 form upload ssc upsc', fields: [{ k: 'kb', label: 'Largest size', type: 'kb', def: 200, unit: 'KB' }, chk('allowRaster', 'If needed, turn pages into pictures', true)], note: 'Pictures are shrunk first. Turning pages into pictures makes text impossible to select, so it is used only when nothing else reaches the size.' },
  { id: 'doc.compress', task: 'size', title: 'Compress, keep quality', done: 'File compressed', batch: 1, words: 'reduce small', fields: [sel('level', 'How much', [{ v: 'light', t: 'A little, best quality' }, { v: 'medium', t: 'Medium' }, { v: 'strong', t: 'A lot, for sharing' }], 'medium'), chk('gray', 'Make pictures grey')] },
  { id: 'doc.clean', task: 'size', title: 'Clean up scanned pages', done: 'Pages cleaned', batch: 1, words: 'deskew straighten black white scanner', note: 'Pages become pictures. Text that can be read now stays searchable.', fields: [PG, sel('mode', 'Look', [{ v: 'clean paper', t: 'Clean white paper' }, { v: 'black and white', t: 'Black and white' }, { v: 'grey', t: 'Grey' }, { v: 'colour', t: 'Keep the colours' }]), chk('deskew', 'Straighten', true), sel('dpi', 'Sharpness', [{ v: 150, t: '150 dpi' }, { v: 200, t: '200 dpi' }, { v: 300, t: '300 dpi' }], 200)] },
  { id: 'doc.repair', task: 'size', title: 'Repair the file', done: 'File repaired', batch: 1, words: 'damaged broken fix', fields: [] },

  { id: 'redact.find', task: 'protect', hide: 1, title: 'Mark matches for redaction', batch: 1, done: 'Matches marked', fields: [txt('find', 'Words', { need: 1 })] },
  { id: 'redact.apply', task: 'protect', hide: 1, title: 'Apply redactions', batch: 1, done: 'Redactions applied', fields: [] },
  { id: 'protect.clean', task: 'protect', hide: 1, title: 'Remove hidden information', batch: 1, done: 'Hidden information removed', fields: [] },
  { id: 'form.detect', task: 'sign', hide: 1, title: 'Find blanks and add fields', batch: 1, done: 'Fields added', fields: [] },
  { id: 'form.flatten', task: 'sign', hide: 1, title: 'Make answers permanent', batch: 1, done: 'Answers are now part of the page', fields: [] },
  { id: 'form.clear', task: 'sign', hide: 1, title: 'Clear the form', done: 'Form cleared', batch: 1, fields: [] },
  { id: 'doc.tag', task: 'check', hide: 1, title: 'Tag for screen readers', batch: 1, done: 'File tagged', fields: [sel('lang', 'Language', [{ v: 'en-IN', t: 'English' }, { v: 'hi-IN', t: 'Hindi' }])] },
  { id: 'doc.lang', task: 'check', hide: 1, title: 'Set the language', batch: 1, done: 'Language set', fields: [sel('lang', 'Language', [{ v: 'en-IN', t: 'English (India)' }, { v: 'hi-IN', t: 'Hindi' }, { v: 'mr-IN', t: 'Marathi' }, { v: 'ne-NP', t: 'Nepali' }])] },
  { id: 'doc.tips', task: 'check', hide: 1, title: 'Describe form fields from their names', batch: 1, done: 'Fields described', fields: [] },
];
export const tool = (id) => TOOLS.find((t) => t.id === id);
export const defaults = (t, info = {}) => Object.fromEntries(t.fields.map((f) => [f.k, f.from === 'info' ? info[f.k] || '' : f.def ?? (f.type === 'check' ? false : '')]));

export const EXPORTS = [
  { id: 'docx', name: 'Word', ext: 'docx', note: 'Text, headings, tables and pictures. Complex layouts will shift.' },
  { id: 'xlsx', name: 'Excel', ext: 'xlsx', note: 'Tables become cells, one sheet per page.' },
  { id: 'pptx', name: 'PowerPoint', ext: 'pptx', note: 'One slide per page with editable text.' },
  { id: 'pptx-exact', name: 'PowerPoint, exact look', ext: 'pptx', note: 'Each page as a picture on a slide.' },
  { id: 'png', name: 'PNG pictures', ext: 'png' }, { id: 'jpg', name: 'JPG pictures', ext: 'jpg' },
  { id: 'csv', name: 'CSV table', ext: 'csv', note: 'Tables only.' }, { id: 'html', name: 'Web page', ext: 'html' }, { id: 'md', name: 'Markdown', ext: 'md' }, { id: 'txt', name: 'Plain text', ext: 'txt' },
];
