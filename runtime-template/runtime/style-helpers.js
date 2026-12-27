// Pure helpers for common map styling patterns. The runtime wraps these with
// ctx.style() so field validation and MapImageLayer refresh still apply.

export const DEFAULT_CATEGORICAL_PALETTE = [
  '#355c7d',
  '#c06c84',
  '#6c5b7b',
  '#f67280',
  '#2a9d8f',
  '#e9c46a',
  '#8ab17d',
  '#d97706',
  '#5b7db1',
  '#9c6644',
  '#6d597a',
  '#4d908e',
];

const HEX_COLOR = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_COLOR =
  /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)$/i;

function clampAlpha(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`无效的颜色透明度：${value}`);
  return Math.min(1, Math.max(0, n > 1 && n <= 255 ? n / 255 : n));
}

// Accepts [r,g,b,a] (alpha 0-1, or legacy 0-255), #rgb/#rgba/#rrggbb/#rrggbbaa,
// and rgb()/rgba(). `fallbackAlpha` only applies when the input has no alpha.
export function parseColor(value, fallbackAlpha) {
  if (Array.isArray(value)) {
    if (value.length < 3 || value.length > 4) {
      throw new Error(`颜色数组必须是 [r,g,b] 或 [r,g,b,a]：${JSON.stringify(value)}`);
    }
    const rgb = value.slice(0, 3).map((part) => Number(part));
    if (rgb.some((part) => !Number.isFinite(part) || part < 0 || part > 255)) {
      throw new Error(`无效的 RGB 颜色：${JSON.stringify(value)}`);
    }
    const alpha =
      value.length === 4
        ? clampAlpha(value[3])
        : fallbackAlpha === undefined
          ? 1
          : clampAlpha(fallbackAlpha);
    return [...rgb.map((part) => Math.round(part)), alpha];
  }
  if (typeof value === 'string') {
    const text = value.trim();
    const hex = text.match(HEX_COLOR);
    if (hex) {
      const raw = hex[1];
      const parts =
        raw.length <= 4
          ? raw
              .split('')
              .map((part) => parseInt(part + part, 16))
          : raw.match(/.{2}/g).map((part) => parseInt(part, 16));
      const alpha =
        parts.length === 4
          ? clampAlpha(parts[3] / 255)
          : fallbackAlpha === undefined
            ? 1
            : clampAlpha(fallbackAlpha);
      return [parts[0], parts[1], parts[2], alpha];
    }
    const rgb = text.match(RGB_COLOR);
    if (rgb) {
      const channels = rgb.slice(1, 4).map((part) => Number(part));
      if (channels.some((part) => !Number.isFinite(part) || part < 0 || part > 255)) {
        throw new Error(`无效的 RGB 颜色：${value}`);
      }
      const alpha =
        rgb[4] !== undefined
          ? clampAlpha(rgb[4])
          : fallbackAlpha === undefined
            ? 1
            : clampAlpha(fallbackAlpha);
      return [...channels.map((part) => Math.round(part)), alpha];
    }
  }
  throw new Error(`无效的颜色值：${JSON.stringify(value)}（支持 [r,g,b,a]、#hex 或 rgb()）`);
}

export function cssColor(value, fallbackAlpha) {
  const [r, g, b, a] = parseColor(value, fallbackAlpha);
  return `rgba(${r}, ${g}, ${b}, ${Math.round(a * 1000) / 1000})`;
}

export function normalizeGeometry(value) {
  const text = String(value || '').toLowerCase();
  if (text.includes('point')) return 'point';
  if (text.includes('polyline') || text.includes('line')) return 'line';
  if (
    text.includes('polygon') ||
    text.includes('envelope') ||
    text.includes('multipatch') ||
    text.includes('mesh')
  ) {
    return 'polygon';
  }
  return '';
}

export function geometryTypeOf(target) {
  return (
    target?.geometryType ||
    target?.source?.dataSource?.geometryType ||
    target?.source?.layer?.geometryType ||
    ''
  );
}

function defaultOpacity(geometry) {
  if (geometry === 'polygon') return 0.42;
  if (geometry === 'point') return 0.95;
  return 1;
}

function defaultOutlineColor(geometry, color) {
  if (geometry === 'point') return [255, 255, 255, 1];
  return [color[0], color[1], color[2], 1];
}

