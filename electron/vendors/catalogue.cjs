/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A vendor's catalogue, imported once and searched on this computer: a CSV or
 * Excel price list (columns found by their headings, in Hungarian, English or
 * German), BMEcat XML (the European catalogue standard), or a PDF catalogue
 * (its text lines that carry a part number and a price; a PDF is laid out for
 * reading, so each such row is marked to be checked). Every format comes out
 * as the same rows: part number, name, brand, barcode, price and whether it
 * includes VAT.
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** What a column's heading says it holds; in this order, so "EAN kód" is the barcode before "kód" can be the article number. */
const HEADINGS = {
  mpn: ['manufacturer part number', 'gyartoi cikkszam', 'gyartoi azonosito', 'herstellernummer', 'hersteller artikelnummer', 'mpn', 'part number', 'tipus', 'tipusszam', 'model', 'modell', 'type'],
  gtin: ['ean', 'gtin', 'vonalkod', 'barcode', 'ean13'],
  sku:['cikkszam', 'termekkod', 'article number', 'artikelnummer', 'art nr', 'sku', 'item number', 'kod', 'code'],
  name: ['megnevezes', 'termeknev', 'termek', 'name', 'product', 'description', 'bezeichnung', 'leiras', 'title'],
  brand: ['marka', 'gyarto', 'brand', 'manufacturer', 'hersteller', 'marke'],
  price: ['netto ar', 'brutto ar', 'listaar', 'egysegar', 'ar', 'price', 'net price', 'gross price', 'list price', 'unit price', 'preis', 'nettopreis', 'bruttopreis'],
  currency: ['penznem', 'deviza', 'currency', 'wahrung'],
  url: ['url', 'link', 'web'],
  imageUrl: ['kep', 'image', 'picture', 'bild'],
  unit: ['mennyisegi egyseg', 'egyseg', 'unit', 'me', 'einheit'],
};

const fold = (text) => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** A price as written in a list or a catalogue: "12 990", "12.990", "1 299,50", "1,299.50", "12990 Ft". */
function priceOf(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
  let text = String(value ?? '').toLowerCase().replace(/huf|ft\.?|eur|€|usd|\$|,-$/g, '').replace(/[\s\u00a0\u202f']/g, '');
  if (!/^\d[\d.,]*$/.test(text)) return null;
  const comma = text.lastIndexOf(',');
  const dot = text.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) text = comma > dot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  else if (/^\d{1,3}([.,]\d{3})+$/.test(text)) text = text.replace(/[.,]/g, '');
  else text = text.replace(',', '.');
  const amount = Number(text);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : null;
}

/** Which column holds what, by its heading; the price column's heading also says net or gross. */
function mapColumns(header) {
  const folded = header.map(fold);
  const columns = {};
  for (const [field, names] of Object.entries(HEADINGS)) {
    for (const name of names) {
      const index = folded.findIndex((heading, i) => !Object.values(columns).includes(i) && (heading === name || heading.startsWith(`${name} `) || heading.endsWith(` ${name}`)));
      if (index >= 0) {
        columns[field] = index;
        break;
      }
    }
  }
  const priceHeading = columns.price !== undefined ? folded[columns.price] : '';
  const includesVat = /brutto|gross|incl/.test(priceHeading) ? true : /netto|net\b|excl/.test(priceHeading) ? false : null;
  return {columns, includesVat};
}

/** Rows of cells (a CSV's or a sheet's) as catalogue rows, the heading row found among the first ten. */
function fromTable(table, format) {
  const warnings = [];
  let headerAt = -1;
  let mapping = null;
  for (let i = 0; i < Math.min(10, table.length); i++) {
    const tried = mapColumns(table[i]);
    if (tried.columns.price !== undefined && (tried.columns.name !== undefined || tried.columns.mpn !== undefined || tried.columns.sku !== undefined)) {
      headerAt = i;
      mapping = tried;
      break;
    }
  }
  if (!mapping) throw new Error('No heading row with a price and a name or part number was found in the first ten rows.');
  const cell = (row, field) => (mapping.columns[field] !== undefined ? String(row[mapping.columns[field]] ?? '').trim() : '');
  const rows = [];
  for (const row of table.slice(headerAt + 1)) {
    const price = priceOf(row[mapping.columns.price]);
    const name = cell(row, 'name') || cell(row, 'mpn') || cell(row, 'sku');
    if (!name) continue;
    rows.push({
      name: name.slice(0, 200),
      mpn: cell(row, 'mpn') || null,
      sku: cell(row, 'sku') || null,
      brand: cell(row, 'brand') || null,
      gtin: /^\d{8,14}$/.test(cell(row, 'gtin').replace(/\s/g, '')) ? cell(row, 'gtin').replace(/\s/g, '') : null,
      price,
      currency: cell(row, 'currency').toUpperCase().slice(0, 3) || null,
      includesVat: mapping.includesVat,
      url: /^https?:\/\//.test(cell(row, 'url')) ? cell(row, 'url') : null,
      imageUrl: /^https?:\/\//.test(cell(row, 'imageUrl')) ? cell(row, 'imageUrl') : null,
      unit: cell(row, 'unit') || null,
    });
  }
  if (mapping.includesVat === null) warnings.push('The price column does not say net or gross; the vendor\'s own setting is used.');
  const columns = Object.fromEntries(Object.entries(mapping.columns).map(([field, index]) => [field, String(table[headerAt][index] ?? '')]));
  return {format, rows, columns, warnings};
}

/** A CSV's rows of cells, its separator (; , or tab) taken from its first line, quotes allowed. */
function parseCsv(text) {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const separator = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [];
  let cellText = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cellText += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cellText += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === separator) {
      row.push(cellText);
      cellText = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cellText);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cellText = '';
    } else cellText += ch;
  }
  row.push(cellText);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

