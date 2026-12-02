# Drittversuch

> Name seit 2026-12-01: **Drittversuch** (vorher Naklos). Nur Schlüssel-Ableitung, Gerätespeicher und Docker-Volume heißen
> intern weiter „naklos“, damit vorhandene Daten lesbar bleiben – nicht umbenennen.

Noten aus dem CIS der NORDAKADEMIE als Rubbellos. Sobald eine neue Note eingetragen ist, kommt eine Benachrichtigung –
die Note selbst sieht man erst nach dem Freirubbeln.

Drei Los-Arten: **3 gewinnt** (3x3, drei gleiche Noten), der **Noten-Bandit** (Hebel ziehen, bis drei Gleiche
stehen) und das **Noten-Roulette** (über den Kessel wischen; die grüne III heißt nochmal drehen). Noten mit Zahl bekommen
eine der drei, die Fächer des Roulettes tragen dann Noten. Noten ohne Zahl (bestanden / nicht bestanden) bekommen den
Banditen mit ✓ und ✗ oder das Roulette: Rot heißt bestanden, Schwarz durchgefallen; geschätzt wird gleich mit der Farbe.

Vor dem ersten Rubbeln fragt das Los nach einer Schätzung; ein Volltreffer gibt Extra-Konfetti und ein 🎯 in der Sammlung.
Das Ergebnis zeigt, wie sich der nach Credits gewichtete Schnitt ändert, und – bei frischen Noten – als wievielte Person
der Zenturie man das Los geöffnet hat.

Den Stapel blättert man durch Wischen nach oben und unten im Kreis durch (das vordere Los wandert hinten unter den Stapel) und öffnet das Los, das gerade vorn liegt.

Jedes Los kommt in einer Packung aus Goldfolie auf den Stapel; welche Los-Art drinsteckt, sieht man erst nach dem Öffnen.
Antippen holt die Packung groß in die Mitte, dann reißt man sie rechts an der Naht (von oben oder unten) auf (ab 85 % reißt sie von
selbst ganz auf, vorher schnappt sie zurück). Mit „Bewegung reduzieren“ genügt ein Tippen. „Ausgepackt“ wird wie der
Rubbel-Fortschritt synchronisiert.

## Wie es funktioniert

