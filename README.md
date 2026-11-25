# Naklos

Noten aus dem CIS der NORDAKADEMIE als Rubbellos. Sobald eine neue Note eingetragen ist, kommt eine Benachrichtigung –
die Note selbst sieht man erst nach dem Freirubbeln.

Drei Los-Arten: **3 gewinnt** (3x3, drei gleiche Noten), **Doppelt gemoppelt** (die doppelte Note zählt) und der
**Noten-Bandit** (Hebel ziehen, bis drei Gleiche stehen).

## Wie es funktioniert

- Die App ist eine PWA (Preact, Tailwind + daisyUI). Login, Noten und Lose liegen nur auf dem Gerät (IndexedDB).
- Der Server liest das CIS über das `nak`-Binary aus [nak-api](https://github.com/Raindancer118/nak-api):
  - **Relay** (`POST /api/grades`): Die App schickt den Login mit, der Server ruft die Noten ab und gibt sie zurück.
    Der Sitzungsordner wird direkt danach gelöscht, Inhalte werden nicht protokolliert.
  - **Watcher**: fragt mit dem Login des Betreibers alle 15 Minuten ab und verschickt bei einer neuen Note einen Web Push
    an alle Geräte, die dieses Modul belegen.

### Was der Server speichert (`/data`)

| Datei | Inhalt |
| --- | --- |
| `vapid.json` | Schlüssel für Web Push |
| `vaults/` | Geräte-Sync: je Person eine verschlüsselte Ablage (bekannte Noten, Lose, Fortschritt). Schlüssel und Dateiname leitet die App per PBKDF2 aus dem CIS-Login ab; der Server sieht nur Chiffretext. |
| `deletions.json` | Offene Löschanträge (Ablage-ID, Push-Adresse, Fälligkeit) und die IDs bereits gelöschter Ablagen, damit noch angemeldete Geräte sich abmelden |
| `subscriptions.json` | Push-Adresse je Gerät und dessen Modulnummern – keine Noten, keine Namen |
| `seen.json` | Je Modul des Betreibers ein Hash der Note (zum Erkennen von Änderungen). Weil es nur wenige mögliche Noten gibt, lässt er sich zurückrechnen. |
| `watch-owner/` | Aktive CIS-Sitzung des Betreibers – damit kommt man ins CIS |

`/data` ist also so vertraulich wie der CIS-Login des Betreibers: nicht in ungeschützte Backups legen.

Zum Geräte-Sync: Wer sich auf einem zweiten Gerät mit demselben CIS-Login anmeldet, bekommt denselben Stand. Lose sind auf
allen Geräten gleich, weil ihre Anordnung aus Schlüssel und Note abgeleitet wird; Fortschritt kann nur wachsen, deshalb lassen
sich Stände immer zusammenführen. Das schützt gegen ein Datenleck am Server, nicht gegen einen böswilligen Betreiber: Der
sieht über den Relay ohnehin Login und Noten. Nach einem Passwortwechsel zieht die Ablage beim nächsten Login um.

Der Login des Betreibers steht in `.env`. Das Passwort gehört in einfache Anführungszeichen (`CIS_PASS='…'`), damit Docker
Compose Zeichen wie `$` nicht als Variable liest. `VAPID_SUBJECT` muss eine echte Kontaktadresse sein; mit einem Platzhalter
lehnt Apple die Benachrichtigungen ab, deshalb startet der Server dann nicht. Logins anderer Personen werden nie gespeichert; beim Abruf laufen sie und die
Noten durch den Arbeitsspeicher des Servers. Wer mitmacht, vertraut also dem Betreiber.

## Betrieb

```sh
cp .env.example .env      # CIS_USER, CIS_PASS, INVITE_CODE ausfüllen
docker compose up -d --build
```

Der Container lauscht auf `127.0.0.1:8787`. Davor gehört ein Reverse Proxy mit HTTPS (ohne HTTPS gibt es weder
Installation noch Benachrichtigungen), zum Beispiel mit Caddy:

```caddyfile
naklos.example.org {
	reverse_proxy 127.0.0.1:8787
}
```

Einladungslink für die Zenturie: `https://naklos.example.org/?code=DEIN_CODE`

Auf dem iPhone muss Naklos zuerst über „Teilen → Zum Home-Bildschirm“ installiert und von dort geöffnet werden; erst
dann sind Benachrichtigungen möglich. Die App führt durch diese Schritte.

Test-Benachrichtigung an alle angemeldeten Geräte:

```sh
curl -X POST https://naklos.example.org/api/admin/test-push \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H 'content-type: application/json' -d '{}'
```

## Entwicklung

Braucht Node 24 oder neuer (der Server läuft direkt aus den TypeScript-Dateien).

```sh
npm install
npm test                  # Los-Logik, Noten-Abgleich, Relay, Push, Watcher

# Server ohne CIS: ein Fake-Binary liefert server/dev/fixture.json
NAK_BIN=$PWD/server/dev/fake-nak.mjs ADMIN_TOKEN=admin npm run dev:server
npm run dev               # Frontend mit Hot Reload, leitet /api an den Server weiter
```

Einladungscode in der Entwicklung: `dev`. Login beliebig; das Passwort `falsch` simuliert einen abgelehnten Login,
`kaputt` ein nicht erreichbares CIS. Wer in `fixture.json` bei einem Modul eine Note einträgt, bekommt beim nächsten
Abgleich ein Los. Benachrichtigungen und Offline-Betrieb gibt es nur im gebauten Stand (`npm run build`, dann
`npm start`).

Unter **Einstellungen → Probe-Los** lassen sich Los-Art und Note frei wählen.

## Noch offen

- **Bestätigungsmail beim Löschantrag:** Der Server ruft nach jedem Antrag einen `DeletionNotifier` auf
  (`server/src/deletion.ts`, eingehängt in `server/src/index.ts`), verschickt wird aber noch nichts – und eine Mailadresse
  kennt der Server bisher nicht. Der Text in der App kündigt die Mail schon an.

**Vor dem Livegang entfernen** (nur zum Testen da):

- Probe-Los (Onboarding-Schritt „Probe-Los rubbeln“ bzw. „Erst ein Probe-Los“, `createDemoTicket`)
- Manuelles Los in den Einstellungen (Abschnitt „Probe-Los“ mit freier Los-Art und Note)

- Benachrichtigungen kommen nur für Module, die der Betreiber selbst belegt. Andere Wahlmodule erscheinen beim Öffnen
  der App. Weitere Watcher-Accounts sind in `server/src/config.ts` vorbereitet.
