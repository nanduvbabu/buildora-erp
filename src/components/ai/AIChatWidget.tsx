'use client';

import { useState, useEffect } from 'react';
import { AIChatDrawer } from './AIChatDrawer';

export function AIChatWidget() {
  const [isOpen, setIsOpen] = useState(false);

  // Keyboard shortcut listener: Ctrl+K or Cmd+K or Ctrl+/
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K' )) {
        e.preventDefault();
        setIsOpen(prev => !prev);
      }
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };

    const show = () => setIsOpen(true);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('buildora:assistant', show);
    return () => { window.removeEventListener('keydown', handleKeyDown); window.removeEventListener('buildora:assistant', show); };
  }, [isOpen]);

  return (
    <>
      <AIChatDrawer isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
}
