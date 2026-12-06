/**
 * context-meter-right
 *
 * Default layout: source-verified native Portal status-bar items form one
 * fixed rightmost group in host left-to-right order; plugins and unknown items
 * stay on its left.
 *
 * The plugin can reorder the identified non-native top-level status-bar items
 * from a settings page. It never moves DOM nodes, never
 * replaces buttons and never wraps or re-binds click/popover handlers. Layout
 * is expressed only with scoped flex `order` values, so the original DOM and
 * all native interactions stay intact.
 *
 * Identification category boundary (deliberate, do not widen by guessing):
 * - Scope is always the direct children of the portal status-bar item slot.
 * - Native context meter and native version buttons use their existing stable
 *   structure/text prefixes.
 * - Other top-level items are first identified by a stable `data-testid`, a
 *   stable `data-slot`, or a static `aria-label`. Only when none of those
 *   exist, a small table of source-verified static markers may identify the
 *   item; an existing generic key is always preferred.
 * - Table matches use fixed titles, static label prefixes and fixed inner
 *   structure only; never live numbers, visible order or private interfaces.
 * - Never read private React props/fiber data, generated Radix ids,
 *   `data-state`, current indices, percentages, meter readings or other live
 *   text to invent an identity. Items without a reliable identity are left in
 *   their default visual slot and are not offered for sorting.
 *
 * Settings list convention: top-to-bottom equals status-bar right-to-left.
 */

import { useSyncExternalStore, useState } from 'react';
import { jsx, jsxs } from 'react/jsx-runtime';

const CONTAINER_SELECTOR =
  ":root[data-shell='portal'] [data-slot='portal-status-bar-items']";

const STYLE_ID = 'context-meter-right-style';
const METER_ATTR = 'data-ctx-meter-right';
const VERSION_ATTR = 'data-ctx-version-slot';
const ORDER_PROP = '--ctx-order';
const MULTI_LINE_ATTR = 'data-ctx-multi-line';
const LINES_PROP = '--ctx-status-lines';
const ORDER_KEY = 'context-meter-right.order.v1';
const MAX_VERSION_BUTTONS = 2;
const MAX_STORED_KEYS = 200;

let activeDispose = null;
let runtime = null;

const EMPTY_SNAPSHOT = Object.freeze({
  items: Object.freeze([]),
  customized: false,
  missing: 0,
});

const store = {
  snapshot: EMPTY_SNAPSHOT,
  listeners: new Set(),

  subscribe(listener) {
    store.listeners.add(listener);
    return () => {
      store.listeners.delete(listener);
    };
  },

  getSnapshot() {
    return store.snapshot;
  },
};

function snapshotsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.customized !== b.customized || a.missing !== b.missing) return false;
  if (a.items.length !== b.items.length) return false;

  for (let i = 0; i < a.items.length; i += 1) {
    const left = a.items[i];
    const right = b.items[i];
    if (
      left.key !== right.key ||
      left.label !== right.label ||
      left.kind !== right.kind ||
      left.source !== right.source
    ) {
      return false;
    }
  }
  return true;
}

function publishSnapshot(next) {
  if (snapshotsEqual(store.snapshot, next)) return;
  store.snapshot = next;
  // Notify only when the status bar's identifiable set or its order changes.
  for (const listener of Array.from(store.listeners)) {
    try {
      listener();
    } catch (_error) {
      // A broken settings subscriber must not break the status bar.
    }
  }
}

function emptySnapshotFor(storedOrder) {
  if (storedOrder.length === 0) return EMPTY_SNAPSHOT;
  return Object.freeze({
    items: Object.freeze([]),
    customized: true,
    missing: storedOrder.length,
  });
}

function isElement(node) {
  return !!node && node.nodeType === 1;
}

