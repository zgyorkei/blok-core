/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The item registry sidebar: add items from a product URL, inspect what
 * was collected, correct it, and place it on the plan.
 *
 * Collection needs a browser: the desktop app's own, or in the browser build
 * a collector service on this computer, where the app set one
 * (app/itemsBridge); the panel says what keeps the page from it. Without
 * either the URL form is replaced by manual entry, which is also the
 * fallback whenever a page does not publish usable dimensions.
 */

import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ItemListCard} from './ItemListCard';
import {itemCardSections, itemsPanelCards} from '../workspace/extensions';
import {
  AlertTriangle,
  Anchor,
  Check,
  ChevronRight,
  ChevronsUpDown,
  ExternalLink,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Link2,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  RotateCw,
  Ruler,
  Search,
  Trash2,
  Unlink,
} from 'lucide-react';
import {anchorOf, RELATIONS, relationSpec, wouldCycle} from '../../data/attachments';
import {
  CEILING_MOUNTABLE,
  getCategory,
  isLight,
  MAX_MOUNT_HEIGHT,
  PLANTERS,
  typeGroups,
  WALL_MOUNTABLE,
} from '../../data/itemCategories';
import {automaticMountHeight} from '../../three/mounting';
import {ceilingMountHeight, ceilingOver, hangsBelow} from '../../data/ceilings';
import {CeilingHeights} from '../../types/ceilings';
import {
  formatTotals,
  groupItemsByRoom,
  sumPrices,
  typedPrice,
  parsePrice,
  usualCurrency as usualCurrencyOf,
} from '../../data/itemGrouping';
import {describeAppearance} from '../../data/renderPrompt';
import {findRoomAt} from '../../data/floorplanData';
import {AttachmentRelation, ItemCategory, Item, ItemMode} from '../../types/items';
import {ParapetPlacement} from '../../types/terrace';
import {UseItemsResult} from '../hooks/useItems';
import {UseFlooringResult} from '../hooks/useFlooring';
import {useItemsBridge} from '../hooks/useItemsBridge';
import {crossOriginFor} from '../crossOriginFor';
import {ItemLightingCard} from './ItemLightingCard';
import {ItemModelCard} from './ItemModelCard';
import {ProductFinder} from './ProductFinder';
import {VendorChoice} from '../../types/vendors';
import {productsBridge} from '../../app/vendorsBridge';
import {money} from '../../data/offers';

interface ItemsPanelProps {
  registry: UseItemsResult;
  /** Included in the price sweep, since flooring is bought from a page too. */
  flooring: UseFlooringResult;
  /** Room picked on the plan; its list opens and the others fold away. */
  focusRoomId: string | null;
  onFocusRoom: (roomId: string) => void;
  /** How high the rooms are, which is where a ceiling light sits. */
  ceilings: CeilingHeights;
  /** Which list of item types the project offers. */
  mode: ItemMode;
  /** The open project, whose list can be shared as a wishlist feed. */
  projectId?: string;
  /** Its name, for the item list's CSV. */
  projectName?: string;
  /** Which of the app's vendors the project looks for products at; absent where there are none (the browser build). */
  vendorChoice?: VendorChoice;
  onVendorChoice?: (choice: VendorChoice) => void;
}

/** Key used for the bucket holding items that are not inside any room. */
const OUTSIDE_KEY = '__outside__';

const PARAPET_CHOICES: {value: ParapetPlacement | null; label: string; hint: string}[] = [
  {value: null, label: 'Anywhere', hint: 'Stands wherever you put it'},
  {
    value: 'top',
    label: 'On the edge',
    hint: 'On top of the terrace edge: astride the handrail like a two-way rail planter, or on a solid wall',
  },
  {value: 'foot', label: 'At its foot', hint: 'On the terrace floor, against the inside of the edge'},
];

function formatPrice(price: {amount: number; currency: string | null} | null | undefined): string | null {
  if (!price) return null;
  try {
    if (price.currency) {
      return new Intl.NumberFormat('hu-HU', {
        style: 'currency',
        currency: price.currency,
        maximumFractionDigits: 0,
      }).format(price.amount);
    }
  } catch {
    /* an unknown currency code falls through to the plain format */
  }
  return `${new Intl.NumberFormat('hu-HU').format(price.amount)}${price.currency ? ` ${price.currency}` : ''}`;
}

const CONFIDENCE_LABEL: Record<string, {text: string; className: string}> = {
  high: {text: 'measured', className: 'text-emerald-300 bg-emerald-950/70 border-emerald-800/70'},
  medium: {text: 'parsed', className: 'text-sky-300 bg-sky-950/70 border-sky-800/70'},
  low: {text: 'uncertain', className: 'text-amber-300 bg-amber-950/70 border-amber-800/70'},
  none: {text: 'estimated', className: 'text-rose-300 bg-rose-950/70 border-rose-800/70'},
};

/**
 * A card's price, typed over in place: a click opens it, Enter or leaving it
 * keeps what was typed, Escape lets it be. 0 is a price too: the piece is
 * already had. Text that is no price stays open, marked, to be put right.
 */
const CardPrice: React.FC<{item: Item; onPrice: (text: string) => boolean}> = ({item, onPrice}) => {
  const [text, setText] = useState<string | null>(null);
  const [unread, setUnread] = useState(false);
  const commit = () => {
    if (text === null) return;
    if (onPrice(text)) {
      setText(null);
      setUnread(false);
    } else {
      setUnread(true);
    }
  };
  if (text !== null) {
    return (
      <input
        autoFocus
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setUnread(false);
        }}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Enter') commit();
          if (event.key === 'Escape') {
            setText(null);
            setUnread(false);
          }
        }}
        onBlur={commit}
        inputMode="decimal"
        placeholder="No price"
        title={unread ? 'Not read as a price: write it as 24 990, 24 990 Ft or 12,50' : 'Enter keeps it, Escape lets it be; 0 if you already have it'}
        className={`w-24 px-1.5 py-0.5 rounded bg-slate-900 border text-[10px] font-mono text-slate-100 focus:outline-none ${unread ? 'border-rose-500' : 'border-slate-600 focus:border-rose-700'}`}
        data-testid="card-price-input"
      />
    );
  }
  const owned = item.price?.amount === 0;
  return (
    <button
      onClick={(event) => {
        event.stopPropagation();
        setText(item.price ? String(item.price.amount) : '');
      }}
      className={`text-[10px] font-semibold rounded px-0.5 -mx-0.5 hover:bg-slate-800 ${
        !item.price
          ? 'text-slate-500 font-normal'
          : owned
            ? 'text-slate-300'
            : item.priceSource === 'page-layout'
              ? 'text-amber-300 decoration-dotted underline underline-offset-2'
              : 'text-emerald-300'
      }`}
      title={`${
        !item.price
          ? 'No price yet'
          : owned
            ? 'Already had: 0'
            : item.priceSource === 'page-layout'
              ? 'Read off the page layout rather than declared by the retailer — worth checking'
              : item.priceSource === 'manual'
                ? 'Set by hand; refreshing prices leaves it alone'
                : `Price declared by the retailer (${item.priceSource ?? 'structured data'})`
      }. Click to type a price; 0 if you already have it.`}
      data-testid="card-price"
    >
      {!item.price ? '+ price' : owned ? 'already have it' : `${formatPrice(item.price)}${item.priceSource === 'page-layout' ? ' ?' : ''}`}
    </button>
  );
};

