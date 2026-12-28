import { itemLabel } from '../shared/items.ts';
import { ATTRIBUTES, SKILLS, type Attribute, type Skill } from '../shared/skills.ts';
import {
  START_ATTRIBUTES, START_SKILLS, TEMPLATES, gearOf, rebalance, sum, type Choice, type Start, type Template,
} from '../shared/templates.ts';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const form = $<HTMLFormElement>('#create');
const tint = $<HTMLInputElement>('#tint');
const preview = $<HTMLCanvasElement>('#preview');
const looks = $('#looks');
const abilities = $('#abilities');
const next = $<HTMLButtonElement>('#next');

/** Intelligence does nothing until there is magic, so nobody is asked to spend points on it. */
const ATTRIBUTE_USES = {
  strength: 'More health, harder hits, heavier loads.',
  dexterity: 'Faster blows and shots.',
} satisfies Partial<Record<Attribute, string>>;
const UNUSED = { intelligence: START_ATTRIBUTES.least } as const;

const SKILL_USES: Record<Skill, string> = {
  swordsmanship: 'Hit more and be hit less with a sword, katana or war axe.',
  fencing: 'Hit more and be hit less with a dagger, rapier or spear.',
  macefighting: 'Hit more and be hit less with a mace, war hammer or staff.',
  archery: 'Hit more and be hit less with a bow or crossbow.',
  parrying: 'A shield blocks more blows and arrows.',
  tactics: 'Every blow and shot does more damage.',
  healing: 'Bandages heal more and fail less.',
  mining: 'Dig ore from rocks and smelt it.',
  lumberjacking: 'Chop trees for logs.',
  blacksmithing: 'Make and repair weapons and armour.',
  tinkering: 'Make and repair tools.',
  carpentry: 'Make bows, arrows, staves and shields of wood.',
  tailoring: 'Make cloth, bandages, bags and leather armour.',
};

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
  const { least, most } = START_ATTRIBUTES;
  const total = START_ATTRIBUTES.total - UNUSED.intelligence;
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
  const [strength, dexterity] = attributes.map(({ points }) => points) as [number, number];
  return { skills: chosenSkills(), attributes: { strength, dexterity, ...UNUSED } };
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
  next.textContent = step === 'looks' ? 'Next' : 'Enter';
  showSkills();
  form.scrollTop = 0;
  (step === 'looks' ? tint : attributes[0]!.input).focus();
}

/** The first frame of the character standing still; missing when the art is not installed. */
const figure = new Image();
figure.addEventListener('load', drawPreview);
tint.addEventListener('input', drawPreview);

/** Asks what a new character starts as. `present` is the tint of one that is older than this choice. */
export function askChoice(
  name: string, present: number | null, onChoice: (choice: Choice) => void, onBack: () => void,
): void {
  $('#looks h2').textContent = present === null ? `Create ${name}` : `Welcome back, ${name}`;
  tint.value = String(present ?? Math.floor(Math.random() * 360));
  figure.src ||= 'placeholder/player/Idle.png';
  form.hidden = false;
  fill(TEMPLATES.warrior);
  showStep('looks');
  drawPreview();
  form.onsubmit = (event) => {
    event.preventDefault();
    if (abilities.hidden) {
      showStep('abilities');
      return;
    }
    hideChoice();
    onChoice({ tint: tint.valueAsNumber, template: 'custom', ...chosenStart() });
  };
  $('#back').onclick = () => {
    if (looks.hidden) showStep('looks');
    else onBack();
  };
}

export function hideChoice(): void {
  form.hidden = true;
}

/** Colours the figure as the game does: by multiplying. */
function drawPreview(): void {
  const { width, height } = preview;
  const context = preview.getContext('2d')!;
  const drawFigure = () => context.drawImage(figure, 44, 41, width, height, 0, 0, width, height);
  const hasFigure = figure.naturalWidth > 0;
  context.imageSmoothingEnabled = false;
  context.globalCompositeOperation = 'source-over';
  context.clearRect(0, 0, width, height);
  if (hasFigure) {
    drawFigure();
    context.globalCompositeOperation = 'multiply';
  }
  context.fillStyle = `hsl(${tint.value} 100% 85%)`;
  context.fillRect(0, 0, width, height);
  if (!hasFigure) return;
  context.globalCompositeOperation = 'destination-in';
  drawFigure();
}