function cssPixels(value) {
  const parsed = parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function horizontalGap(element) {
  const style = getComputedStyle(element);
  // `columnGap` is resolved to pixels for flex containers; `gap` remains a
  // fallback for hosts that only expose the shorthand.
  const column = parseFloat(style.columnGap);
  if (Number.isFinite(column)) return column;
  const shorthand = parseFloat(style.gap);
  return Number.isFinite(shorthand) ? shorthand : 0;
}

/**
 * Precise border-box width plus margins. `getBoundingClientRect` keeps
 * subpixel precision; `scrollWidth` is integer-rounded, so it is only used
 * when it reveals real truncation instead of rounding noise. This keeps the
 * one-line estimate consistent with the width the flex container actually
 * gives the items.
 */
function naturalWidth(element) {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const border =
    cssPixels(style.borderLeftWidth) + cssPixels(style.borderRightWidth);
  const margin =
    cssPixels(style.marginLeft) + cssPixels(style.marginRight);
  const scrollBox = element.scrollWidth + border;
  const width = scrollBox > rect.width + 1 ? scrollBox : rect.width;
  return width + margin;
}

/**
 * Width available to the item container when the strip is laid out as one
 * line. Measured from the open frame's max-width so a temporary two-line
 * frame (which shrink-wraps to its content) cannot look narrower than the
 * viewport actually allows. The frame's padding/border, the trailing collapse
 * button and the gap before it are deducted with the actual box model, so the
 * estimate matches the content-box width the items are laid out in.
 */
function itemCapacity(container, outer) {
  const containerStyle = getComputedStyle(container);
  const containerPadding =
    cssPixels(containerStyle.paddingLeft) +
    cssPixels(containerStyle.paddingRight);
  const containerBorder =
    cssPixels(containerStyle.borderLeftWidth) +
    cssPixels(containerStyle.borderRightWidth);
  const containerMargin =
    cssPixels(containerStyle.marginLeft) +
    cssPixels(containerStyle.marginRight);

  if (outer) {
    const outerStyle = getComputedStyle(outer);
    let maxWidth = parseFloat(outerStyle.maxWidth);
    if (Number.isFinite(maxWidth) && maxWidth > 0) {
      // The frame can never be wider than the viewport; this keeps a fixed
      // max-width from masking a genuinely narrow window.
      if (
        typeof window !== 'undefined' &&
        Number.isFinite(window.innerWidth)
      ) {
        maxWidth = Math.min(maxWidth, window.innerWidth);
      }
      const outerEdge =
        outerStyle.boxSizing === 'border-box'
          ? cssPixels(outerStyle.paddingLeft) +
            cssPixels(outerStyle.paddingRight) +
            cssPixels(outerStyle.borderLeftWidth) +
            cssPixels(outerStyle.borderRightWidth)
          : 0;
      const toggle = outer.querySelector(
        "[data-slot='portal-status-bar-toggle']"
      );
      let toggleWidth = 0;
      let gap = 0;
      if (toggle && toggle.getClientRects().length > 0) {
        const toggleStyle = getComputedStyle(toggle);
        toggleWidth =
          toggle.getBoundingClientRect().width +
          cssPixels(toggleStyle.marginLeft) +
          cssPixels(toggleStyle.marginRight);
        gap = horizontalGap(outer) || horizontalGap(container);
      }
      return (
        maxWidth -
        outerEdge -
        toggleWidth -
        gap -
        containerPadding -
        containerBorder -
        containerMargin
      );
    }
  }

  // Fallback for hosts without a usable `max-width` on the frame.
  return container.clientWidth - containerPadding;
}

/**
 * Count the lines the sorted strip actually needs. Items are consumed
 * right-to-left, matching the multi-line flex order, and greedily packed by
 * natural width plus the host gap. Equality with the capacity is treated as
 * one line. The caller enables the multi-line shell for 2–4 lines and falls
 * back to the native single-line layout for anything beyond 4.
 */
function stripLineCount(container, outer, rtlChildren) {
  const available = itemCapacity(container, outer);
  if (!(available > 0)) return 1;

  const widths = [];
  for (const child of rtlChildren) {
    // A display:none item occupies no flex slot and no gap.
    if (child.getClientRects().length === 0) continue;
    widths.push(naturalWidth(child));
  }
  if (widths.length === 0) return 1;

  // On a genuinely narrow strip even the rightmost item cannot fit; leave the
  // native layout alone instead of forcing a multi-line shell.
  if (widths[0] > available + 0.5) return 1;

  const gap = horizontalGap(container);
  let lines = 1;
  let used = 0;
  let placed = 0;

  for (const width of widths) {
    const addition = placed === 0 ? width : gap + width;
    if (placed === 0 || used + addition <= available + 0.5) {
      used += addition;
      placed += 1;
    } else {
      lines += 1;
      used = width;
      placed = 1;
    }
  }

  return lines;
}

function directText(element) {
  if (!isElement(element)) return '';
  let text = '';
  for (const node of element.childNodes) {
    if (node.nodeType === 3) text += node.nodeValue || '';
  }
  return text;
}

function isMeterDetailText(text) {
  const value = (text || '').trim();
  // Native format: ten glyphs inside the brackets, with an optional `~`
  // before the percentage.
  return (
    /^\[\s*[█░]{10}\s*(?:~\s*)?\d{1,3}(?:\.\d+)?\s*(?:~\s*)?[%％]\s*\]$/.test(
      value
    ) ||
    /^\[\s*[█░]{10}\s*\]\s*(?:~\s*)?\d{1,3}(?:\.\d+)?\s*(?:~\s*)?[%％]$/.test(
      value
    )
  );
}

function meterDetailText(detail) {
  const compressions = detail.querySelector(
    '[data-testid="context-meter-compressions"]'
  );
  if (compressions) {
    // When the compression count is rendered, the reading is the direct text
    // of its parent element; skipping the element itself ignores the count.
    return directText(compressions.parentElement);
  }
  return detail.textContent || '';
}

function isNativeContextMeter(button) {
  if (!isElement(button) || button.tagName !== 'BUTTON') return false;
  if (button.getAttribute('aria-haspopup') !== 'menu') return false;

  const spans = [];
  for (const child of button.children) {
    if (child.tagName === 'SPAN') spans.push(child);
  }

  const detail = spans.find(
    (span) =>
      span.classList.contains('truncate') &&
      span.classList.contains('text-muted-foreground/80') &&
      isMeterDetailText(meterDetailText(span))
  );
  if (!detail) return false;

  // The native button also renders a separate direct short-usage span.
  return spans.some(
    (span) => span !== detail && span.classList.contains('truncate')
  );
}

function versionKind(button) {
  if (!isElement(button) || button.tagName !== 'BUTTON') return null;
  // The context meter is a menu trigger; the version slot is an ordinary
  // native button. No class names are guessed here.
  if (button.getAttribute('aria-haspopup') === 'menu') return null;

  const text = (button.textContent || '').trim();
  if (/^(?:客户端|client)\s*v\d/i.test(text)) return 'client';
  if (/^(?:后端|backend)\s*v\d/i.test(text)) return 'backend';

  // Local builds render no client prefix. The hash icon plus a strict
  // semantic version (optionally with build metadata, e.g. v0.23.6+2708) is
  // the only source-verified form for that case.
  if (
    /^v\d+\.\d+\.\d+(?:\+\d+)?$/i.test(text) &&
    hasPixelIcon(button, ['hash'])
  ) {
    return 'client';
  }
  return null;
}

function isNativeVersionButton(button) {
  return versionKind(button) !== null;
}

function findVersionSlot(children) {
  const indices = [];
  children.forEach((child, index) => {
    if (isNativeVersionButton(child)) indices.push(index);
  });

  if (indices.length === 0 || indices.length > MAX_VERSION_BUTTONS) {
    return [];
  }

  // The version slot must be a contiguous trailing run. If a version-looking
  // button appears earlier, the slot cannot be uniquely identified.
  const start = indices[0];
  for (let i = start; i < children.length; i += 1) {
    if (!isNativeVersionButton(children[i])) return [];
  }

  return children.slice(start);
}

function stableAttributeValue(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return '';
  if (!/^[A-Za-z][A-Za-z0-9._:-]*$/.test(trimmed)) return '';
  // Generic Radix-generated ids and UUID-like values are not identities.
  if (/^radix-/i.test(trimmed) || /^:r/i.test(trimmed)) return '';
  if (/^\d+$/.test(trimmed)) return '';
  if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i.test(trimmed)) return '';
  return trimmed;
}

function staticAriaLabel(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 40) return '';
  // Reject labels that embed a live count, percentage or meter reading.
  if (/[\d%％█░~]/.test(trimmed)) return '';
  return trimmed;
}

function hasTitle(element, value) {
  return element.getAttribute('title') === value;
}

function hasTitlePrefix(element, prefix) {
  const title = element.getAttribute('title');
  return typeof title === 'string' && title.startsWith(prefix);
}

function directSvg(element) {
  for (const child of element.children) {
    if (child.tagName.toLowerCase() === 'svg') return child;
  }
  return null;
}

function directSvgs(element) {
  const svgs = [];
  for (const child of element.children) {
    if (child.tagName.toLowerCase() === 'svg') svgs.push(child);
  }
  return svgs;
}

function hasPixelIcon(element, names) {
  for (const svg of directSvgs(element)) {
    const icon = svg.getAttribute('data-pixel-icon');
    if (typeof icon === 'string' && names.includes(icon)) return true;
  }
  return false;
}

function directSpans(element) {
  const spans = [];
  for (const child of element.children) {
    if (child.tagName === 'SPAN') spans.push(child);
  }
  return spans;
}

