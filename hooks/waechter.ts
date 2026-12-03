// Wächter für Git-Befehle, die im Leifplanner Außenwirkung haben oder
// fremde Arbeit gefährden. Reine Logik; der Hook steht in register.tsx.

export type Urteil = { art: 'ok' } | { art: 'fragen' | 'sperren'; grund: string }

function teile(befehl: string): string[] {
  return befehl.split(/&&|\|\||;|\|/).map(t => t.trim())
}

export function beurteilen(befehl: string, branch: string): Urteil {
  for (const t of teile(befehl)) {
    if (!/\bgit\s/.test(t)) continue
    if (/\bgit\s+stash\s*$/.test(t) || /\bgit\s+stash\s+(pop|clear|drop)\b/.test(t)) {
      return {
        art: 'sperren',
        grund:
          'Der Git-Stash ist mit allen Worktrees und Chats geteilt. Nutze einen WIP-Commit oder `git stash push -u -m "<tag>"` und `git stash apply <sha>`.',
      }
    }
    if (/\bgit\s+push\b/.test(t)) {
      if (/(\s--force\b|\s-f\b|\s--force-with-lease\b)/.test(t)) {
        return { art: 'fragen', grund: 'Force-Push überschreibt Remote-Stand.' }
      }
      const zielMain =
        /\s(origin\s+)?(\S+:)?main\b/.test(t) || (branch === 'main' && !/\s\S+:\S+/.test(t))
      if (zielMain) {
        return {
          art: 'fragen',
          grund: 'Push auf main löst die Produktion aus. Nur auf ausdrücklichen Auftrag.',
        }
      }
    }
    if (/\bgit\s+reset\s+--hard\b/.test(t)) {
      return {
        art: 'fragen',
        grund: 'reset --hard verwirft lokale Änderungen, auch die anderer Chats im selben Ordner.',
      }
    }
    if (/\bgit\s+(checkout|restore)\s+(--\s+)?\.\s*$/.test(t)) {
      return { art: 'fragen', grund: 'Verwirft alle lokalen Änderungen im Ordner, auch fremde.' }
    }
  }
  return { art: 'ok' }
}
