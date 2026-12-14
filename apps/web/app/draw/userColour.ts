// Same userId → same colour, on every screen, every visit (no colour needs to be stored or sent).
// The same idea as CollabyDraw's utils/getClientColor.ts: a hash of the id picks one of 36 hues.
export function getUserColour(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash << 5) - hash + userId.charCodeAt(i); // hash * 31 + char
    hash |= 0; // keep it a 32-bit integer (CollabyDraw leaves this out)
  }
  const hue = (Math.abs(hash) % 36) * 10; // 36 hues, 10° apart
  return `hsl(${hue}, 90%, 70%)`; // light enough to stand out on the black canvas
}
