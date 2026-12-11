import { html, type TemplateResult } from 'lit';
import type { CardSpec, EntityKey, CarnetCardConfig, RenderCtx } from '../core/types';
import { formatTimeWithDay } from '../core/format';
import { chip, listRow } from '../core/ui/parts';
import { instanceOrigin, openableUrl } from '../core/attachments';

interface Config extends CarnetCardConfig {
  show_photo?: boolean;
  /** Faux par défaut : une carte est une surface partageable. */
  show_establishment?: boolean;
}

const CLASS: EntityKey = 'sensor:class_name';
const PHOTO: EntityKey = 'image:photo';
const IN_CLASS: EntityKey = 'binary_sensor:in_class';
const SCHOOL_DAY: EntityKey = 'binary_sensor:school_day';
const HOLIDAYS: EntityKey = 'binary_sensor:holidays';
const NEXT: EntityKey = 'sensor:next_lesson';
const PERIOD: EntityKey = 'sensor:current_period';

/** Base fictive, jamais émise : elle sert seulement à analyser un chemin. */
const BASE_SONDE = 'https://demo.example.invalid';

/**
 * L'adresse de la photo, ou `undefined` si elle n'est pas sûre.
 *
 * Origine de l'instance connue : `openableUrl`, qui résout le chemin
 * enraciné contre elle (voir `attachments.ts`, le cas du tableau de bord
 * Cast).
 *
 * Origine INCONNUE (`hass.hassUrl` absent) : `openableUrl` refuse alors tout
 * chemin enraciné, et c'est juste pour une pièce jointe dont l'adresse porte
 * une signature. Ici le refus faisait disparaître une photo qui s'affichait
 * jusque-là — Home Assistant publie `entity_picture` en chemin enraciné. Le
 * repli rend donc le chemin tel quel, et le navigateur le résout contre la
 * page, comme avant. Il n'admet qu'un vrai chemin du même hôte : l'analyse
 * contre une base fictive doit y rester, ce qui écarte `//hôte` et aussi
 * `/\hôte`, qu'un analyseur d'URL normalise en autorité. Aucun schéma ne
 * passe : la valeur doit commencer par une barre oblique, donc
 * `javascript:` est refusé. On rend le chemin RE-SÉRIALISÉ, pas la chaîne
 * brute, pour que ce qui atteint l'attribut soit ce qui a été vérifié.
 */
const photoUrl = (value: unknown, origine: string | undefined): string | undefined => {
  if (origine !== undefined) return openableUrl(value, origine);
  if (typeof value !== 'string') return undefined;
  const brut = value.trim();
  if (!brut.startsWith('/') || brut.startsWith('//')) return undefined;
  try {
    const url = new URL(brut, BASE_SONDE);
    if (url.origin !== BASE_SONDE) return undefined;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return undefined;
  }
};

export const SPEC: CardSpec<Config> = {
  type: 'carnet-scolaire-eleve',
  name: 'Carnet scolaire — Élève',
  description: 'En-tête de synthèse : classe, état du jour, prochain cours.',
  key: 'eleve',
  scope: 'child',
  size: 3,
  // Faux par défaut : `stub` est la config proposée par le sélecteur HA, et
  // aucune photo d'enfant ne doit être publiée sans que le parent l'ait
  // explicitement demandé.
  stub: {},
  requires: () => [CLASS],
  optional: (c) => [...(c.show_photo ? [PHOTO] : []), IN_CLASS, SCHOOL_DAY, HOLIDAYS, NEXT, PERIOD],
  schema: () => [
    { name: 'show_photo', selector: { boolean: {} } },
    { name: 'show_establishment', selector: { boolean: {} } },
  ],
  render(ctx: RenderCtx<Config>) {
    const lang = ctx.language;
    const tz = ctx.timeZone;
    const rows: TemplateResult[] = [];

    // Le nom vient du registre d'appareils, jamais d'une chaîne du code.
    const secondary = ctx.config.show_establishment
      ? ctx.attr<string>(CLASS, 'establishment')
      : undefined;

    // Une carte tait ce qu'elle ignore : si aucun des trois capteurs d'état
    // n'est résolu (palier désactivé — ils sont `optional`), on ne rend
    // aucune pastille plutôt que d'affirmer « pas de cours » par défaut.
    const stateKnown =
      ctx.status(HOLIDAYS) === 'ok' ||
      ctx.status(IN_CLASS) === 'ok' ||
      ctx.status(SCHOOL_DAY) === 'ok';

    let tone: 'ok' | 'neutral' = 'neutral';
    let stateLabel: string | undefined;
    if (stateKnown) {
      stateLabel = ctx.t('eleve.no_class');
      if (ctx.entity(HOLIDAYS)?.state === 'on') stateLabel = ctx.t('eleve.holidays');
      else if (ctx.entity(IN_CLASS)?.state === 'on') {
        stateLabel = ctx.t('eleve.in_class');
        tone = 'ok';
      } else if (ctx.entity(SCHOOL_DAY)?.state === 'on') stateLabel = ctx.t('eleve.school_day');
    }

    rows.push(
      listRow({
        primary: ctx.deviceName,
        secondary: [ctx.entity(CLASS)?.state, secondary].filter(Boolean).join(' · '),
        trailing: stateLabel ? chip(stateLabel, tone) : undefined,
      })
    );

    if (ctx.status(NEXT) === 'ok') {
      rows.push(
        listRow({
          primary: ctx.t('eleve.next', {
            subject: ctx.attr<string>(NEXT, 'subject') ?? '—',
            time: formatTimeWithDay(ctx.entity(NEXT)?.state, lang, tz),
          }),
        })
      );
    }

    if (ctx.status(PERIOD) === 'ok') {
      rows.push(
        listRow({
          primary: ctx.t('eleve.period', { period: ctx.entity(PERIOD)?.state ?? '—' }),
        })
      );
    }

    // Uniquement l'entity_picture publiée par l'entité `image` : aucune URL
    // construite par la carte, aucun appel au service d'identité complet.
    // Elle passe par `photoUrl` : `openableUrl` comme toute adresse venue du
    // serveur qui atteint un attribut quand l'origine de l'INSTANCE est
    // connue — seuls `http:` et `https:` sont admis, et le chemin enraciné
    // est résolu contre elle, parce que sur le tableau de bord Cast, servi
    // depuis une origine tierce, un chemin relatif pointait chez ce tiers —,
    // et un chemin enraciné vérifié, rendu tel quel, quand elle ne l'est pas.
    //
    // Ni `loading="lazy"` : l'avatar est en tête de carte, donc toujours
    // visible, et le chargement différé ne faisait que retarder sa peinture.
    const picture =
      ctx.config.show_photo && ctx.status(PHOTO) === 'ok'
        ? photoUrl(ctx.attr<string>(PHOTO, 'entity_picture'), instanceOrigin(ctx.hass))
        : undefined;

    return html`
      <div class="ident">
        ${
          picture
            ? html`<img
                class="photo"
                src=${picture}
                alt=""
                decoding="async"
                referrerpolicy="no-referrer"
              />`
            : ''
        }
        <div class="ident-body">${rows}</div>
      </div>
    `;
  },
};