function directDivs(element) {
  // Host `StatusbarItemView` text branch (`Tip asChild`) renders the whole
  // chip as a DIV: its SVG/label/detail are direct children of that DIV.
  // Non-DIV items are never matched by descendant text.
  if (!isElement(element) || element.tagName !== 'DIV') return [];
  return [element];
}

function divFirstSpanText(element, values) {
  for (const div of directDivs(element)) {
    const spans = directSpans(div);
    if (spans.length === 0) continue;
    const text = (spans[0].textContent || '').trim();
    if (values.includes(text)) return true;
  }
  return false;
}

function divLabelWithDetail(element, labels) {
  for (const div of directDivs(element)) {
    const spans = directSpans(div);
    if (spans.length < 2) continue;
    const text = (spans[0].textContent || '').trim();
    if (labels.includes(text)) return true;
  }
  return false;
}

function hasTextDiv(element) {
  for (const div of directDivs(element)) {
    if ((div.textContent || '').trim()) return true;
  }
  return false;
}

function hasDivTextMatching(element, pattern) {
  for (const div of directDivs(element)) {
    if (pattern.test((div.textContent || '').trim())) return true;
  }
  return false;
}

function hrefTargetsBilling(element) {
  if (element.tagName !== 'A') return false;
  const href = element.getAttribute('href');
  if (!href) return false;
  return /settings/i.test(href) && /[?&]tab=billing(?:[&#]|$)/.test(href);
}

/**
 * The real usage source renders its link input as `to` only, so the DOM
 * anchor has no href but keeps `target="_blank" rel="noreferrer"`.
 */
function isNoHrefUsageAnchor(element) {
  if (element.tagName !== 'A') return false;
  if (element.getAttribute('target') !== '_blank') return false;
  if (element.getAttribute('href')) return false;
  const rel = element.getAttribute('rel') || '';
  return /(?:^|\s)noreferrer(?:\s|$)/i.test(rel);
}

function hasPercentText(element) {
  return /\d{1,3}(?:\.\d+)?\s*[%％]/.test(element.textContent || '');
}

// Source-verified static markers for top-level status-bar items. They are
// consulted only after the generic data-testid/data-slot/static aria-label
// rules, so a previously saved key for the same element stays valid.
const KNOWN_ICONS = [
  {
    key: 'file-tray',
    label: '文件托盘',
    match: (el) => el.tagName === 'BUTTON' && hasTitle(el, 'File Tray'),
  },
  {
    key: 'sketch-pad',
    label: '草图板',
    match: (el) => el.tagName === 'BUTTON' && hasTitle(el, 'Sketch Pad'),
  },
  {
    key: 'needs-you',
    label: '待你处理',
    match: (el) => el.tagName === 'BUTTON' && hasTitle(el, 'Open Needs You'),
  },
  {
    key: 'spanwall',
    label: 'SpanWall',
    match: (el) =>
      el.tagName === 'BUTTON' &&
      el.classList.contains('hb-sb') &&
      hasTitle(el, 'Open SpanWall'),
  },
  {
    key: 'hermes-activity',
    label: '活动',
    match: (el) => {
      const label = el.getAttribute('aria-label') || '';
      return (
        el.tagName === 'BUTTON' &&
        label.startsWith('Today: ') &&
        label.endsWith(' · open Activity')
      );
    },
  },
  {
    key: 'token-master',
    label: 'Token Master',
    match: (el) =>
      el.tagName === 'BUTTON' &&
      el.classList.contains('tm-chip') &&
      hasTitlePrefix(el, 'Token Master — '),
  },
  {
    key: 'hermes-taskwatch',
    label: 'TaskWatch',
    match: (el) => el.tagName === 'BUTTON' && hasTitle(el, 'TaskWatch'),
  },
  {
    key: 'hermes-monitoring-dashboard',
    label: '监控面板',
    match: (el) =>
      el.tagName === 'BUTTON' &&
      hasTitle(el, 'Open Monitoring Dashboard'),
  },
  {
    key: 'agent-station',
    label: 'Agent Station',
    match: (el) =>
      el.classList.contains('sw-sbw') && !!el.querySelector('button.sw-sb'),
  },
  {
    key: 'accent-picker',
    label: '强调色（开发）',
    match: (el) =>
      el.tagName === 'BUTTON' && hasTitle(el, 'Accent color (dev)'),
  },
  {
    key: 'office-3d',
    label: '3D 办公室',
    match: (el) => el.tagName === 'BUTTON' && hasTitle(el, 'Office 3D'),
  },
  {
    key: 'waypoint',
    label: 'Waypoint',
    match: (el) => el.hasAttribute('data-waypoint-counter'),
  },
  {
    key: 'perf-hud',
    label: '性能面板',
    match: (el) =>
      el.tagName === 'BUTTON' &&
      hasTitle(el, 'Live performance — click for details'),
  },
  {
    key: 'pd-pixel-worlds',
    label: 'Pixel Worlds',
    match: (el) =>
      el.tagName === 'BUTTON' && hasTitlePrefix(el, 'Pixel Worlds · '),
  },
  {
    key: 'hermes-world-clock',
    label: '世界时钟',
    match: (el) =>
      (el.getAttribute('aria-label') || '').startsWith('World clock: '),
  },
  {
    key: 'provider-usage',
    label: '服务商用量',
    match: (el) => {
      if (
        el.tagName !== 'BUTTON' ||
        el.getAttribute('aria-haspopup') !== 'menu'
      ) {
        return false;
      }
      const svg = directSvg(el);
      return (
        !!svg &&
        !!svg.querySelector('path[d="m12 14 4-4"]') &&
        !!svg.querySelector('path[d="M3.34 19a10 10 0 1 1 17.32 0"]')
      );
    },
  },
  {
    key: 'loaded-skills',
    label: '已加载技能',
    match: (el) => {
      if (
        el.tagName !== 'BUTTON' ||
        el.getAttribute('aria-haspopup') !== 'menu'
      ) {
        return false;
      }
      for (const child of el.children) {
        if (
          child.tagName === 'SPAN' &&
          child.classList.contains('truncate') &&
          directText(child).trim() === 'Skills:'
        ) {
          return true;
        }
      }
      return false;
    },
  },
];

function knownDescriptor(element) {
  const matched = KNOWN_ICONS.filter((rule) => {
    try {
      return rule.match(element);
    } catch (_error) {
      return false;
    }
  });
  // One element matching different rules is ambiguous; leave it in place.
  if (matched.length !== 1) return null;

  const rule = matched[0];
  return {
    key: `known:${rule.key}`,
    label: rule.label,
    kind: 'icon',
    source: 'known',
  };
}

// Generic primitive slots that Hermes adds to many real buttons. They describe
// the control type, not a project identity, so they must not become keys.
const GENERIC_SLOTS = new Set([
  'dropdown-menu-trigger',
  'tooltip-trigger',
  'popover-trigger',
  'button',
]);

function iconDescriptor(element) {
  if (!isElement(element)) return null;

  // Scope, not tag name, is the safety boundary: only direct children of the
  // status-bar slot reach this function.
  const ariaLabel = staticAriaLabel(element.getAttribute('aria-label'));

  const testid = stableAttributeValue(element.getAttribute('data-testid'));
  if (testid) {
    return {
      key: `testid:${testid}`,
      label: ariaLabel || testid,
      kind: 'icon',
      source: 'data-testid',
    };
  }

  const slot = stableAttributeValue(element.getAttribute('data-slot'));
  if (slot && !GENERIC_SLOTS.has(slot)) {
    return {
      key: `slot:${slot}`,
      label: ariaLabel || slot,
      kind: 'icon',
      source: 'data-slot',
    };
  }

  if (ariaLabel) {
    return {
      key: `aria:${ariaLabel}`,
      label: ariaLabel,
      kind: 'icon',
      source: 'aria-label',
    };
  }

  return knownDescriptor(element);
}

const APPROVAL_LABELS = [
  '智能',
  '手动',
  '关闭',
  '按配置档案设置',
  'Smart',
  'Manual',
  'Off',
  'Per profile',
];

const CHART_LINE_ICONS = ['chart-line', 'chart-line-up', 'line-chart'];

/**
 * Source-verified native Portal status-bar items. These structural rules run
 * before the generic descriptor path; an element matched here is never offered
 * as a movable plugin. A rule that matches more than one element is ambiguous
 * and does not group anything.
 */
const NATIVE_RULES = [
  {
    key: 'workspace-cwd',
    label: '工作区',
    match: (el) =>
      el.tagName === 'BUTTON' &&
      el.getAttribute('aria-haspopup') === 'menu' &&
      hasPixelIcon(el, ['folder', 'folder-open']),
  },
  {
    key: 'running-timer',
    label: '运行计时',
    match: (el) =>
      hasPixelIcon(el, ['loader']) &&
      divFirstSpanText(el, ['运行中', 'Running', 'Running…', 'Running...']),
  },
  {
    key: 'cache-hit-rate',
    label: '缓存命中率',
    match: (el) =>
      hasPixelIcon(el, ['section-copy', 'copy']) && hasTextDiv(el),
  },
  {
    key: 'prompt-cache',
    label: '提示缓存',
    match: (el) => {
      const iconOk =
        hasPixelIcon(el, ['flame', 'fire', 'snowflake']) ||
        directSvgs(el).some((svg) =>
          svg.classList.contains('icon-tabler-snowflake')
        );
      return iconOk && hasTextDiv(el);
    },
  },
  {
    key: 'tokens-per-second',
    label: 'Token 速度',
    match: (el) =>
      hasPixelIcon(el, ['zap']) &&
      hasDivTextMatching(el, /^\d[\d.,]*\s*t\/s$/i),
  },
  {
    key: 'session-timer',
    label: '会话计时',
    match: (el) =>
      directSvg(el) === null &&
      divLabelWithDetail(el, ['聚焦以来', 'Focused since']),
  },
  {
    key: 'plan-usage',
    label: '套餐用量',
    match: (el) =>
      el.tagName === 'A' &&
      hasPixelIcon(el, CHART_LINE_ICONS) &&
      (hrefTargetsBilling(el) ||
        (isNoHrefUsageAnchor(el) && hasPercentText(el))),
  },
  {
    key: 'system-resources',
    label: '系统资源',
    match: (el) => {
      if (
        el.tagName !== 'BUTTON' ||
        el.getAttribute('aria-haspopup') !== 'menu' ||
        !hasPixelIcon(el, CHART_LINE_ICONS)
      ) {
        return false;
      }
      const text = (el.textContent || '').trim();
      const aria = (el.getAttribute('aria-label') || '').trim();
      if (/^(?:资源|Resources)/i.test(text)) return true;
      if (/^(?:资源|Resources)/i.test(aria)) return true;
      return /\b(?:RAM|GPU)\b[^\n]{0,40}\d/i.test(text);
    },
  },
  {
    key: 'approval-mode',
    label: '审批模式',
    match: (el) => {
      if (
        el.tagName !== 'BUTTON' ||
        el.getAttribute('aria-haspopup') !== 'menu' ||
        !hasPixelIcon(el, ['shield', 'shield-check', 'shield-half'])
      ) {
        return false;
      }
      const text = (el.textContent || '').trim();
      const aria = (el.getAttribute('aria-label') || '').trim();
      return APPROVAL_LABELS.includes(text) || APPROVAL_LABELS.includes(aria);
    },
  },
];

// Host default left-to-right order. Context and versions keep their existing
// keys and roles.
const NATIVE_ORDER = [
  'native:workspace-cwd',
  'native:running-timer',
  'native:context-meter',
  'native:cache-hit-rate',
  'native:prompt-cache',
  'native:tokens-per-second',
  'native:session-timer',
  'native:plan-usage',
  'native:system-resources',
  'native:approval-mode',
  'native:version:client',
  'native:version:backend',
];

function nativeRuleKeys(element) {
  const keys = [];
  for (const rule of NATIVE_RULES) {
    let matched = false;
    try {
      matched = rule.match(element);
    } catch (_error) {
      matched = false;
    }
    if (matched) keys.push(rule.key);
  }
  return keys;
}

function identifyBar(container) {
  const children = Array.from(container.children).filter(isElement);
  const meters = children.filter(isNativeContextMeter);
  const meter = meters.length === 1 ? meters[0] : null;
  const versions = findVersionSlot(children);
  const special = new Set();
  if (meter) special.add(meter);
  for (const version of versions) special.add(version);

  // Native descriptor path. Only a rule identifying exactly one element is
  // grouped; ambiguous rule hits fall through to the generic path.
  const ruleHits = new Map();
  for (const child of children) {
    if (special.has(child)) continue;
    const keys = nativeRuleKeys(child);
    if (keys.length !== 1) continue;
    const key = keys[0];
    if (!ruleHits.has(key)) ruleHits.set(key, []);
    ruleHits.get(key).push(child);
  }

  const nativeByKey = new Map();
  if (meter) {
    nativeByKey.set('native:context-meter', {
      el: meter,
      key: 'native:context-meter',
      label: '上下文用量',
      kind: 'context',
      source: 'native',
    });
  }

  const ambiguousVersionKeys = new Set();
  for (const version of versions) {
    const kind = versionKind(version);
    if (!kind) continue;
    const key = `native:version:${kind}`;
    if (nativeByKey.has(key)) {
      // Two buttons claiming the same role are ambiguous; group neither.
      nativeByKey.delete(key);
      ambiguousVersionKeys.add(key);
      continue;
    }
    if (ambiguousVersionKeys.has(key)) continue;
    nativeByKey.set(key, {
      el: version,
      key,
      label: kind === 'client' ? '客户端版本' : '后端版本',
      kind: 'version',
      source: 'native',
    });
  }

  for (const rule of NATIVE_RULES) {
    const hits = ruleHits.get(rule.key);
    if (!hits || hits.length !== 1) continue;
    nativeByKey.set(`native:${rule.key}`, {
      el: hits[0],
      key: `native:${rule.key}`,
      label: rule.label,
      kind: 'native',
      source: 'native',
    });
  }

  const nativeItems = [];
  for (const key of NATIVE_ORDER) {
    const item = nativeByKey.get(key);
    if (item) nativeItems.push(item);
  }

  const nativeElements = new Set(nativeItems.map((item) => item.el));
  const candidates = nativeItems.slice();
  for (const child of children) {
    if (nativeElements.has(child)) continue;
    const descriptor = iconDescriptor(child);
    if (descriptor) candidates.push({ el: child, ...descriptor });
  }

  // Duplicate keys are ambiguous. None of the duplicates may take part in
  // sorting, otherwise moving one row would silently move a different item.
  const counts = new Map();
  for (const candidate of candidates) {
    counts.set(candidate.key, (counts.get(candidate.key) || 0) + 1);
  }
  const items = candidates.filter(
    (candidate) => counts.get(candidate.key) === 1
  );
  const byElement = new Map();
  for (const item of items) byElement.set(item.el, item);

  return { children, meter, versions, nativeItems, items, byElement };
}

function createStorage(ctx) {
  const storage = ctx && ctx.storage;
  return {
    get(key, fallback) {
      try {
        const value = storage && storage.get(key, fallback);
        return value === undefined ? fallback : value;
      } catch (_error) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        if (storage) storage.set(key, value);
      } catch (_error) {
        // Keep the in-memory preference usable for this session.
      }
    },
  };
}

function readStoredOrder(storage) {
  const value = storage.get(ORDER_KEY, []);
  if (!Array.isArray(value)) return [];

  const result = [];
  const seen = new Set();
  for (const key of value) {
    if (typeof key !== 'string' || !key || seen.has(key)) continue;
    seen.add(key);
    result.push(key);
    if (result.length >= MAX_STORED_KEYS) break;
  }
  return result;
}

/**
 * The saved list is right-to-left and may contain keys that are not present
 * in this conversation/session. Put the known present keys into the base
 * slots they occupy; every other key keeps its fixed default slot. This is
 * also what makes the version slot stay at its default right edge until the
 * user explicitly saves an order that includes a different position for it.
 */
function applyPreference(baseRTLKeys, storedOrder) {
  const position = new Map();
  baseRTLKeys.forEach((key, index) => position.set(key, index));

  const known = [];
  const seen = new Set();
  for (const key of storedOrder) {
    if (position.has(key) && !seen.has(key)) {
      seen.add(key);
      known.push(key);
    }
  }
  if (known.length === 0) return baseRTLKeys.slice();

  const knownPositions = known
    .map((key) => position.get(key))
    .sort((a, b) => a - b);

  const result = baseRTLKeys.slice();
  known.forEach((key, index) => {
    result[knownPositions[index]] = key;
  });
  return result;
}

/**
 * Save a new present-item order without dropping preferences for items that
 * belong to another session. Absent keys keep their stored positions; present
 * items replace the present entries in stored order.
 */
function mergePresentOrder(storedOrder, presentOrder) {
  const presentSet = new Set(presentOrder);
  const used = new Set();
  const result = [];

  for (const key of storedOrder) {
    if (!presentSet.has(key)) {
      result.push(key);
      continue;
    }
    if (used.has(key)) continue;

    let replacement = null;
    for (const candidate of presentOrder) {
      if (!used.has(candidate)) {
        replacement = candidate;
        break;
      }
    }
    if (!replacement) continue;
    used.add(replacement);
    result.push(replacement);
  }

  for (const key of presentOrder) {
    if (!used.has(key)) {
      used.add(key);
      result.push(key);
    }
  }
  return result;
}

/**
 * Apply saved preferences only among movable (non-native) identified items,
 * then append the native group in fixed host order at the right end. Native
 * keys in the stored preference are kept in storage but ignored here, so an
 * old custom order cannot lock the native rows in place.
 */
function layoutFor(identified, storedOrder) {
  const { children, nativeItems, items, byElement } = identified;
  const nativeElements = nativeItems.map((item) => item.el);
  const nativeSet = new Set(nativeElements);

  // byElement locates each identified item's default slot; byKey resolves a
  // saved string key back to its item. They are deliberately separate.
  const byKey = new Map();
  for (const item of items) byKey.set(item.key, item);

  const movable = children.filter((element) => !nativeSet.has(element));
  const movableTarget = movable.slice();
  const slots = [];
  const slotItemsLTR = [];
  movable.forEach((element, index) => {
    const item = byElement.get(element);
    if (item) {
      slots.push(index);
      slotItemsLTR.push(item);
    }
  });

  const baseRTLKeys = slotItemsLTR
    .slice()
    .reverse()
    .map((item) => item.key);
  const displayRTLKeys = applyPreference(baseRTLKeys, storedOrder);
  // The saved/displayed order is right-to-left; DOM slots are left-to-right.
  const desiredLTR = displayRTLKeys
    .slice()
    .reverse()
    .map((key) => byKey.get(key).el);

  slots.forEach((slotIndex, index) => {
    movableTarget[slotIndex] = desiredLTR[index];
  });

  // Native items always form the rightmost group, in host default order.
  const target = movableTarget.concat(nativeElements);

  // Settings top-to-bottom equals status-bar right-to-left. Fixed native rows
  // therefore come first and are never swap targets.
  const settingsRTLKeys = nativeItems
    .slice()
    .reverse()
    .map((item) => item.key)
    .concat(displayRTLKeys);

  return { target, displayRTLKeys: settingsRTLKeys, byKey, items };
}

function snapshotFor(layout, storedOrder) {
  const items = layout.displayRTLKeys.map((key) => {
    const item = layout.byKey.get(key);
    return Object.freeze({
      key,
      label: item.label,
      kind: item.kind,
      source: item.source,
    });
  });

  let missing = 0;
  for (const key of storedOrder) {
    if (!layout.byKey.has(key)) missing += 1;
  }

  return Object.freeze({
    items: Object.freeze(items),
    customized: storedOrder.length > 0,
    missing,
  });
}

function installStyle() {
  if (document.getElementById(STYLE_ID)) return;

  const root = document.head || document.documentElement;
  if (!root) return;

  const style = document.createElement('style');
  style.id = STYLE_ID;
  // Explicit order values for every direct child reproduce the complete
  // target sequence, including unidentified items in their default slots.
  // The multi-line variant is scoped to the same stylesheet: the single-line
  // rule opts out as soon as the container is marked, so only one of the two
  // `order` rules can apply at a time. Heights are derived from the host line
  // height/gap and the dedicated `--ctx-status-lines` count so 2–4 lines all
  // use the same geometry.
  style.textContent = [
    `${CONTAINER_SELECTOR}:not([${MULTI_LINE_ATTR}]) > * {`,
    `  order: var(${ORDER_PROP}, 0) !important;`,
    '}',
    `:root[data-shell='portal'] [data-slot='portal-status-bar-items'][${MULTI_LINE_ATTR}] {`,
    '  flex-flow: row-reverse wrap-reverse;',
    '  justify-content: flex-start;',
    '  align-content: flex-start;',
    `  height: calc(var(--portal-status-bar-height) * var(${LINES_PROP}) + var(--portal-status-bar-gap) * (var(${LINES_PROP}) - 1)) !important;`,
    '}',
    `:root[data-shell='portal'] [data-slot='portal-status-bar-items'][${MULTI_LINE_ATTR}] > * {`,
    `  order: calc(-1 * var(${ORDER_PROP}, 0)) !important;`,
    '  box-sizing: border-box;',
    '  height: var(--portal-status-bar-height) !important;',
    '}',
    `:root[data-shell='portal'] [data-slot='portal-status-bar'][data-open][${MULTI_LINE_ATTR}] {`,
    '  align-items: flex-end;',
    `  height: calc(var(--portal-status-bar-height) * var(${LINES_PROP}) + var(--portal-status-bar-gap) * (var(${LINES_PROP}) - 1)) !important;`,
    '}',
    `:root[data-shell='portal'][${MULTI_LINE_ATTR}] {`,
    '  --portal-workspace-inset-bottom: calc(',
    '    var(--portal-status-bar-open-inset) +',
    `    (var(--portal-status-bar-height) + var(--portal-status-bar-gap)) * (var(${LINES_PROP}) - 1)`,
    '  ) !important;',
    '}',
  ].join('\n');
  root.appendChild(style);
}

function isFixedItem(item) {
  return (
    item.kind === 'native' ||
    item.kind === 'context' ||
    item.kind === 'version'
  );
}

const KIND_LABELS = {
  context: '原生上下文',
  version: '版本',
  native: '原生固定',
  icon: '图标',
};

const SOURCE_LABELS = {
  native: '原生',
  'data-testid': 'data-testid',
  'data-slot': 'data-slot',
  'aria-label': 'aria-label',
  known: '固定标记',
};

function Settings() {
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot
  );
  const [status, setStatus] = useState('');

  const pageStyle = {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    color: 'inherit',
    font: 'inherit',
    padding: '4px 0',
  };
  const headerStyle = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
  };
  const titleStyle = {
    margin: 0,
    fontSize: '1em',
    fontWeight: 600,
    color: 'inherit',
  };
  const descriptionStyle = {
    margin: 0,
    fontSize: '0.9em',
    lineHeight: 1.5,
    opacity: 0.78,
    color: 'inherit',
  };
  const listStyle = {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    margin: 0,
    padding: 0,
    listStyle: 'none',
  };
  const rowStyle = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    padding: '8px 10px',
    border: '1px solid rgba(127, 127, 127, 0.3)',
    borderRadius: '8px',
    color: 'inherit',
    font: 'inherit',
  };
  const labelWrapStyle = {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    minWidth: 0,
  };
  const labelStyle = {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  };
  const badgeStyle = {
    flex: '0 0 auto',
    padding: '1px 6px',
    border: '1px solid rgba(127, 127, 127, 0.35)',
    borderRadius: '999px',
    fontSize: '0.78em',
    opacity: 0.8,
    whiteSpace: 'nowrap',
  };
  const actionsStyle = {
    display: 'flex',
    flex: '0 0 auto',
    gap: '4px',
  };
  const baseButtonStyle = {
    font: 'inherit',
    color: 'inherit',
    background: 'transparent',
    border: '1px solid rgba(127, 127, 127, 0.45)',
    borderRadius: '6px',
    padding: '3px 8px',
    lineHeight: 1.4,
    cursor: 'pointer',
  };

  function handleMove(key, delta) {
    if (!runtime) return;
    if (runtime.move(key, delta)) setStatus('');
  }

  function handleReset() {
    if (!runtime) return;
    runtime.reset();
    setStatus('已恢复默认布局');
  }

  function hasMoveTarget(index, delta) {
    const items = snapshot.items;
    if (isFixedItem(items[index])) return false;

    const step = delta < 0 ? -1 : 1;
    for (let cursor = index + step; cursor >= 0 && cursor < items.length; cursor += step) {
      if (!isFixedItem(items[cursor])) return true;
    }
    return false;
  }

  const rows = snapshot.items.map((item, index) => {
    const upDisabled = !hasMoveTarget(index, -1);
    const downDisabled = !hasMoveTarget(index, 1);
    const sourceLabel = SOURCE_LABELS[item.source] || item.source;
    const moveTitle = isFixedItem(item)
      ? '（原生项固定在最右侧，不能移动）'
      : '';

    return jsxs(
      'li',
      {
        style: rowStyle,
        children: [
          jsxs(
            'div',
            {
              style: labelWrapStyle,
              children: [
                jsx('span', { style: labelStyle, children: item.label }),
                jsx('span', {
                  style: badgeStyle,
                  title: `识别来源：${sourceLabel}`,
                  children: KIND_LABELS[item.kind] || '项目',
                }),
              ],
            }
          ),
          jsxs(
            'div',
            {
              style: actionsStyle,
              children: [
                jsx('button', {
                  type: 'button',
                  style: {
                    ...baseButtonStyle,
                    opacity: upDisabled ? 0.35 : 1,
                    cursor: upDisabled ? 'default' : 'pointer',
                  },
                  disabled: upDisabled,
                  onClick: () => handleMove(item.key, -1),
                  'aria-label': `上移「${item.label}」，更靠右`,
                  title: `上移（更靠右）${moveTitle}`,
                  children: jsx('span', {
                    'aria-hidden': 'true',
                    children: '↑',
                  }),
                }),
                jsx('button', {
                  type: 'button',
                  style: {
                    ...baseButtonStyle,
                    opacity: downDisabled ? 0.35 : 1,
                    cursor: downDisabled ? 'default' : 'pointer',
                  },
                  disabled: downDisabled,
                  onClick: () => handleMove(item.key, 1),
                  'aria-label': `下移「${item.label}」，更靠左`,
                  title: `下移（更靠左）${moveTitle}`,
                  children: jsx('span', {
                    'aria-hidden': 'true',
                    children: '↓',
                  }),
                }),
              ],
            }
          ),
        ],
      },
      item.key
    );
  });

  return jsxs('section', {
    'aria-labelledby': 'ctx-status-order-title',
    style: pageStyle,
    children: [
      jsxs('div', {
        style: headerStyle,
        children: [
          jsx('h3', {
            id: 'ctx-status-order-title',
            style: titleStyle,
            children: '状态栏排序',
          }),
          jsx('button', {
            type: 'button',
            style: {
              ...baseButtonStyle,
              opacity: snapshot.customized ? 1 : 0.35,
              cursor: snapshot.customized ? 'pointer' : 'default',
            },
            disabled: !snapshot.customized,
            onClick: handleReset,
            children: '恢复默认布局',
          }),
        ],
      }),
      jsx('p', {
        id: 'ctx-status-order-desc',
        style: descriptionStyle,
        children:
          '列表从上到下对应状态栏从右到左。原生项固定在最右侧并按宿主默认顺序排列，不能上移或下移；其余项目在原生项左侧排序。',
      }),
      snapshot.items.length === 0
        ? jsx('p', {
            style: descriptionStyle,
            children: '当前未识别到可排序的状态栏项目。',
          })
        : jsx('ol', {
            style: listStyle,
            'aria-describedby': 'ctx-status-order-desc',
            children: rows,
          }),
      snapshot.missing > 0
        ? jsx('p', {
            style: descriptionStyle,
            children: `已保留 ${snapshot.missing} 条当前会话未显示的项目偏好。`,
          })
        : null,
      jsx('p', {
        role: 'status',
        'aria-live': 'polite',
        style: descriptionStyle,
        children: status,
      }),
      jsx('p', {
        style: descriptionStyle,
        children:
          '识别范围：可可靠唯一识别的原生状态栏项目，以及带有固定标识（稳定属性、静态标签或固定结构）的顶层状态栏项目。相同标识出现多次或无法唯一确认的项目保持默认位置。',
      }),
    ],
  });
}

