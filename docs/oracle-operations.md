# TradeReplay na Oracle Cloud

Produkční adresa: https://tradereplay.138-2-189-34.sslip.io/

Při nasazení 6. 11. 2026 bylo přeneseno a podle SHA-256 ověřeno všech 405 katalogovaných datasetů. Přes veřejné HTTPS bylo ověřeno přihlášení obou účtů a načtení historie US100, GBP/AUD a XAU/USD z roku 2016. Podpora Google OAuth je nasazená; skutečné Google přihlášení se aktivuje až dodáním Client ID a Client Secret podle [google-login.md](google-login.md).

Server: Ubuntu 24.04 ARM64, `138.2.189.34`, SSH uživatel `ubuntu`, aplikace v `/srv/tradereplay`. Docker Compose spouští Node aplikaci na loopbacku 4173 a Caddy na portech 80/443. HTTPS certifikáty obnovuje Caddy automaticky; jeho úložiště je trvalý Docker volume.

Účty `ondra` a `manzelka` mají oddělené sessions. Dvě původní lokální sessions byly přiřazeny účtu `ondra` pouze v produkční kopii databáze. Lokální aplikace zůstává bez přihlašování. Přístupové údaje jsou pouze v lokálním souboru `data/oracle-ssh/accounts.json`, adresář má omezená oprávnění. Do dokumentace ani repozitáře hesla nepatří.

## Kontrola služby na serveru

```sh
cd /srv/tradereplay
sudo docker compose --env-file deploy/production.env ps
sudo docker compose --env-file deploy/production.env logs --tail=40 app
sudo docker compose --env-file deploy/production.env logs --tail=40 caddy
```

Veřejná kontrola: `https://tradereplay.138-2-189-34.sslip.io/api/health`. Očekávaný výsledek obsahuje `status: ok` a `mode: deployment`.

## Data

Trvalá databáze a datasetové soubory jsou v `/srv/tradereplay/data`. Data nejsou součástí kontejnerového obrazu. Dokončený přenos a shodu všech SHA-256 zaznamenává `data/deployment-verification.json`; jeho nepřítomnost znamená, že tento závěrečný krok ještě není potvrzený. Přenos cenových souborů nepřepisuje produkční databázi ani rozehrané sessions.

Oracle firewall i systémový firewall povolují pro web TCP 80/443. SSH používá TCP 22. Aplikace nevystavuje port 4173 veřejně. Bezplatná DNS adresa obsahuje IP serveru; při změně veřejné IP je potřeba upravit adresu v `deploy/production.env` a přístupovou adresu uživatelů.

## Sdílené úložiště svíček a TradeStats

Od 20. 11. 2026 TradeReplay čte svíčky ze společného úložiště `/srv/marketdata` (MarketData: `catalog.sqlite`, `datasets/`, `raw/`, vlastník uid 1000), připojeného do kontejneru jako `/app/market` (`MARKET_DIR`, `MARKET_DATA_DIR` v `production.env`). Původních 405 datasetů bylo do úložiště hardlinkováno (bez místa navíc), datasety všech sessions jsou připnuté. Původní katalog v `tradereplay.sqlite` a soubory v `data/datasets` už aplikace nepoužívá; smazat je jde až po pár dnech bez problémů.

TradeStats běží jako služba `tradestats` v profilu `stats` na https://tradestats.138-2-189-34.sslip.io veřejně bez přihlášení (basic auth byl 20. 11. 2026 odstraněn; zbylé `TRADESTATS_USER` a `TRADESTATS_PASSWORD_HASH` v `production.env` se už nepoužívají). Úložiště čte jen pro čtení, cache je v `/srv/tradestats-cache`. Compose příkazy pro všechny služby: `sudo docker compose --env-file deploy/production.env --profile stats …`.

Data doplňuje systemd timer `marketdata-update.timer` denně v 05:30 UTC (`docker run marketdata:latest update`, jen uzavřené dny UTC). TradeStats nová data načte sám: každých 10 minut porovná katalog a při změně je na pozadí přenačte (restart není potřeba). Starší měsíce s dírou opraví `sudo docker run --rm -v /srv/marketdata:/data marketdata:latest repair --instruments EURUSD --from RRRR-MM-01 --to RRRR-MM-01` (nejdřív s `--dry-run`); před zápisem zazálohuj katalog do `/srv/marketdata-backups` (vlastník uid 1000). Kontrola: `sudo journalctl -u marketdata-update`, `sudo docker run --rm -v /srv/marketdata:/data marketdata:latest status`, výsledek posledního běhu v `/srv/marketdata/status.json`. Nasazení a návrat zpět popisuje `deploy/oracle/README.md` v repozitáři MarketData.

## Plánované další kroky

Pravidelné zálohy mimo server zatím nejsou nakonfigurované. Původní export a historická data zůstávají na lokálním počítači. Samotná týdenní aktualizace nechrání Always Free instanci před případným odebráním Oracle podle pravidel neaktivity.

## Aktualizace kódu

