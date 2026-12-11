export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed: string;
  last_updated: string;
}

export interface EntityRegistryDisplayEntry {
  entity_id: string;
  name?: string;
  icon?: string;
  device_id?: string;
  area_id?: string;
  labels: string[];
  hidden?: boolean;
  entity_category?: 'config' | 'diagnostic';
  translation_key?: string;
  platform?: string;
  display_precision?: number;
  has_entity_name?: boolean;
}

/**
 * Une entrée de `hass.devices`, dans la forme de `config/device_registry/list`
 * depuis Home Assistant 2026.9.
 *
 * Deux façons d'être rattaché à un autre appareil, et elles s'excluent :
 *
 * - un appareil **ordinaire** porte `via_device_id` ;
 * - un appareil **enfant** (2026.9) porte `parent_device_id`, et n'a **ni**
 *   `via_device_id`, ni `manufacturer`, ni `model`.
 *
 * L'intégration crée aujourd'hui l'appareil de l'élève comme un appareil
 * ordinaire relié par `via_device_id` (vérifié sur une instance 2026.11.0).
 * Le jour où elle passera aux appareils enfants, une lecture du seul
 * `via_device_id` ferait tomber silencieusement toutes les cartes de compte :
 * voir `parentOf` dans `resolve.ts`, qui lit les deux.
 *
 * `config_entries` n'est volontairement pas déclaré : déprécié depuis 2026.8,
 * absent des appareils enfants, retiré en 2027.8. Son remplaçant est
 * `config_entry_id`.
 */
export interface DeviceRegistryEntry {
  id: string;
  name: string | null;
  name_by_user: string | null;
  manufacturer?: string | null;
  model?: string | null;
  via_device_id?: string | null;
  parent_device_id?: string | null;
  area_id: string | null;
  config_entry_id: string | null;
  config_subentry_id?: string | null;
  identifiers: [string, string][];
}

export interface HomeAssistant {
  states: Record<string, HassEntity>;
  entities: Record<string, EntityRegistryDisplayEntry>;
  devices: Record<string, DeviceRegistryEntry>;
  language: string;
  /**
   * `locale.time_zone` n'est **pas** un identifiant IANA : c'est une
   * préférence d'affichage, `'local'` (le fuseau du navigateur) ou
   * `'server'` (celui de l'instance, qui vit dans `config.time_zone`).
   * Le passer tel quel à `Intl.DateTimeFormat` lève une `RangeError` —
   * voir `resolveTimeZone` dans `base-card.ts`.
   */
  locale: { language: string; time_zone: string };
  /** Absent de certains contextes de rendu (aperçu d'éditeur) : à traiter comme optionnel. */
  config?: { time_zone?: string };
  /**
   * L'adresse de l'instance, **et pas celle de la page**.
   *
   * La distinction n'est pas théorique : le tableau de bord Cast est servi
   * depuis une origine tierce et parle à Home Assistant par WebSocket.
   * L'origine du document n'y est donc pas celle de l'instance, et une carte
   * qui résoudrait un chemin d'API contre la page enverrait la requête —
   * jeton compris — chez ce tiers.
   *
   * Optionnel exprès : un contexte de rendu peut ne pas la fournir, et le
   * repli correct est alors de **refuser** le chemin, jamais de deviner une
   * base. `hass.auth.data.hassUrl` porte la même valeur, mais cet objet
   * contient aussi les jetons de session : une carte n'a rien à y chercher.
   */
  hassUrl?: (path?: string) => string;
  /**
   * Les deux derniers paramètres sont ceux du frontal de Home Assistant.
   * `notifyOnError` à faux laisse la carte dire l'échec elle-même, au lieu
   * du bandeau générique ; `returnResponse` demande la réponse d'un service
   * à réponse, rendue sous `response` dans l'objet résolu.
   */
  callService(
    domain: string,
    service: string,
    data?: Record<string, unknown>,
    target?: Record<string, unknown>,
    notifyOnError?: boolean,
    returnResponse?: boolean
  ): Promise<unknown>;
}

export type HaFormSchema = {
  name: string;
  required?: boolean;
  selector: Record<string, unknown>;
};
