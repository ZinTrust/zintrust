import { FileGenerator } from '@cli/scaffolding/FileGenerator';
import type { ProjectOptions } from '@cli/scaffolding/ProjectScaffolder';
import { ProjectScaffolder } from '@cli/scaffolding/ProjectScaffolder';
import { default as fs } from '@node-singletons/fs';
import * as path from '@node-singletons/path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const testDir = path.join(__dirname, 'test-projects');

describe('ProjectScaffolder Templates', () => {
  beforeEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
  });

  it('should return list of available templates', () => {
    const templates = ProjectScaffolder.getAvailableTemplates();

    expect(Array.isArray(templates)).toBe(true);
    expect(templates.length).toBeGreaterThan(0);
    expect(templates).toContain('basic');
    expect(templates).toContain('api');
  });

  it('should return template by name', () => {
    const template = ProjectScaffolder.getTemplate('basic');

    expect(template).toBeDefined();
    expect(template?.name).toBe('basic');
    expect(template?.directories).toBeDefined();
    expect(template?.files).toBeDefined();
  });

  it('should return undefined for unknown template', () => {
    const template = ProjectScaffolder.getTemplate('unknown');
    expect(template).toBeUndefined();
  });

  it('fullstack template should include starter files from basic disk template', () => {
    const template = ProjectScaffolder.getTemplate('fullstack');

    expect(template).toBeDefined();
    expect(template?.name).toBe('fullstack');

    // Dedicated fullstack disk templates may not exist yet; we still want a runnable scaffold.
    expect(template?.files).toBeDefined();
    expect(Object.keys(template?.files ?? {}).length).toBeGreaterThan(0);

    expect(template?.files['package.json']).toBeDefined();
    expect(template?.files['tsconfig.json']).toBeDefined();
    expect(template?.files['routes/api.ts']).toBeDefined();
  });

  it('starter template files should import framework APIs from @zintrust/core', () => {
    const template = ProjectScaffolder.getTemplate('basic');
    expect(template).toBeDefined();

    const packageJson = template?.files['package.json'] ?? '';
    expect(packageJson).toContain('"lint": "eslint ."');
    expect(packageJson).toContain('"test:coverage": "vitest run --coverage"');
    expect(packageJson).toContain('"type-check": "tsc --noEmit"');
    expect(packageJson).toContain('SonarQube not configured');
    expect(packageJson).toContain('"@zintrust/governance": "{{governanceVersion}}"');
    expect(packageJson).toContain('"eslint": "^10.9.1"');
    expect(packageJson).toContain('"@vitest/coverage-v8": "^4.0.16"');
    expect(packageJson).toContain('"tsx": "^4.21.0"');
    expect(packageJson).toContain('"overrides"');
    expect(packageJson).toContain('"@zintrust/core": ">=0.6.0"');

    const eslintConfig = template?.files['eslint.config.mjs'] ?? '';
    expect(eslintConfig).toContain("from '@zintrust/governance/eslint'");
    expect(eslintConfig).toContain('zintrustAppEslintConfig');
    expect(eslintConfig).toContain('enforcePathAliases: false');

    const apiRoutes = template?.files['routes/api.ts'] ?? '';
    expect(apiRoutes).toContain("'@zintrust/core'");
    expect(apiRoutes).not.toContain("'@routing/Router'");

    const httpLogger = template?.files['config/logging/HttpLogger.ts'] ?? '';
    expect(httpLogger).toContain("'@zintrust/core'");
    expect(httpLogger).not.toContain("'@httpClient/Http'");
    expect(httpLogger).not.toContain("'@exceptions/ZintrustError'");

    const exampleWorker = template?.files['app/Workers/ExampleWorker.ts'] ?? '';
    expect(exampleWorker).toContain("'@zintrust/core'");
    expect(exampleWorker).toContain('workerDefinition');
    expect(exampleWorker).toContain('ZinTrustProcessor');

    const workersEntrypoint = template?.files['src/zintrust.workers.ts'] ?? '';
    expect(workersEntrypoint).toContain("'@app/Workers/ExampleWorker'");
    expect(workersEntrypoint).toContain('__zintrustGeneratedWorkerStub');

    const bootEntrypoint = template?.files['src/boot/bootstrap.ts'] ?? '';
    expect(bootEntrypoint).toContain("'@zintrust/core/boot'");
    expect(bootEntrypoint).toContain('export {};');
  });

  it('namespace scaffold delegates to the exported factory and returns the resolved project path', async () => {
    const result = await ProjectScaffolder.scaffold(testDir, { name: 'delegated-app' });

    expect(result.success).toBe(true);
    expect(result.projectPath).toBe(path.join(testDir, 'delegated-app'));

    const scaffolder = ProjectScaffolder.create(testDir);
    scaffolder.prepareContext({ name: 'path-app' });
    expect(scaffolder.getProjectPath()).toBe(path.join(testDir, 'path-app'));
  });
});

