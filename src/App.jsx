import { useState, useMemo, useCallback, useEffect } from 'react';

const FONT_LINK = `@import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700;800&family=Inter:wght@400;500;600;700&display=swap');`;

const STORAGE_KEY = 'tradeos_confluence_state';
const TIME_KEY = 'tradeos_confluence_last_saved';

// ── DEFAULT SHAPE ─────────────────────────────────────────────────────────────
const mkTimeframes = () => [
  { id: 'tf1m', label: '1M', color: '#A78BFA' },
  { id: 'tf5m', label: '5M', color: '#00D4FF' },
  { id: 'tf15m', label: '15M', color: '#00FF88' },
  { id: 'tf45m', label: '45M', color: '#FFB800' },
  { id: 'tf1h', label: '1H', color: '#FF7A45' },
  { id: 'tf1d', label: '1D', color: '#FF3B5C' },
];
const mkRows = () => [
  { id: 'r_ms', label: 'Overall Market Structure', baseWeight: 5 },
  { id: 'r_rci', label: 'RCI Alignment', baseWeight: 4 },
  { id: 'r_vwap', label: 'VWAP Positioning', baseWeight: 4 },
  { id: 'r_ema', label: '5 EMA Trigger', baseWeight: 3 },
  { id: 'r_fib', label: 'Fibonacci Confluence Level', baseWeight: 3 },
  { id: 'r_sr', label: 'Key S/R Interaction', baseWeight: 4 },
  { id: 'r_cs', label: 'Candlestick Confirmation', baseWeight: 2 },
  { id: 'r_pa', label: 'CHoCH / BOS Price Action', baseWeight: 4 },
  { id: 'r_pvt', label: 'Floor Pivot Proximity', baseWeight: 2 },
  { id: 'r_oi', label: 'Option Chain Bias (PCR / OI)', baseWeight: 3 },
];

// ── INSTRUMENT COLOURS ────────────────────────────────────────────────────────
const INST_PALETTE = [
  '#00D4FF',
  '#A78BFA',
  '#FFB800',
  '#00FF88',
  '#FF7A45',
  '#F472B6',
  '#6366F1',
  '#FB923C',
];

function mkInstrument(name, color, id) {
  return {
    id: id || 'inst_' + Date.now() + Math.random().toString(36).slice(2),
    name,
    color,
    timeframes: mkTimeframes(),
    rows: mkRows(),
    cells: {},
    weightOverrides: {},
  };
}

const DEFAULT_INSTRUMENTS = [
  mkInstrument('NIFTY', INST_PALETTE[0], 'inst_nifty'),
  mkInstrument('BANKNIFTY', INST_PALETTE[1], 'inst_bnf'),
];

// ── HELPERS ───────────────────────────────────────────────────────────────────
const CYCLE = { unset: 'bull', bull: 'bear', bear: 'na', na: 'unset' };
function cellKey(rid, tid) {
  return `${rid}__${tid}`;
}

function calcScores(rows, timeframes, cells, weightOverrides) {
  const getW = (rid, tid) =>
    weightOverrides[cellKey(rid, tid)] ??
    rows.find((r) => r.id === rid)?.baseWeight ??
    1;
  const perTf = {};
  timeframes.forEach((tf) => {
    let bull = 0,
      bear = 0,
      naW = 0;
    rows.forEach((r) => {
      const w = getW(r.id, tf.id),
        v = cells[cellKey(r.id, tf.id)] || 'unset';
      if (v === 'bull') bull += w;
      else if (v === 'bear') bear += w;
      else if (v === 'na') naW += w;
    });
    const totalW = rows.reduce((s, r) => s + getW(r.id, tf.id), 0);
    const activeW = totalW - naW;
    const dominant =
      bull > bear
        ? 'BULL'
        : bear > bull
        ? 'BEAR'
        : bull + bear > 0
        ? 'NEUTRAL'
        : null;
    perTf[tf.id] = {
      bull,
      bear,
      naW,
      activeW,
      dominant,
      conf:
        activeW > 0 ? Math.round((Math.max(bull, bear) / activeW) * 100) : 0,
    };
  });
  let totalBull = 0,
    totalBear = 0,
    totalNa = 0,
    grandTotal = 0;
  rows.forEach((r) =>
    timeframes.forEach((tf) => {
      const w = getW(r.id, tf.id);
      grandTotal += w;
      const v = cells[cellKey(r.id, tf.id)] || 'unset';
      if (v === 'bull') totalBull += w;
      else if (v === 'bear') totalBear += w;
      else if (v === 'na') totalNa += w;
    })
  );
  const activeTotal = grandTotal - totalNa;
  const overallConf =
    activeTotal > 0
      ? Math.round((Math.max(totalBull, totalBear) / activeTotal) * 100)
      : 0;
  const overallBias =
    totalBull > totalBear
      ? 'BULLISH'
      : totalBear > totalBull
      ? 'BEARISH'
      : totalBull + totalBear > 0
      ? 'NEUTRAL'
      : null;
  return { perTf, overallConf, overallBias, totalBull, totalBear, activeTotal };
}

function cellStyle(state, weight, maxWeight) {
  if (state === 'unset')
    return { bg: '#0D0F14', border: '#1F2937', text: '#374151', label: '' };
  if (state === 'na')
    return {
      bg: '#111318',
      border: '#1F2937',
      text: '#4B5563',
      label: 'N/A',
      dashed: true,
    };
  const intensity = Math.min(1, 0.3 + (weight / maxWeight) * 0.7);
  if (state === 'bull') {
    const g = Math.min(255, Math.round(255 * intensity * 0.85 + 80));
    return {
      bg: `rgba(${Math.round(34 * intensity)},${g},${Math.round(
        85 * intensity
      )},${intensity})`,
      border: '#00FF8888',
      text: '#fff',
      label: 'B',
    };
  }
  const r2 = Math.min(255, Math.round(255 * intensity * 0.85 + 80));
  return {
    bg: `rgba(${r2},${Math.round(30 * (1 - intensity))},${Math.round(
      60 * (1 - intensity)
    )},${intensity})`,
    border: '#FF3B5C88',
    text: '#fff',
    label: 'S',
  };
}

