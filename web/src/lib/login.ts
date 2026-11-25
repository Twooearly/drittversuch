/** Jeder CIS-Login ist die Hochschul-Mail: Matrikelnummer@nordakademie.de */
export const LOGIN_DOMAIN = 'nordakademie.de'
export const LOGIN_EXAMPLE = `12345@${LOGIN_DOMAIN}`

/** Leerzeichen weg, klein geschrieben; nur die Nummer eingetippt → Domain ergänzen */
export function normalizeLogin(input: string): string {
  const value = input.replace(/\s+/g, '').toLowerCase()
  return /^\d+$/.test(value) ? `${value}@${LOGIN_DOMAIN}` : value
}

export function isValidLogin(login: string): boolean {
  return new RegExp(`^\\d+@${LOGIN_DOMAIN.replace('.', '\\.')}$`).test(login)
}
