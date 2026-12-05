import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SERVICE_MS,
  SONDE_MS,
  openAttachment,
  type AttachmentMessages,
} from '../src/core/attachments';

const ORIGINE = 'https://demo.example.invalid';
const URL_PIECE = ORIGINE + '/pronote/piece.pdf';

const MESSAGES: AttachmentMessages = {
  notCollected: 'pas encore collectée',
  unknown: 'introuvable',
  failed: 'échec',
  blocked: 'bloquée',
  unavailable: 'relais indisponible',
};

/** Un onglet factice SANS document : la carte retombe sur `location.replace`. */
const faireOnglet = () => ({
  opener: {} as unknown,
  location: { replace: vi.fn() },
  close: vi.fn(),
});

/** Un onglet factice AVEC un document vide, comme celui de `window.open('')`. */
const faireOngletAvecDocument = () => ({
  ...faireOnglet(),
  document: document.implementation.createHTMLDocument(''),
});

const espionnerOuverture = (onglet: object) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- un onglet factice réduit aux membres que la fonction emploie ; l'environnement de test n'ouvre aucune fenêtre réelle.
  vi.spyOn(window, 'open').mockReturnValue(onglet as unknown as Window);

const repondant = (reponse: unknown) => ({
  callForResponse: vi.fn(() => Promise.resolve(reponse)),
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('openAttachment — plafond de l’appel au service', () => {
  it('referme l’onglet blanc et rend l’échec quand le service ne répond jamais', async () => {
    vi.useFakeTimers();
    const onglet = faireOnglet();
    espionnerOuverture(onglet);
    const ctx = { callForResponse: vi.fn(() => new Promise<unknown>(() => undefined)) };
    const resultat = openAttachment(ctx, 'dev_enfant', '0123456789abcdef', ORIGINE, MESSAGES);
    await vi.advanceTimersByTimeAsync(SERVICE_MS);
    await expect(resultat).resolves.toBe('échec');
    expect(onglet.close).toHaveBeenCalled();
    expect(onglet.location.replace).not.toHaveBeenCalled();
  });

  it('dirige l’onglet quand le service répond avant le plafond', async () => {
    const onglet = faireOnglet();
    espionnerOuverture(onglet);
    const ctx = repondant({ url: URL_PIECE });
    const resultat = await openAttachment(ctx, 'dev_enfant', '0123456789abcdef', ORIGINE, {
      ...MESSAGES,
      unavailable: undefined,
    });
    expect(resultat).toBeUndefined();
    expect(onglet.location.replace).toHaveBeenCalledWith(URL_PIECE);
    expect(onglet.close).not.toHaveBeenCalled();
  });
});

describe('openAttachment — plafond de la sonde', () => {
  it('passe un signal de délai à la sonde, et ouvre quand même si elle expire', async () => {
    const onglet = faireOnglet();
    espionnerOuverture(onglet);
    // Le délai est simulé déjà écoulé : attendre huit vraies secondes ne
    // testerait rien de plus que le branchement du signal.
    const delai = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation(() => AbortSignal.abort(new DOMException('délai', 'TimeoutError')));
    // Une sonde qui ne répond jamais, sauf à l'abandon de son signal.
    const sonde = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_, rejeter) => {
          const signal = init?.signal;
          if (signal?.aborted) rejeter(signal.reason);
          signal?.addEventListener('abort', () => {
            rejeter(signal.reason);
          });
        })
    );
    vi.stubGlobal('fetch', sonde);
    const ctx = repondant({ url: URL_PIECE });
    const resultat = await openAttachment(ctx, 'dev_enfant', '0123456789abcdef', ORIGINE, MESSAGES);
    expect(delai).toHaveBeenCalledWith(SONDE_MS);
    // Une sonde sans réponse n'est pas un refus mesuré : le document s'ouvre.
    expect(resultat).toBeUndefined();
    expect(sonde).toHaveBeenCalledTimes(1);
    expect(onglet.location.replace).toHaveBeenCalledWith(URL_PIECE);
  });

  it('retient le document quand le relais répond par une erreur', async () => {
    const onglet = faireOnglet();
    espionnerOuverture(onglet);
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() => Promise.resolve(new Response('', { status: 502 })))
    );
    const resultat = await openAttachment(
      repondant({ url: URL_PIECE }),
      'dev_enfant',
      '0123456789abcdef',
      ORIGINE,
      MESSAGES
    );
    expect(resultat).toBe('relais indisponible');
    expect(onglet.close).toHaveBeenCalled();
    expect(onglet.location.replace).not.toHaveBeenCalled();
  });
});

describe('openAttachment — Referer', () => {
  it('navigue par un lien noreferrer posé dans le document de l’onglet', async () => {
    const onglet = faireOngletAvecDocument();
    espionnerOuverture(onglet);
    const clic = vi
      .spyOn(onglet.document.defaultView?.HTMLAnchorElement.prototype ?? HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const resultat = await openAttachment(
      repondant({ url: URL_PIECE }),
      'dev_enfant',
      '0123456789abcdef',
      ORIGINE,
      { ...MESSAGES, unavailable: undefined }
    );
    expect(resultat).toBeUndefined();
    const lien = onglet.document.querySelector('a');
    expect(lien?.getAttribute('href')).toBe(URL_PIECE);
    expect(lien?.rel.split(' ')).toContain('noreferrer');
    expect(clic).toHaveBeenCalledTimes(1);
    // La navigation part du lien, pas de `location.replace` appelé d'ici.
    expect(onglet.location.replace).not.toHaveBeenCalled();
    // Le lien vers la fenêtre d'origine est coupé avant tout.
    expect(onglet.opener).toBeNull();
  });
});
