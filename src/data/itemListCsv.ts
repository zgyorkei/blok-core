/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The item list as a spreadsheet: one row per product in each room, as the
 * registry shows them, with how many, the price of one and of all, the size,
 * the shop's link and, for a piece found at the vendors, the offer it was
 * chosen from; then a total per currency.
 *
 * Written for a spreadsheet set to Hungarian, as Excel here is: fields split
 * by semicolons, decimal commas, no thousands grouping, CRLF line ends, and a
 * byte order mark (itemListFile) so the accents read as UTF-8.
 */

import {getCategory} from './itemCategories';
import {groupItemsByRoom, sumPrices} from './itemGrouping';
import {Item} from '../types/items';

const HEADER = [
  'Room code', 'Room', 'Product', 'Type', 'Quantity', 'Unit price', 'Total', 'Currency',
  'Width (cm)', 'Depth (cm)', 'Height (cm)', 'Link', 'Vendor', 'Part number', 'Net', 'Gross', 'Note',
];

/** A number as Hungarian Excel reads one: a decimal comma, no grouping. */
function number(value: number | null | undefined, places = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return String(Math.round(value * 10 ** places) / 10 ** places).replace('.', ',');
}

/** What a spreadsheet reads as the start of a formula (CWE-1236). */
const FORMULA_START = /^[=+\-@\t\r]/;
/** A number as number() and the counts write it: never a formula. */
const PLAIN_NUMBER = /^-?\d+(,\d+)?$/;

/**
 * A field. Text a spreadsheet would run as a formula (a scraped name, vendor
 * or link starting with =, +, -, @, a tab or a CR) gets a single quote in
 * front, so it stays text; amounts stay numbers. Then it is quoted when it
 * holds a separator, a quote or a line break.
 */
function field(value: string): string {
  const text = FORMULA_START.test(value) && !PLAIN_NUMBER.test(value) ? `'${value}` : value;
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const centimetres = (metres: number | undefined) => (metres ? number(metres * 100, 1) : '');

export function itemListCsv(items: Item[]): string {
  const rows: string[][] = [HEADER];
  for (const group of groupItemsByRoom(items)) {
    for (const stack of group.stacks) {
      const lead = stack.lead;
      const priced = stack.items.filter((item) => item.price && Number.isFinite(item.price.amount));
      const total = priced.reduce((sum, item) => sum + item.price!.amount, 0);
      const chosen = lead.sourcing?.chosen ?? null;
      const notes = [
        lead.price?.amount === 0 ? 'already owned' : null,
        priced.length < stack.items.length && priced.length > 0 ? `${stack.items.length - priced.length} without a price` : null,
        stack.items.every((item) => item.hidden) ? 'hidden' : null,
        lead.dimensionsEstimated ? 'size estimated' : null,
      ].filter(Boolean);
      rows.push([
        group.room?.code ?? '',
        group.room?.name ?? 'Outside the rooms',
        lead.name,
        getCategory(lead.category).label,
        String(stack.items.length),
        number(lead.price?.amount),
        priced.length ? number(total) : '',
        lead.price?.currency ?? '',
        centimetres(lead.dimensions.width),
        centimetres(lead.dimensions.depth),
        centimetres(lead.dimensions.height),
        lead.url ?? '',
        chosen?.vendor ?? '',
        chosen?.mpn ?? chosen?.gtin ?? '',
        number(chosen?.net),
        number(chosen?.gross),
        notes.join(', '),
      ]);
    }
  }
  // The totals, a row for each currency, as the registry adds them up.
  const overall = sumPrices(items);
  for (const total of overall.totals) {
    rows.push(['', '', 'Total', '', String(items.length), '', number(total.amount), total.currency ?? '', '', '', '', '', '', '', '', '', overall.unpricedCount ? `${overall.unpricedCount} without a price` : '']);
  }
  return rows.map((row) => row.map(field).join(';')).join('\r\n') + '\r\n';
}

/** The CSV as a file to save, with the byte order mark spreadsheets need to read UTF-8. */
export function itemListFile(items: Item[]): Blob {
  return new Blob(['﻿', itemListCsv(items)], {type: 'text/csv;charset=utf-8'});
}

/** A file name from the project's: "Harbour flat - item list.csv". */
export function itemListFileName(projectName: string | undefined): string {
  const safe = (projectName ?? '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return `${safe || 'Project'} - item list.csv`;
}
