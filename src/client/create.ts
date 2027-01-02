import { itemLabel } from '../shared/items.ts';
import { LOOKS, parseLooks, randomLooks, type Looks } from '../shared/looks.ts';
import { ATTRIBUTES, SKILLS, type Attribute, type Skill } from '../shared/skills.ts';
import {
  START_ATTRIBUTES, START_SKILLS, TEMPLATES, gearOf, rebalance, sum, type Choice, type Start, type Template,
} from '../shared/templates.ts';
import type { Direction } from '../shared/tiles.ts';
import { PIECES, cssOf, drawPerson, type Places } from './figures.ts';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const form = $<HTMLFormElement>('#create');
const preview = $<HTMLCanvasElement>('#preview');
const looks = $('#looks');
const abilities = $('#abilities');
const next = $<HTMLButtonElement>('#next');

const ATTRIBUTE_USES = {
  strength: 'More health, harder hits, heavier loads.',
  dexterity: 'Faster blows and shots.',
  intelligence: 'More mana, stronger spells.',
} satisfies Record<Attribute, string>;

const SKILL_USES: Record<Skill, string> = {
  swordsmanship: 'Hit more and be hit less with a sword, katana or war axe.',
  fencing: 'Hit more and be hit less with a dagger, rapier or spear.',
  macefighting: 'Hit more and be hit less with a mace, war hammer or staff.',
  archery: 'Hit more and be hit less with a bow or crossbow.',
  parrying: 'A shield blocks more blows and arrows.',
  tactics: 'Every blow and shot does more damage.',
  healing: 'Bandages heal more and fail less.',
  magery: 'Cast stronger spells and fail less.',
  meditation: 'Mana returns faster, but not in metal armour.',
  mining: 'Dig ore from rocks and smelt it.',
  lumberjacking: 'Chop trees for logs.',
  fishing: 'Catch fish from the shore.',
  blacksmithing: 'Make and repair weapons and armour.',
  tinkering: 'Make and repair tools.',
  carpentry: 'Make bows, arrows, staves and shields of wood.',
  tailoring: 'Make cloth, bandages, bags and leather armour.',
  alchemy: 'Brew potions from herbs.',
  lockpicking: 'Open the locked chests in the crypt.',
  cartography: 'Draw maps, and read those that lead to treasure.',
  hiding: 'Vanish from the sight of players and monsters.',
  tracking: 'Find animals and monsters far away, and people who hide.',
};

/** What the choices are called on the screen. A colour is shown, and called by its own name. */
export const PART_NAMES = {
  skin: ['Skin', LOOKS.skin],
  hair: ['Hair', { bald: 'Bald', short: 'Short', swept: 'Swept back', shoulder: 'Shoulder length', long: 'Long', wild: 'Wild' }],
  hairColour: ['Hair colour', LOOKS.hairColour],
  beard: ['Beard', { none: 'None', full: 'Full' }],
  top: ['Top', { tunic: 'Tunic', shirt: 'Shirt', coat: 'Coat', robe: 'Robe' }],
  topDye: ['Colour of the top', LOOKS.dye],
  legs: ['Legs', { trousers: 'Trousers', wide: 'Wide trousers' }],
  legsDye: ['Colour of the trousers', LOOKS.dye],
} satisfies { [Part in keyof Looks]: [string, Record<Looks[Part], string | number>] };

for (const [part, [title, options]] of Object.entries(PART_NAMES)) {
  const set = document.createElement('fieldset');
  const legend = document.createElement('legend');
  legend.textContent = title;
  set.append(legend, ...Object.entries<string | number>(options).map(([value, shown]) => {
    const label = document.createElement('label');
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: part, value });
    const face = document.createElement('span');
    if (typeof shown === 'number') {
      input.ariaLabel = label.title = value;
      face.className = 'swatch';
      face.style.background = cssOf(shown);
    } else {
      face.textContent = shown;
    }
    label.append(input, face);
    return label;
  }));
  $('#parts').append(set);
}

/** A line that says what a control is for, also to those who cannot see it. */
function describe(control: HTMLElement, id: string): HTMLElement {
  const about = document.createElement('p');
  about.id = id;
  about.className = 'about';
  control.setAttribute('aria-describedby', id);
  return about;
}

