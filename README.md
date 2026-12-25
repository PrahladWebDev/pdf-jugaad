# PDF Jugaad

PDF tools that run fully in the browser. Files are never uploaded.
Built with Vue 3, Vite, PDFium, pdf-lib, qpdf and Tesseract.

## Run it

```
npm install
npm run dev      # http://localhost:5173
npm test         # engine tests
npm run build    # makes dist/
```

Some tests use `qpdf`, `poppler-utils` and LibreOffice when they are installed, and skip those checks when they are not.

## Where things are

| Path | What it does |
|---|---|
| `src/engine/` | All PDF work. Plain JavaScript, no Vue. Runs in a web worker |
| `src/engine/worker.js` | The list of every operation the screens can call |
| `src/catalog.js` | Tools with a simple form. Add one here and it appears in its panel, in search and in Batch |
| `src/lib/store.js` | Open files, undo steps, saving |
| `src/components/` | The screens. `PageView.vue` handles everything drawn on a page |
| `src/styles.css` | Colours, type and shared controls. Change the look by editing the variables at the top |
| `scripts/copy-assets.mjs` | Copies WebAssembly, OCR data and fonts into `public/assets` before each build |
| `deploy/nginx.conf` | Site config |

## Deploy

On your laptop (PowerShell), after making an empty GitHub repo called `pdf-jugaad`:

```
git init
git add .
git commit -m "PDF Jugaad"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/pdf-jugaad.git
git push -u origin main
```

Add a DNS A record for `pdf` pointing to the VPS. Then on the VPS:

```
cd /var/www/projects
git clone https://github.com/YOUR_USERNAME/pdf-jugaad.git
cd pdf-jugaad
npm ci
npm run build
sudo cp deploy/nginx.conf /etc/nginx/sites-available/pdf-jugaad
sudo ln -s /etc/nginx/sites-available/pdf-jugaad /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d pdf.prahladsingh.in
```

It is a static site: no PM2, port, database or `.env`.

To update later: `git pull`, then `npm ci`, then `npm run build`.

Needs Node 20.19+ or 22.12+ to build.

## Handy to know

- Right-click a page (press and hold on a phone) for the tool wheel. Shift + right-click gives the browser's own menu.
- Shift + R shows or hides the rulers. Drag out of a ruler for a guide line; things you move snap to it. Click the corner to change units.
- Guides are only for lining things up. They are not saved in the PDF.

## How edits are kept safe

After every text edit, redaction and object move, the page is read back and drawn again. If anything outside the edited spot changed, the edit is redone another way or refused. See `src/engine/surgery.js`.

## Known limits

- Editing works on one paragraph at a time and aligns it left. Text inside grouped drawings cannot be edited in place.
- When a PDF's own font lacks a letter you type, the closest built-in font is used, so the look can change slightly.
- A few PDFs with extremely dense patterns can take very long to draw.
- New text can be English or Hindi (Devanagari). Other scripts are shown but cannot be typed.
- Word, Excel and PowerPoint exports are rebuilt from the text, so complex layouts shift.
- No PDF/A, XFA forms, USB-token signatures or trusted timestamps.
- Very large files are limited by the device's memory.

## Licences

Library licences are written to `public/licences.txt` at build time and linked from the home page. Keep that link.
`libheif-bundle.js` is LGPL-3.0: keep it as a separate, unmodified file.