function setup(ctx = {}) {
  if (typeof document === 'undefined') {
    const noop = () => {};
    if (ctx && typeof ctx.onDispose === 'function') ctx.onDispose(noop);
    return noop;
  }

  if (activeDispose) activeDispose();

  const storage = createStorage(ctx);
  let storedOrder = readStoredOrder(storage);

  let disposed = false;
  let timer = null;
  let barObserver = null;
  let parentObserver = null;
  let rootObserver = null;
  let findObserver = null;
  let sizeObserver = null;
  let observedContainer = null;
  let observedParent = null;
  let sizeContainer = null;
  let sizeOuter = null;
  let resizeHandler = null;

  let markedMeter = null;
  const markedVersions = new Set();
  const touched = new Set();
  const multiLineMarked = new Set();

  function clearMarks() {
    if (markedMeter) {
      markedMeter.removeAttribute(METER_ATTR);
      markedMeter = null;
    }
    for (const version of markedVersions) {
      version.removeAttribute(VERSION_ATTR);
    }
    markedVersions.clear();
  }

  function applyMarks(identified) {
    const { meter, versions } = identified;
    const versionSet = new Set(versions);

    if (markedMeter && markedMeter !== meter) {
      markedMeter.removeAttribute(METER_ATTR);
    }
    for (const version of Array.from(markedVersions)) {
      if (!versionSet.has(version)) version.removeAttribute(VERSION_ATTR);
    }

    if (meter) meter.setAttribute(METER_ATTR, '');
    for (const version of versions) version.setAttribute(VERSION_ATTR, '');

    markedMeter = meter;
    markedVersions.clear();
    for (const version of versions) markedVersions.add(version);
  }

  function clearOrder() {
    for (const element of Array.from(touched)) {
      element.style.removeProperty(ORDER_PROP);
      if (!element.getAttribute('style')) element.removeAttribute('style');
    }
    touched.clear();

    const style = document.getElementById(STYLE_ID);
    if (style) style.remove();
  }

  function applyOrder(container, target) {
    const current = Array.from(container.children);
    const currentSet = new Set(current);
    const ordered = [];

    for (const element of target) {
      if (currentSet.has(element) && !ordered.includes(element)) {
        ordered.push(element);
      }
    }
    for (const element of current) {
      if (!ordered.includes(element)) ordered.push(element);
    }

    for (const element of Array.from(touched)) {
      if (!ordered.includes(element)) {
        element.style.removeProperty(ORDER_PROP);
        if (!element.getAttribute('style')) element.removeAttribute('style');
        touched.delete(element);
      }
    }

    ordered.forEach((element, index) => {
      if (element.style.getPropertyValue(ORDER_PROP) !== String(index)) {
        element.style.setProperty(ORDER_PROP, String(index));
      }
      touched.add(element);
    });
  }

  function attachFinder() {
    if (findObserver || typeof MutationObserver !== 'function') return;
    const target = document.body || document.documentElement;
    if (!target) return;

    // Only used while the status bar is absent. It discovers the bar and is
    // disconnected as soon as the scoped bar observer can take over.
    findObserver = new MutationObserver(() => schedule());
    findObserver.observe(target, { childList: true, subtree: true });
  }

  function detachFinder() {
    if (findObserver) {
      findObserver.disconnect();
      findObserver = null;
    }
  }

  function detachBarObservers() {
    if (barObserver) {
      barObserver.disconnect();
      barObserver = null;
    }
    if (parentObserver) {
      parentObserver.disconnect();
      parentObserver = null;
    }
    if (rootObserver) {
      rootObserver.disconnect();
      rootObserver = null;
    }
    observedContainer = null;
    observedParent = null;
  }

  function attachBarObservers(container) {
    const parent = container.parentElement;
    if (
      observedContainer === container &&
      observedParent === parent &&
      barObserver
    ) {
      return;
    }

    detachBarObservers();
    observedContainer = container;
    observedParent = parent;

    if (typeof MutationObserver !== 'function') return;
    const onChange = () => schedule();

    // The settings page lives elsewhere in the tree, so its own updates do
    // not trigger status-bar scans or settings re-render loops.
    barObserver = new MutationObserver(onChange);
    barObserver.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'data-slot',
        'data-testid',
        'aria-label',
        'data-shell',
        'title',
        'class',
      ],
    });

    if (parent) {
      parentObserver = new MutationObserver(onChange);
      // The collapse toggle changes `data-open` on the bar frame without
      // touching the item container, so observe it to drop two-line state.
      parentObserver.observe(parent, {
        childList: true,
        attributes: true,
        attributeFilter: ['data-open'],
      });
    }
    if (document.documentElement) {
      rootObserver = new MutationObserver(onChange);
      rootObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-shell'],
      });
    }
  }

  function detachSizeObserver() {
    if (sizeObserver) {
      sizeObserver.disconnect();
      sizeObserver = null;
    }
    sizeContainer = null;
    sizeOuter = null;
  }

  function attachWindowResize() {
    if (resizeHandler || typeof window === 'undefined') return;
    // The frame's max-width follows the viewport even when the shrink-wrapped
    // two-line frame itself does not change size, so a resize must re-evaluate.
    resizeHandler = () => schedule();
    window.addEventListener('resize', resizeHandler);
  }

  function detachWindowResize() {
    if (!resizeHandler) return;
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', resizeHandler);
    }
    resizeHandler = null;
  }

  function attachSizeObserver(container, outer) {
    if (typeof ResizeObserver !== 'function') return;
    if (sizeObserver && sizeContainer === container && sizeOuter === outer) {
      return;
    }

    detachSizeObserver();
    sizeContainer = container;
    sizeOuter = outer;

    const widths = new Map();
    sizeObserver = new ResizeObserver((entries) => {
      let widthChanged = false;
      for (const entry of entries) {
        const width = entry.contentRect.width;
        const previous = widths.get(entry.target);
        if (previous === undefined) {
          widths.set(entry.target, width);
          continue;
        }
        // Height changes are expected effects of this plugin's own two-line
        // layout; only a width change can alter the line decision or refire.
        if (Math.abs(previous - width) > 0.5) {
          widths.set(entry.target, width);
          widthChanged = true;
        }
      }
      if (widthChanged) schedule();
    });
    sizeObserver.observe(container);
    if (outer && outer !== container) sizeObserver.observe(outer);
  }

  function setMultiLineMark(container, outer, lines) {
    // Only 2–4 lines use the multi-line shell. One line and an overflow past
    // four lines keep the native single-line layout untouched.
    const enabled = lines >= 2 && lines <= 4;
    if (!enabled) {
      for (const element of Array.from(multiLineMarked)) {
        element.removeAttribute(MULTI_LINE_ATTR);
      }
      multiLineMarked.clear();
      if (document.documentElement) {
        document.documentElement.style.removeProperty(LINES_PROP);
      }
      return;
    }

    const targets = [container, outer, document.documentElement].filter(
      (element) => !!element
    );
    for (const element of Array.from(multiLineMarked)) {
      if (!targets.includes(element)) {
        element.removeAttribute(MULTI_LINE_ATTR);
        multiLineMarked.delete(element);
      }
    }
    for (const element of targets) {
      if (!element.hasAttribute(MULTI_LINE_ATTR)) {
        element.setAttribute(MULTI_LINE_ATTR, '');
      }
      multiLineMarked.add(element);
    }
    if (document.documentElement) {
      document.documentElement.style.setProperty(LINES_PROP, String(lines));
    }
  }

  function schedule() {
    if (disposed || timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      scan();
    }, 16);
  }

  function scan() {
    if (disposed) return;

    const container = document.querySelector(CONTAINER_SELECTOR);
    if (!container) {
      clearMarks();
      detachSizeObserver();
      setMultiLineMark(null, null, 1);
      clearOrder();
      detachBarObservers();
      attachFinder();
      publishSnapshot(emptySnapshotFor(storedOrder));
      return;
    }

    detachFinder();
    attachBarObservers(container);

    const identified = identifyBar(container);
    const layout = layoutFor(identified, storedOrder);

    applyMarks(identified);

    // Multi-line layout is only considered for an open bar; a collapsed bar
    // keeps its untouched native presentation.
    const outer =
      container.closest("[data-slot='portal-status-bar'][data-open]") || null;
    attachSizeObserver(container, outer);

    if (identified.items.length > 0) {
      installStyle();
      applyOrder(container, layout.target);
      const lines = outer
        ? stripLineCount(container, outer, layout.target.slice().reverse())
        : 1;
      setMultiLineMark(container, outer, lines);
    } else {
      clearOrder();
      setMultiLineMark(container, outer, 1);
    }

    publishSnapshot(snapshotFor(layout, storedOrder));
  }

  function writeStoredOrder() {
    storage.set(ORDER_KEY, storedOrder.slice());
  }

  function move(key, delta) {
    if (disposed) return false;

    // Re-scan first so a stale settings snapshot cannot move a removed item.
    scan();
    const snapshot = store.getSnapshot();
    const items = snapshot.items;
    const from = items.findIndex((item) => item.key === key);
    if (from < 0) return false;

    // Native rows are fixed; they are never movable and never swap targets.
    if (isFixedItem(items[from])) return false;

    let to = -1;
    const step = delta < 0 ? -1 : 1;
    for (let index = from + step; index >= 0 && index < items.length; index += step) {
      if (!isFixedItem(items[index])) {
        to = index;
        break;
      }
    }
    if (to < 0) return false;

    const next = items.map((item) => item.key);
    const swap = next[from];
    next[from] = next[to];
    next[to] = swap;

    storedOrder = mergePresentOrder(storedOrder, next);
    writeStoredOrder();
    scan();
    return true;
  }

  function reset() {
    if (disposed) return;
    storedOrder = [];
    writeStoredOrder();
    scan();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;

    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }

    detachBarObservers();
    detachFinder();
    detachSizeObserver();
    detachWindowResize();
    clearMarks();
    setMultiLineMark(null, null, 1);
    clearOrder();

    if (runtime === api) runtime = null;
    publishSnapshot(EMPTY_SNAPSHOT);

    if (activeDispose === dispose) activeDispose = null;
  }

  const api = { move, reset };

  if (ctx && typeof ctx.registerSettingsPage === 'function') {
    try {
      ctx.registerSettingsPage({
        id: 'layout',
        title: '状态栏排序',
        render: () => jsx(Settings, {}),
      });
    } catch (_error) {
      // The status-bar feature must keep working if the host rejects the page.
    }
  }

  runtime = api;
  activeDispose = dispose;
  attachWindowResize();

  if (ctx && typeof ctx.onDispose === 'function') {
    ctx.onDispose(dispose);
  }

  scan();
  return dispose;
}

export default {
  id: 'context-meter-right',
  name: 'Context Meter Right',
  register: setup,
};
