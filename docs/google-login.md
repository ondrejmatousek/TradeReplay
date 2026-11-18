# Přihlášení přes Google

Google přihlášení je dostupné pouze v nasazeném režimu. Uživateli stačí tlačítko „Pokračovat přes Google“ a výběr jeho Google účtu. Nová ověřená Google identita vytvoří vlastní soukromý účet bez přístupu k cizím sessions. Předem schválené e-maily nejsou potřeba.

Existující uživatel se nejdřív přihlásí dosavadním heslem a nahoře zvolí „Propojit Google“. Po propojení může tlačítkem Google otevírat původní účet a jeho sessions. Shodná e-mailová adresa sama o sobě účty neslučuje. Jednu Google identitu ani jeden lokální účet nelze přiřadit k více různým protějškům.

Veřejně vytvořené Google účty mohou používat společnou datovou knihovnu a spravovat vlastní backtesty. Importy do společné knihovny mohou spouštět jen operátorské účty vytvořené správcem přes `user:create`; propojení s Google toto oprávnění zachovává.

## Jednorázové nastavení správce

Podle [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) vytvoř projekt v Google Cloud Console a nastav Google Auth Platform:

1. Branding: název TradeReplay a kontaktní e-mail správce.
2. Audience: External pro osobní Google účty.
3. Data Access: pouze `openid`, `email`, `profile`.
4. Clients: OAuth klient typu **Web application**.
5. Authorized redirect URI musí přesně odpovídat:

```text
https://tradereplay.138-2-189-34.sslip.io/api/auth/google/callback
```

Client ID a Client Secret vlož pouze na server do `deploy/production.env`:

```dotenv
GOOGLE_CLIENT_ID=client-id-z-google-console
GOOGLE_CLIENT_SECRET=client-secret-z-google-console
```

Secret neposílej do chatu, do zdrojového kódu ani do webového prohlížeče aplikace. Stažený JSON s klientem může zůstat v zabezpečeném lokálním adresáři; nasazovací nástroj přečte potřebné hodnoty bez jejich vypisování. Potom znovu vytvoř kontejner aplikace se stejným datovým diskem. Stav zapnutí je v `/api/auth` jako `google: true`. Bez konfigurace tlačítko není nabízené a dosavadní přihlášení heslem funguje dál. Lokální režim přihlášení nevyžaduje.

## Bezpečnost toku

Server používá oficiální `google-auth-library`, Authorization Code flow s PKCE S256, náhodné state i nonce a desetiminutovou jednorázovou vazbu na prohlížeč. Ověřuje podpis a audience ID tokenu přes knihovnu a ověřený e-mail, subjekt a nonce před založením relace. Přístupové a obnovovací tokeny Google se neukládají. Propojení se stávajícím účtem vyžaduje přihlášený same-origin POST a stále platnou původní relaci při dokončení. Výsledná přihlašovací cookie má stejně jako přihlášení heslem Secure, HttpOnly a SameSite=Strict; dočasná OAuth cookie používá SameSite=Lax kvůli návratu od Google.

Bez skutečného klienta z Google Console lze ověřit aplikační tok testy a vzhled tlačítka, ne skutečné přihlášení uživatele u Google. Aktivaci je nutné dokončit reálným průchodem po nastavení klienta.