export function buildSymbol(options = {}) {
  if (options.symbol) return options.symbol;
  const geometry = normalizeGeometry(options.geometryType) || 'polygon';
  const color = parseColor(
    options.color ?? '#9aa4b2',
    options.opacity === undefined ? defaultOpacity(geometry) : options.opacity
  );
  if (geometry === 'line') {
    return {
      type: 'simple-line',
      color,
      width: Number(options.lineWidth ?? options.width ?? 2.2),
    };
  }
  const outlineColor = options.outlineColor
    ? parseColor(options.outlineColor, 1)
    : defaultOutlineColor(geometry, color);
  const outlineWidth = Number(
    options.outlineWidth ?? (geometry === 'point' ? 1 : 1.2)
  );
  if (geometry === 'point') {
    return {
      type: 'simple-marker',
      color,
      size: Number(options.size ?? 9),
      outline: {
        type: 'simple-line',
        color: outlineColor,
        width: outlineWidth,
      },
    };
  }
  return {
    type: 'simple-fill',
    color,
    outline: {
      type: 'simple-line',
      color: outlineColor,
      width: outlineWidth,
    },
  };
}

function arcadeString(value) {
  const text = String(value);
  if (!text.includes("'")) return `'${text}'`;
  if (!text.includes('"')) return `"${text}"`;
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function defaultPlacement(geometry) {
  if (geometry === 'point') return 'above-center';
  if (geometry === 'line') return 'center-along';
  return 'always-horizontal';
}

export function buildLabelingInfo(options = {}) {
  if (!options || typeof options !== 'object') {
    throw new Error('标注参数必须是对象');
  }
  const geometry = normalizeGeometry(options.geometryType);
  const field = String(options.field || '').trim();
  let expression = String(options.expression || '').trim();
  if (!expression) {
    if (!field) throw new Error('labelBy 需要 field 或 expression');
    expression = `$feature.${field}`;
  }
  const format = options.format && typeof options.format === 'object' ? options.format : null;
  if (format?.prefix) {
    expression = `${arcadeString(format.prefix)} + ${expression}`;
  }
  if (format?.suffix) {
    expression = `${expression} + ${arcadeString(format.suffix)}`;
  }
  if (options.symbol) {
    return {
      labelExpressionInfo: { expression },
      labelPlacement: options.placement || defaultPlacement(geometry),
      symbol: options.symbol,
    };
  }
  return {
    labelExpressionInfo: { expression },
    labelPlacement: options.placement || defaultPlacement(geometry),
    symbol: {
      type: 'text',
      color: parseColor(options.color ?? [42, 38, 34, 1], 1),
      haloColor: parseColor(options.haloColor ?? [255, 255, 255, 0.92], 1),
      haloSize: Number(options.haloSize ?? 1.4),
      font: {
        family: String(options.fontFamily || 'sans-serif'),
        size: Number(options.size ?? 13),
        weight: String(options.fontWeight || 'normal'),
      },
    },
  };
}

function labelPatchFor(options, field) {
  if (!options.label) return null;
  const labelOptions = options.label === true ? {} : options.label;
  return [
    buildLabelingInfo({
      geometryType: options.geometryType,
      field,
      ...labelOptions,
    }),
  ];
}

function optionsPalette(options) {
  return Array.isArray(options.palette) && options.palette.length
    ? options.palette
    : DEFAULT_CATEGORICAL_PALETTE;
}

export function buildCategoricalPatch(options = {}) {
  if (!options || typeof options !== 'object') {
    throw new Error('分类样式参数必须是对象');
  }
  const field = String(options.field || '').trim();
  if (!field) throw new Error('styleCategorical 需要 field');
  const raw = options.categories ?? options.values;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('styleCategorical 需要非空 categories 或 values 数组');
  }
  const palette = optionsPalette(options);
  const colors = Array.isArray(options.colors) ? options.colors : [];
  const labels = options.labels;
  const uniqueValueInfos = raw.map((entry, index) => {
    const objectEntry =
      entry && typeof entry === 'object' && !Array.isArray(entry) ? entry : null;
    const value = objectEntry ? objectEntry.value : entry;
    if (value === undefined || value === null) {
      throw new Error(`第 ${index + 1} 个分类缺少 value`);
    }
    let label;
    if (objectEntry?.label !== undefined) label = objectEntry.label;
    else if (Array.isArray(labels)) label = labels[index];
    else if (labels && typeof labels === 'object' && String(value) in labels) {
      label = labels[String(value)];
    }
    if (label === undefined || label === null) label = String(value);
    const color =
      objectEntry?.color ??
      colors[index] ??
      palette[index % palette.length];
    const symbol =
      objectEntry?.symbol ??
      buildSymbol({
        geometryType: options.geometryType,
        color,
        opacity: options.opacity,
        outlineColor: options.outlineColor,
        outlineWidth: options.outlineWidth,
        lineWidth: options.lineWidth,
        width: options.width,
        size: options.size,
      });
    return {
      value,
      label: String(label),
      symbol,
    };
  });
  const patch = {
    renderer: {
      type: 'unique-value',
      field,
      uniqueValueInfos,
      defaultLabel: String(options.defaultLabel ?? '其他'),
      defaultSymbol:
        options.defaultSymbol ??
        buildSymbol({
          geometryType: options.geometryType,
          color: options.defaultColor ?? '#aab2bd',
          opacity: options.opacity,
          outlineColor: options.outlineColor,
          outlineWidth: options.outlineWidth,
        }),
    },
  };
  const labelingInfo = labelPatchFor(options, field);
  if (labelingInfo) patch.labelingInfo = labelingInfo;
  return patch;
}

