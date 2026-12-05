import type {
  DeviceRegistryEntry,
  EntityRegistryDisplayEntry,
  HassEntity,
  HomeAssistant,
} from '../../src/core/ha-types';

export interface EntitySpec {
  /** Clé qualifiée, ex. 'sensor:next_lesson'. */
  key: string;
  /** Identifiant complet. Synthétique — jamais un identifiant réel. */
  entity_id: string;
  device: 'dev_enfant' | 'dev_compte';
  state?: string;
  attributes?: Record<string, unknown>;
  platform?: string;
  /** Si vrai, l'entité est au registre mais absente de hass.states. */
  unloaded?: boolean;
}

export function makeHass(entities: EntitySpec[] = [], language = 'fr'): HomeAssistant {
  const devices: Record<string, DeviceRegistryEntry> = {
    dev_compte: {
      id: 'dev_compte',
      name: 'Compte Pronote',
      name_by_user: null,
      manufacturer: 'Carnet scolaire',
      model: 'Compte',
      via_device_id: null,
      area_id: null,
      config_entry_id: 'entry_1',
      config_subentry_id: null,
      identifiers: [['carnet_scolaire', 'compte']],
    },
    dev_enfant: {
      id: 'dev_enfant',
      name: 'Enfant',
      name_by_user: null,
      manufacturer: 'Carnet scolaire',
      model: 'Élève',
      via_device_id: 'dev_compte',
      area_id: null,
      config_entry_id: 'entry_1',
      config_subentry_id: null,
      identifiers: [['carnet_scolaire', 'enfant']],
    },
  };

  const registry: Record<string, EntityRegistryDisplayEntry> = {};
  const states: Record<string, HassEntity> = {};

  for (const e of entities) {
    const [, tk] = e.key.split(':');
    registry[e.entity_id] = {
      entity_id: e.entity_id,
      device_id: e.device,
      labels: [],
      platform: e.platform ?? 'carnet_scolaire',
      translation_key: tk,
      has_entity_name: true,
    };
    if (!e.unloaded) {
      states[e.entity_id] = {
        entity_id: e.entity_id,
        state: e.state ?? 'unknown',
        attributes: e.attributes ?? {},
        last_changed: '2026-09-08T07:00:00+00:00',
        last_updated: '2026-09-08T07:00:00+00:00',
      };
    }
  }

  return {
    states,
    entities: registry,
    devices,
    language,
    // La forme RÉELLE : `locale.time_zone` est une préférence (`'local'` ou
    // `'server'`), pas un identifiant IANA. L'ancienne fixture y écrivait
    // « Europe/Paris », ce qu'aucune instance n'envoie — et c'est ce
    // mensonge qui a laissé passer une `RangeError` jusqu'en production.
    // `'server'` plutôt que `'local'` pour que les tests ne dépendent pas
    // du fuseau de la machine qui les exécute.
    locale: { language, time_zone: 'server' },
    config: { time_zone: 'Europe/Paris' },
    // La forme RÉELLE, vérifiée sur une instance : `hassUrl` est une
    // **fonction**, elle joint son argument à l'adresse de l'instance, et sans
    // argument elle rend cette adresse avec sa barre oblique finale.
    //
    // L'hôte choisi n'est **pas** celui du document — happy-dom sert la page
    // depuis une origine locale. C'est délibéré : c'est la seule façon de
    // reproduire en test le cas du tableau de bord Cast, où la page vient d'un
    // tiers et l'instance est ailleurs. Une fixture qui ferait coïncider les
    // deux laisserait passer une carte qui résout contre la page.
    hassUrl: (path = '/') => new URL(path, 'https://demo.example.invalid').toString(),
    callService: async () => undefined,
  };
}
