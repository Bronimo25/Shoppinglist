# Indkøb

Familiens fælles indkøbsliste — [dosmor.bronimo.dk](https://dosmor.bronimo.dk).

Samme opsætning som budgetoverblik: `index.html` (ingen build) plus de fælles filer `passkey.js` og `bronimo-settings.js`, hostet på GitHub Pages, data i Supabase
(projektet `budgetoverblik`, tabellerne `shopping_*`), login med samme konto. Kun e-mails i `allowed_users` har adgang (RLS).

## Funktioner
- Flere lister (Indkøb, Byggemarked, Fest …) med antal på hver
- Hurtig tilføjelse: `2 l mælk`, `mælk 2l`, `brød, æg og smør`, `!kaffe` (vigtig)
- Automatisk kategori + sortering efter butikkens rækkefølge. Egne kategorier kan oprettes, omdøbes, slettes og sorteres (fælles for familien)
- Forslag mens man skriver, "Ofte købt" og ⭐ faste varer
- Tryk = i kurven, swipe til venstre = slet, fortryd på alt
- Live-synkronisering mellem telefoner (Supabase Realtime) + besked når en anden tilføjer noget
- Virker offline i butikken: ændringer lægges i kø og sendes når der er dækning
- Handletilstand: kun varerne på skærmen, hele rækken krydser af, og skærmen holdes tændt
- Billigste pris: notér pris + mængde (set eller købt, og hvor) — kilo-/literprisen beregnes, og den billigste pris og laveste kilopris vises på listen
- Skabeloner/retter (fx Taco-fredag) der lægger alle ingredienser på listen
- Butikker: én liste med sektioner pr. butik. Skriv "Rema: boller, æbler" eller "mælk @netto"; appen husker hvor varen plejer at blive købt
- Push-notifikationer (Menu → Notifikationer): når den anden tilføjer varer, markerer noget vigtigt, er i butikken eller har handlet
- Papirkurv: slettede varer, faste varer, lister og skabeloner kan genskabes i 15 dage
- Tema, tekststørrelse, Face ID og log ud som i de andre apps (`bronimo-settings.js`, ens i alle repoer). Kan installeres på hjemmeskærmen (PWA)

## Database
Se `supabase/schema.sql`.

## Opstart og opdatering
`sw.js` viser den gemte kopi med det samme og henter en ny i baggrunden. Er koden ændret, får man "Ny udgave af appen er klar · Opdater".
Nye filer skal med i `SHELL_FILES`, og `CACHE_NAME` tælles op, når listen ændres. Supabase-koden (`vendor/`) og skrifttyperne (`fonts/`, Inter og
Source Serif 4, SIL Open Font License) ligger i repoet og opdateres i hånden.

## Test
`cd tests && npm install && npx playwright install chromium && npm test`. Kører appen mod en falsk Supabase: gemmekø, dårligt net, udløbet login og handletilstand.