const unescapeXml = (text) =>
  String(text ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');

/** An Excel workbook's first sheet as rows of cells: the file is a zip of XML parts, read here without Excel. */
function parseXlsx(buffer) {
  const {unzipSync, strFromU8} = require('fflate');
  const files = unzipSync(new Uint8Array(buffer));
  const part = (name) => (files[name] ? strFromU8(files[name]) : '');
  const shared = [...part('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unescapeXml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  const sheetName = Object.keys(files).filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))[0];
  if (!sheetName) throw new Error('The workbook has no sheet.');
  const column = (ref) => [...ref.replace(/\d+$/, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const rows = [];
  for (const rowMatch of part(sheetName).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attributes = cellMatch[1];
      const ref = /r="([A-Z]+\d+)"/.exec(attributes)?.[1];
      const type = /t="(\w+)"/.exec(attributes)?.[1];
      const body = cellMatch[2] ?? '';
      const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? /<t[^>]*>([\s\S]*?)<\/t>/.exec(body)?.[1] ?? '';
      const value = type === 's' ? shared[Number(raw)] ?? '' : unescapeXml(raw);
      row[ref ? column(ref) : row.length] = type === 'n' || (!type && /^-?\d+(\.\d+)?$/.test(value)) ? Number(value) : value;
    }
    rows.push(Array.from(row, (value) => value ?? ''));
  }
  return rows;
}

/** BMEcat's articles (BMEcat 1.2 ARTICLE, 2005 PRODUCT) as rows: part numbers, names, barcode, the first price. */
function parseBmecat(xml) {
  const tag = (block, names) => {
    for (const name of names) {
      const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i').exec(block);
      if (match) return unescapeXml(match[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    }
    return null;
  };
  const currency = tag(xml, ['CURRENCY']);
  const rows = [];
  for (const match of xml.matchAll(/<(ARTICLE|PRODUCT)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)) {
    const block = match[2];
    const priceBlock = /<(?:ARTICLE_PRICE|PRODUCT_PRICE)\s[^>]*price_type="([^"]+)"[^>]*>([\s\S]*?)<\/(?:ARTICLE_PRICE|PRODUCT_PRICE)>/i.exec(block);
    const priceType = priceBlock?.[1] ?? '';
    const gtin = /<INTERNATIONAL_PID[^>]*type="(?:gtin|ean)"[^>]*>([^<]+)</i.exec(block)?.[1] ?? tag(block, ['EAN']);
    const etim = /<REFERENCE_FEATURE_SYSTEM_NAME>([^<]+)<\/REFERENCE_FEATURE_SYSTEM_NAME>[\s\S]*?<REFERENCE_FEATURE_GROUP_ID>([^<]+)</i.exec(block);
    rows.push({
      name: (tag(block, ['DESCRIPTION_SHORT', 'DESCRIPTION_LONG']) || tag(block, ['SUPPLIER_PID', 'SUPPLIER_AID']) || '').slice(0, 200),
      mpn: tag(block, ['MANUFACTURER_PID', 'MANUFACTURER_AID']),
      sku: tag(block, ['SUPPLIER_PID', 'SUPPLIER_AID']),
      brand: tag(block, ['MANUFACTURER_NAME']),
      gtin: gtin && /^\d{8,14}$/.test(gtin.trim()) ? gtin.trim() : null,
      price: priceBlock ? priceOf(tag(priceBlock[2], ['PRICE_AMOUNT'])) : null,
      currency: (priceBlock && tag(priceBlock[2], ['PRICE_CURRENCY'])) || currency,
      includesVat: /gros/i.test(priceType) ? true : /net/i.test(priceType) ? false : null,
      url: null,
      imageUrl: /<MIME_SOURCE>\s*(https?:\/\/[^<\s]+)/i.exec(block)?.[1] ?? null,
      unit: tag(block, ['ORDER_UNIT']),
      classification: etim ? `${etim[1].trim()} ${etim[2].trim()}` : null,
    });
  }
  if (!rows.length) throw new Error('No ARTICLE or PRODUCT entries were found; is it a BMEcat file?');
  return {format: 'bmecat', rows: rows.filter((row) => row.name), columns: null, warnings: []};
}

/** A token that looks like a part number. */
const partNumber = /(?:^|\s)((?=[A-Za-z0-9./-]*\d)(?=[A-Za-z0-9./-]*[A-Za-z])[A-Za-z0-9][A-Za-z0-9./-]{2,24})(?=\s|$)/;
/** A price at the end of a line, or followed by a currency. */
const linePrice = /(\d{1,3}(?:[ .\u00a0]\d{3})+(?:,\d{2})?|\d+[.,]\d{2}|\d{3,7})\s*(Ft\.?\s*\+\s*[ÁA]FA|\+\s*[ÁA]FA|Ft|HUF|EUR|€)?\s*$/i;

/** A PDF catalogue's text lines that carry a part number and a price, each marked to be checked. */
async function parsePdf(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // Only its text is read: no fonts are drawn, so PDF.js's warnings about them (verbosity 1) are not said.
  const doc = await pdfjs.getDocument({data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: false, verbosity: 0}).promise;
  const rows = [];
  for (let n = 1; n <= Math.min(doc.numPages, 500); n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const lines = new Map();
    for (const item of content.items) {
      if (!item.str || !item.str.trim()) continue;
      const y = Math.round(item.transform[5] / 2) * 2;
      const line = lines.get(y) ?? [];
      line.push({x: item.transform[4], text: item.str});
      lines.set(y, line);
    }
    for (const line of lines.values()) {
      const text = line.sort((a, b) => a.x - b.x).map((part) => part.text.trim()).join(' ').replace(/\s+/g, ' ').trim();
      const price = linePrice.exec(text);
      const code = partNumber.exec(text);
      if (!price || !code) continue;
      const amount = priceOf(price[1]);
      if (!amount) continue;
      const name = text.slice(0, price.index).replace(code[1], '').replace(/\s+/g, ' ').trim();
      rows.push({
        name: (name || code[1]).slice(0, 200),
        mpn: code[1],
        sku: null,
        brand: null,
        gtin: null,
        price: amount,
        currency: /eur|€/i.test(price[2] ?? '') ? 'EUR' : /ft|huf/i.test(price[2] ?? '') ? 'HUF' : null,
        includesVat: /\+\s*[áa]fa/i.test(price[2] ?? '') ? false : null,
        url: null,
        imageUrl: null,
        unit: null,
        page: n,
        check: true,
      });
    }
  }
  if (!rows.length) throw new Error('No line with both a part number and a price was found in the PDF.');
  return {format: 'pdf', rows, columns: null, warnings: ['Read from a PDF laid out for reading: check the rows before relying on them.']};
}

/** A CSV's text: UTF-8 where it is, else Windows-1250, as Hungarian Excel saves one. */
function csvText(buffer) {
  try {
    return new TextDecoder('utf-8', {fatal: true}).decode(buffer).replace(/^\ufeff/, '');
  } catch {
    return new TextDecoder('windows-1250').decode(buffer);
  }
}

/** A catalogue file, by its kind, as rows. */
async function importCatalogue(file) {
  const ext = path.extname(file).toLowerCase();
  const buffer = fs.readFileSync(file);
  if (ext === '.xlsx') return {...fromTable(parseXlsx(buffer), 'xlsx'), file: path.basename(file)};
  if (ext === '.csv' || ext === '.txt' || ext === '.tsv') return {...fromTable(parseCsv(csvText(buffer)), 'csv'), file: path.basename(file)};
  if (ext === '.xml') return {...parseBmecat(buffer.toString('utf8')), file: path.basename(file)};
  if (ext === '.pdf') return {...(await parsePdf(buffer)), file: path.basename(file)};
  throw new Error('A catalogue is a CSV, an Excel workbook (.xlsx), BMEcat XML or a PDF.');
}

module.exports = {importCatalogue, csvText, parseCsv, parseXlsx, parseBmecat, parsePdf, fromTable, mapColumns, priceOf};
