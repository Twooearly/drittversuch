import { SCALE, SYMBOL_FAIL, SYMBOL_PASS } from '../lib/grades'
import type { Ticket } from '../lib/types'
import { sfx } from '../scratch/audio'
import { T } from '../texte'

/** Vor dem ersten Rubbeln: Note tippen. Zahl-Noten über die Skala, ✓/✗-Noten über bestanden/durchgefallen. */
export function Guess({ ticket, onGuess }: { ticket: Ticket; onGuess: (guess: string) => void }) {
  const numeric = (SCALE as readonly string[]).includes(ticket.label)
  const options: [string, string][] = numeric ? SCALE.map((g) => [g, g]) : [[SYMBOL_PASS, T.schaetzen.bestanden], [SYMBOL_FAIL, T.schaetzen.durch]]
  const pick = (g: string) => {
    sfx.pop()
    onGuess(g)
  }
  return (
    <div class="guess" role="group" aria-label={T.schaetzen.fenster}>
      <p class="font-display text-2xl leading-none">{T.schaetzen.frage}</p>
      <p class="mt-1 text-sm opacity-80">{T.schaetzen.text}</p>
      <div class={`mt-3 grid gap-2 ${numeric ? 'grid-cols-4' : 'grid-cols-2'}`}>
        {options.map(([value, text]) => (
          <button key={value} type="button" class={`guess-chip font-display ${numeric ? '' : 'guess-chip-word'}`} onClick={() => pick(value)}>
            {text}
          </button>
        ))}
      </div>
      <button type="button" class="btn btn-ghost btn-sm mt-2 w-full" onClick={() => onGuess('')}>
        {T.schaetzen.weissNicht}
      </button>
    </div>
  )
}
