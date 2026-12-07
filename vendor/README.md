# Document reading assets

These files are loaded only when the user chooses to read a document. OCR, PDF rendering and Office-file extraction run in the browser; document contents are not uploaded to the app server.

- `pdfjs/`: PDF.js 4.10.38, Apache-2.0; upstream `mozilla/pdf.js`.
- `tesseract/`: tesseract-wasm 0.11.0, BSD-2-Clause; upstream `robertknight/tesseract-wasm`.
- `tesseract/models/ara.traineddata.gz`, `eng.traineddata.gz`, and `fra.traineddata.gz`: Tesseract 4.0.0 best-int Arabic, English, and French models from the corresponding `@tesseract.js-data/*` packages, MIT-licensed.

Keep the accompanying license files with these assets. Models are fetched on demand, decompressed in memory, and used locally for OCR. The Arabic model is the default; English and French are selectable in the reader.
