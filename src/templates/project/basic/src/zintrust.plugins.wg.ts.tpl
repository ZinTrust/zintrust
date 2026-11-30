/**
 * ZinTrust Cloudflare plugin auto-imports
 *
 * This file is managed by `zin plugin install` and contains side-effect
 * imports that register optional adapters/drivers into core registries.
 */

// Intentionally empty by default.

import { ProjectRuntime } from '@zintrust/core/runtime';
import serviceManifest from './bootstrap/service-manifest';

ProjectRuntime.set({ serviceManifest });
