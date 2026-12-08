#!/usr/bin/env node
// Steht in der Entwicklung für das echte nak-Binary: gibt eine Fixture im Format von `nak tool cis_grades` aus.
// Passwort "falsch" simuliert einen abgelehnten Login, "kaputt" ein nicht erreichbares CIS.
// Steht in der Fixture "password": "…", wird jedes andere Passwort abgelehnt (Passwortwechsel testen).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

if (process.env.CIS_PASS === 'falsch') {
  console.error('CIS login: login failed — wrong credentials?')
  process.exit(1)
}
if (process.env.CIS_PASS === 'kaputt') {
  console.error('Get "https://cis.nordakademie.de": dial tcp: connection refused')
  process.exit(1)
}
const file = process.env.NAK_FAKE_FIXTURE || fileURLToPath(new URL('./fixture.json', import.meta.url))
const text = readFileSync(file, 'utf8')
// Optional: steht in der Fixture ein "password", gilt nur dieses (zum Testen eines Passwortwechsels)
const { password } = JSON.parse(text)
if (password && process.env.CIS_PASS !== password) {
  console.error('CIS login: login failed — wrong credentials?')
  process.exit(1)
}
// "Wer bin ich": Zenturie aus der Fixture, sonst I23a
if (process.argv[3] === 'cis_status') process.stdout.write(JSON.stringify({ zenturie: JSON.parse(text).zenturie ?? 'I23a' }))
// Studienplan: aus der Fixture, sonst jedes Modul ins 1. Semester
else if (process.argv[3] === 'cis_studienplan') {
  const f = JSON.parse(text)
  process.stdout.write(JSON.stringify(f.studienplan ?? { modules: f.overview.modules.map((m) => ({ module_nr: m.module_nr, exam_semester: 1 })) }))
} else process.stdout.write(text)
