// HTML labels on the price axis for orders: a pending limit can be cancelled with ×,
// an open trade shows "Vstup" with its running P/L and × closes it at the current price.
// An open trade also gets an "SL" label on its stop line with a BE button (and a way back).
const closeIcon='<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m3 3 6 6m0-6-6 6"/></svg>';
export class PendingOrderControls {
  constructor({container,chart,series,onCancel,onClose,onBreakeven,onRestoreStop,spec,formatMoney=v=>v.toFixed(2)}) {
    Object.assign(this,{container,chart,series,onCancel,onClose,onBreakeven,onRestoreStop,spec,formatMoney});this.items=new Map();
    this.root=document.createElement('div');this.root.className='pending-order-controls';container.append(this.root);
    this.root.addEventListener('pointerdown',e=>e.stopPropagation());
  }
  setOrders(orders) {
    const key=order=>`${order.id}:${order.status}`;
    for(const [id,item] of this.items)if(!orders.some(t=>key(t)===id)){item.el.remove();item.be?.remove();this.items.delete(id);}
    for(const order of orders){
      let item=this.items.get(key(order));
      const open=order.status==='open';
      if(!item){
        const el=document.createElement('div');el.className=`pending-order-label${open?' open-trade-label':''}`;
        const title=document.createElement('span');title.textContent=open?'Vstup':'Limit';
        const result=document.createElement('b');result.className='open-trade-pnl';
        const button=document.createElement('button');button.type='button';button.innerHTML=closeIcon;
        button.onclick=async()=>{
          if(button.disabled)return;button.disabled=true;
          try{await (item.order.status==='open'?this.onClose:this.onCancel)(item.order.id);}finally{button.disabled=false;}
        };
        el.append(title,...(open?[result]:[]),button);this.root.append(el);
        item={el,button,result};this.items.set(key(order),item);
      }
      item.order=order;
      this.syncBreakeven(item);
      const side=order.side==='buy'?'Buy':'Sell',price=order.entry.toFixed(this.spec?.precision??5);
      if(open){
        const value=order.livePnl??0;
        item.result.textContent=`${value>=0?'+':''}${this.formatMoney(value)}`;
        item.el.classList.toggle('negative',value<0);
      }
      const label=open?`Ukončit ${side} obchod z ${price} za aktuální cenu`:`Zrušit ${side} Limit na ${price}`;
      item.button.setAttribute('aria-label',label);item.button.title=label;
    }
    this.render();
  }
  render(){
    this.position();
    // Price-axis zoom and chart autoscaling can change coordinates without a
    // time-range event. Track them while an order label is visible.
    if(this.items.size && !this.frame)this.frame=requestAnimationFrame(()=>{this.frame=null;this.render();});
    if(!this.items.size){cancelAnimationFrame(this.frame);this.frame=null;}
  }
  // SL label of an open trade: "SL" with a BE button side by side; once the stop is at entry,
  // "SL · BE" with a button that returns the stop to its original price.
  syncBreakeven(item){
    const {order}=item,show=order.status==='open'&&Number.isFinite(order.stop)&&!!this.onBreakeven;
    if(!show){item.be?.remove();item.be=null;return;}
    if(!item.be){
      const be=document.createElement('div');be.className='stop-order-label';
      const title=document.createElement('span'),button=document.createElement('button');button.type='button';
      be.append(title,button);
      button.onclick=async()=>{
        if(button.getAttribute('aria-disabled')==='true'||button.dataset.busy)return;button.dataset.busy='1';
        try{await (item.order.stop===item.order.entry?this.onRestoreStop:this.onBreakeven)(item.order.id);}finally{delete button.dataset.busy;}
      };
      this.root.append(be);item.be=be;item.beTitle=title;item.beButton=button;
    }
    const atEntry=order.stop===order.entry,hasOriginal=atEntry&&Number.isFinite(order.initialStop)&&!!this.onRestoreStop;
    // The original stop can come back only while price is still on the right side of it.
    const canRestore=hasOriginal&&order.canRestore!==false;
    const precision=this.spec?.precision??5;
    item.be.classList.toggle('at-entry',atEntry);
    item.beTitle.textContent=atEntry?'SL · BE':'SL';
    item.beButton.hidden=atEntry&&!hasOriginal;
    item.beButton.textContent=atEntry?'Zpět':'BE';
    // Moving the stop to entry is only valid while the trade is in profit.
    const ready=atEntry?canRestore:order.canBreakeven!==false;
    item.beButton.setAttribute('aria-disabled',String(!ready));
    const label=atEntry?(canRestore?`Vrátit stop-loss na původní cenu ${order.initialStop.toFixed(precision)}`:'Původní stop-loss je už za aktuální cenou')
      :ready?'Posunout stop-loss na cenu vstupu (breakeven)':'Breakeven jde nastavit, až je obchod v zisku';
    item.beButton.title=label;item.beButton.setAttribute('aria-label',label);
  }
  position(){
    const bottom=this.chart.paneSize(0).height, right=this.chart.priceScale('right').width();
    for(const {el,order} of this.items.values()){
      const y=this.series.priceToCoordinate(order.entry);el.hidden=y===null || y<12 || y>bottom-12;
      if(!el.hidden){const top=`${y}px`,offset=`${right+2}px`;if(el.style.top!==top)el.style.top=top;if(el.style.right!==offset)el.style.right=offset;}
    }
    for(const {be,order,el} of this.items.values()){
      if(!be)continue;
      const y=this.series.priceToCoordinate(order.stop),entryY=this.series.priceToCoordinate(order.entry);
      be.hidden=y===null || y<10 || y>bottom-10;
      // Close to the entry label (always so at breakeven), sit left of it so neither covers the other.
      const shift=!el.hidden&&entryY!==null&&Math.abs(y-entryY)<22?el.offsetWidth+4:0;
      if(!be.hidden){const top=`${y}px`,offset=`${right+2+shift}px`;if(be.style.top!==top)be.style.top=top;if(be.style.right!==offset)be.style.right=offset;}
    }
  }
  destroy(){cancelAnimationFrame(this.frame);this.root.remove();this.items.clear();}
}