/** A slider with its value beside it. */
function slider(label: string, least: number, most: number, onInput: () => void) {
  const input = document.createElement('input');
  const value = document.createElement('output');
  const row = document.createElement('div');
  Object.assign(input, { type: 'range', min: String(least), max: String(most), ariaLabel: label });
  input.addEventListener('input', onInput);
  row.className = 'slider';
  row.append(input, value);
  return {
    input, row,
    get points() { return input.valueAsNumber; },
    set points(points: number) {
      input.value = String(points);
      value.textContent = String(points);
    },
  };
}

const ATTRIBUTE_NAMES = Object.keys(ATTRIBUTE_USES) as (keyof typeof ATTRIBUTE_USES)[];
const attributes = ATTRIBUTE_NAMES.map((attribute, i) => {
  const { least, most, total } = START_ATTRIBUTES;
  const made = slider(ATTRIBUTES[attribute], least, most, () => {
    balance(attributes, i, { least, most, total, exact: true });
    markPreset();
  });
  const heading = document.createElement('h4');
  heading.textContent = ATTRIBUTES[attribute];
  const about = describe(made.input, `about-${attribute}`);
  about.textContent = ATTRIBUTE_USES[attribute];
  $('#attributes').append(heading, about, made.row);
  return made;
});

const skills = Array.from({ length: START_SKILLS.count }, (_, i) => {
  const { least, most } = START_SKILLS;
  const made = slider('', least, most, () => balanceSkills(i));
  const select = document.createElement('select');
  select.ariaLabel = `Skill ${i + 1}`;
  select.append(new Option('No skill', ''), ...Object.entries(SKILLS).map(([skill, { name }]) => new Option(name, skill)));
  select.addEventListener('change', () => balanceSkills(i));
  const about = describe(select, `about-skill-${i + 1}`);
  $('#skills').append(select, about, made.row);
  return Object.assign(made, { select, about });
});

const presets = (Object.keys(TEMPLATES) as Template[]).map((template) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = TEMPLATES[template].name;
  button.addEventListener('click', () => fill(TEMPLATES[template]));
  $('#presets').append(button);
  return { button, start: TEMPLATES[template] as Start };
});

function balance(sliders: { points: number }[], changed: number, limits: Parameters<typeof rebalance>[2]): void {
  rebalance(sliders.map(({ points }) => points), changed, limits).forEach((points, i) => { sliders[i]!.points = points; });
}

function balanceSkills(changed: number): void {
  const chosen = skills.filter(({ select }) => select.value);
  const index = chosen.indexOf(skills[changed]!);
  if (index >= 0) balance(chosen, index, { ...START_SKILLS, exact: false });
  showSkills();
}

function chosenSkills(): Start['skills'] {
  return Object.fromEntries(skills.filter(({ select }) => select.value).map(({ select, points }) => [select.value, points]));
}

function chosenStart(): Start {
  const [strength, dexterity, intelligence] = attributes.map(({ points }) => points) as [number, number, number];
  return { skills: chosenSkills(), attributes: { strength, dexterity, intelligence } };
}

/** Marks the ready-made start that the choices still match, if any. */
function markPreset(): void {
  const chosen = chosenStart();
  for (const { button, start } of presets) {
    button.ariaPressed = String(isSame(chosen.skills, start.skills) && isSame(chosen.attributes, start.attributes));
  }
}

function isSame(a: Record<string, number>, b: Record<string, number>): boolean {
  return Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([key, value]) => b[key] === value);
}

/** Shows what follows from the chosen skills: which are left to choose, the points and the gear. */
function showSkills(): void {
  const chosen = chosenSkills();
  const count = Object.keys(chosen).length;
  for (const { select, input, row, about } of skills) {
    for (const option of select.options) option.disabled = option.value !== '' && option.value !== select.value && option.value in chosen;
    input.disabled = !select.value;
    input.ariaLabel = select.value ? `Points for ${select.selectedOptions[0]!.text}` : 'No skill';
    row.classList.toggle('unused', !select.value);
    about.textContent = select.value ? SKILL_USES[select.value as Skill] : 'Choose a skill, or leave this empty.';
  }
  const left = Math.min(START_SKILLS.total, count * START_SKILLS.most) - sum(Object.values(chosen));
  $('#left').textContent = count === 0 ? 'Choose at least one skill.' : left > 0 ? `${left} ${left === 1 ? 'point' : 'points'} of skill left.` : 'All points of skill are used.';
  $('#gear').textContent = `You start with ${gearOf(chosen).map(([kind, amount]) => itemLabel({ kind, amount })).join(', ')}.`;
  next.disabled = !abilities.hidden && count === 0;
  markPreset();
}

