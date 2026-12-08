/**
 * Alle Texte der App an einer Stelle.
 *
 * Ändern: nur den Text zwischen den Anführungszeichen anpassen.
 * - ${…} sind Platzhalter (Zahl, Note, Modul …): stehen lassen, dürfen aber an eine andere Stelle im Satz.
 * - `n === 1 ? … : …` heißt: links vom Doppelpunkt die Einzahl, rechts die Mehrzahl.
 * - „Screenreader“ markiert Texte, die man nicht sieht, die aber vorgelesen werden.
 *
 * Nicht hier: Probe-Los (sehen nur Testnutzer), Seriennummer der Lose und Login-Domain (gehören zur Logik).
 */

const lose = (n: number) => (n === 1 ? 'ein Los' : `${n} Lose`)

export const T = {
  app: {
    /** Browser-Tab und Name der installierten App */
    name: 'Drittversuch',
    /** Schriftzug auf Startseite und Onboarding, auch Muster auf der Rubbelfolie */
    logo: 'DRITTVERSUCH',
    /** Beschreibung der installierten App */
    beschreibung: 'Deine Noten als Rubbellos',
  },

  /** Startseite */
  start: {
    // Symbole oben rechts: Tooltip und Screenreader
    notenZeigen: 'Noten zeigen',
    notenAusblenden: 'Noten ausblenden',
    aktualisieren: 'Aktualisieren',
    einstellungen: 'Einstellungen',

    // Kurze Meldung nach dem Aktualisieren
    nichtsNeues: 'Noch nichts Neues.',
    neueLose: (n: number) => (n === 1 ? 'Ein neues Los!' : `${n} neue Lose!`),

    stapelTitel: (n: number) => (n === 1 ? 'Ein Los wartet auf dich' : `${n} Lose auf deinem Stapel`),
    leerTitel: 'Kein Los da',
    leerText: 'Sobald eine neue Note im CIS steht, bekommst du hier dein Rubbellos. Zum Nachsehen runterziehen.',

    schnitt: (s: string) => `Schnitt ${s}`,
    noteVerdeckt: '?',
    /** Screenreader */
    noteAusgeblendet: 'Note ausgeblendet',
  },

  /** Sammelheft auf der Startseite: ein Platz je Modul, eine Seite je Semester */
  heft: {
    titel: 'Sammelheft',
    semester: (n: number) => `${n}. Semester`,
    weitere: 'Weitere Module',
    /** Gefüllte Plätze einer Seite */
    stand: (voll: number, alle: number) => `${voll}/${alle}`,
    anerkannt: 'anerkannt',
    /** Screenreader: leerer Platz */
    offen: 'noch offen',
    // Blätter-Heft (Beta)
    blaettern: 'Zum Blättern wischen',
    zurueck: 'Zurück zur Startseite',
    zurueckBlaettern: 'Zurück',
    weiter: 'Weiter',
    seite: (i: number, n: number) => `${i} / ${n}`,
  },

  /** Startseite: das CIS lehnt das gespeicherte Passwort ab */
  neuAnmelden: {
    titel: 'Passwort vom CIS abgelehnt',
    text: 'Falls du dein Passwort geändert hast, gib hier das neue ein. Es bleibt auf diesem Gerät.',
    feld: (login: string) => `Neues Passwort für ${login}`,
    knopf: 'Neu anmelden',
  },

  /** Startseite: Hinweis auf Benachrichtigungen */
  pushHinweis: {
    unsicher: 'Benachrichtigungen brauchen eine sichere Verbindung (https)',
    iphone: 'Für Benachrichtigungen: Teilen-Menü → „Zum Home-Bildschirm“, dann Drittversuch von dort öffnen.',
    nichtMoeglich: 'Dieser Browser kann keine Benachrichtigungen. Schau einfach ab und zu rein.',
    angebot: 'Lass dich benachrichtigen, sobald ein neues Los da ist.',
    knopf: 'Einschalten',
  },

  /** Stapel auf der Startseite */
  stapel: {
    // Schildchen an der Ecke
    angerubbelt: 'ANGEFANGEN',
    nachgeholt: 'ALTE NOTE',
    neu: 'NEU',
    jetztRubbeln: 'Jetzt rubbeln >',
    /** Screenreader */
    oeffnen: (modul: string) => `Packung öffnen: ${modul}`,
    /** Screenreader */
    weiter: (modul: string) => `Weitermachen: ${modul}`,
    /** Screenreader */
    position: (i: number, n: number) => `${i} von ${n}`,
  },

  /** Packung aufreißen */
  packung: {
    hinweis: 'Rechts an der Naht entlang aufreißen',
    /** Statt dessen, wenn auf dem Gerät „Bewegung reduzieren“ an ist */
    hinweisAntippen: 'Antippen zum Öffnen',
    /** Screenreader */
    oeffnen: 'Packung öffnen',
  },

  /** Das Los selbst */
  los: {
    zurueck: '‹ Lose',
    tonAn: 'Ton an',
    tonAus: 'Ton aus',
    /** Namen der Los-Arten */
    art: {
      grid3: '3 GEWINNT',
      slot: 'NOTEN-BANDIT',
      roulette: 'NOTEN-ROULETTE',
    },
    unterzeile: 'Drittversuch · Die Notenlotterie',
    modul: (nr: string) => `Modul ${nr}`,
    /** Auf der Packung, ab dem zweiten Versuch */
    packVersuch: (n: number) => (n === 2 ? 'Zweitversuch' : n === 3 ? 'Drittversuch' : `${n}. Versuch`),
    kleingedrucktes: 'Rechtsweg ausgeschlossen. Hilfe unter fckhsba.de',
    /** Zenturie: wie viele mit dem Los schon gerubbelt haben */
    zenturie: (offen: number, von: number) => `${offen} von ${von} aus deiner Zenturie haben ihr Los schon geöffnet`,
  },

  /** 3 Gewinnt */
  rubbeln: {
    anleitung: 'Rubbel 3 gleiche Noten frei – das ist deine.',
    zweimal: (note: string) => `Zweimal ${note} – fehlt noch eine!`,
    /** Zeichen auf jedem Feld der Folie */
    feld: '?',
  },

  /** Noten-Bandit */
  bandit: {
    start: 'Zieh den Hebel!',
    /** Beim Fortsetzen eines angefangenen Loses */
    weiter: 'Nochmal ziehen!',
    /** Zwei Gleiche: zufällig einer davon (beliebig viele möglich) */
    knapp: ['Knapp daneben!', 'Fast …', 'So nah dran!', 'Nochmal ziehen!'],
    /** Drei verschiedene */
    nichts: 'Gar nichts. Nochmal!',
    anleitung: 'Drei gleiche Noten = deine Note.',
    zuege: (n: number) => `Züge bisher: ${n}`,
    /** Auf jeder Walze vor dem ersten Zug */
    walze: '?',
    /** Screenreader */
    hebel: 'Hebel ziehen',
  },

  /** Noten-Roulette */
  roulette: {
    start: 'Wisch über den Kessel!',
    /** Kugel liegt auf der grünen III (zufällig einer) */
    null: ['III – Drittversuch! Nochmal drehen.', 'Grüne III! Nochmal.', 'Die III. Noch eine Runde!'],
    anleitungNoten: 'Wo die Kugel liegen bleibt, steht deine Note.',
    anleitungFarbe: 'Rot heißt bestanden, Schwarz heißt durchgefallen.',
    drehe: (n: number) => `Drehungen bisher: ${n}`,
    /** Screenreader */
    kessel: 'Kessel drehen',
  },

  /** Schätzfrage vor dem Los */
  schaetzen: {
    frage: 'Was schätzt du?',
    text: 'Tipp deine Note, bevor du sie siehst.',
    bestanden: '✓ Bestanden',
    durchgefallen: '✗ Durchgefallen',
    weissNicht: 'Keine Ahnung',
    /** Screenreader */
    fenster: 'Note schätzen',
  },

  /** Ergebnis nach dem Rubbeln */
  ergebnis: {
    titel: {
      jackpot: 'HAUPTGEWINN!',
      win: 'GEWONNEN!',
      small: 'BESTANDEN!',
      niete: 'NIETE',
    },
    /** Sprüche je Note; jedes Los zieht einen davon */
    sprueche: {
      '1,0': ['Besser wird’s nicht.', 'Volle Punktzahl.', 'Eine glatte Eins.', 'Mehr geht nicht.'],
      '1,3': ['Fast perfekt.', 'Eins Komma drei, ganz vorne dabei.', 'Da hat jemand gelernt.'],
      '1,7': ['Sehr gut gemacht.', 'Immer noch eine Eins vor dem Komma.', 'Da kann man nicht meckern.', 'Starkes Los!'],
      '2,0': ['Eine runde Zwei. Solide.', 'Gut ist gut.', 'Glatt durchgezogen.', 'Die Zwei steht dir.'],
      '2,3': ['Kann sich sehen lassen.', 'Gutes Mittelfeld', 'Ordentlich abgeliefert.', 'Da steht eine Zwei vorne. Passt.'],
      '2,7': ['Zwei ist Zwei.', 'gut ist gut.', 'Wer zählt schon Nachkommastellen?', 'Durchaus vorzeigbar.'],
      '3,0': ['Befriedigend. Das Wort sagt alles.', 'Eine Drei, mitten ins Ziel.', 'Bestanden mit Luft nach oben.', 'Solides Handwerk.'],
      '3,3': ['Bestanden ist bestanden.', 'Credits sind Credits.', 'Geschafft, und nur das zählt.', 'Abhaken und weiter.'],
      '3,7': ['Drin ist drin.', 'Bestanden, Haken dran.', 'Nicht schön, aber selten.', 'Fragt in fünf Jahren keiner mehr.'],
      '4,0': ['Vier gewinnt!', 'Punktlandung auf der Linie.', 'Knapper geht’s nicht.', 'Die schönste Vier der Welt.'],
      '5,0': ['Dieses Los war’s leider nicht.', 'Niete. Kopf hoch, es gibt noch Lose.', 'Pech im Spiel …', 'Das Modul hat diesmal gewonnen.'],
      '✓': ['Bestanden ist bestanden.', 'Haken dran.', 'Geschafft!', 'Besser geht’s nicht.'],
      '✗': ['Dieses Los war’s leider nicht.', 'Niete. Kopf hoch, es gibt noch Lose.', 'Pech im Spiel …', 'Das Modul hat diesmal gewonnen.'],
    } as Record<string, string[]>,
    versuch: (n: number) => `${n}. Versuch`,
    credits: (n: string | number) => `${n} Credits`,
    knopf: 'Ab in die Sammlung',
    /** Schnitt vorher → nachher */
    schnitt: 'Dein Schnitt',
    schnittErster: 'Dein erster Schnitt',
    /** Schätzung */
    volltreffer: 'Volltreffer! Genau so geschätzt.',
    knapp: (tipp: string) => `Knapp: geschätzt ${tipp}.`,
    daneben: (tipp: string) => `Geschätzt: ${tipp}.`,
    trefferBilanz: (n: number, von: number) => `Treffer insgesamt: ${n} von ${von}`,
    /** Zenturie: Platz beim Öffnen */
    platz: (nr: number, von: number) => `Du bist Nr. ${nr} von ${von}, die ihr Los geöffnet haben.`,
    /** Screenreader */
    fenster: 'Dein Ergebnis',
  },

  /** Nach dem Klick auf eine Benachrichtigung */
  unterwegs: {
    laedt: 'Dein Los wird gedruckt …',
    wartetTitel: 'Dein Los ist noch im Druck',
    wartetText: 'Die Note ist bei dir noch nicht eingetragen. Versuch es gleich nochmal.',
    /** Darunter steht die Fehlermeldung */
    fehlerTitel: 'Druckerstau',
    nochmal: 'Nochmal nachsehen',
    zurueck: 'Zurück',
  },

  onboarding: {
    slogan: 'Deine Noten. Als Rubbellos.',

    /** Hinweis, wenn man wegen einer Löschung abgemeldet wurde */
    beendet: {
      requested: 'Löschung beantragt. In 30 Tagen werden deine Daten vom Server gelöscht. Meldest du dich vorher wieder an, wird die Löschung abgebrochen.',
      pending: 'Du wurdest abgemeldet, weil die Löschung deiner Daten beantragt wurde. Meldest du dich innerhalb von 30 Tagen wieder an, wird sie abgebrochen.',
      gone: 'Deine Daten wurden wie beantragt vom Server gelöscht. Du kannst jederzeit neu anfangen.',
    },

    /** Schritt 1, nur iPhone und Android */
    installieren: {
      titel: 'Erst installieren',
      text: 'Damit dich Drittversuch benachrichtigen kann, muss die App auf deinem Home-Bildschirm liegen:',
      schritte: ['Unten auf das Teilen-Symbol tippen', '„Zum Home-Bildschirm“ wählen', 'Drittversuch vom Home-Bildschirm öffnen'],
      code: 'Dein Einladungscode für gleich:',
      /** Screenreader */
      kopieren: 'Code kopieren',
      /** Screenreader */
      kopiert: 'Code kopiert',
      ueberspringen: 'Ohne Benachrichtigungen im Browser weitermachen',
      /** Android: Benachrichtigungen gehen auch im Browser, die App ist nur bequemer */
      android: {
        titel: 'Als App installieren',
        text: 'Als App liegt Drittversuch auf deinem Startbildschirm und öffnet sich ohne Browserleiste.',
        knopf: 'Jetzt installieren',
        /** Falls der Browser kein Installations-Fenster anbietet */
        schritte: ['Oben rechts auf ⋮ tippen', '„App installieren“ oder „Zum Startbildschirm hinzufügen“ wählen'],
        ueberspringen: 'Im Browser weitermachen',
      },
    },

    /** Schritt 2 */
    code: {
      titel: 'Einladungscode',
      text: 'Den Code bekommst du von der Person, die Drittversuch für deine Zenturie betreibt.',
      feld: 'Code',
      knopf: 'Weiter',
    },

    /** Schritt 3 */
    login: {
      /** Auch Screenreader am Eingabefeld */
      titel: 'CIS-Login',
      punkte: [
        'Dein Passwort wird nur auf diesem Gerät gespeichert, nie auf dem Server.',
        'Der Server reicht deinen Login nur zum Abruf ans CIS durch. Deine Noten speichert er nicht lesbar.',
        'Deine Lose liegen dort nur verschlüsselt, damit du sie auf jedem Gerät hast. Lesen kann sie nur, wer deinen Login kennt.',
      ],
      passwort: 'Passwort',
      knopf: 'Anmelden',
      laedt: 'Das CIS braucht ein paar Sekunden …',
      ungueltig: (beispiel: string) => `Dein CIS-Login ist deine Hochschul-Mail, z. B. ${beispiel}.`,
    },

    /** Schritt 4 */
    angemeldet: {
      titel: 'Angemeldet',
      abgebrochen: (offen: number, fertig: number) =>
        `Willkommen zurück! Die Löschung ist abgebrochen, dein Stand ist wieder da: ${lose(offen)} auf dem Stapel, ${fertig} in der Sammlung.`,
      zurueck: (offen: number, fertig: number) =>
        `Willkommen zurück! Dein Stand von deinen anderen Geräten ist da: ${lose(offen)} auf dem Stapel, ${fertig} in der Sammlung.`,
      keineNoten: 'Im CIS steht noch keine Note. Für jede neue bekommst du ein Rubbellos.',
      noten: (n: number) =>
        n === 1
          ? 'Für deine bisherige Note liegt ein Los auf deinem Stapel – und für jede neue kommt eins dazu.'
          : `Für deine ${n} bisherigen Noten liegen ${n} Lose auf deinem Stapel – und für jede neue kommt eins dazu.`,
      installieren: 'Drittversuch installieren',
      pushKnopf: 'Benachrichtigungen einschalten',
      pushNichtMoeglich: 'Dieser Browser kann keine Benachrichtigungen – schau einfach ab und zu rein.',
      spaeter: 'Später',
    },

    /** Schritt 5 */
    fertig: {
      titel: 'Alles bereit',
      text: (n: number) => `${n === 1 ? 'Dein Los wartet.' : `${n} Lose warten.`} Viel Glück beim Rubbeln!`,
      /** Wenn im CIS noch keine Note steht */
      leer: 'Sobald eine Note im CIS steht, liegt hier dein erstes Los.',
      knopf: 'Zum Stapel',
    },
  },

  einstellungen: {
    /** Tooltip am Pfeil */
    zurueck: 'Zurück',
    /** Screenreader */
    zurueckZuLosen: 'Zurück zu den Losen',
    titel: 'Einstellungen',
    ton: 'Ton',
    vibration: 'Vibration',
    nurAndroid: 'Nur auf Android',

    push: {
      titel: 'Benachrichtigungen',
      gesperrt: 'Nur als installierte App möglich',
      text: 'Meldung, sobald ein neues Los da ist. Bei Wahlmodulen kann sie ausbleiben, das Los kommt dann beim nächsten Aktualisieren.',
      testKnopf: 'Test-Benachrichtigung schicken',
      testGesendet: (fuer: string, wo: string) =>
        `Ist unterwegs und sollte in ein paar Sekunden da sein. Nichts gekommen? Dann sind Mitteilungen für ${fuer} im System ausgeschaltet: ${wo}`,
      // Werden oben für „fuer“ eingesetzt
      fuerApp: 'Drittversuch',
      fuerBrowser: 'diesen Browser',
      /** Werden oben für „wo“ eingesetzt */
      wo: {
        iphone: 'Einstellungen → Mitteilungen → Drittversuch.',
        android: 'Einstellungen → Apps → dein Browser → Benachrichtigungen.',
        mac: 'Systemeinstellungen → Mitteilungen → dein Browser, und kein Fokus-Modus an.',
        windows: 'Einstellungen → System → Benachrichtigungen → dein Browser.',
        sonst: 'Schau in den Benachrichtigungs-Einstellungen deines Systems nach.',
      },
      testFehler: 'Das hat nicht geklappt. Schalte Benachrichtigungen aus und wieder ein.',
    },

    daten: {
      titel: 'Deine Daten',
      text: 'Dein Login bleibt auf diesem Gerät, deine Lose liegen verschlüsselt auf dem Server.',
      mehr: 'Mehr dazu',
      angemeldetAls: (login: string) => `Angemeldet als ${login}`,
      abmelden: 'Abmelden',
      loeschen: 'Löschung beantragen',
    },

    /** Knöpfe in den Fenstern */
    abbrechen: 'Abbrechen',
    schliessen: 'Schließen',

    /** Fenster „Mehr dazu“: je Absatz der fette Anfang und der Rest */
    datenFenster: {
      titel: 'Was mit deinen Daten passiert',
      absaetze: [
        {
          fett: 'Dein CIS-Login',
          rest: 'bleibt auf diesem Gerät. Der Drittversuch-Server reicht ihn nur zum Abruf ans CIS durch und speichert ihn nicht.',
        },
        {
          fett: 'Deine Lose und deine Sammlung',
          rest: 'liegen zusätzlich verschlüsselt auf dem Server, damit du auf jedem Gerät denselben Stand hast. Den Schlüssel hat nur, wer deinen CIS-Login kennt.',
        },
        {
          fett: 'Für Benachrichtigungen',
          rest: 'kennt der Server die Adresse dieses Geräts und die Nummern deiner Module – keine Noten, keinen Namen.',
        },
      ],
    },

    abmeldenFenster: {
      titel: 'Abmelden?',
      absaetze: [
        'Login, Lose und Sammlung werden von diesem Gerät gelöscht.',
        'Auf dem Server bleibt die verschlüsselte Kopie. Meldest du dich wieder an, ist alles zurück.',
      ],
      knopf: 'Abmelden',
      nichtGesichert: 'Dein letzter Stand konnte nicht hochgeladen werden. Wenn du dich jetzt abmeldest, kann er verloren gehen.',
      trotzdem: 'Trotzdem abmelden',
    },

    loeschenFenster: {
      titel: 'Löschung beantragen?',
      absaetze: [
        'Du wirst auf allen Geräten abgemeldet. In 30 Tagen werden deine Lose und deine Sammlung vom Server gelöscht.',
        'Meldest du dich vorher wieder an, wird die Löschung abgebrochen und alles ist wieder da.',
      ],
      knopf: 'Löschung beantragen',
    },
  },

  /** Fehlermeldungen */
  fehler: {
    login: 'Benutzername oder Passwort stimmen nicht.',
    code: 'Der Einladungscode ist ungültig.',
    zenturie: 'Dieser Drittversuch ist nur für eine andere Zenturie.',
    cis: 'Das CIS antwortet gerade nicht. Versuch es gleich nochmal.',
    rate: 'Zu viele Versuche. Warte kurz.',
    network: 'Keine Verbindung zum Drittversuch-Server.',
    gone: 'Deine Daten wurden gelöscht.',
    pending: 'Die Löschung deiner Daten ist beantragt.',
  },

  /** Fehler beim Einschalten der Benachrichtigungen */
  pushFehler: {
    blockiert: 'Benachrichtigungen sind blockiert. Erlaube sie in den Browser- bzw. Handy-Einstellungen.',
    /** Nur beim Entwickeln zu sehen */
    dev: 'Im Dev-Modus gibt es keine Benachrichtigungen – erst im gebauten Stand.',
    nichtMoeglich: 'Hier sind keine Benachrichtigungen möglich.',
    sonst: 'Das hat nicht geklappt. Versuch es nochmal.',
  },

  /** Die Benachrichtigungen selbst */
  push: {
    titel: 'Neues Rubbellos! 🎟️',
    text: (modul: string) => `${modul} – jetzt freirubbeln.`,
    /** Falls der Modulname fehlt */
    textOhneModul: 'Eine neue Note wartet auf dich.',
    testTitel: 'Drittversuch-Test 🔔',
    testText: 'Benachrichtigungen funktionieren. So meldet sich Drittversuch bei einer neuen Note.',
  },
}
