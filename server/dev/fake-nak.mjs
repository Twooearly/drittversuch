#!/usr/bin/env node
// Steht in der Entwicklung für das echte nak-Binary: gibt eine Fixture im Format von `nak tool cis_grades` aus.
// Passwort "falsch" simuliert einen abgelehnten Login, "kaputt" ein nicht erreichbares CIS.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

if (process.env.CIS_PASS === 'falsch') {
  console.error('CIS login: invalid credentials')
  process.exit(1)
}
if (process.env.CIS_PASS === 'kaputt') {
  console.error('Get "https://cis.nordakademie.de": dial tcp: connection refused')
  process.exit(1)
}
const file = process.env.NAK_FAKE_FIXTURE || fileURLToPath(new URL('./fixture.json', import.meta.url))
process.stdout.write(readFileSync(file, 'utf8'))