function fill(start: Start): void {
  ATTRIBUTE_NAMES.forEach((attribute, i) => { attributes[i]!.points = start.attributes[attribute]; });
  const entries = Object.entries(start.skills);
  skills.forEach((slot, i) => {
    slot.select.value = entries[i]?.[0] ?? '';
    slot.points = entries[i]?.[1] ?? START_SKILLS.least;
  });
  showSkills();
}

function showStep(step: 'looks' | 'abilities'): void {
  looks.hidden = step !== 'looks';
  abilities.hidden = step !== 'abilities';
  next.textContent = step === 'looks' && asksStart ? 'Next' : 'Enter';
  showSkills();
  form.scrollTop = 0;
  (step === 'looks' ? $<HTMLInputElement>('#parts input:checked') : attributes[0]!.input).focus();
}

/** Whether the character still needs attributes and skills too. */
let asksStart = true;
/** Towards the viewer at first. */
let facing: Direction = 1;
/** The pieces to draw from; missing when the art is not installed. */
let pieces: { picture: HTMLImageElement; places: Places } | null = null;

async function loadPieces(): Promise<void> {
  if (pieces) return;
  try {
    const picture = new Image();
    picture.src = PIECES.picture;
    const [response] = await Promise.all([fetch(PIECES.places), picture.decode()]);
    pieces = { picture, places: await response.json() };
    drawPreview();
  } catch {
    // Then the preview is a plain colour, as the world is plain shapes.
  }
}

function chosenLooks(): Looks {
  return parseLooks(Object.fromEntries(new FormData(form)))!;
}

function showLooks(looks: Looks): void {
  for (const [part, value] of Object.entries(looks)) $<HTMLInputElement>(`#parts input[name=${part}][value=${value}]`).checked = true;
  drawPreview();
}

function turn(by: number): void {
  facing = ((facing + by + 8) % 8) as Direction;
  drawPreview();
}

$('#parts').addEventListener('change', drawPreview);
$('#turn-left').addEventListener('click', () => turn(1));
$('#turn-right').addEventListener('click', () => turn(-1));
$('#surprise').addEventListener('click', () => showLooks(randomLooks()));

/** Asks for the looks of a character, beginning with those it has, and for its start if `start`. */
export function askChoice(
  name: string, { looks: present, start }: { looks: Looks | null; start: boolean }, onChoice: (choice: Choice) => void, onBack: () => void,
): void {
  $('#looks h2').textContent = present === null ? `Create ${name}` : `Welcome back, ${name}. Choose your looks`;
  asksStart = start;
  void loadPieces();
  form.hidden = false;
  fill(TEMPLATES.warrior);
  showLooks(present ?? randomLooks());
  showStep('looks');
  form.onsubmit = (event) => {
    event.preventDefault();
    if (asksStart && abilities.hidden) {
      showStep('abilities');
      return;
    }
    hideChoice();
    onChoice(asksStart ? { looks: chosenLooks(), template: 'custom', ...chosenStart() } : { looks: chosenLooks() });
  };
  $('#back').onclick = () => {
    if (looks.hidden) showStep('looks');
    else onBack();
  };
}

export function hideChoice(): void {
  form.hidden = true;
}

function drawPreview(): void {
  const context = preview.getContext('2d')!;
  if (pieces) {
    drawPerson(context, pieces.picture, pieces.places, chosenLooks(), [], facing, { x: 40, y: 36 });
    return;
  }
  context.fillStyle = cssOf(LOOKS.dye[chosenLooks().topDye]);
  context.fillRect(0, 0, preview.width, preview.height);
}