export function buildChoroplethPatch(options = {}) {
  if (!options || typeof options !== 'object') {
    throw new Error('分级样式参数必须是对象');
  }
  const field = String(options.field || '').trim();
  if (!field) throw new Error('styleChoropleth 需要 field');
  const breaks = options.breaks;
  if (!Array.isArray(breaks) || breaks.length === 0) {
    throw new Error('styleChoropleth 需要非空 breaks 数组');
  }
  const palette = optionsPalette(options);
  const colors = Array.isArray(options.colors) ? options.colors : [];
  const classBreakInfos = breaks.map((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`第 ${index + 1} 个分级必须是 { min, max, color?, label? }`);
    }
    const min = Number(entry.min ?? entry.minValue);
    const max = Number(entry.max ?? entry.maxValue);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
      throw new Error(`第 ${index + 1} 个分级的 min/max 无效`);
    }
    const color =
      entry.color ??
      colors[index] ??
      palette[index % palette.length];
    const symbol =
      entry.symbol ??
      buildSymbol({
        geometryType: options.geometryType,
        color,
        opacity: options.opacity,
        outlineColor: options.outlineColor,
        outlineWidth: options.outlineWidth,
        lineWidth: options.lineWidth,
        width: options.width,
        size: options.size,
      });
    return {
      minValue: min,
      maxValue: max,
      label: String(entry.label ?? `${min} – ${max}`),
      symbol,
    };
  });
  const patch = {
    renderer: {
      type: 'class-breaks',
      field,
      classBreakInfos,
      defaultLabel: String(options.defaultLabel ?? '其他'),
      defaultSymbol:
        options.defaultSymbol ??
        buildSymbol({
          geometryType: options.geometryType,
          color: options.defaultColor ?? '#aab2bd',
          opacity: options.opacity,
          outlineColor: options.outlineColor,
          outlineWidth: options.outlineWidth,
        }),
    },
  };
  const labelingInfo = labelPatchFor(options, field);
  if (labelingInfo) patch.labelingInfo = labelingInfo;
  return patch;
}

export function overlayPositionStyle(position) {
  switch (String(position || 'top-left').toLowerCase()) {
    case 'top-center':
      return 'top:16px;left:50%;transform:translateX(-50%);';
    case 'top-right':
      return 'top:16px;right:16px;';
    case 'bottom-left':
      return 'bottom:16px;left:16px;';
    case 'bottom-center':
      return 'bottom:16px;left:50%;transform:translateX(-50%);';
    case 'bottom-right':
      return 'bottom:16px;right:16px;';
    case 'center':
      return 'top:50%;left:50%;transform:translate(-50%,-50%);';
    case 'top-left':
    default:
      return 'top:16px;left:16px;';
  }
}
