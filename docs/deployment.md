# Přihlášení po nasazení

Lokální spuštění `npm run dev` i `npm start` je výchozím režimem bez přihlášení a poslouchá jen na loopbacku. Přihlašování se zapíná explicitně **pouze pro nasazení** pomocí `TRADE_REPLAY_ENV=production`. Změna `NODE_ENV` sama tento přepínač nenahrazuje.

## Příprava účtů

Na serveru nastav stejné trvalé úložiště pro všechny příkazy. V interaktivním terminálu vytvoř dva samostatné účty:

```powershell
$env:TRADE_REPLAY_DATA_DIR='C:\TradeReplayData'
npm run user:create -- ondra
npm run user:create -- manzelka
```

Každé heslo se zadává skrytě a dvakrát. Minimum je 12 znaků; hesla nejsou argumenty procesu ani součástí zdrojového kódu. Neexistuje veřejná registrace ani výchozí heslo. SQLite obsahuje scrypt hash s náhodnou solí, nikoliv heslo.

## Spuštění nasazení

```powershell
$env:TRADE_REPLAY_ENV='production'
$env:APP_ORIGIN='https://replay.tvoje-domena.cz'
$env:TRADE_REPLAY_DATA_DIR='C:\TradeReplayData'
npm run build
npm start
```

Před Node server umísti HTTPS reverse proxy na stejném hostu, která zachová hlavičku Host a předá provoz na `127.0.0.1:4173`. Například Caddy:

```caddyfile
replay.tvoje-domena.cz {
    reverse_proxy 127.0.0.1:4173
}
```

Doména, DNS, veřejné nasazení a HTTPS certifikát nejsou touto změnou vytvořené. Ve veřejném prostředí musí být nastavený produkční přepínač i HTTPS origin; chybná konfigurace zastaví server. Vývojový Vite server není v produkčním režimu povolený. Node zůstává na loopbacku, veřejný provoz přijímá reverse proxy.

Přihlášený uživatel vidí pouze své sessions. Vlastnictví se ověřuje na serveru u čtení, úprav, obchodů i kopií; `ownerId` dodaný klientem se nepoužije. Tržní datasety a importy jsou společné. Oba účty mohou importovat data; administrátorské role zatím nejsou rozlišené. Sessions vytvořené lokálně bez vlastníka se v nasazení automaticky nikomu nepřiřadí a nejsou žádnému účtu zpřístupněné. Jejich případný převod vyžaduje vědomé přiřazení vlastníka před nasazením.

Přihlášení platí sedm dní. Token má 256 bitů náhodnosti, v databázi je pouze jeho SHA-256 hash. Cookie je `HttpOnly`, `Secure`, `SameSite=Strict`, s prefixem `__Host-`. Odhlášení serverový token zruší. POST vyžaduje správný Origin, server ověřuje Host. Přihlášení má omezení počtu pokusů a souběžných výpočtů hesla. Limity pokusů jsou pro tento jednoprocésový pilot v paměti a restart je resetuje; pro škálování na více instancí je potřeba společné úložiště limitů. Obnovení zapomenutého hesla e-mailem ani MFA nejsou implementované.

Ověřeno automatickými integračními testy: odmítnutí anonymních požadavků, přihlášení, vlastnictví, ochrana cizí session, izolace katalogu, fork, odhlášení, neplatný Origin/Host, limity pokusů a nezměněný lokální režim. Reálný HTTPS provoz a DNS se musí ověřit při konkrétním nasazení.

## Desetiletá historie

```powershell
npm run data:history
```

Příkaz stahuje posledních deset kalendářních let do dneška ze zdroje Dukascopy pro 32 instrumentů. Ukládá samostatné roční datasety, aby jedna session nemusela načítat deset let minutových cen. Mezi ročními datasety se replay automaticky nepřepíná; pro jiný rok vytvoř novou session. Raw denní soubory umožňují pokračovat po přerušení. Počet uložených úseků, chyby a konkrétní nedostupné dny jsou v `data/history-import-status.json` a průběh je viditelný v Datové knihovně. Žádné svíčky se nedoplňují uměle. Prázdné pracovní dny jsou uvedené jako omezení pokrytí, ne jako úplná historie.

