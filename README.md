# DrugScan AI – Smart Drug Interaction Checker
Educational clinical decision-support tool. Not a replacement for a doctor or pharmacist.

## Run
1. Install Node.js 18+ (https://nodejs.org).
2. Download the DDInter CSV files (no public API exists, only downloads):
   - http://ddinter.scbdd.com/download/  (DDInter 1.0 download page, CSV files by ATC class)
   - DDInter 2.0 site: https://ddinter2.scbdd.com  (look for its Download page)
   Put all .csv files in `data/ddinter/`.
3. `node server.js`  → open http://localhost:3000
   On first start the server downloads the Egyptian drugs dataset (~36 MB) from
   https://github.com/mahmoudfalous/eg-drugs and caches it in `data/eg_drugs.json`.

## What calls what
| Feature | Source |
|---|---|
| Drug name / Arabic name / barcode → active ingredient, warnings | eg-drugs dataset, fetched from GitHub by the server, served through `GET /api/drugs?q=` |
| Interaction severity (Major / Moderate / Minor) | DDInter CSVs, `POST /api/interactions` |
| Mechanism + consequence text | `data/curated.json` (16 demo entries, replace/extend after pharmacist review). Pairs without text show the DDInter IDs. |
| Barcode scan | Browser camera / photo / typed number. Decoded with the native `BarcodeDetector` when available, otherwise ZXing (loaded from CDN, needs internet). The number is then looked up in the eg-drugs dataset through `GET /api/drugs?q=<barcode>` (exact match; UPC-A/EAN-13 leading zeros are ignored) |
| Reminders / notifications | Browser (works while the page is open) |

## How interactions are detected
Active ingredients are split on `+`, salts/doses removed, synonyms mapped (paracetamol→acetaminophen, …),
then every ingredient pair of every medicine pair is looked up in DDInter; the highest severity wins.
Same ingredient twice = duplicate therapy. Pair not found or level Unknown = "Insufficient data" (never shown as safe).

## Limits
- Only about 10.5k of the 27.6k records in eg-drugs have a barcode, and a few barcodes are shared by unrelated products in the dataset, so always confirm the name on the box.
- Warning flags in eg-drugs are auto-generated from ingredient-level FDA info: show as general cautions only.
- Licences: DDInter data CC BY-NC-SA 4.0 (non-commercial, attribute, share-alike). eg-drugs: educational/research/non-commercial; cite "Egyptian Drug Database (eg_drugs), Mahmoud Mohamed, June 2026".
- Pharmacist verification required for every major alert.

## Test
1. Add Coumadin + Brufen in My Medicines → red alert (needs DDInter CSVs for the DDInter source).
2. Check tab → pick 2+ medicines → Check.
3. Scan tab → scan the barcode with the camera (needs HTTPS or localhost), upload a photo of it, or type the number → confirm the matching medicine. Try `6221000000010`.
4. Reminders → add a time one minute ahead, enable notifications.
5. Report → Pharmacist mode → review, note, Print / Save as PDF.
