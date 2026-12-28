/** "środa, 23 grudnia" -> "Środa, 23 grudnia". Months stay lower case in Polish. */
export function sentenceCase(text: string): string {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}
