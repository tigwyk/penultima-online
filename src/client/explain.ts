/** Lets the mouse on something show lines about it, put together only then, because what the player wears may have changed. */
export function explain(element: HTMLElement, lines: () => (string | null)[]): void {
  element.addEventListener('pointerenter', () => { element.title = lines().filter(Boolean).join('\n'); });
}
