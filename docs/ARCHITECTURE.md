# Architektura pilotu

## Tok dat

```text
Dukascopy → dukascopy-node → raw denní BID/ASK JSON
   → kontrola OHLC a časů → spárování kotací → hashovaný dataset
   → SQLite katalog → sessions → serverový obchodní engine
   → prohlížeč → agregace už odhalených minut → Lightweight Charts
```

`server/importer.mjs` je konkrétní adaptér poskytovatele. Denní soubory umožňují pokračovat po chybě bez nového stažení již dokončených dnů. Soubory se zapisují přes dočasný soubor a rename. Metadata se zveřejní až po úspěšné validaci celého importu. Nečekaně prázdný pracovní den import zastaví; víkendy, 1. leden a 25. prosinec jsou explicitně povolené uzávěry. Všechny prázdné dny jsou zaznamenané v metadatech; plný obchodní kalendář zatím není implementovaný.

`server/import-range.mjs` validuje UTC datumy a omezuje rozsah na dva roky. Zítřejší výlučný konec se ořízne na začátek právě běžící minuty. Aktuální UTC den se znovu načítá, nikdy se neukládá do permanentní denní cache. Import výslovně filtruje každou BID/ASK svíčku podle času jejího uzavření, takže se nezveřejní ani rozpracovaná minuta vrácená poskytovatelem. Průběžné snapshoty mají `partial: true` a `snapshotCutoff`; po změně dne se včerejší den stáhne celý. Historické sessions zůstávají připnuté na původní hash.

`npm run data:update` vytvoří sjednocený dataset od 1. 9. 2025 do poslední dostupné uzavřené minuty dneška. Při zpracování se BID/ASK párují po dnech, aby paměť nerostla o dvě celé surové řady navíc. Nejnovější dataset se v knihovně nabízí první.

Normalizovaná minuta má UTC `time` v sekundách začátku svíčky, BID OHLC a `volume`, a objekt `ask` s ASK OHLC. Poskytovatel je součást identity datasetu. Pro další zdroj adaptér připraví stejný formát a vlastní metadata; nesmí do existujícího datasetu míchat jiného brokera. Hash se ověřuje při prvním načtení datasetu do paměti.

**Společné úložiště svíček (MarketData).** S nastaveným `MARKET_DATA_DIR` čte TradeReplay katalog datasetů (`catalog.sqlite`), soubory `datasets/` i `raw/` ze sdíleného úložiště. To pravidelně plní služba MarketData (samostatné repo `../MarketData`) a čte ho i TradeStats. Sessions, účty a cache agregací zůstávají v `TRADE_REPLAY_DATA_DIR`. Datasety, které session přehrává (`datasetId` + `sourceDatasets`), se při uložení session zapíšou do tabulky `pins` a služba je nikdy nesmaže. Nahrazené snímky (`superseded`) se nenabízejí v seznamech, ale zůstávají čitelné, dokud existují. Import z UI zapisuje také do sdíleného úložiště. Bez `MARKET_DATA_DIR` platí původní uspořádání v jedné složce. Lokálně lze cestu nastavit v `.env` (viz `.env.example`, načítá `server/env.mjs`).

`server/store.mjs`: SQLite v režimu WAL pro katalog a sessions, cenové řady v neměnných JSON souborech. Pro jeden pár a pilotní období je to jednoduché přenositelné úložiště. Při růstu historie lze nahradit načítání celých JSONů za indexované bloky/Parquet bez změny obchodních pravidel. Nyní se v paměti cachují nejvýše čtyři datasety.

## Sessions a pravidla

`src/engine.js` obsahuje čisté funkce použité serverem a testy; agregace se používá i v klientu. Server je autoritou pro změnu cursoru a obchodů. `cursor` ukazuje poslední uzavřenou, známou minutu; dostupný čas je její začátek + 60 sekund. První minuta session je rovněž již uzavřená. Historie před začátkem session slouží jako kontext.

Při kroku na vyšším timeframe engine zpracuje všechny minuty po aktuálním čase až k následující časové hranici. Minuty bez kotací přeskočí bez náhrady. Obchody se nikdy nevyhodnocují jen na agregovaných OHLC. Přepnutí timeframe cursor nezmění. Graf nesmí dostat do `setData` žádnou minutu za cursorem.

Pilot není zabezpečená soutěžní platforma: celý cenový dataset se posílá do klienta kvůli lokálnímu výkonu a zobrazení kontextu. Uživatel s vývojářskými nástroji si může budoucí data přečíst. Pro případné soutěže se musí změnit endpoint na serverem omezené časové okno.

