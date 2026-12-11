import { html, type TemplateResult } from 'lit';
import type { CardSpec, EntityKey, CarnetCardConfig, RenderCtx, Translate } from '../core/types';
import { compareInstants, formatCalendarPage, formatDayLabel, formatGrade } from '../core/format';
import { calendarPage, emptyState, heading, listRow, sourcesState } from '../core/ui/parts';
import { latestFirst, listAttr, sortedBy } from '../core/list';
import { subjectAccent, subjectFilter, subjectKey } from '../core/subject-color';
import { CLE_PIECE, champ, instanceOrigin, openAttachment } from '../core/attachments';

type Section = 'average' | 'latest' | 'subjects' | 'report_card';

interface Config extends CarnetCardConfig {
  sections?: Section[];
  limit?: number;
  /**
   * Ajoute la date de chaque note aux « dernières notes ». Désactivée par
   * défaut, pour qu'une carte déjà posée ne change pas d'aspect. `date` est
   * une date seule : `formatDayLabel` la lit comme un jour, jamais comme
   * minuit UTC.
   */
  show_date?: boolean;
  /**
   * Affiche l'appréciation du professeur sur la note (`remark`), en italique
   * sous l'intitulé du devoir. **Activée par défaut**, sur demande du
   * propriétaire : seul `false` la masque, comme `show_attachments` sur la
   * carte devoirs.
   */
  show_remark?: boolean;
  /**
   * Les matières à montrer, dans les dernières notes, les moyennes par
   * matière et le bulletin. Absente ou vide : toutes. La moyenne générale et
   * celle de la classe ne sont pas des matières, le filtre ne les touche pas.
   * La comparaison est celle de `subject_colors` : sans casse, sans accents,
   * sans espaces de bord.
   */
  subjects?: string[];
  /**
   * Table matière → couleur, renseignée par l'utilisateur.
   *
   * C'est le **deuxième** rang de couleur, et un secours : `subjectAccent`
   * préfère la couleur du serveur, que l'intégration publie désormais sur les
   * moyennes par matière (`background_color`). Cette table ne sert donc plus
   * qu'à colorer une matière que l'établissement laisse sans couleur, ou à
   * remplacer une teinte illisible dans un thème.
   *
   * Le commentaire précédent affirmait l'inverse : que l'intégration « ne la
   * publie pas encore » et que cette table était le seul rang qui produise
   * quelque chose. C'était vrai à l'écriture et faux depuis, ce qui est le
   * pire état pour un commentaire — il conseillait de remplir une table que
   * le premier rang rend muette. `devoirs.ts` a été corrigé le 10 septembre
   * 2026 ; cette carte a été oubliée, et a donc donné le mauvais conseil deux
   * semaines de plus. Mesuré le 24 septembre 2026 sur une instance : les
   * quatre moyennes par matière portent toutes `background_color`, en
   * hexadécimal strict.
   *
   * Les notes individuelles n'ont pas de couleur côté protocole : elles
   * prennent celle de la moyenne de la même matière, et cette table en
   * secours. Le bulletin reste sans couleur — voir `Average` et `NO_COLOR`.
   *
   * Absente du formulaire d'éditeur, et pour une raison : aucun sélecteur
   * `ha-form` ne rend correctement un dictionnaire ouvert dont les clés sont
   * les matières de l'établissement. En YAML, l'utilisateur a au moins la
   * coloration syntaxique de Home Assistant.
   */
  subject_colors?: Record<string, string>;
}

