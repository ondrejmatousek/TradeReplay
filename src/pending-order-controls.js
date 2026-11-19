// HTML labels on the price axis for orders: a pending limit can be cancelled with ×,
// an open trade shows "Vstup" with its running P/L and × closes it at the current price.
// An open trade whose stop is not yet at entry also gets a small "BE" button on its SL line.
const closeIcon='<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m3 3 6 6m0-6-6 6"/></svg>';
export class PendingOrderControls {
  constructor({container,chart,series,onCancel,onClose,onBreakeven,spec,formatMoney=v=>v.toFixed(2)}) {
    Object.assign(this,{container,chart,series,onCancel,onClose,onBreakeven,spec,formatMoney});this.items=new Map();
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
  syncBreakeven(item){
    const {order}=item,show=order.status==='open'&&Number.isFinite(order.stop)&&order.stop!==order.entry&&!!this.onBreakeven;
    if(!show){item.be?.remove();item.be=null;return;}
    if(!item.be){
      const be=document.createElement('button');be.type='button';be.className='breakeven-button';be.textContent='BE';
      be.onclick=async()=>{
        if(be.getAttribute('aria-disabled')==='true'||be.dataset.busy)return;be.dataset.busy='1';
        try{await this.onBreakeven(item.order.id);}finally{delete be.dataset.busy;}
      };
      this.root.append(be);item.be=be;
    }
    // Moving the stop to entry is only valid while the trade is in profit.
    const ready=order.canBreakeven!==false;
    item.be.setAttribute('aria-disabled',String(!ready));
    const label=ready?'Posunout stop-loss na cenu vstupu (breakeven)':'Breakeven jde nastavit, až je obchod v zisku';
    item.be.title=label;item.be.setAttribute('aria-label',label);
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
      // Close to the entry label, step left of it so neither covers the other.
      const shift=!el.hidden&&entryY!==null&&Math.abs(y-entryY)<22?el.offsetWidth+4:0;
      if(!be.hidden){const top=`${y}px`,offset=`${right+2+shift}px`;if(be.style.top!==top)be.style.top=top;if(be.style.right!==offset)be.style.right=offset;}
    }
  }
  destroy(){cancelAnimationFrame(this.frame);this.root.remove();this.items.clear();}
}
