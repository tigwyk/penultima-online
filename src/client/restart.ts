const MARKS = [600, 300, 120, 60, 30, 10];

const banner = document.querySelector<HTMLElement>('#restart')!;
let timer: ReturnType<typeof setInterval> | undefined;

/** Counts down to a restart on the screen and, now and then, in the chat. Null ends that. */
export function showRestart(seconds: number | null, notice: (text: string) => void): void {
  clearInterval(timer);
  banner.hidden = seconds === null;
  if (seconds === null) return;
  const end = performance.now() + seconds * 1_000;
  let last = Infinity;
  const show = () => {
    const left = Math.max(0, Math.round((end - performance.now()) / 1_000));
    banner.textContent = left > 0 ? `The world restarts in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'The world restarts now';
    const passed = MARKS.some((mark) => left <= mark && last > mark);
    if (passed || last === Infinity) notice(`The world restarts in ${words(left)}. You will return by yourself.`);
    last = left;
  };
  show();
  timer = setInterval(show, 500);
}

function words(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return seconds < 60 ? `${seconds} seconds` : minutes === 1 ? '1 minute' : `${minutes} minutes`;
}