describe('ProjectScaffolder Validation Basic', () => {
  beforeEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
  });

  it('should validate valid options', () => {
    const options: ProjectOptions = {
      name: 'my-app',
      template: 'basic',
      port: 3000,
    };

    const result = ProjectScaffolder.validateOptions(options);

    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('should reject missing project name', () => {
    const options: ProjectOptions = {
      name: '',
    };

    const result = ProjectScaffolder.validateOptions(options);

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Project name is required');
  });

  it('should reject invalid project name', () => {
    const options: ProjectOptions = {
      name: 'My Project!',
    };

    const result = ProjectScaffolder.validateOptions(options);

    expect(result.valid).toBe(false);
    expect(result.errors).toContain(
      'Project name must contain only lowercase letters, numbers, hyphens, and underscores'
    );
  });
});

describe('ProjectScaffolder Validation Advanced', () => {
  beforeEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
  });

  it('should reject invalid template', () => {
    const options: ProjectOptions = {
      name: 'my-app',
      template: 'unknown',
    };

    const result = ProjectScaffolder.validateOptions(options);

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Template "unknown" not found');
  });

  it('should reject invalid port', () => {
    const options: ProjectOptions = {
      name: 'my-app',
      port: 99999,
    };

    const result = ProjectScaffolder.validateOptions(options);

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Port must be a number between 1 and 65535');
  });

  it('should accept port 1 and 65535', () => {
    const result1 = ProjectScaffolder.validateOptions({
      name: 'app1',
      port: 1,
    });

    const result2 = ProjectScaffolder.validateOptions({
      name: 'app2',
      port: 65535,
    });

    expect(result1.valid).toBe(true);
    expect(result2.valid).toBe(true);
  });
});

describe('ProjectScaffolder Context and Preparation Basic', () => {
  beforeEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
  });

  it('should prepare scaffolding context', () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const options: ProjectOptions = {
      name: 'my-app',
      author: 'John Doe',
      description: 'My awesome app',
      port: 3001,
      database: 'postgresql',
    };

    scaffolder.prepareContext(options);
    const variables = scaffolder.getVariables();

    expect(variables['projectName']).toBe('my-app');
    expect(variables['projectSlug']).toBe('my-app');
    expect(variables['author']).toBe('John Doe');
    expect(variables['description']).toBe('My awesome app');
    expect(variables['port']).toBe(3001);
    expect(variables['database']).toBe('postgresql');
  });

  it('should use defaults for optional fields', () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const options: ProjectOptions = {
      name: 'my-app',
    };

    scaffolder.prepareContext(options);
    const variables = scaffolder.getVariables();

    expect(variables['author']).toBe('Your Name');
    expect(variables['port']).toBe(7777);
    expect(variables['database']).toBe('sqlite');
  });
});

describe('ProjectScaffolder Template Loading', () => {
  beforeEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
  });

  it('should load correct template', () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const options: ProjectOptions = {
      name: 'my-app',
      template: 'api',
    };

    scaffolder.prepareContext(options);
    const template = scaffolder.getTemplateInfo();

    expect(template?.name).toBe('api');
  });
});

