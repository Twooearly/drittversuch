import { describe, expect, it } from 'vitest'
import { isValidLogin, normalizeLogin } from './login'

describe('CIS-Login', () => {
  it('ergänzt die Domain, wenn nur die Nummer eingetippt wird', () => {
    expect(normalizeLogin('12345')).toBe('12345@nordakademie.de')
    expect(normalizeLogin(' 12345 ')).toBe('12345@nordakademie.de')
  })

  it('lässt eine vollständige Adresse stehen, nur kleingeschrieben und ohne Leerzeichen', () => {
    expect(normalizeLogin('12345@NordAkademie.de ')).toBe('12345@nordakademie.de')
    expect(normalizeLogin('12345 @nordakademie.de')).toBe('12345@nordakademie.de')
  })

  it('akzeptiert nur Matrikelnummer@nordakademie.de', () => {
    expect(isValidLogin('12345@nordakademie.de')).toBe(true)
    expect(isValidLogin('erika@nordakademie.de')).toBe(false)
    expect(isValidLogin('12345@gmail.com')).toBe(false)
    expect(isValidLogin('12345@nordakademieXde')).toBe(false)
    expect(isValidLogin('')).toBe(false)
  })
})
