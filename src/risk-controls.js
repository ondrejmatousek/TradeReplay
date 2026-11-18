const settingsIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6"/></svg>';
const displayNumber=n=>new Intl.NumberFormat('cs-CZ',{maximumFractionDigits:2}).format(n);
const dollars=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(n);

export function riskButtonHTML(id) {
  return `<button id="${id}" type="button" class="risk-trigger" data-risk-trigger aria-haspopup="dialog" aria-expanded="false" aria-label="Nastavit riziko na stop-loss"><span class="risk-trigger-title">Riziko na SL</span><strong data-risk-label>1 %</strong>${settingsIcon}</button>`;
}

export class RiskControls {
  constructor({form,getEquity,onChange,onOpen}){
    Object.assign(this,{form,getEquity,onChange,onOpen});
    try {
      const pref=JSON.parse(localStorage.getItem('tradeReplay.riskPreference'));
      if(pref && ['usd','percent'].includes(pref.mode) && Number.isFinite(pref.value) && pref.value>0 && (pref.mode!=='percent' || pref.value<=100)){
        form.elements.riskMode.value=pref.mode;form.elements.riskValue.value=pref.value;
      }
    }catch{}
    this.buttons=[...document.querySelectorAll('[data-risk-trigger]')];
    this.buttons.forEach(button=>button.onclick=()=>this.open(button));
    this.outside=e=>{if(this.popup && !this.popup.contains(e.target) && !this.buttons.some(b=>b.contains(e.target)))this.close(false);};
    this.key=e=>{if(this.popup && e.key==='Escape'){e.preventDefault();e.stopPropagation();this.close();}};
    this.reposition=()=>this.position();
    document.addEventListener('pointerdown',this.outside);document.addEventListener('keydown',this.key,true);
    window.addEventListener('resize',this.reposition);window.addEventListener('scroll',this.reposition,true);
    this.sync();
  }
  destroy(){this.close(false);document.removeEventListener('pointerdown',this.outside);document.removeEventListener('keydown',this.key,true);window.removeEventListener('resize',this.reposition);window.removeEventListener('scroll',this.reposition,true);}
  sync(){
    const mode=this.form.elements.riskMode.value,value=Number(this.form.elements.riskValue.value);
    this.buttons.forEach(b=>{b.querySelector('[data-risk-label]').textContent=mode==='percent'?`${displayNumber(value)} %`:`${displayNumber(value)} USD`;});
  }
  open(button){
    if(this.popup && this.anchor===button){this.close();return;}
    this.close(false);this.onOpen?.();this.anchor=button;
    this.mode=this.form.elements.riskMode.value;this.value=Number(this.form.elements.riskValue.value);
    this.popup=document.createElement('div');this.popup.className='risk-popover';this.popup.setAttribute('role','dialog');this.popup.setAttribute('aria-label','Nastavení rizika na stop-loss');
    document.body.append(this.popup);this.render();this.buttons.forEach(b=>b.setAttribute('aria-expanded',String(b===button)));
    this.popup.querySelector('[data-risk-mode].active').focus();
  }
  close(focus=true){
    if(!this.popup)return;
    this.popup.remove();this.popup=null;this.buttons.forEach(b=>b.setAttribute('aria-expanded','false'));
    if(focus && this.anchor?.isConnected)this.anchor.focus();
  }
  position(){
    if(!this.popup || !this.anchor?.isConnected)return;
    const anchor=this.anchor.getBoundingClientRect(),rect=this.popup.getBoundingClientRect(),padding=12;
    const left=Math.max(padding,Math.min(anchor.left,window.innerWidth-rect.width-padding));
    const fitsBelow=window.innerHeight-anchor.bottom>=rect.height+padding;
    const top=Math.max(padding,Math.min(fitsBelow?anchor.bottom+8:anchor.top-rect.height-8,window.innerHeight-rect.height-padding));
    this.popup.style.left=`${left}px`;this.popup.style.top=`${top}px`;
  }
  render(){
    const presets=this.mode==='percent'?[0.25,0.5,1,2]:[50,100,250,500];
    const equity=this.getEquity(),budget=this.mode==='percent'?equity*this.value/100:this.value;
    this.popup.innerHTML=`<div class="risk-popover-header"><strong>Riziko na stop-loss</strong><button type="button" data-risk-close aria-label="Zavřít nastavení rizika">×</button></div><div class="risk-unit-tabs" role="group" aria-label="Jednotka rizika"><button type="button" data-risk-mode="percent" aria-pressed="${this.mode==='percent'}" class="${this.mode==='percent'?'active':''}">Procenta %</button><button type="button" data-risk-mode="usd" aria-pressed="${this.mode==='usd'}" class="${this.mode==='usd'?'active':''}">Částka USD</button></div><div class="risk-presets" role="group" aria-label="Rychlá volba rizika">${presets.map(v=>`<button type="button" data-risk-preset="${v}" aria-pressed="${v===this.value}" class="${v===this.value?'selected':''}">${displayNumber(v)}${this.mode==='percent'?' %':' $'}</button>`).join('')}</div><form class="risk-custom-form"><label>Vlastní riziko <span>${this.mode==='percent'?'% equity':'USD'}</span><input type="number" name="customRisk" aria-label="Vlastní riziko" min="0.01" step="0.01" ${this.mode==='percent'?'max="100"':''} value="${this.value}" required></label><button type="submit">Použít</button></form><p class="risk-budget-line">${dollars(budget)} na SL · equity ${dollars(equity)}</p><p class="risk-popover-note">Loty se dopočítají podle vzdálenosti vstupu a SL. Gap může plánovanou ztrátu překročit.</p><div class="risk-popover-error" role="alert"></div>`;
    this.popup.querySelector('[data-risk-close]').onclick=()=>this.close();
    this.popup.querySelectorAll('[data-risk-mode]').forEach(b=>b.onclick=()=>{
      const next=b.dataset.riskMode;if(next===this.mode)return;
      this.value=Number((next==='usd'?equity*this.value/100:this.value/equity*100).toFixed(2));
      if(!Number.isFinite(this.value) || this.value<=0)this.value=next==='usd'?100:1;
      this.mode=next;this.render();
    });
    this.popup.querySelectorAll('[data-risk-preset]').forEach(b=>b.onclick=()=>this.apply(Number(b.dataset.riskPreset)));
    const form=this.popup.querySelector('form');
    form.onsubmit=e=>{e.preventDefault();this.apply(Number(form.elements.customRisk.value));};
    form.elements.customRisk.oninput=()=>{
      const v=Number(form.elements.customRisk.value);const amount=this.mode==='percent'?equity*v/100:v;
      if(Number.isFinite(v) && v>0)this.value=v;
      this.popup.querySelector('.risk-budget-line').textContent=`${dollars(amount)} na SL · equity ${dollars(equity)}`;
    };
    this.position();
  }
  apply(value){
    if(!Number.isFinite(value) || value<=0 || (this.mode==='percent' && value>100) || (this.mode==='usd' && value>this.getEquity())){
      this.popup.querySelector('.risk-popover-error').textContent='Zvol kladné riziko nejvýše do aktuální equity.';return;
    }
    this.form.elements.riskMode.value=this.mode;this.form.elements.riskValue.value=value;
    try{localStorage.setItem('tradeReplay.riskPreference',JSON.stringify({mode:this.mode,value}));}catch{}
    this.sync();this.onChange?.();this.close();
  }
}