describe('ProjectScaffolder Context and Preparation Paths', () => {
  beforeEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
  });

  it('should set project path correctly', () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const options: ProjectOptions = {
      name: 'my-app',
    };

    scaffolder.prepareContext(options);
    expect(scaffolder.getProjectPath()).toBe(path.join(testDir, 'my-app'));
  });

  it('should return false for non-existing directory', () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    scaffolder.prepareContext({ name: 'new-app' });

    expect(scaffolder.projectDirectoryExists()).toBe(false);
  });

  it('should return true for existing directory', () => {
    const projectPath = path.join(testDir, 'existing-app');
    FileGenerator.createDirectory(projectPath);

    const scaffolder = ProjectScaffolder.create(testDir);
    scaffolder.prepareContext({ name: 'existing-app' });

    expect(scaffolder.projectDirectoryExists()).toBe(true);
  });
});

describe('ProjectScaffolder Scaffolding Execution', () => {
  beforeEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
  });

  it('should create project directories', () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    scaffolder.prepareContext({ name: 'my-app' });
    FileGenerator.createDirectory(scaffolder.getProjectPath());

    const count = scaffolder.createDirectories();

    expect(count).toBeGreaterThan(0);
    expect(FileGenerator.directoryExists(path.join(scaffolder.getProjectPath(), 'src'))).toBe(true);
    expect(FileGenerator.directoryExists(path.join(scaffolder.getProjectPath(), 'routes'))).toBe(
      true
    );
  });

  it('should create project files', () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const projectPath = path.join(testDir, 'my-app');
    scaffolder.prepareContext({ name: 'my-app' });
    FileGenerator.createDirectory(projectPath);
    scaffolder.createDirectories();

    const count = scaffolder.createFiles();

    expect(count).toBeGreaterThan(0);
    expect(FileGenerator.fileExists(path.join(projectPath, 'package.json'))).toBe(true);
    expect(FileGenerator.fileExists(path.join(projectPath, '.gitignore'))).toBe(true);

    const gitignore = FileGenerator.readFile(path.join(projectPath, '.gitignore'));
    expect(gitignore).toContain('.dev*');

    const workerPlugin = FileGenerator.readFile(
      path.join(projectPath, 'src/zintrust.plugins.wg.ts')
    );
    expect(workerPlugin).toContain("import { ProjectRuntime } from '@zintrust/core/runtime'");
    expect(workerPlugin).toContain('ProjectRuntime.set({ serviceManifest });');
  });

  it('should render template variables in files', () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const projectPath = path.join(testDir, 'my-app');
    scaffolder.prepareContext({ name: 'my-app', author: 'Jane Doe' });
    FileGenerator.createDirectory(projectPath);
    scaffolder.createDirectories();
    scaffolder.createFiles();

    const packageJson = FileGenerator.readFile(path.join(projectPath, 'package.json'));
    expect(packageJson).toContain('my-app');
  });
});

