/** Caption time includes the user's offset; every navigation action converts it once. */
export function mediaTime(captionTime: number, offset: number) {
  return Math.max(0, captionTime - offset);
}
