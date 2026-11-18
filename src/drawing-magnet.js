// Search only the candles already revealed by replay, using screen distances so
// snapping behaves consistently at every zoom level and price scale.
export function candleSnap(data, index, x, y, toX, toY, radius = 18) {
  let closest = null, distance = radius;
  for (let i = Math.max(0,index-1); i <= Math.min(data.length-1,index+1); i++) {
    const cx = toX(i); if (cx === null) continue;
    for (const price of [data[i].open,data[i].high,data[i].low,data[i].close]) {
      const cy = toY(price); if (cy === null) continue;
      const delta = Math.hypot(cx-x,cy-y);
      if (delta <= distance) { distance = delta; closest = {index:i,price,x:cx,y:cy}; }
    }
  }
  return closest;
}
