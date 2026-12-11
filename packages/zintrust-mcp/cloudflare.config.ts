import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
	worker: {
		name: 'zintrust-mcp',
		compatibilityDate: '2026-10-23',
		compatibilityFlags: ['nodejs_compat'],
		entrypoint: 'src/index.ts',
		observability: {
			enabled: true,
		},
		assets: {
			runWorkerFirst: ['/logo.svg', '/logo.png', '/mcp-laravel-to-zintrust.svg', '/mcp-laravel-to-zintrust.png'],
		},
		domains: ['mcp.zintrust.com'],
		env: {
			ASSETS: bindings.assets(),
		},
	},
});