const ItemCard: React.FC<{
  item: Item;
  quantity: number;
  isSelected: boolean;
  thumbnail: string | null;
  onSelect: () => void;
  onRemove: () => void;
  onAddCopy: () => void;
  onRemoveCopy: () => void;
  onToggleHidden: () => void;
  /** A price typed on the card; false when the text is no price. */
  onPrice: (text: string) => boolean;
}> = ({item, quantity, isSelected, thumbnail, onSelect, onRemove, onAddCopy, onRemoveCopy, onToggleHidden, onPrice}) => {
  const confidence =
    CONFIDENCE_LABEL[item.dimensionsEstimated ? 'none' : item.dimensionConfidence] ?? CONFIDENCE_LABEL.none;
  const lineTotal = item.price ? {currency: item.price.currency, amount: item.price.amount * quantity} : null;

  // Only meaningful while both readings are in the same currency.
  const priceDelta =
    item.price && item.previousPrice && item.previousPrice.currency === item.price.currency
      ? {
          up: item.price.amount > item.previousPrice.amount,
          by: {
            currency: item.price.currency,
            amount: Math.abs(item.price.amount - item.previousPrice.amount),
          },
          was: item.previousPrice,
        }
      : null;

  return (
    <div
      onClick={onSelect}
      className={`p-2.5 rounded-xl border cursor-pointer transition-colors ${
        isSelected ? 'bg-rose-950/40 border-rose-800/80' : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
      } ${item.hidden ? 'opacity-50' : ''}`}
    >
      <div className="flex gap-2.5">
        <div className="w-12 h-12 shrink-0 rounded-lg bg-slate-900 border border-slate-800 overflow-hidden flex items-center justify-center">
          {thumbnail ? (
            <img src={thumbnail} alt="" crossOrigin={crossOriginFor(thumbnail)} className="w-full h-full object-contain" />
          ) : (
            <ImageIcon className="w-4 h-4 text-slate-700" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-slate-100 leading-snug line-clamp-2">{item.name}</div>
          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
              {getCategory(item.category).label}
            </span>
            <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${confidence.className}`}>
              {confidence.text}
            </span>
            {item.assemblyId && !item.attachment && (
              <span
                className="flex items-center gap-0.5 text-[9px] font-mono px-1.5 py-0.5 rounded bg-violet-950/70 text-violet-200 border border-violet-800/70"
                title="Grouped: moves and turns with its partners"
              >
                <Link2 className="w-2.5 h-2.5" />
                grouped
              </span>
            )}
            {item.attachment && (
              <span
                className="flex items-center gap-0.5 text-[9px] font-mono px-1.5 py-0.5 rounded bg-violet-900/70 text-violet-100 border border-violet-600/70"
                title={`Positioned from its host: ${relationSpec(item.attachment.relation).label.toLowerCase()} it`}
              >
                <Link2 className="w-2.5 h-2.5" />
                {relationSpec(item.attachment.relation).label.toLowerCase()}
              </span>
            )}
            {item.wallMounted && (
              <span
                className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-sky-950/70 text-sky-200 border border-sky-800/70"
                title="Hung on the wall, not standing on anything"
              >
                wall-mounted{typeof item.mountHeight === 'number' ? ` · ${Math.round(item.mountHeight * 100)} cm` : ''}
              </span>
            )}
            {item.ceilingMounted && (
              <span
                className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-sky-950/70 text-sky-200 border border-sky-800/70"
                title="Fixed to the ceiling, not standing on anything"
              >
                ceiling{typeof item.mountHeight === 'number' ? ` · ${Math.round(item.mountHeight * 100)} cm` : ' · flush'}
              </span>
            )}
            {item.parapetPlacement && (
              <span
                className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-950/70 text-cyan-200 border border-cyan-800/70"
                title={
                  item.parapetPlacement === 'top'
                    ? 'On top of the terrace edge, sliding along it'
                    : 'At the foot of the terrace edge, sliding along it'
                }
              >
                {item.parapetPlacement === 'top' ? 'on the edge' : 'at the edge'}
              </span>
            )}
            {item.hidden && (
              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                hidden
              </span>
            )}
            <CardPrice item={item} onPrice={onPrice} />
            {priceDelta && (
              <span
                className={`text-[9px] font-mono px-1 py-0.5 rounded border ${
                  priceDelta.up
                    ? 'text-rose-300 bg-rose-950/60 border-rose-900/60'
                    : 'text-emerald-300 bg-emerald-950/60 border-emerald-900/60'
                }`}
                title={`Was ${formatTotals([priceDelta.was])} at the previous check`}
              >
                {priceDelta.up ? '▲' : '▼'} {formatTotals([priceDelta.by])}
              </span>
            )}
          </div>
          <div className="text-[10px] font-mono text-slate-500 mt-0.5">
            {item.dimensions.width.toFixed(2)} × {item.dimensions.depth.toFixed(2)}
            {item.dimensions.height ? ` × ${item.dimensions.height.toFixed(2)}` : ''} m
          </div>

          {/* Quantity: every copy is a separately placeable object on the plan. */}
          <div className="flex items-center gap-1.5 mt-1.5" onClick={(event) => event.stopPropagation()}>
            <button
              onClick={onRemoveCopy}
              disabled={quantity <= 1}
              title={quantity <= 1 ? 'Use the bin to remove the last one' : 'Remove one from this room'}
              className="w-5 h-5 rounded flex items-center justify-center bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-35 disabled:hover:bg-slate-800 transition-colors"
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="font-mono text-[11px] font-bold text-slate-200 tabular-nums min-w-[1.5rem] text-center">
              {quantity}
            </span>
            <button
              onClick={onAddCopy}
              title="Add another, placed beside this one"
              className="w-5 h-5 rounded flex items-center justify-center bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
            >
              <Plus className="w-3 h-3" />
            </button>
            {quantity > 1 && lineTotal && (
              <span className="text-[10px] font-mono text-slate-400 ml-0.5">= {formatTotals([lineTotal])}</span>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1 shrink-0">
          <button
            onClick={(event) => {
              event.stopPropagation();
              onToggleHidden();
            }}
            title={item.hidden ? 'Show on the plan and in renders' : 'Hide from the plan and renders'}
            className="p-1 rounded text-slate-500 hover:text-sky-300 hover:bg-slate-800 transition-colors"
          >
            {item.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
          {item.url && (
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => event.stopPropagation()}
              title="Open product page"
              className="p-1 rounded text-slate-500 hover:text-sky-300 hover:bg-slate-800 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <button
            onClick={(event) => {
              event.stopPropagation();
              onRemove();
            }}
            title="Remove"
            className="p-1 rounded text-slate-500 hover:text-rose-300 hover:bg-slate-800 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {isSelected && item.dimensionEvidence && Object.keys(item.dimensionEvidence).length > 0 && (
        <div className="mt-2 pt-2 border-t border-slate-800/80 text-[10px] text-slate-500 font-mono space-y-0.5">
          <div className="flex items-center gap-1 text-slate-400">
            <Ruler className="w-3 h-3" /> read from page
          </div>
          {Object.entries(item.dimensionEvidence).map(([axis, snippet]) => (
            <div key={axis} className="truncate" title={snippet}>
              {axis}: {snippet}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const ItemsPanel: React.FC<ItemsPanelProps> = ({
  registry,
  flooring,
  focusRoomId,
  onFocusRoom,
  ceilings,
  mode,
  projectId,
  projectName,
  vendorChoice,
  onVendorChoice,
}) => {
  // The desktop app's bridge, or in a browser the collector service an app set, with what keeps the page from it.
  const {bridge, web, missing, check} = useItemsBridge();
  const canCollect = Boolean(bridge);
  const canFind = Boolean(productsBridge() && vendorChoice && onVendorChoice);
  const [model, setModel] = useState('');
  const [finding, setFinding] = useState<string | null>(null);

  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showManual, setShowManual] = useState(false);

  const [manual, setManual] = useState({name: '', width: '', depth: '', height: ''});
  /** In-progress text for the footprint fields, keyed by item and axis. */
  const [dimensionDraft, setDimensionDraft] = useState<Record<string, string>>({});
  /**
   * The value each field held before editing began.
   *
   * Typing commits on every keystroke so the plan updates live, which means
   * clearing "38.4" passes through 38, then 3, then nothing. Without the
   * original stashed, leaving the field empty would silently commit 3 cm.
   */
  const [dimensionBefore, setDimensionBefore] = useState<Record<string, number>>({});
  /** In-progress text for the price field, for the item it was typed into. */
  const [priceDraft, setPriceDraft] = useState<{id: string; text: string} | null>(null);
  /** The text last typed as a price that was none, for the piece it was typed for. */
  const [priceNote, setPriceNote] = useState<{id: string; text: string} | null>(null);
  /** In-progress text for a wall-mounted piece's height; committed when the field is left. */
  const [mountDraft, setMountDraft] = useState<{id: string; text: string} | null>(null);
  const [rotationDraft, setRotationDraft] = useState<{id: string; text: string} | null>(null);
  // A grouped piece turns its group, unless this is ticked.
  const [turnAlone, setTurnAlone] = useState(false);
  const [refresh, setRefresh] = useState<{done: number; total: number} | null>(null);
  const cancelRefresh = useRef(false);

  // One fetch per product page, however many copies point at it. A page
  // whose price was set by hand is not worth the visit: the refresh would
  // leave that price alone anyway.
  const refreshableUrls = useMemo(
    () => [
      ...new Set(
        [...registry.items, ...flooring.all()]
          .filter((entry) => entry.priceSource !== 'manual')
          .map((entry) => entry.url)
          .filter((url) => /^https?:/.test(url)),
      ),
    ],
    [registry.items, flooring],
  );

  const usualCurrency = useMemo(
    () => usualCurrencyOf([...registry.items.map((item) => item.price), ...flooring.all().map((entry) => entry.price)]),
    [registry.items, flooring],
  );

  /** Keeps a typed price; false, with a note, when the text is no price at all. */
  const commitPrice = (item: Item, text: string): boolean => {
    if (parsePrice(text) === undefined) {
      setPriceNote({id: item.id, text});
      return false;
    }
    setPriceNote(null);
    const next = typedPrice(item.price, text, usualCurrency);
    if (next !== undefined) registry.setPrice(item.id, next);
    return true;
  };

  const refreshPrices = async () => {
    if (!bridge || refreshableUrls.length === 0) return;

    cancelRefresh.current = false;
    setError(null);
    setNotice(null);
    setRefresh({done: 0, total: refreshableUrls.length});

    let changed = 0;
    let unchanged = 0;
    const failed: string[] = [];

    for (const [index, url] of refreshableUrls.entries()) {
      if (cancelRefresh.current) break;
      try {
        const collected = await bridge.collect(url, {skipImage: true});
        const source = collected.sources?.price ?? null;
        // The same URL may back an item, a floor, or both.
        const itemMoved = registry.recordPriceCheck(url, collected.price, source);
        const floorMoved = flooring.recordPriceCheck(url, collected.price, source);
        if (itemMoved || floorMoved) changed++;
        else unchanged++;
      } catch {
        failed.push(url);
      }
      setRefresh({done: index + 1, total: refreshableUrls.length});
    }

    setRefresh(null);
    const parts = [`${changed} price${changed === 1 ? '' : 's'} changed`, `${unchanged} unchanged`];
    if (failed.length > 0) parts.push(`${failed.length} could not be read`);
    if (cancelRefresh.current) parts.push('stopped early');
    setNotice(parts.join(' · '));
  };

  // Regrouped on every placement change, so dragging a chair between rooms
  // moves it between groups and reprices both.
  const groups = useMemo(() => groupItemsByRoom(registry.items), [registry.items]);
  const overall = useMemo(() => sumPrices(registry.items), [registry.items]);

  // Which room's list is in focus, plus per-room overrides from the chevrons.
  // Focus sets the baseline (that room open, the rest shut); a chevron then
  // overrides one room without disturbing the others.
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!focusRoomId) return;
    setFocusKey(focusRoomId);
    setOverrides({});
  }, [focusRoomId]);

  // A piece picked on the plan must never be hidden inside a folded room.
  const selectedItemRoomKey = useMemo(() => {
    const item = registry.items.find((entry) => entry.id === registry.selectedId);
    if (!item) return null;
    return findRoomAt(item.placement)?.id ?? OUTSIDE_KEY;
  }, [registry.items, registry.selectedId]);

  const keyOf = (group: {room: {id: string} | null}) => group.room?.id ?? OUTSIDE_KEY;

  const isExpanded = (key: string) => {
    if (key === selectedItemRoomKey) return true;
    if (key in overrides) return overrides[key];
    return focusKey === null || focusKey === key;
  };

  const focusGroup = (key: string) => {
    setFocusKey(key);
    setOverrides({});
    if (key !== OUTSIDE_KEY) onFocusRoom(key);
  };

  const toggleGroup = (key: string) => {
    setOverrides((current) => ({...current, [key]: !isExpanded(key)}));
  };

  const showingAll = focusKey === null && Object.keys(overrides).length === 0;

  const collect = async () => {
    const target = url.trim();
    if (!target || !bridge) return;

    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      // A link pasted just now: a bot check the user can pass himself is put on screen for him (the XXXLutz group's).
      const collected = await bridge.collect(target, {showBotCheck: true});
      const created = registry.addFromCollected(collected);
      registry.select(created.id);
      setUrl('');

      if (created.dimensionsEstimated) {
        setNotice(
          `Added "${created.name}" but the page did not publish usable dimensions — the footprint is a ${getCategory(
            created.category,
          ).label.toLowerCase()} default. Correct it below.`,
        );
      } else {
        setNotice(`Added "${created.name}".`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      // The collector service may have been started or stopped since the panel asked.
      if (web) check();
    }
  };

  const addManual = () => {
    const width = Number.parseFloat(manual.width.replace(',', '.'));
    const depth = Number.parseFloat(manual.depth.replace(',', '.'));
    const height = Number.parseFloat(manual.height.replace(',', '.'));
    if (!manual.name.trim() || !Number.isFinite(width) || !Number.isFinite(depth)) {
      setError('A name, width and depth are required.');
      return;
    }

    const created = registry.addManual({
      name: manual.name,
      dimensions: {
        width: width / 100,
        depth: depth / 100,
        height: Number.isFinite(height) ? height / 100 : undefined,
      },
    });
    registry.select(created.id);
    setManual({name: '', width: '', depth: '', height: ''});
    setError(null);
    setNotice(`Added "${created.name}".`);
  };

  /** A notice from an app card, in place of any error. */
  const notify = (message: string) => {
    setError(null);
    setNotice(message);
  };

  const findBox = (
    <div className="p-4 space-y-2 border-b border-slate-800" data-testid="find-product">
      <label className="text-[11px] font-mono uppercase tracking-wide text-slate-400">Find a product at your vendors</label>
      <div className="flex gap-2">
        <input
          value={model}
          onChange={(event) => setModel(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && model.trim()) setFinding(model.trim());
          }}
          placeholder={mode === 'industrial' ? 'Exact model, e.g. Makita DHP485Z' : 'A model, e.g. IKEA KALLAX 2x4'}
          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-rose-700"
          data-testid="find-product-query"
        />
        <button
          onClick={() => setFinding(model.trim())}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors shrink-0"
          data-testid="find-product-open"
          title={model.trim() ? 'Search every ticked vendor for it' : 'Open the finder and the vendors'}
        >
          <Search className="w-3.5 h-3.5" />
          Find
        </button>
      </div>
      <p className="text-[11px] text-slate-500">Each vendor&apos;s listings are read and compared, net and gross. Websites or catalogues: set them under Find, Vendors.</p>
    </div>
  );

  const selected = registry.selected;
  const assemblySize = selected?.assemblyId
    ? registry.items.filter((item) => item.assemblyId === selected.assemblyId).length
    : 0;

  // Only pieces in the same assembly can host this one, and only those that
  // would not close a loop — a cabinet cannot be on top of its own doors.
  const hostChoices = selected?.assemblyId
    ? registry.items.filter(
        (item) =>
          item.assemblyId === selected.assemblyId &&
          item.id !== selected.id &&
          !wouldCycle(selected.id, item.id, registry.items),
      )
    : [];

  const anchor = selected ? anchorOf(registry.items, selected.assemblyId) : null;
  const isAnchor = Boolean(anchor && selected && anchor.id === selected.id);
  /** Attach to the main element unless another host is already chosen. */
  const defaultHost = hostChoices.find((item) => item.id === anchor?.id) ?? hostChoices[0];

  return (
    <div className="w-full h-full bg-slate-900 border-l border-slate-800 flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-800 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-white">Item Registry</h2>
          <div className="flex items-center gap-2 shrink-0">
            {refreshableUrls.length > 0 && canCollect && (
              <button
                onClick={refresh ? () => (cancelRefresh.current = true) : () => { void refreshPrices(); }}
                disabled={busy}
                title={
                  refresh
                    ? 'Stop after the current page'
                    : `Re-read the price from ${refreshableUrls.length} product page${
                        refreshableUrls.length === 1 ? '' : 's'
                      }`
                }
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-semibold transition-colors disabled:opacity-40"
              >
                <RefreshCw className={`w-3 h-3 ${refresh ? 'animate-spin' : ''}`} />
                {refresh ? `${refresh.done}/${refresh.total} · Stop` : 'Refresh prices'}
              </button>
            )}
            <span className="font-mono text-[10px] text-slate-400">
              {registry.items.length} {registry.items.length === 1 ? 'ITEM' : 'ITEMS'}
            </span>
          </div>
        </div>
        {(overall.totals.length > 0 || overall.unpricedCount > 0) && (
          <div className="text-[11px] text-slate-400 mt-0.5">
            {overall.totals.length > 0 && <>Total {formatTotals(overall.totals)}</>}
            {overall.unpricedCount > 0 && (
              <span className="text-slate-500">
                {overall.totals.length > 0 ? ' · ' : ''}
                {overall.unpricedCount} without a price
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        <ItemListCard projectId={projectId} projectName={projectName} items={registry.items} />
        {itemsPanelCards().map(({id, Card}) => (
          <Card key={id} registry={registry} notify={notify} />
        ))}
        {/* A workplace's equipment is bought by its model: looked for at the vendors first. */}
        {canFind && mode === 'industrial' && findBox}
        {/* Add from a product URL */}
        <div className="p-4 space-y-2 border-b border-slate-800">
          <label className="text-[11px] font-mono uppercase tracking-wide text-slate-400">Add from product URL</label>
          <div className="flex gap-2">
            <input
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void collect();
              }}
              placeholder={canCollect ? (mode === 'industrial' ? 'https://… a supplier’s product page' : 'https://www.ikea.com/hu/hu/p/...') : 'Desktop app required'}
              disabled={!canCollect || busy}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-rose-700 disabled:opacity-50"
            />
            <button
              onClick={() => { void collect(); }}
              disabled={!canCollect || busy || !url.trim()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold transition-colors shrink-0"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              {busy ? 'Reading' : 'Add'}
            </button>
          </div>

          {!canCollect && (
            <p className="text-[11px] text-amber-300/90 leading-relaxed">
              URL import drives a real browser, so it only runs in the desktop app. Use manual entry below.
            </p>
          )}
          {/* In a browser: what keeps the page from the collector service, unless a read just said the same. */}
          {web && missing && missing !== error && !busy && (
            <p className="text-[11px] text-amber-300/90 leading-relaxed" data-testid="collector-missing">
              {missing} Until then, use manual entry below.
            </p>
          )}
          {busy && (
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Opening the page in a browser window, waiting for it to render, then reading the spec table. This
              usually takes 10–20 seconds.
            </p>
          )}
          {error && (
            <p className="text-[11px] text-rose-300 leading-relaxed flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
              <span>{error}</span>
            </p>
          )}
          {notice && !error && (
            <p className="text-[11px] text-emerald-300/90 leading-relaxed flex items-start gap-1.5">
              <Check className="w-3.5 h-3.5 shrink-0 mt-px" />
              <span>{notice}</span>
            </p>
          )}

          <button
            onClick={() => setShowManual((current) => !current)}
            className="text-[11px] text-slate-400 hover:text-slate-200 underline underline-offset-2"
          >
            {showManual ? 'Hide manual entry' : 'Add manually instead'}
          </button>

          {showManual && (
            <div className="space-y-2 pt-1">
              <input
                value={manual.name}
                onChange={(event) => setManual({...manual, name: event.target.value})}
                placeholder={mode === 'industrial' ? 'Name, e.g. Air handling unit AHU-01' : 'Name, e.g. KIVIK 3-seat sofa'}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-rose-700"
              />
              <div className="grid grid-cols-3 gap-2">
                {(['width', 'depth', 'height'] as const).map((axis) => (
                  <input
                    key={axis}
                    value={manual[axis]}
                    onChange={(event) => setManual({...manual, [axis]: event.target.value})}
                    placeholder={`${axis[0].toUpperCase()}${axis.slice(1)} cm`}
                    inputMode="decimal"
                    className="w-full px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-rose-700"
                  />
                ))}
              </div>
              <button
                onClick={addManual}
                className="w-full px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors"
              >
                Add item
              </button>
            </div>
          )}
        </div>
        {canFind && mode !== 'industrial' && findBox}

        {finding !== null && vendorChoice && onVendorChoice && (
          <ProductFinder
            mode={mode}
            registry={registry}
            choice={vendorChoice}
            onChoice={onVendorChoice}
            initialQuery={finding}
            onAdded={(item, offer) => {
              setFinding(null);
              setModel('');
              setError(null);
              setNotice(
                item.dimensionsEstimated
                  ? `Added "${item.name}" from ${offer.vendor}; ${offer.url ? 'its page gave' : 'the catalogue gives'} no usable size, so the footprint is a ${getCategory(item.category).label.toLowerCase()} default. Correct it below.`
                  : `Added "${item.name}" from ${offer.vendor}.`,
              );
            }}
            onClose={() => setFinding(null)}
          />
        )}

        {/* Selected item controls */}
        {selected && (
          <div className="p-4 space-y-3 border-b border-slate-800 bg-slate-950/60">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono uppercase tracking-wide text-rose-300">
                {registry.selectedIds.length > 1 ? `${registry.selectedIds.length} selected` : 'Selected'}
              </span>
              <button
                onClick={() => registry.select(null)}
                className="text-[11px] text-slate-500 hover:text-slate-300"
              >
                Deselect
              </button>
            </div>

            {/* What it was chosen from at the vendors: the offer taken, and the cheapest of the others. */}
            {registry.selectedIds.length <= 1 && selected.sourcing && (() => {
              const sourcing = selected.sourcing;
              const on = (offer: typeof sourcing.chosen) => (sourcing.basis === 'gross' ? offer.gross : offer.net);
              const cheaper = sourcing.others
                .filter((offer) => offer.currency === sourcing.chosen.currency && offer.match !== 'similar' && (on(offer) ?? Infinity) < (on(sourcing.chosen) ?? Infinity))
                .sort((a, b) => (on(a) ?? Infinity) - (on(b) ?? Infinity))[0];
              return (
                <div className="rounded-lg border border-slate-800 p-2 text-[11px] text-slate-400 space-y-0.5" data-testid="item-sourcing">
                  <div>
                    From <span className="text-slate-200">{sourcing.chosen.vendor}</span>: {money(sourcing.chosen.net, sourcing.chosen.currency)} net ·{' '}
                    {money(sourcing.chosen.gross, sourcing.chosen.currency)} gross
                    {sourcing.chosen.mpn ? ` · ${sourcing.chosen.mpn}` : ''}
                  </div>
                  <div>
                    {sourcing.others.length} other offer{sourcing.others.length === 1 ? '' : 's'} when &quot;{sourcing.query}&quot; was looked for on {new Date(sourcing.searchedAt).toLocaleDateString()}
                    {cheaper ? (
                      <span className="text-amber-200">
                        ; {cheaper.vendor} had it for {money(on(cheaper), cheaper.currency)} {sourcing.basis}
                      </span>
                    ) : (
                      '; none cheaper'
                    )}
                    .{' '}
                    <button onClick={() => setFinding(sourcing.query)} className="underline underline-offset-2 hover:text-slate-200" data-testid="item-sourcing-again">
                      Compare again
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* The app's care sections (a pot, or what grows in one: plant it, and its care check). */}
            {itemCardSections('care').map(({id, Section}) => (
              <Section key={id} item={selected} selectedCount={registry.selectedIds.length} building={false} />
            ))}

            {/* Assemblies: link pieces so they travel as one. */}
            <div className="flex items-center gap-2 flex-wrap">
              {registry.selectedIds.length > 1 && (
                <button
                  onClick={registry.groupSelected}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-900/70 hover:bg-violet-800 text-violet-100 text-[11px] font-semibold border border-violet-700/70 transition-colors"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Group these {registry.selectedIds.length}
                </button>
              )}

              {selected.assemblyId && (
                <>
                  <span
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-violet-950/70 text-violet-200 text-[10px] font-mono border border-violet-800/70"
                    title="These pieces move and turn together"
                  >
                    <Link2 className="w-3 h-3" />
                    grouped ×{assemblySize}
                  </span>
                  <button
                    onClick={() => registry.ungroup(selected.id)}
                    className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold transition-colors"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    Ungroup
                  </button>
                </>
              )}

              {registry.selectedIds.length <= 1 && !selected.assemblyId && (
                <span className="text-[10px] text-slate-500">
                  Shift-click another piece on the plan to group them.
                </span>
              )}
            </div>

            {/* Which piece the group is arranged around, and how this one
                meets it. Grouping says they travel together; these say where
                each actually sits, and then place it there. */}
            {selected.assemblyId && assemblySize > 1 && (
              <div>
                <label className="text-[10px] font-mono uppercase text-slate-500">Main element</label>
                <div className="mt-1 flex items-center gap-2 flex-wrap">
                  {isAnchor ? (
                    <>
                      <span className="flex items-center gap-1 px-2 py-1 rounded bg-amber-950/70 text-amber-200 text-[10px] font-mono border border-amber-800/70">
                        <Anchor className="w-3 h-3" />
                        this piece
                      </span>
                      <button
                        onClick={() => registry.clearAnchor(selected.id)}
                        title="Go back to the whole group moving as one"
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 text-[11px] font-semibold transition-colors"
                      >
                        Clear
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="text-[11px] text-slate-400">{anchor ? anchor.name : 'None chosen'}</span>
                      <button
                        onClick={() => registry.setAnchor(selected.id)}
                        title="Arrange the rest of the group around this piece"
                        className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold transition-colors"
                      >
                        <Anchor className="w-3.5 h-3.5" />
                        Make this the main
                      </button>
                    </>
                  )}
                </div>
                <p className="mt-1 text-[10px] text-slate-500">
                  {anchor
                    ? 'It carries the group and the set turns about it; every other piece moves on its own.'
                    : 'Until you pick one, the whole group moves together from any piece.'}
                </p>
              </div>
            )}

            {selected.assemblyId && hostChoices.length > 0 && !isAnchor && (
              <div>
                <label className="text-[10px] font-mono uppercase text-slate-500">Attached to</label>
                <div className="mt-1 flex items-center gap-2">
                  <select
                    aria-label="Attachment relation"
                    value={selected.attachment?.relation ?? ''}
                    onChange={(event) => {
                      const relation = event.target.value as AttachmentRelation | '';
                      if (!relation) {
                        registry.detach(selected.id);
                        return;
                      }
                      const host = selected.attachment?.toId ?? defaultHost?.id;
                      if (host) registry.attach(selected.id, host, relation);
                    }}
                    className="flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-200 focus:outline-none focus:border-violet-700"
                  >
                    <option value="">Not attached</option>
                    {RELATIONS.map((spec) => (
                      <option key={spec.relation} value={spec.relation}>
                        {spec.label}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Attachment host"
                    value={selected.attachment?.toId ?? ''}
                    disabled={!selected.attachment}
                    onChange={(event) => {
                      if (!selected.attachment) return;
                      registry.attach(selected.id, event.target.value, selected.attachment.relation);
                    }}
                    className="flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-200 disabled:text-slate-600 focus:outline-none focus:border-violet-700"
                  >
                    {!selected.attachment && <option value="">—</option>}
                    {hostChoices.map((host) => (
                      <option key={host.id} value={host.id}>
                        {host.name}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="mt-1 text-[10px] text-slate-500">
                  {selected.attachment
                    ? 'Keeps where you put it along the host — drag it to slide it along. Moving, turning or resizing the host takes it with.'
                    : 'Set where this piece sits and it will be placed there, keeping where it already stands.'}
                </p>
              </div>
            )}

            <div>
              <label className="text-[10px] font-mono uppercase text-slate-500">Name</label>
              <input
                value={selected.name}
                onChange={(event) => registry.rename(selected.id, event.target.value)}
                onBlur={() => {
                  // Tidy up on the way out: trim, and never leave a piece
                  // nameless — fall back to its category.
                  const tidy = selected.name.trim();
                  if (tidy !== selected.name) {
                    registry.rename(selected.id, tidy || getCategory(selected.category).label);
                  }
                }}
                placeholder={getCategory(selected.category).label}
                title="Renames every copy of this product"
                className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-sm font-bold text-white focus:outline-none focus:border-rose-700"
              />
            </div>

            <div>
              <label className="text-[10px] font-mono uppercase text-slate-500">Price, each</label>
              <div className="mt-1 flex items-center gap-2">
                {/* Committed on the way out rather than per keystroke, so a
                    click in and out does not turn a page price into a manual
                    one, and a half-typed figure never lands in the totals. */}
                <input
                  value={
                    priceDraft?.id === selected.id
                      ? priceDraft.text
                      : selected.price
                      ? String(selected.price.amount)
                      : ''
                  }
                  onChange={(event) => setPriceDraft({id: selected.id, text: event.target.value})}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                  }}
                  onBlur={() => {
                    if (priceDraft?.id === selected.id) commitPrice(selected, priceDraft.text);
                    setPriceDraft(null);
                  }}
                  inputMode="decimal"
                  placeholder="No price"
                  title="Applies to every copy of this product"
                  className="flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 font-mono placeholder:text-slate-600 focus:outline-none focus:border-rose-700"
                />
                <span className="font-mono text-[11px] text-slate-400 shrink-0">
                  {selected.price?.currency ?? usualCurrency ?? ''}
                </span>
              </div>
              {priceNote?.id === selected.id && (
                <p className="text-[10px] text-rose-300 mt-0.5" data-testid="price-note">
                  “{priceNote.text}” is not a price: write it as 24 990, 24 990 Ft, 149.990 or 12,50.
                </p>
              )}
              <p className="text-[10px] text-slate-500 mt-0.5">
                {selected.price?.amount === 0
                  ? 'You already have it, so it adds nothing to the totals and is left out of the wishlist feed.'
                  : selected.priceSource === 'manual'
                  ? `Set by hand, so refreshing prices leaves it alone.${
                      selected.url ? ' Clear it and refresh to take the page price again.' : ''
                    }`
                  : 'Type over it to set your own, also on the item’s card. 0 if you already have it.'}
              </p>
            </div>

            {selected.category === 'dogHouse' && (
              <div>
                <label className="text-[10px] font-mono uppercase text-slate-500">Door</label>
                <div className="mt-1 flex gap-1" data-testid="door-side">
                  {(['left', 'right'] as const).map((side) => {
                    const on = (selected.doorSide ?? 'left') === side;
                    return (
                      <button
                        key={side}
                        onClick={() => registry.update(selected.id, {doorSide: side})}
                        className={`flex-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                          on ? 'bg-rose-950/70 border-rose-700 text-rose-100' : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                        aria-pressed={on}
                      >
                        On the {side}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  As you face its front, the side the heavy edge marks on the plan. This dog house only, not its copies.
                </p>
              </div>
            )}

            <div>
              <label className="text-[10px] font-mono uppercase text-slate-500">
                Look, for renders
              </label>
              <input
                value={selected.description ?? ''}
                onChange={(event) => registry.update(selected.id, {description: event.target.value})}
                placeholder={describeAppearance({...selected, description: undefined})}
                title="Used in render prompts instead of the derived description. Leave blank to derive it."
                className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-rose-700"
              />
              <p className="text-[10px] text-slate-500 mt-0.5">
                Describe what it looks like, not its model name. Blank derives it from the name.
              </p>
            </div>

            <div>
              <label className="text-[10px] font-mono uppercase text-slate-500">Type / symbol</label>
              <select
                value={selected.category}
                onChange={(event) => {
                  const category = event.target.value as ItemCategory;
                  registry.update(selected.id, {category});
                  // Only planters go on the terrace wall.
                  if (selected.parapetPlacement && !PLANTERS.has(category)) {
                    registry.setParapetPlacement(selected.id, null);
                  }
                  // And only lights on the ceiling: a sofa up there is a mistake.
                  if (selected.ceilingMounted && !CEILING_MOUNTABLE.has(category)) {
                    registry.update(selected.id, {ceilingMounted: false, mountHeight: null});
                  }
                }}
                className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-rose-700"
              >
                {typeGroups(mode, selected.category).map(({group, types}) => (
                  <optgroup key={group} label={group}>
                    {types.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              {getCategory(selected.category).uniclass && (
                <p className="text-[10px] text-slate-500 mt-0.5" data-testid="item-uniclass">
                  Uniclass 2015 {getCategory(selected.category).uniclass}: {getCategory(selected.category).group.toLowerCase()}
                </p>
              )}
            </div>

            <ItemModelCard item={selected} applyToPhoto={registry.applyToPhoto} update={registry.update} selectedCount={registry.selectedIds.length} />
            {itemCardSections('afterModel').map(({id, Section}) => (
              <Section key={id} item={selected} selectedCount={registry.selectedIds.length} building={false} />
            ))}

            {isLight(selected.category) && <ItemLightingCard item={selected} recordLighting={registry.recordLighting} />}

            <div className="flex items-center gap-3 flex-wrap">
              <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={!selected.hidden}
                  onChange={() => registry.update(selected.id, {hidden: !selected.hidden})}
                  className="accent-sky-500"
                />
                {selected.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                Visible
              </label>

              {WALL_MOUNTABLE.has(selected.category) && (
                <label
                  className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer"
                  title="Hung on the wall, so it never counts as standing on the items below it"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(selected.wallMounted)}
                    onChange={() => registry.update(selected.id, {wallMounted: !selected.wallMounted, ceilingMounted: false})}
                    className="accent-sky-500"
                  />
                  Mounted to wall
                </label>
              )}

              {CEILING_MOUNTABLE.has(selected.category) && (
                <label
                  className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer"
                  title="Fixed to the ceiling of the room it is in: flush against it, or hanging lower on a cord"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(selected.ceilingMounted)}
                    onChange={() =>
                      registry.update(selected.id, {ceilingMounted: !selected.ceilingMounted, wallMounted: false, mountHeight: null})
                    }
                    className="accent-sky-500"
                  />
                  Mounted to ceiling
                </label>
              )}
            </div>

            {CEILING_MOUNTABLE.has(selected.category) && selected.ceilingMounted && !selected.attachment && (() => {
              const ceiling = ceilingOver(selected.placement, ceilings);
              const flush = ceilingMountHeight({...selected, mountHeight: null}, ceilings);
              const cord = hangsBelow(selected, ceilings);
              return (
                <div>
                  <label className="text-[10px] font-mono uppercase text-slate-500" htmlFor="ceiling-mount-height">
                    Bottom edge above the floor (cm)
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      id="ceiling-mount-height"
                      value={
                        mountDraft?.id === selected.id
                          ? mountDraft.text
                          : typeof selected.mountHeight === 'number'
                            ? String(Number((ceilingMountHeight(selected, ceilings) * 100).toFixed(1)))
                            : ''
                      }
                      placeholder={`flush · ${Math.round(flush * 100)}`}
                      onChange={(event) => setMountDraft({id: selected.id, text: event.target.value})}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') event.currentTarget.blur();
                        if (event.key === 'Escape') {
                          setMountDraft(null);
                          event.currentTarget.blur();
                        }
                      }}
                      onBlur={() => {
                        if (mountDraft?.id !== selected.id) return;
                        const text = mountDraft.text.trim();
                        setMountDraft(null);
                        const cm = Number.parseFloat(text.replace(',', '.'));
                        // Blank, or as high as it goes, is flush against the ceiling.
                        if (text === '' || (Number.isFinite(cm) && cm / 100 >= flush - 0.005)) {
                          registry.update(selected.id, {mountHeight: null});
                          return;
                        }
                        if (!Number.isFinite(cm)) return;
                        registry.update(selected.id, {mountHeight: Number(Math.max(0, cm / 100).toFixed(3))});
                      }}
                      inputMode="decimal"
                      className="w-24 px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-rose-700"
                    />
                    {typeof selected.mountHeight === 'number' && (
                      <button
                        onClick={() => registry.update(selected.id, {mountHeight: null})}
                        className="text-[10px] text-slate-400 hover:text-white"
                      >
                        Back to flush
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5" data-testid="ceiling-mount-summary">
                    {cord >= 0.02
                      ? `Hangs on a ${Math.round(cord * 100)} cm cord from the ${Math.round(ceiling * 100)} cm ceiling. `
                      : `Flush against the ${Math.round(ceiling * 100)} cm ceiling. `}
                    Blank keeps it flush; lower it to hang it, as a pendant over a table.
                  </p>
                </div>
              );
            })()}

            {WALL_MOUNTABLE.has(selected.category) && selected.wallMounted && !selected.attachment && (
              <div>
                <label className="text-[10px] font-mono uppercase text-slate-500" htmlFor="mount-height">
                  Bottom edge above the floor (cm)
                </label>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    id="mount-height"
                    value={
                      mountDraft?.id === selected.id
                        ? mountDraft.text
                        : typeof selected.mountHeight === 'number'
                          ? String(Number((selected.mountHeight * 100).toFixed(1)))
                          : ''
                    }
                    placeholder={`auto · ${Math.round(automaticMountHeight(selected, registry.items) * 100)}`}
                    onChange={(event) => setMountDraft({id: selected.id, text: event.target.value})}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') event.currentTarget.blur();
                      if (event.key === 'Escape') {
                        setMountDraft(null);
                        event.currentTarget.blur();
                      }
                    }}
                    onBlur={() => {
                      if (mountDraft?.id !== selected.id) return;
                      const text = mountDraft.text.trim();
                      setMountDraft(null);
                      if (text === '') {
                        registry.update(selected.id, {mountHeight: null});
                        return;
                      }
                      const cm = Number.parseFloat(text.replace(',', '.'));
                      if (!Number.isFinite(cm)) return;
                      const metres = Math.min(MAX_MOUNT_HEIGHT, Math.max(0, cm / 100));
                      registry.update(selected.id, {mountHeight: Number(metres.toFixed(3))});
                    }}
                    inputMode="decimal"
                    className="w-24 px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-rose-700"
                  />
                  {typeof selected.mountHeight === 'number' && (
                    <button
                      onClick={() => registry.update(selected.id, {mountHeight: null})}
                      className="text-[10px] text-slate-400 hover:text-white"
                    >
                      Back to auto
                    </button>
                  )}
                </div>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  {selected.dimensions.height
                    ? `Top edge at ${Math.round(((selected.mountHeight ?? automaticMountHeight(selected, registry.items)) + selected.dimensions.height) * 100)} cm. `
                    : ''}
                  Blank keeps it just clear of what stands below, or 100 cm up over an empty wall.
                </p>
              </div>
            )}

            {PLANTERS.has(selected.category) && (
              <div>
                <label className="text-[10px] font-mono uppercase text-slate-500">Terrace edge</label>
                <div className="mt-1 grid grid-cols-3 gap-1" role="radiogroup" aria-label="Where it stands">
                  {PARAPET_CHOICES.map((choice) => {
                    const active = (selected.parapetPlacement ?? null) === choice.value;
                    return (
                      <button
                        key={choice.label}
                        role="radio"
                        aria-checked={active}
                        title={choice.hint}
                        onClick={() => registry.setParapetPlacement(selected.id, choice.value)}
                        className={`px-1.5 py-1 rounded-lg border text-[10px] font-semibold transition-colors ${
                          active
                            ? 'bg-cyan-900/60 border-cyan-600/80 text-cyan-50'
                            : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {choice.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  {selected.parapetPlacement
                    ? 'Snapped to the nearest stretch of the terrace edge; dragging slides it along the edge.'
                    : 'Put it on top of the terrace edge, like a two-way rail planter, or against its foot.'}
                </p>
              </div>
            )}

            <div>
              <label className="text-[10px] font-mono uppercase text-slate-500">Footprint (cm)</label>
              <div className="mt-1 grid grid-cols-3 gap-2">
                {(['width', 'depth', 'height'] as const).map((axis) => {
                  const key = `${selected.id}:${axis}`;
                  const stored = selected.dimensions[axis];
                  // Show the draft while typing. Reformatting on every
                  // keystroke would erase a decimal point the moment it is
                  // typed, making anything but whole centimetres unreachable.
                  const shown =
                    dimensionDraft[key] ??
                    (stored !== undefined ? String(Number((stored * 100).toFixed(1))) : '');

                  return (
                    <input
                      key={axis}
                      value={shown}
                      onChange={(event) => {
                        const text = event.target.value;
                        setDimensionDraft((current) => ({...current, [key]: text}));

                        const cm = Number.parseFloat(text.replace(',', '.'));
                        if (!Number.isFinite(cm) || cm <= 0) return;
                        registry.update(selected.id, {
                          dimensions: {...selected.dimensions, [axis]: cm / 100},
                          dimensionsEstimated: false,
                        });
                      }}
                      onFocus={() => {
                        if (stored !== undefined) {
                          setDimensionBefore((current) =>
                            key in current ? current : {...current, [key]: stored},
                          );
                        }
                      }}
                      onBlur={() => {
                        const text = dimensionDraft[key];
                        const cm = Number.parseFloat((text ?? '').replace(',', '.'));
                        const restore = dimensionBefore[key];

                        // Left empty or nonsense: put back what was there
                        // rather than keeping the last half-typed number.
                        if (text !== undefined && (!Number.isFinite(cm) || cm <= 0) && restore !== undefined) {
                          registry.update(selected.id, {
                            dimensions: {...selected.dimensions, [axis]: restore},
                          });
                        }

                        setDimensionDraft((current) => {
                          const next = {...current};
                          delete next[key];
                          return next;
                        });
                        setDimensionBefore((current) => {
                          const next = {...current};
                          delete next[key];
                          return next;
                        });
                      }}
                      inputMode="decimal"
                      title={selected.dimensionEvidence?.[axis] ?? axis}
                      className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200 font-mono focus:outline-none focus:border-rose-700"
                    />
                  );
                })}
              </div>
              <div className="flex gap-2 mt-1 text-[9px] font-mono text-slate-600 uppercase">
                <span className="flex-1">Width</span>
                <span className="flex-1">Depth</span>
                <span className="flex-1">Height</span>
              </div>
            </div>

            <div>
              <label className="text-[10px] font-mono uppercase text-slate-500" htmlFor="rotation-degrees">
                Rotation
              </label>
              <div className="mt-1 flex items-center gap-1.5">
                <input
                  type="range"
                  min={0}
                  max={359}
                  step={1}
                  value={Math.round(selected.placement.rotation)}
                  onChange={(event) => registry.setRotation(selected.id, Number(event.target.value), {alone: turnAlone})}
                  aria-label="Rotation slider"
                  className="flex-1 min-w-0 accent-rose-500"
                />
                <button
                  onClick={() => registry.rotate(selected.id, -1, {alone: turnAlone})}
                  title="Turn 1° anticlockwise (Shift+R on the plan)"
                  aria-label="Turn 1° anticlockwise"
                  className="px-1.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-200"
                >
                  −1°
                </button>
                <input
                  id="rotation-degrees"
                  value={rotationDraft?.id === selected.id ? rotationDraft.text : String(Number(selected.placement.rotation.toFixed(1)))}
                  onChange={(event) => setRotationDraft({id: selected.id, text: event.target.value})}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                    if (event.key === 'Escape') {
                      setRotationDraft(null);
                      event.currentTarget.blur();
                    }
                  }}
                  onBlur={() => {
                    if (rotationDraft?.id !== selected.id) return;
                    const degrees = Number.parseFloat(rotationDraft.text.replace(',', '.'));
                    setRotationDraft(null);
                    if (Number.isFinite(degrees)) registry.setRotation(selected.id, degrees, {alone: turnAlone});
                  }}
                  inputMode="decimal"
                  title="Type an angle in degrees"
                  className="w-14 px-1.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono text-slate-200 text-right focus:outline-none focus:border-rose-700"
                />
                <span className="text-[11px] text-slate-500">°</span>
                <button
                  onClick={() => registry.rotate(selected.id, 1, {alone: turnAlone})}
                  title="Turn 1° clockwise (R on the plan)"
                  aria-label="Turn 1° clockwise"
                  className="px-1.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-200"
                >
                  +1°
                </button>
                <button
                  onClick={() => registry.rotate(selected.id, 90, {alone: turnAlone})}
                  title="Turn 90° clockwise"
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </div>
              {selected.assemblyId ? (
                <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                  <span>
                    {turnAlone
                      ? 'Turns only this piece.'
                      : `Turns its whole group of ${registry.items.filter((item) => item.assemblyId === selected.assemblyId).length} together. Hold Alt on the plan to turn one piece alone.`}
                  </span>
                  <label className="flex items-center gap-1 cursor-pointer whitespace-nowrap text-slate-400">
                    <input type="checkbox" checked={turnAlone} onChange={() => setTurnAlone(!turnAlone)} className="accent-rose-500" />
                    only this piece
                  </label>
                </div>
              ) : (
                <p className="mt-1 text-[10px] text-slate-500">A degree at a time; drag the handle on the plan, Shift for 15° steps.</p>
              )}
            </div>

            {(() => {
              const room = findRoomAt(selected.placement);
              return (
                <div className="text-[11px] flex items-center gap-1.5">
                  <span className="text-slate-500">In room:</span>
                  {room ? (
                    <>
                      <span
                        className="w-2.5 h-2.5 rounded-sm border border-slate-600"
                        style={{backgroundColor: room.color}}
                      />
                      <span className="font-semibold text-slate-200">
                        {room.code} {room.name}
                      </span>
                    </>
                  ) : (
                    <span className="text-amber-300">not inside a room — sitting on a wall or outside</span>
                  )}
                </div>
              );
            })()}

            <div className="text-[10px] font-mono text-slate-500">
              Position {selected.placement.x.toFixed(2)}, {selected.placement.y.toFixed(2)} m · drag on the plan,
              arrows nudge, R rotates
            </div>

            {selected.priceCheckedAt && selected.priceSource !== 'manual' && (
              <div className="text-[10px] font-mono text-slate-500">
                Price checked {new Date(selected.priceCheckedAt).toLocaleString('hu-HU')}
              </div>
            )}
          </div>
        )}

        {/* Registry, grouped by the room each item stands in */}
        <div className="p-3 space-y-3">
          {!showingAll && groups.length > 1 && (
            <button
              onClick={() => {
                setFocusKey(null);
                setOverrides({});
              }}
              className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-lg bg-slate-800/60 hover:bg-slate-800 text-slate-300 text-[10px] font-semibold transition-colors"
            >
              <ChevronsUpDown className="w-3 h-3" />
              Show all rooms
            </button>
          )}

          {registry.items.length === 0 && (
            <p className="text-xs text-slate-500 text-center py-6 leading-relaxed">
              No items yet.
              <br />
              Paste a product URL above to collect its name, price, size and image.
            </p>
          )}

          {groups.map((group) => {
            const key = keyOf(group);
            const expanded = isExpanded(key);
            const focused = focusKey === key;

            return (
            <section key={key}>
              <header
                onClick={() => focusGroup(key)}
                title={group.room ? `Show only ${group.room.name}` : 'Show only these'}
                className={`flex items-center justify-between gap-2 px-1.5 py-1.5 mb-1.5 rounded-lg border-b cursor-pointer transition-colors ${
                  focused ? 'bg-slate-800/60 border-slate-700' : 'border-slate-800 hover:bg-slate-800/30'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleGroup(key);
                    }}
                    title={expanded ? 'Collapse this room' : 'Expand this room'}
                    className="p-0.5 -ml-0.5 rounded text-slate-500 hover:text-slate-200 hover:bg-slate-800 transition-colors shrink-0"
                  >
                    <ChevronRight className={`w-3.5 h-3.5 transition-transform ${expanded ? 'rotate-90' : ''}`} />
                  </button>

                  {group.room ? (
                    <>
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0 border border-slate-600"
                        style={{backgroundColor: group.room.color}}
                      />
                      <span className="font-mono text-[10px] text-slate-500">{group.room.code}</span>
                      <span className="text-xs font-bold text-slate-100 truncate">{group.room.name}</span>
                      <span className="text-[10px] text-slate-500 truncate">{group.room.englishName}</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                      <span className="text-xs font-bold text-amber-200">Not in a room</span>
                    </>
                  )}
                </div>

                <div className="text-right shrink-0">
                  {group.totals.length > 0 && (
                    <div className="text-[11px] font-bold text-emerald-300">{formatTotals(group.totals)}</div>
                  )}
                  <div className="text-[9px] font-mono text-slate-500">
                    {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
                    {group.unpricedCount > 0 && ` · ${group.unpricedCount} unpriced`}
                  </div>
                </div>
              </header>

              <div className={`space-y-2 ${expanded ? '' : 'hidden'}`}>
                {group.stacks.map((stack) => {
                  // Highlight the card whichever copy is picked on the plan.
                  const selectedCopy = stack.items.find((item) => item.id === registry.selectedId);
                  const target = selectedCopy ?? stack.lead;

                  return (
                    <ItemCard
                      key={stack.groupId}
                      item={target}
                      quantity={stack.items.length}
                      isSelected={Boolean(selectedCopy)}
                      thumbnail={target.imageFile && bridge ? bridge.mediaUrl(target.imageFile) : null}
                      onSelect={() => registry.select(selectedCopy ? null : stack.lead.id)}
                      onRemove={() => stack.items.forEach((item) => registry.remove(item.id))}
                      onAddCopy={() => registry.duplicate(target.id)}
                      onRemoveCopy={() => registry.removeCopy(target.id)}
                      // Visibility is a property of the product, so every copy
                      // in this room follows.
                      onToggleHidden={() =>
                        stack.items.forEach((entry) => registry.update(entry.id, {hidden: !target.hidden}))
                      }
                      onPrice={(text) => commitPrice(target, text)}
                    />
                  );
                })}
              </div>
            </section>
            );
          })}
        </div>
      </div>

      {registry.items.length > 0 && (
        <div className="p-3 border-t border-slate-800 shrink-0">
          <button
            onClick={() => {
              if (window.confirm('Remove all items from the plan?')) registry.clear();
            }}
            className="w-full px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-900/60 text-slate-300 hover:text-rose-200 text-xs font-semibold transition-colors"
          >
            Clear registry
          </button>
        </div>
      )}
    </div>
  );
};
