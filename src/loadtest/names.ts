/** Names hold only letters, so the number is spelled in them. */
export function botName(index: number): string {
  const letter = (n: number) => String.fromCharCode(97 + (n % 26));
  return `Bot ${letter(index / 26 / 26)}${letter(index / 26)}${letter(index)}`;
}
