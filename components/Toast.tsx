import React from 'react';

export type ToastType = 'info' | 'success' | 'error';

export interface ToastMessage {
  message: string;
  type: ToastType;
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

const STYLE_BY_TYPE: Record<ToastType, string> = {
  error: 'bg-red-950/95 border-red-500 text-red-100',
  success: 'bg-green-950/95 border-green-500 text-green-100',
  info: 'bg-gray-900/95 border-yellow-500 text-yellow-100',
};

const Toast: React.FC<ToastProps> = React.memo(({ toast, onDismiss }) => {
  if (!toast) return null;

  return (
    <div
      role={toast.type === 'error' ? 'alert' : 'status'}
      aria-live="polite"
      className={`fixed bottom-4 right-4 z-50 max-w-md flex items-center gap-3 px-4 py-3 rounded-lg border shadow-xl text-sm font-medium ${STYLE_BY_TYPE[toast.type]}`}
    >
      <span className="grow">{toast.message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Pechar notificación"
        className="text-current opacity-70 hover:opacity-100 font-bold text-base leading-none px-1"
      >
        ×
      </button>
    </div>
  );
});

export default Toast;