Session obsahuje `datasetId`, `datasetHash`, `rulesVersion`, počáteční zůstatek, cursor, `timeframe` grafu, samostatný `replayTimeframe`, nákresy, obchody a poznámky. Staré sessions bez `replayTimeframe` mají bezpečný výchozí krok 1m, změna grafového timeframe ho nepřepíná. Změna zdroje vytváří novou session se stejným okamžikem a počátečním kapitálem, bez převodu obchodů; původní session se nezmění. Přepnutí vyžaduje stejnou minutu v novém datasetu. Nasazený režim přidává `ownerId` a ověřuje vlastnictví sessions; datasety jsou společné. Lokální režim zůstává bez přihlášení. Podrobnosti v `deployment.md`.

## Plánování a limitní příkazy (0.2)

`src/chart-drawings.js` promítá uložené časové a cenové souřadnice do SVG nad Lightweight Charts. Aktualizuje projekci při posunu, zoomu a změně měřítka; viewportové pixely se do session neukládají. `src/drawing-model.js` na serveru ověřuje typy, konečné kladné hodnoty, unikátní ID, geometrii Long/Short a limit 100 objektů. `src/workspace-template.js` obsahuje rozložení grafu, levý panel, tiket a oddělené replay ovladače.

Nákres je plán; příkaz po odeslání je jeho nezávislý snapshot s `drawingId`. Úpravy nákresu nesmějí zpětně měnit plnění ani SL/TP již odeslané objednávky. Ukládání nákresů je serializované a idempotentní; přechodná síťová chyba dovoluje opakovat nahrazení seznamu. Obchodní příkazy se automaticky neopakují.

`prepareOrder` poskytuje stejnou validaci a výpočet rizika náhledu i serveru; server vždy znovu určí aktuální Market kotaci a equity. Procentní riziko se počítá z equity včetně otevřeného P/L, dolarové ze zadané částky. Objem = riziko / (vzdálenost vstup–SL × 100 000), dolů na 0,01 lotu. Risk budget a plánovaný výsledek jsou uloženy u příkazu. Jde o riziko jednotlivého obchodu, nikoli portfolio limit; pending příkazy nerezervují marži.

Limitní příkaz má stav `pending`, `placedAt` a `requestedEntry`; aktivuje se až na budoucí minutě podle ASK low pro Buy nebo BID high pro Sell. `cancelled` nevstupuje do P/L ani win rate. Příznivý gap dává cenu open a zachovává původní loty. Dotyk v průběhu minuty má neznámé pořadí: SL se započte konzervativně, TP až od další minuty, aby nevznikl zisk před vstupem. Všechny minuty se kontrolují bez ohledu na timeframe grafu i kroku replaye.

Klient řadí ovládací příkazy do fronty, takže rychlá změna grafového timeframe, replay kroku a posun nepřijde o některý požadavek. Uživatelovo přehrávání čeká na potvrzení každého kroku.

## HTTP a budoucí hosting

- `GET /api/catalog`: metadata, sessions, stav importu.
- `GET /api/datasets/:id`: ověřený dataset a metadata.
- `POST /api/import`: spustí import na pozadí; `GET /api/import` stav.
- `POST /api/sessions`: nová session.
- `GET /api/sessions/:id`: obnovení.
- `POST /api/sessions/:id/command`: krok, timeframe, obchod, uzavření a poznámka.
- `POST /api/sessions/:id/fork`: změna datasetu vytvořením nové session.
- `GET /api/health`: readiness serveru.

Vite poskytuje dev middleware, produkční režim obsluhuje `dist/` i API z jednoho Node procesu. Pilot je přístupný pouze na loopbacku, validuje Host a Origin a nepovoluje CORS. Není to veřejně nasaditelná autentizace.

Pro manželský workspace přidat účty (ideálně zavedený OIDC poskytovatel), `ownerId` na sessions a kontrolu vlastníka na každém endpointu. Dataset může být společný. Pro souběh více klientů doplnit revize sessions/optimistické zámky a idempotentní ID objednávek. Importy přesunout do trvalé fronty s checkpointy a omezit jejich spouštění oprávněním; nyní je stav jobu pouze v paměti a po restartu je nutné import opět spustit. Zpracované denní soubory zůstanou zachované.

Na běžném VPS lze ponechat SQLite na trvalém disku s pravidelnou zálohou a jeden serverový proces. Pro více replik použít společnou databázi a objektové úložiště. Před zpřístupněním dalších osob ověřit také podmínky poskytovatelů pro zamýšlené použití a sdílení tržních dat.
