# TradeReplay · pilot 0.2

Lokální webová aplikace pro manuální backtest forexu, kovů, indexových CFD a futures. JavaScript, Node.js 24+, Vite, TradingView Lightweight Charts a SQLite. Forex/CFD data pocházejí z Dukascopy; futures mají oddělený burzovní OHLC zdroj (pilotní import TradingView, další CSV/JSON). Grafová knihovna sama data neposkytuje.

## Detail session a statistiky

Kliknutí na název nebo „Detail session“ v kartě otevře dashboard daného backtestu. Obsahuje zůstatek a aktuální equity, upravitelný název a popis, křivku realizovaného zůstatku, měsíční zisky a ztráty, denní čisté výsledky a stránkovaný seznam obchodů. „Přejít do grafu“ pokračuje v uloženém replayi; šipka zpět z replaye vrací detail.

Statistiky započítávají pouze uzavřené obchody do aktuálního času replaye. Úspěšnost zahrnuje obchody na nule v celkovém počtu. Zisk / ztráta znamená průměrný zisk dělený absolutní průměrnou ztrátou; bez obou typů výsledků se zobrazí pomlčka. Drawdown se počítá ze zůstatku po uzavřených obchodech. Denní, týdenní (od pondělí) a měsíční období vycházejí z času replaye ve zvoleném zobrazovacím pásmu, včetně letního času. Otevřené pozice vstupují do aktuální equity, nikoliv do realizovaných grafů.

## Spuštění

Vyžaduje Node.js 24 nebo novější. V kořeni projektu:

```powershell
npm ci
npm run data:pilot
npm run dev
```

Otevři **http://127.0.0.1:4173**. Pilotní import stáhne 1m BID/ASK EUR/USD od 1. 9. 2025 do 1. 10. 2025 (konec se nezahrnuje). Pokud už uzavřený historický dataset existuje, nic znovu nestahuje. Další období lze importovat přímo v Datové knihovně, maximálně dva roky na jeden import.

Aktualizace celé historie od září 2025 až do dneška:

```powershell
npm run data:update
```

Tento příkaz vytvoří nový neměnný dataset. Již stažené celé dny použije z cache, aktuální den načte znovu a uloží pouze uzavřené minuty. Původní datasety i sessions zůstanou zachované. V aplikaci vyber nový delší dataset při vytvoření session nebo jej přepni v existující session (vznikne její čistá kopie).

V Datové knihovně datum Do nadále znamená výlučný konec: pro data včetně dneška zvol zítřejší datum, které formulář nabízí jako výchozí. Budoucí ani rozpracované svíčky se neukládají. Poslední dostupná minuta může za aktuálním časem zaostávat podle publikace zdroje; skutečný konec je v metadatech datasetu.

V tomto pracovním adresáři už jsou závislosti nainstalované, pilotní data i rozšířená historie do 4. 11. 2026 jsou stažené. Stačí `npm run dev`. Session „EUR/USD · pilotní ověření“ obsahuje jeden skutečně simulovaný kontrolní obchod a vysvětlující poznámku. Pro vlastní trénink vytvoř novou session s novějším datasetem.

Pro spuštění sestavené verze:

```powershell
npm run build
npm start
```

Případně spusť `Start-TradeReplay.ps1` z PowerShellu. Server poslouchá jen na loopbacku. Lokálně je přihlášení vypnuté; pro nasazení existuje produkční přihlášení s oddělenými účty. Aplikace zatím není veřejně nasazená. Server ukončíš Ctrl+C.

Síť je potřebná k instalaci a importu. Po stažení datasetu replay funguje bez sítě; knihovny i fonty se obsluhují lokálně. Import/start používají systémový seznam důvěryhodných certifikátů, ověřování HTTPS zůstává zapnuté. Pokud firemní certifikát blokuje samotné `npm ci`, nastav v aktuálním PowerShellu `$env:NODE_USE_SYSTEM_CA='1'` a zopakuj instalaci.

## Co pilot umí

