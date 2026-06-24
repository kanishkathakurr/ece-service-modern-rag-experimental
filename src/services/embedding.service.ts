import { embeddingProvider } from "../ai/providers/embedding.provider.js";

export async function generateEmbeddings(
  texts: string[]
) {
  return embeddingProvider.generateEmbeddings(texts);
}

export async function generateEmbedding(
  text: string
) {
  const embeddings =
    await embeddingProvider.generateEmbeddings([text]);

  return embeddings[0];
}
