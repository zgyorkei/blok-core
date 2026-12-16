/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// A vendor's catalogue read into rows (electron/vendors/catalogue.cjs): a CSV
// as Hungarian Excel saves one, an Excel workbook, BMEcat XML and a PDF price
// list, each made here in the smallest form the format allows.
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {afterAll, describe, expect, it} from 'vitest';

const require = createRequire(import.meta.url);
const catalogue = require('../../electron/vendors/catalogue.cjs') as typeof import('../../electron/vendors/catalogue.cjs');
const {zipSync, strToU8} = require('fflate') as typeof import('fflate');

/** PDF.js is the app's to install (an optional peer of blok-core); where it is not, the PDF reader is not tried. */
const hasPdfJs = (() => {
  try {
    require.resolve('pdfjs-dist/legacy/build/pdf.mjs');
    return true;
  } catch {
    return false;
  }
})();

// Beside the other checks (git-ignored), not in the system's temp folder.
const dir = path.resolve('.checks', `test-catalogue-${process.pid}`);
fs.mkdirSync(dir, {recursive: true});
afterAll(() => fs.rmSync(dir, {recursive: true, force: true}));

describe('priceOf', () => {
  it('reads a price as lists write it', () => {
    expect(catalogue.priceOf('12 990')).toBe(12990);
    expect(catalogue.priceOf('12.990')).toBe(12990);
    expect(catalogue.priceOf('1 299,50 Ft')).toBe(1299.5);
    expect(catalogue.priceOf('1,299.50')).toBe(1299.5);
    expect(catalogue.priceOf('149,99')).toBe(149.99);
    expect(catalogue.priceOf(43070)).toBe(43070);
    expect(catalogue.priceOf('kérésre')).toBeNull();
    expect(catalogue.priceOf('0')).toBeNull();
  });
});

describe('CSV', () => {
  const csv = [
    'Árlista 2026. október;;;;',
    'Gyártói cikkszám;Megnevezés;Márka;EAN kód;Nettó egységár',
    'DHP485Z;Akkus ütvefúró-csavarozó 18V;Makita;0088381842567;33 900',
    '"GA 5030";"Sarokcsiszoló, 125 mm; 720 W";Makita;;"18 490"',
  ].join('\r\n');

  it('finds the heading row and its columns, the price net as its heading says', () => {
    const read = catalogue.fromTable(catalogue.parseCsv(csv), 'csv');
    expect(read.columns).toMatchObject({mpn: 'Gyártói cikkszám', name: 'Megnevezés', brand: 'Márka', gtin: 'EAN kód', price: 'Nettó egységár'});
    expect(read.rows).toHaveLength(2);
    expect(read.rows[0]).toMatchObject({mpn: 'DHP485Z', brand: 'Makita', gtin: '0088381842567', price: 33900, includesVat: false});
    expect(read.rows[1]).toMatchObject({mpn: 'GA 5030', name: 'Sarokcsiszoló, 125 mm; 720 W', price: 18490});
    expect(read.warnings).toEqual([]);
  });

  it('reads a file saved in Windows-1250 as well as UTF-8', async () => {
    // "Megnevezés", "Nettó ár" and "fúró" in Windows-1250: é 0xE9, ó 0xF3, ú 0xFA.
    const bytes = Buffer.from('Cikksz\xe1m;Megnevez\xe9s;Nett\xf3 \xe1r\r\n431775;Akkus f\xfar\xf3;12990\r\n', 'latin1');
    const file = path.join(dir, 'arlista.csv');
    fs.writeFileSync(file, bytes);
    const read = await catalogue.importCatalogue(file);
    expect(read.format).toBe('csv');
    expect(read.rows[0]).toMatchObject({sku: '431775', name: 'Akkus fúró', price: 12990, includesVat: false});
  });

  it('says when the price does not say net or gross', () => {
    const read = catalogue.fromTable(catalogue.parseCsv('Code,Name,Price\nX1-200,Valve,99.50\n'), 'csv');
    expect(read.rows[0]).toMatchObject({sku: 'X1-200', price: 99.5, includesVat: null});
    expect(read.warnings).toHaveLength(1);
  });

  it('refuses a table with no price column', () => {
    expect(() => catalogue.fromTable([['Név', 'Szín'], ['Szék', 'piros']], 'csv')).toThrow(/heading row/);
  });
});