- Vytváření, automatické ukládání a obnovení sessions s odděleným kapitálem.
- Timeframy **1m, 2m, 5m, 15m, 1h, 4h, 1D, 1W, 1M**; M je kalendářní měsíc.
- Krok vpřed, +10 kroků a přehrávání 1×/2×/5×. **Timeframe grafu, timeframe kroku replaye a rychlost přehrávání jsou tři samostatné volby.** Například graf 1h může postupovat po 1m; vyšší svíčka se postupně tvoří. Mezerník přehrává, šipka doprava posouvá, pokud není fokus ve vstupním poli.
- Přepínání timeframe zachovává čas replaye. Vyšší svíčky obsahují jen už odhalené minuty. Agregace: UTC, den od 00:00, týden od pondělí.
- Levý panel kreslicích nástrojů: Long pozice, Short pozice, trendová čára, vodorovná úroveň a obdélníková zóna. U pozice stačí jedno kliknutí na vstup, jako v TradingView: vznikne setup 1:1. Červenou SL zónu a zelenou TP zónu pak upravíš samostatně tažením jejich vnější hrany (nebo rohového bodu); úchyt vstupu posouvá cenu vstupu mezi SL a TP, pravý úchyt šířku. Celým setupem lze pohybovat. Se Shiftem je trendová čára vodorovná a přesun celého nákresu nebo úchytu vstupu setupu jde jen do strany (cena se nemění). Vybraný nákres má ozubené kolečko (nebo dvojklik) s nastavením „Cena na cenové ose“, které zobrazí jeho ceny na pravé cenové ose. Nákresy se ukládají do session a mají vlastní seznam v deníku. Escape ukončí rozkreslený nástroj, Delete odstraní vybraný nákres.
- Trendová čára, vodorovná čára a zóna mají dialog nastavení (dvojklik nebo ⚙): barva, tloušťka, styl čáry; u trendovky navíc prodloužení, střední bod, ceny na ose a statistiky (změna ceny, %, pipy, počet svíček, čas); záložka Souřadnice upraví ceny a časy.
- Pod grafem je táhlo pro změnu výšky grafu oproti panelům pod ním (dvojklik vrátí výchozí výšku).
- Fixed Range Volume Profile (Projekce a měření → Objemové nástroje): kliknutím na profil ho vybereš a klávesou Delete (nebo košem) smažeš. Vybraný profil přesuneš tažením, rohy nebo hrany mění rozsah. Dialog nastavení (dvojklik / ⚙) má záložky Vstupy (počet řádků nebo ticků na řádek, objem nákup/prodej, celkový nebo delta, oblast hodnoty, prodloužit doprava), Styl (barvy, šířka, umístění, POC, VAH/VAL) a Souřadnice. První kliknutí do grafu položí bod, linka pak sleduje myš až do druhého kliknutí, jako v TradingView. Profil se kreslí poloprůhledně nad svíčkami. Dvojklik na profil (nebo ⚙ v legendě) otevře nastavení počtu cenových řádků a oblasti hodnoty; volba „Uložit jako výchozí pro nové profily“ si je zapamatuje v tomto prohlížeči.
- Panel má rozbalovací skupiny čar, tvarů a pozic; hlavní tlačítko si pamatuje poslední vybraný nástroj dané skupiny. Magnet přichytí kotvu k nejbližšímu známému OHLC v okolí 18 px, včetně sousední svíčky; modrý kroužek označí přichycení. Při posouvání celého setupu se přichytává vstup a vzdálenosti SL/TP se zachovají, opakované kreslení ponechá nástroj aktivní, zámek zabrání úpravám a smazání, oko dočasně skryje nákresy. Zpět / Ctrl+Z vrátí poslední úpravu nákresů (nejvýše 50 kroků v aktuálně otevřené session). Tyto přepínače jsou lokální stav rozhraní a po načtení stránky se resetují. Jde o vlastní panel inspirovaný TradingView; není součástí originálního Advanced Charts a neobsahuje celou jeho sadu nástrojů.
- U dokončeného vybraného Long/Short setupu je tlačítko **Place order**. Přenese směr, vstup, SL a TP do pravého panelu jako Limit a zachová nastavené riziko; samotným kliknutím se příkaz neodešle. V panelu lze údaje upravit nebo přepnout na Market a příkaz teprve potvrdit. Samotný výběr jiného nákresu rozpracovaný formulář nepřepíše. Kliknutí na prázdné místo grafu setup odznačí, skryje rohy i Place order a ponechá nákres i připravený formulář. Market vždy vstupuje na aktuálním ASK/BID, nikoli na historické ceně, kam byl nákres umístěný.
- Pod grafem lze změnit zobrazované časové pásmo: Praha (výchozí), UTC, Londýn, New York a Tokio. Volba se pamatuje v prohlížeči a platí pro osu, křížový kurzor, hodiny replaye a časy obchodů. Praha automaticky respektuje zimní/letní čas. Zdrojová data, agregace svíček a zadávání začátku nové session zůstávají v UTC.
- **Riziko na SL v USD nebo % aktuální equity.** Objem se vypočítá podle instrumentu, skutečné vstupní ceny a SL a zaokrouhlí dolů. Forex a kovy mají krok 0,01 lotu; futures celé kontrakty, indexová CFD celé jednotky. Nedostatečné riziko ani neplatný objem příkaz nepovolí.
- Riziko se nastavuje v pravém obchodním tiketu. Nabídka má přepínač % / USD, procentní předvolby 0,25 / 0,5 / 1 / 2 %, dolarové 50 / 100 / 250 / 500 USD a vlastní hodnotu. Kliknutí na předvolbu ji ihned použije a vlastní hodnotu potvrď tlačítkem Použít. Preference se uchová v prohlížeči.
- Čekající Limit příkazy, jejich aktivace až po dosažení správné BID/ASK kotace a zrušení před vstupem. Automatické SL/TP a ruční uzavření otevřené pozice.
- Obchodní historie, realizované a otevřené P/L, win rate, křivka zůstatku a drawdown po uzavřených obchodech.
- Automaticky ukládané poznámky, datová knihovna, import a přepnutí uloženého datasetu vytvořením nové čisté session ve stejném čase.

