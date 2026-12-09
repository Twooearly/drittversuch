import { expect, test } from 'vitest'
import { heftPages } from './heft'
import { createTicket } from './tickets'

const ticket = (nr: string, grade: string, done: boolean, attempt = 1) => ({
  ...createTicket({ module_nr: nr, title: nr, grade, grade_value: Number(grade.replace(',', '.')), attempt, status: grade === '5,0' ? 'nicht bestanden' : 'bestanden' }),
  done,
})

test('Plätze je Semester: bestandene Karte, wartende Packung, Durchgefallen, anerkannt, leer; Unbekanntes hinten', () => {
  const catalog = [
    { nr: 'TM1', title: 'Transfer' },
    { nr: 'A2', title: 'Zwei' },
    { nr: 'A1', title: 'Eins' },
    { nr: 'A3', title: 'Drei', recognized: true },
    { nr: 'A4', title: 'Vier' },
    { nr: 'A5', title: 'Fünf' },
  ]
  const tickets = [
    ticket('A1', '1,3', true),
    ticket('A2', '2,0', false),
    ticket('A4', '5,0', true), // durchgefallen: liegt im Heft, bis ein Versuch es überklebt
    ticket('A5', '5,0', true),
    ticket('A5', '3,0', true, 2),
  ]
  const pages = heftPages(catalog, { A1: 1, A2: 1, A3: 2, A4: 2, A5: 2 }, tickets)
  expect(pages.map((p) => p.semester)).toEqual([1, 2, null])
  expect(pages.map((p) => p.slots.map((s) => `${s.module.nr}:${s.kind}`))).toEqual([
    ['A2:pack', 'A1:card'],
    ['A3:recognized', 'A4:failed', 'A5:card'],
    ['TM1:empty'],
  ])
  expect(pages[1].slots[2].kind === 'card' && pages[1].slots[2].ticket.label).toBe('3,0')
})

test('Ohne Studienplan landet alles auf einer Seite', () => {
  expect(heftPages([{ nr: 'A1', title: 'Eins' }], null, []).map((p) => p.semester)).toEqual([null])
})

test('Ohne Modulliste stehen wenigstens die Module mit Los im Heft', () => {
  const pages = heftPages([], null, [ticket('A1', '1,3', true)])
  expect(pages[0].slots.map((s) => `${s.module.nr}:${s.kind}`)).toEqual(['A1:card'])
})
