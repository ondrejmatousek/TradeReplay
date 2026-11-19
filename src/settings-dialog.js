// TradingView-like settings dialog for chart objects: tabs, live preview, Zrušit/Ok.
// Fields: {key,label,type:'color'|'text'|'number'|'select'|'checkbox'|'datetime'|'heading',options,min,max,step}.
// Fibonacci: 'fibLevels' (level grid), 'checkColor' {key,colorKey}, 'checkRange' {key,rangeKey}, 'selectPair' {keys,options:[a,b]}.
const esc=value=>String(value).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
export const utcInput=time=>new Date(time*1000).toISOString().slice(0,16);
export const parseUtcInput=value=>Date.parse(value+':00Z')/1000;

const selectHTML=(name,options,value)=>`<select name="${name}">${options.map(([v,l])=>`<option value="${esc(v)}" ${String(v)===String(value)?'selected':''}>${esc(l)}</option>`).join('')}</select>`;
const checkHTML=(field,value)=>`<label class="object-settings-check"><input type="checkbox" name="${field.key}" ${value?'checked':''}> ${esc(field.label)}</label>`;

function fieldHTML(field,value,values){
  if(field.type==='heading')return `<div class="object-settings-heading">${esc(field.label)}</div>`;
  if(field.type==='checkbox')return checkHTML(field,value);
  if(field.type==='fibLevels')return `<div class="fib-levels">${value.map((l,i)=>`<div class="fib-level"><input type="checkbox" name="fib-on-${i}" ${l.enabled?'checked':''} aria-label="Zobrazit úroveň ${i+1}"><input type="number" name="fib-value-${i}" value="${esc(l.value)}" step="any" min="-10" max="10" required aria-label="Hodnota úrovně ${i+1}"><input type="color" name="fib-color-${i}" value="${esc(l.color)}" aria-label="Barva úrovně ${i+1}"></div>`).join('')}</div>`;
  if(field.type==='checkColor')return `<div class="object-settings-row">${checkHTML(field,value)}<input type="color" name="${field.colorKey}" value="${esc(values[field.colorKey])}" aria-label="${esc(field.label)} – barva"></div>`;
  if(field.type==='checkRange')return `<div class="object-settings-row">${checkHTML(field,value)}<input type="range" name="${field.rangeKey}" min="0" max="100" step="1" value="${esc(values[field.rangeKey])}" aria-label="${esc(field.label)} – krytí"></div>`;
  if(field.type==='selectPair')return `<div class="object-settings-row"><span>${esc(field.label)}</span><span class="object-settings-pair">${field.keys.map((k,i)=>selectHTML(k,field.options[i],values[k])).join('')}</span></div>`;
  let control;
  if(field.type==='select')control=selectHTML(field.key,field.options,value);
  else if(field.type==='color')control=`<input type="color" name="${field.key}" value="${esc(value)}">`;
  else if(field.type==='text')control=`<input type="text" name="${field.key}" value="${esc(value??'')}" maxlength="200" required>`;
  else if(field.type==='datetime')control=`<input type="datetime-local" name="${field.key}" value="${esc(utcInput(value))}" required>`;
  else control=`<input type="number" name="${field.key}" value="${esc(value)}" ${field.min!==undefined?`min="${field.min}"`:''} ${field.max!==undefined?`max="${field.max}"`:''} step="${field.step??1}" required>`;
  return `<label class="object-settings-row"><span>${esc(field.label)}</span>${control}</label>`;
}

function readValues(form,tabs,base){
  const values={...base};
  for(const field of tabs.flatMap(tab=>tab.fields)){
    if(field.type==='fibLevels'){
      values[field.key]=values[field.key].map((_,i)=>({value:Number(form.elements[`fib-value-${i}`].value),color:form.elements[`fib-color-${i}`].value,enabled:form.elements[`fib-on-${i}`].checked}));
      continue;
    }
    if(field.type==='selectPair'){for(const k of field.keys)values[k]=form.elements[k].value;continue;}
    if(field.type==='checkColor')values[field.colorKey]=form.elements[field.colorKey].value;
    if(field.type==='checkRange')values[field.rangeKey]=Number(form.elements[field.rangeKey].value);
    const input=form.elements[field.key];if(!input)continue;
    if(['checkbox','checkColor','checkRange'].includes(field.type))values[field.key]=input.checked;
    else if(field.type==='number')values[field.key]=Number(input.value);
    else if(field.type==='datetime')values[field.key]=parseUtcInput(input.value);
    else values[field.key]=input.value;
  }
  return values;
}

export function openObjectSettings({title,tabs,values,onPreview,onApply,onCancel,extraAction,wide=false}){
  document.querySelector('dialog.object-settings')?.close();
  const dialog=document.createElement('dialog');dialog.className=wide?'object-settings wide':'object-settings';dialog.setAttribute('aria-label',title);
  dialog.innerHTML=`<form method="dialog"><header><h2>${esc(title)}</h2><button type="button" class="object-settings-close" aria-label="Zavřít">×</button></header>
    <nav class="object-settings-tabs">${tabs.map((tab,i)=>`<button type="button" data-tab="${i}" class="${i?'':'active'}">${esc(tab.label)}</button>`).join('')}</nav>
    ${tabs.map((tab,i)=>`<div class="object-settings-body" data-panel="${i}" ${i?'hidden':''}>${tab.fields.map(field=>fieldHTML(field,values[field.key],values)).join('')}</div>`).join('')}
    <p class="form-error" role="alert"></p>
    <footer>${extraAction?`<button type="button" class="object-settings-extra">${esc(extraAction.label)}</button>`:'<span></span>'}<div><button type="button" class="object-settings-cancel">Zrušit</button><button type="submit" class="object-settings-ok">Ok</button></div></footer></form>`;
  const form=dialog.querySelector('form'),error=dialog.querySelector('.form-error');
  let done=false;
  const finish=apply=>{
    if(done)return;done=true;
    if(apply){
      try{onApply(readValues(form,tabs,values));}
      catch(e){done=false;error.textContent=e.message;return;}
    }else onCancel?.();
    dialog.close();
  };
  dialog.querySelectorAll('[data-tab]').forEach(button=>button.onclick=()=>{
    dialog.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b===button));
    dialog.querySelectorAll('[data-panel]').forEach(panel=>panel.hidden=panel.dataset.panel!==button.dataset.tab);
  });
  form.addEventListener('input',()=>{
    error.textContent='';
    try{onPreview?.(readValues(form,tabs,values));}catch(e){error.textContent=e.message;}
  });
  form.onsubmit=e=>{e.preventDefault();finish(true);};
  dialog.querySelector('.object-settings-cancel').onclick=()=>finish(false);
  dialog.querySelector('.object-settings-close').onclick=()=>finish(false);
  dialog.addEventListener('cancel',e=>{e.preventDefault();finish(false);});
  dialog.addEventListener('close',()=>{if(!done){done=true;onCancel?.();}dialog.remove();});
  if(extraAction)dialog.querySelector('.object-settings-extra').onclick=()=>{
    try{extraAction.run(readValues(form,tabs,values));error.textContent=extraAction.done||'';}catch(e){error.textContent=e.message;}
  };
  document.body.append(dialog);dialog.showModal();
  return dialog;
}