- Die App ist eine PWA (Preact, Tailwind + daisyUI). Login, Noten und Lose liegen nur auf dem Gerät (IndexedDB).
- Der Server liest das CIS über das `nak`-Binary aus [nak-api](https://github.com/Raindancer118/nak-api):
  - **Relay** (`POST /api/grades`): Die App schickt den Login mit, der Server ruft die Noten ab und gibt sie zurück.
    Der Sitzungsordner wird direkt danach gelöscht, Inhalte werden nicht protokolliert.
  - **Watcher**: fragt mit dem Login des Betreibers alle 15 Minuten ab und verschickt bei einer neuen Note einen Web Push
    an alle Geräte, die dieses Modul belegen. `GET /api/health/watcher` antwortet mit `503`, wenn seit vier Takten
    (Standard: 1 Stunde) kein Abruf durchging, z.B. nach einem Passwortwechsel. Den Endpoint in einen Uptime-Monitor hängen.

### Was der Server speichert (`/data`)

| Datei | Inhalt |
| --- | --- |
| `vapid.json` | Schlüssel für Web Push |
| `vaults/` | Geräte-Sync: je Person eine verschlüsselte Ablage (bekannte Noten, Lose, Fortschritt). Schlüssel und Dateiname leitet die App per PBKDF2 aus dem CIS-Login ab; der Server sieht nur Chiffretext. |
| `deletions.json` | Offene Löschanträge (Ablage-ID, Fälligkeit) und die IDs bereits gelöschter Ablagen |
| `subscriptions.json` | Push-Adresse je Gerät und dessen noch nicht bestandene Modulnummern – keine Noten, keine Namen |
| `seen.json` | Je Modul des Betreibers ein Hash der Note (zum Erkennen von Änderungen). Weil es nur wenige mögliche Noten gibt, lässt er sich zurückrechnen. |
| `counts.json` | Zenturie-Zähler je Modul und Versuch: anonyme Kennungen (je Person und Modul ein anderer HMAC aus dem Sync-Schlüssel) für „hat das Los“ und „hat es geöffnet“, in Reihenfolge. Keine Noten. Nach 180 Tagen weg. |
| `watch-owner/` | Aktive CIS-Sitzung des Betreibers – damit kommt man ins CIS |

`/data` ist also so vertraulich wie der CIS-Login des Betreibers: nicht in ungeschützte Backups legen.

Zum Geräte-Sync: Wer sich auf einem zweiten Gerät mit demselben CIS-Login anmeldet, bekommt denselben Stand. Lose sind auf
allen Geräten gleich, weil ihre Anordnung aus Schlüssel und Note abgeleitet wird; Fortschritt kann nur wachsen, deshalb lassen
sich Stände immer zusammenführen. Das schützt gegen ein Datenleck am Server, nicht gegen einen böswilligen Betreiber: Der
sieht über den Relay ohnehin Login und Noten. Nach einem Passwortwechsel zieht die Ablage beim nächsten Login um.

Löschen: „Löschung beantragen“ in den Einstellungen meldet sofort alle Geräte ab (sie bekommen für die Ablage `410` und
räumen lokal auf). Nach 30 Tagen löscht der Server die Ablage. Meldet sich die Person vorher wieder an (die App schickt dann
`?login=1`), ist der Antrag abgebrochen und alles wieder da.

Der Login des Betreibers steht in `.env`. Das Passwort gehört in einfache Anführungszeichen (`CIS_PASS='…'`), damit Docker
Compose Zeichen wie `$` nicht als Variable liest. `VAPID_SUBJECT` muss eine echte Kontaktadresse sein; mit einem Platzhalter
lehnt Apple die Benachrichtigungen ab, deshalb startet der Server dann nicht. Logins anderer Personen werden nie gespeichert; beim Abruf laufen sie und die
Noten durch den Arbeitsspeicher des Servers. Wer mitmacht, vertraut also dem Betreiber.

## Betrieb

```sh
# Auf dem Server liegen nur docker-compose.yml und .env (Vorlage: .env.example)
docker compose pull && docker compose up -d
```

Das Image `ghcr.io/twooearly/drittversuch` (amd64 und arm64) baut GitHub bei jedem Push auf `main`, sofern die Tests
durchlaufen. Zurückrollen: `DRITTVERSUCH_TAG=sha-…` in die `.env` und erneut `up -d`. Ist das Paket privat, braucht der
Server einmalig `docker login ghcr.io` mit einem Token (classic) mit `read:packages`.

Die Daten liegen im Volume `naklos-data`; es darf beim Aktualisieren nicht gelöscht werden.

Der Container lauscht auf `127.0.0.1:8787`. Davor gehört ein Reverse Proxy mit HTTPS (ohne HTTPS gibt es weder
Installation noch Benachrichtigungen), zum Beispiel mit Caddy:

```caddyfile
drittversuch.example.org {
	reverse_proxy 127.0.0.1:8787
	# Nur nötig, wenn Zugriffe protokolliert werden: Ablage-ID und Einladungscode gehören nicht ins Log
	log {
		format filter {
			wrap json
			fields {
				request>uri regexp "(/vault/|[?]).*" "${1}REDACTED"
				request>headers>X-Drittversuch-Code delete
			}
		}
	}
}
```

Die App wertet aus `X-Forwarded-For` nur so viele Einträge von rechts aus, wie Proxys davor stehen (`TRUST_PROXY`, Standard 1; mit
Cloudflare davor 2). Ein zu hoher Wert macht die Rate-Limits fälschbar.

Grenzen: 5 abgelehnte CIS-Logins je Konto und 30 falsche Codes je Adresse in 15 Minuten, danach `429`. Das nak-Image ist im
`Dockerfile` per Digest gepinnt und wird nicht von selbst aktualisiert.

Einladungslink für die Zenturie: `https://drittversuch.example.org/#code=DEIN_CODE` (alte Links mit `?code=` gehen weiter, stehen dann aber im Log des Proxys)

Auf dem iPhone muss Drittversuch zuerst über „Teilen → Zum Home-Bildschirm“ installiert und von dort geöffnet werden; erst
dann sind Benachrichtigungen möglich. Die App führt durch diese Schritte.

Test-Benachrichtigung an alle angemeldeten Geräte:

```sh
curl -X POST https://drittversuch.example.org/api/admin/test-push \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H 'content-type: application/json' -d '{}'
```

## Entwicklung

Braucht Node 24 oder neuer (der Server läuft direkt aus den TypeScript-Dateien).

```sh
npm install
npm test                  # Los-Logik, Noten-Abgleich, Relay, Push, Watcher

# Server ohne CIS: ein Fake-Binary liefert server/dev/fixture.json
NAK_BIN=$PWD/server/dev/fake-nak.mjs ADMIN_TOKEN=admin TEST_USERS=12345 npm run dev:server
npm run dev               # Frontend mit Hot Reload, leitet /api an den Server weiter
```

Einladungscode in der Entwicklung: `dev`. Login im echten Format (`12345@nordakademie.de`, die Nummer allein reicht auch), Nummer beliebig; das Passwort `falsch` simuliert einen abgelehnten Login,
`kaputt` ein nicht erreichbares CIS. Wer in `fixture.json` bei einem Modul eine Note einträgt, bekommt beim nächsten
Abgleich ein Los. Benachrichtigungen und Offline-Betrieb gibt es nur im gebauten Stand (`npm run build`, dann
`npm start`).

**Testnutzer:** `CIS_USER` und alle Logins in `TEST_USERS` (`.env`, durch Komma getrennt). Ob jemand dazugehört, sagt der
Server nur nach erfolgreichem CIS-Login; nach einer Änderung `docker compose up -d`. Alle anderen sehen keine Probe-Lose.
Probe-Lose bleiben auf dem Gerät und werden nicht synchronisiert.

Als Testnutzer lassen sich unter **Einstellungen → Probe-Los** Los-Art und Note frei wählen und der Stapel mit 3, 8 oder 20 Losen füllen.

## Noch offen

- **Mails (geplant):** Empfänger ist der CIS-Login der Person – der ist ihre Mailadresse.
  - Beim Löschantrag: Bestätigung, dass in 30 Tagen gelöscht wird und eine erneute Anmeldung das abbricht.
  - Bei erneuter Anmeldung innerhalb der 30 Tage: „Willkommen zurück“-Mail, die Löschung ist abgebrochen.
  - Ansatzpunkte: `request` und `cancel` in `server/src/deletion.ts`.
    Der Server kennt den Login bisher nicht; die App müsste ihn beim Antrag mitschicken und der Server ihn bis zur
    Löschung bzw. zum Abbruch beim Antrag speichern. Für die „Willkommen zurück“-Mail reicht das, weil der Abbruch über
    die Ablage-ID dem Antrag zugeordnet wird.
  - Die App erwähnt Mails noch nicht; die Texte kommen dazu, wenn der Versand steht.
- **Haptik auf dem iPhone (Experiment, nach dem Deploy am Gerät testen):** `navigator.vibrate` gibt es auf iOS nicht, und
  die `vibrate`-Option von Benachrichtigungen ignoriert iOS. Möglicher Umweg: Safari ab iOS 18 gibt beim Umlegen eines
  Schalters (`<input type="checkbox" switch>`) ein kurzes haptisches Feedback; ein unsichtbarer Schalter, der beim Rubbeln
  umgelegt wird, könnte das nutzen. Inoffiziell – zu prüfen: geht es in der installierten App, auch beim Wischen (nicht nur
  beim Tippen), und wie oft hintereinander. Wenn ja: Vibration-Schalter in den Einstellungen auf dem iPhone wieder freigeben.

- **Verpackung am Gerät feinjustieren (nach dem Deploy):** wie zäh die Naht ist (`GRAB`, `SLIP`, `COMMIT`, `SPREAD` in
  `web/src/components/Pack.tsx`), wie weit der Streifen sich biegt und wie die Hälften wegfliegen (`strip-fall`,
  `body-pull` in `web/src/style.css`, `emerge` in `web/src/screens/TicketScreen.tsx`). Im Browser am Mac geprüft, mit dem Finger noch nicht.

- Benachrichtigungen kommen nur für Module, die der Betreiber selbst belegt. Andere Wahlmodule erscheinen beim Öffnen
  der App. Weitere Watcher-Accounts sind in `server/src/config.ts` vorbereitet.
