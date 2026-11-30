'use client';

import { useId, useState, type ReactNode } from 'react';
import { Icon } from './Icons';

export interface AccordionItem {
  title: string;
  body: ReactNode;
}

// One panel open at a time; opening one closes the other, both eased.
export function AccordionList({ items, defaultOpen = null, className = '' }: { items: AccordionItem[]; defaultOpen?: number | null; className?: string }) {
  const [open, setOpen] = useState<number | null>(defaultOpen);
  const base = useId();
  return (
    <div className={`zv-acc ${className}`}>
      {items.map((item, i) => {
        const isOpen = open === i;
        return (
          <div key={item.title} className="zv-acc-item" data-open={isOpen}>
            <h3>
              <button
                type="button"
                id={`${base}-t${i}`}
                aria-expanded={isOpen}
                aria-controls={`${base}-p${i}`}
                onClick={() => setOpen(isOpen ? null : i)}
              >
                <span>{item.title}</span>
                <Icon name="chevron" size={18} className="zv-acc-chev" />
              </button>
            </h3>
            <div id={`${base}-p${i}`} role="region" aria-labelledby={`${base}-t${i}`} className="zv-acc-panel" inert={!isOpen}>
              <div className="zv-acc-inner">{item.body}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
