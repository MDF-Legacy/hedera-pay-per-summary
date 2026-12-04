// Extractive text summariser — pure, deterministic, no dependencies.
// Splits text into sentences, scores each by word frequency (stopwords
// excluded), returns the top N sentences in their original order.
// This is the "work" the paid service performs: real, useful, offline.

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'while',
  'of', 'at', 'by', 'for', 'with', 'about', 'against', 'between', 'into',
  'through', 'during', 'before', 'after', 'above', 'below', 'to', 'from',
  'up', 'down', 'in', 'out', 'on', 'off', 'over', 'under', 'again', 'further',
  'once', 'here', 'there', 'all', 'any', 'both', 'each', 'few', 'more', 'most',
  'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so',
  'than', 'too', 'very', 'can', 'will', 'just', 'should', 'now', 'is', 'are',
  'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'having', 'do',
  'does', 'did', 'doing', 'i', 'you', 'he', 'she', 'it', 'we', 'they', 'me',
  'him', 'her', 'us', 'them', 'my', 'your', 'his', 'its', 'our', 'their',
  'this', 'that', 'these', 'those', 'am', 'as', 'what', 'which', 'who', 'whom',
]);

export function splitSentences(text) {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function summarize(text, maxSentences = 3) {
  const sentences = splitSentences(text);
  if (sentences.length === 0) return { summary: '', sentences: [], inputSentences: 0 };
  if (sentences.length <= maxSentences) {
    return { summary: sentences.join(' '), sentences, inputSentences: sentences.length };
  }

  const freq = new Map();
  for (const word of text.toLowerCase().match(/[a-z0-9']+/g) ?? []) {
    if (STOPWORDS.has(word)) continue;
    freq.set(word, (freq.get(word) ?? 0) + 1);
  }

  const scored = sentences.map((sentence, index) => {
    const words = sentence.toLowerCase().match(/[a-z0-9']+/g) ?? [];
    let score = 0;
    for (const word of words) score += freq.get(word) ?? 0;
    // Normalise by length so long sentences do not win by word count alone.
    score = words.length > 0 ? score / Math.sqrt(words.length) : 0;
    return { sentence, index, score };
  });

  const picked = scored
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, maxSentences)
    .sort((a, b) => a.index - b.index)
    .map((s) => s.sentence);

  return { summary: picked.join(' '), sentences: picked, inputSentences: sentences.length };
}