describe('Excel', () => {
  it('reads the first sheet, shared strings and numbers', async () => {
    const shared = ['Part number', 'Description', 'Gross price', 'DHP485Z', 'Cordless drill'];
    const xml = {
      'xl/sharedStrings.xml': `<sst>${shared.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`,
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
        '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="s"><v>4</v></c><c r="C2"><v>43070</v></c></row>' +
        '<row r="3"><c r="A3" t="inlineStr"><is><t>GA5030</t></is></c><c r="C3"><v>18490.5</v></c></row>' +
        '</sheetData></worksheet>',
    };
    const file = path.join(dir, 'lista.xlsx');
    fs.writeFileSync(file, zipSync(Object.fromEntries(Object.entries(xml).map(([name, text]) => [name, strToU8(text)]))));
    const read = await catalogue.importCatalogue(file);
    expect(read.format).toBe('xlsx');
    expect(read.rows).toEqual([
      expect.objectContaining({mpn: 'DHP485Z', name: 'Cordless drill', price: 43070, includesVat: true}),
      expect.objectContaining({mpn: 'GA5030', name: 'GA5030', price: 18490.5}),
    ]);
  });
});

describe('BMEcat', () => {
  it('reads BMEcat 2005 products: part numbers, barcode, the net price, the ETIM class', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<BMECAT version="2005"><HEADER><CATALOG><CURRENCY>EUR</CURRENCY></CATALOG></HEADER>
<T_NEW_CATALOG>
  <PRODUCT mode="new">
    <SUPPLIER_PID>100-2001</SUPPLIER_PID>
    <PRODUCT_DETAILS>
      <DESCRIPTION_SHORT>Kompresszor, csavaros, 11 kW</DESCRIPTION_SHORT>
      <INTERNATIONAL_PID type="gtin">4000000000017</INTERNATIONAL_PID>
      <MANUFACTURER_PID>GA 11</MANUFACTURER_PID>
      <MANUFACTURER_NAME>Atlas Copco</MANUFACTURER_NAME>
    </PRODUCT_DETAILS>
    <PRODUCT_FEATURES><REFERENCE_FEATURE_SYSTEM_NAME>ETIM-9.0</REFERENCE_FEATURE_SYSTEM_NAME><REFERENCE_FEATURE_GROUP_ID>EG000044</REFERENCE_FEATURE_GROUP_ID></PRODUCT_FEATURES>
    <PRODUCT_ORDER_DETAILS><ORDER_UNIT>C62</ORDER_UNIT></PRODUCT_ORDER_DETAILS>
    <PRODUCT_PRICE_DETAILS><PRODUCT_PRICE price_type="net_list"><PRICE_AMOUNT>8450.00</PRICE_AMOUNT></PRODUCT_PRICE></PRODUCT_PRICE_DETAILS>
  </PRODUCT>
</T_NEW_CATALOG></BMECAT>`;
    const read = catalogue.parseBmecat(xml);
    expect(read.rows).toEqual([
      expect.objectContaining({name: 'Kompresszor, csavaros, 11 kW', mpn: 'GA 11', sku: '100-2001', brand: 'Atlas Copco', gtin: '4000000000017', price: 8450, currency: 'EUR', includesVat: false, unit: 'C62', classification: 'ETIM-9.0 EG000044'}),
    ]);
  });

  it('refuses XML that is no catalogue', () => {
    expect(() => catalogue.parseBmecat('<html><body/></html>')).toThrow(/BMEcat/);
  });
});

/** The smallest PDF that holds some lines of text, one under the other. */
function pdfWith(lines: string[]): Buffer {
  const stream = `BT /F1 10 Tf ${lines.map((line, i) => `1 0 0 1 40 ${780 - i * 20} Tm (${line}) Tj`).join(' ')} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

describe.runIf(hasPdfJs)('PDF', () => {
  it('takes the lines with a part number and a price, each to be checked', async () => {
    const file = path.join(dir, 'katalogus.pdf');
    fs.writeFileSync(file, pdfWith(['Akkus gepek 2026', 'DHP485Z Akkus utvefuro-csavarozo 18V 43 070 Ft', 'GA5030 Sarokcsiszolo 125 mm 18 490 Ft+ÁFA', 'Oldal 1']));
    const read = await catalogue.importCatalogue(file);
    expect(read.format).toBe('pdf');
    expect(read.rows).toEqual([
      expect.objectContaining({mpn: 'DHP485Z', name: 'Akkus utvefuro-csavarozo 18V', price: 43070, currency: 'HUF', page: 1, check: true}),
      expect.objectContaining({mpn: 'GA5030', price: 18490, includesVat: false}),
    ]);
    expect(read.warnings).toHaveLength(1);
    // PDF.js loads slowly beside the other test files.
  }, 30000);
});
