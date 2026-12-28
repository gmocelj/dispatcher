// The guide inside the app. Topics are Markdown, shown by the page and found by the palette (⌘K).
export const GUIDE = [
  { id: 'pocetak', title: 'Prvi koraci', keys: 'start pocetak kako', md: `Dispečer prikazuje sve tvoje sesije na jednom mestu: koja te čeka, koja radi, a koja miruje.

1. **Pogledaj listu levo.** Žuta sesija čeka tebe, plava radi, zelena miruje.
2. **Klikni na sesiju** da je otvoriš. Sesije iz drugih terminala su samo za čitanje dok ih ne prebaciš.
3. **Uključi obaveštenja** u Podešavanjima, da ti javi kad te neka sesija čeka ili završi.
4. **Napravi projekat** ako radiš u više foldera odjednom.

Najkorisnije prečice: \`⌘J\` vodi na sledeću sesiju koja te čeka, a \`⌘K\` traži bilo šta.` },
  { id: 'prebacivanje', title: 'Prebacivanje sesije iz drugog terminala', keys: 'prebaci premesti drugi terminal vscode bg exit preuzmi', md: `Sesija označena sa „drugi terminal“ otvorena je u VS Code-u ili Terminalu.

- **Ako miruje:** otvori je i klikni **Prebaci ovde**. Dispečer je tamo zatvara i ovde nastavlja isti razgovor.
- **Ako radi:** klikni **Prebaci kad završi**. Dispečer čeka da ona i njeni subagenti završe, pa je prebaci sam. Možeš da odustaneš istim dugmetom.

Tekst koji si tamo započeo, a nisi poslao, gubi se. Ako je iz sesije pokrenut dev server ili slično, Dispečer te upozori, a kod automatskog prebacivanja ne prebacuje nego javi.

Posle prebacivanja stari prozor terminala možeš da zatvoriš. Istu sesiju nemoj da otvaraš na dva mesta.` },
  { id: 'cekaju', title: 'Kad te sesija čeka', keys: 'ceka dozvola obavestenja zuto', md: `Sesija čeka kad Claude traži dozvolu ili postavi pitanje. Tada je na vrhu liste, žuta, a broj se vidi i u naslovu prozora.

- \`⌘J\` te vodi na sledeću koja čeka.
- \`⌃1\` do \`⌃9\` otvara aktivnu sesiju sa tim brojem.
- \`⌘\\\` prikazuje sve otvorene terminale odjednom.` },
  { id: 'pregled', title: 'Pregled izmena pre upisa', keys: 'diff razlika prihvati odbij dozvola izmena', md: `Kad Claude traži dozvolu da izmeni fajl, iznad terminala se pojavi traka **Pogledaj izmenu**.

- **Prihvati** upisuje izmenu.
- **Izostavi ovaj deo** preskače jedan deo, a ostalo prihvataš.
- **Odbij** je ne upisuje. Napiši šta da promeni i Claude to dobija.
- **Prihvataj sve u ovoj sesiji** znači da te do kraja sesije više ne pita za izmene fajlova.
- **Odgovoriću u terminalu** vraća pitanje u terminal.

Radi za sesije pokrenute ili nastavljene u Dispečeru, i samo u režimima u kojima Claude pita. U automatskom režimu nema šta da se pregleda unapred; tada izmene vidiš u panelu, u kartici **Izmene**.` },
  { id: 'panel', title: 'Panel: izmene, fajlovi, git', keys: 'git commit push grana worktree fajlovi komande stash merge', md: `\`⌘E\` otvara panel pored terminala.

- **Izmene:** šta je promenjeno, commit, push i pull. Pod **Više** su stash, merge, rebase i brisanje grane.
- **Fajlovi:** pregled i izmena fajlova, \`CLAUDE.md\` i memorija.
- **Istorija:** commit-i i grane. Desni klik na commit nudi još radnji.
- **Worktree:** poseban folder za drugu granu, da se dve sesije ne sudaraju.
- **Komande:** pokretanje komandi iz \`.vscode/tasks.json\` i \`package.json\`, sa izlazom.

\`⌘\` + klik na putanju u terminalu otvara taj fajl u panelu.` },
  { id: 'projekti', title: 'Projekti i plan sa fazama', keys: 'projekat plan faza zadatak roadmap pravac sablon', md: `Projekat spaja više foldera, njihove sesije, zadatke i plan. Sesije ulaze same, po folderu.

**Plan** je običan Markdown fajl. Naslovi su faze, a redovi \`- [ ]\` su stavke.

1. Otvori projekat i klikni **Napravi sa Claude-om**, ili izaberi postojeći fajl.
2. Klikni **Pokreni** pored faze. Otvara se posebna sesija samo za nju.
3. Claude štiklira stavke u fajlu, a napredak vidiš uživo.

Kad više faza radi istovremeno, uključi **U posebnom git worktree-u**. Izmene posle treba spojiti.

**Uputstvo za Claude** u podešavanjima projekta dobija svaka nova Claude sesija tog projekta.` },
  { id: 'utoku', title: 'Workflow-i, subagenti i istraživanje', keys: 'workflow subagent agent istrazi u toku', md: `**U toku** dole levo prikazuje sve workflow-e i subagente koji rade, iz svih Claude sesija. Klik na agenta otvara njegov razgovor.

**Istraži** (\`⌘I\`) šalje pitanje subagentu. Glavni rad se ne prekida, a odgovor stiže u istu sesiju. Polje za kucanje u terminalu treba da bude prazno.

„Bez novosti“ ne znači da je agent stao. Često čeka dugačku komandu, na primer testove.` },
  { id: 'kopije', title: 'Kopija sesije', keys: 'kopija fork vrati nazad poruka', md: `Kopija je nova sesija sa istim dotadašnjim razgovorom. Original ostaje kakav jeste, i od tog trenutka jedna ne zna šta druga radi.

- **Cela sesija:** Više → **Napravi kopiju**.
- **Od ranijeg odgovora:** otvori prošlu sesiju, pređi mišem preko odgovora i klikni **Nova kopija odavde**.

Kopira se samo razgovor. Fajlovi na disku ostaju kakvi su sada. Nemoj da pustiš original i kopiju da istovremeno menjaju isti folder.` },
  { id: 'agenti', title: 'Codex, Copilot i Antigravity', keys: 'codex copilot gemini antigravity agy filter', md: `Svi razgovori su u istoj listi. Filter na vrhu liste prikazuje samo jednog agenta, a u Podešavanjima možeš neki da isključiš.

- **Codex i Antigravity CLI:** istorija, pretraga i nastavljanje ovde.
- **Copilot CLI:** istorija i pretraga. Nastavljanje radi kad je komanda \`copilot\` instalirana.
- **Gemini CLI:** nije podržan, jer ga je Google ugasio za lične naloge. Umesto njega koristi Antigravity CLI.
- **Copilot Chat:** čitanje i pretraga, a nastavljaš ga u VS Code-u.
- **Antigravity aplikacija:** samo planovi i beleške, jer su razgovori šifrovani.` },
  { id: 'prenos', title: 'Nastavak u drugom agentu', keys: 'prenos prebaci nastavi codex claude limit drugi model handoff', md: `Razgovor iz jednog agenta možeš da nastaviš u drugom, na primer kad ti se potroši limit. Otvori sesiju koja ne radi i klikni **Nastavi u…**, pa izaberi Claude, Codex ili Antigravity. Ako je sesija otvorena u terminalu ovde, ista opcija je u meniju **Više**.

Kad agent stane jer je limit potrošen, isto se ponudi samo, iznad terminala. Kod Claude-a piše i do kada limit traje.

1. Pogledaj šta se šalje. Lozinke i ključevi se sakrivaju, ali provera ne hvata sve.
2. Izaberi ceo razgovor ili samo poslednji deo. Kod velikih razgovora se stariji deo sam izostavlja.
3. Po želji odmah napiši prvu poruku.

**Prenosi se:** tekst poruka, kratak spisak urađenog, izmenjeni fajlovi i stanje git-a.

**Ne prenosi se:** rezultati komandi, dozvole, pokrenuti procesi i subagenti.

Antigravity nema uvoz, pa razgovor pročita iz fajla. Taj fajl stoji u \`~/.dispecer/carry\` i briše se posle 30 dana, pri nekom sledećem prenosu.

Original ostaje netaknut, a nova sesija ima link ka njemu. Nemoj da pustiš obe da istovremeno menjaju iste fajlove. Razgovor se šalje firmi čiji je novi agent.` },
  { id: 'raspored', title: 'Zakazani zadaci', keys: 'raspored zakazi automatski vreme', md: `Zakazani zadatak u izabrano vreme otvara novu Claude sesiju sa tvojim promptom: jednom dnevno, svakog sata, ili na 30 ili 15 minuta.

Mac mora da bude budan. Kod češćih zadataka nova sesija zamenjuje prethodnu kad ona završi.` },
  { id: 'pozadina', title: 'Rad u pozadini, Dock i ključ', keys: 'servis dock kljuc restart ugasi npm safari chrome', md: `Dispečer radi kao servis i pokreće se kad se prijaviš na Mac. Sesije rade i kad zatvoriš prozor ili ažuriraš Dispečer. Gasi ih samo **Zatvori** na terminalu, ili gašenje Mac-a i odjava. Posle toga Dispečer ponovo otvara sesije koje su bile otvorene.

**Dock:** u Safariju izaberi File → Add to Dock, a u Chrome-u instaliraj stranicu kao aplikaciju.

**Ključ** štiti terminale od drugih programa i sajtova. Ako ga prozor traži, pokreni ovo i nalepi ga:

\`\`\`
npm run --prefix ~/Workspaces/dispecer key
\`\`\`

Ključ ne deli ni sa kim.

**Ako Dispečer ne radi:**

\`\`\`
npm run --prefix ~/Workspaces/dispecer service:restart
\`\`\`` },
];