Kód se aktualizuje bez zásahu do `data/` a `deploy/production.env`: před nahráním se uloží záloha kódu a SQLite do `/srv/tradereplay-backups/`, pak `docker compose --env-file deploy/production.env build app` a `up -d app`. Poslední aktualizace 12. 11. 2026 (historie svíček před začátkem session, nový výchozí rozsah session, setup 1:1 jako v TradingView, COT a volume profile); zálohy `code-20261112T195537Z.tgz` a `backup-20261112T195537Z.sqlite`. Návrat: rozbalit zálohu kódu do `/srv/tradereplay` a znovu `build app` + `up -d app`. Hlášku „Cannot open directory /etc/ssl/certs“ v logu lze ignorovat; Node použije vestavěné certifikáty a odchozí HTTPS funguje.

13. 11. 2026: Shift pro vodorovné kreslení a posuny, nastavení nákresu s cenou na cenové ose; zálohy `code-20261113T094826Z.tgz` a `backup-20261113T094826Z.sqlite`.

13. 11. 2026 odpoledne: Fixed Range Volume Profile kreslený dvěma kliknutími s linkou za myší, nad svíčkami, dvojklik otevře nastavení, výchozí počet řádků; zálohy `code-20261113T112948Z.tgz` a `backup-20261113T112948Z.sqlite`. Pozor: `docker compose exec -T` v `ssh … bash -s` spotřebuje zbytek skriptu ze stdin, přidej `</dev/null`.

13. 11. 2026 12:00 UTC: výběr Fixed Range Volume Profile kliknutím a mazání klávesou Delete; zálohy `code-20261113T120049Z.tgz` a `backup-20261113T120049Z.sqlite`.

13. 11. 2026 12:02 UTC: legenda indikátorů jako text v levém horním rohu grafu (tlačítka při najetí); zálohy `code-20261113T120226Z.tgz` a `backup-20261113T120226Z.sqlite`.

13. 11. 2026 12:13 UTC: nastavení trendovky/čar/zón (styl, prodloužení, statistiky, souřadnice), FRVP s tažením rohů a dialogem jako v TradingView, výraznější FRVP, táhlo výšky grafu; zálohy `code-20261113T121256Z.tgz` a `backup-20261113T121256Z.sqlite`.

13. 11. 2026 12:25 UTC: oprava roztaženého dialogu nastavení (height:fit-content).

13. 11. 2026 12:22 UTC: hrany FRVP procházejí středem (knotem) první a poslední svíčky.

13. 11. 2026 12:35 UTC: aktuální svíčka (podle TF grafu, s dnem v týdnu a časem do uzavření) v liště replaye; zálohy v /srv/tradereplay-backups.

13. 11. 2026 12:36 UTC: ovládání replaye uprostřed lišty.

13. 11. 2026 12:45 UTC: společná historie Ctrl+Z pro nákresy a FRVP.

13. 11. 2026 12:55 UTC: Ctrl+Z i pro indikátory (přidání, odebrání, nastavení, viditelnost).

13. 11. 2026 12:58 UTC: mazání session z dashboardu (POST /api/sessions/:id/delete, jen vlastník).

13. 11. 2026 13:01 UTC: vybraný setup ukazuje TP, vstup a SL na cenové ose.

13. 11. 2026 13:10 UTC: setupy Long/Short bez rámečků zón, jen dělicí čára vstupu.

13. 11. 2026 13:20 UTC: štítek Vstup u otevřeného obchodu s průběžným P/L a křížkem pro okamžité uzavření.

14. 11. 2026: aktivní kreslicí nástroj má přednost před existujícími objekty (long/short lze vložit do obdélníku).

14. 11. 2026: Ctrl+Z i na české klávesnici, středové úchyty obdélníku, menší kroužek magnetu.

14. 11. 2026: úchyty ve všech rozích a středech hran obdélníku, plynulé přepnutí TF (historie se načte před přepnutím).

14. 11. 2026: nové kreslicí nástroje (čáry, Fibonacci, tvary, anotace, měření), šablony indikátorů s oblíbenými na liště, TF 30m, popisky setupu jen u vybraného.

14. 11. 2026: okno Indikátory v rozložení TradingView (hledání, sekce, oblíbené), tlačítko bez počtu, sbalitelná legenda.

14. 11. 2026: rychlé přepínání TF — diskový cache agregovaných svíček (data/aggregates), cache seznamu datasetů, první dávka historie 250 svíček a zbytek na pozadí.

14. 11. 2026: COT indikátor — režimy COT Index (26/52/156 t), čisté pozice, open interest; obrácení vůči páru; zveřejnění pátek 20:30 UTC (svátky pondělí); COT pro XAGUSD.

14. 11. 2026: historie grafu se agreguje ve worker vlákně (neblokuje příkazy), po startu se na pozadí předpočítá cache 1h/4h/1D/1W/1M; keep-alive 75 s proti 502 přes Caddy; přepnutí TF nečeká na doplňování historie.

14. 11. 2026: tlačítka A (automatické měřítko + výchozí zobrazení) a L (logaritmická osa) na cenové ose.

