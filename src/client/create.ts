import { SKILLS, type Skill } from '../shared/skills.ts';
import { TEMPLATES, templateOf, type Choice, type Template } from '../shared/templates.ts';
import { itemLabel } from '../shared/items.ts';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const form = $<HTMLFormElement>('#create');
const tint = $<HTMLInputElement>('#tint');
const preview = $<HTMLCanvasElement>('#preview');

for (const template of Object.keys(TEMPLATES) as Template[]) {
  const { name, skills, gear } = templateOf(template);
  const label = document.createElement('label');
  const input = document.createElement('input');
  const heading = document.createElement('strong');
  const details = document.createElement('span');
  Object.assign(input, { type: 'radio', name: 'template', value: template, required: true });
  heading.textContent = name;
  details.textContent = `${Object.entries(skills)
    .map(([skill, points]) => `${SKILLS[skill as Skill].name} ${points}`).join(', ')}. Has ${gear
    .map(([kind, amount]) => itemLabel({ kind, amount })).join(', ')}.`;
  label.append(input, heading, details);
  $('#templates').append(label);
}

/** The first frame of the character standing still; missing when the art is not installed. */
const figure = new Image();
figure.addEventListener('load', drawPreview);
tint.addEventListener('input', drawPreview);

/** Asks what a new character starts as. `present` is the tint of one that is older than this choice. */
export function askChoice(
  name: string, present: number | null, onChoice: (choice: Choice) => void, onBack: () => void,
): void {
  $('#create h2').textContent = present === null ? `Create ${name}` : `Welcome back, ${name}`;
  form.reset();
  tint.value = String(present ?? Math.floor(Math.random() * 360));
  figure.src ||= 'placeholder/player/Idle.png';
  form.hidden = false;
  drawPreview();
  tint.focus();
  form.onsubmit = (event) => {
    event.preventDefault();
    hideChoice();
    const template = new FormData(form).get('template') as Template;
    onChoice({ tint: tint.valueAsNumber, template });
  };
  $('#back').onclick = onBack;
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
