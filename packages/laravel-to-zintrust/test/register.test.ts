import { describe, expect, it } from 'vitest';
import { LaravelMigrateCommand, registerLaravelMigrationCommand } from '../src/register.js';

describe('M4 CLI register export', () => {
  it('exposes a named commander command', () => {
    const command = LaravelMigrateCommand.getCommand();
    expect(command.name()).toBe('migrate-laravel');
    expect(command.description()).toContain('Laravel repository');
  });

  it('registers the command with an optional CLI registry', () => {
    const registered: Array<{ id: string; name: string }> = [];
    registerLaravelMigrationCommand({
      register: (id, provider) => {
        registered.push({ id, name: provider.getCommand().name() });
      },
    });
    expect(registered).toContainEqual({ id: 'migrate-laravel', name: 'migrate-laravel' });
  });
});