function getTier(pct, bias) {
  if (!bias)
    return {
      label: 'NO DATA',
      sub: 'Fill the heatmap',
      color: '#4B5563',
      ring: '#1F2937',
      accent: '#111318',
    };
  if (pct >= 75)
    return {
      label: 'HIGH CONVICTION',
      sub: 'Full position authorized',
      color: '#00FF88',
      ring: '#00FF8844',
      accent: '#00FF8811',
    };
  if (pct >= 50)
    return {
      label: 'MODERATE',
      sub: 'Scalp · reduce size 50%',
      color: '#FFB800',
      ring: '#FFB80044',
      accent: '#FFB80011',
    };
  return {
    label: 'RISK ALERT',
    sub: 'Confluence too low — DO NOT TRADE',
    color: '#FF3B5C',
    ring: '#FF3B5C44',
    accent: '#FF3B5C11',
  };
}

// ── ARC GAUGE ─────────────────────────────────────────────────────────────────
function ArcGauge({ pct, color, size = 140 }) {
  const r = size * 0.4,
    cx = size / 2,
    cy = size / 2;
  const toRad = (d) => (d * Math.PI) / 180;
  const polar = (a, rad) => ({
    x: cx + rad * Math.cos(toRad(a)),
    y: cy + rad * Math.sin(toRad(a)),
  });
  const arc = (s, e, rad) => {
    const A = polar(s, rad),
      B = polar(e, rad);
    return `M ${A.x} ${A.y} A ${rad} ${rad} 0 ${e - s > 180 ? 1 : 0} 1 ${B.x} ${
      B.y
    }`;
  };
  const sa = -210,
    span = 240,
    ea = sa + (span * pct) / 100;
  const sw = size * 0.064;
  return (
    <svg width={size} height={size * 0.86} style={{ overflow: 'visible' }}>
      <path
        d={arc(sa, sa + span, r)}
        fill="none"
        stroke="#1F2937"
        strokeWidth={sw}
        strokeLinecap="round"
      />
      {pct > 0 && (
        <path
          d={arc(sa, ea, r)}
          fill="none"
          stroke={color}
          strokeWidth={sw}
          strokeLinecap="round"
          style={{ transition: 'all .4s cubic-bezier(.4,0,.2,1)' }}
        />
      )}
      {[0, 25, 50, 75, 100].map((v) => {
        const a = sa + (span * v) / 100,
          i = polar(a, r - sw * 1.4),
          o = polar(a, r - sw * 0.7);
        return (
          <line
            key={v}
            x1={i.x}
            y1={i.y}
            x2={o.x}
            y2={o.y}
            stroke="#374151"
            strokeWidth="1.5"
          />
        );
      })}
      <text
        x={cx}
        y={cy + size * 0.04}
        textAnchor="middle"
        fill={color}
        fontSize={size * 0.16}
        fontWeight="700"
        fontFamily="'JetBrains Mono',monospace"
        style={{ transition: 'fill .4s' }}
      >
        {pct}%
      </text>
      <text
        x={cx}
        y={cy + size * 0.14}
        textAnchor="middle"
        fill="#4B5563"
        fontSize={size * 0.058}
        fontFamily="'JetBrains Mono',monospace"
        letterSpacing="2"
      >
        CONFLUENCE
      </text>
    </svg>
  );
}

// ── SHARED UI ATOMS ───────────────────────────────────────────────────────────
const inputStyle = {
  width: '100%',
  background: '#0D0F14',
  border: '1px solid #1F2937',
  borderRadius: 6,
  color: '#F9FAFB',
  fontSize: 12,
  padding: '7px 10px',
  fontFamily: "'JetBrains Mono',monospace",
  outline: 'none',
};

function Modal({ title, onClose, children }) {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,.75)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 300,
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        style={{
          background: '#111318',
          border: '1px solid #1F2937',
          borderRadius: 12,
          padding: 24,
          minWidth: 320,
          maxWidth: 440,
          width: '90%',
          fontFamily: "'Inter',sans-serif",
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 18,
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 600, color: '#F9FAFB' }}>
            {title}
          </span>
          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: '#6B7280',
              cursor: 'pointer',
              fontSize: 18,
            }}
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div
        style={{
          fontSize: 10,
          color: '#6B7280',
          letterSpacing: 1,
          fontFamily: "'JetBrains Mono',monospace",
          marginBottom: 5,
        }}
      >
        {label}
      </div>
      {children}
    </div>
  );
}

function ModalActions({ onClose, onSave, saveLabel = 'Save' }) {
  return (
    <div
      style={{
        display: 'flex',
        gap: 8,
        marginTop: 16,
        justifyContent: 'flex-end',
      }}
    >
      <button
        onClick={onClose}
        style={{
          padding: '7px 14px',
          borderRadius: 6,
          border: '1px solid #1F2937',
          background: 'transparent',
          color: '#6B7280',
          cursor: 'pointer',
          fontSize: 11,
          fontFamily: "'JetBrains Mono',monospace",
        }}
      >
        Cancel
      </button>
      <button
        onClick={onSave}
        style={{
          padding: '7px 14px',
          borderRadius: 6,
          border: '1px solid #00D4FF44',
          background: '#00D4FF22',
          color: '#00D4FF',
          cursor: 'pointer',
          fontSize: 11,
          fontFamily: "'JetBrains Mono',monospace",
          fontWeight: 700,
        }}
      >
        {saveLabel}
      </button>
    </div>
  );
}

