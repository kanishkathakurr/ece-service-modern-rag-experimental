import { getAllChunks } from "./chunk-store.service.js";

function tokenize(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

export function keywordSearch(
  query: string,
  documentIds?: string[],
  topK = 20
) {
  const queryTerms = tokenize(query);
  const queryLower = query.toLowerCase();

  return getAllChunks()
    .filter((chunk) => {
      if (
        documentIds?.length &&
        !documentIds.includes(chunk.documentId)
      ) {
        return false;
      }

      const text = chunk.text.toLowerCase();

      return queryTerms.some((term) => text.includes(term));
    })
    .map((chunk) => {
      const text = chunk.text.toLowerCase();

      const matchedTerms = queryTerms.filter((term) =>
        text.includes(term)
      ).length;

      const exactPhraseBoost = text.includes(queryLower) ? 1 : 0;

      const tocPenalty =
        text.includes("table of contents") ||
        text.includes("outline") ||
        ((text.match(/\d+\.\d+/g)?.length ?? 0) > 5)
          ? -2
          : 0;

      const score =
        matchedTerms / Math.max(queryTerms.length, 1) +
        exactPhraseBoost +
        tocPenalty;

      return {
        chunkId: chunk.chunkId,
        documentId: chunk.documentId,
        text: chunk.text,
        score,
        pageNumbers: chunk.pageNumbers,
        sourceBlocks: chunk.sourceBlocks,
        boundingBoxes: chunk.boundingBoxes ?? [],
        metadata: chunk.metadata ?? {},
        retrievalMethod: "keyword"
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}
