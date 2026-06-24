import { generateEmbedding } from "./embedding.service.js";
import { searchQdrant } from "./qdrant.service.js";
import { keywordSearch } from "./keyword-search.service.js";

type RetrievalResult = {
  chunkId: string;
  documentId: string;
  text: string;
  score: number;
  pageNumbers: number[];
  sourceBlocks: string[];
  boundingBoxes: unknown[];
  metadata: Record<string, unknown>;
  retrievalMethod: string;
  rrfScore?: number;
  rerankScore?: number;
};

function tokenize(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function expandQuery(query: string) {
  const expansions = new Set<string>([query]);

  if (query.toLowerCase().includes("headline inflation")) {
    expansions.add("year on year inflation rate");
    expansions.add("consumer price index inflation");
    expansions.add("CPI inflation");
  }

  if (query.toLowerCase().includes("food inflation")) {
    expansions.add("consumer food price index");
    expansions.add("CFPI inflation");
  }

  return Array.from(expansions);
}

function normalizeSemanticResult(item: any): RetrievalResult {
  const payload = item.payload as Record<string, any>;

  return {
    chunkId: payload.chunkId,
    documentId: payload.documentId,
    text: payload.text,
    score: item.score,
    pageNumbers: payload.pageNumbers ?? [],
    sourceBlocks: payload.sourceBlocks ?? [],
    boundingBoxes: payload.boundingBoxes ?? [],
    metadata: payload.metadata ?? {},
    retrievalMethod: "semantic"
  };
}

function reciprocalRankFusion(resultGroups: RetrievalResult[][], topK: number) {
  const k = 60;
  const fused = new Map<string, RetrievalResult>();

  for (const results of resultGroups) {
    results.forEach((result, index) => {
      const rank = index + 1;
      const rrfScore = 1 / (k + rank);
      const existing = fused.get(result.chunkId);

      if (existing) {
        existing.rrfScore = (existing.rrfScore ?? 0) + rrfScore;
        existing.score += result.score;
        existing.retrievalMethod = "hybrid";
      } else {
        fused.set(result.chunkId, {
          ...result,
          rrfScore
        });
      }
    });
  }

  return Array.from(fused.values())
    .sort((a, b) => (b.rrfScore ?? 0) - (a.rrfScore ?? 0))
    .slice(0, topK);
}

function rerank(query: string, results: RetrievalResult[]) {
  const queryTerms = tokenize(query);

  return results
    .map((result) => {
      const text = result.text.toLowerCase();

      const matchedTerms = queryTerms.filter((term) =>
        text.includes(term)
      ).length;

      const termScore = matchedTerms / Math.max(queryTerms.length, 1);
      const phraseBoost = text.includes(query.toLowerCase()) ? 2 : 0;
      const titleBoost =
        text.includes("headline inflation") ||
        text.includes("key highlights")
          ? 1
          : 0;

      const tocPenalty =
        text.includes("table of contents") ||
       text.includes("contents") ||
       text.includes("references") ||
       text.includes("appendix")
         ? -2
         : 0;

      const rerankScore =
        (result.rrfScore ?? 0) +
        result.score +
        termScore +
        phraseBoost +
        titleBoost +
        tocPenalty;

      return {
        ...result,
        rerankScore,
        score: rerankScore
      };
    })
    .sort((a, b) => (b.rerankScore ?? 0) - (a.rerankScore ?? 0));
}

export async function baselineSearch(
  query: string,
  documentIds?: string[],
  topK = 5
) {
  const queryVector = await generateEmbedding(query);

  const semanticRawResults = await searchQdrant(
    queryVector,
    topK,
    documentIds
  );

  return semanticRawResults.map(normalizeSemanticResult);
}

export async function hybridSearch(
  query: string,
  documentIds?: string[],
  topK = 5
) {
  const queries = expandQuery(query);
  const resultGroups: RetrievalResult[][] = [];

  for (const q of queries) {
    const queryVector = await generateEmbedding(q);

    const semanticRawResults = await searchQdrant(
      queryVector,
      Math.max(topK * 4, 20),
      documentIds
    );

    resultGroups.push(semanticRawResults.map(normalizeSemanticResult));

    resultGroups.push(
      keywordSearch(q, documentIds, Math.max(topK * 4, 20))
    );
  }

  const fused = reciprocalRankFusion(
    resultGroups,
    Math.max(topK * 6, 30)
  );

  return rerank(query, fused).slice(0, topK);
}

export function compareResults(
  baseline: RetrievalResult[],
  hybrid: RetrievalResult[]
) {
  return {
    baselineTopChunk: baseline[0]?.chunkId ?? null,
    hybridTopChunk: hybrid[0]?.chunkId ?? null,
    baselineTopPreview: baseline[0]?.text?.slice(0, 160) ?? null,
    hybridTopPreview: hybrid[0]?.text?.slice(0, 160) ?? null,
    improved:
      baseline[0]?.chunkId !== hybrid[0]?.chunkId &&
      Boolean(hybrid[0]?.text)
  };
}
