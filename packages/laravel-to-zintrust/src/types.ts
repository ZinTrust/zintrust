import type { PhpNode } from './php/ast.js';

export type Confidence = 'high' | 'medium' | 'low';

export type ArtifactKind =
  | 'model'
  | 'relationship'
  | 'migration'
  | 'route'
  | 'controller'
  | 'middleware'
  | 'formRequest'
  | 'job'
  | 'schedule'
  | 'policy'
  | 'event'
  | 'listener'
  | 'notification'
  | 'mail'
  | 'broadcast'
  | 'provider'
  | 'config'
  | 'auth';

export interface VersionInfo {
  major: number;
  version: string;
  profile: string;
  phpMin: string;
  parserVersion: number;
  skeleton: 'classic' | 'slim';
  evidence: string[];
}

export interface ParsedSource {
  file: string;
  source: string;
  ast: PhpNode;
  warning?: string;
}

export interface ManifestItem {
  id: string;
  kind: ArtifactKind;
  legacyPath: string;
  legacyNote?: string;
  source: { file: string; symbol?: string; snippet?: string };
  target: { path: string; symbol?: string };
  mapping: string;
  confidence: Confidence;
  warnings: string[];
  docs: string[];
  details?: Record<string, unknown>;
}

export interface ManualDecision {
  id: string;
  reason: string;
  file?: string;
  detail: string;
  resolution?: string;
}

export interface Manifest {
  manifestId: string;
  source: {
    root: string;
    frameworkVersion: string;
    major: number;
    profile: string;
    phpMin: string;
    skeleton: 'classic' | 'slim';
    evidence: string[];
  };
  summary: Record<string, number>;
  items: ManifestItem[];
  manualDecisions: ManualDecision[];
  parseWarnings: string[];
  reviews?: Record<string, string>;
}