14. 11. 2026: výchozí zobrazení grafu (2,5 px na svíčku, 8 % místa vpravo); A svítí jen ve výchozím zobrazení a vrací do něj.

14. 11. 2026: ticker v grafu je jen text (nová session jen z dashboardu).

14. 11. 2026: menu účtu pod avatarem (e-mail, Odhlásit); tlačítko Propojit Google odstraněno z lišty.

16. 11. 2026: přepínač světlého / tmavého grafu vedle avataru účtu.

16. 11. 2026: přepínač vzhledu grafu vpravo nahoře na všech obrazovkách; text Soukromý účet z horní lišty odstraněn.

16. 11. 2026: světlý / tmavý vzhled celé aplikace (src/theme-light.css generuje scripts/build-light-theme.mjs).

18. 11. 2026: karta Denní výkonnost v detailu session s užšími sloupci a bez horizontálního scrollu; zálohy `code-20261118T063842Z.tgz` a `backup-20261118T063842Z.sqlite`.

18. 11. 2026: Export pro AI v detailu session (ZIP s reportem, JSON a obrázky obchodů); zálohy `code-20261118T130213Z.tgz` a `backup-20261118T130213Z.sqlite`.

19. 11. 2026: nastavení Fibonacci retracement / extension jako v TradingView (24 úrovní, prodloužení, pozadí, obrácení, popisky, písmo); zálohy `code-20261119T084731Z.tgz` a `backup-20261119T084731Z.sqlite`.

19. 11. 2026: tlačítko BE na lince SL otevřeného obchodu (posun SL na vstup) a výsledek obchodu Breakeven ve statistikách a exportu; zálohy `code-20261119T152632Z.tgz` a `backup-20261119T152632Z.sqlite`.

19. 11. 2026: štítek SL | BE vedle sebe na lince SL a tlačítko Zpět pro vrácení SL z breakevenu na původní cenu; zálohy `code-20261119T153410Z.tgz` a `backup-20261119T153410Z.sqlite`.

20. 11. 2026: přepnutí na sdílené úložiště `/srv/marketdata`, nasazení TradeStats za přihlášením a denního doplňování dat (release `tradestack-20261120-1404`, výpadek ~1 min, verify 398 datasetů bez chyb, první doplnění 32 instrumentů do 19. 11.); zálohy `code-20261120T141437Z.tgz`, `compose-20261120T141437Z.yaml`, `Caddyfile-20261120T141437Z`, `before-marketdata-2026-11-20T14-14-37-494Z.sqlite`, obraz `tradereplay-app:before-20261120-1404`.

20. 11. 2026 14:37 UTC: TradeStats bez přihlášení (Caddyfile bez basic_auth, `caddy reload` bez restartu); zálohy `Caddyfile-20261120T143659Z`, `compose-20261120T143659Z.yaml`.

20. 11. 2026 15:00 UTC: oprava EURUSD 2.–6. 12. 2024 (starý import měl 1 svíčku denně): `repair` nahradil roční dataset 2024 dvanácti měsíčními, prosinec +7 064 minut; dvě sessions dál čtou připnutý původní dataset. Záloha katalogu po opravě `/srv/marketdata-backups/catalog-after-repair-2026-11-20T14-58-00-906Z.sqlite` (záloha před opravou selhala na právech složky).

20. 11. 2026 15:07 UTC: release `tradestack-20261120-1505` – TradeStats načítá nová data bez restartu, MarketData s příkazem `repair`; TradeReplay beze změny. Zálohy `sources-20261120T150652Z.tgz`, obrazy `tradestats-app:before-20261120-1505`, `marketdata:before-20261120-1505`. První pokus vrátil rollback kvůli chybné kontrole ve skriptu (`--help` končí kódem 1).

20. 11. 2026 15:16 UTC: TradeStats release `tradestack-20261120-1515` – výchozí čas Praha a období Vše s počtem dní a rozsahem, začátek dne a otevření trhů v čase grafu, favicon. Záloha `tradestats-src-20261120T151615Z.tgz`, obraz `tradestats-app:before-20261120-1515`. Předchozí dva pokusy (release 1514) vrátil rollback: chybná kontrola v rouře (`grep -q` + `pipefail`) a pak chybějící `public/` v Dockerfile (opraveno v TradeStats `3d94faf`).

20. 11. 2026 15:28 UTC: TradeStats release `tradestack-20261120-1527` – začátek dne bez duplicit (Forex 17:00 NY, CME 18:00 NY, 00:00 UTC), popisky a otevření trhů s letním/zimním časem, výchozí začátek dne podle instrumentu. Záloha `tradestats-src-20261120T152811Z.tgz`, obraz `tradestats-app:before-20261120-1527`.

21. 11. 2026: titulní ilustrace na přihlašovací stránce a náhledový obrázek odkazu (og:image `/og-image.png`, 1200×630); zálohy `code-20261121T095913Z.tgz` a `backup-20261121T095913Z.sqlite`.
