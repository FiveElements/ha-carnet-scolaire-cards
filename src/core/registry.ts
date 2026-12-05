import { makeCardClass } from './base-card';
import { CarnetCardEditor } from './editor';
import type { CardSpec } from './types';

interface CustomCardEntry {
  type: string;
  name: string;
  description: string;
  preview?: boolean;
  documentationURL?: string;
}

declare global {
  interface Window {
    customCards?: CustomCardEntry[];
  }
}

const DOCS = 'https://fiveelements.github.io/ha-carnet-scolaire-cards/';

/** Les balises définies par CETTE copie du paquet. */
const definedHere = new Set<string>();

export function defineCard(spec: CardSpec): void {
  if (!customElements.get('carnet-scolaire-card-editor')) {
    customElements.define('carnet-scolaire-card-editor', CarnetCardEditor);
  }
  if (!customElements.get(spec.type)) {
    customElements.define(spec.type, makeCardClass(spec));
    definedHere.add(spec.type);
  } else if (!definedHere.has(spec.type)) {
    // La balise existe sans que cette copie l'ait définie : une autre copie
    // du paquet est chargée (ressource déclarée deux fois, ancien dossier
    // HACS resté après un renommage). La première copie reste en service et
    // celle-ci est ignorée sans un mot — d'où une correction qui « ne prend
    // pas » après une mise à jour. On le dit en console, seul endroit où
    // quelqu'un qui débogue le cherchera.
    console.warn(
      `[carnet-scolaire-cards] la balise <${spec.type}> est déjà définie par une autre copie du paquet : celle-ci est ignorée. Vérifiez les ressources du tableau de bord.`
    );
  }
  window.customCards = window.customCards ?? [];
  if (!window.customCards.some((c) => c.type === spec.type)) {
    window.customCards.push({
      type: spec.type,
      name: spec.name,
      description: spec.description,
      preview: true,
      documentationURL: DOCS,
    });
  }
}