describe('ProjectScaffolder Configuration', () => {
  beforeEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
  });

  it('should create .zintrust.json', () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const projectPath = path.join(testDir, 'my-app');
    scaffolder.prepareContext({ name: 'my-app' });
    FileGenerator.createDirectory(projectPath);

    const result = scaffolder.createConfigFile();

    expect(result).toBe(true);
    const configPath = path.join(projectPath, '.zintrust.json');
    expect(FileGenerator.fileExists(configPath)).toBe(true);

    const config = JSON.parse(FileGenerator.readFile(configPath));
    expect(config.name).toBe('my-app');
    expect(config.database).toBeDefined();
    expect(config.server).toBeDefined();
    expect(config.cloudflare).toEqual(
      expect.objectContaining({
        shared_env: expect.arrayContaining(['APP_KEY', 'JWT_SECRET', 'SESSION_SECRET']),
        targets: expect.objectContaining({ worker: [] }),
        wrangler_envs: expect.objectContaining({
          'd1-proxy': expect.arrayContaining(['D1_REMOTE_KEY_ID', 'D1_REMOTE_SECRET']),
        }),
      })
    );
  });

  it('should create .env file', () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const projectPath = path.join(testDir, 'my-app');
    scaffolder.prepareContext({ name: 'my-app', port: 3001 });
    FileGenerator.createDirectory(projectPath);

    const result = scaffolder.createEnvFile();

    expect(result).toBe(true);
    const envPath = path.join(projectPath, '.env');
    expect(FileGenerator.fileExists(envPath)).toBe(true);

    const env = FileGenerator.readFile(envPath);
    expect(env).toContain('APP_NAME=my-app');
    expect(env).toContain('PORT=3001');
    // APP_KEY should be auto-generated as base64 (32 bytes = 256-bit key)
    expect(env).toMatch(/APP_KEY=base64:[A-Za-z0-9+/]{43,44}={0,2}/); // base64 pattern for 32 bytes
  });

  it('should backfill .env defaults when .env already exists', () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const projectPath = path.join(testDir, 'my-app');
    scaffolder.prepareContext({ name: 'my-app', port: 3001 });
    FileGenerator.createDirectory(projectPath);

    // Create an existing .env with blank/missing values to trigger backfill.
    fs.writeFileSync(path.join(projectPath, '.env'), 'HOST=\nPORT=\n');

    const result = scaffolder.createEnvFile();
    expect(result).toBe(true);

    const env = FileGenerator.readFile(path.join(projectPath, '.env'));
    expect(env).toContain('HOST=localhost');
    expect(env).toContain('PORT=3001');
    expect(env).toContain('CSRF_SKIP_PATHS=/queue-monitor/*');
  });
});

describe('ProjectScaffolder Database Configuration', () => {
  beforeEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
  });

  it('should create PostgreSQL env for PostgreSQL projects', () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const projectPath = path.join(testDir, 'my-app');
    scaffolder.prepareContext({ name: 'my-app', database: 'postgresql' });
    FileGenerator.createDirectory(projectPath);

    scaffolder.createEnvFile();
    const env = FileGenerator.readFile(path.join(projectPath, '.env'));

    expect(env).toContain('DB_CONNECTION=postgresql');
    expect(env).toContain('DB_HOST=localhost');
    expect(env).toContain('DB_PORT=5432');
  });

  it('should create SQLite env for SQLite projects', () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const projectPath = path.join(testDir, 'my-app');
    scaffolder.prepareContext({ name: 'my-app', database: 'sqlite' });
    FileGenerator.createDirectory(projectPath);

    scaffolder.createEnvFile();
    const env = FileGenerator.readFile(path.join(projectPath, '.env'));

    expect(env).toContain('DB_CONNECTION=sqlite');
    expect(env).toContain('DB_PATH=.zintrust/dbs/my-app.sqlite');
  });

  it('should include USE_ENV toggle in scaffolded env', () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const projectPath = path.join(testDir, 'my-app');
    scaffolder.prepareContext({ name: 'my-app', database: 'sqlite' });
    FileGenerator.createDirectory(projectPath);

    scaffolder.createEnvFile();
    const env = FileGenerator.readFile(path.join(projectPath, '.env'));

    expect(env).toContain('USE_ENV=false');
  });

  it('should scaffold runtime-aware database fallback in config', async () => {
    const scaffolder = ProjectScaffolder.create(testDir);

    const result = await scaffolder.scaffold({
      name: 'my-app',
      database: 'sqlite',
    });

    expect(result.success).toBe(true);

    const config = FileGenerator.readFile(path.join(testDir, 'my-app', 'config', 'database.ts'));
    expect(config).toContain(
      "default: Env.get('DB_CONNECTION', Env.getBool('CLOUDFLARE_WORKER', false) ? 'd1' : 'sqlite')"
    );
  });
});