// ── WEIGHT POPOVER ────────────────────────────────────────────────────────────
function WeightPopover({
  rid,
  tid,
  rows,
  timeframes,
  baseWeight,
  override,
  onSave,
  onClose,
  anchorRect,
}) {
  const row = rows.find((r) => r.id === rid),
    tf = timeframes.find((t) => t.id === tid);
  const [val, setVal] = useState(override ?? baseWeight);
  const top = Math.min(
    (anchorRect?.bottom || 100) + 6,
    window.innerHeight - 170
  );
  const left = Math.min(anchorRect?.left || 0, window.innerWidth - 220);
  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 400 }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        style={{
          position: 'fixed',
          top,
          left,
          background: '#111318',
          border: '1px solid #374151',
          borderRadius: 10,
          padding: 14,
          width: 200,
          fontFamily: "'JetBrains Mono',monospace",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ fontSize: 10, color: '#6B7280', marginBottom: 4 }}>
          CELL WEIGHT OVERRIDE
        </div>
        <div
          style={{
            fontSize: 11,
            color: '#9CA3AF',
            marginBottom: 10,
            lineHeight: 1.4,
          }}
        >
          <span style={{ color: '#F9FAFB' }}>{row?.label}</span> ×{' '}
          <span style={{ color: tf?.color }}>{tf?.label}</span>
        </div>
        <div style={{ fontSize: 10, color: '#4B5563', marginBottom: 6 }}>
          Row base: {baseWeight}
        </div>
        <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
          {[1, 2, 3, 4, 5].map((w) => (
            <button
              key={w}
              onClick={() => setVal(w)}
              style={{
                width: 28,
                height: 28,
                borderRadius: 5,
                border: `1px solid ${val === w ? '#00D4FF' : '#374151'}`,
                background: val === w ? '#00D4FF22' : '#0D0F14',
                color: val === w ? '#00D4FF' : '#6B7280',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              {w}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            onClick={() => {
              onSave(null);
              onClose();
            }}
            style={{
              flex: 1,
              padding: '6px 0',
              borderRadius: 5,
              border: '1px solid #374151',
              background: 'transparent',
              color: '#6B7280',
              cursor: 'pointer',
              fontSize: 10,
            }}
          >
            Reset
          </button>
          <button
            onClick={() => {
              onSave(val);
              onClose();
            }}
            style={{
              flex: 1,
              padding: '6px 0',
              borderRadius: 5,
              border: '1px solid #00D4FF44',
              background: '#00D4FF22',
              color: '#00D4FF',
              cursor: 'pointer',
              fontSize: 10,
              fontWeight: 700,
            }}
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}

// ── TF MODAL ──────────────────────────────────────────────────────────────────
function TfModal({ onClose, onSave, initial }) {
  const [label, setLabel] = useState(initial?.label || '');
  const [color, setColor] = useState(initial?.color || '#00D4FF');
  return (
    <Modal
      title={initial ? 'Edit timeframe' : 'Add timeframe'}
      onClose={onClose}
    >
      <Field label="LABEL (e.g. 30M)">
        <input
          style={inputStyle}
          value={label}
          maxLength={4}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="30M"
          autoFocus
        />
      </Field>
      <Field label="COLOR">
        <div
          style={{
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            marginBottom: 8,
          }}
        >
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            style={{
              width: 44,
              height: 36,
              borderRadius: 6,
              border: '1px solid #1F2937',
              background: '#0D0F14',
              cursor: 'pointer',
              padding: 2,
            }}
          />
          <input
            style={{ ...inputStyle, flex: 1 }}
            value={color}
            onChange={(e) => setColor(e.target.value)}
          />
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            '#A78BFA',
            '#00D4FF',
            '#00FF88',
            '#FFB800',
            '#FF7A45',
            '#FF3B5C',
            '#6366F1',
            '#F472B6',
          ].map((c) => (
            <div
              key={c}
              onClick={() => setColor(c)}
              style={{
                width: 22,
                height: 22,
                borderRadius: 4,
                background: c,
                cursor: 'pointer',
                border:
                  color === c ? '2px solid #fff' : '2px solid transparent',
              }}
            />
          ))}
        </div>
      </Field>
      <ModalActions
        onClose={onClose}
        onSave={() => label.trim() && onSave(label.trim(), color)}
        saveLabel={initial ? 'Save' : 'Add'}
      />
    </Modal>
  );
}

// ── ROW MODAL ─────────────────────────────────────────────────────────────────
function RowModal({ onClose, onSave, initial }) {
  const [label, setLabel] = useState(initial?.label || '');
  const [weight, setWeight] = useState(initial?.baseWeight || 3);
  return (
    <Modal
      title={initial ? 'Edit check item' : 'Add check item'}
      onClose={onClose}
    >
      <Field label="CHECK ITEM LABEL">
        <input
          style={inputStyle}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="e.g. Volume Confirmation"
          autoFocus
        />
      </Field>
      <Field label="BASE WEIGHT (1–5)">
        <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
          {[1, 2, 3, 4, 5].map((w) => (
            <button
              key={w}
              onClick={() => setWeight(w)}
              style={{
                width: 36,
                height: 36,
                borderRadius: 6,
                border: `1px solid ${weight === w ? '#00D4FF' : '#1F2937'}`,
                background: weight === w ? '#00D4FF22' : '#0D0F14',
                color: weight === w ? '#00D4FF' : '#6B7280',
                cursor: 'pointer',
                fontSize: 13,
                fontWeight: 700,
                fontFamily: "'JetBrains Mono',monospace",
              }}
            >
              {w}
            </button>
          ))}
        </div>
        <div style={{ fontSize: 10, color: '#4B5563' }}>
          {
            [
              '',
              'Low · minor confirmation',
              'Medium-low',
              'Medium · supporting confluence',
              'Medium-high',
              'High · critical factor',
            ][weight]
          }
        </div>
      </Field>
      <ModalActions
        onClose={onClose}
        onSave={() => label.trim() && onSave(label.trim(), weight)}
        saveLabel={initial ? 'Save' : 'Add'}
      />
    </Modal>
  );
}

// ── INSTRUMENT MODAL ──────────────────────────────────────────────────────────
function InstrumentModal({ onClose, onSave, initial, usedColors }) {
  const [name, setName] = useState(initial?.name || '');
  const [color, setColor] = useState(
    initial?.color ||
      INST_PALETTE.find((c) => !usedColors.includes(c)) ||
      '#00D4FF'
  );
  return (
    <Modal
      title={initial ? 'Edit instrument' : 'Add instrument'}
      onClose={onClose}
    >
      <Field label="INSTRUMENT NAME (e.g. BANKNIFTY)">
        <input
          style={inputStyle}
          value={name}
          onChange={(e) => setName(e.target.value.toUpperCase())}
          placeholder="BANKNIFTY"
          autoFocus
          maxLength={20}
        />
      </Field>
      <Field label="ACCENT COLOR">
        <div
          style={{
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            marginBottom: 8,
          }}
        >
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            style={{
              width: 44,
              height: 36,
              borderRadius: 6,
              border: '1px solid #1F2937',
              background: '#0D0F14',
              cursor: 'pointer',
              padding: 2,
            }}
          />
          <input
            style={{ ...inputStyle, flex: 1 }}
            value={color}
            onChange={(e) => setColor(e.target.value)}
          />
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {INST_PALETTE.map((c) => (
            <div
              key={c}
              onClick={() => setColor(c)}
              style={{
                width: 22,
                height: 22,
                borderRadius: 4,
                background: c,
                cursor: 'pointer',
                border:
                  color === c ? '2px solid #fff' : '2px solid transparent',
                opacity: usedColors.includes(c) && color !== c ? 0.5 : 1,
              }}
            />
          ))}
        </div>
      </Field>
      <ModalActions
        onClose={onClose}
        onSave={() => name.trim() && onSave(name.trim(), color)}
        saveLabel={initial ? 'Save' : 'Add'}
      />
    </Modal>
  );
}

// ── HEATMAP (per-instrument) ──────────────────────────────────────────────────
function Heatmap({ inst, onUpdate, allInstruments, activeId }) {
  const [hoveredCell, setHoveredCell] = useState(null);
  const [wPopover, setWPopover] = useState(null);
  const [modal, setModal] = useState(null);

  const { timeframes, rows, cells, weightOverrides } = inst;
  const scores = useMemo(
    () => calcScores(rows, timeframes, cells, weightOverrides),
    [rows, timeframes, cells, weightOverrides]
  );
  const tier = getTier(scores.overallConf, scores.overallBias);
  const biasColor =
    scores.overallBias === 'BULLISH'
      ? '#00FF88'
      : scores.overallBias === 'BEARISH'
      ? '#FF3B5C'
      : '#6B7280';
  const maxW = 5;

  // updaters
  const toggleCell = useCallback(
    (rid, tid) => {
      onUpdate(inst.id, (d) => {
        const k = cellKey(rid, tid);
        return {
          ...d,
          cells: { ...d.cells, [k]: CYCLE[d.cells[k] || 'unset'] },
        };
      });
    },
    [inst.id, onUpdate]
  );

  const openWP = useCallback((rid, tid, e) => {
    e.stopPropagation();
    setWPopover({
      rid,
      tid,
      anchorRect: e.currentTarget.getBoundingClientRect(),
    });
  }, []);

  const setWO = (rid, tid, val) => {
    onUpdate(inst.id, (d) => {
      const k = cellKey(rid, tid),
        n = { ...d.weightOverrides };
      if (val === null) delete n[k];
      else n[k] = val;
      return { ...d, weightOverrides: n };
    });
  };

  const addTf = (label, color) => {
    onUpdate(inst.id, (d) => ({
      ...d,
      timeframes: [...d.timeframes, { id: 'tf' + Date.now(), label, color }],
    }));
    setModal(null);
  };
  const editTf = (id, label, color) => {
    onUpdate(inst.id, (d) => ({
      ...d,
      timeframes: d.timeframes.map((t) =>
        t.id === id ? { ...t, label, color } : t
      ),
    }));
    setModal(null);
  };
  const deleteTf = (id) => {
    onUpdate(inst.id, (d) => {
      const cells2 = { ...d.cells };
      Object.keys(cells2)
        .filter((k) => k.endsWith('__' + id))
        .forEach((k) => delete cells2[k]);
      return {
        ...d,
        timeframes: d.timeframes.filter((t) => t.id !== id),
        cells: cells2,
      };
    });
  };
  const addRow = (label, weight) => {
    onUpdate(inst.id, (d) => ({
      ...d,
      rows: [...d.rows, { id: 'r' + Date.now(), label, baseWeight: weight }],
    }));
    setModal(null);
  };
  const editRow = (id, label, weight) => {
    onUpdate(inst.id, (d) => ({
      ...d,
      rows: d.rows.map((r) =>
        r.id === id ? { ...r, label, baseWeight: weight } : r
      ),
    }));
    setModal(null);
  };
  const deleteRow = (id) => {
    onUpdate(inst.id, (d) => {
      const cells2 = { ...d.cells };
      Object.keys(cells2)
        .filter((k) => k.startsWith(id + '__'))
        .forEach((k) => delete cells2[k]);
      return { ...d, rows: d.rows.filter((r) => r.id !== id), cells: cells2 };
    });
  };
  const resetAll = () =>
    onUpdate(inst.id, (d) => ({ ...d, cells: {}, weightOverrides: {} }));

  const getW = (rid, tid) =>
    weightOverrides[cellKey(rid, tid)] ??
    rows.find((r) => r.id === rid)?.baseWeight ??
    1;

  const iconBtn = {
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    color: '#4B5563',
    padding: '2px 4px',
    borderRadius: 4,
    fontSize: 12,
    lineHeight: 1,
  };
  const panel = {
    background: '#111318',
    border: '1px solid #1F2937',
    borderRadius: 10,
    padding: '12px 14px',
  };
  const pLabel = {
    fontSize: 9,
    color: '#4B5563',
    letterSpacing: 2,
    fontFamily: "'JetBrains Mono',monospace",
    marginBottom: 8,
  };

  // other instruments summary
  const others = allInstruments.filter((i) => i.id !== activeId);
  const othersScores = others.map((i) => ({
    ...i,
    sc: calcScores(i.rows, i.timeframes, i.cells, i.weightOverrides),
  }));

  return (
    <div style={{ display: 'flex', flex: 1, overflow: 'hidden', minHeight: 0 }}>
      {/* ── LEFT: HEATMAP ── */}
      <div
        style={{ flex: 1, overflowX: 'auto', overflowY: 'auto', padding: 20 }}
      >
        {/* legend + actions */}
        <div
          style={{
            display: 'flex',
            gap: 14,
            marginBottom: 12,
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
        >
          {[
            { color: '#00FF8888', label: 'Bullish (B)' },
            { color: '#FF3B5C88', label: 'Bearish (S)' },
            { color: '#1F293788', label: 'N/A', dashed: true },
            { color: '#0D0F14', label: 'Unset', border: '#1F2937' },
          ].map((l) => (
            <div
              key={l.label}
              style={{ display: 'flex', alignItems: 'center', gap: 5 }}
            >
              <div
                style={{
                  width: 13,
                  height: 13,
                  borderRadius: 3,
                  background: l.color,
                  border: `1px ${l.dashed ? 'dashed' : 'solid'} ${
                    l.border || l.color
                  }`,
                }}
              />
              <span
                style={{
                  fontSize: 10,
                  color: '#6B7280',
                  fontFamily: "'JetBrains Mono',monospace",
                }}
              >
                {l.label}
              </span>
            </div>
          ))}
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
            <button
              style={{
                padding: '5px 10px',
                borderRadius: 6,
                border: '1px solid #A78BFA44',
                background: '#A78BFA18',
                color: '#A78BFA',
                cursor: 'pointer',
                fontSize: 10,
                fontFamily: "'JetBrains Mono',monospace",
              }}
              onClick={() => setModal({ type: 'addTf' })}
            >
              + TF
            </button>
            <button
              style={{
                padding: '5px 10px',
                borderRadius: 6,
                border: '1px solid #00D4FF44',
                background: '#00D4FF18',
                color: '#00D4FF',
                cursor: 'pointer',
                fontSize: 10,
                fontFamily: "'JetBrains Mono',monospace",
              }}
              onClick={() => setModal({ type: 'addRow' })}
            >
              + Row
            </button>
            <button
              style={{
                padding: '5px 10px',
                borderRadius: 6,
                border: '1px solid #1F2937',
                background: 'transparent',
                color: '#6B7280',
                cursor: 'pointer',
                fontSize: 10,
                fontFamily: "'JetBrains Mono',monospace",
              }}
              onClick={resetAll}
            >
              Reset
            </button>
          </div>
        </div>
        <span
          style={{
            fontSize: 10,
            color: '#4B5563',
            fontFamily: "'JetBrains Mono',monospace",
            marginBottom: 10,
            display: 'block',
          }}
        >
          Click = cycle · Right-click = weight override
        </span>

        {/* table */}
        <div style={{ overflowX: 'auto' }}>
          <table
            style={{ borderCollapse: 'collapse', width: '100%', minWidth: 500 }}
          >
            <thead>
              <tr>
                <th
                  style={{
                    width: 190,
                    minWidth: 160,
                    padding: '8px 10px',
                    borderRight: '1px solid #1F2937',
                    borderBottom: '1px solid #1F2937',
                    background: '#111318',
                    textAlign: 'left',
                  }}
                >
                  <span
                    style={{
                      fontSize: 9,
                      color: '#4B5563',
                      letterSpacing: 1,
                      fontFamily: "'JetBrains Mono',monospace",
                    }}
                  >
                    CHECK / TF
                  </span>
                </th>
                {timeframes.map((tf) => {
                  const p = scores.perTf[tf.id] || {};
                  const tc =
                    p.dominant === 'BULL'
                      ? '#00FF88'
                      : p.dominant === 'BEAR'
                      ? '#FF3B5C'
                      : '#6B7280';
                  return (
                    <th
                      key={tf.id}
                      style={{
                        minWidth: 66,
                        width: 66,
                        borderRight: '1px solid #1F2937',
                        borderBottom: '1px solid #1F2937',
                        background: '#111318',
                        padding: 0,
                        verticalAlign: 'bottom',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          padding: '7px 4px 5px',
                          gap: 3,
                        }}
                      >
                        <div
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: tf.color,
                            fontFamily: "'JetBrains Mono',monospace",
                          }}
                        >
                          {tf.label}
                        </div>
                        {p.dominant && (
                          <div
                            style={{
                              fontSize: 9,
                              color: tc,
                              fontFamily: "'JetBrains Mono',monospace",
                            }}
                          >
                            {p.dominant === 'BULL'
                              ? '▲'
                              : p.dominant === 'BEAR'
                              ? '▼'
                              : '–'}{' '}
                            {p.conf}%
                          </div>
                        )}
                        <div
                          style={{
                            width: 34,
                            height: 3,
                            background: '#1F2937',
                            borderRadius: 2,
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              height: '100%',
                              width: `${p.conf || 0}%`,
                              background: tc,
                              borderRadius: 2,
                              transition: 'width .3s',
                            }}
                          />
                        </div>
                        <div style={{ display: 'flex', gap: 3 }}>
                          <button
                            style={iconBtn}
                            onClick={() =>
                              setModal({ type: 'editTf', payload: tf })
                            }
                            title="Edit"
                          >
                            ✎
                          </button>
                          <button
                            style={iconBtn}
                            onClick={() => deleteTf(tf.id)}
                            title="Delete"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td
                    style={{
                      borderRight: '1px solid #1F2937',
                      borderBottom: '1px solid #1F2937',
                      background: '#111318',
                      padding: 0,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '7px 10px',
                      }}
                      onMouseEnter={(e) =>
                        (e.currentTarget.querySelector('.ra').style.opacity = 1)
                      }
                      onMouseLeave={(e) =>
                        (e.currentTarget.querySelector('.ra').style.opacity = 0)
                      }
                    >
                      <div
                        style={{
                          flex: 1,
                          fontSize: 11,
                          color: '#D1D5DB',
                          lineHeight: 1.3,
                        }}
                      >
                        {row.label}
                      </div>
                      <div
                        style={{
                          fontSize: 9,
                          color: '#4B5563',
                          fontFamily: "'JetBrains Mono',monospace",
                          whiteSpace: 'nowrap',
                        }}
                      >
                        W{row.baseWeight}
                      </div>
                      <div
                        className="ra"
                        style={{
                          display: 'flex',
                          gap: 3,
                          opacity: 0,
                          transition: 'opacity .15s',
                        }}
                      >
                        <button
                          style={iconBtn}
                          onClick={() =>
                            setModal({ type: 'editRow', payload: row })
                          }
                        >
                          ✎
                        </button>
                        <button
                          style={iconBtn}
                          onClick={() => deleteRow(row.id)}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  </td>
                  {timeframes.map((tf) => {
                    const k = cellKey(row.id, tf.id),
                      v = cells[k] || 'unset',
                      w = getW(row.id, tf.id);
                    const hasOv = weightOverrides[k] != null,
                      cs = cellStyle(v, w, maxW),
                      isHov = hoveredCell === k;
                    return (
                      <td
                        key={tf.id}
                        style={{
                          borderRight: '1px solid #1F2937',
                          borderBottom: '1px solid #1F2937',
                          padding: 3,
                          textAlign: 'center',
                          verticalAlign: 'middle',
                        }}
                      >
                        <div
                          onClick={() => toggleCell(row.id, tf.id)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            openWP(row.id, tf.id, e);
                          }}
                          onMouseEnter={() => setHoveredCell(k)}
                          onMouseLeave={() => setHoveredCell(null)}
                          style={{
                            width: '100%',
                            minWidth: 50,
                            height: 42,
                            background: cs.bg,
                            border: `1px ${cs.dashed ? 'dashed' : 'solid'} ${
                              isHov
                                ? v === 'bull'
                                  ? '#00FF88'
                                  : v === 'bear'
                                  ? '#FF3B5C'
                                  : '#374151'
                                : cs.border
                            }`,
                            borderRadius: 6,
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 1,
                            transition: 'border-color .15s, transform .1s',
                            transform: isHov ? 'scale(1.05)' : 'scale(1)',
                            userSelect: 'none',
                          }}
                        >
                          {v !== 'unset' && (
                            <div
                              style={{
                                fontSize: 11,
                                fontWeight: 700,
                                color: cs.text,
                                fontFamily: "'JetBrains Mono',monospace",
                                lineHeight: 1,
                              }}
                            >
                              {v === 'na' ? 'N/A' : cs.label}
                            </div>
                          )}
                          <div
                            style={{
                              fontSize: 8,
                              color: v === 'unset' ? '#374151' : cs.text + 'BB',
                              fontFamily: "'JetBrains Mono',monospace",
                              lineHeight: 1,
                            }}
                          >
                            {hasOv ? (
                              <span
                                style={{ color: '#00D4FF', fontWeight: 700 }}
                              >
                                W{w}✱
                              </span>
                            ) : v !== 'unset' ? (
                              `W${w}`
                            ) : (
                              ''
                            )}
                          </div>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr>
                <td colSpan={timeframes.length + 1} style={{ padding: 0 }}>
                  <button
                    onClick={() => setModal({ type: 'addRow' })}
                    style={{
                      width: '100%',
                      padding: '8px',
                      background: 'transparent',
                      border: 'none',
                      borderTop: '1px dashed #1F2937',
                      color: '#4B5563',
                      cursor: 'pointer',
                      fontSize: 10,
                      fontFamily: "'JetBrains Mono',monospace",
                      textAlign: 'center',
                      letterSpacing: 1,
                    }}
                  >
                    + ADD CHECK ITEM
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* per-TF pills */}
        <div
          style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}
        >
          {timeframes.map((tf) => {
            const p = scores.perTf[tf.id] || {};
            const pc =
              p.dominant === 'BULL'
                ? '#00FF88'
                : p.dominant === 'BEAR'
                ? '#FF3B5C'
                : '#6B7280';
            return (
              <div
                key={tf.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '4px 10px',
                  borderRadius: 20,
                  border: `1px solid ${tf.color}33`,
                  background: `${tf.color}0D`,
                  fontSize: 10,
                  fontFamily: "'JetBrains Mono',monospace",
                }}
              >
                <span style={{ color: tf.color, fontWeight: 700 }}>
                  {tf.label}
                </span>
                <span style={{ color: pc }}>
                  {p.dominant === 'BULL'
                    ? '▲ BULL'
                    : p.dominant === 'BEAR'
                    ? '▼ BEAR'
                    : p.dominant === 'NEUTRAL'
                    ? '– NEU'
                    : '—'}
                </span>
                {p.dominant && (
                  <span style={{ color: '#4B5563' }}>{p.conf}%</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ── RIGHT PANEL ── */}
      <div
        style={{
          width: 272,
          flexShrink: 0,
          borderLeft: '1px solid #1F2937',
          padding: 14,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {/* Gauge */}
        <div
          style={{
            ...panel,
            background: tier.accent,
            border: `1px solid ${tier.ring}`,
            textAlign: 'center',
            padding: '14px 10px',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              marginBottom: 2,
            }}
          >
            <ArcGauge pct={scores.overallConf} color={tier.color} size={130} />
          </div>
          <div
            style={{
              fontSize: 11,
              fontWeight: 800,
              color: tier.color,
              letterSpacing: 1.5,
              fontFamily: "'JetBrains Mono',monospace",
              marginBottom: 3,
            }}
          >
            {tier.label}
          </div>
          <div style={{ fontSize: 10, color: '#9CA3AF', lineHeight: 1.5 }}>
            {tier.sub}
          </div>
        </div>

        {/* Bias + split */}
        <div style={panel}>
          <div style={pLabel}>OVERALL BIAS</div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              marginBottom: 8,
            }}
          >
            <div
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: biasColor,
                animation: scores.overallBias ? 'pulse 2s infinite' : 'none',
              }}
            />
            <span
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: biasColor,
                fontFamily: "'JetBrains Mono',monospace",
              }}
            >
              {scores.overallBias === 'BULLISH'
                ? '▲ BULLISH'
                : scores.overallBias === 'BEARISH'
                ? '▼ BEARISH'
                : scores.overallBias || '— UNSET'}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 10, marginBottom: 8 }}>
            {[
              { l: 'BULL', v: scores.totalBull, c: '#00FF88' },
              { l: 'BEAR', v: scores.totalBear, c: '#FF3B5C' },
              { l: 'ACTIVE', v: scores.activeTotal, c: '#D1D5DB' },
            ].map((x) => (
              <div key={x.l}>
                <div
                  style={{
                    fontSize: 8,
                    color: '#4B5563',
                    fontFamily: "'JetBrains Mono',monospace",
                    marginBottom: 1,
                  }}
                >
                  {x.l}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: x.c,
                    fontFamily: "'JetBrains Mono',monospace",
                  }}
                >
                  {x.v}
                </div>
              </div>
            ))}
          </div>
          <div
            style={{
              height: 4,
              background: '#1F2937',
              borderRadius: 2,
              overflow: 'hidden',
              display: 'flex',
            }}
          >
            {scores.activeTotal > 0 && (
              <>
                <div
                  style={{
                    width: `${Math.round(
                      (scores.totalBull / scores.activeTotal) * 100
                    )}%`,
                    background: '#00FF88',
                    transition: 'width .4s',
                  }}
                />
                <div
                  style={{
                    width: `${Math.round(
                      (scores.totalBear / scores.activeTotal) * 100
                    )}%`,
                    background: '#FF3B5C',
                    transition: 'width .4s',
                  }}
                />
              </>
            )}
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              marginTop: 2,
            }}
          >
            <span
              style={{
                fontSize: 7,
                color: '#00FF88',
                fontFamily: "'JetBrains Mono',monospace",
              }}
            >
              BULL
            </span>
            <span
              style={{
                fontSize: 7,
                color: '#FF3B5C',
                fontFamily: "'JetBrains Mono',monospace",
              }}
            >
              BEAR
            </span>
          </div>
        </div>

        {/* ── OTHER INSTRUMENTS ── */}
        {othersScores.length > 0 && (
          <div style={panel}>
            <div style={pLabel}>OTHER INSTRUMENTS</div>
            {othersScores.map((o) => {
              const obc =
                o.sc.overallBias === 'BULLISH'
                  ? '#00FF88'
                  : o.sc.overallBias === 'BEARISH'
                  ? '#FF3B5C'
                  : '#6B7280';
              const tierColor =
                o.sc.overallConf >= 75
                  ? '#00FF88'
                  : o.sc.overallConf >= 50
                  ? '#FFB800'
                  : '#FF3B5C';
              return (
                <div
                  key={o.id}
                  style={{
                    marginBottom: 10,
                    paddingBottom: 10,
                    borderBottom: '1px solid #1A1D24',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      marginBottom: 5,
                    }}
                  >
                    <div
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: o.color,
                        flexShrink: 0,
                      }}
                    />
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: o.color,
                        fontFamily: "'JetBrains Mono',monospace",
                        letterSpacing: 0.5,
                      }}
                    >
                      {o.name}
                    </span>
                    {o.sc.overallBias && (
                      <span
                        style={{
                          marginLeft: 'auto',
                          fontSize: 10,
                          fontWeight: 700,
                          color: obc,
                          fontFamily: "'JetBrains Mono',monospace",
                        }}
                      >
                        {o.sc.overallBias === 'BULLISH'
                          ? '▲'
                          : o.sc.overallBias === 'BEARISH'
                          ? '▼'
                          : '–'}{' '}
                        {o.sc.overallBias}
                      </span>
                    )}
                  </div>
                  {/* confidence bar */}
                  <div
                    style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                  >
                    <div
                      style={{
                        flex: 1,
                        height: 5,
                        background: '#1F2937',
                        borderRadius: 3,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          height: '100%',
                          width: `${o.sc.overallConf}%`,
                          background: tierColor,
                          borderRadius: 3,
                          transition: 'width .4s',
                        }}
                      />
                    </div>
                    <span
                      style={{
                        fontSize: 10,
                        color: tierColor,
                        fontFamily: "'JetBrains Mono',monospace",
                        fontWeight: 700,
                        minWidth: 30,
                        textAlign: 'right',
                      }}
                    >
                      {o.sc.overallConf}%
                    </span>
                  </div>
                  {/* per-TF mini row */}
                  <div
                    style={{
                      display: 'flex',
                      gap: 4,
                      flexWrap: 'wrap',
                      marginTop: 5,
                    }}
                  >
                    {o.timeframes.map((tf) => {
                      const p2 = o.sc.perTf[tf.id] || {};
                      const pc2 =
                        p2.dominant === 'BULL'
                          ? '#00FF88'
                          : p2.dominant === 'BEAR'
                          ? '#FF3B5C'
                          : '#4B5563';
                      return (
                        <div
                          key={tf.id}
                          style={{
                            fontSize: 8,
                            padding: '2px 5px',
                            borderRadius: 3,
                            border: `1px solid ${tf.color}33`,
                            background: `${tf.color}0D`,
                            fontFamily: "'JetBrains Mono',monospace",
                            color: pc2,
                          }}
                        >
                          {tf.label}{' '}
                          {p2.dominant === 'BULL'
                            ? '▲'
                            : p2.dominant === 'BEAR'
                            ? '▼'
                            : p2.dominant === 'NEUTRAL'
                            ? '–'
                            : '·'}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Tiers */}
        <div style={panel}>
          <div style={pLabel}>CONVICTION TIERS</div>
          {[
            {
              label: '≥ 75%',
              name: 'HIGH CONVICTION',
              color: '#00FF88',
              action: 'Full position',
            },
            {
              label: '50–74%',
              name: 'MODERATE',
              color: '#FFB800',
              action: 'Scalp / half size',
            },
            {
              label: '< 50%',
              name: 'RISK ALERT',
              color: '#FF3B5C',
              action: 'Stand aside',
            },
          ].map((t) => (
            <div
              key={t.name}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginBottom: 8,
                opacity: tier.color === t.color ? 1 : 0.3,
                transition: 'opacity .3s',
              }}
            >
              <div
                style={{
                  width: 3,
                  height: 28,
                  borderRadius: 2,
                  background: t.color,
                  flexShrink: 0,
                }}
              />
              <div>
                <div
                  style={{
                    fontSize: 9,
                    color: t.color,
                    fontFamily: "'JetBrains Mono',monospace",
                    fontWeight: 700,
                  }}
                >
                  {t.label} · {t.name}
                </div>
                <div style={{ fontSize: 9, color: '#6B7280' }}>{t.action}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Weight help */}
        <div style={panel}>
          <div style={pLabel}>CONTROLS</div>
          <div style={{ fontSize: 10, color: '#6B7280', lineHeight: 1.7 }}>
            <span style={{ color: '#D1D5DB' }}>Click</span> a cell to cycle B →
            S → N/A → unset
            <br />
            <span style={{ color: '#D1D5DB' }}>Right-click</span> for per-cell
            weight override
            <br />
            Overrides show as{' '}
            <span
              style={{
                color: '#00D4FF',
                fontFamily: "'JetBrains Mono',monospace",
              }}
            >
              W#✱
            </span>
            <br />
            N/A cells excluded from scoring
          </div>
        </div>
      </div>

      {/* ── MODALS ── */}
      {modal?.type === 'addTf' && (
        <TfModal onClose={() => setModal(null)} onSave={addTf} />
      )}
      {modal?.type === 'editTf' && (
        <TfModal
          onClose={() => setModal(null)}
          onSave={(l, c) => editTf(modal.payload.id, l, c)}
          initial={modal.payload}
        />
      )}
      {modal?.type === 'addRow' && (
        <RowModal onClose={() => setModal(null)} onSave={addRow} />
      )}
      {modal?.type === 'editRow' && (
        <RowModal
          onClose={() => setModal(null)}
          onSave={(l, w) => editRow(modal.payload.id, l, w)}
          initial={modal.payload}
        />
      )}

      {wPopover && (
        <WeightPopover
          rid={wPopover.rid}
          tid={wPopover.tid}
          rows={rows}
          timeframes={timeframes}
          baseWeight={rows.find((r) => r.id === wPopover.rid)?.baseWeight ?? 3}
          override={
            weightOverrides[cellKey(wPopover.rid, wPopover.tid)] ?? null
          }
          onSave={(val) => setWO(wPopover.rid, wPopover.tid, val)}
          onClose={() => setWPopover(null)}
          anchorRect={wPopover.anchorRect}
        />
      )}
    </div>
  );
}

// ── ROOT APP ──────────────────────────────────────────────────────────────────
export default function App() {
  const [instruments, setInstruments] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error('Failed to restore state', e);
    }
    return DEFAULT_INSTRUMENTS;
  });

  const [lastSaved, setLastSaved] = useState(() => {
    return localStorage.getItem(TIME_KEY) || null;
  });

  const [activeId, setActiveId] = useState(
    instruments[0]?.id || DEFAULT_INSTRUMENTS[0].id
  );
  const [instModal, setInstModal] = useState(null); // null | {type:"add"|"edit", payload?}

  // Save to localStorage whenever instruments change
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(instruments));
      const now = new Date().toLocaleTimeString();
      localStorage.setItem(TIME_KEY, now);
      setLastSaved(now);
    } catch (e) {
      console.error('Failed to save state', e);
    }
  }, [instruments]);

  const activeInst =
    instruments.find((i) => i.id === activeId) || instruments[0];

  const updateInst = useCallback((id, fn) => {
    setInstruments((prev) =>
      prev.map((i) => (i.id === id ? { ...i, ...fn(i) } : i))
    );
  }, []);

  const addInstrument = (name, color) => {
    const inst = mkInstrument(name, color);
    setInstruments((prev) => [...prev, inst]);
    setActiveId(inst.id);
    setInstModal(null);
  };
  const editInstrument = (id, name, color) => {
    setInstruments((prev) =>
      prev.map((i) => (i.id === id ? { ...i, name, color } : i))
    );
    setInstModal(null);
  };
  const deleteInstrument = (id) => {
    if (instruments.length <= 1) return;
    const remaining = instruments.filter((i) => i.id !== id);
    setInstruments(remaining);
    if (activeId === id) setActiveId(remaining[0].id);
  };

  const usedColors = instruments.map((i) => i.color);

  return (
    <div
      style={{
        minHeight: '100vh',
        background: '#0D0F14',
        color: '#F9FAFB',
        fontFamily: "'Inter',sans-serif",
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <style>{`
        ${FONT_LINK}
        * { box-sizing:border-box; margin:0; padding:0; }
        ::-webkit-scrollbar { width:4px; height:4px; }
        ::-webkit-scrollbar-track { background:#111318; }
        ::-webkit-scrollbar-thumb { background:#1F2937; border-radius:2px; }
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.4} }
      `}</style>

      {/* ── HEADER ── */}
      <div
        style={{
          borderBottom: '1px solid #1F2937',
          background: '#0D0F14',
          position: 'sticky',
          top: 0,
          zIndex: 20,
        }}
      >
        {/* top bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            padding: '10px 20px',
            gap: 12,
          }}
        >
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: 6,
              background: '#00D4FF12',
              border: '1px solid #00D4FF33',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 14,
            }}
          >
            ⟁
          </div>
          <div>
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: '#F9FAFB',
                letterSpacing: 0.5,
              }}
            >
              CONFLUENCE ENGINE
            </div>
            <div
              style={{
                fontSize: 8,
                color: '#4B5563',
                fontFamily: "'JetBrains Mono',monospace",
                letterSpacing: 1,
                marginTop: 2,
              }}
            >
              HEATMAP · NSE/BSE · v3.1{' '}
              {lastSaved && (
                <span style={{ color: '#6B7280' }}>
                  · LAST SAVED: {lastSaved}
                </span>
              )}
            </div>
          </div>

          {/* ── INSTRUMENT TABS ── */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              marginLeft: 20,
              flex: 1,
              overflowX: 'auto',
            }}
          >
            {instruments.map((inst) => {
              const sc = calcScores(
                inst.rows,
                inst.timeframes,
                inst.cells,
                inst.weightOverrides
              );
              const isActive = inst.id === activeId;
              const bc =
                sc.overallBias === 'BULLISH'
                  ? '#00FF88'
                  : sc.overallBias === 'BEARISH'
                  ? '#FF3B5C'
                  : '#6B7280';
              return (
                <div
                  key={inst.id}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <button
                    onClick={() => setActiveId(inst.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 7,
                      padding: '6px 12px',
                      borderRadius: '8px 8px 0 0',
                      border: `1px solid ${
                        isActive ? inst.color + '55' : '#1F2937'
                      }`,
                      borderBottom: isActive
                        ? `1px solid #0D0F14`
                        : '1px solid #1F2937',
                      background: isActive ? '#0D0F14' : '#111318',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      marginBottom: isActive ? -1 : 0,
                    }}
                  >
                    <div
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: inst.color,
                        flexShrink: 0,
                      }}
                    />
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: isActive ? 700 : 400,
                        color: isActive ? inst.color : '#6B7280',
                        fontFamily: "'JetBrains Mono',monospace",
                        letterSpacing: 0.5,
                      }}
                    >
                      {inst.name}
                    </span>
                    {sc.overallBias && (
                      <span
                        style={{
                          fontSize: 9,
                          color: bc,
                          fontFamily: "'JetBrains Mono',monospace",
                        }}
                      >
                        {sc.overallBias === 'BULLISH'
                          ? '▲'
                          : sc.overallBias === 'BEARISH'
                          ? '▼'
                          : '–'}{' '}
                        {sc.overallConf}%
                      </span>
                    )}
                    {/* edit button */}
                    <span
                      onClick={(e) => {
                        e.stopPropagation();
                        setInstModal({ type: 'edit', payload: inst });
                      }}
                      style={{
                        fontSize: 10,
                        color: '#4B5563',
                        cursor: 'pointer',
                        padding: '0 2px',
                        lineHeight: 1,
                      }}
                      title="Edit instrument"
                    >
                      ✎
                    </span>
                    {instruments.length > 1 && (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteInstrument(inst.id);
                        }}
                        style={{
                          fontSize: 10,
                          color: '#4B5563',
                          cursor: 'pointer',
                          padding: '0 2px',
                          lineHeight: 1,
                        }}
                        title="Delete"
                      >
                        ✕
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
            {/* add instrument */}
            <button
              onClick={() => setInstModal({ type: 'add' })}
              style={{
                padding: '6px 12px',
                borderRadius: '8px 8px 0 0',
                border: '1px dashed #1F2937',
                background: 'transparent',
                color: '#4B5563',
                cursor: 'pointer',
                fontSize: 11,
                fontFamily: "'JetBrains Mono',monospace",
                whiteSpace: 'nowrap',
              }}
            >
              + instrument
            </button>
          </div>
        </div>
      </div>

      {/* ── HEATMAP BODY ── */}
      <div
        style={{ display: 'flex', flex: 1, overflow: 'hidden', minHeight: 0 }}
      >
        {activeInst && (
          <Heatmap
            key={activeInst.id}
            inst={activeInst}
            onUpdate={updateInst}
            allInstruments={instruments}
            activeId={activeId}
          />
        )}
      </div>

      {/* ── INSTRUMENT MODALS ── */}
      {instModal?.type === 'add' && (
        <InstrumentModal
          onClose={() => setInstModal(null)}
          onSave={addInstrument}
          usedColors={usedColors}
        />
      )}
      {instModal?.type === 'edit' && (
        <InstrumentModal
          onClose={() => setInstModal(null)}
          onSave={(n, c) => editInstrument(instModal.payload.id, n, c)}
          initial={instModal.payload}
          usedColors={usedColors.filter((c) => c !== instModal.payload.color)}
        />
      )}
    </div>
  );
}
