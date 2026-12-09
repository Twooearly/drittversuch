import { tierOf } from '../lib/grades'
import { type Page, type Slot, heftPages } from '../lib/heft'
import { useStore } from '../lib/store'
import { T } from '../texte'
import { PackMini } from './Pack'

function Place({ slot, hidden }: { slot: Slot; hidden: boolean }) {
  const { module } = slot
  if (slot.kind === 'pack') {
    return (
      <a href={`#/los/${slot.ticket.id}`} class="heft-pack">
        <PackMini ticket={slot.ticket} />
      </a>
    )
  }
  if (slot.kind === 'empty') {
    return (
      <div class="heft-slot" aria-label={`${module.title}: ${T.heft.offen}`}>
        <p class="heft-title">{module.title}</p>
        <p class="text-xs opacity-70">{module.nr}</p>
      </div>
    )
  }
  const t = slot.kind === 'card' || slot.kind === 'failed' ? slot.ticket : null
  const chip = !t ? (
    <span class="grade-chip grade-hidden heft-anerkannt font-display">{T.heft.anerkannt}</span>
  ) : hidden ? (
    <span class="grade-chip grade-hidden font-display" aria-label={T.start.noteAusgeblendet}>
      {T.start.noteVerdeckt}
    </span>
  ) : (
    <span class={`grade-chip grade-${tierOf(t.value, t.status)} font-display`}>{t.label}</span>
  )
  const body = (
    <>
      {chip}
      <p class="heft-title mt-1.5">{module.title}</p>
      {t && t.attempt > 1 && <p class="heft-versuch">{T.los.packVersuch(t.attempt)}</p>}
    </>
  )
  return t ? (
    <a href={`#/los/${t.id}`} class={`ticket ticket-${t.kind} heft-card${slot.kind === 'failed' ? ' heft-failed' : ''}`}>
      {body}
    </a>
  ) : (
    <div class="ticket heft-card heft-generic">{body}</div>
  )
}

export function pageTitle(page: Page): string {
  return page.semester === null ? T.heft.weitere : T.heft.semester(page.semester)
}

export const filled = (slots: Slot[]) => slots.filter((s) => s.kind === 'card' || s.kind === 'recognized').length

/** Eine Seite: Überschrift mit Stand, darunter ein Platz je Modul */
export function HeftPage({ page, hidden }: { page: Page; hidden: boolean }) {
  return (
    <>
      <h2 class="section-title flex items-baseline justify-between">
        {pageTitle(page)}
        <span class="text-sm">{T.heft.stand(filled(page.slots), page.slots.length)}</span>
      </h2>
      <ul class="heft-grid">
        {page.slots.map((slot) => (
          <li key={slot.module.nr}>
            <Place slot={slot} hidden={hidden} />
          </li>
        ))}
      </ul>
    </>
  )
}

/** Sammelheft auf der Startseite: alle Seiten untereinander */
export function Heft() {
  const { catalog, plan, tickets, settings } = useStore()
  return (
    <>
      {heftPages(catalog, plan, tickets).map((page) => (
        <section key={page.semester ?? 'weitere'} class="mt-8">
          <HeftPage page={page} hidden={!!settings.hideGrades} />
        </section>
      ))}
    </>
  )
}