describe('ProjectScaffolder Full Scaffolding', () => {
  beforeEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
  });

  it('should create complete project', async () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const options: ProjectOptions = {
      name: 'my-app',
      author: 'John Doe',
      description: 'Test app',
      port: 3000,
      database: 'sqlite',
    };

    const result = await scaffolder.scaffold(options);

    expect(result.success).toBe(true);
    expect(result.filesCreated).toBeGreaterThan(0);
    expect(result.directoriesCreated).toBeGreaterThan(0);
    expect(FileGenerator.directoryExists(path.join(testDir, 'my-app'))).toBe(true);
    expect(fs.existsSync(path.join(testDir, 'my-app', 'src/boot/bootstrap.ts'))).toBe(true);
  });

  it('should fail with invalid options', async () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const options: ProjectOptions = {
      name: 'My Invalid App!',
    };

    const result = await scaffolder.scaffold(options);

    expect(result.success).toBe(false);
    expect(result.error ?? result.message).toBeDefined();
  });
});

describe('ProjectScaffolder Overwrite', () => {
  beforeEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
  });

  it('should fail if directory exists without overwrite', async () => {
    const projectPath = path.join(testDir, 'existing');
    fs.mkdirSync(projectPath, { recursive: true });
    fs.writeFileSync(path.join(projectPath, 'sentinel.txt'), 'existing');

    const scaffolder = ProjectScaffolder.create(testDir);
    const options: ProjectOptions = {
      name: path.basename(projectPath),
    };

    const result = await scaffolder.scaffold(options);

    expect(result.success).toBe(false);
    expect(result.message).toContain('already exists');
  });

  it('should reuse an empty existing directory', async () => {
    const projectPath = path.join(testDir, 'empty-app');
    fs.mkdirSync(projectPath, { recursive: true });

    const scaffolder = ProjectScaffolder.create(testDir);
    const result = await scaffolder.scaffold({
      name: 'empty-app',
    });

    expect(result.success).toBe(true);
    expect(FileGenerator.fileExists(path.join(projectPath, 'package.json'))).toBe(true);
  });

  it('should succeed with overwrite option', async () => {
    const projectPath = path.join(testDir, 'my-app');
    FileGenerator.createDirectory(projectPath);
    FileGenerator.writeFile(path.join(projectPath, 'old-file.txt'), 'old');

    const scaffolder = ProjectScaffolder.create(testDir);
    const options: ProjectOptions = {
      name: 'my-app',
      overwrite: true,
    };

    const result = await scaffolder.scaffold(options);

    expect(result.success).toBe(true);
  });

  it('should succeed with force option', async () => {
    const projectPath = path.join(testDir, 'force-app');
    FileGenerator.createDirectory(projectPath);
    FileGenerator.writeFile(path.join(projectPath, 'old-file.txt'), 'old');

    const scaffolder = ProjectScaffolder.create(testDir);
    const result = await scaffolder.scaffold({
      name: 'force-app',
      force: true,
    });

    expect(result.success).toBe(true);
    expect(FileGenerator.fileExists(path.join(projectPath, 'old-file.txt'))).toBe(false);
  });
});

describe('ProjectScaffolder Requirements', () => {
  beforeEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true });
    }
  });

  it('should create required files and directories', async () => {
    const scaffolder = ProjectScaffolder.create(testDir);
    const options: ProjectOptions = {
      name: 'my-app',
      template: 'basic',
    };

    const result = await scaffolder.scaffold(options);

    expect(result.success).toBe(true);
    const projectPath = path.join(testDir, 'my-app');
    expect(FileGenerator.fileExists(path.join(projectPath, 'package.json'))).toBe(true);
    expect(FileGenerator.fileExists(path.join(projectPath, '.env'))).toBe(true);
    expect(FileGenerator.fileExists(path.join(projectPath, '.zintrust.json'))).toBe(true);
    expect(FileGenerator.directoryExists(path.join(projectPath, 'config'))).toBe(true);
    expect(FileGenerator.directoryExists(path.join(projectPath, 'src'))).toBe(true);
    expect(FileGenerator.directoryExists(path.join(projectPath, 'logs'))).toBe(true);
    expect(FileGenerator.directoryExists(path.join(projectPath, 'storage'))).toBe(true);
    expect(FileGenerator.directoryExists(path.join(projectPath, 'tmp'))).toBe(true);
  });
});
