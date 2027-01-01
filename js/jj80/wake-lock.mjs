// Screen Wake Lock für die 30-Minuten-Beat-Messung in ivdj-supreme.html.
// Ohne DOM-Abhängigkeit: Browser-Objekte werden injiziert, damit die Logik
// mit node:test und Attrappen geprüft werden kann. Keine Netzwerkzugriffe.
//
// Die Sperre verhindert nur die Bildschirmsperre. Ein Hintergrund-Tab macht
// die Messung weiterhin ungültig; ivdj-supreme.html beendet sie beim Verlassen
// des Tabs, und dieses Modul gibt die Sperre dabei frei.

export const WAKE_STATES = Object.freeze({
  IDLE: 'idle',
  ACTIVE: 'active',
  WAITING: 'waiting',
  RELEASED: 'released',
  STOPPED: 'stopped',
  UNAVAILABLE: 'unavailable',
});

/**
 * @param {object} deps
 * @param {{wakeLock?: {request: (type: string) => Promise<any>}}} deps.nav  navigator
 * @param {boolean} deps.isSecureContext                                 window.isSecureContext
 * @param {{hidden: boolean}} deps.doc                                   document (liest nur `hidden`)
 * @param {(status: {state: string, text: string}) => void} [deps.onStatus]
 */
export function createWakeLockGuard({ nav, isSecureContext, doc, onStatus }) {
  const report = (state, text) => { if (typeof onStatus === 'function') onStatus({ state, text }); };

  let sentinel = null;   // aktuell gehaltene WakeLockSentinel
  let wanted = false;    // Messung läuft und soll den Bildschirm wach halten
  let epoch = 0;         // erhöht bei jedem stop(), verwirft veraltete Anforderungen

  function supported() {
    return Boolean(isSecureContext && nav && nav.wakeLock && typeof nav.wakeLock.request === 'function');
  }

  function unavailableText() {
    const reason = !isSecureContext
      ? 'Seite läuft nicht über HTTPS'
      : 'Browser unterstützt die Screen Wake Lock API nicht';
    return `Wake-Lock nicht verfügbar: ${reason}. Bildschirm während der Messung manuell wach halten.`;
  }

  function onSentinelRelease(held) {
    // Vom System oder Browser freigegeben (nicht durch stop(), das setzt sentinel vorher auf null).
    if (sentinel !== held) return;
    sentinel = null;
    if (wanted) {
      report(WAKE_STATES.RELEASED, 'Wake-Lock vom Browser freigegeben (Energiesparmodus oder Tab verdeckt). Die Messung läuft ohne Bildschirmschutz.');
    }
  }

  async function acquire() {
    if (!supported()) {
      report(WAKE_STATES.UNAVAILABLE, unavailableText());
      return false;
    }
    if (sentinel) return true;
    if (doc && doc.hidden) {
      report(WAKE_STATES.WAITING, 'Wake-Lock wartet, bis der Tab sichtbar ist.');
      return false;
    }
    const myEpoch = epoch;
    try {
      const held = await nav.wakeLock.request('screen');
      if (myEpoch !== epoch || !wanted) {
        // stop() kam während der Anforderung: sofort wieder freigeben.
        try { await held.release(); } catch (e) { /* bereits freigegeben */ }
        return false;
      }
      sentinel = held;
      held.addEventListener('release', () => onSentinelRelease(held));
      report(WAKE_STATES.ACTIVE, 'Wake-Lock aktiv: Bildschirm bleibt während der Messung wach.');
      return true;
    } catch (err) {
      const name = err && err.name ? err.name : 'Fehler';
      report(WAKE_STATES.UNAVAILABLE, `Wake-Lock abgelehnt (${name}). Bildschirm während der Messung manuell wach halten.`);
      return false;
    }
  }

  return {
    /** Zeigt beim Laden an, ob die API nutzbar ist. Fordert noch keine Sperre an. */
    probe() {
      if (supported()) report(WAKE_STATES.IDLE, 'Wake-Lock bereit: wird mit der 30-Minuten-Messung aktiviert.');
      else report(WAKE_STATES.UNAVAILABLE, unavailableText());
      return supported();
    },

    /** Messung startet: Sperre anfordern. */
    start() {
      wanted = true;
      return acquire();
    },

    /** Messung endet (Stop, Abbruch, Tab verdeckt, Seite verlassen): Sperre freigeben. */
    stop() {
      wanted = false;
      epoch++;
      const held = sentinel;
      sentinel = null;
      if (!held) return false;
      try { Promise.resolve(held.release()).catch(() => { /* bereits freigegeben */ }); } catch (e) { /* bereits freigegeben */ }
      report(WAKE_STATES.STOPPED, 'Wake-Lock freigegeben.');
      return true;
    },

    /** Tab wieder sichtbar: nur erneut anfordern, wenn die Messung noch läuft. */
    onVisible() {
      if (!wanted || sentinel) return Promise.resolve(Boolean(sentinel));
      return acquire();
    },

    isHeld() { return sentinel !== null; },
    isWanted() { return wanted; },
  };
}
