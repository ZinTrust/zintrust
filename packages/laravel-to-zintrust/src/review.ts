import { saveManifest } from './checkpoint.js';
import type { Manifest } from './types.js';

export interface ReviewResult {
  updated: boolean;
  reviews: Record<string, string>;
}

const reviewsOf = (manifest: Manifest): Record<string, string> => {
  if (manifest.reviews === undefined) manifest.reviews = {};
  return manifest.reviews;
};

const persist = (manifest: Manifest, stateDir: string, repoPath: string): void => {
  saveManifest(manifest, stateDir, repoPath);
};

/** Record a human decision for an unsupported construct and checkpoint the manifest. */
export const markResolved = (
  manifest: Manifest,
  decisionId: string,
  resolution: string,
  stateDir: string,
  repoPath: string
): ReviewResult => {
  const decision = manifest.manualDecisions.find((entry) => entry.id === decisionId);
  if (decision === undefined) return { updated: false, reviews: reviewsOf(manifest) };
  decision.resolution = resolution;
  reviewsOf(manifest)[decisionId] = resolution;
  persist(manifest, stateDir, repoPath);
  return { updated: true, reviews: { ...reviewsOf(manifest) } };
};

/** Record a review note for any generated artifact. */
export const reviewItem = (
  manifest: Manifest,
  itemId: string,
  note: string,
  stateDir: string,
  repoPath: string
): ReviewResult => {
  const item = manifest.items.find((entry) => entry.id === itemId);
  if (item === undefined) return { updated: false, reviews: reviewsOf(manifest) };
  reviewsOf(manifest)[itemId] = note;
  persist(manifest, stateDir, repoPath);
  return { updated: true, reviews: { ...reviewsOf(manifest) } };
};
