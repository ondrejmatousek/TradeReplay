// "A" and "L" buttons at the bottom of the price axis (like TradingView).
// A: back to the default view — automatic price scale, default candle width, newest candle at the right.
// A is lit only while that view is shown; zooming, scrolling or dragging the price axis switches it off.
// L: logarithmic price scale.
import { PriceScaleMode } from 'lightweight-charts';

export function mountChartScaleButtons({ container, chart, onReset, onChange, isDefault = () => chart.priceScale('right').options().autoScale !== false }) {
  const root = document.createElement('div'); root.className = 'chart-scale-buttons';
  const button = (label, title) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.title = title; b.setAttribute('aria-label', title); root.append(b); return b; };
  const auto = button('A', 'Automatické měřítko — výchozí zobrazení grafu');
  const log = button('L', 'Logaritmická cenová osa');
  root.addEventListener('pointerdown', e => e.stopPropagation());
  container.append(root);
  const scale = () => chart.priceScale('right');
  function sync() {
    const options = scale().options();
    const standard = isDefault();
    auto.classList.toggle('active', standard);auto.setAttribute('aria-pressed', String(standard));
    const isLog = options.mode === PriceScaleMode.Logarithmic;
    log.classList.toggle('active', isLog);log.setAttribute('aria-pressed', String(isLog));
    // Sit at the bottom of the price pane, inside the price axis.
    const bottom = chart.paneSize(0).height, width = scale().width();
    root.style.top = `${Math.max(0, bottom - 30)}px`; root.style.right = `${Math.max(0, (width - 52) / 2)}px`;
    root.hidden = !width;
  }
  auto.onclick = () => { scale().applyOptions({ autoScale: true }); onReset?.(); setTimeout(sync, 0); onChange?.(); };
  log.onclick = () => {
    const isLog = scale().options().mode === PriceScaleMode.Logarithmic;
    scale().applyOptions({ mode: isLog ? PriceScaleMode.Normal : PriceScaleMode.Logarithmic, autoScale: true });
    sync(); onChange?.();
  };
  // Dragging or double-clicking the axis changes autoScale without an event; re-check after input.
  const later = () => setTimeout(sync, 0);
  container.addEventListener('pointerup', later); container.addEventListener('wheel', later, { passive: true }); container.addEventListener('dblclick', later);
  const observer = new ResizeObserver(later); observer.observe(container);
  chart.timeScale().subscribeVisibleLogicalRangeChange(later);
  sync();
  return { sync, destroy() { observer.disconnect(); chart.timeScale().unsubscribeVisibleLogicalRangeChange(later); container.removeEventListener('pointerup', later); container.removeEventListener('wheel', later); container.removeEventListener('dblclick', later); root.remove(); } };
}
