// What Puente does differently on a phone: a tab bar under the thumb instead
// of a menu button in the far corner, and the side list opened and closed with
// a swipe.
import { useEffect } from 'react';
import { Bot, Building2, ChartColumn, LayoutGrid, MonitorCog, Search } from 'lucide-react';
import { get, openMachine, openModal, openOffice, openUsage, selectAgent, set, useStore } from './store';
import { t } from './i18n';

const ICON = { size: 22, strokeWidth: 1.5 } as const;

/**
 * The places of the app, along the bottom edge. Shown by the stylesheet on
 * narrow screens only, and not inside a conversation, where the writing box
 * owns the bottom.
 */
export function TabBar() {
  const section = useStore((s) => s.section);
  const board = useStore((s) => s.boardId);
  const needs = useStore((s) => s.agents.filter((a) => a.status === 'waiting' || a.status === 'blocked').length);
  const working = useStore((s) => s.agents.filter((a) => a.running).length);
  const home = section === 'agents' && !board;
  return (
    <nav className="tabs-bar" aria-label={t('Sections')}>
      <button className={`tab ${home ? 'on' : ''}`} aria-current={home ? 'page' : undefined} onClick={() => selectAgent(null)}>
        <span className="tab-icon">
          <LayoutGrid {...ICON} />
          {needs > 0 && <span className="tab-badge mono">{needs}</span>}
        </span>
        <span>{t('Overview')}</span>
      </button>
      <button className={`tab ${section === 'office' ? 'on' : ''}`} aria-current={section === 'office' ? 'page' : undefined} onClick={openOffice}>
        <span className="tab-icon">
          <Building2 {...ICON} />
        </span>
        <span>{t('Office')}</span>
      </button>
      <button className="tab" onClick={() => set({ navOpen: true })}>
        <span className="tab-icon">
          <Bot {...ICON} />
          {working > 0 && <span className="tab-dot" />}
        </span>
        <span>{t('Agents')}</span>
      </button>
      <button className="tab" onClick={() => openModal({ kind: 'palette' })}>
        <span className="tab-icon">
          <Search {...ICON} />
        </span>
        <span>{t('Search')}</span>
      </button>
      <button className={`tab ${section === 'usage' ? 'on' : ''}`} aria-current={section === 'usage' ? 'page' : undefined} onClick={openUsage}>
        <span className="tab-icon">
          <ChartColumn {...ICON} />
        </span>
        <span>{t('Usage')}</span>
      </button>
      <button className={`tab ${section === 'machine' ? 'on' : ''}`} aria-current={section === 'machine' ? 'page' : undefined} onClick={openMachine}>
        <span className="tab-icon">
          <MonitorCog {...ICON} />
        </span>
        <span>{t('Machine')}</span>
      </button>
    </nav>
  );
}

/**
 * Open the side list by swiping in from the left edge, close it by swiping it
 * away. A swipe is short, quick and mostly sideways; anything else is a scroll
 * or a tap and is left alone. Surfaces that take touches of their own (the
 * terminal, the remote screen, a text box) are never read as a swipe.
 */
export function useDrawerSwipe() {
  useEffect(() => {
    let x0 = 0;
    let y0 = 0;
    let t0 = 0;
    let tracking = false;
    const start = (e: TouchEvent) => {
      tracking = false;
      if (e.touches.length !== 1 || window.innerWidth > 860) return;
      if (e.target instanceof Element && e.target.closest('canvas, .xterm, input, textarea, [role="dialog"], .menu')) return;
      const touch = e.touches[0];
      const open = get().navOpen;
      if (!open && (touch.clientX > 28 || get().modal)) return;
      x0 = touch.clientX;
      y0 = touch.clientY;
      t0 = Date.now();
      tracking = true;
    };
    const end = (e: TouchEvent) => {
      if (!tracking) return;
      tracking = false;
      const touch = e.changedTouches[0];
      const dx = touch.clientX - x0;
      const dy = touch.clientY - y0;
      if (Math.abs(dx) < 56 || Math.abs(dy) > Math.abs(dx) * 0.6 || Date.now() - t0 > 700) return;
      const open = get().navOpen;
      if (!open && dx > 0) set({ navOpen: true });
      else if (open && dx < 0) set({ navOpen: false });
    };
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchend', end, { passive: true });
    return () => {
      document.removeEventListener('touchstart', start);
      document.removeEventListener('touchend', end);
    };
  }, []);
}
