export function loginView(app,{api,onSuccess,esc,google=false}){
  app.innerHTML=`<main class="login-page"><form class="login-card"><span class="brand-mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18M7 15l4-5 4 3 5-8"/></svg></span><div class="eyebrow">TVŮJ PROSTOR PRO TRÉNINK</div><h1>Přihlášení</h1><p class="muted">Vrať se ke svým sessions a obchodům.</p><label>Uživatelské jméno<input name="username" autocomplete="username" maxlength="100" required autofocus></label><label>Heslo<input name="password" type="password" autocomplete="current-password" maxlength="256" required></label><div class="form-error" role="alert"></div><button class="button primary full" type="submit">Přihlásit se</button><p class="small-text muted">Účet ti vytvoří správce aplikace.</p></form></main>`;
  const form=app.querySelector('form');
  if(google){
    form.querySelector('label').insertAdjacentHTML('beforebegin',`<a class="button google-login full" href="/api/auth/google/start"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2.1H12v4h5.4a4.6 4.6 0 0 1-2 3v2.5h3.3c1.9-1.8 2.9-4.3 2.9-7.4Z"/><path fill="#34A853" d="M12 22c2.7 0 5-.9 6.7-2.4l-3.3-2.5c-.9.6-2 1-3.4 1-2.6 0-4.9-1.8-5.7-4.2H2.9v2.6A10 10 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.3 13.9A6 6 0 0 1 6 12c0-.7.1-1.3.3-1.9V7.5H2.9A10 10 0 0 0 2 12c0 1.6.3 3.1.9 4.5l3.4-2.6Z"/><path fill="#EA4335" d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9A9.7 9.7 0 0 0 12 2a10 10 0 0 0-9.1 5.5l3.4 2.6C7.1 7.7 9.4 5.9 12 5.9Z"/></svg>Pokračovat přes Google</a><div class="login-divider"><span>nebo heslem</span></div>`);
    form.querySelector('.small-text').textContent='Přes Google si při prvním přihlášení vytvoříš vlastní soukromý účet.';
  }
  if(new URLSearchParams(location.search).get('authError')==='google'){
    form.querySelector('.form-error').textContent='Google přihlášení se nezdařilo nebo bylo zrušené. Zkus to znovu.';
    history.replaceState(null,'',location.pathname);
  }
  form.onsubmit=async event=>{event.preventDefault();const button=form.querySelector('[type=submit]');button.disabled=true;form.querySelector('.form-error').textContent='';try{const result=await api('/auth/login',{username:form.username.value,password:form.password.value});form.password.value='';await onSuccess(result.user);}catch(error){form.querySelector('.form-error').textContent=error.message;form.password.value='';button.disabled=false;}};
}
