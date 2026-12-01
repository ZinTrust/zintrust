{
  "name": "{{projectName}}",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "zin s",
    "build": "tsc && tsc-alias",
    "lint": "eslint .",
    "start": "zin s --mode production --no-watch",
    "test": "vitest run",
    "test:coverage": "vitest run --coverage",
    "type-check": "tsc --noEmit",
    "sonarqube": "node -e \"console.log('SonarQube not configured for this project; skipping.');\""
  },
  "dependencies": {
    "@zintrust/core": "{{coreVersion}}"
  },
  "devDependencies": {
    "@zintrust/governance": "{{governanceVersion}}",
    "@types/node": "^25.0.3",
    "eslint": "^10.9.1",
    "@vitest/coverage-v8": "^4.0.16",
    "tsx": "^4.21.0",
    "tsc-alias": "^1.8.16",
    "typescript": "^6.0.3",
    "vitest": "^4.0.16"
  },
  "overrides": {
    "@zintrust/governance": {
      "@zintrust/core": ">=0.6.0"
    }
  }
}
