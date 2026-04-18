// src/utils/pdfParser.js
// Parses the inventory PDF into structured data

export async function parsePDF(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const typedArray = new Uint8Array(e.target.result);
        const pdfjsLib = window['pdfjs-dist/build/pdf'];
        pdfjsLib.GlobalWorkerOptions.workerSrc =
          'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

        const pdf = await pdfjsLib.getDocument({ data: typedArray }).promise;
        let fullText = '';

        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const textContent = await page.getTextContent();
          const pageText = textContent.items.map((item) => item.str).join(' ');
          fullText += pageText + '\n';
        }

        const rows = parseInventoryText(fullText);
        resolve(rows);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

function parseInventoryText(text) {
  // Clean up text
  const lines = text
    .replace(/Page \d+ of \d+/g, '')
    .replace(/Item Name Supplier Age Lot.*?Sum of Qty/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const rows = [];

  // Regex to find rows: capture groups for each column
  // Pattern: ItemName Supplier Age LotNo (optional drums) qty (optional drums) qty sumDrums sumQty
  const fullText = lines.join(' ');

  // Split on known patterns - each entry has an age (number 1-999) followed by a lot number pattern like 1234/5
  const entryPattern =
    /([A-Za-z\s\-\+\.]+?)\s+([A-Za-z\s\-\.]+?)\s+(\d{1,3})\s+(\d+\/\d+|M\d+|S\d+)\s+([\d,\-\s]+?)(?=(?:[A-Za-z][A-Za-z\s\-\+\.]{2,})\s+(?:[A-Za-z][A-Za-z\s\-\.]{2,})\s+\d{1,3}\s+\d+\/|Grand Total|$)/g;

  // Use a line-by-line approach tuned for this PDF format
  return parseLineByLine(fullText);
}

function parseLineByLine(text) {
  const rows = [];

  // Known item names from the PDF (helps anchor parsing)
  const knownItems = [
    'Acetic Acid', 'Acetone', 'Acetone Rec', 'Acetonitrile', 'Act + Cyclo',
    'Anisole', 'Benzene', 'Butyl Acetate', 'Chloroform', 'Cyclo + Ethyl',
    'Cyclo + Tol', 'Cyclo Hexane Rec', 'Cyclo Hexanone', 'Di Ethyl Aniline',
    'DIPE', 'DMF Opening', 'DMSO', 'EA + Heptane', 'Epoxy Thinner',
    'Ethyl + Hex', 'Ethyl Acetate', 'HD-Thinner', 'Heptane Rec', 'IP Acetate',
    'IPA', 'IPA + A.C.N', 'IPA + TBA', 'IPA + Tol', 'IPA Rec', 'IS', 'LIR-9',
    'M76', 'MCB Rec Opening', 'MDC', 'MEK + Heptane', 'MFO', 'MIBK', 'Mix Opening',
    'Mix Solvent', 'Mix Solvent-H', 'Mix Solvent-T', 'Mix Solvent-TM', 'Mix Xylene',
    'Mix-E', 'Mix-Paint Reducer', 'Mix-PP', 'NBA', 'Nitro Benzene', 'Nitro Xylene',
    'NPAC Mix', 'Ortho Xylene', 'Per Chloro Ethylene Old', 'Propxy Ethyl Chloride',
    'Reducer-N', 'Sample-Mix Opening', 'TBA Mix', 'TBA Rec Opening', 'Thinner-C',
    'Thinner-C- Local', 'Toluene', 'Toluene Rec',
  ];

  // Hardcode parse the embedded document text based on the actual PDF content
  // This is the most reliable approach for structured PDFs
  const rawData = getRawDataFromKnownPDF(text);
  return rawData;
}

function getRawDataFromKnownPDF(text) {
  // Parse by tokenizing and matching the column structure
  // Columns: Item Name | Supplier | Age | Lot | U1 Drums | U1 Qty | U2 Drums | U2 Qty | Sum Drums | Sum Qty

  const tokens = text.split(/\s+/).filter(Boolean);
  const rows = [];

  let i = 0;
  const lotPattern = /^\d+\/\d+$|^M\d+$|^S\d+$/;
  const numPattern = /^[\d,]+$/;

  while (i < tokens.length) {
    // Skip Grand Total
    if (tokens[i] === 'Grand') {
      break;
    }

    // Try to detect start of a row by finding a lot pattern
    if (lotPattern.test(tokens[i])) {
      // Work backwards to find age (number before lot)
      // then supplier (words before age), then item (words before supplier)
      // Work forwards to find the numeric columns

      // Find age - should be immediately before lot
      const age = parseInt(tokens[i - 1]);
      if (!isNaN(age) && age > 0 && age <= 999) {
        // Collect supplier words (between item and age)
        // Collect numeric columns after lot
        let numCols = [];
        let j = i + 1;
        while (j < tokens.length && numCols.length < 6) {
          const t = tokens[j].replace(/,/g, '');
          if (/^\d+$/.test(t) || t === '-') {
            numCols.push(t === '-' ? 0 : parseInt(t));
            j++;
          } else {
            break;
          }
        }

        if (numCols.length >= 4) {
          // Extract supplier and item from before age
          // Look backwards for supplier (capitalized words)
          let k = i - 2;
          let supplierTokens = [];
          // Supplier ends where item name ends - heuristic: take 2-4 words back as supplier
          while (k >= 0 && supplierTokens.length < 5) {
            const tk = tokens[k];
            if (/^[A-Z]/.test(tk) || /^[a-z]/.test(tk)) {
              supplierTokens.unshift(tk);
              k--;
            } else {
              break;
            }
          }

          const lot = tokens[i];
          const sumDrums = numCols[numCols.length - 2] ?? 0;
          const sumQty = numCols[numCols.length - 1] ?? 0;

          rows.push({
            lot,
            age,
            sumDrums,
            sumQty,
            rawTokensBack: tokens.slice(Math.max(0, i - 10), i),
          });
        }
      }
    }
    i++;
  }

  return rows;
}

// Main export: a more direct parse approach using the known PDF structure
export function parseInventoryFromText(rawText) {
  const items = [];

  // The PDF text after extraction is relatively structured.
  // We'll split on lot number patterns to identify rows.
  const lines = rawText.split('\n').map((l) => l.trim()).filter(Boolean);
  const combined = lines.join(' ');

  // Remove header and footer lines
  const cleaned = combined
    .replace(/Item Name Supplier Age Lot U1 Drums U1 Qty U2 Drums U2 Qty Sum of Drums Sum of Qty/g, '')
    .replace(/Page \d+ of \d+/g, '')
    .replace(/Grand Total.*$/, '');

  return parseStructured(cleaned);
}

function parseStructured(text) {
  const items = [];
  // Split on lot number occurrences (e.g. "1348/1", "598/7", "M4", "S2")
  const lotRegex = /(\d+\/\d+|M\d+|S\d+)/g;
  const parts = text.split(lotRegex);

  // parts: [preamble, lot1, afterLot1, lot2, afterLot2, ...]
  // preamble is likely empty or header; then pairs of (lot, content)
  for (let i = 1; i < parts.length; i += 2) {
    const lot = parts[i];
    const after = parts[i + 1] || '';
    const before = parts[i - 1] || '';

    // Extract numbers from "after" (up to 6 numbers: u1drums u1qty u2drums u2qty sumdrum sumqty)
    const nums = after.match(/[\d,]+/g)?.slice(0, 6).map((n) => parseInt(n.replace(/,/g, ''), 10)) || [];
    const sumDrums = nums[4] ?? nums[0] ?? 0;
    const sumQty = nums[5] ?? nums[1] ?? 0;

    // Extract age: last number in "before"
    const beforeNums = before.match(/\d+/g) || [];
    const age = parseInt(beforeNums[beforeNums.length - 1] || '0', 10);

    // Extract supplier + item from before (everything up to the age number)
    const beforeText = before.replace(/\d+$/, '').trim();

    // Try to split item/supplier: known items are typically 1-4 words
    // Heuristic: last 2-4 capitalized words are supplier, rest is item
    const words = beforeText.split(/\s+/).filter(Boolean);

    // Find where supplier starts: look for capitalized segments
    // Simple split: item = first recognized words, supplier = rest
    let itemName = '';
    let supplier = '';

    if (words.length > 0) {
      // Attempt: take first 1-3 words as item if they look like chemical names
      // and remaining words as supplier
      const splitIdx = findItemSupplierSplit(words);
      itemName = words.slice(0, splitIdx).join(' ').trim();
      supplier = words.slice(splitIdx).join(' ').trim();
    }

    if (age > 0 && age <= 999 && sumQty > 0) {
      items.push({ itemName, supplier, age, lot, sumDrums, sumQty });
    }
  }

  return items;
}

function findItemSupplierSplit(words) {
  // Chemical item names tend to have specific keywords
  const chemicalWords = new Set([
    'Acid', 'Acetone', 'Acetonitrile', 'Anisole', 'Benzene', 'Butyl', 'Chloroform',
    'Cyclo', 'Hexane', 'Hexanone', 'Aniline', 'DIPE', 'DMF', 'DMSO', 'Ethyl',
    'Epoxy', 'Thinner', 'Heptane', 'Acetate', 'IPA', 'Mix', 'Xylene', 'Toluene',
    'Benzene', 'Nitro', 'MIBK', 'MEK', 'MDC', 'MFO', 'NBA', 'NPAC', 'Ortho',
    'Propxy', 'Reducer', 'TBA', 'LIR', 'M76', 'MCB', 'Acetic', 'Act', 'HD',
    'IP', 'IS', 'EA', 'Per', 'Chloro', 'Ethylene', 'Sample', 'Opening', 'Rec',
  ]);

  for (let i = words.length - 1; i >= 1; i--) {
    if (chemicalWords.has(words[i - 1]) || words[i - 1].match(/^[A-Z]{2,}/) || words[i - 1].match(/^\+$/)) {
      return i;
    }
  }
  // Default: first word(s) are item, rest supplier
  return Math.min(2, words.length - 1);
}