interface Grade {
  subject?: string;
  /**
   * La note elle-même. Le champ s'appelle `value` — pas `grade`, que la carte
   * lisait : `formatGrade(undefined)` rendant « — », chaque note s'affichait
   * en tiret sans que rien ne le signale. Défaut trouvé en confrontant la
   * carte à la source de l'intégration (`_grade_dict`), pas aux tests, dont
   * les fixtures reprenaient le nom inventé.
   */
  value?: number | string;
  out_of?: number | string;
  coefficient?: number;
  date?: string;
  class_average?: number | string;
  /**
   * L'intitulé que le professeur a donné au devoir noté — « Contrôle n° 1
   * (chapitre 1) », « Interrogation 1 ». `_grade_dict` le publie sous ce
   * nom, qui dit mal ce qu'il porte : ce n'est pas une appréciation.
   */
  comment?: string;
  /**
   * L'appréciation libre du professeur sur CETTE note (`commentaireSurNote`
   * côté PRONOTE), distincte de `comment`, l'intitulé commun à la classe.
   * L'intégration publie `null` quand il n'a rien écrit — le cas le plus
   * fréquent — jamais une chaîne vide.
   */
  remark?: string | null;
  /** La plus basse et la plus haute note de la classe à ce devoir. */
  min?: number | string;
  max?: number | string;
  /**
   * Le sujet et le corrigé déposés par le professeur, sous la forme des
   * pièces de devoirs : `{ name, kind, key, role }`, `role` valant
   * `subject` ou `correction`. Seule l'empreinte est publiée ; l'adresse se
   * demande au clic. `unknown` : lu par `documentsOf`, qui filtre tout.
   * Une liste vide est le cas normal — un devoir sans document déposé.
   */
  attachment_refs?: unknown;
  status?: string;
}

/** Un document d'un devoir noté, tel que la carte peut le rendre. */
interface GradeDocument {
  name?: string;
  key?: string;
  role?: 'subject' | 'correction';
}

/**
 * Les documents d'une note, débarrassés du reste. Seul le genre `local` est
 * ouvrable : un sujet ou un corrigé est un fichier, jamais un lien. Une
 * empreinte qui n'a pas la forme attendue rend une pastille muette plutôt
 * qu'un appel avec une chaîne que l'intégration n'a pas produite.
 */
const documentsOf = (value: unknown): GradeDocument[] => {
  if (!Array.isArray(value)) return [];
  const items: readonly unknown[] = value;
  const out: GradeDocument[] = [];
  for (const item of items) {
    if (item === null || typeof item !== 'object') continue;
    const brut = champ(item, 'name');
    const name = typeof brut === 'string' && brut.trim() !== '' ? brut.trim() : undefined;
    const role = champ(item, 'role');
    const key = champ(item, 'key');
    const doc: GradeDocument = {
      ...(name === undefined ? {} : { name }),
      ...(role === 'subject' || role === 'correction' ? { role } : {}),
      ...(champ(item, 'kind') === 'local' && typeof key === 'string' && CLE_PIECE.test(key)
        ? { key }
        : {}),
    };
    if (doc.name !== undefined || doc.role !== undefined) out.push(doc);
  }
  return out;
};

interface Average {
  subject?: string;
  /** `_average_dict` nomme la moyenne de l'élève `student`, jamais `average`. */
  student?: number | string;
  class_average?: number | string;
  out_of?: number | string;
  /**
   * La couleur de la matière. Côté protocole la clé est `couleur` — en
   * minuscules, contrairement au `CouleurFond` des créneaux et des devoirs —
   * et l'intégration la décode sous le même nom que les deux autres familles.
   * `unknown` : chaîne de serveur, filtrée par `subjectColor`.
   *
   * C'est la **seule** famille de cette carte qui en porte une : les notes
   * individuelles n'ont pas de couleur côté protocole, et le bulletin non
   * plus. Les notes empruntent donc celle-ci, rapprochée par la matière.
   */
  background_color?: unknown;
}

/**
 * Toutes les lignes de cette carte réservent la gouttière de couleur, y
 * compris celles qui ne portent pas de matière (« Élève », « Classe »,
 * « Période »), celles du bulletin, qui n'en a pas côté protocole, et les
 * notes d'une matière sans moyenne publiée, qui n'ont pas où l'emprunter.
 *
 * La raison est l'alignement, et elle est propre à cette carte : la section
 * « par matière » suit immédiatement la liste des notes **sans intertitre**.
 * Une gouttière posée sur la seule section colorée décalerait les deux listes
 * de trois pixels l'une par rapport à l'autre, ce qui se lirait comme un
 * défaut d'affichage. Voir `RowOptions.accent` pour les trois valeurs.
 */
