import { describe, expect, it } from 'vitest';
import { render } from 'lit';
import {
  calendarPage,
  errorState,
  heading,
  listRow,
  unavailableState,
} from '../src/core/ui/parts';
import type { Translate } from '../src/core/types';

const rowOf = (accent: string | null | undefined): HTMLElement => {
  const host = document.createElement('div');
  render(listRow({ primary: 'Maths', accent }), host);
  const row = host.querySelector('.row');
  if (!(row instanceof HTMLElement)) throw new Error('aucune ligne rendue');
  return row;
};

describe('listRow — l’accent de couleur', () => {
  it('pose la couleur filtrée sur une ligne colorée', () => {
    const row = rowOf('#1e88e5');
    expect(row.classList.contains('accented')).toBe(true);
    expect(row.style.getPropertyValue('--pronote-subject-color').trim()).toBe('#1e88e5');
  });

  it('refiltre elle-même l’accent, au lieu de faire confiance à l’appelant', () => {
    // La valeur atteint un attribut `style` : une chaîne non filtrée y
    // ajouterait des propriétés CSS arbitraires.
    const row = rowOf('#fff; position: fixed');
    expect(row.getAttribute('style') ?? '').not.toContain('position');
    expect(row.classList.contains('accented')).toBe(true);
    expect(row.classList.contains('accent-neutre')).toBe(true);
  });

  it('marque neutre une ligne sans couleur, pour qu’elle n’hérite pas de celle d’un ancêtre', () => {
    // La propriété personnalisée est HÉRITÉE : un thème qui la pose plus haut
    // colorait toutes les lignes sans couleur.
    const row = rowOf(null);
    expect(row.classList.contains('accented')).toBe(true);
    expect(row.classList.contains('accent-neutre')).toBe(true);
    expect(rowOf('#1e88e5').classList.contains('accent-neutre')).toBe(false);
  });

  it('ne réserve aucune gouttière pour une liste qui n’est pas codée par couleur', () => {
    const row = rowOf(undefined);
    expect(row.classList.contains('accented')).toBe(false);
    expect(row.textContent).toContain('Maths');
  });
});

const rendre = (gabarit: Parameters<typeof render>[0]): HTMLElement => {
  const host = document.createElement('div');
  render(gabarit, host);
  return host;
};

const t: Translate = (path) => path;

describe('heading', () => {
  it('rend un vrai h2 ou h3, sans changer la classe de rendu', () => {
    for (const level of [2, 3] as const) {
      const titre = rendre(heading(level, 'Devoirs')).querySelector('.title');
      expect(titre?.tagName).toBe(`H${level}`);
      expect(titre?.textContent).toBe('Devoirs');
      // Plus de role ni d'aria-level : la balise porte la sémantique seule.
      expect(titre?.hasAttribute('role')).toBe(false);
      expect(titre?.hasAttribute('aria-level')).toBe(false);
    }
  });
});

describe('calendarPage', () => {
  it('lit la date en toutes lettres par un texte masqué, et masque les deux fragments', () => {
    const page = rendre(
      calendarPage({ month: 'sept.', day: '5' }, 'samedi 5 septembre', '2026-09-05')
    ).querySelector('time.page-calendrier');
    expect(page?.querySelector('.visually-hidden')?.textContent).toBe('samedi 5 septembre');
    expect(page?.getAttribute('datetime')).toBe('2026-09-05');
    for (const fragment of ['.page-calendrier-mois', '.page-calendrier-jour']) {
      expect(page?.querySelector(fragment)?.getAttribute('aria-hidden')).toBe('true');
    }
    // Plus d'aria-label ni de title : le texte masqué les remplace.
    expect(page?.hasAttribute('aria-label')).toBe(false);
    expect(page?.hasAttribute('title')).toBe(false);
  });
});

describe('états annoncés', () => {
  it('affiche « indisponible » sans région vivante, pour éviter une rafale d’annonces', () => {
    // Toutes les cartes passent indisponibles ensemble au redémarrage de
    // Home Assistant : un role="status" sur chacune annoncerait la même
    // phrase autant de fois qu'il y a de cartes.
    const notice = rendre(unavailableState(t)).querySelector('.notice');
    expect(notice?.textContent).toBe('common.unavailable');
    expect(notice?.hasAttribute('role')).toBe(false);
  });

  it('annonce l’échec de rendu en alerte', () => {
    const notice = rendre(errorState(t)).querySelector('.notice.problem');
    expect(notice?.getAttribute('role')).toBe('alert');
    expect(notice?.textContent).toBe('common.render_error');
  });

  it('ne recrée pas le nœud d’alerte à chaque rendu dans le même état', () => {
    // Une alerte est annoncée à l'insertion du nœud : le réutiliser est ce
    // qui évite de la répéter à chaque évènement de la maison.
    const host = document.createElement('div');
    render(errorState(t), host);
    const premier = host.querySelector('[role="alert"]');
    render(errorState(t), host);
    expect(host.querySelector('[role="alert"]')).toBe(premier);
    expect(premier).not.toBeNull();
  });
});

describe('listRow — le rôle', () => {
  it('pose role="listitem" quand on le demande', () => {
    const row = rendre(listRow({ primary: 'Maths', role: 'listitem' })).querySelector('.row');
    expect(row?.getAttribute('role')).toBe('listitem');
  });

  it('ne pose aucun rôle par défaut, comme avant', () => {
    const row = rowOf(undefined);
    expect(row.hasAttribute('role')).toBe(false);
    expect(row.textContent).toContain('Maths');
  });
});