Po pádu nejdřív ověř, že PID v `data/history-import.lock` už neběží; teprve potom odstraň tento konkrétní zámek a spusť příkaz znovu. Aktuální den je nový časový snímek, nikoli neměnná denní cache. Potřebný prostor je řádově desítky GB. Pod 10 GB volného místa se import zastaví. Zálohuj celé trvalé úložiště včetně SQLite; u živé databáze použij SQLite backup, případně server před kopírováním zastav.

Futures jsou výslovně označené jako omezené zdrojem: dostupný TradingView 1m feed při ověření 4. 11. 2026 neposkytoval data před 25. 10. 2026. Desetiletou futures historii proto tento příkaz netvrdí ani nenahrazuje CFD. MNQ a MES navíc začaly obchodovat až [6. května 2019](https://www.cmegroup.com/media-room/press-releases/2019/5/06/cme_group_announceslaunchofnewmicroe-miniequityindexfutures.html). Starší skutečné futures vyžadují další zdroj, například [CME DataMine](https://www.cmegroup.com/datamine.html), a samostatná pravidla kontinuity/rollu.


## Připravené nasazení na Linux VPS přes Docker Compose

V projektu je Dockerfile (Node 24), `compose.yaml` a `deploy/Caddyfile`. Obě služby používají host networking na Linuxu: aplikace zůstává na loopbacku 4173, Caddy obslouží HTTPS domény. Připrav doporučeně 8 GB RAM a nejméně 80 GB SSD. Lokálně není Docker dostupný, takže kontejnerový build a vydání certifikátu je nutné ověřit na zvoleném serveru. Lokální Node build, testy a HTTP startup se ověřují samostatně.

Export pro přenos vytvoří:

```powershell
node scripts/export-deployment.mjs
```

Výsledkem je adresář `data/deployment-exports/<čas>/` s aplikací, konzistentním SQLite backupem a katalogovanými cenovými soubory. Pracovní raw cache, QA databáze a soubory `.env` se neexportují. Aktivní přihlašovací tokeny jsou z kopie odstraněné; lokální databáze se nemění. Export používá hardlinky, kde jsou dostupné, jinak kopie. Při přenosu na server se nahrají běžné soubory. Účty ani hesla se nevytvářejí automaticky.

Po objednání serveru a přenosu exportu do `/srv/tradereplay` (s nainstalovaným Docker Engine a Compose pluginem) nastav skutečnou doménu v `deploy/production.env` podle vzoru. Data připoj přes absolutní `DATA_DIR=/srv/tradereplay/data`; adresář a soubory musí být zapisovatelné pro UID/GID 1000, pod kterým běží Node kontejner.

```sh
cd /srv/tradereplay
cp deploy/production.env.example deploy/production.env
# Uprav DOMAIN a DATA_DIR na skutečné hodnoty.
sudo chown -R 1000:1000 /srv/tradereplay/data
docker compose --env-file deploy/production.env build app
docker compose --env-file deploy/production.env run --rm -it app npm run user:create -- ondra
docker compose --env-file deploy/production.env run --rm -it app npm run user:create -- manzelka
docker compose --env-file deploy/production.env up -d
docker compose --env-file deploy/production.env ps
```

Doménové DNS musí směřovat na tento server a porty 80/443 musí být přístupné pro HTTPS. Změny firewallu, instalace Dockeru a DNS patří do konkrétního nasazení, nikoli k již provedeným lokálním úpravám. Přihlašování i oddělení sessions jsou v produkční konfiguraci povinné. Před prvním přihlášením ověř HTTPS a po přihlášení proveď založení a obnovení session pod oběma účty.

## Výběr data při založení session

Formulář zobrazuje celou uloženou historii vybraného instrumentu, období řadí vzestupně a změnou data automaticky vybírá správný dataset. Přímé otevření z konkrétní datové karty zachovává tuto kartu. Pokud je mezi ročními soubory krátká mezera přes svátek/víkend, datum se viditelně posune na následující dostupné otevření. Roční soubory se zatím automaticky nespojují během běžícího replaye.
