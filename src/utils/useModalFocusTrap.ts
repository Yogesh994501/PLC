import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getVisibleFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getClientRects().length > 0 && !el.closest('[aria-hidden="true"]')
  );
}

/**
 * Traps Tab/Shift+Tab keyboard focus inside an active modal dialog container,
 * closes on Escape with stopPropagation, and restores prior focus on unmount/close.
 */
export function useModalFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  isOpen: boolean,
  onClose: () => void
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    const previousFocused =
      typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const container = containerRef.current;

    if (container) {
      const autoFocusTarget = container.querySelector<HTMLElement>('[data-autofocus]');
      const initialTarget = autoFocusTarget ?? getVisibleFocusableElements(container)[0];
      if (initialTarget) {
        initialTarget.focus({ preventScroll: true });
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      const host = containerRef.current;
      if (!host) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key !== 'Tab') return;

      const focusables = getVisibleFocusableElements(host);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!active || active === first || !host.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !host.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      if (previousFocused && typeof previousFocused.focus === 'function' && previousFocused.isConnected) {
        previousFocused.focus({ preventScroll: true });
      }
    };
  }, [isOpen, containerRef]);
}