Podpora instrumentů, dostupná pilotní data, kontraktní násobitele a import futures jsou popsané v [docs/instruments.md](docs/instruments.md). Novou session lze vytvořit pro každý instrument s uloženým datasetem; instrument se vybírá také tlačítkem nad grafem.

## Pravidla simulace a hranice pilotu

- Účet je v USD. Forex: 1 lot = 100 000 jednotek základní měny; JPY pip = 0,01, ostatní = 0,0001. Kovy a futures mají vlastní násobitele a kroky objemu. P/L měnových křížů se převádí historickou kotací do USD. U BID/ASK dat long vstupuje na ASK a vystupuje na BID, short opačně. Futures OHLC používají explicitní nulový spread.
- Vstup proběhne na posledním známém minutovém close. Nový obchod se vyhodnocuje až na následujících minutách; neuplatní se zpětně na již zobrazenou svíčku.
- Buy Limit vyžaduje vstup pod aktuálním ASK, Sell Limit nad aktuálním BID. Buy se aktivuje na ASK, Sell na BID. Při příznivém gapu přes limit je vstup na otevírací kotaci a loty zůstávají podle původního plánu. Čekající/zrušený příkaz nezmění P/L.
- U limitu vyplněného uprostřed minuty neznáme pořadí vstupu a extrémů: v minutě vstupu se konzervativně uplatní SL, pokud byl v rozsahu, ale TP se připisuje až od další minuty. Při vstupu na open se použijí běžná pravidla SL/TP. To omezuje neoprávněné zisky z ceny před aktivací příkazu.
- SL/TP se zkontrolují na **každé** minutě, i při skoku přes hodinovou nebo měsíční svíčku. Zasáhne-li jedna minuta obě úrovně, má konzervativně přednost SL. Při gapu přes úroveň je plnění na open. Přesný intraminutový čas zásahu neznáme; uložený čas výstupu je čas uzavření zdrojové minuty.
- Komise, swap, dodatečný skluz, marže a margin call zatím nejsou modelované. SL není zárukou maximální ztráty při gapu.
- Chybějící minuty se nevymýšlejí. Import ukládá jen spárované BID/ASK minuty; počet nepárových kotací a seznam mezer jsou v metadatech. Časové mezery zahrnují víkendy i vynechané minuty bez objemu. Jejich seznam sám o sobě neznamená poškozená data.
- Vyšší první/poslední svíčka může být zkrácená hranicí datasetu. Jednoměsíční pilot má jedinou měsíční svíčku; pro širší kontext importuj delší období.
- Indikátory: tlačítko nad grafem otevře knihovnu SMA, EMA, Bollinger Bands, RSI, MACD, ATR a Stochastic. Lze přidat více instancí, upravit periody, zdroj a barvu, skrýt nebo odebrat. Oscilátory mají vlastní panely; všechny výpočty sledují timeframe a odhalená data replaye. Nastavení se pamatuje pro session v aktuálním prohlížeči. Výpočty, zdroje a rozsah podpory jsou v [docs/indicators.md](docs/indicators.md).
- Není implementována změna již odeslaného příkazu / otevřeného SL/TP ani návrat času zpět. Úprava nákresu po vytvoření obchodu mění pouze plán; nezmění již odeslaný obchod.

## Uložené soubory

```text
data/
  tradereplay.sqlite                 katalog datasetů + sessions
  raw/dukascopy/EURUSD/              původní denní BID/ASK odpovědi
  datasets/<dataset-id>.json         normalizované 1m svíčky
```

Složka `data/` není v Gitu. Pro zálohu zastav server a zkopíruj celou složku; živá SQLite databáze může používat soubory WAL. Každý dataset má hash a je neměnný, sessions odkazují na konkrétní dataset. Výchozí úložiště lze přesměrovat proměnnou `TRADE_REPLAY_DATA_DIR`, port proměnnou `PORT`.

## Kontroly

```powershell
npm test
npm run data:verify
npm run build
npm start
# v jiném okně:
Invoke-RestMethod http://127.0.0.1:4173/api/health
```

Testy pokrývají ochranu před budoucími cenami, kalendářní agregace, spread, SL/TP a gapy, průchod mezilehlými minutami i HTTP průchod se SQLite v izolovaném dočasném adresáři. Health musí vrátit `status: ok`.

## Další nasazení pro dva uživatele

Pro nasazení se přihlašování zapne přes `TRADE_REPLAY_ENV=production` a `APP_ORIGIN=https://...`. Účty vytvoří `npm run user:create`; každý má vlastní sessions, společné jsou datasety. Lokální režim zůstává bez přihlášení. Konkrétní příprava HTTPS reverse proxy, trvalého úložiště a dvou účtů je v [docs/deployment.md](docs/deployment.md). Stejný dokument popisuje obnovitelné desetileté stahování `npm run data:history` a omezení futures zdroje.

Charts powered by TradingView Lightweight Charts™. Copyright © TradingView, Inc. https://www.tradingview.com/

Zdroj importéru a dokumentace: https://www.dukascopy-node.app/ · Importér není oficiálním produktem Dukascopy.
