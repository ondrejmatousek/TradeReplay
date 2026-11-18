// HTML labels on the price axis for orders: a pending limit can be cancelled with ×,
// an open trade shows "Vstup" with its running P/L and × closes it at the current price.
const closeIcon='<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m3 3 6 6m0-6-6 6"/></svg>';
export class PendingOrderControls {
  constructor({container,chart,series,onCancel,onClose,spec,formatMoney=v=>v.toFixed(2)}) {
    Object.assign(this,{container,chart,series,onCancel,onClose,spec,formatMoney});this.items=new Map();
    this.root=document.createElement('div');this.root.className='pending-order-controls';container.append(this.root);
    this.root.addEventListener('pointerdown',e=>e.stopPropagation());
  }
  setOrders(orders) {
    const key=order=>`${order.id}:${order.status}`;
    for(const [id,item] of this.items)if(!orders.some(t=>key(t)===id)){item.el.remove();this.items.delete(id);}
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
  position(){
    const bottom=this.chart.paneSize(0).height, right=this.chart.priceScale('right').width();
    for(const {el,order} of this.items.values()){
      const y=this.series.priceToCoordinate(order.entry);el.hidden=y===null || y<12 || y>bottom-12;
      if(!el.hidden){const top=`${y}px`,offset=`${right+2}px`;if(el.style.top!==top)el.style.top=top;if(el.style.right!==offset)el.style.right=offset;}
    }
  }
  destroy(){cancelAnimationFrame(this.frame);this.root.remove();this.items.clear();}
}
