# Instrumenty a datové zdroje

Katalog obsahuje 39 instrumentů s uloženými skutečnými 1m daty. Výběr v nové session je rozdělený na majors, cross, kovy, CFD a futures. Datová knihovna umí filtrovat instrument, stáhnout další období Dukascopy nebo importovat futures CSV/JSON. Původní EUR/USD historie zůstává zachovaná.

## Dostupná pilotní data

- Dukascopy: 28 forexových párů, XAU/USD, XAG/USD, US100 CFD a US500 CFD, období 2.–3. listopadu 2026 (dva uzavřené UTC dny). Skutečné BID + ASK, mezery se nedoplňují.
- Majors: EURUSD, GBPUSD, USDJPY, USDCHF, USDCAD, AUDUSD, NZDUSD.
- Cross: EURGBP, EURJPY, EURCHF, EURAUD, EURNZD, EURCAD, GBPJPY, GBPCHF, GBPAUD, GBPNZD, GBPCAD, AUDJPY, AUDCHF, AUDNZD, AUDCAD, NZDJPY, NZDCHF, NZDCAD, CADJPY, CADCHF, CHFJPY.
- TradingView futures: NQ1!, MNQ1!, ES1!, MES1!, 6E1!, MGC1!, GC1!; přibližně 1 500 minutových svíček na instrument z 3.–4. listopadu 2026. Jde o dostupný omezený výřez, nikoli úplnou futures historii. Přesné datumy a počet jsou v každém datasetu. Zdroj uvádí regular-session data; dostupnost a zpoždění závisejí na zdroji a oprávnění.
- Starší delší EUR/USD dataset od září 2025 je stále dostupný.

**US100 je CFD na Nasdaq-100 (Dukascopy `usatechidxusd`). NQ1! je burzovní E-mini Nasdaq-100 futures (`CME_MINI:NQ1!`).** US500 je CFD na S&P 500, ES/MES jeho samostatné burzovní futures. Ceny ani datasety se neslučují.

## Sizing a P/L v USD

| Instrument | Hodnota jednoho bodu na jednotku objemu | Cenový tick | Krok objemu |
| --- | --- | --- | --- |
| Forex | 100 000 v kotovací měně / lot | 0,00001; JPY 0,001 | 0,01 lotu |
| XAU/USD | 100 USD / lot | 0,01 | 0,01 lotu |
| XAG/USD | 5 000 USD / lot | 0,001 | 0,01 lotu |
| US100 / US500 CFD | 1 USD / jednotku | 0,01 | 1 jednotka |
| NQ / MNQ | 20 / 2 USD / kontrakt | 0,25 | 1 kontrakt |
| ES / MES | 50 / 5 USD / kontrakt | 0,25 | 1 kontrakt |
| 6E | 125 000 USD / kontrakt | 0,00005 | 1 kontrakt |
| MGC / GC | 10 / 100 USD / kontrakt | 0,1 | 1 kontrakt |

CFD hodnota 1 USD/bod je explicitní model tohoto simulátoru, nikoliv univerzální specifikace každého brokera. Futures ceny mimo tick jsou odmítnuty. Riziko se zaokrouhlí dolů na platný objem. Pokud rozpočet nestačí ani na jeden kontrakt, tiket nabídne chybu, nevytvoří zlomkový futures kontrakt.

USD-base páry převádějí P/L kurzem výstupu. U cross párů se importuje i historický převodní forexový pár: použije se poslední známá kotace nejvýše hodinu stará, nikdy budoucí minuta. Bez převodu se zdrojová minuta nezveřejní. Zisky a ztráty používají odpovídající stranu převodního spreadu. Plánované riziko používá kurz známý při zadání; skutečný kurz při výstupu se může lišit. Marže, komise, swap ani dodatečný skluz nejsou implementované.

## Další futures historie

V Datové knihovně zvol futures, nahraj **1m** CSV/JSON a potvrď import. CSV sloupce: `time,open,high,low,close,volume`; volume je volitelné. Čas je Unix v sekundách/milisekundách nebo ISO s `Z`/offsetem. JSON je pole OHLC objektů nebo objekt s polem `bars`. Import kontroluje cenu, časové značky, tick, duplicity a identitu burzovního symbolu; rozpracované a budoucí minuty se vynechají. Interval exportu musí být skutečně 1m.

Futures data jsou **OHLC obchodů**, nemají historický bid/ask. Engine pro ně používá nulový spread a žádnou komisi; rozhraní to výslovně uvádí. Interní shodné strany ceny jsou model plnění, nikoli vymyšlené burzovní bid/ask kotace. Kontinuální `1!` graf spojuje kontrakty; aplikace neprovádí rolování otevřených pozic ani účetní úpravu při přechodu kontraktů. Pro přesné dlouhodobé futures testy bude potřeba kontraktní historie a pravidla rollu.

Specifikace: [CME Nasdaq-100](https://www.cmegroup.com/markets/equities/nasdaq/e-mini-nasdaq-100.contractSpecs.html), [CME Euro FX](https://www.cmegroup.com/markets/fx/g10/euro-fx/specs), [CME Micro Gold](https://www.cmegroup.com/education/lessons/micro-gold-and-micro-silver-futures-product-overview).

## Dokončený desetiletý import (4. listopadu 2026)

Pro všech 32 Dukascopy instrumentů je uložené dostupné období 4. 11. 2016 až 4. 11. 2026: **352 ročních úseků, 117 512 124 minutových BID/ASK svíček**. Normalizované soubory mají 25 352 745 701 bajtů; raw cache zabírá další místo. Všech 352 souborů prošlo kontrolou SHA-256 proti katalogu (`data/history-audit.json`). Prázdné dny a nepárové minuty jsou evidované, nikoli domyšlené. Roční úseky jsou samostatné datasety; replay automaticky nepřechází přes hranici dalšího roku. Futures historie byla na přání uživatele odložená.
