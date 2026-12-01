#!/usr/bin/env node
/**
 * Build all packages with version banners and manifests
 */
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, '..');
const packagesDir = path.join(rootDir, 'packages');

if (!fs.existsSync(packagesDir)) {
  console.error('❌ packages/ directory not found');
  process.exit(1);
}

const packages = fs.readdirSync(packagesDir).filter((name) => {
  const pkgPath = path.join(packagesDir, name);
  return fs.statSync(pkgPath).isDirectory() && fs.existsSync(path.join(pkgPath, 'package.json'));
});

const args = process.argv.slice(2);
const getArg = (flag) => {
  const direct = args.find((arg) => arg.startsWith(`${flag}=`));
  if (direct) return direct.slice(flag.length + 1);
  const idx = args.indexOf(flag);
  if (idx !== -1) return args[idx + 1];
  return undefined;
};

let buildAll = args.includes('--all');
const packageSelector =
  getArg('--package') ?? getArg('--pkg') ?? process.env.PACKAGE ?? process.env.npm_config_package;
const excludedPackages = new Set(
  (getArg('--exclude') ?? process.env.PACKAGE_EXCLUDE ?? process.env.npm_config_exclude ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
);

if (!buildAll && !packageSelector && process.env.CI === 'true') {
  buildAll = true;
}

if (!buildAll && !packageSelector) {
  console.error('❌ Provide --package <folder|name> or use --all');
  process.exit(1);
}

const resolvePackage = (selector) => {
  if (!selector) return [];
  const matchByDir = packages.find((name) => name === selector);
  if (matchByDir) return [matchByDir];
  const matchByName = packages.find((name) => {
    const pkgPath = path.join(packagesDir, name, 'package.json');
    const pkgJson = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    return pkgJson.name === selector;
  });
  return matchByName ? [matchByName] : [];
};

const readPackageJson = (dirName) => {
  const pkgJsonPath = path.join(packagesDir, dirName, 'package.json');
  return JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8'));
};

const packageNameByDir = new Map(
  packages.map((dirName) => [dirName, readPackageJson(dirName).name])
);
const dirByPackageName = new Map(
  [...packageNameByDir.entries()].map(([dirName, packageName]) => [packageName, dirName])
);

const localDependencyDirs = (dirName) => {
  const pkgJson = readPackageJson(dirName);
  const names = Object.keys({
    ...pkgJson.dependencies,
    ...pkgJson.devDependencies,
    ...pkgJson.optionalDependencies,
    ...pkgJson.peerDependencies,
  });
  return names
    .map((name) => dirByPackageName.get(name))
    .filter((depDir) => typeof depDir === 'string');
};

const sortPackagesForBuild = (dirs) => {
  const pending = new Set(dirs);
  const visiting = new Set();
  const built = [];

  const visit = (dirName) => {
    if (!pending.has(dirName) || built.includes(dirName)) return;
    if (visiting.has(dirName)) return;
    visiting.add(dirName);
    for (const depDir of localDependencyDirs(dirName)) visit(depDir);
    visiting.delete(dirName);
    built.push(dirName);
  };

  for (const dirName of [...dirs].sort()) visit(dirName);
  return built;
};

const selectedPackages = sortPackagesForBuild(
  (buildAll ? packages : resolvePackage(packageSelector)).filter(
    (pkg) => !excludedPackages.has(pkg)
  )
);

if (selectedPackages.length === 0) {
  if (buildAll && excludedPackages.size > 0) {
    console.error('❌ No packages left to build after applying exclusions');
  } else {
    console.error(`❌ Package not found: ${packageSelector}`);
  }
  process.exit(1);
}

const ensureCoreDist = () => {
  if (process.env.SKIP_CORE_BUILD === 'true') return;
  const distTypes = path.join(rootDir, 'dist', 'src', 'index.d.ts');
  if (!fs.existsSync(distTypes)) {
    console.log('\n🔨 Building core (dist)...');
    execSync('npm run core:build:dist', { cwd: rootDir, stdio: 'inherit' });
  }
  execSync('npm run core:link-dist', { cwd: rootDir, stdio: 'inherit' });
};

console.log(`\n📦 Found ${selectedPackages.length} package(s) to build:\n`);
selectedPackages.forEach((pkg) => console.log(`   - ${pkg}`));
console.log();

const failed = [];

const isCi = process.env.CI === 'true' || process.env.CI === '1';
const forcePackageInstall = process.env.FORCE_PACKAGE_INSTALL === 'true';
const rootNodeModulesDir = path.join(rootDir, 'node_modules');

const hasRootInstalledDependency = (dependencyName) => {
  return fs.existsSync(path.join(rootNodeModulesDir, ...dependencyName.split('/')));
};

const getMissingRootDependencies = (dependencyMap) => {
  return Object.keys(dependencyMap).filter((dependencyName) => {
    return !hasRootInstalledDependency(dependencyName);
  });
};

const getErrorText = (error) => {
  const asString = (value) => {
    if (value === undefined || value === null) return '';
    if (typeof value === 'string') return value;
    if (Buffer.isBuffer(value)) return value.toString('utf-8');
    return String(value);
  };

  const message = asString(error?.message);
  const stderr = asString(error?.stderr);
  const stdout = asString(error?.stdout);
  return `${message}\n${stderr}\n${stdout}`;
};

const isRegistryPolicyInstallError = (errorText) => {
  return /\bE403\b|403\s+Forbidden|forbidden by your security policy/i.test(errorText);
};

ensureCoreDist();

for (const pkg of selectedPackages) {
  const pkgPath = path.join(packagesDir, pkg);
  const pkgJsonPath = path.join(pkgPath, 'package.json');
  const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8'));
  const deps = {
    ...pkgJson.dependencies,
    ...pkgJson.devDependencies,
    ...pkgJson.optionalDependencies,
  };
  const hasDeps = Object.keys(deps).length > 0;
  const missingRootDependencies = getMissingRootDependencies(deps);
  const skipInstall =
    process.env.SKIP_PACKAGE_INSTALL === 'true' || process.env.CI_PACKAGE_INSTALL === 'false';
  const shouldInstallPackageDeps =
    hasDeps && !skipInstall && (forcePackageInstall || missingRootDependencies.length > 0);

  console.log(`\n🔨 Building ${pkgJson.name}...`);

  try {
    if (shouldInstallPackageDeps) {
      try {
        if (missingRootDependencies.length > 0) {
          console.log(
            `ℹ️  Installing package-local dependencies for ${pkgJson.name}; missing from root workspace: ${missingRootDependencies.join(', ')}`
          );
        } else if (forcePackageInstall) {
          console.log(`ℹ️  Installing package-local dependencies for ${pkgJson.name}`);
        }
        execSync('npm install --ignore-scripts --no-package-lock --workspaces=false', {
          cwd: pkgPath,
          stdio: 'inherit',
        });
      } catch (installError) {
        const errorText = getErrorText(installError);
        const shouldContinueWithoutInstall = isCi && isRegistryPolicyInstallError(errorText);

        if (!shouldContinueWithoutInstall) {
          throw installError;
        }

        console.warn(
          `⚠️  npm install blocked by registry/security policy for ${pkgJson.name}; continuing build without package-local install (CI fallback)`
        );
      }
    } else if (hasDeps && !skipInstall) {
      console.log(
        `ℹ️  Using root workspace dependencies for ${pkgJson.name}; skipping package-local npm install`
      );
    }
    // Check if package has build script
    if (pkgJson.scripts?.build) {
      // Run build from package directory
      execSync('npm run build', {
        cwd: pkgPath,
        stdio: 'inherit',
      });

      const pkgDist = path.join(pkgPath, 'dist');
      if (fs.existsSync(pkgDist)) {
        try {
          execFileSync('node', [path.join(rootDir, 'scripts/fix-dist-esm-imports.mjs'), pkgDist], {
            stdio: 'inherit',
          });
        } catch {
          console.warn(`⚠️  Could not fix ESM imports for ${pkgJson.name}`);
        }
      } else {
        console.warn(`⚠️  dist/ not found for ${pkgJson.name}; skipping ESM import fixes`);
      }

      // Add version banner
      try {
        execFileSync(
          'node',
          [path.join(rootDir, 'scripts/add-package-version-banner.mjs'), pkgPath],
          { stdio: 'inherit' }
        );
      } catch {
        console.warn(`⚠️  Could not add banner to ${pkgJson.name}`);
      }

      // Replace placeholders
      try {
        execFileSync(
          'node',
          [path.join(rootDir, 'scripts/replace-package-placeholders.mjs'), pkgPath],
          { stdio: 'inherit' }
        );
      } catch (err) {
        // Handle the error by logging details to aid debugging
        console.warn(
          `⚠️  Could not replace placeholders in ${pkgJson.name}: ${err?.message ?? err}`
        );
        if (err?.stack) {
          console.debug(err.stack);
        }
      }

      // Generate manifest
      try {
        execFileSync(
          'node',
          [path.join(rootDir, 'scripts/generate-package-manifest.mjs'), pkgPath],
          { stdio: 'inherit' }
        );
      } catch {
        console.warn(`⚠️  Could not generate manifest for ${pkgJson.name}`);
      }

      console.log(`✅ ${pkgJson.name} built successfully`);
    } else {
      console.log(`⏭️  ${pkgJson.name} has no build script, skipping`);
    }
  } catch (error) {
    console.error(`❌ Failed to build ${pkgJson.name}:`, error.message);
    failed.push(pkgJson.name);
  }
}

console.log('\n' + '='.repeat(60));
if (failed.length === 0) {
  console.log(`✅ All ${selectedPackages.length} package(s) built successfully!`);
} else {
  console.log(
    `⚠️  ${selectedPackages.length - failed.length}/${selectedPackages.length} package(s) built successfully`
  );
  console.log(`❌ Failed packages: ${failed.join(', ')}`);
  process.exit(1);
}
