'use client';

import { useState } from 'react';
import { RING_SIZES, type RingSizeRow } from '@/data/catalog';
import { Icon } from '@/components/store/Icons';

interface SizeFinderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveSize: (size: RingSizeRow) => void;
}

export function SizeFinderModal({ isOpen, onClose, onSaveSize }: SizeFinderModalProps) {
  const [mode, setMode] = useState<'diameter' | 'circumference'>('diameter');
  const [rawValue, setRawValue] = useState<number>(17.3);

  if (!isOpen) return null;

  const findClosest = (val: number, currentMode: 'diameter' | 'circumference'): RingSizeRow => {
    const key = currentMode === 'diameter' ? 'diameterMm' : 'circumferenceMm';
    let best = RING_SIZES[0];
    let bestDiff = Infinity;
    for (const s of RING_SIZES) {
      const diff = Math.abs(s[key] - val);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = s;
      }
    }
    return best;
  };

  const matched = findClosest(rawValue, mode);
  const norm = (matched.diameterMm - 15.7) / (21.4 - 15.7);
  const circlePx = Math.round(76 + norm * 58);

  const switchMode = (nextMode: 'diameter' | 'circumference') => {
    setMode(nextMode);
    setRawValue(nextMode === 'diameter' ? matched.diameterMm : matched.circumferenceMm);
  };

  const pickChartSize = (row: RingSizeRow) => {
    setRawValue(mode === 'diameter' ? row.diameterMm : row.circumferenceMm);
  };

  return (
    <div className="zv-dialog zv-modal zv-modal-wide" role="dialog" aria-modal="true" aria-labelledby="sizeModalTitle" tabIndex={-1}>
      <div className="zv-modal-bar">
        <button type="button" className="zv-icon-btn" onClick={onClose} aria-label="Close size finder">
          <Icon name="close" size={22} />
        </button>
      </div>

      <div className="zv-modal-body">
        <p className="zv-eyebrow">Ring size</p>
        <h2 id="sizeModalTitle" className="zv-modal-title">
          30-Second Ring Size Finder
        </h2>
        <p className="zv-modal-lead">
          Measure the inside width of a ring you already love—or wrap a paper strip around your finger—and drag the
          slider to match your ZEVORA stainless steel ring fit.
        </p>

        <div className="zv-seg" role="group" aria-label="How you measure">
          <button type="button" aria-pressed={mode === 'diameter'} onClick={() => switchMode('diameter')}>
            Inside Diameter (Existing Ring)
          </button>
          <button type="button" aria-pressed={mode === 'circumference'} onClick={() => switchMode('circumference')}>
            Finger Circumference (Paper Strip)
          </button>
        </div>

        <div className="zv-sizer">
          <div className="zv-sizer-visual">
            <div className="zv-sizer-stage">
              <div className="zv-sizer-ring" style={{ width: `${circlePx}px`, height: `${circlePx}px` }}>
                <span>{matched.diameterMm} mm</span>
              </div>
            </div>
            <p className="zv-sizer-caption">
              {mode === 'diameter'
                ? 'Match against the inside width of a ring you wear comfortably'
                : 'Measured circumference around the base of your finger'}
            </p>
          </div>

          <div className="zv-sizer-result">
            <p className="zv-label">Your Recommended ZEVORA Fit</p>
            <p className="zv-sizer-readout" aria-live="polite">
              <strong>{matched.us}</strong>
              <span>
                {matched.eu} · {matched.diameterMm} mm Ø
              </span>
            </p>

            <label className="zv-sizer-label" htmlFor="sizeSliderNext">
              <span>{mode === 'diameter' ? 'Inside Diameter:' : 'Finger Circumference:'}</span>
              <strong>{rawValue.toFixed(1)} mm</strong>
            </label>
            <input
              id="sizeSliderNext"
              type="range"
              className="zv-range"
              min={mode === 'diameter' ? 15.7 : 49.3}
              max={mode === 'diameter' ? 21.4 : 67.2}
              step={mode === 'diameter' ? 0.1 : 0.2}
              value={rawValue}
              onChange={(e) => setRawValue(Number(e.target.value))}
            />
            <div className="zv-sizer-ticks" aria-hidden="true">
              <span>{mode === 'diameter' ? '15.7 mm (US 5)' : '49.3 mm (US 5)'}</span>
              <span>{mode === 'diameter' ? '21.4 mm (US 12)' : '67.2 mm (US 12)'}</span>
            </div>

            <p className="zv-tip">
              <strong>Stylist Tip:</strong> Between two sizes? Choose the larger size for wider bands (like our Art
              Deco or Signet rings), and measure in the evening when fingers are warm.
            </p>

            <button type="button" className="zv-btn zv-btn-gold zv-btn-block" onClick={() => onSaveSize(matched)}>
              Save {matched.us} ({matched.eu}) Across Storefront
            </button>
          </div>
        </div>

        <h3 className="zv-label zv-chart-title">Quick Conversion Chart</h3>
        <div className="zv-chart">
          {RING_SIZES.map((s) => (
            <button key={s.us} type="button" aria-pressed={matched.us === s.us} onClick={() => pickChartSize(s)}>
              <strong>{s.us}</strong>
              <span>
                {s.eu} · {s.diameterMm}mm
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
