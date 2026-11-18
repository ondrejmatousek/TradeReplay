// Drag handle under the chart (like TradingView pane separators): changes the chart area's
// height against the replay controls and journal below. The height is remembered per browser.
const KEY='tradeReplay.chartAreaHeight';
export const clampChartHeight=(height,viewport)=>Math.round(Math.max(420,Math.min(height,Math.max(420,viewport*2))));

export function mountChartResize(){
  const handle=document.querySelector('.chart-resize'),workspace=document.querySelector('.terminal-workspace');
  if(!handle||!workspace)return;
  try{const saved=Number(localStorage.getItem(KEY));if(saved>0)workspace.style.height=`${clampChartHeight(saved,innerHeight)}px`;}catch{}
  let drag=null;
  handle.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    e.preventDefault();
    drag={id:e.pointerId,y:e.clientY,height:workspace.getBoundingClientRect().height};
    handle.setPointerCapture(e.pointerId);handle.classList.add('dragging');
  });
  handle.addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId)return;
    workspace.style.height=`${clampChartHeight(drag.height+e.clientY-drag.y,innerHeight)}px`;
  });
  const end=e=>{
    if(drag?.id!==e.pointerId)return;
    drag=null;handle.classList.remove('dragging');
    try{localStorage.setItem(KEY,String(parseFloat(workspace.style.height)));}catch{}
  };
  handle.addEventListener('pointerup',end);handle.addEventListener('pointercancel',end);
  // Double-click returns to the default layout.
  handle.addEventListener('dblclick',()=>{workspace.style.height='';try{localStorage.removeItem(KEY);}catch{}});
  handle.addEventListener('keydown',e=>{
    if(!['ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();
    const height=clampChartHeight(workspace.getBoundingClientRect().height+(e.key==='ArrowDown'?20:-20),innerHeight);
    workspace.style.height=`${height}px`;try{localStorage.setItem(KEY,String(height));}catch{}
  });
}
