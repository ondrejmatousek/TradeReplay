# Indikátory

Vlastní JavaScript implementace standardních matematických výpočtů. Nejde o stažené komunitní Pine skripty ani o zabudované TradingView Advanced Charts. Zdroje ověřeny 4. 11. 2026:

- [Moving averages](https://www.tradingview.com/support/solutions/43000502589-moving-averages/), [Pine reference](https://www.tradingview.com/pine-script-reference/v6/): SMA 20 a EMA 9, zdroj close. EMA má koeficient 2/(n+1), počáteční hodnotu prvního dostupného zdroje.
- [Bollinger Bands](https://www.tradingview.com/support/solutions/43000501840-bollinger-bands-bb/): SMA 20 ± 2 populační standardní odchylky.
- [RSI](https://www.tradingview.com/support/solutions/43000502338-relative-strength-index-rsi/): 14 změn close, Wilder RMA s koeficientem 1/n, inicializace SMA. Žlutá signální SMA 14, lze vypnout periodou 0. Hladiny 30/50/70.
- [MACD](https://www.tradingview.com/support/solutions/43000502344-moving-average-convergence-divergence-macd-indicator/): EMA 12 − EMA 26, signální EMA 9, histogram MACD − signal. Zelené/červené odstíny rozlišují směr změny histogramu.
- [ATR](https://www.tradingview.com/support/solutions/43000501823-average-true-range-atr/): Wilder RMA 14 z true range včetně rozdílu proti předchozímu close. Na první svíčce high − low.
- [Stochastic](https://www.tradingview.com/support/solutions/43000502332-stochastic-stoch/): 14/3/3, %K = SMA normalizovaného close v rozsahu high/low, %D = SMA(%K). Hladiny 20/80.

Nastavení: perioda, zdroj OHLC/HL2/HLC3/OHLC4 (kde dává smysl), barva hlavní křivky, násobek BB, vyhlazení RSI/Stochastic a periody MACD. Více instancí stejného indikátoru, skrytí, odstranění. Nastavení se pamatuje pro session v aktuálním prohlížeči, maximálně 12 instancí.

Oscilátory mají vyšší panely a vlastní popisek s aktuální hodnotou, nastavením a odebráním vlevo nahoře. RSI a Stochastic používají svislý rozsah podle viditelných hodnot s rezervou a se zachováním prahových hladin; nejde o změnu numerických hodnot indikátoru. Hranice panelů lze přetahovat.

Výpočty používají celý dostupný odhalený BID dataset v timeframe grafu. Rozpracovaná vyšší svíčka i indikátory se přepočítají při kroku replaye. Změna timeframe mění počet a význam period. Bez budoucích dat. Nedostatek historie se zobrazuje jako mezera. Prahové hodnoty oscilátorů jsou výchozí, SMA/EMA a BB jsou v cenovém grafu, ostatní v samostatných panelech.

Stejný indikátor na TradingView se může lišit při jiném cenovém zdroji, délce dostupné historie nebo jiných parametrech. Není implementován Pine runtime, divergence, alarmy, multi-timeframe indikátory, alternativní MA typy signálu MACD/ATR ani všechny vizuální styly TradingView.


## Sessions · obchodní seance

V knihovně indikátorů přidej **Sessions**. Rámeček vyznačuje high/low skutečně odhalených 1m svíček dané seance; její název je vlevo nahoře. Probíhající rámeček má přerušovaný okraj a postupně se tvoří. Budoucí high/low ani celé budoucí svíčky se nepoužijí. Výpočet zůstává nad minutovými daty i na vyšším timeframe grafu. Překryvy seancí jsou záměrné; na denním/týdenním grafu se kvůli malé vodorovné šířce mohou popisky překrývat, proto je indikátor nejčitelnější na intradenních grafech.

Výchozí konvence forexových seancí (nejde o burzovní RTH):

| Seance | Místní hodiny Po–Pá | Časové pásmo |
| --- | --- | --- |
| Sydney | 08:00–17:00 | Australia/Sydney |
| Tokyo | 09:00–18:00 | Asia/Tokyo |
| London | 08:00–17:00 | Europe/London |
| New York | 08:00–17:00 | America/New_York |

V nastavení lze každou seanci zapnout/vypnout a změnit její místní začátek/konec včetně průchodu půlnocí, barvu rámečků a výplň 0–20 %. Konfigurace se pamatuje pro danou backtestovou session v prohlížeči. Nastavení lze otevřít popiskem nebo kolečkem indikátoru a indikátor odebrat křížkem.

Převod používá IANA pásma přes `Intl.DateTimeFormat`, nikoli pevné UTC posuny. Respektuje rozdílné termíny změn USA/Evropy i opačná roční období Sydney. Tokyo letní čas nemění. Pásmo grafu (výchozí Praha) ovlivňuje pouze zobrazovaný čas, nikoli zařazení svíček do seancí. Dny Po–Pá se posuzují lokálně, takže pondělní Sydney může začít už v neděli UTC. Svátky nejsou domýšleným kalendářem: pokud zdroj nemá v okně žádné svíčky, rámeček se nevytvoří.

Tlačítko **Go to session** nabízí další dostupné otevření každé seance v pásmu grafu. Posune replay dopředu a server vyhodnotí každou mezilehlou minutu včetně limitů a SL/TP. Nevrací čas a nemaže obchody. Otevírá první dostupnou uzavřenou minutu seance; hodiny replaye proto ukážou její konec (např. otevření 09:00 → replay 09:01). Navigace používá i upravené hodiny ze Sessions. Nejbližší seance se hledá v následujících 14 dnech aktuálního uloženého datasetu; bez dat je tlačítko neaktivní. Rámy se automaticky neposouvají do dalšího ročního datasetu.

Pásma a princip DST: [TradingView Trading Sessions](https://www.tradingview.com/support/solutions/43000729030-trading-sessions/). Hodiny se mohou podle používané obchodní konvence lišit; v aplikaci jsou proto nastavitelné.
