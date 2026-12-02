import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Instrument } from '../types';
import ContextMenu, { ContextMenuItem } from './ContextMenu';

interface InstrumentControlsProps {
  instrument: Instrument;
  isSelected: boolean;
  onSelect: (instrumentId: string) => void;
  onMuteToggle: (instrumentId: string) => void;
  onSoloToggle: (instrumentId: string) => void;
  onAction: (instrumentId: string, action: 'copy' | 'paste' | 'clear') => void;
  isPasteDisabled: boolean;
}

const InstrumentControls: React.FC<InstrumentControlsProps> = React.memo(({
  instrument,
  isSelected,
  onSelect,
  onMuteToggle,
  onSoloToggle,
  onAction,
  isPasteDisabled,
}) => {
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const longPressTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (longPressTimeout.current) {
        clearTimeout(longPressTimeout.current);
      }
    };
  }, []);

  const handleContextMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    setContextMenu({ x: event.clientX, y: event.clientY });
  };

  const handleTouchStart = (event: React.TouchEvent) => {
    const touch = event.touches[0];
    if (!touch) return;
    const coords = { x: touch.clientX, y: touch.clientY };
    if (longPressTimeout.current) {
      clearTimeout(longPressTimeout.current);
    }
    longPressTimeout.current = setTimeout(() => {
      setContextMenu(coords);
    }, 500); // 500ms for long press
  };

  const handleTouchEnd = () => {
    if (longPressTimeout.current) {
      clearTimeout(longPressTimeout.current);
      longPressTimeout.current = null;
    }
  };

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const menuItems: ContextMenuItem[] = [
    { label: 'Copiar', action: () => onAction(instrument.id, 'copy') },
    { label: 'Pegar', action: () => onAction(instrument.id, 'paste'), disabled: isPasteDisabled },
    { label: 'Limpar', action: () => onAction(instrument.id, 'clear') },
  ];

  const nameButtonClasses = `text-sm font-semibold tracking-wider truncate text-left w-full h-full px-2 rounded-l-md transition-colors duration-150 ${
    isSelected ? 'bg-yellow-500 text-gray-900' : 'bg-gray-800 text-gray-300 hover:bg-gray-700'
  }`;

  const muteButtonClasses = `text-xs font-bold w-6 h-6 rounded-md transition-colors duration-150 ${
    instrument.isMuted ? 'bg-red-500 text-white' : 'bg-gray-700 text-gray-400 hover:bg-gray-600'
  }`;

  const soloButtonClasses = `text-xs font-bold w-6 h-6 rounded-md transition-colors duration-150 ${
    instrument.isSolo ? 'bg-yellow-400 text-gray-900' : 'bg-gray-700 text-gray-400 hover:bg-gray-600'
  }`;

  return (
    <div className="flex items-center justify-start bg-gray-800 border-r-2 border-gray-600 w-48 shrink-0 h-8">
      <button
        onClick={() => onSelect(instrument.id)}
        onContextMenu={handleContextMenu}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchMove={handleTouchEnd} // Cancel long press if finger moves
        className={nameButtonClasses}
      >
        {instrument.name}
      </button>
      <div className="flex items-center gap-1 p-1 bg-gray-800">
        <button onClick={() => onMuteToggle(instrument.id)} className={muteButtonClasses} aria-label={`Mute ${instrument.name}`}>
          M
        </button>
        <button onClick={() => onSoloToggle(instrument.id)} className={soloButtonClasses} aria-label={`Solo ${instrument.name}`}>
          S
        </button>
      </div>
      {contextMenu && (
        <ContextMenu
          items={menuItems}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={closeContextMenu}
        />
      )}
    </div>
  );
});

export default InstrumentControls;