const NO_COLOR = null;

/**
 * Une matière du bulletin (`_report_attributes`). L'intégration publie aussi
 * `id` et `teachers` : non déclarés, parce qu'un champ déclaré et jamais lu
 * fait croire qu'il est traité.
 */
interface ReportSubject {
  name?: string;
  student_average?: number | string;
  class_average?: number | string;
  coefficient?: number;
  comments?: unknown;
}

const OVERALL: EntityKey = 'sensor:overall_average';
const GRADES: EntityKey = 'sensor:grades';
const AVERAGES: EntityKey = 'sensor:averages';
const CLASS: EntityKey = 'sensor:class_average';
const LATEST: EntityKey = 'sensor:latest_grade';
const PERIOD: EntityKey = 'sensor:current_period';
const REPORT: EntityKey = 'sensor:report_card';

const sectionsOf = (c: Config): Section[] =>
  c.sections && c.sections.length > 0 ? c.sections : ['average', 'latest', 'subjects'];

export const SPEC: CardSpec<Config> = {
  type: 'carnet-scolaire-notes',
  name: 'Carnet scolaire — Notes',
  description: 'Moyennes, dernières notes et moyennes par matière.',
  key: 'notes',
  scope: 'child',
  size: 6,
  stub: { sections: ['average', 'latest', 'subjects'], show_remark: true },
  requires: () => [],
  requiresAny: () => [OVERALL, GRADES, AVERAGES],
  optional: () => [CLASS, LATEST, PERIOD, REPORT],
  schema: (_config: Config, t?: Translate) => {
    const tr = t ?? ((path: string) => path);
    return [
      {
        name: 'sections',
        selector: {
          select: {
            multiple: true,
            options: [
              { value: 'average', label: tr('notes.section_average') },
              { value: 'latest', label: tr('notes.section_latest') },
              { value: 'subjects', label: tr('notes.section_subjects') },
              { value: 'report_card', label: tr('notes.section_report_card') },
            ],
          },
        },
      },
      { name: 'limit', selector: { number: { min: 1, max: 50, mode: 'box' } } },
      { name: 'show_date', selector: { boolean: {} } },
      { name: 'show_remark', selector: { boolean: {} } },
      {
        name: 'subjects',
        // Une saisie libre : le formulaire ne connaît pas les matières de
        // l'établissement, et `schema` n'a pas accès à `hass` pour les lire.
        selector: { select: { multiple: true, custom_value: true, options: [] } },
      },
    ];
  },
  render(ctx: RenderCtx<Config>): TemplateResult {
    const c = ctx.config;
    const wanted = sectionsOf(c);
    const blocks: TemplateResult[] = [];
    const keep = subjectFilter(c.subjects);
    const filtered = (c.subjects ?? []).some((s) => s.trim() !== '');

    if (wanted.includes('average') && ctx.status(OVERALL) === 'ok') {
      const overall = ctx.entity(OVERALL);
      blocks.push(
        listRow({
          primary: ctx.t('notes.student'),
          trailing: formatGrade(
            overall?.state,
            ctx.attr<number | string>(OVERALL, 'out_of'),
            ctx.language
          ),
          accent: NO_COLOR,
        })
      );
      if (ctx.status(CLASS) === 'ok') {
        const classEntity = ctx.entity(CLASS);
        blocks.push(
          listRow({
            primary: ctx.t('notes.class'),
            trailing: formatGrade(
              classEntity?.state,
              ctx.attr<number | string>(CLASS, 'out_of'),
              ctx.language
            ),
            accent: NO_COLOR,
          })
        );
      }
    }

    // Une carte qui montre les notes ET les moyennes les range par matière :
    // chaque moyenne devient l'en-tête de sa matière, et les notes de cette
    // matière se rangent dessous, avant la matière suivante. Avec ou sans
    // filtre, sur demande du propriétaire : la même organisation partout. Les
    // lignes se construisent donc à part, avec leur matière.
    const grouped = wanted.includes('latest') && wanted.includes('subjects');
    const appareil = typeof c.device_id === 'string' ? c.device_id : '';
    const origine = instanceOrigin(ctx.hass);
    const ouvrirDocument = async (
      cle: string,
      role: GradeDocument['role'],
      bouton: HTMLButtonElement
    ): Promise<void> => {
      // Une demande à la fois : la pastille est grisée par `aria-disabled`
      // et non par `disabled`, qui la retirait de la tabulation pendant que
      // le focus était dessus. La garde est donc ici, pas dans le navigateur.
      if (bouton.getAttribute('aria-disabled') === 'true') return;
      // La région d'état est la sœur qui suit la liste des pastilles, et non
      // un de ses éléments : un enfant de `role="list"` doit être un élément
      // de liste.
      const suivant = bouton.closest('.devoirs-pieces')?.nextElementSibling;
      const etat = suivant?.classList.contains('devoirs-piece-etat') === true ? suivant : undefined;
      if (etat) etat.textContent = '';
      bouton.setAttribute('aria-disabled', 'true');
      let message: string | undefined;
      try {
        message = await openAttachment(ctx, appareil, cle, origine, {
          notCollected: ctx.t('notes.attachment_not_collected'),
          unknown: ctx.t('notes.attachment_unknown'),
          failed: ctx.t('devoirs.attachment_failed'),
          blocked: ctx.t('devoirs.attachment_blocked'),
          // Nommer le document refusé : sur un établissement, le sujet échoue
          // toujours et le corrigé jamais, et « Sujet indisponible » le dit
          // sans laisser croire que tout le devoir est perdu.
          unavailable:
            role === 'subject'
              ? ctx.t('notes.document_subject_unavailable')
              : role === 'correction'
                ? ctx.t('notes.document_correction_unavailable')
                : ctx.t('notes.document_unavailable'),
        });
      } finally {
        bouton.removeAttribute('aria-disabled');
      }
      if (etat && message !== undefined) etat.textContent = message;
    };
    // Les pastilles des documents, sous le détail chiffré. Les classes sont
    // celles des pièces de devoirs, pour un seul style : le libellé dit le
    // rôle (« Sujet », « Corrigé »), le nom du fichier passe en `title` pour
    // la souris ET en texte masqué visuellement, puisque l'infobulle n'est
    // lue ni au doigt ni par un lecteur d'écran.
    const documentsRow = (docs: GradeDocument[]): TemplateResult | string => {
      if (docs.length === 0) return '';
      return html`<span class="devoirs-pieces" role="list" aria-label=${ctx.t('notes.documents')}
        >${docs.map((d) => {
          const libelle =
            d.role === 'subject'
              ? ctx.t('notes.document_subject')
              : d.role === 'correction'
                ? ctx.t('notes.document_correction')
                : (d.name ?? ctx.t('notes.document_open'));
          // Le nom du fichier n'est rendu en texte masqué que s'il dit autre
          // chose que le libellé : répété, il ferait lire deux fois la même
          // chaîne.
          const nom =
            d.name !== undefined && d.name !== libelle
              ? html`<span class="visually-hidden"> (${d.name})</span>`
              : '';
          return html`<span class="devoirs-piece" role="listitem"
            >${
              d.key !== undefined && appareil !== ''
                ? html`<button
                    type="button"
                    class="chip chip-lien chip-demande"
                    title=${d.name ?? libelle}
                    @click=${(event: Event): void => {
                      const bouton = event.currentTarget;
                      if (bouton instanceof HTMLButtonElement && d.key) {
                        void ouvrirDocument(d.key, d.role, bouton);
                      }
                    }}
                  >
                    ${libelle}${nom}
                  </button>`
                : html`<span class="chip" title=${d.name ?? libelle}>${libelle}${nom}</span>`
            }</span
          >`;
        })}</span
      ><span class="devoirs-piece-etat" role="status"></span>`;
    };
    const latestBlocks: TemplateResult[] = [];
    const gradeRows: { key: string; row: TemplateResult }[] = [];
    const averageRows: { key: string; row: TemplateResult }[] = [];

    if (wanted.includes('latest')) {
      // Une sentinelle (|1 à |8) rend l'état non numérique : le motif est
      // dans l'attribut `status`, et c'est lui qu'il faut montrer — jamais
      // un vide. `sensor:latest_grade` n'est consulté ici QUE pour ce motif
      // (déclenché seulement quand son état est `unavailable`, donc jamais
      // pour une vraie note) : une vraie note y figurant déjà dans les
      // éléments de `sensor:grades` ci-dessous, la reprendre ici serait un
      // doublon plutôt qu'un oubli.
      const latestStatus = ctx.attr<string>(LATEST, 'status');
      if (ctx.status(LATEST) === 'unavailable' && latestStatus) {
        latestBlocks.push(
          listRow({
            role: 'listitem',
            // `notes.name` est le nom de la carte, pas le motif d'une note :
            // un libellé trompeur en repli. `notes.latest_grade` nomme
            // vraiment la ligne quand la matière elle-même est absente.
            primary: ctx.attr<string>(LATEST, 'subject') ?? ctx.t('notes.latest_grade'),
            trailing: latestStatus,
            accent: NO_COLOR,
          })
        );
      }
      // Les plus récentes en tête, sans muter l'attribut, et robuste à une
      // forme inattendue (objet, chaîne, trous) : `latestFirst` s'en charge.
      // Triées par date d'abord : l'intégration garde l'ordre du serveur, qui
      // n'est pas chronologique, et `latestFirst` seul prendrait les
      // dernières REÇUES pour les plus récentes.
      const chronological = sortedBy(
        listAttr<Grade>(ctx.attr(GRADES, 'items')).filter((g) => keep(g.subject)),
        (a, b) => compareInstants(a.date, b.date)
      );
      const items = latestFirst<Grade>(chronological, c.limit ?? 8);
      // La couleur d'une note est celle de la moyenne de sa matière : le
      // protocole n'en donne pas aux notes. Lue même quand la section
      // « par matière » n'est pas affichée.
      const colorOf = new Map<string, unknown>();
      for (const a of listAttr<Average>(ctx.attr(AVERAGES, 'items'))) {
        const k = subjectKey(a.subject);
        if (k !== '' && !colorOf.has(k)) colorOf.set(k, a.background_color);
      }
      // Les lignes du détail, séparées par de vrais retours : `.secondary`
      // est en `pre-line`. Une ligne peut être un gabarit (l'appréciation, en
      // italique), d'où la liste plutôt qu'une chaîne jointe.
      const secondaryOf = (lignes: (string | TemplateResult)[], docs: GradeDocument[]) => {
        const pleines = lignes.filter((l) => l !== '');
        if (pleines.length === 0 && docs.length === 0) return undefined;
        return html`${pleines.map((l, i) => (i === 0 ? l : html`${'\n'}${l}`))}${documentsRow(docs)}`;
      };
      for (const g of items) {
        const key = subjectKey(g.subject);
        const date = g.date ? formatDayLabel(g.date, ctx.language, ctx.timeZone) : '';
        // Sous l'en-tête de sa matière, répéter la matière sur chaque note
        // ne dit rien : la date du devoir prend sa place, quel que soit
        // `show_date`. Une note sans en-tête — sa matière n'a pas de moyenne
        // publiée — garde sa matière, faute de quoi rien ne la nommerait.
        // `colorOf` porte toutes les moyennes, et les notes sont déjà
        // filtrées : y figurer, c'est avoir un en-tête.
        const underHeading = grouped && key !== '' && colorOf.has(key) && date !== '';
        // La date en page de calendrier, étroite : le libellé long reste
        // au survol. Repli sur le libellé long si la page est illisible.
        const dateCell = (iso: string | undefined, label: string) => {
          const page = formatCalendarPage(iso, ctx.language, ctx.timeZone);
          return page && iso ? calendarPage(page, label, iso.trim()) : label;
        };
        const facts = [
          g.coefficient != null
            ? ctx.t('notes.coefficient', {
                value: g.coefficient.toLocaleString(ctx.language),
              })
            : '',
          c.show_date === true && !underHeading ? date : '',
          g.class_average != null
            ? `${ctx.t('notes.class')} ${formatGrade(g.class_average, g.out_of, ctx.language)}`
            : '',
          g.min != null && g.max != null
            ? ctx.t('notes.range', {
                min: formatGrade(g.min, undefined, ctx.language),
                max: formatGrade(g.max, undefined, ctx.language),
              })
            : '',
        ]
          .filter(Boolean)
          .join(' · ');
        // L'intitulé sur sa propre ligne, au-dessus des faits chiffrés.
        const title = typeof g.comment === 'string' ? g.comment.trim() : '';
        // L'appréciation du professeur, sous l'intitulé, en italique pour se
        // distinguer de lui : l'un est le nom du devoir, l'autre un avis.
        // `<i>` et non `<em>` : l'italique est typographique, pas une
        // emphase, et certains lecteurs d'écran changent de ton sur `<em>`.
        // Aucune règle de styles.ts ne vise la classe : c'est la balise qui
        // porte l'italique.
        const remark =
          c.show_remark !== false && typeof g.remark === 'string' ? g.remark.trim() : '';
        gradeRows.push({
          key,
          row: listRow({
            role: 'listitem',
            primary: underHeading ? dateCell(g.date, date) : (g.subject ?? '—'),
            secondary: secondaryOf(
              [title, remark === '' ? '' : html`<i class="notes-appreciation">${remark}</i>`, facts],
              documentsOf(g.attachment_refs)
            ),
            trailing: g.status ?? formatGrade(g.value, g.out_of, ctx.language),
            accent:
              subjectAccent(colorOf.get(subjectKey(g.subject)), g.subject, c.subject_colors) ??
              NO_COLOR,
          }),
        });
      }
    }

    if (wanted.includes('subjects')) {
      const items = listAttr<Average>(ctx.attr(AVERAGES, 'items')).filter((a) =>
        keep(a.subject)
      );
      for (const a of items) {
        averageRows.push({
          key: subjectKey(a.subject),
          row: listRow({
            role: 'listitem',
            primary: a.subject ?? '—',
            secondary:
              a.class_average != null
                ? `${ctx.t('notes.class')} ${formatGrade(a.class_average, a.out_of, ctx.language)}`
                : undefined,
            trailing: formatGrade(a.student, a.out_of, ctx.language),
            // La couleur du serveur, quand l'intégration publie le champ.
            accent: subjectAccent(a.background_color, a.subject, c.subject_colors) ?? NO_COLOR,
            heading: grouped,
          }),
        });
      }
    }

    // Les notes et les moyennes dans un conteneur `role="list"`, chaque ligne
    // en élément de liste : un lecteur d'écran annonce le nombre de lignes et
    // peut sauter la liste d'un coup. Le conteneur n'est posé que s'il a des
    // lignes, pour que le calcul du vide plus bas reste celui d'avant.
    const listed: TemplateResult[] = [...latestBlocks];
    if (grouped) {
      // Chaque matière : son en-tête, puis ses notes. Une note dont la
      // matière n'a pas de moyenne publiée n'est pas perdue pour autant :
      // elle suit les groupes, sans en-tête.
      const placed = new Set<string>();
      for (const a of averageRows) {
        if (placed.has(a.key)) continue;
        placed.add(a.key);
        listed.push(a.row, ...gradeRows.filter((g) => g.key === a.key).map((g) => g.row));
      }
      listed.push(...gradeRows.filter((g) => !placed.has(g.key)).map((g) => g.row));
    } else {
      listed.push(...gradeRows.map((g) => g.row), ...averageRows.map((a) => a.row));
    }
    if (listed.length > 0) blocks.push(html`<div role="list">${listed}</div>`);

    if (wanted.includes('report_card') && ctx.status(REPORT) === 'ok') {
      // Forme confirmée sur la source de l'intégration (`_report_attributes`) :
      // `subjects[]` porte `name`, `student_average`, `class_average`,
      // `coefficient` et `comments`, et l'attribut de premier niveau
      // `comments` porte l'appréciation générale. L'état vaut le nombre de
      // matières, ou rien quand le bulletin n'est pas publié — c'est
      // `ctx.status` qui l'écarte alors, sans que la carte ait à le savoir.
      blocks.push(heading(ctx.sectionLevel, ctx.t('notes.section_report_card')));
      const general = listAttr<unknown>(ctx.attr(REPORT, 'comments'))
        .filter((line): line is string => typeof line === 'string' && line.trim() !== '')
        .join('\n');
      if (general) blocks.push(listRow({ primary: general, accent: NO_COLOR }));
      const matieres: TemplateResult[] = [];
      for (const s of listAttr<ReportSubject>(ctx.attr(REPORT, 'subjects')).filter((r) =>
        keep(r.name)
      )) {
        const parts = [
          s.class_average != null
            ? `${ctx.t('notes.class')} ${formatGrade(s.class_average, undefined, ctx.language)}`
            : '',
          s.coefficient != null
            ? ctx.t('notes.coefficient', { value: s.coefficient.toLocaleString(ctx.language) })
            : '',
          // L'appréciation du professeur, telle qu'il l'a écrite.
          listAttr<unknown>(s.comments)
            .filter((line): line is string => typeof line === 'string' && line.trim() !== '')
            .join('\n'),
        ].filter(Boolean);
        matieres.push(
          listRow({
            role: 'listitem',
            primary: s.name ?? '—',
            secondary: parts.length > 0 ? parts.join(' · ') : undefined,
            trailing: formatGrade(s.student_average, undefined, ctx.language),
            accent: NO_COLOR,
          })
        );
      }
      if (matieres.length > 0) blocks.push(html`<div role="list">${matieres}</div>`);
    }

    // La période en cours est une information transverse, pas une section :
    // elle s'affiche dès que résolue et exploitable, quelles que soient les
    // sections choisies, et ne compte pas dans le calcul du vide ci-dessous.
    // `current_period` devient *indisponible* plutôt que faux quand
    // l'intégration ne peut pas la déterminer (spec §5.1) : ne rien afficher
    // dans ce cas vaut mieux qu'une période fausse.
    const periodRow =
      ctx.status(PERIOD) === 'ok'
        ? listRow({
            primary: ctx.t('notes.period'),
            trailing: ctx.entity(PERIOD)?.state,
            accent: NO_COLOR,
          })
        : undefined;

    if (blocks.length === 0) {
      // Le vide n'appartient à la carte que si les sources des sections
      // voulues sont là. Le bulletin n'y figure pas : non publié, il vaut
      // `unknown` normalement, et ce n'est pas une collecte en retard.
      const sources: EntityKey[] = [];
      if (wanted.includes('average')) sources.push(OVERALL);
      if (wanted.includes('latest')) sources.push(GRADES);
      if (wanted.includes('subjects')) sources.push(AVERAGES);
      const autre = sourcesState((k) => ctx.status(k), sources, (path, vars) => ctx.t(path, vars), (c.sections?.length ?? 0) > 0);
      if (autre !== undefined) return html`${periodRow ?? ''}${autre}`;
      // Un filtre de matières qui écarte tout le dit : « aucune note pour
      // cette période » serait faux, il y en a, dans d'autres matières.
      if (filtered) {
        return html`${periodRow ?? ''}${emptyState(ctx.t('notes.empty_filtered'))}`;
      }
      // Une carte configurée sur la seule section « par matière » n'a rien
      // à voir avec des notes : le message générique mentirait.
      const subjectsOnly = wanted.length === 1 && wanted[0] === 'subjects';
      return html`
        ${periodRow ?? ''}${emptyState(ctx.t(subjectsOnly ? 'notes.empty_averages' : 'notes.empty'))}
      `;
    }
    return html`${periodRow ?? ''}${blocks}`;
  },
};
