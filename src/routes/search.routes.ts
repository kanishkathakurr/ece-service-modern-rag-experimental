import { Router } from "express";
import { z } from "zod";
import {
  baselineSearch,
  hybridSearch,
  compareResults
} from "../services/retrieval.service.js";

export const searchRouter = Router();

const searchSchema = z.object({
  query: z.string().min(1),
  documentIds: z.array(z.string()).optional(),
  topK: z.number().int().positive().default(5),
  mode: z.enum(["baseline", "hybrid", "compare"]).default("hybrid"),
  filters: z.record(z.string(), z.unknown()).optional()
});

searchRouter.post("/search", async (req, res) => {
  const parsed = searchSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid request",
      details: parsed.error.flatten()
    });
  }

  try {
    const { query, documentIds, topK, mode } = parsed.data;

    if (mode === "baseline") {
      const results = await baselineSearch(query, documentIds, topK);

      return res.json({
        query,
        retrievalMode: "baseline-semantic",
        results
      });
    }

    if (mode === "compare") {
      const baseline = await baselineSearch(query, documentIds, topK);
      const hybrid = await hybridSearch(query, documentIds, topK);

      return res.json({
        query,
        comparisonSummary: compareResults(baseline, hybrid),
        comparison: {
          baseline,
          hybrid
        }
      });
    }

    const results = await hybridSearch(query, documentIds, topK);

    return res.json({
      query,
      retrievalMode:
        "modern-rag-hybrid-keyword-semantic-multiquery-rrf-rerank",
      results
    });
  } catch (error) {
    console.error("SEARCH ERROR:", error);

    return res.status(500).json({
      error: "Search failed",
      details: error instanceof Error ? error.message : String(error)
    });
  }
});
